# Deploying to Vercel

Everything is committed and the production build passes. Pick **Route A** (browser, easiest)
or **Route B** (terminal, fastest).

The project lives in `/home/user/web`. **Download that folder to your machine first** — you
can't push to GitHub from this sandbox.

> Do **not** copy `node_modules` or `.next`. They're gitignored and Vercel rebuilds them.
> Without them the project is only ~250 KB.

---

## Route A — GitHub + Vercel dashboard (recommended)

Gives you auto-deploy on every push.

### 1. Create an empty GitHub repo
Go to <https://github.com/new>, name it `intern-tracker`, **don't** add a README or .gitignore,
click *Create repository*.

### 2. Push the code
In a terminal, inside the downloaded `web` folder:

```bash
git init                       # skip if .git already exists
git add -A
git commit -m "intern tracker"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/intern-tracker.git
git push -u origin main
```

### 3. Import into Vercel
1. Go to <https://vercel.com/new>
2. Sign in with GitHub, click **Import** next to `intern-tracker`
3. Leave every setting at its default — Framework is auto-detected as **Next.js**
4. **Do not add any environment variables.** There are none.
5. Click **Deploy**

Wait ~90 seconds. You'll get a URL like `https://intern-tracker-xyz.vercel.app`.

Every `git push` from now on redeploys automatically.

---

## Route B — Vercel CLI (no GitHub)

```bash
npm i -g vercel
cd web
vercel login          # opens the browser
vercel --prod
```

Answer the prompts:

| Prompt | Answer |
|---|---|
| Set up and deploy? | **Y** |
| Which scope? | your account |
| Link to existing project? | **N** |
| Project name? | `intern-tracker` (or Enter) |
| In which directory is your code? | `./` |
| Modify build settings? | **N** |

The URL is printed when it finishes. Re-run `vercel --prod` any time to redeploy.

---

## Verify the deployment

1. **Open the URL** → you should see the jobs grid with ~81 roles.
2. **Click a category chip / the scope toggle** → list filters instantly.
3. **Click "Mark applied"** on a card → it turns **green** immediately.
4. **Open the Applied tab** → that job is listed with today's date.
5. **Reload the page** → the card is still green (localStorage persisted).
6. **Click "↻ Fetch new data"** → wait 5–15s, the timestamp at the top updates.

If step 6 shows a rate-limit warning, that's expected — see below.

---

## Things to expect in production

### "LinkedIn rate-limited N requests"
Refreshing several times in a row trips LinkedIn's HTTP 429. The app retries, throttles, and
warns you rather than silently returning fewer jobs. **Wait ~1 minute between refreshes.**
Wellfound and Startup Map are unaffected.

### Refreshed data doesn't survive a hard reload
Vercel's filesystem is **read-only**, so `/api/refresh` can't overwrite `data/jobs.json`. Fresh
results live in the page for that session; a reload falls back to the snapshot in the repo.

Your **applied marks are not affected** — those live in your browser.

To update the committed baseline:

```bash
cd scraper
python3 aggregate.py --pages 4 --min-stipend 30000 --no-cache
cd ../web
# re-seed data/jobs.json from the Python output, then:
git commit -am "refresh job data" && git push
```

Want refreshes to persist for everyone? Add **Vercel KV** (free tier) in the project's
*Storage* tab and write the dataset there in `app/api/refresh/route.ts` — that write is already
isolated in a try/catch, so it's a small change.

### Applied marks are per-browser
localStorage doesn't sync between your laptop and phone. Use **Export backup** on the Applied
page and **Import** on the other device. For true sync, swap `LocalStore` for a KV-backed store
— `lib/applied.ts` defines the 4-method interface to implement.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| Build fails: "No Next.js version detected" | You imported the repo root instead of `web/`. In Vercel → Settings → General → **Root Directory**, set `web`. |
| `MODULE_NOT_FOUND` locally | You ran `npm run build` while `npm run dev` was live. `rm -rf .next`, then restart dev. |
| Jobs list is empty | `data/jobs.json` wasn't committed. Check `git ls-files data/` shows it. |
| Refresh returns 0 new jobs | LinkedIn 429. Wait a minute. |
| Refresh times out | Hobby caps functions at 60s; `vercel.json` already requests the max. Reduce `pages: 3` → `2` in `app/api/refresh/route.ts`. |
