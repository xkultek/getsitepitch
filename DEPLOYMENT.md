# GetSitePitch deployment

## Supabase

1. Back up the database.
2. Review and run `database/schema.sql` in the Supabase SQL Editor.
3. Enable email/password authentication.
4. Set the Supabase Site URL and allowed redirect URLs to the deployed frontend origin and `/app.html`.
5. Never expose a service-role key in frontend code.

## Cloudflare Worker

The Worker configuration is in `worker/wrangler.toml`. From the `worker/` directory:

```sh
npx wrangler login
npx wrangler deploy
```

The expected API origin is `https://sitepitch-api.getsitepitch.workers.dev`. Health endpoint: `/api/health`.

Add the exact production frontend origin to `ALLOWED_ORIGINS` in `worker/wrangler.toml` before deploying if it differs from the configured Pages/Netlify origins. Optional PageSpeed support requires `npx wrangler secret put PAGESPEED_API_KEY`.

## Frontend

Deploy the repository root as a static site. No build command is required. For Cloudflare Pages, use the repository root as the project root, no build command, and `.` as the build output directory. For Netlify, use the repository root as the base directory and `.` as the publish directory. The published root must contain `index.html`, `app.html`, and `assets/`.

## Launch verification

- Landing page loads with no missing stylesheet.
- Log in / create account works with Supabase Auth.
- Worker health endpoint returns JSON with `ok: true`.
- A signed-in user can scan a public HTTPS website and see its report.
- Confirm scan persistence and quotas against the live Supabase schema.
- Test that one account cannot access another account's data.

## Billing boundary

Razorpay checkout, order creation, signature verification, webhook processing and paid-plan activation are not implemented. Keep payment collection disabled.
