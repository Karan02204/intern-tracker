import { NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';
import { scrapeAll } from '@/lib/scrape';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // Vercel Hobby ceiling

/**
 * Live re-scrape. Called by the Refresh button.
 *
 * Returns the fresh dataset directly to the browser. It also tries to persist
 * to data/jobs.json, which succeeds in local dev and is silently skipped on
 * Vercel (read-only filesystem) — the client keeps the fresh data in memory
 * either way.
 */
export async function POST(req: Request) {
  const started = Date.now();
  try {
    const body = await req.json().catch(() => ({} as any));
    const minStipend = Number(body.minStipend ?? 30000);
    const location = String(body.location ?? 'Bangalore');
    const unknownStipend = body.unknownStipend === 'drop' ? 'drop' : 'keep';

    const data = await scrapeAll({
      location,
      minStipend,
      unknownStipend,
      pages: 3,
      stipendLookups: 24,
      deadlineMs: 40000,
    });

    try {
      const p = path.join(process.cwd(), 'data', 'jobs.json');
      await fs.mkdir(path.dirname(p), { recursive: true });
      await fs.writeFile(p, JSON.stringify(data, null, 2), 'utf-8');
      data.meta.notes = [...(data.meta.notes || []), 'snapshot saved to disk'];
    } catch {
      data.meta.notes = [
        ...(data.meta.notes || []),
        'read-only filesystem — data is live in this session but not persisted',
      ];
    }

    data.meta.notes = [...(data.meta.notes || []), `took ${((Date.now() - started) / 1000).toFixed(1)}s`];
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err: any) {
    return NextResponse.json(
      { error: String(err?.message || err), tookMs: Date.now() - started },
      { status: 500 },
    );
  }
}
