import { NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';
import type { Dataset } from '@/lib/types';

export const dynamic = 'force-dynamic';

/**
 * Serve the last saved dataset.
 *
 * On Vercel the filesystem is read-only, so we ship data/jobs.json inside the
 * bundle and read it from there. The Refresh button calls /api/refresh, which
 * re-scrapes live and returns fresh data to the client without writing to disk.
 */
export async function GET() {
  try {
    const p = path.join(process.cwd(), 'data', 'jobs.json');
    const raw = await fs.readFile(p, 'utf-8');
    const data: Dataset = JSON.parse(raw);
    return NextResponse.json(data, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch {
    return NextResponse.json(
      {
        meta: {
          scraped_at: '', location: 'Bangalore', sources: [], per_source_raw: {},
          total_scanned: 0, internships_found: 0, strict_swe: 0, tech_adjacent: 0,
          min_stipend: 0, stipend_data_available: 0,
          notes: ['No snapshot found — click Refresh to fetch live data.'],
        },
        roles: [],
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
