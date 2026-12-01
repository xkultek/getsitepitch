-- GetSitePitch production foundation. Run in Supabase SQL Editor on the project database.
create extension if not exists pgcrypto;
do $$ begin create type public.app_role as enum ('user','admin'); exception when duplicate_object then null; end $$;
do $$ begin create type public.scan_status as enum ('queued','running','completed','failed'); exception when duplicate_object then null; end $$;
do $$ begin create type public.subscription_status as enum ('trialing','active','past_due','cancelled','expired'); exception when duplicate_object then null; end $$;

create table if not exists public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 full_name text, company_name text, country text, preferred_currency text not null default 'INR',
 timezone text not null default 'Asia/Kolkata', role public.app_role not null default 'user',
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.workspaces (
 id uuid primary key default gen_random_uuid(), name text not null,
 owner_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now()
);
create table if not exists public.workspace_members (
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 role text not null check(role in ('owner','admin','member','viewer')),
 primary key(workspace_id,user_id)
);
create table if not exists public.plans (
 id uuid primary key default gen_random_uuid(), code text unique not null, name text not null,
 currency text not null, amount_minor bigint not null default 0 check(amount_minor>=0),
 monthly_scan_limit integer, lifetime_credits integer, features jsonb not null default '{}'::jsonb,
 active boolean not null default true
);
create table if not exists public.subscriptions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 plan_id uuid not null references public.plans(id), provider text, provider_subscription_id text,
 status public.subscription_status not null default 'trialing', current_period_start timestamptz,
 current_period_end timestamptz, cancel_at_period_end boolean not null default false,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.payments (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 provider text not null, provider_payment_id text, provider_order_id text,
 amount_minor bigint not null check(amount_minor>=0), currency text not null,
 status text not null check(status in ('created','authorized','captured','failed','refunded','partially_refunded')),
 created_at timestamptz not null default now()
);
create unique index if not exists payments_provider_payment_unique on public.payments(provider,provider_payment_id) where provider_payment_id is not null;
create unique index if not exists payments_provider_order_unique on public.payments(provider,provider_order_id) where provider_order_id is not null;
create table if not exists public.usage_credits (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 credits integer not null, source text not null, expires_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists public.scan_jobs (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 workspace_id uuid references public.workspaces(id) on delete set null, url text not null,
 status public.scan_status not null default 'queued', scanner_version text, error_code text, error_message text,
 created_at timestamptz not null default now(), completed_at timestamptz
);
create table if not exists public.scan_results (
 id uuid primary key default gen_random_uuid(), scan_id uuid unique not null references public.scan_jobs(id) on delete cascade,
 overall_score integer check(overall_score between 0 and 100), category_scores jsonb not null default '{}'::jsonb,
 summary text, metrics jsonb not null default '{}'::jsonb, recommendation_version text,
 created_at timestamptz not null default now()
);
create table if not exists public.scan_issues (
 id uuid primary key default gen_random_uuid(), scan_id uuid not null references public.scan_jobs(id) on delete cascade,
 category text not null, severity text not null check(severity in ('critical','high','medium','low')),
 title text not null, evidence text, explanation text, recommendation text, service_category text,
 reviewed_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists public.proposals (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 workspace_id uuid references public.workspaces(id) on delete set null, scan_id uuid references public.scan_jobs(id) on delete set null,
 client_name text, client_website text, title text not null, content jsonb not null default '{}'::jsonb,
 currency text not null default 'INR', total_minor bigint not null default 0,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.branding (
 user_id uuid primary key references auth.users(id) on delete cascade,
 company_name text, logo_path text, website text, email text, phone text, brand_color text,
 address text, signature text, updated_at timestamptz not null default now()
);
create table if not exists public.report_exports (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 scan_id uuid not null references public.scan_jobs(id) on delete cascade, storage_path text not null,
 created_at timestamptz not null default now()
);
create table if not exists public.webhook_events (
 id uuid primary key default gen_random_uuid(), provider text not null, event_id text not null,
 event_type text not null, processed_at timestamptz, payload jsonb,
 unique(provider,event_id)
);
create table if not exists public.admin_logs (
 id uuid primary key default gen_random_uuid(), admin_id uuid not null references auth.users(id),
 action text not null, target_type text, target_id text, details jsonb, created_at timestamptz not null default now()
);
create table if not exists public.api_rate_limits (
 user_id uuid primary key references auth.users(id) on delete cascade,
 window_started_at timestamptz not null default now(), request_count integer not null default 0
);

create index if not exists scan_jobs_user_created_idx on public.scan_jobs(user_id,created_at desc);
create index if not exists proposals_user_created_idx on public.proposals(user_id,created_at desc);
create index if not exists subscriptions_user_status_idx on public.subscriptions(user_id,status);
create index if not exists scan_issues_scan_idx on public.scan_issues(scan_id,severity);

-- Keep updated_at reliable.
create or replace function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at=now(); return new; end $$;
do $$ declare t text; begin foreach t in array array['profiles','subscriptions','proposals','branding'] loop
 execute format('drop trigger if exists %I_set_updated_at on public.%I',t,t);
 execute format('create trigger %I_set_updated_at before update on public.%I for each row execute function public.set_updated_at()',t,t);
end loop; end $$;

-- Provision a basic profile and private workspace on signup. Role is never taken from user metadata.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
declare wid uuid;
begin
 insert into public.profiles(id,full_name) values(new.id, nullif(new.raw_user_meta_data->>'full_name','')) on conflict(id) do nothing;
 insert into public.workspaces(name,owner_id) values(coalesce(nullif(new.raw_user_meta_data->>'full_name',''),'My')||' workspace',new.id) returning id into wid;
 insert into public.workspace_members(workspace_id,user_id,role) values(wid,new.id,'owner') on conflict do nothing;
 return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- RLS: customers can read their own records; sensitive writes are performed through constrained RPCs or trusted backend code.
do $$ declare t text; begin foreach t in array array['profiles','workspaces','workspace_members','plans','subscriptions','payments','usage_credits','scan_jobs','scan_results','scan_issues','proposals','branding','report_exports','webhook_events','admin_logs','api_rate_limits'] loop
 execute format('alter table public.%I enable row level security',t);
end loop; end $$;

-- Remove prior permissive policies before installing the known-safe set.
do $$ declare p record; begin for p in select schemaname,tablename,policyname from pg_policies where schemaname='public' and tablename = any(array['profiles','workspaces','workspace_members','plans','subscriptions','payments','usage_credits','scan_jobs','scan_results','scan_issues','proposals','branding','report_exports','webhook_events','admin_logs','api_rate_limits']) loop
 execute format('drop policy if exists %I on %I.%I',p.policyname,p.schemaname,p.tablename);
end loop; end $$;
create policy profile_owner_select on public.profiles for select to authenticated using(auth.uid()=id);
create policy profile_owner_update on public.profiles for update to authenticated using(auth.uid()=id) with check(auth.uid()=id);
revoke update on public.profiles from authenticated;
revoke update(role) on public.profiles from authenticated;
grant update(full_name,company_name,country,preferred_currency,timezone) on public.profiles to authenticated;
create policy workspace_owner_select on public.workspaces for select to authenticated using(auth.uid()=owner_id);
create policy workspace_owner_update on public.workspaces for update to authenticated using(auth.uid()=owner_id) with check(auth.uid()=owner_id);
create policy workspace_member_select on public.workspace_members for select to authenticated using(auth.uid()=user_id);
create policy plans_active_select on public.plans for select to authenticated using(active=true);
create policy subscription_owner_select on public.subscriptions for select to authenticated using(auth.uid()=user_id);
create policy payment_owner_select on public.payments for select to authenticated using(auth.uid()=user_id);
create policy credits_owner_select on public.usage_credits for select to authenticated using(auth.uid()=user_id);
create policy scan_owner_select on public.scan_jobs for select to authenticated using(auth.uid()=user_id);
create policy result_owner_select on public.scan_results for select to authenticated using(exists(select 1 from public.scan_jobs s where s.id=scan_id and s.user_id=auth.uid()));
create policy issues_owner_select on public.scan_issues for select to authenticated using(exists(select 1 from public.scan_jobs s where s.id=scan_id and s.user_id=auth.uid()));
create policy proposal_owner_all on public.proposals for all to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id and (scan_id is null or exists(select 1 from public.scan_jobs s where s.id=scan_id and s.user_id=auth.uid())) and (workspace_id is null or exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=auth.uid())));
create policy branding_owner_all on public.branding for all to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);
create policy exports_owner_select on public.report_exports for select to authenticated using(auth.uid()=user_id);
-- No direct client policies on webhook_events, admin_logs or api_rate_limits.

-- Atomic per-user scan rate limiter. Returns false when the rolling window is exhausted.
create or replace function public.check_scan_rate_limit(p_max_requests integer default 10,p_window_seconds integer default 60)
returns boolean language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); n integer;
begin
 if uid is null then raise exception 'AUTH_REQUIRED'; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 insert into public.api_rate_limits(user_id,window_started_at,request_count) values(uid,now(),1)
 on conflict(user_id) do update set
 window_started_at=case when api_rate_limits.window_started_at + make_interval(secs=>greatest(1,least(p_window_seconds,3600))) <= now() then now() else api_rate_limits.window_started_at end,
 request_count=case when api_rate_limits.window_started_at + make_interval(secs=>greatest(1,least(p_window_seconds,3600))) <= now() then 1 else api_rate_limits.request_count+1 end
 returning request_count into n;
 return n<=greatest(1,least(p_max_requests,100));
end $$;

-- Persist a completed scan and enforce the user's plan quota in the same transaction.
create or replace function public.record_scan_report(p_url text,p_scanner_version text,p_report jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 uid uuid:=auth.uid(); plan_limit integer; life_limit integer; period_start timestamptz; used_count integer;
 plan_code text; scan_uuid uuid; issue jsonb; report_score integer;
begin
 if uid is null then raise exception 'AUTH_REQUIRED'; end if;
 if p_report is null or jsonb_typeof(p_report)<>'object' then raise exception 'INVALID_REPORT'; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select p.monthly_scan_limit,p.lifetime_credits,p.code,coalesce(s.current_period_start,s.created_at,date_trunc('month',now()))
 into plan_limit,life_limit,plan_code,period_start
 from public.subscriptions s join public.plans p on p.id=s.plan_id
 where s.user_id=uid and s.status in ('active','trialing') and (s.current_period_end is null or s.current_period_end>now())
 order by s.created_at desc limit 1;
 if not found then
   select monthly_scan_limit,lifetime_credits,code into plan_limit,life_limit,plan_code from public.plans where code='free' and active=true limit 1;
   period_start:=date_trunc('month',now());
 end if;
 if plan_limit is not null then
   select count(*)::integer into used_count from public.scan_jobs where user_id=uid and created_at>=coalesce(period_start,date_trunc('month',now())) and status='completed';
   if used_count>=plan_limit then raise exception 'SCAN_QUOTA_EXCEEDED'; end if;
 elsif life_limit is not null then
   select count(*)::integer into used_count from public.scan_jobs where user_id=uid and created_at>=period_start and status='completed';
   if used_count>=life_limit then raise exception 'SCAN_QUOTA_EXCEEDED'; end if;
 else
   raise exception 'PLAN_NOT_CONFIGURED';
 end if;
 report_score:=nullif(p_report->>'score','')::integer;
 insert into public.scan_jobs(user_id,url,status,scanner_version,completed_at)
 values(uid,p_url,'completed',p_scanner_version,now()) returning id into scan_uuid;
 insert into public.scan_results(scan_id,overall_score,category_scores,summary,metrics,recommendation_version)
 values(scan_uuid,report_score,coalesce(p_report->'categoryScores','{}'::jsonb),p_report->>'summary',coalesce(p_report->'metrics','{}'::jsonb),p_scanner_version);
 for issue in select value from jsonb_array_elements(coalesce(p_report->'issues','[]'::jsonb)) loop
   insert into public.scan_issues(scan_id,category,severity,title,evidence,explanation,recommendation,service_category)
   values(scan_uuid,coalesce(issue->>'category','general'),
     case when issue->>'severity' in ('critical','high','medium','low') then issue->>'severity' else 'medium' end,
     left(coalesce(issue->>'title','Potential improvement'),240),issue->>'evidence',issue->>'explanation',issue->>'recommendation',issue->>'service');
 end loop;
 used_count:=used_count+1;
 return jsonb_build_object('scan_id',scan_uuid,'used',used_count,'limit',coalesce(plan_limit,life_limit),'remaining',greatest(0,coalesce(plan_limit,life_limit)-used_count),'plan_code',coalesce(plan_code,'free'));
end $$;



create or replace function public.get_my_scan_usage()
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); plan_limit integer; life_limit integer; plan_code text; period_start timestamptz; used_count integer;
begin
 if uid is null then raise exception 'AUTH_REQUIRED'; end if;
 select p.monthly_scan_limit,p.lifetime_credits,p.code,coalesce(s.current_period_start,s.created_at,date_trunc('month',now()))
 into plan_limit,life_limit,plan_code,period_start
 from public.subscriptions s join public.plans p on p.id=s.plan_id
 where s.user_id=uid and s.status in ('active','trialing') and (s.current_period_end is null or s.current_period_end>now())
 order by s.created_at desc limit 1;
 if not found then
   select monthly_scan_limit,lifetime_credits,code into plan_limit,life_limit,plan_code from public.plans where code='free' and active=true limit 1;
   period_start:=date_trunc('month',now());
 end if;
 if plan_limit is not null then
   select count(*)::integer into used_count from public.scan_jobs where user_id=uid and created_at>=coalesce(period_start,date_trunc('month',now())) and status='completed';
 elsif life_limit is not null then
   select count(*)::integer into used_count from public.scan_jobs where user_id=uid and created_at>=period_start and status='completed';
 else used_count:=0; end if;
 return jsonb_build_object('used',coalesce(used_count,0),'limit',coalesce(plan_limit,life_limit,3),'remaining',greatest(0,coalesce(plan_limit,life_limit,3)-coalesce(used_count,0)),'plan',coalesce(plan_code,'free'));
end $$;
revoke all on function public.get_my_scan_usage() from public,anon;
grant execute on function public.get_my_scan_usage() to authenticated;

-- Return the signed-in user's saved scans and authoritative quota snapshot.
create or replace function public.get_my_workspace_snapshot(p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); plan_limit integer; life_limit integer; plan_code text; period_start timestamptz; used_count integer; scan_list jsonb;
begin
 if uid is null then raise exception 'AUTH_REQUIRED'; end if;
 select p.monthly_scan_limit,p.lifetime_credits,p.code,coalesce(s.current_period_start,s.created_at,date_trunc('month',now()))
 into plan_limit,life_limit,plan_code,period_start
 from public.subscriptions s join public.plans p on p.id=s.plan_id
 where s.user_id=uid and s.status in ('active','trialing') and (s.current_period_end is null or s.current_period_end>now())
 order by s.created_at desc limit 1;
 if not found then
   select monthly_scan_limit,lifetime_credits,code into plan_limit,life_limit,plan_code from public.plans where code='free' and active=true limit 1;
   period_start:=date_trunc('month',now());
 end if;
 if plan_limit is not null then
   select count(*)::integer into used_count from public.scan_jobs where user_id=uid and created_at>=coalesce(period_start,date_trunc('month',now())) and status='completed';
 elsif life_limit is not null then
   select count(*)::integer into used_count from public.scan_jobs where user_id=uid and created_at>=period_start and status='completed';
 else
   used_count:=0;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',q.id,'url',q.url,'score',q.overall_score,'categoryScores',q.category_scores,
   'summary',q.summary,'metrics',q.metrics,'createdAt',q.created_at,'issues',q.issues
 ) order by q.created_at desc),'[]'::jsonb) into scan_list
 from (
   select s.id,s.url,r.overall_score,r.category_scores,r.summary,r.metrics,s.created_at,
     coalesce((select jsonb_agg(jsonb_build_object(
       'category',i.category,'severity',i.severity,'title',i.title,'evidence',i.evidence,
       'explanation',i.explanation,'recommendation',i.recommendation,'service',i.service_category
     ) order by case i.severity when 'critical' then 1 when 'high' then 2 when 'medium' then 3 else 4 end)
       from public.scan_issues i where i.scan_id=s.id),'[]'::jsonb) as issues
   from public.scan_jobs s left join public.scan_results r on r.scan_id=s.id
   where s.user_id=uid and s.status='completed'
   order by s.created_at desc limit greatest(1,least(p_limit,100))
 ) q;
 return jsonb_build_object(
   'scans',scan_list,
   'usage',jsonb_build_object('used',coalesce(used_count,0),'limit',coalesce(plan_limit,life_limit,3),
     'remaining',greatest(0,coalesce(plan_limit,life_limit,3)-coalesce(used_count,0)),'plan',coalesce(plan_code,'free'))
 );
end $$;
revoke all on function public.get_my_workspace_snapshot(integer) from public,anon;
grant execute on function public.get_my_workspace_snapshot(integer) to authenticated;

revoke all on function public.check_scan_rate_limit(integer,integer) from public,anon;
revoke all on function public.record_scan_report(text,text,jsonb) from public,anon;
grant execute on function public.check_scan_rate_limit(integer,integer) to authenticated;
grant execute on function public.record_scan_report(text,text,jsonb) to authenticated;

insert into public.plans(code,name,currency,amount_minor,monthly_scan_limit,lifetime_credits,features) values
('free','Free','INR',0,3,null,'{"basic_reports":true,"proposal_editor":"basic"}'),
('pro_inr','Pro','INR',49900,30,null,'{"detailed_reports":true,"branded_pdf":true,"proposal_editor":"full"}'),
('lifetime_inr','Lifetime','INR',149900,null,100,'{"detailed_reports":true,"branded_pdf":true,"proposal_editor":"full"}')
on conflict(code) do nothing;



-- Razorpay one-time checkout ledger. Pro purchase grants 30 days; Lifetime grants 100 scans.
alter table public.payments add column if not exists plan_code text;
create index if not exists payments_user_created_idx on public.payments(user_id,created_at desc);

create or replace function public.create_pending_razorpay_payment(
 p_user_id uuid,p_order_id text,p_amount_minor bigint,p_currency text,p_plan_code text
) returns jsonb language plpgsql security definer set search_path=public as $
declare
 expected_amount bigint;
 expected_currency text;
 payment_row public.payments%rowtype;
begin
 if p_user_id is null or nullif(btrim(p_order_id),'') is null then
   raise exception 'INVALID_PAYMENT_ORDER';
 end if;
 if p_plan_code not in ('pro_inr','lifetime_inr') then
   raise exception 'INVALID_PLAN';
 end if;
 select amount_minor,currency into expected_amount,expected_currency
 from public.plans where code=p_plan_code and active=true;
 if not found or expected_amount<>p_amount_minor or expected_currency<>p_currency then
   raise exception 'PLAN_PRICE_MISMATCH';
 end if;

 insert into public.payments(user_id,provider,provider_order_id,amount_minor,currency,status,plan_code)
 values(p_user_id,'razorpay',p_order_id,p_amount_minor,p_currency,'created',p_plan_code)
 on conflict(provider,provider_order_id) where provider_order_id is not null do nothing;

 select * into payment_row
 from public.payments
 where provider='razorpay' and provider_order_id=p_order_id
 for update;
 if not found
   or payment_row.user_id<>p_user_id
   or payment_row.amount_minor<>p_amount_minor
   or payment_row.currency<>p_currency
   or payment_row.plan_code is distinct from p_plan_code then
   raise exception 'PAYMENT_ORDER_CONFLICT';
 end if;
 if payment_row.status not in ('created','authorized') then
   raise exception 'PAYMENT_ORDER_NOT_OPEN';
 end if;
 return jsonb_build_object('ok',true);
end $;

create or replace function public.activate_razorpay_payment(
 p_user_id uuid,p_order_id text,p_payment_id text
) returns jsonb language plpgsql security definer set search_path=public as $
declare
 payment_row public.payments%rowtype;
 plan_row public.plans%rowtype;
 period_end timestamptz;
begin
 if p_user_id is null or nullif(btrim(p_order_id),'') is null or nullif(btrim(p_payment_id),'') is null then
   raise exception 'INVALID_PAYMENT_DETAILS';
 end if;

 -- Serialize subscription changes for this user, even when two distinct orders settle together.
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,0));

 select * into payment_row
 from public.payments
 where provider='razorpay' and provider_order_id=p_order_id and user_id=p_user_id
 for update;
 if not found then raise exception 'PAYMENT_ORDER_NOT_FOUND'; end if;

 if payment_row.status='captured' then
   if payment_row.provider_payment_id is distinct from p_payment_id then
     raise exception 'PAYMENT_ID_MISMATCH';
   end if;
   return jsonb_build_object('ok',true,'already_activated',true,'plan_code',payment_row.plan_code);
 end if;
 if payment_row.status not in ('created','authorized') then
   raise exception 'PAYMENT_NOT_PAYABLE';
 end if;

 select * into plan_row
 from public.plans where code=payment_row.plan_code and active=true;
 if not found or plan_row.amount_minor<>payment_row.amount_minor or plan_row.currency<>payment_row.currency then
   raise exception 'PLAN_PRICE_MISMATCH';
 end if;

 update public.payments
 set provider_payment_id=p_payment_id,status='captured'
 where id=payment_row.id;

 if plan_row.code='pro_inr' then
   period_end:=now()+interval '30 days';
 end if;

 update public.subscriptions
 set status='expired',updated_at=now()
 where user_id=p_user_id and status in ('active','trialing');

 insert into public.subscriptions(
   user_id,plan_id,provider,provider_subscription_id,status,current_period_start,current_period_end
 ) values(
   p_user_id,plan_row.id,'razorpay',p_payment_id,'active',now(),period_end
 );

 return jsonb_build_object('ok',true,'plan_code',plan_row.code,'current_period_end',period_end);
end $;

revoke all on function public.create_pending_razorpay_payment(uuid,text,bigint,text,text) from public,anon,authenticated;
revoke all on function public.activate_razorpay_payment(uuid,text,text) from public,anon,authenticated;
grant execute on function public.create_pending_razorpay_payment(uuid,text,bigint,text,text) to service_role;
grant execute on function public.activate_razorpay_payment(uuid,text,text) to service_role;


-- Google Search Console + GA4 OAuth storage (also available as a standalone migration).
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
