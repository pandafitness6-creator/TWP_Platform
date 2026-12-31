-- TRAIN WITH PANDA · Emails before the access ends, and the Renew link (migration 052).
--  1. The switch "expiry_emails" in panda_private.access_switches, OFF. Only npm run expiry:on|off:<env> changes it; it needs
--     renewals on. The website has its own switch and sends the emails: the portal says who is due and sends none.
--  2. panda_private.access_notices: one row for each email, 14, 7 and 2 days before the last day. The website asks who is due
--     (panda_access_due: numbers and kinds only) and then takes one notice at a time (panda_notice_claim: the address, the
--     package, the date). A notice can be taken once. At that moment it is checked again, so nobody who has renewed, or whose
--     order waits, gets one. No API role can read the table.
--  3. Only the notice of today counts: when the website was away for a week, the earlier ones are not sent afterwards. A date
--     that moves by less than 14 days does not start the notices again.
--  4. The Renew link in the email carries the number of its notice. An order that comes with it belongs to that client, also
--     with another email at checkout (panda_order_begin with p_renew_ref, next to the one of 051).
-- Nobody gets one who is paused, archived, without an end date, without a first password, or without an address: the recovery
-- email, or the order's email until the client has chosen a password. The contact email is not used: clients can change it.
-- Re-runs change nothing. After any re-run of 051, re-run 052.
begin;
do $migration$
begin
 if to_regprocedure('panda_private.order_begin(text,text,text,text,text,timestamptz,numeric,text,integer,boolean,uuid)') is null then raise exception 'Migration 051 (package credit) is not installed; review migration 052'; end if;
end $migration$;

-- 1. The switch and the table ------------------------------------------------------------------------------------------------
alter table panda_private.access_switches add column if not exists expiry_emails boolean not null default false;
create table if not exists panda_private.access_notices (
 id uuid primary key default gen_random_uuid(),
 client_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 kind text not null check (kind in ('end_14','end_7','end_2')),
 for_date date not null,                -- the last day of access that the email is about
 claim uuid,                            -- the website's key for this email: the same key gets the same answer
 claimed_at timestamptz,
 created_at timestamptz not null default now(),
 unique (client_id,kind,for_date)
);
alter table panda_private.access_notices enable row level security;
revoke all on panda_private.access_notices from public, anon, authenticated, service_role;

-- 2. Who is due ------------------------------------------------------------------------------------------------------------------
create or replace function panda_private.notice_email(p_client uuid) returns text
language sql stable security definer set search_path='' as $$
 select coalesce((select r.email_norm from public.panda_recovery_emails r where r.user_id=p_client),
  (select s.email_norm from public.panda_signups s where s.user_id=p_client and s.state='created'))
$$;
-- Emails go out between 9 in the morning and 9 in the evening of the client.
create or replace function panda_private.notice_hour(p_client uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select extract(hour from now() at time zone coalesce((select a.timezone from public.panda_accounts a where a.user_id=p_client),panda_private.default_timezone())) between 9 and 20
$$;
-- An order of this client that the coach still has to decide about.
create or replace function panda_private.order_waits(p_client uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from panda_private.access_orders o where o.state='waiting' and (o.wanted=p_client or exists(select 1 from panda_private.order_matches(o.email_norm) m where m.client_id=p_client)))
$$;
create or replace function panda_private.expiry_on() returns boolean
language sql stable security definer set search_path='' as $$ select w.expiry_emails and w.renewals from panda_private.access_switches w $$;
-- The notice of today, if there is one. p_except: the notice itself, when it is checked again. The last day itself has none.
create or replace function panda_private.expiry_notice(p_client uuid, p_except uuid) returns table(kind text, for_date date)
language sql stable security definer set search_path='' as $$
 select 'end_'||x.stage,a.access_expires_on from public.panda_accounts a
 cross join lateral (select case when d.n between 1 and 2 then 2 when d.n between 3 and 7 then 7 when d.n between 8 and 14 then 14 end stage from (select a.access_expires_on-panda_private.access_today(a.user_id) n) d) x
 where panda_private.expiry_on() and a.user_id=p_client and a.role='client' and a.active and x.stage is not null
  and exists(select 1 from public.panda_records r where r.kind='clients' and r.id=a.user_id::text and r.data->>'status' is distinct from 'archived')
  and panda_private.notice_email(a.user_id) is not null and not panda_private.order_waits(a.user_id)
  and not exists(select 1 from panda_private.access_notices n where n.client_id=a.user_id and n.id is distinct from p_except and n.claimed_at is not null
   and n.kind like 'end\_%' and substr(n.kind,5)::integer<=x.stage and abs(n.for_date-a.access_expires_on)<14)
$$;
-- Every notice of a client that is due now. A later migration adds more kinds.
create or replace function panda_private.notices_now(p_client uuid, p_except uuid) returns table(kind text, for_date date)
language sql stable security definer set search_path='' as $$ select e.kind,e.for_date from panda_private.expiry_notice(p_client,p_except) e $$;
create or replace function panda_private.notices_on() returns boolean
language sql stable security definer set search_path='' as $$ select panda_private.expiry_on() $$;
-- Asked by the website every ten minutes. It also does the work of the clock (051), for a database without pg_cron.
create or replace function public.panda_access_due() returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
 perform panda_private.access_tick();
 delete from panda_private.access_notices n where n.claimed_at is null and n.created_at<now()-interval '30 days';
 if panda_private.notices_on() then
  insert into panda_private.access_notices(client_id,kind,for_date)
  select a.user_id,e.kind,e.for_date from public.panda_accounts a cross join lateral panda_private.notices_now(a.user_id,null) e
  where a.role='client' and a.active and panda_private.notice_hour(a.user_id) on conflict do nothing;
 end if;
 return jsonb_build_object('expiry',panda_private.expiry_on(),'notices',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'kind',x.kind) order by x.for_date,x.id) from (
  select n.id,n.kind,n.for_date from panda_private.access_notices n cross join lateral panda_private.notices_now(n.client_id,n.id) e
  where n.claimed_at is null and e.kind=n.kind and e.for_date=n.for_date and panda_private.notice_hour(n.client_id) order by n.for_date,n.id limit 50) x),'[]'::jsonb));
end $$;

-- 3. One notice ------------------------------------------------------------------------------------------------------------------
-- What Renew should open: the product of the client's last order for the package of the last day. exact false: the length is not
-- known (added by hand, or another package since), and the website shows the lengths of that package.
create or replace function panda_private.renew_product(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare st jsonb:=panda_private.access_state(p_client); pkg text; o record; other text;
begin
 pkg:=coalesce(st->'parts'->-1->>'pkg',st->>'pkg');
 select x.slug,x.currency into o from (
   select a.slug,a.currency,a.paid_at,a.package_id,a.order_ref from panda_private.access_orders a where a.client_id=p_client and a.state='applied'
   union all select s.slug,s.currency,s.paid_at,s.package_id,s.order_ref from public.panda_signups s where s.user_id=p_client and s.state in ('created','completed') and not exists(select 1 from panda_private.access_orders a where a.order_ref=s.order_ref)) x
  join public.panda_signup_products p on p.slug=x.slug and p.active and p.package_id=pkg
  where x.package_id=pkg and not exists(select 1 from panda_private.order_refunds f where f.order_ref=x.order_ref and f.is_full and f.state='applied') order by x.paid_at desc limit 1;
 if o.slug is null then select p.slug into other from public.panda_signup_products p where p.active and p.package_id=pkg order by p.access_days limit 1; end if;
 return jsonb_build_object('package',(select r.data->>'name' from public.panda_records r where r.kind='packages' and r.id=pkg),'slug',coalesce(o.slug,other),'exact',o.slug is not null,'currency',o.currency);
end $$;
-- What the email needs. p_token_hash: for notices with a setup link (a later migration).
create or replace function panda_private.expiry_answer(n panda_private.access_notices) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('expires_on',n.for_date,'days_left',n.for_date-panda_private.access_today(n.client_id),
  'setup_completed',not exists(select 1 from public.panda_signups s where s.user_id=n.client_id and s.state='created'))||panda_private.renew_product(n.client_id)
$$;
create or replace function panda_private.notice_answer(n panda_private.access_notices, p_token_hash text) returns jsonb
language sql volatile security definer set search_path='' as $$ select panda_private.expiry_answer(n) $$;
create or replace function public.panda_notice_claim(p_id uuid, p_claim uuid, p_token_hash text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare n panda_private.access_notices;
begin
 perform pg_advisory_xact_lock(hashtext('panda_signup'));
 select * into n from panda_private.access_notices where id=p_id for update;
 if n.id is null or p_claim is null or n.claim is distinct from p_claim and n.claim is not null
  or not exists(select 1 from panda_private.notices_now(n.client_id,n.id) e where e.kind=n.kind and e.for_date=n.for_date) then return jsonb_build_object('code','notice_gone'); end if;
 update panda_private.access_notices set claim=p_claim,claimed_at=coalesce(claimed_at,now()) where id=n.id;
 return jsonb_build_object('code','notice','kind',n.kind,'email',panda_private.notice_email(n.client_id),
  'name',(select r.data->>'name' from public.panda_records r where r.kind='clients' and r.id=n.client_id::text))||panda_private.notice_answer(n,p_token_hash);
end $$;

-- 4. An order from the Renew link ----------------------------------------------------------------------------------------------------
create or replace function public.panda_order_begin(p_order_ref text, p_email text, p_name text, p_slug text, p_request_hash text,
 p_paid_at timestamptz, p_amount numeric, p_currency text, p_max_per_hour integer, p_renewals boolean, p_renew_ref uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare who uuid;
begin
 perform pg_advisory_xact_lock(hashtext('panda_signup'));
 select n.client_id into who from panda_private.access_notices n where n.id=p_renew_ref and n.kind like 'end\_%';
 -- Renewals were switched off since: the coach adds the days by hand, and no second account is made under another email.
 if who is not null and not (coalesce(p_renewals,false) and (select w.renewals from panda_private.access_switches w))
  and not exists(select 1 from public.panda_signups s where s.order_ref=p_order_ref) and not exists(select 1 from panda_private.access_orders o where o.order_ref=p_order_ref) then return jsonb_build_object('code','email_exists'); end if;
 return panda_private.order_begin(p_order_ref,p_email,p_name,p_slug,p_request_hash,p_paid_at,p_amount,p_currency,p_max_per_hour,p_renewals,who);
end $$;

-- 5. Privileges ------------------------------------------------------------------------------------------------------------------------
do $migration$
declare f record;
begin
 for f in select p.oid::regprocedure::text sig,n.nspname ns from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='panda_private' and p.proname in ('notice_email','notice_hour','order_waits','expiry_notice','expiry_on','notices_now','notices_on','expiry_answer','notice_answer','renew_product')
   or n.nspname='public' and p.proname in ('panda_access_due','panda_notice_claim','panda_order_begin') loop
  execute 'revoke all on function '||f.sig||' from public, anon, authenticated, service_role';
  if f.ns='public' then execute 'grant execute on function '||f.sig||' to service_role'; end if;
 end loop;
end $migration$;
commit;
