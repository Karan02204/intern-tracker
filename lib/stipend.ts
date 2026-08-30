/**
 * TypeScript port of scraper/stipend.py.
 * Normalises every pay string to INR-per-month.
 */

const MONTHLY_HINT = /(\/\s*month|per\s*month|a\s*month|monthly|p\.?m\.?\b|\/\s*mo\b|month)/i;
const YEARLY_HINT = /(\/\s*year|per\s*year|per\s*annum|annual|yearly|p\.?a\.?\b|lpa|\/\s*yr\b|\/\s*annum)/i;

export interface StipendInfo {
  found: boolean;
  min_month: number | null;
  max_month: number | null;
  period: '' | 'month' | 'year';
  raw: string;
}

const EMPTY: StipendInfo = { found: false, min_month: null, max_month: null, period: '', raw: '' };

function scale(raw: string, suffix?: string): number {
  const v = parseFloat(raw.replace(/,/g, ''));
  if (!isFinite(v)) return 0;
  const s = (suffix || '').toLowerCase();
  if (s.startsWith('l')) return v * 100000;
  if (s.startsWith('cr')) return v * 10000000;
  if (s === 'k') return v * 1000;
  return v;
}

export function parseStipend(text: string): StipendInfo {
  if (!text) return { ...EMPTY };
  let t = String(text).replace(/\s+/g, ' ').trim();
  if (!t) return { ...EMPTY };

  const core = t.replace(/•.*$/, '').trim();
  const monthly = MONTHLY_HINT.test(t);
  const yearly = YEARLY_HINT.test(t);

  const re = /(\d[\d,]*\.?\d*)\s*(lakhs|lakh|lpa|l|k|crore|cr)?/gi;
  const vals: number[] = [];
  let lakhSeen = false;
  let m: RegExpExecArray | null;
  while ((m = re.exec(core)) !== null) {
    const v = scale(m[1], m[2]);
    const suf = (m[2] || '').toLowerCase();
    if (suf.startsWith('l') || suf.startsWith('cr')) lakhSeen = true;
    if (v >= 1000) vals.push(v);
  }
  if (!vals.length) return { ...EMPTY, raw: t };

  const uniq = Array.from(new Set(vals)).sort((a, b) => a - b);
  const picked = uniq.length > 1 ? uniq.slice(0, 2) : [uniq[0]];
  const lo = picked[0];
  const hi = picked[picked.length - 1];

  let period: 'month' | 'year';
  if (monthly && !yearly) period = 'month';
  else if (yearly && !monthly) period = 'year';
  else if (lakhSeen) period = 'year';
  else if (lo >= 100000) period = 'year';
  else period = 'month';

  const loM = period === 'year' ? lo / 12 : lo;
  const hiM = period === 'year' ? hi / 12 : hi;

  return {
    found: true,
    min_month: Math.round(loM * 100) / 100,
    max_month: Math.round(hiM * 100) / 100,
    period,
    raw: t.slice(0, 200),
  };
}

export function fmtStipend(i: StipendInfo | null | undefined): string {
  if (!i || !i.found || i.min_month == null) return '';
  const k = (v: number) => (v >= 1000 ? `₹${Math.round(v / 1000)}k` : `₹${Math.round(v)}`);
  const body = i.max_month == null || Math.abs(i.max_month - i.min_month) < 1
    ? k(i.min_month) : `${k(i.min_month)}–${k(i.max_month)}`;
  return body + '/mo' + (i.period === 'year' ? ' (from annual)' : '');
}

/**
 * LinkedIn detail pages embed ~25 "similar jobs" cards, each with its own
 * salary block. Reading the first match attributes ANOTHER company's pay to
 * this job. Truncate at the similar-jobs boundary first.
 */
const SIMILAR_MARKERS = ['similar-jobs', 'people-also-viewed'];

function mainRegion(html: string): string {
  let cut = html.length;
  for (const mk of SIMILAR_MARKERS) {
    const i = html.indexOf(mk);
    if (i !== -1) cut = Math.min(cut, i);
  }
  return html.slice(0, cut);
}

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&#8377;/g, '₹')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim();
}

export function stipendFromLinkedInHtml(html: string): StipendInfo {
  if (!html) return { ...EMPTY };
  const main = mainRegion(html);

  const sal = main.match(/salary-info[^>]*>([\s\S]*?)<\/div>/);
  if (sal) {
    let txt = stripTags(sal[1]);
    txt = txt.replace(/\d+\s+(?:day|week|month|hour|minute)s?\s+ago/gi, ' ');
    const got = parseStipend(txt);
    if (got.found) return got;
  }

  const desc = main.match(/description__text([\s\S]*?)<\/section>/);
  if (desc) {
    const txt = stripTags(desc[1]);
    // Anchor on the keyword and take what FOLLOWS it. A leading .{0,90} window
    // is greedy and can swallow the amount before the keyword matches.
    const re = /(stipend|salary|compensation|ctc)\s*[:\-–]?\s*([^.\n]{0,120})/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(txt)) !== null) {
      const got = parseStipend(`${m[1]} ${m[2]}`);
      if (got.found) return got;
    }
    // last resort: any rupee amount in the description
    const rupee = txt.match(/₹\s?[\d,]+(?:\.\d+)?(?:\s*(?:-|–|to)\s*₹?\s?[\d,]+(?:\.\d+)?)?[^.\n]{0,40}/i);
    if (rupee) {
      const got = parseStipend(rupee[0]);
      if (got.found) return got;
    }
  }
  return { ...EMPTY };
}
