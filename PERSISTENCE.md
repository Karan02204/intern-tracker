# Making refreshed data persist — setup & troubleshooting

## Why "Vercel KV" isn't in your dashboard

Vercel **discontinued Vercel KV as a first-party product** and moved it to **Upstash** in the
Vercel Marketplace. That's why you only see *Create Database* and *Connect Database*.

The app supports three backends and **auto-detects** whichever you configure — no code changes.

---

## ⚡ Is it working? Check `/api/health`

Open **`https://YOUR-SITE.vercel.app/api/health`** in a browser. It performs a real
write-then-read round-trip and tells you exactly what's wrong.

### ✅ Working
```json
{
  "verdict": "WORKING: upstash is connected and a write+read round-trip succeeded.",
  "backend": "upstash",
  "env_vars_present": { "KV_REST_API_URL": true, "KV_REST_API_TOKEN": true },
  "round_trip": { "ok": true, "detail": "write+read verified via upstash" }
}
```

### ❌ Store not reaching the app
```json
{
  "verdict": "NO STORAGE DETECTED...",
  "backend": "none",
  "env_vars_present": { "KV_REST_API_URL": false, "KV_REST_API_TOKEN": false }
}
```

### ❌ 404 on `/api/health`
Your deployed build is **older than the persistence feature**. Push the latest commit.

---

## Diagnosing "no badge appears"

The badge sits to the left of the *Fetch new data* button and is **always rendered** once the
page loads. What it says tells you the state:

| Badge | Meaning | Fix |
|---|---|---|
| `💾 persists (upstash)` | Working | — |
| `⚠ session only` | App is fine, no store detected | Connect store + **redeploy** |
| `⚠ old build — redeploy` | Deployed code predates this feature | Push latest commit |
| **No badge at all** | Deployed build is older still | Push latest commit |

**The badge is a link** — click it to open `/api/health`.

### The most common cause

The persistence code was committed **after** the initial deploy guide. If you pushed before
that commit, your live site simply doesn't contain the storage code — so no amount of Upstash
configuration will make a badge appear. Verify with:

```bash
git log --oneline -1        # should show the persistence commit
git status                  # should be clean
git push                    # then wait for Vercel to finish
```

Confirm the deployment finished in Vercel → **Deployments** (status **Ready**, not Building).

---

## Setup: Upstash Redis (recommended, ~2 min)

1. Vercel → your project → **Storage** tab
2. **Create Database** → **Upstash** → **Redis**
3. Free plan; region **`ap-south-1` (Mumbai)** for India
4. **Connect to Project** → select your project → tick **all three environments**
   (Production, Preview, Development)
5. **Deployments** → ⋯ on the newest → **Redeploy**

Step 5 is mandatory: **env vars only apply to deployments created after they're added.**
Connecting a store does *not* retroactively fix a running deployment.

Vercel injects `KV_REST_API_URL` and `KV_REST_API_TOKEN` — you never copy keys by hand.

### Verify
1. Visit `/api/health` → should say **WORKING**
2. Reload the site → badge reads `💾 persists (upstash)`
3. Click **↻ Fetch new data**, wait, then **hard-reload** → the timestamp keeps the new time

---

## Setup: Vercel Blob (alternative)

**Storage** → **Create Database** → **Blob** → Connect to Project → **Redeploy**.
Injects `BLOB_READ_WRITE_TOKEN`. Badge reads `💾 persists (blob)`.

---

## Checklist when it still won't work

1. **`/api/health` returns 404** → old build. `git push`, wait for Ready.
2. **All `env_vars_present` are false** → the store isn't linked to *this* project, or you
   didn't tick Production, or you haven't redeployed since linking.
3. **Round-trip fails with 401/403** → the token is stale. In Storage, disconnect and
   reconnect the store, then redeploy.
4. **Preview works, production doesn't** → the store was connected to Preview only. Edit the
   connection to include Production.
5. **Badge says `session only` but health says WORKING** → hard-refresh the browser
   (Ctrl/Cmd-Shift-R); you're seeing a cached page.

---

## Cost

Each refresh is **1 Redis write**, each page load **1 read**. Refreshing 20×/day plus 200 page
loads ≈ 220 commands/day against Upstash's 10,000/day free tier.

---

## Your applied marks are unaffected

They live in browser localStorage keyed by `job_id`, and already survive reloads, refreshes and
redeploys. This whole document is only about the **job data snapshot**.
