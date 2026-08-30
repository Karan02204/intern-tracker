/**
 * TypeScript port of the Python connectors (scraper/sources.py).
 *
 * Runs inside a Next.js route handler so "Refresh" works on Vercel with no
 * GitHub round-trip. Designed to stay inside serverless time limits:
 *   - connectors run in parallel
 *   - LinkedIn stipend lookups are capped and run in bounded batches
 *   - a global deadline aborts gracefully and returns whatever is ready
 */

import { classify, looksLikeIntern, TRACK_LABELS } from './classify';
import { parseStipend, fmtStipend, stipendFromLinkedInHtml } from './stipend';
import type { Dataset, Posting, Source } from './types';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const HEADERS = {
  'User-Agent': UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-IN,en;q=0.9',
};

/** Counts HTTP 429s so the UI can warn instead of silently returning fewer jobs. */
export const rateLimit = { hits: 0 };

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function get(url: string, timeoutMs = 15000, retries = 2): Promise<string> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeoutMs);
      const r = await fetch(url, { headers: HEADERS, signal: ctrl.signal, cache: 'no-store' });
      clearTimeout(t);
      if (r.status === 429) {
        rateLimit.hits++;
        if (attempt < retries) { await sleep(700 * (attempt + 1)); continue; }
        return '';
      }
      if (!r.ok) return '';
      return await r.text();
    } catch {
      if (attempt < retries) { await sleep(300); continue; }
      return '';
    }
  }
  return '';
}

function decode(s: string): string {
  return (s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ').replace(/&#8377;/g, '₹');
}

function stripTags(s: string): string {
  return decode((s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/* ------------------------------------------------------------------ */
/* LinkedIn                                                            */
/* ------------------------------------------------------------------ */

const LINKEDIN_QUERIES = [
  'software engineer intern', 'sde intern', 'backend intern',
  'frontend intern', 'full stack intern', 'software developer intern',
];

export async function fetchLinkedIn(location: string, pages = 3): Promise<Posting[]> {
  const out = new Map<string, Posting>();

  // LinkedIn 429s on bursts. Run keywords sequentially, pages in small parallel
  // groups, with a short pause between keywords.
  for (const kw of LINKEDIN_QUERIES) {
    const tasks: Promise<void>[] = [];
    for (let p = 0; p < pages; p++) {
      const url = 'https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search'
        + `?keywords=${encodeURIComponent(kw)}&location=${encodeURIComponent(location)}&start=${p * 10}`;
      tasks.push((async () => {
        const body = await get(url);
        if (!body || !body.includes('base-search-card')) return;
        const cards = body.split('<li>').slice(1);
        for (const c of cards) {
          const mId = c.match(/data-entity-urn="[^"]*?(\d{6,})"/);
          const mTitle = c.match(/base-search-card__title"[^>]*>([\s\S]*?)<\/h3>/);
          const mComp = c.match(/base-search-card__subtitle"[^>]*>([\s\S]*?)<\/h4>/);
          const mLoc = c.match(/job-search-card__location"[^>]*>([\s\S]*?)<\/span>/);
          const mUrl = c.match(/href="(https:\/\/[a-z]{2,3}\.linkedin\.com\/jobs\/view\/[^"?]+)/);
          const mDate = c.match(/datetime="([^"]+)"/);
          if (!mId || !mTitle) continue;
          const jid = mId[1];
          if (out.has(jid)) continue;
          out.set(jid, {
            source: 'linkedin',
            company: mComp ? stripTags(mComp[1]) : '',
            role_title: stripTags(mTitle[1]),
            location: mLoc ? stripTags(mLoc[1]) : location,
            apply_url: mUrl ? mUrl[1] : `https://www.linkedin.com/jobs/view/${jid}`,
            company_page: '',
            posted_at: mDate ? mDate[1] : '',
            job_id: `li:${jid}`,
            category: '', tier: 'other', is_intern: false, is_swe: false,
          });
        }
      })());
    }
    await Promise.all(tasks);
    await sleep(250);
  }
  return Array.from(out.values());
}

/* ------------------------------------------------------------------ */
/* Wellfound                                                           */
/* ------------------------------------------------------------------ */

const WELLFOUND_ROLES = [
  'software-engineer', 'backend-engineer', 'frontend-engineer',
  'full-stack-engineer', 'mobile-engineer', 'devops-engineer',
  'data-engineer', 'qa-engineer',
];

export async function fetchWellfound(location: string): Promise<Posting[]> {
  const out = new Map<string, Posting>();

  await Promise.all(WELLFOUND_ROLES.map(async (role) => {
    const body = await get(`https://wellfound.com/role/l/${role}/${location}`);
    if (!body) return;
    const m = body.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) return;
    let data: any;
    try { data = JSON.parse(m[1])?.props?.pageProps?.apolloState?.data; } catch { return; }
    if (!data) return;

    const owner: Record<string, any> = {};
    for (const v of Object.values<any>(data)) {
      if (v && v.__typename === 'StartupResult') {
        for (const ref of v.highlightedJobListings || []) {
          if (ref && ref.__ref) owner[ref.__ref] = v;
        }
      }
    }
    for (const [key, j] of Object.entries<any>(data)) {
      if (!j || j.__typename !== 'JobListingSearchResult') continue;
      const jid = String(j.id || key);
      if (out.has(jid)) continue;
      const st = owner[key] || {};
      const ts = j.liveStartAt;
      const posted = typeof ts === 'number' && ts > 0 ? new Date(ts * 1000).toISOString() : '';
      const locs = Array.isArray(j.locationNames) ? j.locationNames.join(', ') : '';
      out.set(jid, {
        source: 'wellfound',
        company: st.name || '',
        role_title: j.title || '',
        location: locs,
        apply_url: `https://wellfound.com/jobs/${jid}-${String(j.slug || '').replace(/^-+|-+$/g, '')}`.replace(/-$/, ''),
        company_page: st.slug ? `https://wellfound.com/company/${st.slug}` : '',
        posted_at: posted,
        job_id: `wf:${jid}`,
        tagline: st.highConcept || '',
        compensation: j.compensation || '',
        job_type: j.jobType || '',
        remote: !!j.remote,
        category: '', tier: 'other', is_intern: false, is_swe: false,
      });
    }
  }));
  return Array.from(out.values());
}

/* ------------------------------------------------------------------ */
/* Bangalore Startup Map                                               */
/* ------------------------------------------------------------------ */

function extractRsc(html: string): string {
  const chunks = html.match(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g) || [];
  let buf = '';
  for (const c of chunks) {
    const m = c.match(/push\(\[1,("(?:[^"\\]|\\.)*")\]\)/);
    if (!m) continue;
    try { buf += JSON.parse(m[1]); } catch { /* skip */ }
  }
  return buf;
}

function sliceBalanced(text: string, start: number, open: string, close: string): string {
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === open) depth++;
    else if (ch === close) { depth--; if (depth === 0) return text.slice(start, i + 1); }
  }
  return '';
}

export async function fetchBsm(maxCompanies = 40): Promise<Posting[]> {
  const home = await get('https://www.bangalorestartupmap.com/');
  if (!home) return [];
  const buf = extractRsc(home);

  let roles: Record<string, any[]> = {};
  const idx = buf.indexOf('"roles":');
  if (idx !== -1) {
    const brace = buf.indexOf('{', idx + 8);
    if (brace !== -1) {
      try { roles = JSON.parse(sliceBalanced(buf, brace, '{', '}')); } catch { roles = {}; }
    }
  }

  const companies: Record<string, any> = {};
  const nameRe = /\{"name":"/g;
  let mm: RegExpExecArray | null;
  while ((mm = nameRe.exec(buf)) !== null) {
    const block = sliceBalanced(buf, mm.index, '{', '}');
    if (!block || !block.includes('"slug"') || !block.includes('"kind"')) continue;
    try {
      const obj = JSON.parse(block);
      if (obj.slug && obj.kind) companies[obj.slug] = obj;
    } catch { /* skip */ }
  }

  const slugs = Object.keys(roles).slice(0, maxCompanies);
  const out: Posting[] = [];

  const BATCH = 10;
  for (let i = 0; i < slugs.length; i += BATCH) {
    const batch = slugs.slice(i, i + BATCH);
    const pages = await Promise.all(batch.map(s =>
      get(`https://www.bangalorestartupmap.com/company/${s}?hiring=1`)));
    batch.forEach((slug, k) => {
      const b = extractRsc(pages[k]);
      if (!b) return;
      const comp = companies[slug] || {};
      const seen = new Set<string>();
      const idRe = /\{"id":"/g;
      let m2: RegExpExecArray | null;
      while ((m2 = idRe.exec(b)) !== null) {
        const block = sliceBalanced(b, m2.index, '{', '}');
        if (!block || !block.includes('"apply_url"') || !block.includes('"title"')) continue;
        let r: any;
        try { r = JSON.parse(block); } catch { continue; }
        if (!r.id || seen.has(r.id)) continue;
        seen.add(r.id);
        out.push({
          source: 'bsm',
          company: comp.name || slug,
          role_title: r.title || '',
          location: comp.area || 'Bengaluru',
          apply_url: r.apply_url || '',
          company_page: `https://www.bangalorestartupmap.com/company/${slug}`,
          posted_at: r.posted_at || '',
          job_id: `bsm:${r.id}`,
          sector: comp.sector === '$undefined' ? '' : comp.sector || '',
          stage: comp.stage === '$undefined' ? '' : comp.stage || '',
          area: comp.area || '',
          tagline: comp.tagline || '',
          seniority: r.seniority || '',
          track: r.track || '',
          fresher_friendly: !!r.fresher_friendly,
          category: '', tier: 'other', is_intern: false, is_swe: false,
        });
      }
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Orchestration                                                       */
/* ------------------------------------------------------------------ */

function isBangalore(p: Posting): boolean {
  const blob = `${p.location} ${p.area || ''}`.toLowerCase();
  if (/bangalore|bengaluru|blr|karnataka/.test(blob)) return true;
  if (p.source === 'bsm') return true;
  if (p.remote && blob.includes('india')) return true;
  return false;
}

function dedupeKey(p: Posting): string {
  const c = (p.company || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const t = (p.role_title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return `${c}|${t}`;
}

export interface ScrapeOpts {
  location?: string;
  minStipend?: number;
  unknownStipend?: 'keep' | 'drop';
  pages?: number;
  stipendLookups?: number;
  deadlineMs?: number;
}

export async function scrapeAll(opts: ScrapeOpts = {}): Promise<Dataset> {
  const {
    location = 'Bangalore',
    minStipend = 30000,
    unknownStipend = 'keep',
    pages = 3,
    stipendLookups = 30,
    deadlineMs = 45000,
  } = opts;

  const started = Date.now();
  const notes: string[] = [];
  rateLimit.hits = 0;

  const [li, wf, bsm] = await Promise.all([
    fetchLinkedIn(location, pages).catch(() => [] as Posting[]),
    fetchWellfound(location.toLowerCase()).catch(() => [] as Posting[]),
    fetchBsm(40).catch(() => [] as Posting[]),
  ]);

  const perSource = { linkedin: li.length, wellfound: wf.length, bsm: bsm.length };
  const all = [...li, ...wf, ...bsm];

  for (const p of all) {
    const c = classify(p.role_title, p.track || '');
    p.is_intern = c.is_intern;
    p.is_swe = c.is_swe;
    p.tier = c.tier;
    p.category = c.category;
  }

  const blr = all.filter(isBangalore);
  let interns = blr.filter(p => p.is_intern);

  // de-dupe across boards (bsm > wellfound > linkedin)
  const rank: Record<Source, number> = { bsm: 0, wellfound: 1, linkedin: 2, yc: 3 };
  const best = new Map<string, Posting>();
  for (const p of interns.slice().sort((a, b) => rank[a.source] - rank[b.source])) {
    const k = dedupeKey(p);
    if (!k.replace(/\|/g, '')) continue;
    const seen = best.get(k);
    if (seen) {
      seen.also_on = seen.also_on || [];
      if (!seen.also_on.includes(p.source)) seen.also_on.push(p.source);
    } else best.set(k, p);
  }
  interns = Array.from(best.values());

  // stipend: parse what we already have, then enrich LinkedIn within budget
  for (const p of interns) {
    if (p.compensation) {
      const info = parseStipend(p.compensation);
      if (info.found) {
        p.stipend_min = info.min_month;
        p.stipend_max = info.max_month;
        p.stipend_period = info.period;
        p.stipend_label = fmtStipend(info);
        p.stipend_raw = info.raw;
      }
    }
  }

  const needLookup = interns.filter(
    p => p.source === 'linkedin' && p.stipend_min == null && (p.tier === 'swe' || p.tier === 'tech'),
  ).slice(0, stipendLookups);

  const BATCH = 8;
  for (let i = 0; i < needLookup.length; i += BATCH) {
    if (Date.now() - started > deadlineMs) {
      notes.push(`stipend lookup stopped early at ${i}/${needLookup.length} (time budget)`);
      break;
    }
    const batch = needLookup.slice(i, i + BATCH);
    const bodies = await Promise.all(batch.map(p => get(p.apply_url, 9000)));
    batch.forEach((p, k) => {
      const info = stipendFromLinkedInHtml(bodies[k]);
      if (info.found) {
        p.stipend_min = info.min_month;
        p.stipend_max = info.max_month;
        p.stipend_period = info.period;
        p.stipend_label = fmtStipend(info);
        p.stipend_raw = info.raw;
      }
    });
  }

  const stipendKnown = interns.filter(p => p.stipend_min != null).length;

  if (rateLimit.hits > 0) {
    notes.push(
      `LinkedIn rate-limited ${rateLimit.hits} request(s) — results may be incomplete. ` +
      `Wait a minute before refreshing again.`,
    );
  }

  if (minStipend > 0) {
    interns = interns.filter(p => {
      const known = p.stipend_min != null;
      if (!known) return unknownStipend !== 'drop';
      const best = p.stipend_max ?? p.stipend_min ?? 0;
      return best >= minStipend;
    });
  }

  interns.sort((a, b) => {
    const t = (x: Posting) => (x.tier === 'swe' ? 0 : x.tier === 'tech' ? 1 : 2);
    if (t(a) !== t(b)) return t(a) - t(b);
    return (b.posted_at || '').localeCompare(a.posted_at || '');
  });

  return {
    meta: {
      scraped_at: new Date().toISOString(),
      location,
      sources: ['linkedin', 'wellfound', 'bsm'],
      per_source_raw: perSource,
      total_scanned: all.length,
      internships_found: interns.length,
      strict_swe: interns.filter(p => p.tier === 'swe').length,
      tech_adjacent: interns.filter(p => p.tier === 'tech').length,
      min_stipend: minStipend,
      stipend_data_available: stipendKnown,
      notes,
    },
    roles: interns,
  };
}
