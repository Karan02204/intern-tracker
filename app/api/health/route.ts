import { NextResponse } from 'next/server';
import { activeBackend, writeSnapshot, readSnapshot } from '@/lib/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Diagnostic endpoint: visit /api/health on the deployed site.
 *
 * Tells you, without guessing:
 *   - whether the deployed build actually CONTAINS the persistence code
 *   - which storage env vars Vercel is injecting
 *   - which backend was detected
 *   - the result of a real round-trip write + read against that backend
 */

// Bump when the storage feature changes so a stale deploy is obvious.
const BUILD_MARKER = 'persistence-v1';

export async function GET() {
  const env = {
    KV_REST_API_URL: !!process.env.KV_REST_API_URL,
    KV_REST_API_TOKEN: !!process.env.KV_REST_API_TOKEN,
    UPSTASH_REDIS_REST_URL: !!process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: !!process.env.UPSTASH_REDIS_REST_TOKEN,
    BLOB_READ_WRITE_TOKEN: !!process.env.BLOB_READ_WRITE_TOKEN,
    VERCEL: !!process.env.VERCEL,
    VERCEL_ENV: process.env.VERCEL_ENV || null,
  };

  const backend = activeBackend();

  // Live round-trip: write a tiny probe, read it back.
  let roundTrip: { attempted: boolean; ok: boolean; detail: string } = {
    attempted: false, ok: false, detail: 'skipped (no store configured)',
  };

  if (backend === 'upstash' || backend === 'blob') {
    roundTrip.attempted = true;
    try {
      const existing = await readSnapshot();
      const probe = {
        meta: {
          scraped_at: new Date().toISOString(),
          location: 'HEALTHCHECK', sources: [], per_source_raw: {},
          total_scanned: 0, internships_found: 0, strict_swe: 0, tech_adjacent: 0,
          min_stipend: 0, stipend_data_available: 0,
          notes: ['health-check probe — safe to overwrite'],
        },
        roles: existing.data?.roles ?? [],
      } as any;

      const w = await writeSnapshot(probe);
      if (!w.ok) throw new Error(w.message);

      const back = await readSnapshot();
      const got = back.data?.meta?.location;
      if (got !== 'HEALTHCHECK') {
        throw new Error(`wrote OK but read back "${got}" (source: ${back.from})`);
      }

      // Restore the real dataset if we had one.
      if (existing.data && existing.from !== 'none') {
        await writeSnapshot(existing.data);
      }
      roundTrip = { attempted: true, ok: true, detail: `write+read verified via ${backend}` };
    } catch (e: any) {
      roundTrip = { attempted: true, ok: false, detail: String(e?.message || e) };
    }
  }

  const snapshot = await readSnapshot();

  let verdict: string;
  if (backend === 'none') {
    verdict =
      'NO STORAGE DETECTED. Vercel is not injecting any storage env vars into this ' +
      'deployment. Connect an Upstash Redis (or Blob) store to THIS project, then ' +
      'REDEPLOY — env vars only apply to new deployments.';
  } else if (!roundTrip.ok && roundTrip.attempted) {
    verdict = `Store detected (${backend}) but the round-trip FAILED: ${roundTrip.detail}`;
  } else if (backend === 'filesystem') {
    verdict = 'Running locally — writing to data/jobs.json. On Vercel you need Upstash or Blob.';
  } else {
    verdict = `WORKING: ${backend} is connected and a write+read round-trip succeeded.`;
  }

  return NextResponse.json(
    {
      build_marker: BUILD_MARKER,
      verdict,
      backend,
      env_vars_present: env,
      round_trip: roundTrip,
      current_snapshot: {
        served_from: snapshot.from,
        scraped_at: snapshot.data?.meta?.scraped_at || null,
        roles: snapshot.data?.roles?.length ?? 0,
      },
      hint:
        backend === 'none'
          ? 'If env_vars_present are ALL false, the store is not linked to this project/environment.'
          : 'If this says WORKING but the UI badge is missing, your deployed build is older than the badge code — push the latest commit.',
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
