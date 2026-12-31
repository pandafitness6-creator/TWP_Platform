-- TRAIN WITH PANDA · The 14-day rule: a buyer who never chooses a password (migration 053).
--  1. The switch "start_rule" in panda_private.access_switches, OFF. Only npm run startrule:on|off:<env> changes it; it needs
--     renewals and refunds on, because a refunded order must never begin. The website has its own switch.
--  2. Only orders that the website marks (start_rule in create_client) while both switches are on: their buyers could read the rule
--     before they paid. Orders from before never begin by themselves.
--  3. Reminders with a new link of 7 days, on days 3, 7 and 12 after the payment, as notices of 052: each is given out once. The
--     older links stop working.
--  4. 14 days after the payment the access begins, with the full days of the package (access_tick: every 15 minutes with pg_cron,
--     and every time the website asks). Never when no reminder went out: then two days after the first one. An account that was
--     made more than a day after the payment counts from that day.
--  5. Then one more email with a link: "started".
-- Nothing begins and nobody is reminded who has chosen a password, is paused or archived, has a last day from the coach, or whose
-- order was refunded in full or has a refund that waits for the coach.
-- Re-runs change nothing. After any re-run of 051 or 052, re-run 053.
begin;
do $migration$
begin
 if to_regprocedure('panda_private.notices_now(uuid,uuid)') is null then raise exception 'Migration 052 (access notices) is not installed; review migration 053'; end if;
 if to_regprocedure('panda_private.start_signup_access(uuid,boolean)') is null then raise exception 'Migration 027 (access start) is not installed; review migration 053'; end if;
end $migration$;

-- 1. The switch ----------------------------------------------------------------------------------------------------------------
alter table panda_private.access_switches add column if not exists start_rule boolean not null default false;
create or replace function panda_private.access_switch(p_name text, p_on boolean) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare s jsonb;
begin
 if p_on is null or not exists(select 1 from pg_catalog.pg_attribute a where a.attrelid='panda_private.access_switches'::regclass and a.attname=p_name and a.attnum>0 and not a.attisdropped and a.attname not in ('id','updated_at')) then raise exception 'Unknown switch'; end if;
 select to_jsonb(w)-'id'-'updated_at' into s from panda_private.access_switches w;
 if p_on and p_name not in ('renewals','refunds') and not (s->>'renewals')::boolean then raise exception 'Switch renewals on first.'; end if;
 if p_on and p_name='start_rule' and not (s->>'refunds')::boolean then raise exception 'Switch refunds on first.'; end if;
 execute format('update panda_private.access_switches set %I=$1,updated_at=now()',p_name) using p_on;
 select to_jsonb(w)-'id'-'updated_at' into s from panda_private.access_switches w;
 return s||case when p_on and p_name not in ('renewals','refunds') then jsonb_build_object('clock',panda_private.access_clock()) else '{}'::jsonb end;
end $$;
create or replace function panda_private.start_on() returns boolean
language sql stable security definer set search_path='' as $$ select w.start_rule and w.renewals and w.refunds from panda_private.access_switches w $$;
-- True: the buyer could read the rule before paying.
alter table public.panda_signups add column if not exists start_rule boolean not null default false;
do $migration$
begin
 alter table panda_private.access_notices drop constraint if exists access_notices_kind_check;
 alter table panda_private.access_notices add constraint access_notices_kind_check check (kind in ('end_14','end_7','end_2','setup_3','setup_7','setup_12','started'));
end $migration$;

-- 2. Who it is for ----------------------------------------------------------------------------------------------------------------
create or replace function panda_private.start_refunded(p_ref text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from panda_private.order_refunds f where f.order_ref=p_ref and (f.state='waiting' or f.kind='refund' and f.is_full))
$$;
-- The order of a client whose access will begin by itself; no row when it will not.
create or replace function panda_private.start_waits(p_client uuid) returns setof public.panda_signups
language sql stable security definer set search_path='' as $$
 select s.* from public.panda_signups s join public.panda_accounts a on a.user_id=s.user_id
 where panda_private.start_on() and s.user_id=p_client and s.start_rule and s.state='created' and s.access_started_at is null
  and a.role='client' and a.active and a.must_change_password and a.access_expires_on is null and not panda_private.start_refunded(s.order_ref)
  and exists(select 1 from public.panda_records r where r.kind='clients' and r.id=p_client::text and r.data->>'status' is distinct from 'archived')
$$;
create or replace function panda_private.first_reminder(p_client uuid) returns timestamptz
language sql stable security definer set search_path='' as $$
 select min(n.claimed_at) from panda_private.access_notices n where n.client_id=p_client and n.kind like 'setup\_%' and n.claimed_at is not null
$$;
-- 14 days after the payment, and at least two days after the first reminder.
create or replace function panda_private.start_at(s public.panda_signups) returns timestamptz
language sql stable security definer set search_path='' as $$
 select greatest(s.access_start_due_at,coalesce(panda_private.first_reminder(s.user_id),now())+interval '2 days')
$$;
create or replace function panda_private.starts_on(p_ref text) returns date
language sql stable security definer set search_path='' as $$
 select (panda_private.start_at(s) at time zone panda_private.default_timezone())::date from public.panda_signups s
 where s.order_ref=p_ref and s.start_rule and s.access_started_at is null and s.state in ('claimed','created') and panda_private.start_on()
$$;

-- 3. The day it begins ----------------------------------------------------------------------------------------------------------------
create or replace function panda_private.start_due() returns integer
language plpgsql volatile security definer set search_path='' as $$
declare r record; n integer:=0;
begin
 for r in select s.order_ref,s.user_id from public.panda_signups x cross join lateral panda_private.start_waits(x.user_id) s
  where x.start_rule and x.state='created' and x.access_started_at is null and x.access_start_due_at<=now() and panda_private.first_reminder(x.user_id) is not null and panda_private.start_at(s)<=now() loop
  begin
   -- The steps of a first password (027), without the password: the account stays locked until the client chooses one.
   perform panda_private.start_signup_access(r.user_id,false);
   update panda_private.access_history h set change=jsonb_build_object('how','rule') where h.client_id=r.user_id and h.order_ref=r.order_ref and h.kind='order';
   n:=n+1;
  exception when others then raise warning 'An access did not begin by itself: %',sqlstate; end;
 end loop;
 return n;
end $$;
-- 051's clock, with the days that begin by themselves.
create or replace function panda_private.access_tick() returns integer
language plpgsql volatile security definer set search_path='' as $$
declare r record; n integer;
begin
 perform pg_advisory_xact_lock(hashtext('panda_signup'));
 n:=panda_private.start_due();
 for r in select a.user_id from public.panda_accounts a cross join lateral (select panda_private.access_parts(a.user_id) p) h
  where a.role='client' and jsonb_typeof(h.p)='array' and exists(select 1 from jsonb_array_elements(h.p) x where x ? 'pkg' and (x->>'from')::date<=panda_private.access_today(a.user_id)) loop
  begin
   if panda_private.access_flip(r.user_id) then n:=n+1; end if;
  exception when others then raise warning 'A package did not begin: %',sqlstate; end;
 end loop;
 return n;
end $$;

-- 4. The emails --------------------------------------------------------------------------------------------------------------------------
create or replace function panda_private.setup_notice(p_client uuid, p_except uuid) returns table(kind text, for_date date)
language sql stable security definer set search_path='' as $$
 select x.kind,x.for_date from (
  select case when now()>=s.access_start_due_at-interval '2 days' then 'setup_12' when now()>=s.access_start_due_at-interval '7 days' then 'setup_7' when now()>=s.access_start_due_at-interval '11 days' then 'setup_3' end kind,
   (s.access_start_due_at at time zone panda_private.default_timezone())::date for_date from panda_private.start_waits(p_client) s
  union all
  select 'started',(s.access_start_due_at at time zone panda_private.default_timezone())::date from public.panda_signups s join public.panda_accounts a on a.user_id=s.user_id
  where panda_private.start_on() and s.user_id=p_client and s.start_rule and s.state='created' and a.active and a.must_change_password and a.access_expires_on>=panda_private.access_today(p_client)
   and not panda_private.start_refunded(s.order_ref) and exists(select 1 from panda_private.access_history h where h.client_id=p_client and h.order_ref=s.order_ref and h.change->>'how'='rule')
   and exists(select 1 from public.panda_records r where r.kind='clients' and r.id=p_client::text and r.data->>'status' is distinct from 'archived')) x
 where x.kind is not null
  and not exists(select 1 from panda_private.access_notices n where n.client_id=p_client and n.id is distinct from p_except and n.claimed_at is not null
   and array_position(array['setup_3','setup_7','setup_12','started'],n.kind)>=array_position(array['setup_3','setup_7','setup_12','started'],x.kind))
  -- A link of the last hours stays: the client may be choosing the password at this moment.
  and not exists(select 1 from public.panda_setup_tokens t where t.user_id=p_client and t.id is distinct from p_except and t.created_at>now()-interval '12 hours')
$$;
create or replace function panda_private.notices_now(p_client uuid, p_except uuid) returns table(kind text, for_date date)
language sql stable security definer set search_path='' as $$
 select e.kind,e.for_date from panda_private.expiry_notice(p_client,p_except) e union all select s.kind,s.for_date from panda_private.setup_notice(p_client,p_except) s
$$;
create or replace function panda_private.notices_on() returns boolean
language sql stable security definer set search_path='' as $$ select panda_private.expiry_on() or panda_private.start_on() $$;
-- The link of a notice has the number of the notice, so the same claim gets the same link again.
create or replace function panda_private.setup_answer(n panda_private.access_notices, p_token_hash text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare s public.panda_signups; t public.panda_setup_tokens; ends date;
begin
 select * into s from public.panda_signups x where x.user_id=n.client_id and x.state='created';
 select * into t from public.panda_setup_tokens x where x.id=n.id;
 if t.id is null then
  update public.panda_setup_tokens set revoked_at=now() where user_id=n.client_id and revoked_at is null and finished_at is null;
  insert into public.panda_setup_tokens(id,user_id,token_hash,purpose,order_ref,expires_at) values(n.id,n.client_id,p_token_hash,'resend',s.order_ref,now()+interval '7 days') returning * into t;
 end if;
 select a.access_expires_on into ends from public.panda_accounts a where a.user_id=n.client_id;
 return jsonb_build_object('setup',true,'setup_expires_at',t.expires_at,'order_ref',s.order_ref,'username',s.username,'expires_on',ends,'starts_on',panda_private.starts_on(s.order_ref),
  'package',(select r.data->>'name' from public.panda_records r where r.kind='packages' and r.id=(select c.data->>'package_id' from public.panda_records c where c.kind='clients' and c.id=n.client_id::text)));
end $$;
create or replace function panda_private.notice_answer(n panda_private.access_notices, p_token_hash text) returns jsonb
language sql volatile security definer set search_path='' as $$ select case when n.kind like 'end\_%' then panda_private.expiry_answer(n) else panda_private.setup_answer(n,p_token_hash) end $$;

-- 5. The website's calls ----------------------------------------------------------------------------------------------------------------------
create or replace function public.panda_order_begin(p_order_ref text, p_email text, p_name text, p_slug text, p_request_hash text,
 p_paid_at timestamptz, p_amount numeric, p_currency text, p_max_per_hour integer, p_renewals boolean, p_renew_ref uuid, p_start_rule boolean) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare r jsonb;
begin
 r:=public.panda_order_begin(p_order_ref,p_email,p_name,p_slug,p_request_hash,p_paid_at,p_amount,p_currency,p_max_per_hour,p_renewals,p_renew_ref);
 if r->>'code'='proceed' and coalesce(p_start_rule,false) and panda_private.start_on() then
  -- The account is late (the portal was away, or the coach had to decide first): the 14 days count from now.
  update public.panda_signups s set start_rule=true,access_start_due_at=case when now()>s.paid_at+interval '1 day' then now()+interval '14 days' else s.access_start_due_at end
  where s.order_ref=p_order_ref and s.access_started_at is null and not s.start_rule;
 end if;
 return case when r->>'code' in ('proceed','already_created') then r||jsonb_strip_nulls(jsonb_build_object('starts_on',panda_private.starts_on(p_order_ref))) else r end;
end $$;
-- For a new link (resend_setup): the day in that email.
create or replace function public.panda_signup_starts_on(p_order_ref text) returns text
language sql stable security definer set search_path='' as $$ select to_char(panda_private.starts_on(p_order_ref),'YYYY-MM-DD') $$;

-- 6. The coach sees the day on the client's page ------------------------------------------------------------------------------------------------
do $migration$
declare def text; f constant regprocedure:='public.panda_access_history(uuid)'::regprocedure; anchor constant text:=$p$  'unstarted',panda_private.access_unstarted(p_client),$p$; marker constant text:='-- Panda 14-day rule: the day it begins by itself (053).';
begin
 select pg_get_functiondef(f) into def;
 if position(marker in def)=0 then
  if (length(def)-length(replace(def,anchor,'')))/length(anchor)<>1 then raise exception 'Unexpected panda_access_history() source; review migration 053'; end if;
  execute replace(def,anchor,anchor||$p$
  $p$||marker||$p$
  'starts_on',(select (panda_private.start_at(s) at time zone panda_private.default_timezone())::date from panda_private.start_waits(p_client) s),$p$);
 end if;
end $migration$;

-- 7. Privileges ------------------------------------------------------------------------------------------------------------------------------------
do $migration$
declare f record;
begin
 for f in select p.oid::regprocedure::text sig,n.nspname ns from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='panda_private' and p.proname in ('access_switch','start_on','start_refunded','start_waits','first_reminder','start_at','starts_on','start_due','access_tick','setup_notice','notices_now','notices_on','setup_answer','notice_answer')
   or n.nspname='public' and p.proname in ('panda_order_begin','panda_signup_starts_on') loop
  execute 'revoke all on function '||f.sig||' from public, anon, authenticated, service_role';
  if f.ns='public' then execute 'grant execute on function '||f.sig||' to service_role'; end if;
 end loop;
end $migration$;
commit;
