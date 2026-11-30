# GetSitePitch deployment checklist

This release is a static frontend, an authenticated Cloudflare Worker API, and a Supabase database. Use the files in this bundle as one matched release; do not mix them with the older `0.1.0` Worker source.

## 1. Supabase (one-time setup)

1. Open the Supabase project `funwsaaunjywnamertvw`.
2. Back up the database before changing its schema.
3. If the production schema has not already been applied, review and run `database/schema.sql` in the Supabase SQL Editor. It creates the tables, RLS policies, signup workspace trigger, quota functions and scan persistence functions used by Worker `0.3.0`.
4. In Authentication → URL Configuration, set the Site URL to the exact deployed frontend origin and add that origin plus `/app.html` as an allowed redirect URL. Email/password sign-in and email confirmation must be enabled.
5. Do not paste a service-role key into any frontend file. The `sb_publishable_...` key in this bundle is a public client key; authorization is enforced with the signed-in user's JWT and RLS.

## 2. Cloudflare Worker

The configured Worker name and API address are:

- Worker: `sitepitch-api`
- API origin: `https://sitepitch-api.getsitepitch.workers.dev`
- Health check: `https://sitepitch-api.getsitepitch.workers.dev/api/health`

The supplied `worker/wrangler.toml` contains the Supabase project URL, publishable key and two known frontend origins (`https://getsitepitch.pages.dev` and `https://getsitepitch.netlify.app`). If the live frontend uses a different custom domain, add that exact origin to `ALLOWED_ORIGINS` before deployment.

From the `worker` directory, run:

```powershell
npx wrangler login
npx wrangler deploy
```

If already logged in, `npx wrangler deploy` is sufficient. A successful health check returns JSON with `ok: true` and version `0.3.0`.

Optional PageSpeed integration (not required for normal scans):

```powershell
npx wrangler secret put PAGESPEED_API_KEY
```

## 3. Cloudflare Pages frontend

Publish the contents of the `frontend/` directory. For a GitHub-connected Cloudflare Pages project with the repository root as the project root, use:

- Framework preset: `None`
- Build command: leave blank
- Build output directory: `frontend`

If Cloudflare Pages is configured with `frontend` as its root directory, use `.` as the output directory instead. The deployed site should contain `index.html`, `app.html`, and `assets/` at its root.

## 4. Final smoke test

1. Open the public site and click Log in.
2. Create a test account; confirm the email if confirmation is enabled.
3. Sign in and verify the workspace loads.
4. Open `https://sitepitch-api.getsitepitch.workers.dev/api/health` in a browser; it must return the `0.3.0` health response.
5. Run a scan on a public HTTPS website. Verify the report appears and the scan is present after signing out and back in.
6. Create a proposal and save branding. With the schema applied and RLS active, both should sync to the signed-in account; local copies remain as a fallback.
7. Test a second account to confirm it cannot see the first account's scans, proposals or branding.
8. Confirm the free-plan quota is enforced by the database.

## 5. Billing boundary

Razorpay checkout, order creation, signature verification, webhook processing and paid subscription activation are not implemented in this release. Keep payments disabled and do not accept money until those server-side flows and real webhook tests are completed.
