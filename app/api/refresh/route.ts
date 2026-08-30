import { NextResponse } from 'next/server';
import { scrapeAll } from '@/lib/scrape';
import { writeSnapshot } from '@/lib/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // Vercel Hobby ceiling

/**
 * Live re-scrape, then persist.
 *
 * Persistence auto-detects the backend (Upstash Redis → Blob → filesystem).
 * If none is configured the data still returns to the browser for this
 * session; the response says so explicitly.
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
      deadlineMs: 38000,
    });

    const saved = await writeSnapshot(data);

    data.meta.notes = [
      ...(data.meta.notes || []),
      saved.message,
      `took ${((Date.now() - started) / 1000).toFixed(1)}s`,
    ];
    data.meta.storage = { backend: saved.backend, persisted: saved.ok };

    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err: any) {
    return NextResponse.json(
      { error: String(err?.message || err), tookMs: Date.now() - started },
      { status: 500 },
    );
  }
}
