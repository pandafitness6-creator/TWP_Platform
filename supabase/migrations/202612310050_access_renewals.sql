-- TRAIN WITH PANDA · Renewals, refunds and the history of a client's access (migration 050).
--  1. panda_private.access_switches: renewals and refunds, both OFF. Only npm run renewals:on|off:<env> and
--     refunds:on|off:<env> change them. With both off the website gets the answers it gets today.
--  2. panda_private.access_history: every change of a client's last day of access (access_expires_on), whoever made it. A
--     trigger on the client's record writes it in the same transaction, so nothing changes the date without a line here.
--     Lines are never changed or erased; "Undo" adds a line.
--  3. panda_private.access_orders: one row per website order that did not simply make a new account. order_ref is the key: an
--     order that is there already is answered with its first result and never adds days again. The first order of a client
--     stays in panda_signups (026), and both tables are read under the same lock.
--  4. panda_private.order_refunds: one row per order, kind and amount refunded so far. A full refund that comes before its
--     order stops that order.
--  5. panda_order_begin / panda_order_refund: called by the panda-signup function (service role) only.
--  6. panda_access_*: what the coach sees and does. Coach only. Every one that adds, moves or undoes checks that the coach
--     looked at the newest state, so a second click changes nothing.
-- WHO IS IT? An order belongs to a client when its email is that client's recovery email (037) or the email of an earlier
-- order of theirs. The contact email on the profile is NOT enough: a client can edit it and two clients can share it. Then,
-- and for an archived client, another package or a client without an end date, the order waits for the coach.
-- A client that was deleted can buy again as a new client (panda_signup_begin, patched below; no switch).
-- Safe to re-run. If 026 is ever re-run, re-run 050 afterwards.
begin;
do $migration$
declare def text; anchor constant text:=$p$  if exists(select 1 from public.panda_records r where r.kind='clients' and lower(btrim(r.data->>'email'))=p_email)
     or exists(select 1 from public.panda_signups x where x.email_norm=p_email and x.state<>'failed') then$p$;
 marker constant text:='-- Panda renewals: a deleted client, or an order the coach said is a new client, may sign up (050).';
begin
 if to_regprocedure('panda_private.start_signup_access(uuid,boolean)') is null then raise exception 'Migration 027 (access start) is not installed; review migration 050'; end if;
 if to_regclass('public.panda_recovery_emails') is null then raise exception 'Migration 037 (recovery email) is not installed; review migration 050'; end if;
 select pg_get_functiondef('public.panda_extend_access(uuid,integer)'::regprocedure) into def;
 if position($p$expires:=case when cur is null or cur<today then today-1 else cur end+n;$p$ in def)=0 then raise exception 'panda_extend_access() is not the version migration 050 expects; review migration 050'; end if;
 select pg_get_functiondef('public.panda_signup_begin(text,text,text,text,text,timestamptz,numeric,text,integer)'::regprocedure) into def;
 if position(marker in def)=0 and (length(def)-length(replace(def,anchor,'')))/length(anchor)<>1 then raise exception 'Unexpected panda_signup_begin() source; review migration 050'; end if;
end $migration$;

-- 1. Tables ------------------------------------------------------------------------------------------------------------
create table if not exists panda_private.access_switches (
 id boolean primary key default true check (id),
 renewals boolean not null default false,
 refunds boolean not null default false,
 updated_at timestamptz not null default now()
);
insert into panda_private.access_switches(id) values(true) on conflict do nothing;

create table if not exists panda_private.access_history (
 id bigint generated always as identity primary key,
 client_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 at timestamptz not null default now(),
 -- order: a website order; refund: its days taken back; days: the coach added days; date: the coach chose a date;
 -- moved_out/moved_in: an order given to another client; undo: a line put back.
 kind text not null check (kind in ('order','refund','days','date','undo','moved_out','moved_in')),
 order_ref text,
 days integer,                 -- signed; null when it cannot be counted (to or from "no end date")
 before date,
 after date,
 by_user uuid references public.panda_accounts(user_id) on delete set null,   -- null: the website
 undoes bigint references panda_private.access_history(id) on delete cascade
);
create index if not exists access_history_client on panda_private.access_history(client_id,id desc);
create index if not exists access_history_by on panda_private.access_history(by_user) where by_user is not null;
create unique index if not exists access_history_undoes on panda_private.access_history(undoes) where undoes is not null;
-- An order can add its days once. The database refuses a second line even if everything above it were wrong.
create unique index if not exists access_history_order on panda_private.access_history(order_ref) where kind='order';

create table if not exists panda_private.access_orders (
 order_ref text primary key check (order_ref ~ '^[A-Za-z0-9._:-]{1,100}$'),
 -- waiting: for the coach; released: the coach said "a new client"; queued: starts with the client's first password;
 -- applied; closed: nothing to add; cancelled: refunded first.
 state text not null check (state in ('waiting','released','queued','applied','closed','cancelled')),
 reason text check (reason in ('contact_email','several','archived','other_package','no_end_date','undone')),
 client_id uuid references public.panda_accounts(user_id) on delete set null,
 email_norm text,
 name text,
 slug text not null,
 package_id text,
 access_days integer not null check (access_days between 1 and 3660),
 request_hash text not null,
 paid_at timestamptz not null,
 amount numeric check (amount>=0),
 currency text check (currency ~ '^[A-Z]{3}$'),
 expires_on date,
 decided_by uuid references public.panda_accounts(user_id) on delete set null,
 decided_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists access_orders_client on panda_private.access_orders(client_id);
create index if not exists access_orders_email on panda_private.access_orders(email_norm);
create index if not exists access_orders_by on panda_private.access_orders(decided_by) where decided_by is not null;
create index if not exists access_orders_open on panda_private.access_orders(state) where state in ('waiting','released','queued');

create table if not exists panda_private.order_refunds (
 id bigint generated always as identity primary key,
 order_ref text not null check (order_ref ~ '^[A-Za-z0-9._:-]{1,100}$'),
 kind text not null check (kind in ('refund','dispute')),
 refunded numeric not null check (refunded>0),
 total numeric not null check (total>0),
 currency text not null check (currency ~ '^[A-Z]{3}$'),
 is_full boolean not null,
 -- applied: the days are gone; waiting: for the coach; noted: no order with days here (yet); closed: the coach left the
 -- access as it was; replaced: a later refund of the same order speaks for it.
 state text not null check (state in ('applied','waiting','noted','closed','replaced')),
 client_id uuid references public.panda_accounts(user_id) on delete set null,
 days_removed integer not null default 0,
 expires_on date,
 decided_by uuid references public.panda_accounts(user_id) on delete set null,
 decided_at timestamptz,
 created_at timestamptz not null default now(),
 unique (order_ref,kind,refunded)
);
create index if not exists order_refunds_client on panda_private.order_refunds(client_id);
create index if not exists order_refunds_by on panda_private.order_refunds(decided_by) where decided_by is not null;
create index if not exists order_refunds_waiting on panda_private.order_refunds(id) where state='waiting';

alter table panda_private.access_switches enable row level security;
alter table panda_private.access_history enable row level security;
alter table panda_private.access_orders enable row level security;
alter table panda_private.order_refunds enable row level security;
revoke all on panda_private.access_switches, panda_private.access_history, panda_private.access_orders, panda_private.order_refunds from public, anon, authenticated, service_role;

create or replace function panda_private.access_switch(p_name text, p_on boolean) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare s panda_private.access_switches;
begin
 if p_name not in ('renewals','refunds') or p_on is null then raise exception 'Unknown switch'; end if;
 update panda_private.access_switches set renewals=case when p_name='renewals' then p_on else renewals end,
  refunds=case when p_name='refunds' then p_on else refunds end,updated_at=now() returning * into s;
 return jsonb_build_object('renewals',s.renewals,'refunds',s.refunds);
end $$;

-- 2. The history writes itself --------------------------------------------------------------------------------------------
create or replace function panda_private.access_date(d jsonb) returns date
language sql immutable set search_path='' as $$ select nullif(btrim(coalesce(d->>'access_expires_on','')),'')::date $$;
create or replace function panda_private.access_today(p_client uuid) returns date
language sql stable security definer set search_path='' as $$
 select panda_private.local_today(coalesce((select a.timezone from public.panda_accounts a where a.user_id=p_client),panda_private.default_timezone()))
$$;

-- Who and why comes from the functions below, through a setting that lasts for one statement of theirs. Without it: a website
-- client's period that starts now (027), or else the coach who saved the client's profile.
create or replace function panda_private.log_access() returns trigger
language plpgsql security definer set search_path='' as $$
declare ctx jsonb:=nullif(current_setting('panda.access',true),'')::jsonb; b date; a date; s public.panda_signups; n integer;
begin
 if tg_op='UPDATE' then b:=panda_private.access_date(old.data); end if;
 a:=panda_private.access_date(new.data);
 if a is not distinct from b or not exists(select 1 from public.panda_accounts x where x.user_id=new.owner_id and x.role='client') then return null; end if;
 if ctx is null and auth.uid() is null then
  select * into s from public.panda_signups x where x.user_id=new.owner_id and x.state in ('created','completed') and x.access_started_at is null;
  if s.order_ref is not null then ctx:=jsonb_build_object('kind','order','order_ref',s.order_ref,'days',s.access_days); end if;
 end if;
 n:=case when ctx ? 'days' then (ctx->>'days')::integer when a is null or b is null then null else a-greatest(b,panda_private.access_today(new.owner_id)-1) end;
 insert into panda_private.access_history(client_id,kind,order_ref,days,before,after,by_user,undoes)
 values(new.owner_id,coalesce(ctx->>'kind','date'),ctx->>'order_ref',n,b,a,auth.uid(),(ctx->>'undoes')::bigint);
 return null;
end $$;
-- After panda_client_access_sync (022), which refuses a date that is not one.
drop trigger if exists panda_client_access_written on public.panda_records;
create trigger panda_client_access_written after insert or update of data on public.panda_records
for each row when (new.kind='clients') execute function panda_private.log_access();

-- Clients whose access began before this migration: their first line. The date of that day is not known.
insert into panda_private.access_history(client_id,at,kind,order_ref,days)
select s.user_id,s.access_started_at,'order',s.order_ref,s.access_days from public.panda_signups s join public.panda_accounts a on a.user_id=s.user_id
where s.access_started_at is not null and s.state in ('created','completed')
 and not exists(select 1 from panda_private.access_history h where h.client_id=s.user_id)
order by s.access_started_at on conflict do nothing;

-- Adds days by the rule of 026: after the current last day, or from today when it has passed.
create or replace function panda_private.access_add(p_client uuid, p_days integer, p_kind text, p_ref text) returns date
language plpgsql volatile security definer set search_path='' as $$
declare r jsonb;
begin
 perform set_config('panda.access',jsonb_build_object('kind',p_kind,'order_ref',p_ref,'days',p_days)::text,true);
 r:=public.panda_extend_access(p_client,p_days);
 perform set_config('panda.access','',true);
 return (r->>'access_expires_on')::date;
end $$;
-- Writes the date itself. The end of the coaching period moves with it when it was the same day, and is never before the start.
create or replace function panda_private.access_write(p_client uuid, p_date date, p_ctx jsonb) returns void
language plpgsql volatile security definer set search_path='' as $$
declare d jsonb; was date; ends text;
begin
 select r.data into d from public.panda_records r where r.kind='clients' and r.id=p_client::text for update;
 if d is null then raise exception 'The client profile is missing.'; end if;
 was:=panda_private.access_date(d);ends:=d->>'end_date';
 if p_date is not null and (ends is null or ends<to_char(p_date,'YYYY-MM-DD') or ends=to_char(was,'YYYY-MM-DD')) then ends:=greatest(to_char(p_date,'YYYY-MM-DD'),coalesce(d->>'start_date','')); end if;
 d:=case when p_date is null then d-'access_expires_on' else d||jsonb_build_object('access_expires_on',to_char(p_date,'YYYY-MM-DD'),'end_date',ends) end;
 perform set_config('panda.access',p_ctx::text,true);
 update public.panda_records set data=d,revision=revision+1,updated_at=now() where kind='clients' and id=p_client::text;
 perform set_config('panda.access','',true);
end $$;

-- 3. Which client, and what is left of an order --------------------------------------------------------------------------------
-- strong: the recovery email or an earlier order. Otherwise only the contact email.
create or replace function panda_private.order_matches(p_email text) returns table(client_id uuid, strong boolean)
language sql stable security definer set search_path='' as $$
 select m.id,bool_or(m.strong) from (
  select r.user_id id,true strong from public.panda_recovery_emails r where r.email_norm=p_email
  union all select s.user_id,true from public.panda_signups s where s.email_norm=p_email and s.state in ('created','completed')
   and not exists(select 1 from panda_private.access_orders o where o.order_ref=s.order_ref)
  union all select o.client_id,true from panda_private.access_orders o where o.email_norm=p_email and o.state in ('applied','queued')
  union all select r.owner_id,false from public.panda_records r where r.kind='clients' and lower(btrim(r.data->>'email'))=p_email
 ) m join public.panda_accounts a on a.user_id=m.id and a.role='client' group by m.id
$$;
-- A website client who has not chosen a password yet: the access has not begun, so an empty date does not mean "no end date".
create or replace function panda_private.access_unstarted(p_client uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.panda_signups s join public.panda_accounts a on a.user_id=s.user_id
  where s.user_id=p_client and s.state in ('created','completed') and s.access_started_at is null and a.access_expires_on is null)
$$;
-- Lines that were undone, and the lines that undid them, no longer count.
create or replace view panda_private.access_lines as
 select h.* from panda_private.access_history h where h.kind<>'undo' and not exists(select 1 from panda_private.access_history u where u.undoes=h.id);
revoke all on panda_private.access_lines from public, anon, authenticated, service_role;

-- The days of an order that this client has not used yet: from today up to the day that order's time runs out. Days that were
-- added after it stay behind it. Null when it cannot be counted: there is, or was in between, no end date.
create or replace function panda_private.order_unused(p_client uuid, p_ref text) returns integer
language plpgsql stable security definer set search_path='' as $$
declare base panda_private.access_history; cur date; later integer; n integer; r record;
begin
 select * into base from panda_private.access_lines h where h.client_id=p_client and h.order_ref=p_ref and h.kind in ('order','moved_in') order by h.id desc limit 1;
 select a.access_expires_on into cur from public.panda_accounts a where a.user_id=p_client;
 if base.id is null or cur is null then return null; end if;
 n:=base.days;later:=0;
 for r in select * from panda_private.access_lines h where h.client_id=p_client and h.id>base.id order by h.id loop
  if r.kind in ('refund','moved_out') then
   if r.order_ref=p_ref then n:=n+coalesce(r.days,0);continue; end if;
   -- Taken from an order before this one: this one's time only moved forward.
   if exists(select 1 from panda_private.access_lines b where b.client_id=p_client and b.order_ref=r.order_ref and b.kind in ('order','moved_in') and b.id<base.id) then continue; end if;
  end if;
  if r.days is null then return null; end if;
  later:=later+r.days;
 end loop;
 return greatest(0,least(n,cur-later-panda_private.access_today(p_client)));
end $$;

-- Takes days off the end, never further than today: access ends at midnight. Returns how many days went.
create or replace function panda_private.access_take(p_client uuid, p_days integer, p_kind text, p_ref text) returns integer
language plpgsql volatile security definer set search_path='' as $$
declare cur date; next date;
begin
 select a.access_expires_on into cur from public.panda_accounts a where a.user_id=p_client for update;
 next:=least(cur,greatest(cur-p_days,panda_private.access_today(p_client)));
 if next is distinct from cur then
  perform panda_private.access_write(p_client,next,jsonb_build_object('kind',p_kind,'order_ref',p_ref,'days',next-cur));
 else
  insert into panda_private.access_history(client_id,kind,order_ref,days,before,after,by_user) values(p_client,p_kind,p_ref,0,cur,cur,auth.uid());
 end if;
 return cur-next;
end $$;
-- The first order of a client who never chose a password goes: its period can no longer begin, and its links stop working.
create or replace function panda_private.signup_cancel(p_client uuid, p_kind text, p_ref text) returns void
language plpgsql volatile security definer set search_path='' as $$
begin
 perform panda_private.access_write(p_client,panda_private.access_today(p_client),jsonb_build_object('kind',p_kind,'order_ref',p_ref,'days',0));
 update public.panda_signups set access_started_at=now(),updated_at=now() where user_id=p_client;
 update public.panda_setup_tokens set revoked_at=now() where user_id=p_client and revoked_at is null and finished_at is null;
end $$;

-- Gives an order in access_orders to a client: now, or with their first password.
create or replace function panda_private.order_apply(p_ref text, p_client uuid) returns void
language plpgsql volatile security definer set search_path='' as $$
declare o panda_private.access_orders; e date; k text;
begin
 select * into o from panda_private.access_orders where order_ref=p_ref for update;
 if panda_private.access_unstarted(p_client) then
  update panda_private.access_orders set state='queued',reason=null,client_id=p_client,updated_at=now() where order_ref=p_ref;
  return;
 end if;
 k:=case when exists(select 1 from panda_private.access_history h where h.order_ref=p_ref and h.kind='order') then 'moved_in' else 'order' end;
 e:=panda_private.access_add(p_client,o.access_days,k,p_ref);
 update panda_private.access_orders set state='applied',reason=null,client_id=p_client,expires_on=e,updated_at=now() where order_ref=p_ref;
end $$;
-- The first password: orders that were waiting for it follow the first one.
create or replace function panda_private.apply_queued() returns trigger
language plpgsql security definer set search_path='' as $$
declare r record;
begin
 for r in select o.order_ref from panda_private.access_orders o where o.client_id=new.user_id and o.state='queued' order by o.paid_at,o.created_at loop
  perform panda_private.order_apply(r.order_ref,new.user_id);
 end loop;
 return null;
end $$;
drop trigger if exists panda_signup_queued_orders on public.panda_signups;
create trigger panda_signup_queued_orders after update of access_started_at on public.panda_signups
for each row when (old.access_started_at is null and new.access_started_at is not null) execute function panda_private.apply_queued();

-- "A new client": once the account is there, the order is that client's first order and lives in panda_signups like any other.
create or replace function panda_private.released_done() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 delete from panda_private.access_orders where order_ref=new.order_ref and state='released';
 return null;
end $$;
drop trigger if exists panda_signup_released_done on public.panda_signups;
create trigger panda_signup_released_done after update of state on public.panda_signups
for each row when (new.state='created' and old.state is distinct from new.state) execute function panda_private.released_done();

-- "Delete client and all data": the order numbers stay, so an order can never be used twice; the name and the email go.
create or replace function panda_private.forget_client_orders() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update panda_private.access_orders set email_norm=null,name=null,state=case when state='queued' then 'closed' else state end,updated_at=now() where client_id=old.user_id;
 update panda_private.order_refunds set state='closed' where client_id=old.user_id and state='waiting';
 return old;
end $$;
drop trigger if exists panda_forget_client_orders on public.panda_accounts;
create trigger panda_forget_client_orders before delete on public.panda_accounts for each row when (old.role='client') execute function panda_private.forget_client_orders();

-- 4. The website's calls (service role) ----------------------------------------------------------------------------------------
do $migration$
declare def text; anchor constant text:=$p$  if exists(select 1 from public.panda_records r where r.kind='clients' and lower(btrim(r.data->>'email'))=p_email)
     or exists(select 1 from public.panda_signups x where x.email_norm=p_email and x.state<>'failed') then$p$;
 marker constant text:='-- Panda renewals: a deleted client, or an order the coach said is a new client, may sign up (050).';
begin
 select pg_get_functiondef('public.panda_signup_begin(text,text,text,text,text,timestamptz,numeric,text,integer)'::regprocedure) into def;
 if position(marker in def)=0 then
  execute replace(def,anchor,'  '||marker||$p$
  if not exists(select 1 from panda_private.access_orders o where o.order_ref=p_order_ref and o.state='released') and (
     exists(select 1 from public.panda_records r where r.kind='clients' and lower(btrim(r.data->>'email'))=p_email)
     or exists(select 1 from public.panda_signups x where x.email_norm=p_email and x.state<>'failed'
      and (x.state='claimed' or exists(select 1 from public.panda_accounts a where a.user_id=x.user_id)))) then$p$);
 end if;
end $migration$;

create or replace function panda_private.order_answer(p_ref text) returns jsonb
language sql stable security definer set search_path='' as $$
 select case o.state when 'waiting' then jsonb_build_object('code','order_waiting') when 'closed' then jsonb_build_object('code','order_closed')
  when 'cancelled' then jsonb_build_object('code','order_refunded')
  else jsonb_build_object('code','renewed','username',a.username,'package_id',o.package_id,'days',o.access_days,'access_expires_on',o.expires_on,
   'paused',coalesce(not a.active,false),'setup_completed',not exists(select 1 from public.panda_signups s where s.user_id=a.user_id and s.state='created')) end
 from panda_private.access_orders o left join public.panda_accounts a on a.user_id=o.client_id where o.order_ref=p_ref
$$;

-- Every order comes through here. Codes: those of panda_signup_begin (026), and renewed | order_waiting | order_closed |
-- order_refunded. p_renewals: the website understands the new ones. Both it and the switch must be on.
create or replace function public.panda_order_begin(p_order_ref text, p_email text, p_name text, p_slug text, p_request_hash text,
 p_paid_at timestamptz, p_amount numeric, p_currency text, p_max_per_hour integer, p_renewals boolean) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare s public.panda_signups; o panda_private.access_orders; p public.panda_signup_products; who uuid; strong integer; prof jsonb; why text;
begin
 -- The lock of panda_signup_begin: two deliveries of one order, or an order and its refund, run one after the other.
 perform pg_advisory_xact_lock(hashtext('panda_signup'));
 select * into s from public.panda_signups where order_ref=p_order_ref;
 if s.order_ref is null then
  select * into o from panda_private.access_orders where order_ref=p_order_ref;
  if o.order_ref is not null and o.request_hash<>p_request_hash then return jsonb_build_object('code','order_conflict'); end if;
  if o.order_ref is not null and o.state<>'released' then return panda_private.order_answer(p_order_ref); end if;
 end if;
 if coalesce(s.state,'failed') in ('failed','claimed') and exists(select 1 from panda_private.order_refunds f where f.order_ref=p_order_ref and f.kind='refund' and f.is_full) then
  update public.panda_signups set state='failed',last_error_code='order_refunded',updated_at=now() where order_ref=p_order_ref;
  return jsonb_build_object('code','order_refunded');
 end if;
 if s.order_ref is null and o.order_ref is null and p_renewals and (select w.renewals from panda_private.access_switches w) then
  -- Another order of this email is being turned into an account at this moment.
  if exists(select 1 from public.panda_signups x where x.email_norm=p_email and x.state='claimed' and x.updated_at>now()-interval '10 minutes') then return jsonb_build_object('code','in_progress'); end if;
  select count(*) filter (where m.strong),(array_agg(m.client_id order by m.strong desc))[1] into strong,who from panda_private.order_matches(p_email) m;
  if who is not null then
   select * into p from public.panda_signup_products x where x.slug=p_slug and x.active;
   if p.slug is null then return jsonb_build_object('code','unknown_package'); end if;
   select r.data into prof from public.panda_records r where r.kind='clients' and r.id=who::text for update;
   why:=case when strong=0 then 'contact_email' when strong>1 then 'several' when prof->>'status'='archived' then 'archived'
    when prof->>'package_id' is distinct from p.package_id then 'other_package'
    when panda_private.access_date(prof) is null and not panda_private.access_unstarted(who) then 'no_end_date' end;
   insert into panda_private.access_orders(order_ref,state,reason,email_norm,name,slug,package_id,access_days,request_hash,paid_at,amount,currency)
   values(p_order_ref,'waiting',why,p_email,p_name,p_slug,p.package_id,p.access_days,p_request_hash,p_paid_at,p_amount,p_currency);
   if why is null then perform panda_private.order_apply(p_order_ref,who); end if;
   return panda_private.order_answer(p_order_ref);
  end if;
 end if;
 return public.panda_signup_begin(p_order_ref,p_email,p_name,p_slug,p_request_hash,p_paid_at,p_amount,p_currency,p_max_per_hour);
end $$;

create or replace function panda_private.refund_answer(p_id bigint) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('code',case f.state when 'applied' then 'refund_applied' when 'waiting' then 'refund_waiting' when 'noted' then 'refund_noted' else 'refund_closed' end,
  'days_removed',f.days_removed,'access_expires_on',f.expires_on)
 from panda_private.order_refunds f where f.id=p_id
$$;
-- p_refunded: everything refunded on this order so far, not only the last one.
create or replace function public.panda_order_refund(p_order_ref text, p_kind text, p_refunded numeric, p_total numeric, p_currency text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare f panda_private.order_refunds; s public.panda_signups; o panda_private.access_orders; who uuid; n integer; whole boolean:=p_refunded>=p_total; st text:='waiting'; gone integer:=0; fid bigint;
begin
 perform pg_advisory_xact_lock(hashtext('panda_signup'));
 -- The same refund again, or an older one that comes late: the first answer.
 select * into f from panda_private.order_refunds x where x.order_ref=p_order_ref and x.kind=p_kind and x.refunded>=p_refunded order by x.refunded desc limit 1;
 if f.id is not null then return panda_private.refund_answer(f.id); end if;
 if not (select w.refunds from panda_private.access_switches w) then return jsonb_build_object('code','refunds_off'); end if;
 select * into s from public.panda_signups where order_ref=p_order_ref for update;
 select * into o from panda_private.access_orders where order_ref=p_order_ref for update;
 if s.state='claimed' and s.updated_at>now()-interval '10 minutes' then return jsonb_build_object('code','in_progress'); end if;
 whole:=whole and p_kind='refund';
 who:=case when o.order_ref is not null then o.client_id when s.state in ('created','completed') then (select a.user_id from public.panda_accounts a where a.user_id=s.user_id) end;
 if o.state in ('waiting','released') and who is null then
  if whole then update panda_private.access_orders set state='cancelled',updated_at=now() where order_ref=p_order_ref;st:='applied'; end if;
 elsif who is null then st:='noted';
 elsif not whole then st:='waiting';
 elsif o.state='queued' then
  update panda_private.access_orders set state='cancelled',updated_at=now() where order_ref=p_order_ref;st:='applied';
 elsif o.order_ref is null and panda_private.access_unstarted(who) then
  -- Another order of theirs still waits for the first password: only the coach can say what happens to it.
  if not exists(select 1 from panda_private.access_orders q where q.client_id=who and q.state='queued') then
   perform panda_private.signup_cancel(who,'refund',p_order_ref);st:='applied';
  end if;
 else
  n:=panda_private.order_unused(who,p_order_ref);
  if n is not null then gone:=panda_private.access_take(who,n,'refund',p_order_ref);st:='applied'; end if;
 end if;
 -- The newest total speaks for the earlier ones that nobody decided yet.
 update panda_private.order_refunds x set state='replaced' where x.order_ref=p_order_ref and x.kind=p_kind and x.state='waiting';
 insert into panda_private.order_refunds(order_ref,kind,refunded,total,currency,is_full,state,client_id,days_removed,expires_on)
 values(p_order_ref,p_kind,p_refunded,p_total,p_currency,p_refunded>=p_total,st,who,gone,(select a.access_expires_on from public.panda_accounts a where a.user_id=who)) returning id into fid;
 return panda_private.refund_answer(fid);
end $$;

-- 5. The coach ---------------------------------------------------------------------------------------------------------------
-- Every change starts here: the coach, the client (locked), and the newest line the coach has seen of them.
create or replace function panda_private.access_guard(p_client uuid, p_seen bigint) returns void
language plpgsql volatile security definer set search_path='' as $$
begin
 if not panda_private.coach() then raise exception 'Coach access required.' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtext('panda_signup'));
 perform 1 from public.panda_accounts a where a.user_id=p_client and a.role='client' for update;
 if not found then raise exception 'Choose an existing client.' using errcode='P0002'; end if;
 if p_seen is not null and p_seen<>coalesce((select max(h.id) from panda_private.access_history h where h.client_id=p_client),0) then
  raise exception 'This changed in the meantime. Look again before you change it.' using errcode='PT409';
 end if;
end $$;

create or replace function public.panda_access_history(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare cur date; top panda_private.access_history; first text;
begin
 if not panda_private.coach() then raise exception 'Coach access required.' using errcode='42501'; end if;
 select a.access_expires_on into cur from public.panda_accounts a where a.user_id=p_client and a.role='client';
 if not found then raise exception 'Choose an existing client.' using errcode='P0002'; end if;
 select * into top from panda_private.access_lines h where h.client_id=p_client order by h.id desc limit 1;
 select s.order_ref into first from public.panda_signups s where s.user_id=p_client;
 return jsonb_build_object('expires_on',cur,'last',coalesce((select max(h.id) from panda_private.access_history h where h.client_id=p_client),0),
  -- Only the newest line can be undone: the date goes back to what it was before it. The start of the access cannot.
  'undo',case when top.after is not distinct from cur and top.days is distinct from 0 and not (top.kind='order' and top.order_ref is not distinct from first) and top.kind not in ('moved_out','moved_in') then top.id
   when top.kind='refund' and top.before is null and top.after is not distinct from cur then top.id end,
  'unstarted',panda_private.access_unstarted(p_client),
  'lines',coalesce((select jsonb_agg(jsonb_build_object('id',h.id,'at',h.at,'kind',h.kind,'order_ref',h.order_ref,'days',h.days,'before',h.before,'after',h.after,'by',
     (select a.username from public.panda_accounts a where a.user_id=h.by_user),'undone',exists(select 1 from panda_private.access_history u where u.undoes=h.id)) order by h.id desc)
    from (select * from panda_private.access_history x where x.client_id=p_client order by x.id desc limit 100) h),'[]'::jsonb),
  -- The orders this client has now: these can be moved to another client.
  'orders',coalesce((select jsonb_agg(q.x order by q.at desc) from (
    select o.paid_at at,jsonb_build_object('ref',o.order_ref,'days',o.access_days,'paid_at',o.paid_at,'amount',o.amount,'currency',o.currency,'state',o.state) x from panda_private.access_orders o where o.client_id=p_client and o.state in ('applied','queued')
    union all select s.paid_at,jsonb_build_object('ref',s.order_ref,'days',s.access_days,'paid_at',s.paid_at,'amount',s.amount,'currency',s.currency,'state',case when s.access_started_at is null then 'queued' else 'applied' end)
     from public.panda_signups s where s.user_id=p_client and s.state in ('created','completed') and not exists(select 1 from panda_private.access_orders o where o.order_ref=s.order_ref)) q),'[]'::jsonb));
end $$;

-- What waits for the coach, oldest first.
create or replace function public.panda_access_waiting() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not panda_private.coach() then raise exception 'Coach access required.' using errcode='42501'; end if;
 return jsonb_build_object(
  'orders',coalesce((select jsonb_agg(jsonb_build_object('ref',o.order_ref,'state',o.state,'reason',o.reason,'name',o.name,'email',o.email_norm,'days',o.access_days,'package_id',o.package_id,
     'amount',o.amount,'currency',o.currency,'paid_at',o.paid_at,'refunded',(select max(f.refunded) from panda_private.order_refunds f where f.order_ref=o.order_ref and f.kind='refund'),
     'clients',coalesce((select jsonb_agg(m.client_id order by m.strong desc) from panda_private.order_matches(o.email_norm) m where m.strong or o.reason in ('contact_email','undone')),'[]'::jsonb)) order by o.created_at)
    from panda_private.access_orders o where o.state in ('waiting','released')),'[]'::jsonb),
  'refunds',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'ref',f.order_ref,'kind',f.kind,'refunded',f.refunded,'total',f.total,'currency',f.currency,'full',f.is_full,'client_id',f.client_id,'at',f.created_at,
     'days',x.days,'unused',x.unused,'expires_on',(select a.access_expires_on from public.panda_accounts a where a.user_id=f.client_id),
     -- The same share of the days as of the money, less what an earlier refund of this order took already.
     'suggested',greatest(0,least(coalesce(x.unused,x.days),round(x.days*least(f.refunded/f.total,1))::integer-coalesce((select sum(g.days_removed)::integer from panda_private.order_refunds g where g.order_ref=f.order_ref and g.state='applied'),0)))) order by f.created_at)
    from panda_private.order_refunds f cross join lateral (select coalesce((select o.access_days from panda_private.access_orders o where o.order_ref=f.order_ref),(select s.access_days from public.panda_signups s where s.order_ref=f.order_ref)) days,
     case when f.client_id is not null then panda_private.order_unused(f.client_id,f.order_ref) end unused) x
    where f.state='waiting' and f.client_id is not null),'[]'::jsonb));
end $$;

-- A waiting order: add = to this client, new = make a new client, close = nothing to add.
create or replace function public.panda_access_order(p_order_ref text, p_decision text, p_client uuid default null) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare o panda_private.access_orders;
begin
 if not panda_private.coach() then raise exception 'Coach access required.' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtext('panda_signup'));
 select * into o from panda_private.access_orders where order_ref=p_order_ref for update;
 if o.order_ref is null then raise exception 'This order is not here.' using errcode='P0002'; end if;
 if o.state<>'waiting' then raise exception 'This changed in the meantime. Look again before you change it.' using errcode='PT409'; end if;
 if p_decision='add' then
  perform panda_private.access_guard(p_client,null);
  perform panda_private.order_apply(p_order_ref,p_client);
 elsif p_decision='new' and o.reason is distinct from 'undone' then update panda_private.access_orders set state='released' where order_ref=p_order_ref;
 elsif p_decision='close' then update panda_private.access_orders set state='closed' where order_ref=p_order_ref;
 else raise exception 'Choose what to do with this order.' using errcode='22023'; end if;
 update panda_private.access_orders set decided_by=auth.uid(),decided_at=now(),updated_at=now() where order_ref=p_order_ref returning * into o;
 return jsonb_build_object('state',o.state,'client_id',o.client_id,'access_expires_on',o.expires_on);
end $$;

-- A refund that waits: 0 leaves the access as it is.
create or replace function public.panda_access_refund(p_id bigint, p_days integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare f panda_private.order_refunds; o panda_private.access_orders; total integer; gone integer:=0;
begin
 if not panda_private.coach() then raise exception 'Coach access required.' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtext('panda_signup'));
 select * into f from panda_private.order_refunds where id=p_id for update;
 if f.id is null or f.client_id is null then raise exception 'This refund is not here.' using errcode='P0002'; end if;
 if f.state<>'waiting' then raise exception 'This changed in the meantime. Look again before you change it.' using errcode='PT409'; end if;
 if p_days is null or p_days<0 or p_days>3660 then raise exception 'Choose how many days to take back.' using errcode='22023'; end if;
 perform panda_private.access_guard(f.client_id,null);
 if p_days>0 then
  select * into o from panda_private.access_orders where order_ref=f.order_ref;
  select coalesce(o.access_days,(select s.access_days from public.panda_signups s where s.order_ref=f.order_ref)) into total;
  if o.state='queued' or o.order_ref is null and panda_private.access_unstarted(f.client_id) then
   -- Not begun yet: it will begin with fewer days, or not at all.
   gone:=least(p_days,total);
   if o.state='queued' then update panda_private.access_orders set state=case when gone=total then 'cancelled' else state end,access_days=greatest(access_days-gone,1),updated_at=now() where order_ref=f.order_ref;
   elsif gone<total then update public.panda_signups set access_days=access_days-gone,updated_at=now() where order_ref=f.order_ref;
   elsif exists(select 1 from panda_private.access_orders q where q.client_id=f.client_id and q.state='queued') then raise exception 'Another order of this client has not begun yet. Take back fewer days, or move that order first.' using errcode='22023';
   else perform panda_private.signup_cancel(f.client_id,'refund',f.order_ref); end if;
  else
   if (select a.access_expires_on from public.panda_accounts a where a.user_id=f.client_id) is null then raise exception 'This client has no end date. Choose the last day of access first.' using errcode='22023'; end if;
   gone:=panda_private.access_take(f.client_id,p_days,'refund',f.order_ref);
  end if;
 end if;
 update panda_private.order_refunds set state=case when p_days=0 then 'closed' else 'applied' end,days_removed=gone,decided_by=auth.uid(),decided_at=now(),
  expires_on=(select a.access_expires_on from public.panda_accounts a where a.user_id=f.client_id) where id=p_id returning * into f;
 return jsonb_build_object('state',f.state,'days_removed',gone,'access_expires_on',f.expires_on);
end $$;

create or replace function public.panda_access_days(p_client uuid, p_days integer, p_seen bigint) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
 perform panda_private.access_guard(p_client,p_seen);
 if p_days is null or p_days not between 1 and 3660 then raise exception 'Choose 1 to 3660 days.' using errcode='22023'; end if;
 if (select a.access_expires_on from public.panda_accounts a where a.user_id=p_client) is null then raise exception 'This client has no end date. Choose the last day of access first.' using errcode='22023'; end if;
 perform panda_private.access_add(p_client,p_days,'days',null);
 return public.panda_access_history(p_client);
end $$;
create or replace function public.panda_access_date(p_client uuid, p_date date, p_seen bigint) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
 perform panda_private.access_guard(p_client,p_seen);
 perform panda_private.access_write(p_client,p_date,null);
 return public.panda_access_history(p_client);
end $$;
-- The newest line only. An order that is undone waits for the coach again.
create or replace function public.panda_access_undo(p_client uuid, p_id bigint) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare h panda_private.access_history; view_ jsonb;
begin
 perform panda_private.access_guard(p_client,null);
 view_:=public.panda_access_history(p_client);
 if p_id is null or view_->>'undo' is distinct from p_id::text then raise exception 'This changed in the meantime. Look again before you change it.' using errcode='PT409'; end if;
 select * into h from panda_private.access_history where id=p_id;
 perform panda_private.access_write(p_client,h.before,jsonb_build_object('kind','undo','order_ref',h.order_ref,'days',-h.days,'undoes',h.id));
 if h.kind='order' then
  update panda_private.access_orders set state='waiting',reason='undone',client_id=null,expires_on=null,decided_by=auth.uid(),decided_at=now(),updated_at=now() where order_ref=h.order_ref;
 elsif h.kind='refund' then
  update panda_private.order_refunds set state='closed',days_removed=0,decided_by=auth.uid(),decided_at=now() where order_ref=h.order_ref and client_id=p_client and state='applied';
  -- A first order that had not begun: it can begin again.
  if h.before is null then update public.panda_signups set access_started_at=null,updated_at=now() where order_ref=h.order_ref and user_id=p_client; end if;
 end if;
 return public.panda_access_history(p_client);
end $$;
-- An order that belongs to someone else: what is left of it goes from this client, and the other gets all its days.
create or replace function public.panda_access_move(p_order_ref text, p_from uuid, p_to uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare s public.panda_signups; o panda_private.access_orders; n integer; days integer;
begin
 perform panda_private.access_guard(p_from,null);
 if p_to is null or p_to=p_from then raise exception 'Choose the other client.' using errcode='22023'; end if;
 perform panda_private.access_guard(p_to,null);
 select * into s from public.panda_signups where order_ref=p_order_ref for update;
 select * into o from panda_private.access_orders where order_ref=p_order_ref for update;
 if (case when o.order_ref is not null then o.client_id is distinct from p_from or o.state not in ('applied','queued') else s.user_id is distinct from p_from or s.state not in ('created','completed') end) then
  raise exception 'This changed in the meantime. Look again before you change it.' using errcode='PT409';
 end if;
 days:=coalesce(o.access_days,s.access_days);
 if o.order_ref is null and panda_private.access_unstarted(p_from) then
  if exists(select 1 from panda_private.access_orders q where q.client_id=p_from and q.state='queued') then raise exception 'Another order of this client has not begun yet. Move that order first.' using errcode='22023'; end if;
  perform panda_private.signup_cancel(p_from,'moved_out',p_order_ref);
 elsif o.state is distinct from 'queued' then
  -- Days a refund already took back are not given to the other client.
  days:=greatest(1,days-coalesce((select sum(-h.days) from panda_private.access_lines h where h.client_id=p_from and h.order_ref=p_order_ref and h.kind='refund'),0)::integer);
  n:=panda_private.order_unused(p_from,p_order_ref);
  if n is null then insert into panda_private.access_history(client_id,kind,order_ref,days,before,after,by_user) select p_from,'moved_out',p_order_ref,0,a.access_expires_on,a.access_expires_on,auth.uid() from public.panda_accounts a where a.user_id=p_from;
  else perform panda_private.access_take(p_from,n,'moved_out',p_order_ref); end if;
 end if;
 insert into panda_private.access_orders(order_ref,state,client_id,email_norm,name,slug,package_id,access_days,request_hash,paid_at,amount,currency)
 select s.order_ref,'applied',p_to,s.email_norm,s.name,s.slug,s.package_id,days,s.request_hash,s.paid_at,s.amount,s.currency where o.order_ref is null
 on conflict do nothing;
 update panda_private.access_orders set access_days=days,decided_by=auth.uid(),decided_at=now() where order_ref=p_order_ref;
 perform panda_private.order_apply(p_order_ref,p_to);
 update panda_private.order_refunds set client_id=p_to where order_ref=p_order_ref and state='waiting';
 return public.panda_access_history(p_from);
end $$;

-- 6. Privileges ---------------------------------------------------------------------------------------------------------------
do $migration$
declare f record;
begin
 for f in select p.oid::regprocedure::text sig,n.nspname ns,p.proname name from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='panda_private' and p.proname in ('access_switch','access_date','access_today','log_access','access_add','access_write','order_matches','access_unstarted','order_unused','access_take','signup_cancel','order_apply','apply_queued','released_done','forget_client_orders','order_answer','refund_answer','access_guard')
   or n.nspname='public' and p.proname in ('panda_order_begin','panda_order_refund','panda_access_history','panda_access_waiting','panda_access_order','panda_access_refund','panda_access_days','panda_access_date','panda_access_undo','panda_access_move') loop
  execute 'revoke all on function '||f.sig||' from public, anon, authenticated, service_role';
  if f.name in ('panda_order_begin','panda_order_refund') then execute 'grant execute on function '||f.sig||' to service_role';
  elsif f.ns='public' then execute 'grant execute on function '||f.sig||' to authenticated'; end if;
 end loop;
end $migration$;
commit;
