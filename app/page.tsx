'use client';

import { useEffect, useMemo, useState } from 'react';
import Nav from '@/components/Nav';
import { getStore } from '@/lib/applied';
import type { AppliedRecord, Dataset, Posting, Tier } from '@/lib/types';

const SRC_NAME: Record<string, string> = {
  linkedin: 'LinkedIn',
  wellfound: 'Wellfound',
  bsm: 'Startup Map',
  yc: 'Y Combinator',
};

function relTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return '1 day ago';
  if (days < 30) return `${days} days ago`;
  if (days < 365) return `${Math.floor(days / 30)} mo ago`;
  return `${Math.floor(days / 365)} yr ago`;
}

export default function JobsPage() {
  const [data, setData] = useState<Dataset | null>(null);
  const [applied, setApplied] = useState<Record<string, AppliedRecord>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState('');

  const [q, setQ] = useState('');
  const [scope, setScope] = useState<Tier | 'all'>('swe');
  const [cats, setCats] = useState<Set<string>>(new Set());
  const [srcs, setSrcs] = useState<Set<string>>(new Set());
  const [minStip, setMinStip] = useState(0);
  const [hideUnknown, setHideUnknown] = useState(false);
  const [hideApplied, setHideApplied] = useState(false);
  const [sort, setSort] = useState('recent');

  const store = useMemo(() => getStore(), []);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch('/api/jobs', { cache: 'no-store' });
        setData(await r.json());
      } catch {
        setErr('Could not load jobs.');
      }
      setApplied(await store.getAll());
      setLoading(false);
    })();
  }, [store]);

  async function toggle(p: Posting) {
    if (applied[p.job_id]) await store.unmark(p.job_id);
    else await store.mark(p);
    setApplied(await store.getAll());
  }

  async function refresh() {
    setRefreshing(true);
    setErr('');
    try {
      const r = await fetch('/api/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ minStipend: 30000, location: 'Bangalore' }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'refresh failed');
      setData(j);
    } catch (e: any) {
      setErr(String(e?.message || e));
    }
    setRefreshing(false);
  }

  const roles = data?.roles || [];

  const catCounts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of roles) if (r.tier === 'swe' || r.tier === 'tech') m[r.category] = (m[r.category] || 0) + 1;
    return Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [roles]);

  const srcCounts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of roles) m[r.source] = (m[r.source] || 0) + 1;
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [roles]);

  const counts = useMemo(() => ({
    swe: roles.filter(r => r.tier === 'swe').length,
    tech: roles.filter(r => r.tier === 'tech').length,
    all: roles.length,
  }), [roles]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let out = roles.filter(r => {
      if (scope === 'swe' && r.tier !== 'swe') return false;
      if (scope === 'tech' && !(r.tier === 'swe' || r.tier === 'tech')) return false;
      if (cats.size && !cats.has(r.category)) return false;
      if (srcs.size && !srcs.has(r.source)) return false;
      if (hideApplied && applied[r.job_id]) return false;
      const known = r.stipend_min != null || r.stipend_max != null;
      if (hideUnknown && !known) return false;
      if (minStip > 0 && known && (r.stipend_max ?? r.stipend_min ?? 0) < minStip) return false;
      if (needle) {
        const hay = [r.role_title, r.company, r.location, r.category, r.source, r.tagline]
          .join(' ').toLowerCase();
        if (!needle.split(/\s+/).every(w => hay.includes(w))) return false;
      }
      return true;
    });
    out = out.slice().sort((a, b) => {
      if (sort === 'stipend') {
        const av = a.stipend_max ?? a.stipend_min ?? -1;
        const bv = b.stipend_max ?? b.stipend_min ?? -1;
        return bv - av;
      }
      if (sort === 'company') return a.company.localeCompare(b.company);
      if (sort === 'role') return a.role_title.localeCompare(b.role_title);
      return (b.posted_at || '').localeCompare(a.posted_at || '');
    });
    return out;
  }, [roles, q, scope, cats, srcs, minStip, hideUnknown, hideApplied, applied, sort]);

  const appliedCount = Object.keys(applied).length;
  const meta = data?.meta;

  function toggleSet(s: Set<string>, v: string, fn: (x: Set<string>) => void) {
    const n = new Set(s);
    n.has(v) ? n.delete(v) : n.add(v);
    fn(n);
  }

  return (
    <div className="wrap">
      <Nav appliedCount={appliedCount} />

      <div className="meta">
        <span>
          {meta?.scraped_at
            ? <>Data from <b>{new Date(meta.scraped_at).toLocaleString()}</b> ({relTime(meta.scraped_at)})</>
            : 'No data yet'}
        </span>
        <span className="dot">·</span>
        <span>{meta ? Object.entries(meta.per_source_raw).map(([k, v]) => `${SRC_NAME[k] || k}: ${v}`).join(' · ') : ''}</span>
        <span style={{ flex: 1 }} />
        {!loading && (
          <a
            href="/api/health"
            target="_blank"
            rel="noopener noreferrer"
            className={`tag ${meta?.storage?.persisted ? 'pay' : 'nopay'}`}
            style={{ textDecoration: 'none' }}
            title={
              !meta?.storage
                ? 'This build predates the storage feature — deploy the latest commit. Click for diagnostics.'
                : meta.storage.persisted
                  ? `Refreshes are saved to ${meta.storage.backend} and survive reloads. Click for diagnostics.`
                  : 'No storage configured — refreshed data lasts for this session only. Click for diagnostics.'
            }
          >
            {!meta?.storage
              ? '⚠ old build — redeploy'
              : meta.storage.persisted
                ? `💾 persists (${meta.storage.backend})`
                : '⚠ session only'}
          </a>
        )}
        <button className="btn" onClick={refresh} disabled={refreshing}>
          {refreshing ? <><span className="spin" /> Fetching…</> : '↻ Fetch new data'}
        </button>
      </div>

      {err && <div className="warn">⚠ {err}</div>}
      {meta?.notes?.length ? <div className="warn">{meta.notes.join(' · ')}</div> : null}

      <div className="stats">
        <div className="stat"><b>{shown.length}</b><span>Showing</span></div>
        <div className="stat"><b>{counts.swe}</b><span>Strict SWE</span></div>
        <div className="stat"><b>{counts.tech}</b><span>Tech adjacent</span></div>
        <div className="stat"><b>{counts.all}</b><span>All internships</span></div>
        <div className="stat"><b style={{ color: 'var(--green)' }}>{appliedCount}</b><span>Applied</span></div>
      </div>

      <div className="controls">
        <div className="row">
          <input type="search" placeholder="Search role, company, location…"
            value={q} onChange={e => setQ(e.target.value)} />
          <select value={sort} onChange={e => setSort(e.target.value)}>
            <option value="recent">Newest first</option>
            <option value="stipend">Highest stipend</option>
            <option value="company">Company A–Z</option>
            <option value="role">Role A–Z</option>
          </select>
          <label className="lbl">
            min stipend
            <input type="number" min={0} step={5000} style={{ width: 108 }}
              value={minStip} onChange={e => setMinStip(Number(e.target.value) || 0)} />
            ₹/mo
          </label>
          <label className="lbl">
            <input type="checkbox" checked={hideUnknown}
              onChange={e => setHideUnknown(e.target.checked)} /> hide unknown pay
          </label>
          <label className="lbl">
            <input type="checkbox" checked={hideApplied}
              onChange={e => setHideApplied(e.target.checked)} /> hide applied
          </label>
        </div>

        <div className="chips">
          {srcCounts.map(([s, n]) => (
            <button key={s} className={`chip${srcs.has(s) ? ' on' : ''}`}
              onClick={() => toggleSet(srcs, s, setSrcs)}>
              {SRC_NAME[s] || s} <span className="n">{n}</span>
            </button>
          ))}
        </div>

        <div className="chips">
          {catCounts.map(([c, n]) => (
            <button key={c} className={`chip${cats.has(c) ? ' on' : ''}`}
              onClick={() => toggleSet(cats, c, setCats)}>
              {c} <span className="n">{n}</span>
            </button>
          ))}
        </div>

        <div className="scope">
          <button className={`sc${scope === 'swe' ? ' on' : ''}`} onClick={() => setScope('swe')}>
            Strict SWE <span className="n">{counts.swe}</span>
          </button>
          <button className={`sc${scope === 'tech' ? ' on' : ''}`} onClick={() => setScope('tech')}>
            + Tech adjacent <span className="n">{counts.swe + counts.tech}</span>
          </button>
          <button className={`sc${scope === 'all' ? ' on' : ''}`} onClick={() => setScope('all')}>
            All internships <span className="n">{counts.all}</span>
          </button>
        </div>
      </div>

      <div className="bar">
        <span>{shown.length} role{shown.length === 1 ? '' : 's'} · {new Set(shown.map(r => r.company)).size} companies</span>
        <button className="btn ghost sm" onClick={() => {
          setQ(''); setScope('swe'); setCats(new Set()); setSrcs(new Set());
          setMinStip(0); setHideUnknown(false); setHideApplied(false); setSort('recent');
        }}>Reset filters</button>
      </div>

      {loading ? (
        <div className="empty">Loading…</div>
      ) : shown.length === 0 ? (
        <div className="empty">No roles match these filters.</div>
      ) : (
        <div className="grid">
          {shown.map(r => {
            const isApplied = !!applied[r.job_id];
            return (
              <div key={r.job_id} className={`card tier-${r.tier}${isApplied ? ' applied' : ''}`}>
                <div className="ctop">
                  <div>
                    <div className="co">{r.company}</div>
                    <div className="title">{r.role_title}</div>
                  </div>
                  <span className="cat">{r.category}</span>
                </div>

                <div className="tags">
                  <span className={`badge badge-${r.source}`}>{SRC_NAME[r.source] || r.source}</span>
                  {isApplied && (
                    <span className="applied-flag">
                      ✓ Applied {relTime(applied[r.job_id].applied_at)}
                    </span>
                  )}
                  {r.fresher_friendly && <span className="tag fresh">Fresher friendly</span>}
                  {r.stipend_label
                    ? <span className="tag pay">{r.stipend_label}</span>
                    : <span className="tag nopay">pay not stated</span>}
                  {r.location && <span className="tag">📍 {r.location}</span>}
                </div>

                <div className="cbot">
                  <span className="when">{r.posted_at ? `Posted ${relTime(r.posted_at)}` : ''}</span>
                  <div className="actions">
                    <button className={`mark${isApplied ? ' on' : ''}`} onClick={() => toggle(r)}>
                      {isApplied ? '✓ Applied' : 'Mark applied'}
                    </button>
                    <a className="apply" href={r.apply_url} target="_blank" rel="noopener noreferrer">
                      Apply ↗
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
