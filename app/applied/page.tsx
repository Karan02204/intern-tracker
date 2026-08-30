'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Nav from '@/components/Nav';
import { downloadJson, getStore } from '@/lib/applied';
import type { AppliedRecord } from '@/lib/types';

const SRC_NAME: Record<string, string> = {
  linkedin: 'LinkedIn',
  wellfound: 'Wellfound',
  bsm: 'Startup Map',
  yc: 'Y Combinator',
};

function fmtDate(iso: string) {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined,
    { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function AppliedPage() {
  const [applied, setApplied] = useState<Record<string, AppliedRecord>>({});
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const store = useMemo(() => getStore(), []);

  useEffect(() => {
    (async () => {
      setApplied(await store.getAll());
      setLoading(false);
    })();
  }, [store]);

  async function remove(id: string) {
    await store.unmark(id);
    setApplied(await store.getAll());
  }

  async function clearAll() {
    if (!confirm('Remove ALL applied marks? This cannot be undone.')) return;
    await store.replaceAll({});
    setApplied({});
  }

  function exportJson() {
    downloadJson(applied, `applied-${new Date().toISOString().slice(0, 10)}.json`);
    setMsg('Exported. Keep this file as your backup.');
    setTimeout(() => setMsg(''), 4000);
  }

  async function importJson(f: File) {
    try {
      const parsed = JSON.parse(await f.text());
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('bad shape');
      const merged = { ...applied, ...parsed };
      await store.replaceAll(merged);
      setApplied(merged);
      setMsg(`Imported ${Object.keys(parsed).length} records (merged).`);
    } catch {
      setMsg('Import failed — expected a JSON file exported from this app.');
    }
    setTimeout(() => setMsg(''), 5000);
  }

  const rows = useMemo(() => {
    const list = Object.values(applied);
    const needle = q.trim().toLowerCase();
    return list
      .filter(r => !needle || [r.company, r.role_title, r.source, r.category]
        .join(' ').toLowerCase().includes(needle))
      .sort((a, b) => (b.applied_at || '').localeCompare(a.applied_at || ''));
  }, [applied, q]);

  const bySource = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of Object.values(applied)) m[r.source] = (m[r.source] || 0) + 1;
    return m;
  }, [applied]);

  const thisWeek = useMemo(() => {
    const wk = Date.now() - 7 * 86400000;
    return Object.values(applied).filter(r => new Date(r.applied_at).getTime() >= wk).length;
  }, [applied]);

  return (
    <div className="wrap">
      <Nav appliedCount={Object.keys(applied).length} />

      <div className="stats">
        <div className="stat"><b style={{ color: 'var(--green)' }}>{Object.keys(applied).length}</b><span>Total applied</span></div>
        <div className="stat"><b>{thisWeek}</b><span>This week</span></div>
        {Object.entries(bySource).slice(0, 3).map(([s, n]) => (
          <div className="stat" key={s}><b>{n}</b><span>{SRC_NAME[s] || s}</span></div>
        ))}
      </div>

      <div className="controls">
        <div className="row">
          <input type="search" placeholder="Search applied roles…"
            value={q} onChange={e => setQ(e.target.value)} />
          <button className="btn ghost sm" onClick={exportJson}>⬇ Export backup</button>
          <button className="btn ghost sm" onClick={() => fileRef.current?.click()}>⬆ Import</button>
          <input ref={fileRef} type="file" accept="application/json" style={{ display: 'none' }}
            onChange={e => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ''; }} />
          <span style={{ flex: 1 }} />
          {Object.keys(applied).length > 0 &&
            <button className="btn ghost sm" onClick={clearAll}>Clear all</button>}
        </div>
      </div>

      {msg && <div className="warn">{msg}</div>}

      <div className="warn">
        Marks are saved in <b>this browser only</b> (localStorage). They survive reloads and
        redeploys, but won&apos;t appear on another device — use Export/Import to move them.
      </div>

      {loading ? (
        <div className="empty">Loading…</div>
      ) : rows.length === 0 ? (
        <div className="empty">
          Nothing marked yet. Hit <b>Mark applied</b> on a job card and it&apos;ll show up here
          (and turn green on the Jobs page).
        </div>
      ) : (
        <div className="panel">
          <table className="applied-table">
            <thead>
              <tr>
                <th>Company</th><th>Role</th><th>Source</th>
                <th>Pay</th><th>Applied on</th><th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.job_id}>
                  <td><b>{r.company}</b></td>
                  <td>{r.role_title}</td>
                  <td><span className={`badge badge-${r.source}`}>{SRC_NAME[r.source] || r.source}</span></td>
                  <td>{r.stipend_label || <span style={{ color: 'var(--muted)' }}>—</span>}</td>
                  <td>{fmtDate(r.applied_at)}</td>
                  <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                    <a className="apply ghost" href={r.apply_url} target="_blank" rel="noopener noreferrer"
                      style={{ marginRight: 7 }}>Open ↗</a>
                    <button className="btn ghost sm" onClick={() => remove(r.job_id)}>Unmark</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
