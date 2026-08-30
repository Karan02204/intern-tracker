/**
 * Snapshot persistence.
 *
 * Vercel's filesystem is read-only, so /api/refresh cannot overwrite
 * data/jobs.json in production. This module writes the dataset to a real store
 * instead, and auto-detects which backend you configured:
 *
 *   1. Upstash Redis  — "Create Database" → Marketplace → Upstash
 *                       (this is what replaced the old "Vercel KV")
 *   2. Vercel Blob    — "Create Database" → Blob
 *   3. Filesystem     — local dev only (writes data/jobs.json)
 *   4. None           — falls back to the snapshot committed in the repo
 *
 * You don't choose in code. Whichever env vars exist win.
 */

import { promises as fs } from 'fs';
import path from 'path';
import type { Dataset } from './types';

export type Backend = 'upstash' | 'blob' | 'filesystem' | 'none';

const KEY = 'intern-tracker:jobs';
const BLOB_PATH = 'jobs.json';

/* ------------------------------------------------------------------ */
/* Backend detection                                                   */
/* ------------------------------------------------------------------ */

function upstashCreds(): { url: string; token: string } | null {
  // The Vercel↔Upstash integration has used both prefixes over time.
  const url =
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    '';
  const token =
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    '';
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

function hasBlob(): boolean {
  return !!process.env.BLOB_READ_WRITE_TOKEN;
}

export function activeBackend(): Backend {
  if (upstashCreds()) return 'upstash';
  if (hasBlob()) return 'blob';
  if (!process.env.VERCEL) return 'filesystem';
  return 'none';
}

/* ------------------------------------------------------------------ */
/* Upstash Redis (plain REST — no dependency needed)                   */
/* ------------------------------------------------------------------ */

async function upstashSet(value: string): Promise<void> {
  const c = upstashCreds();
  if (!c) throw new Error('no upstash creds');
  const r = await fetch(`${c.url}/set/${encodeURIComponent(KEY)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.token}` },
    body: value,
    cache: 'no-store',
  });
  if (!r.ok) throw new Error(`upstash set failed: ${r.status} ${await r.text()}`);
}

async function upstashGet(): Promise<string | null> {
  const c = upstashCreds();
  if (!c) return null;
  const r = await fetch(`${c.url}/get/${encodeURIComponent(KEY)}`, {
    headers: { Authorization: `Bearer ${c.token}` },
    cache: 'no-store',
  });
  if (!r.ok) return null;
  const j = await r.json().catch(() => null);
  const v = j?.result;
  return typeof v === 'string' && v.length ? v : null;
}

/* ------------------------------------------------------------------ */
/* Vercel Blob                                                         */
/* ------------------------------------------------------------------ */

// Webpack statically resolves literal dynamic imports, which would make
// @vercel/blob a hard build dependency even when only Upstash is used.
// Building the specifier at runtime keeps it genuinely optional.
const BLOB_PKG = ['@vercel', 'blob'].join('/');

async function loadBlob(): Promise<any> {
  return import(/* webpackIgnore: true */ BLOB_PKG);
}

async function blobSet(value: string): Promise<void> {
  const { put } = await loadBlob();
  await put(BLOB_PATH, value, {
    access: 'public',
    contentType: 'application/json',
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 0,
  });
}

async function blobGet(): Promise<string | null> {
  try {
    const { list } = await loadBlob();
    const { blobs } = await list({ prefix: BLOB_PATH, limit: 1 });
    if (!blobs.length) return null;
    const r = await fetch(`${blobs[0].url}?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    return await r.text();
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Filesystem (local dev)                                              */
/* ------------------------------------------------------------------ */

function fsPath(): string {
  return path.join(process.cwd(), 'data', 'jobs.json');
}

async function fsSet(value: string): Promise<void> {
  const p = fsPath();
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, value, 'utf-8');
}

async function fsGet(): Promise<string | null> {
  try {
    return await fs.readFile(fsPath(), 'utf-8');
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export interface WriteResult {
  ok: boolean;
  backend: Backend;
  message: string;
}

export async function writeSnapshot(data: Dataset): Promise<WriteResult> {
  const backend = activeBackend();
  const value = JSON.stringify(data);
  try {
    if (backend === 'upstash') {
      await upstashSet(value);
      return { ok: true, backend, message: 'saved to Upstash Redis — persists across reloads' };
    }
    if (backend === 'blob') {
      await blobSet(value);
      return { ok: true, backend, message: 'saved to Vercel Blob — persists across reloads' };
    }
    if (backend === 'filesystem') {
      await fsSet(value);
      return { ok: true, backend, message: 'saved to data/jobs.json' };
    }
    return {
      ok: false,
      backend,
      message:
        'no storage configured — data is live for this session only. ' +
        'Add an Upstash Redis or Blob store in Vercel to persist it.',
    };
  } catch (e: any) {
    return { ok: false, backend, message: `save failed (${backend}): ${e?.message || e}` };
  }
}

/**
 * Read the newest snapshot: store first, then the file bundled with the repo.
 */
export async function readSnapshot(): Promise<{ data: Dataset | null; backend: Backend; from: string }> {
  const backend = activeBackend();

  let raw: string | null = null;
  if (backend === 'upstash') raw = await upstashGet();
  else if (backend === 'blob') raw = await blobGet();
  else if (backend === 'filesystem') raw = await fsGet();

  if (raw) {
    try {
      return { data: JSON.parse(raw) as Dataset, backend, from: backend };
    } catch {
      /* fall through to the bundled copy */
    }
  }

  // Fallback: the snapshot committed in the repo (always present).
  try {
    const bundled = await fs.readFile(fsPath(), 'utf-8');
    return { data: JSON.parse(bundled) as Dataset, backend, from: 'bundled' };
  } catch {
    return { data: null, backend, from: 'none' };
  }
}
