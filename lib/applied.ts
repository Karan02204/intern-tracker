/**
 * Applied-jobs tracking.
 *
 * Storage sits behind the `AppliedStore` interface so swapping localStorage for
 * a cloud DB later (Vercel KV / Upstash / Supabase) is a drop-in change:
 * implement the same 4 methods and change ONE line in `getStore()`.
 */

import type { AppliedRecord, Posting } from './types';

export interface AppliedStore {
  getAll(): Promise<Record<string, AppliedRecord>>;
  mark(p: Posting, note?: string): Promise<void>;
  unmark(jobId: string): Promise<void>;
  replaceAll(records: Record<string, AppliedRecord>): Promise<void>;
}

const KEY = 'intern-tracker:applied:v1';

/** Default store — per-browser, zero setup, works offline. */
export class LocalStore implements AppliedStore {
  private read(): Record<string, AppliedRecord> {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  private write(v: Record<string, AppliedRecord>) {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(KEY, JSON.stringify(v));
    } catch {
      /* quota / private mode — fail silently */
    }
  }

  async getAll() {
    return this.read();
  }

  async mark(p: Posting, note?: string) {
    const all = this.read();
    all[p.job_id] = {
      job_id: p.job_id,
      applied_at: new Date().toISOString(),
      note,
      company: p.company,
      role_title: p.role_title,
      apply_url: p.apply_url,
      source: p.source,
      category: p.category,
      stipend_label: p.stipend_label,
    };
    this.write(all);
  }

  async unmark(jobId: string) {
    const all = this.read();
    delete all[jobId];
    this.write(all);
  }

  async replaceAll(records: Record<string, AppliedRecord>) {
    this.write(records);
  }
}

/**
 * Cloud-ready swap point.
 *
 * To sync across devices later:
 *   1. Add a KV store in Vercel (Storage tab) — it injects the env vars.
 *   2. Write `class KvStore implements AppliedStore` hitting /api/applied.
 *   3. Return it here when the env var is present.
 * Nothing else in the app changes.
 */
export function getStore(): AppliedStore {
  return new LocalStore();
}

export function downloadJson(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
