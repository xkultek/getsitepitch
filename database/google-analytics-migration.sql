-- Google Search Console + GA4 optional OAuth integrations.
-- Run once in Supabase SQL Editor after the existing base schema.
create table if not exists public.google_oauth_states (
 state_hash text primary key, user_id uuid not null references auth.users(id) on delete cascade,
 expires_at timestamptz not null, created_at timestamptz not null default now()
);
create index if not exists google_oauth_states_expiry_idx on public.google_oauth_states(expires_at);
create table if not exists public.google_connections (
 user_id uuid primary key references auth.users(id) on delete cascade, email text,
 encrypted_tokens text not null, token_iv text not null, expires_at timestamptz, scopes text,
 selected_sc_site text, selected_ga4_property text,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.google_oauth_states enable row level security;
alter table public.google_connections enable row level security;
-- No client policies: OAuth state and encrypted credentials are Worker/service-role only.
