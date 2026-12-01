# GetSitePitch deployment

## Supabase

1. Back up the database.
2. For a fresh installation, run `database/schema.sql` (it includes the billing and Google OAuth tables/functions). If the base schema was installed before billing, run `database/razorpay-migration.sql`. If Google OAuth tables do not yet exist, also run `database/google-analytics-migration.sql`.
3. Enable email/password authentication.
4. Set the Supabase Site URL and allowed redirect URLs to `https://getsitepitch.pages.dev` and `https://getsitepitch.pages.dev/app.html`.
5. Never expose a service-role key in frontend code.

## Cloudflare Worker

The Worker configuration is in `worker/wrangler.toml`. From the `worker/` directory:

```sh
npx wrangler login
npx wrangler deploy
```

The expected API origin is `https://sitepitch-api.getsitepitch.workers.dev`. Health endpoint: `/api/health`.

Add the exact production frontend origin to `ALLOWED_ORIGINS` in `worker/wrangler.toml` before deploying if it differs from the configured Pages/Netlify origins. Configure these secrets from `worker/` (never commit them):

```sh
npx wrangler secret put RAZORPAY_KEY_ID
npx wrangler secret put RAZORPAY_KEY_SECRET
npx wrangler secret put RAZORPAY_WEBHOOK_SECRET
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put PAGESPEED_API_KEY
```

`SUPABASE_SERVICE_ROLE_KEY` is the Supabase project service-role secret and must remain Worker-only. The PageSpeed key is optional; without it, performance is explicitly shown as unmeasured.

In the Razorpay Dashboard, create a webhook pointing to `https://sitepitch-api.getsitepitch.workers.dev/api/razorpay/webhook`, set the same webhook secret you configured above, and subscribe to `payment.captured`. The frontend origin must be `https://getsitepitch.pages.dev` in `ALLOWED_ORIGINS`.

## Frontend

Deploy the repository root as a static site. No build command is required. For Cloudflare Pages, use the repository root as the project root, no build command, and `.` as the build output directory. For Netlify, use the repository root as the base directory and `.` as the publish directory. The published root must contain `index.html`, `app.html`, and `assets/`.

## Launch verification

- Landing page loads with no missing stylesheet.
- Log in / create account works with Supabase Auth.
- Worker health endpoint returns JSON with `ok: true`.
- A signed-in user can scan a public HTTPS website and see its report.
- Confirm scan persistence and quotas against the live Supabase schema.
- Test that one account cannot access another account's data.
- Complete a Razorpay test-mode purchase and verify the payment row, webhook and plan quota before switching to live keys.

## Billing behaviour and limitations

Razorpay Orders checkout is implemented for one-time purchases: Pro is ₹499 for 30 days (manual renewal; no automatic recurring charge), and Lifetime is ₹1,499 for 100 scans. The Worker creates orders, verifies checkout signatures server-side, and processes signed `payment.captured` webhooks. Paid access is activated only by the server-side database function. Do not launch payments until the SQL migration is applied and all four Razorpay/Supabase Worker secrets plus the Razorpay webhook are configured and tested in Razorpay test mode. Use live keys only after successful test-mode verification.


## Optional Google Search Console + GA4 integration

Before users can connect:

1. Confirm `google_oauth_states` and `google_connections` exist in Supabase. Fresh installs created from the current `database/schema.sql` already include them; older installs must apply `database/google-analytics-migration.sql` once.
2. In Google Cloud Console, enable **Google Search Console API**, **Google Analytics Data API**, and **Google Analytics Admin API**.
3. Configure the OAuth consent screen. Add test users while testing. The requested Search Console and Analytics reporting scopes access private user data; complete Google's verification requirements before offering authorization to the public.
4. Create an OAuth client ID with application type **Web application**. Add this exact authorized redirect URI: `https://sitepitch-api.getsitepitch.workers.dev/api/google/callback`.
5. Configure these Worker secrets from the `worker/` directory:
   ```sh
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   npx wrangler secret put GOOGLE_TOKEN_ENCRYPTION_KEY
   ```
   Generate the encryption key as a base64-encoded 32-byte value, for example `openssl rand -base64 32`. Store it securely; losing it makes stored Google refresh tokens unreadable.
6. The existing `SUPABASE_SERVICE_ROLE_KEY` Worker secret is also required and must never be exposed in frontend code.
7. Deploy the Worker and frontend. Users open **SEO & Analytics**, connect Google, and select one Search Console property and one GA4 property.

The default frontend callback is `https://getsitepitch.pages.dev/app.html#analytics`. Set the Worker variable `GOOGLE_FRONTEND_URL` if your production frontend uses a different URL. The callback endpoint uses `GOOGLE_REDIRECT_URI` when supplied; otherwise it derives `https://sitepitch-api.getsitepitch.workers.dev/api/google/callback` from the request. The redirect URI must exactly match the URI registered in Google Cloud Console.

Tokens are encrypted with AES-256-GCM before being stored in Supabase, and the integration requests read-only scopes. Search Console and GA4 metrics remain separate in reports. The report includes current-versus-previous period KPIs, daily trend rows, top queries, top pages, traffic channels and landing pages. CTR in query/page/daily tables is formatted as a percentage. Google may require OAuth app verification before external users can authorize these scopes.
