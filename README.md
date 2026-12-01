# GetSitePitch — XKULTEK

GetSitePitch is a static website intelligence workspace with a Supabase-authenticated Cloudflare Worker API.

## Repository layout

- `index.html` — public landing page.
- `app.html` — authenticated workspace shell.
- `assets/css/landing.css` — landing page styles.
- `assets/js/app.js` — workspace authentication, navigation, scans, reports and proposal editor.
- `worker/src/index.js` — Cloudflare Worker API.
- `worker/wrangler.toml` — Worker deployment configuration.
- `database/schema.sql` — Supabase schema and policies.
- `database/razorpay-migration.sql` — secure Razorpay billing tables/functions.
- `tests/worker-smoke.mjs` — Worker smoke tests.

## Deploy

1. Back up the Supabase project and review/run `database/schema.sql` in its SQL editor.
2. Configure Supabase Auth email/password and the production Site URL plus redirect URLs.
3. From `worker/`, run `npx wrangler login` and `npx wrangler deploy`.
4. Deploy the repository root to Cloudflare Pages with no build command and output directory `/` (or connect the repository root as the project root). The root contains `index.html`, `app.html`, and `assets/`.
5. Ensure the deployed frontend origin is included in Worker `ALLOWED_ORIGINS`.
6. Open `/api/health` on the Worker and verify `ok: true`.

## Optional Google analytics integration

See [DEPLOYMENT.md](DEPLOYMENT.md) for Google OAuth setup, required APIs, database migration and Worker secrets. Google Search Console and GA4 are optional; each user authorizes access to their own properties.

## Local checks

Run `node --check assets/js/app.js`, `node --check worker/src/index.js`, and `node tests/worker-smoke.mjs`.

## Important limitations

Razorpay Orders checkout and server-side payment verification are implemented but remain inactive until the SQL migration and Worker secrets/webhook are configured. Pro purchases grant 30 days and require manual renewal; Lifetime grants 100 scans. PageSpeed is optional and requires a Worker secret. Website scanning inspects fetched HTML and is not a full browser-rendered audit. Review the security notes before operating a public scanning service.
