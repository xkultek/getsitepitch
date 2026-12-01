-- Run this migration once in Supabase SQL Editor after the base schema.
-- Razorpay one-time checkout ledger. Pro purchase grants 30 days; Lifetime grants 100 scans.
alter table public.payments add column if not exists plan_code text;
create index if not exists payments_user_created_idx on public.payments(user_id,created_at desc);

create or replace function public.create_pending_razorpay_payment(
 p_user_id uuid,p_order_id text,p_amount_minor bigint,p_currency text,p_plan_code text
) returns jsonb language plpgsql security definer set search_path=public as $$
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
end $$;

create or replace function public.activate_razorpay_payment(
 p_user_id uuid,p_order_id text,p_payment_id text
) returns jsonb language plpgsql security definer set search_path=public as $$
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
end $$;

revoke all on function public.create_pending_razorpay_payment(uuid,text,bigint,text,text) from public,anon,authenticated;
revoke all on function public.activate_razorpay_payment(uuid,text,text) from public,anon,authenticated;
grant execute on function public.create_pending_razorpay_payment(uuid,text,bigint,text,text) to service_role;
grant execute on function public.activate_razorpay_payment(uuid,text,text) to service_role;
