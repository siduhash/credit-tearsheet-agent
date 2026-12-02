# Deploying Tearsheet Agent

The app is a static React front end (`web/`) plus four small serverless functions (`api/`). Vercel's free plan runs both from this repository with no other services.

## What you need

1. A Vercel account (sign in with GitHub).
2. An OpenRouter API key **with a credit limit**. Create a separate key for the public app at openrouter.ai → Keys, and set its limit to what you're willing to spend (an analysis costs about $0.20–0.75 depending on the model; Claude Sonnet 5.5, the default, is about $0.31).
3. A contact string for SEC EDGAR, for example `Tearsheet Agent your.email@example.com`. SEC asks automated clients to identify themselves this way.

## Steps

1. Go to vercel.com → **Add New → Project** and import `siduhash/credit-tearsheet-agent`.
2. Leave the framework preset as detected; `vercel.json` sets the build command (`npm run build`) and output folder (`web/dist`).
3. Under **Environment Variables**, add:
   - `OPENROUTER_API_KEY` = the key from step 2 above
   - `SEC_USER_AGENT` = the contact string
4. Click **Deploy**. The first build takes about a minute. Vercel gives you a URL such as `credit-tearsheet-agent.vercel.app`; you can rename it under Settings → Domains.

Every push to `main` redeploys automatically.

## Checking it works

- Open `/api/status` on your URL. It should say `"edgar": true, "extraction": true`.
- In the app, search "Ranpak", open the company, and click **Analyze this agreement**. It should finish in under a minute.

## Limits built in

- **Spend.** The OpenRouter key's own credit limit is the hard ceiling. On top of that, each visitor can run about ten analyses an hour (`api/extract.js`), and each server instance at most 700 model calls an hour.
- **SEC fair access.** Requests to EDGAR are spaced at least 150 ms apart and cached by Vercel's CDN (exhibits for 30 days, search results for 6 hours).
- **Time.** Functions may run up to 300 seconds, enough for the slowest model (Gemini, about 70 seconds per call).

## Running it locally

```bash
cp .env.example .env.local   # fill in the two values
npm install
npm run build
npm start                    # http://localhost:5180
```

For front-end work with hot reload, run `npm start` in one terminal and `npm run dev:web` in another; Vite proxies `/api` to the local server.
