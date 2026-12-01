# GetSitePitch fixed bundle — change summary

## Updated

- Replaced the workspace page with the authenticated GetSitePitch app shell (email/password registration, sign-in, password reset, sign-out).
- Corrected the frontend Worker URL to `https://sitepitch-api.getsitepitch.workers.dev`.
- Added bearer-token authentication to scan calls and remote scan-history/quota refresh.
- Removed the browser-only 3-scan hard stop; server-side Supabase functions now enforce scan rate limits and plan quotas.
- Added database persistence for completed scan reports and findings.
- Hardened RLS: users cannot update their own app role; plans are read-only to customers; scan/payment/subscription/credit writes are not available directly to the browser; webhook/admin/rate-limit tables have no client policies.
- Added profile/workspace provisioning on Supabase Auth signup.
- Added request streaming size enforcement and explicit partial-scan reporting when the HTML cap is reached.
- Updated brand labels, deployment docs and security notes.

## Still not enabled

- Razorpay checkout/order creation, payment signature verification, webhook processing and subscription activation.
- Cloud persistence for proposals and branding (these remain scoped to the signed-in browser on that device).
- Full DNS pinning/egress isolation for outbound website scans. The Worker blocks private/reserved literals and common internal hostnames, but standard Worker `fetch` does not pin a DNS answer.
- A complete admin dashboard, transactional email provider and full legal/compliance pages.

## Validation performed

- `node --check` passed for frontend JavaScript and Worker JavaScript.
- Both HTML documents parsed successfully with Python's HTML parser.
- `wrangler.toml` parsed successfully with Python's TOML parser.
- The SQL was reviewed structurally but not executed against the live Supabase database. Back up the database and test the SQL before applying it to production.

## Launch-readiness patch (30 November 2026)

- Made the frontend use the fixed trusted Worker origin for both workspace refresh and scans, and automatically resets obsolete or malformed Worker URLs saved in browser storage. This prevents an old local setting from sending requests to a stale hostname.
- Added user-visible API connection feedback so DNS/network/Worker connectivity failures are not silently hidden in the console.
- Added Supabase-backed proposal and branding synchronization using the existing `proposals` and `branding` tables and their owner-scoped RLS policies. Local copies are retained as a fallback and local-only proposals are migrated on sync.
- Updated the settings copy and deployment documentation.
- Added automated Worker smoke tests covering health, CORS, authentication, workspace snapshot, scan persistence, quota enforcement, private-IP blocking and unknown routes.

## Validation after patch

- `node --check frontend/assets/js/app.js` passed.
- `node --check worker/src/index.js` passed.
- `node tests/worker-smoke.mjs` passed.
- Both HTML files parsed with Python's HTML parser.
- `worker/wrangler.toml` parsed with Python's TOML parser.
- Live Cloudflare/Supabase deployment and live database schema execution were not verifiable from this environment. Do not interpret local smoke tests as proof that production accounts, DNS, email confirmation or the live database are configured correctly.


## Unified Google analytics workspace (1 December 2026)

- Added optional Google OAuth for Search Console and GA4 using read-only scopes.
- Added one-time OAuth state validation and AES-256-GCM encryption for stored Google tokens.
- Added property discovery and selection, token refresh, disconnect, and custom date-range comparisons.
- Added Search Console clicks, impressions, CTR, average position, queries and pages; GA4 users, sessions, engaged sessions, engagement rate, page views, conversions, channels and landing pages.
- Added a combined printable analytics report and deployment instructions.
- Added Supabase migration. Google Cloud OAuth setup and Worker secrets are required before live account connections work.
- API health version advanced to 0.5.0.
- Frontend and Worker JavaScript syntax parsing passed after the integration patch. Live Google OAuth, Google API permissions, Supabase migration, Razorpay test payments and production deployment have not been exercised.
