# Intern Tracker — Bangalore

Next.js app that aggregates SWE internships from **LinkedIn, Wellfound and Bangalore Startup
Map**, lets you **refresh live from the deployed site**, and **tracks which jobs you've applied
to** (applied cards turn green).

## Deploy to Vercel

```bash
cd web
git init && git add -A && git commit -m "intern tracker"
# push to GitHub, then "Import Project" on vercel.com — or:
npx vercel --prod
```

No environment variables, no database, no build config needed. `vercel.json` already raises the
refresh function to the 60s Hobby ceiling.

## How refresh works

The Python scraper took ~130s, which exceeds Vercel's function limit, so the whole pipeline was
**ported to TypeScript** (`lib/scrape.ts`, `lib/classify.ts`, `lib/stipend.ts`). It now runs
inside the app in **4–10 seconds**:

- all three boards fetched in parallel
- LinkedIn keywords run sequentially with a 250ms gap (see rate-limiting below)
- stipend lookups capped at 24 pages, batched 8 at a time
- a 40s internal deadline aborts gracefully and returns whatever finished

Click **↻ Fetch new data** and the page updates in place.

### Rate-limiting — real and handled

LinkedIn returns **HTTP 429** if you refresh repeatedly in quick succession. Observed live:
three rapid refreshes dropped the LinkedIn haul from 79 → 70 → 10 postings.

The app now retries with backoff, throttles between keywords, and — critically — **tells you
when it happened** rather than silently showing fewer jobs:

> ⚠ LinkedIn rate-limited 35 request(s) — results may be incomplete. Wait a minute before refreshing again.

Practical guidance: **wait ~1 minute between refreshes.** Wellfound and Startup Map are
unaffected.

### Persistence caveat

Vercel's filesystem is **read-only**, so a refresh cannot overwrite `data/jobs.json` in
production. Fresh data lives in the page for that session; reloading falls back to the snapshot
committed in the repo. To update the baseline, re-run locally and commit:

```bash
cd ../scraper && python3 aggregate.py --pages 4 --min-stipend 30000 --no-cache
cd ../web && node -e "…"   # or just re-run the seeding step
git commit -am "refresh data" && git push
```

For always-fresh persisted data, add Vercel KV and write the dataset there in
`app/api/refresh/route.ts` — the code already isolates that write in a try/catch.

## Applied tracking

- **Mark applied** on any card → the card turns **green** instantly and it appears on `/applied`
- **Applied page** lists everything with company, role, source, pay, and date applied
- **Hide applied** checkbox on the Jobs page removes them from view
- **Unmark** from either page

Marks are keyed by a stable `job_id` (`li:4457250602`, `wf:2153913`, `bsm:…`), so they survive
refreshes and redeploys — a re-scraped job keeps its mark.

### Storage: localStorage now, cloud-ready

Records live in `localStorage` — zero setup, works offline, survives redeploys. **They're
per-browser**, so marks made on your laptop won't show on your phone. Use **Export backup** /
**Import** on the Applied page to move them.

Swapping in a cloud DB later is a one-line change. `lib/applied.ts` defines:

```ts
interface AppliedStore {
  getAll(); mark(posting); unmark(jobId); replaceAll(records);
}
```

Implement those four methods against Vercel KV / Supabase and return it from `getStore()`.
Nothing else in the app changes.

## Local development

```bash
npm install
npm run dev      # http://localhost:3000
```

Note: don't run `npm run build` while `npm run dev` is live — the build overwrites `.next` and
the dev server 500s with `MODULE_NOT_FOUND`. Stop dev first, or `rm -rf .next` and restart.

## Structure

```
app/page.tsx            Jobs page — filters, refresh, green applied cards
app/applied/page.tsx    Applied page — table, export/import, stats
app/api/jobs/route.ts   serves the committed snapshot
app/api/refresh/route.ts  live re-scrape (maxDuration 60)
lib/scrape.ts           TS port of the connectors + orchestration
lib/classify.ts         TS port of the intern/SWE classifier
lib/stipend.ts          TS port of pay parsing → INR/month
lib/applied.ts          AppliedStore interface + LocalStore
data/jobs.json          committed snapshot (seeded from the Python run)
```

The original Python scraper in `../scraper` still works and remains the reference
implementation; the TS port mirrors its logic so both stay in sync.
