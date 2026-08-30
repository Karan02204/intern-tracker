import { NextResponse } from 'next/server';
import { readSnapshot } from '@/lib/store';

export const dynamic = 'force-dynamic';

/**
 * Serve the newest snapshot.
 *
 * Order: configured store (Upstash / Blob) → data/jobs.json bundled in the repo.
 * So after a refresh persists, a hard reload shows the FRESH data, not the
 * stale committed copy.
 */
export async function GET() {
  const { data, backend, from } = await readSnapshot();

  if (!data) {
    return NextResponse.json(
      {
        meta: {
          scraped_at: '', location: 'Bangalore', sources: [], per_source_raw: {},
          total_scanned: 0, internships_found: 0, strict_swe: 0, tech_adjacent: 0,
          min_stipend: 0, stipend_data_available: 0,
          notes: ['No snapshot found — click "Fetch new data".'],
          storage: { backend, persisted: false },
        },
        roles: [],
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  data.meta.storage = {
    backend,
    persisted: from !== 'bundled' && from !== 'none',
    source: from,
  };

  return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
}
