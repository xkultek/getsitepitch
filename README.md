# GetSitePitch — XKULTEK Digital Studio

GetSitePitch is a static frontend plus a Cloudflare Worker API and Supabase database. This bundle contains the reviewed source files and the first security/entitlement hardening pass.

## Project layout

- `frontend/index.html` — public marketing site.
- `frontend/app.html` — authenticated workspace (Supabase email/password sign-in, registration and password reset).
- `frontend/assets/js/app.js` — workspace application logic.
- `frontend/assets/css/` — marketing and workspace styles.
- `worker/src/index.js` — authenticated website scanner API.
- `worker/wrangler.toml` — Cloudflare Worker configuration.
- `database/schema.sql` — tables, RLS, signup provisioning, database-backed scan rate limits and atomic scan quota enforcement.

## Before deployment

1. Back up the existing Supabase database.
2. Review and run `database/schema.sql` in the Supabase SQL Editor. It creates/updates policies and functions; test it in a non-production project first if you have existing customer data.
3. In Supabase Auth, enable email/password and configure the Site URL plus redirect URLs for your actual Pages/custom domain.
4. In `worker/wrangler.toml`, set `ALLOWED_ORIGINS` to the exact frontend origin(s) you use. Add your final custom domain when it is live. The frontend uses `https://sitepitch-api.getsitepitch.workers.dev` by default.
5. Deploy the Worker from the `worker/` directory: `npx wrangler deploy`.
6. Optional: run `npx wrangler secret put PAGESPEED_API_KEY` from `worker/` to enable PageSpeed.
7. Deploy the contents of `frontend/` to Cloudflare Pages (or your existing static host). The app defaults to `https://sitepitch-api.getsitepitch.workers.dev`.

## Scan security and entitlements

- The scan endpoint requires a valid Supabase access token.
- Scan rate limiting is enforced in PostgreSQL per authenticated user (10 requests per 60-second window).
- Monthly scan quotas are checked and completed scans are persisted atomically in PostgreSQL. Free plan defaults to 3 scans/month; Pro is 30/month; Lifetime is 100 scans from its subscription start.
- Completed scans and quota snapshots are stored in Supabase. Proposals and branding are synchronized through Supabase tables with a browser-local fallback; scan entitlements are never trusted to localStorage.
- Worker validates URL schemes, credentials, ports, private/reserved host patterns and every redirect, and bounds request and fetched HTML sizes.

## Important limitations — do not accept payments yet

Razorpay checkout, payment signature verification, webhook processing, subscription activation, and a complete admin console are **not enabled** in this bundle. Proposal and branding cloud sync are supported by the authenticated Supabase client and RLS policies in the supplied schema. Do not advertise paid plans as purchasable or accept customer payments until the Razorpay server endpoints and webhook secret are configured and tested. No Razorpay key or webhook secret was provided in the source files, so none has been fabricated.

The scanner cannot pin DNS resolution to a validated IP address using the standard Worker `fetch` API. The code blocks private IP literals and common private/reserved hostnames and revalidates redirects, but this is not a complete DNS-rebinding/egress-isolation guarantee. For high-assurance production scanning, put outbound fetch behind an egress proxy with DNS/IP allowlisting.

## Local preview

Serve `frontend/` using a static server. For example:

```bash
cd frontend
python -m http.server 8080
```

Open `http://localhost:8080`. Add `http://localhost:8080` to `ALLOWED_ORIGINS` only for local development; do not leave development origins in production.


See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for the exact Cloudflare Pages settings, Worker commands and launch smoke test.
