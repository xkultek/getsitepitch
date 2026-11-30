# Security notes

- Never expose Supabase service-role keys, Razorpay secret keys, webhook secrets or PageSpeed keys in frontend files or `[vars]`.
- The Supabase publishable key is designed for public clients; RLS and user JWTs provide authorization.
- Scan requests require a Supabase access token and are limited in PostgreSQL per user.
- Scan quota checks and scan persistence execute in one security-definer transaction.
- Client roles cannot update `profiles.role`; direct client writes to scan jobs/results/issues, subscriptions, payments, credits, webhook events and admin logs are denied by RLS.
- URL redirects are revalidated. Private/reserved IP literals and common internal hostnames are blocked. Standard Worker fetch does not provide reliable DNS pinning; use an egress proxy for stronger SSRF guarantees.
- Razorpay is not wired in this release. Do not accept payment until signed webhook verification and idempotency are implemented.
