import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const source = await readFile(new URL('../worker/src/index.js', import.meta.url), 'utf8');
const billingSql = await readFile(new URL('../database/razorpay-migration.sql', import.meta.url), 'utf8');
const schemaSql = await readFile(new URL('../database/schema.sql', import.meta.url), 'utf8');
const appSource = await readFile(new URL('../assets/js/app.js', import.meta.url), 'utf8');
const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const { default: worker } = await import(moduleUrl);

// Static regression guards for the Google reporting and payment webhook fixes.
assert.equal((source.match(/function gscRows\(/g) || []).length, 1, 'Google Search Console row formatter must have one canonical definition');
assert.match(source, /ctr \(%\)/, 'Search Console CTR table values must be explicitly percentage-scaled');
assert.match(source, /new Date\(d\+"T00:00:00Z"\)/, 'Google report dates must reject impossible calendar dates');
assert.match(source, /readLimitedBody\(request,262144\)/, 'Razorpay webhook bodies must be size-limited');
for (const sql of [billingSql, schemaSql]) {
  assert.match(sql, /pg_advisory_xact_lock\(hashtextextended\(p_user_id::text,0\)\)/, 'Razorpay activations must serialize per user');
  assert.match(sql, /provider_payment_id is distinct from p_payment_id/i, 'Repeated activation must match the original Razorpay payment ID');
  assert.match(sql, /PAYMENT_ORDER_CONFLICT/, 'Existing Razorpay order IDs must be checked for owner and price conflicts');
}
assert.match(appSource, /resetPasswordForEmail\(/, 'Forgot-password must send a Supabase recovery email');
assert.match(appSource, /PASSWORD_RECOVERY/, 'Password recovery callback must open the new-password form');
const ORIGIN = 'https://getsitepitch.netlify.app';
const ENV = {
  ALLOWED_ORIGINS: 'https://getsitepitch.pages.dev,https://getsitepitch.netlify.app',
  SUPABASE_URL: 'https://project.example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_only'
};

function req(path, { method = 'GET', origin = ORIGIN, token, body } = {}) {
  const headers = new Headers();
  if (origin) headers.set('Origin', origin);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  return new Request(`https://worker.test${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

let calls = [];
let quotaRemaining = 3;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  calls.push(url);
  if (url.endsWith('/auth/v1/user')) return Response.json({ id: 'user-123', email: 'test@example.com' });
  if (url.endsWith('/rpc/check_scan_rate_limit')) return Response.json(true);
  if (url.endsWith('/rpc/get_my_scan_usage')) return Response.json({ used: 3 - quotaRemaining, limit: 3, remaining: quotaRemaining, plan: 'free' });
  if (url.endsWith('/rpc/get_my_workspace_snapshot')) return Response.json({ scans: [], usage: { used: 0, limit: 3, remaining: 3, plan: 'free' } });
  if (url.endsWith('/rpc/record_scan_report')) return Response.json({ scan_id: 'scan-123', used: 1, limit: 3, remaining: 2, plan_code: 'free' });
  if (url === 'https://example.com/') return new Response('<!doctype html><html><head><title>Example</title><meta name="description" content="Example site"><meta name="viewport" content="width=device-width"></head><body><h1>Example</h1><a href="mailto:hello@example.com">Contact</a></body></html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
  throw new Error(`Unexpected outbound fetch: ${url}`);
};

// Public health endpoint.
{
  const res = await worker.fetch(req('/api/health'), ENV);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.version, '0.6.0');
  assert.equal(body.integrations.supabaseAuth, true);
  assert.equal(body.integrations.razorpayCheckout, false);
  assert.equal(body.integrations.googleOAuth, false);
  assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
}

// CORS preflight permits configured frontend origins and rejects unknown origins.
{
  const allowed = await worker.fetch(req('/api/scan', { method: 'OPTIONS' }), ENV);
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), ORIGIN);
  const blocked = await worker.fetch(req('/api/scan', { method: 'OPTIONS', origin: 'https://attacker.example' }), ENV);
  assert.equal(blocked.status, 403);
}

// Protected endpoints require a Supabase bearer token.
{
  const scan = await worker.fetch(req('/api/scan', { method: 'POST', body: { url: 'https://example.com' } }), ENV);
  assert.equal(scan.status, 401);
  const workspace = await worker.fetch(req('/api/workspace'), ENV);
  assert.equal(workspace.status, 401);
}

// Workspace snapshot is authenticated and returns the database payload.
{
  const res = await worker.fetch(req('/api/workspace', { token: 'valid.test.token' }), ENV);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(body.scans, []);
  assert.equal(body.usage.remaining, 3);
}

// Authenticated scan exercises Supabase validation, rate limit, quota, page fetch and persistence.
{
  calls = [];
  const res = await worker.fetch(req('/api/scan', { method: 'POST', token: 'valid.test.token', body: { url: 'https://example.com' } }), ENV);
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.scan.id, 'scan-123');
  assert.equal(body.usage.remaining, 2);
  assert.equal(body.report.url, 'https://example.com/');
  assert.ok(calls.some(x => x.endsWith('/rpc/check_scan_rate_limit')));
  assert.ok(calls.some(x => x.endsWith('/rpc/record_scan_report')));
}

// Exhausted plans are rejected before target fetching.
{
  quotaRemaining = 0;
  calls = [];
  const res = await worker.fetch(req('/api/scan', { method: 'POST', token: 'valid.test.token', body: { url: 'https://example.com' } }), ENV);
  assert.equal(res.status, 429);
  assert.ok(!calls.includes('https://example.com/'));
  quotaRemaining = 3;
}

// Private-network targets are rejected and never fetched.
{
  calls = [];
  const res = await worker.fetch(req('/api/scan', { method: 'POST', token: 'valid.test.token', body: { url: 'http://127.0.0.1' } }), ENV);
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.match(body.error, /hostname is not allowed/i);
  assert.ok(!calls.includes('http://127.0.0.1/'));
}

// Google integration endpoints remain protected by Supabase authentication.
{
  const connect = await worker.fetch(req('/api/google/connect', { method: 'POST', body: {} }), ENV);
  assert.equal(connect.status, 401);
  const status = await worker.fetch(req('/api/google/status'), ENV);
  assert.equal(status.status, 401);
}

// Unknown routes return JSON 404.
{
  const res = await worker.fetch(req('/missing'), ENV);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'Not found' });
}

console.log('Worker smoke tests passed: health, CORS, auth, workspace snapshot, scan persistence, quota enforcement, SSRF guard, 404.');
