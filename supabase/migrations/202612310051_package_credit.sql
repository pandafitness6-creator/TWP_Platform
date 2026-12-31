-- TRAIN WITH PANDA · Another package: unused days become credit by the money paid for them (migration 051).
--  1. The switch "credit" in panda_private.access_switches, OFF. Only npm run credit:on|off:<env> changes it. While it is off,
--     an order for another package waits for the coach, as in 050.
--  2. access_history.parts: after every change of the last day, which order pays for which days that are left. Refunds, credit
--     and "Undo" are counted from it. Lines from before 051 get theirs below, by the same rules.
--  3. A dearer package starts today. What was paid for the unused days becomes days of the new package:
--       credit = what is left of the price after refunds x unused days / days bought
--       days   = credit / price of one day of the new order, rounded up
--     Today counts as unused, because the new package starts today. Dearer and cheaper are read from the packages: one that has
--     all the features of the other, and more, is the dearer one.
--  4. A cheaper package begins when the dearer days end (panda_private.access_tick, every 15 minutes by pg_cron; a new order of
--     the client does it too). "Switch now" is a button of the coach.
--  5. The order waits for the coach when the unused days have no price (free, test or added by hand), another currency or a
--     refund that is not decided, when the new order has no price, and when neither package contains the other. The coach sees
--     the result before saving, and types the amount.
-- Re-runs change nothing. After any re-run of 050, re-run 051. After a re-run of 022 or 041 too: this file patches
-- panda_access_status() so that a client sees the package that comes next.
begin;
do $migration$
begin
 if to_regclass('panda_private.access_history') is null or to_regprocedure('panda_private.order_answer(text)') is null then raise exception 'Migration 050 (renewals) is not installed; review migration 051'; end if;
end $migration$;

-- 1. The switch, and the clock -----------------------------------------------------------------------------------------------
alter table panda_private.access_switches add column if not exists credit boolean not null default false;
-- pg_cron is there on Supabase; a test database has none: false.
create or replace function panda_private.access_clock() returns boolean
language plpgsql volatile security definer set search_path='' as $$
begin
 execute 'create extension if not exists pg_cron';
 execute 'select cron.schedule($1,$2,$3)' using 'panda-access','*/15 * * * *','select panda_private.access_tick()';
 return true;
exception when others then return false;
end $$;
-- Every switch is a column of access_switches, so a later migration only adds one.
create or replace function panda_private.access_switch(p_name text, p_on boolean) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare s jsonb;
begin
 if p_on is null or not exists(select 1 from pg_catalog.pg_attribute a where a.attrelid='panda_private.access_switches'::regclass and a.attname=p_name and a.attnum>0 and not a.attisdropped and a.attname not in ('id','updated_at')) then raise exception 'Unknown switch'; end if;
 select to_jsonb(w)-'id'-'updated_at' into s from panda_private.access_switches w;
 if p_on and p_name not in ('renewals','refunds') and not (s->>'renewals')::boolean then raise exception 'Switch renewals on first.'; end if;
 execute format('update panda_private.access_switches set %I=$1,updated_at=now()',p_name) using p_on;
 select to_jsonb(w)-'id'-'updated_at' into s from panda_private.access_switches w;
 return s||case when p_on and p_name not in ('renewals','refunds') then jsonb_build_object('clock',panda_private.access_clock()) else '{}'::jsonb end;
end $$;

-- 2. Columns --------------------------------------------------------------------------------------------------------------------
-- parts: the days that were left after this line, in order: {ref, from, to, od, base, pkg}. ref: the order that pays (missing:
-- nobody paid). od: how many days of that order these days stand for, base: how many days its price is for now. pkg: a package
-- that has not begun yet. Null: no end date.
alter table panda_private.access_history add column if not exists parts jsonb;
-- change: another package. {how: now|after, from, to, credit, currency, credit_days, unused, starts_on}
alter table panda_private.access_history add column if not exists change jsonb;
alter table panda_private.access_orders add column if not exists change jsonb;
-- What the coach chose for an order that begins with the first password.
alter table panda_private.access_orders add column if not exists how text;
alter table panda_private.access_orders add column if not exists credit numeric;
-- The client that the order named, when it waits for the coach all the same (a later migration: the Renew link).
alter table panda_private.access_orders add column if not exists wanted uuid;
do $migration$
begin
 alter table panda_private.access_history drop constraint if exists access_history_kind_check;
 -- switch: the coach started the cheaper package now; package: a package that was waiting began.
 alter table panda_private.access_history add constraint access_history_kind_check check (kind in ('order','refund','days','date','undo','moved_out','moved_in','switch','package'));
 alter table panda_private.access_orders drop constraint if exists access_orders_reason_check;
 alter table panda_private.access_orders add constraint access_orders_reason_check check (reason in ('contact_email','several','archived','other_package','no_end_date','undone','free_days','currency','no_amount','refund_open','too_long'));
end $migration$;
create or replace view panda_private.access_lines as
 select h.* from panda_private.access_history h where h.kind<>'undo' and not exists(select 1 from panda_private.access_history u where u.undoes=h.id);
revoke all on panda_private.access_lines from public, anon, authenticated, service_role;

-- 3. Days, and who paid for them ---------------------------------------------------------------------------------------------------
create or replace function panda_private.access_part(p_ref text, p_from date, p_to date, p_od numeric, p_base numeric, p_pkg text) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_strip_nulls(jsonb_build_object('ref',p_ref,'from',p_from,'to',p_to,'od',case when p_ref is not null then round(p_od,6) end,'base',case when p_ref is not null then round(p_base,6) end,'pkg',p_pkg))
$$;
-- The parts up to a last day: cut at the end, or longer with days that nobody paid for.
create or replace function panda_private.parts_fit(p_parts jsonb, p_end date, p_today date) returns jsonb
language plpgsql immutable set search_path='' as $$
declare x jsonb; o jsonb:='[]'; f date; t date; last date; tag text;
begin
 for x in select e.value from jsonb_array_elements(case when jsonb_typeof(p_parts)='array' then p_parts else '[]' end) with ordinality e order by e.ordinality loop
  f:=(x->>'from')::date;t:=(x->>'to')::date;
  exit when f>p_end;
  if t>p_end then x:=panda_private.access_part(x->>'ref',f,p_end,(x->>'od')::numeric*(p_end-f+1)/(t-f+1),(x->>'base')::numeric,x->>'pkg');t:=p_end; end if;
  o:=o||x;last:=t;tag:=x->>'pkg';
 end loop;
 if last is null or last<p_today-1 then tag:=null; end if;
 f:=greatest(coalesce(last+1,p_today),p_today);
 if f<=p_end then o:=o||panda_private.access_part(null,f,p_end,null,null,tag); end if;
 return o;
end $$;
-- Days taken back from one order: its last unused days go and what follows moves forward. More than it has left: from the end.
create or replace function panda_private.parts_take(p_parts jsonb, p_ref text, p_days integer, p_today date) returns jsonb
language plpgsql immutable set search_path='' as $$
declare x jsonb; o jsonb:='[]'; f date; t date; last date; n integer:=p_days; moved integer:=0; cut integer; gone numeric;
begin
 for x in select e.value from jsonb_array_elements(p_parts) with ordinality e order by e.ordinality loop
  f:=(x->>'from')::date-moved;t:=(x->>'to')::date-moved;last:=t;
  if x->>'ref'=p_ref and n>0 then
   cut:=least(n,greatest(0,t-greatest(f-1,p_today)));n:=n-cut;moved:=moved+cut;
   gone:=(x->>'od')::numeric*cut/(t-f+1);t:=t-cut;
   if t>=f then o:=o||panda_private.access_part(p_ref,f,t,(x->>'od')::numeric-gone,(x->>'base')::numeric-gone,x->>'pkg'); end if;last:=t;
  else o:=o||(x||jsonb_build_object('from',f,'to',t)); end if;
 end loop;
 return case when n>0 and last is not null then panda_private.parts_fit(o,last-n,p_today) else o end;
end $$;
-- The parts after one line of the history. b and a: the last day before and after it.
create or replace function panda_private.parts_next(p_prev jsonb, p_kind text, p_ref text, p_days integer, b date, a date, p_today date) returns jsonb
language plpgsql immutable set search_path='' as $$
declare prev jsonb:=case when b is null then '[]'::jsonb else panda_private.parts_fit(p_prev,b,p_today) end;
begin
 if a is null then return null; end if;
 if p_kind in ('order','moved_in') and p_ref is not null and a>=p_today then
  return prev||panda_private.access_part(p_ref,case when b is null or b<p_today then p_today else b+1 end,a,coalesce(p_days,0),greatest(coalesce(p_days,0),1),null);
 elsif p_kind in ('refund','moved_out') and p_ref is not null and b is not null and a<b then
  return panda_private.parts_take(prev,p_ref,b-a,p_today);
 end if;
 return panda_private.parts_fit(prev,a,p_today);
end $$;
create or replace function panda_private.access_parts(p_client uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select h.parts from panda_private.access_history h where h.client_id=p_client order by h.id desc limit 1
$$;

-- 050's trigger, with the parts. A line is also written when only the package changes.
create or replace function panda_private.log_access() returns trigger
language plpgsql security definer set search_path='' as $$
declare ctx jsonb:=nullif(current_setting('panda.access',true),'')::jsonb; b date; a date; s public.panda_signups; n integer; today date; k text;
begin
 if tg_op='UPDATE' then b:=panda_private.access_date(old.data); end if;
 a:=panda_private.access_date(new.data);
 if a is not distinct from b and ctx is null or not exists(select 1 from public.panda_accounts x where x.user_id=new.owner_id and x.role='client') then return null; end if;
 if ctx is null and auth.uid() is null then
  select * into s from public.panda_signups x where x.user_id=new.owner_id and x.state in ('created','completed') and x.access_started_at is null;
  if s.order_ref is not null then ctx:=jsonb_build_object('kind','order','order_ref',s.order_ref,'days',s.access_days); end if;
 end if;
 today:=panda_private.access_today(new.owner_id);k:=coalesce(ctx->>'kind','date');
 n:=case when ctx ? 'days' then (ctx->>'days')::integer when a is null or b is null then null else a-greatest(b,today-1) end;
 insert into panda_private.access_history(client_id,kind,order_ref,days,before,after,by_user,undoes,parts,change)
 values(new.owner_id,k,ctx->>'order_ref',n,b,a,auth.uid(),(ctx->>'undoes')::bigint,
  case when a is null then null when jsonb_typeof(ctx->'parts')='array' then ctx->'parts' else panda_private.parts_next(panda_private.access_parts(new.owner_id),k,ctx->>'order_ref',n,b,a,today) end,
  nullif(ctx->'change','null'::jsonb));
 return null;
end $$;
-- Writes the date, and the package if there is another one.
create or replace function panda_private.access_set(p_client uuid, p_date date, p_ctx jsonb, p_package text) returns void
language plpgsql volatile security definer set search_path='' as $$
declare d jsonb; was date; ends text;
begin
 select r.data into d from public.panda_records r where r.kind='clients' and r.id=p_client::text for update;
 if d is null then raise exception 'The client profile is missing.'; end if;
 was:=panda_private.access_date(d);ends:=d->>'end_date';
 if p_date is not null and (ends is null or ends<to_char(p_date,'YYYY-MM-DD') or ends=to_char(was,'YYYY-MM-DD')) then ends:=greatest(to_char(p_date,'YYYY-MM-DD'),coalesce(d->>'start_date','')); end if;
 d:=case when p_date is null then d-'access_expires_on' else d||jsonb_build_object('access_expires_on',to_char(p_date,'YYYY-MM-DD'),'end_date',ends) end;
 if p_package is not null then
  if not exists(select 1 from public.panda_records r where r.kind='packages' and r.id=p_package) then raise exception 'The package is missing.'; end if;
  d:=d||jsonb_build_object('package_id',p_package);
 end if;
 perform set_config('panda.access',coalesce(p_ctx::text,''),true);
 update public.panda_records set data=d,revision=revision+1,updated_at=now() where kind='clients' and id=p_client::text;
 perform set_config('panda.access','',true);
end $$;
create or replace function panda_private.access_write(p_client uuid, p_date date, p_ctx jsonb) returns void
language sql volatile security definer set search_path='' as $$ select panda_private.access_set(p_client,p_date,p_ctx,null) $$;
-- A line that changes no date: an order without unused days was refunded or moved.
create or replace function panda_private.access_note(p_client uuid, p_kind text, p_ref text) returns void
language sql volatile security definer set search_path='' as $$
 insert into panda_private.access_history(client_id,kind,order_ref,days,before,after,by_user,parts)
 select p_client,p_kind,p_ref,0,a.access_expires_on,a.access_expires_on,auth.uid(),panda_private.access_parts(p_client) from public.panda_accounts a where a.user_id=p_client
$$;

-- Lines from before 051: worked out in order. Only for clients whose lines have none yet.
do $migration$
declare c record; h record; p jsonb; day date; tz text;
begin
 for c in select distinct x.client_id from panda_private.access_history x where not exists(select 1 from panda_private.access_history y where y.client_id=x.client_id and y.parts is not null) loop
  p:=null;select coalesce(a.timezone,panda_private.default_timezone()) into tz from public.panda_accounts a where a.user_id=c.client_id;
  for h in select * from panda_private.access_history x where x.client_id=c.client_id order by x.id loop
   day:=(h.at at time zone tz)::date;
   if h.kind='undo' then
    select x.parts into p from panda_private.access_history x where x.client_id=c.client_id and x.id<h.undoes order by x.id desc limit 1;
    p:=case when h.after is null then null when h.before is null and p is null then panda_private.parts_fit('[]',h.after,day) else panda_private.parts_fit(p,h.after,day) end;
   else
    -- The first line of a period from before 050 has no dates: it began on that day.
    p:=panda_private.parts_next(p,h.kind,h.order_ref,h.days,h.before,case when h.kind='order' and h.before is null and h.after is null then day+h.days-1 else h.after end,day);
   end if;
   update panda_private.access_history x set parts=p where x.id=h.id and x.parts is distinct from p;
  end loop;
 end loop;
end $migration$;

-- The days of an order that this client has not used yet, from tomorrow on. Null when they cannot be counted: there is, or was
-- in between, no end date.
create or replace function panda_private.order_unused(p_client uuid, p_ref text) returns integer
language plpgsql stable security definer set search_path='' as $$
declare base panda_private.access_history; cur date; today date:=panda_private.access_today(p_client);
begin
 select * into base from panda_private.access_lines h where h.client_id=p_client and h.order_ref=p_ref and h.kind in ('order','moved_in') order by h.id desc limit 1;
 select a.access_expires_on into cur from public.panda_accounts a where a.user_id=p_client;
 if base.id is null or cur is null or exists(select 1 from panda_private.access_lines h where h.client_id=p_client and h.id>base.id and (h.after is null or h.before is null)) then return null; end if;
 return coalesce((select sum(greatest(0,(x->>'to')::date-greatest((x->>'from')::date-1,today)))::integer
  from jsonb_array_elements(panda_private.parts_fit(panda_private.access_parts(p_client),cur,today)) x where x->>'ref'=p_ref),0);
end $$;
create or replace function panda_private.access_take(p_client uuid, p_days integer, p_kind text, p_ref text) returns integer
language plpgsql volatile security definer set search_path='' as $$
declare cur date; next date;
begin
 select a.access_expires_on into cur from public.panda_accounts a where a.user_id=p_client for update;
 next:=least(cur,greatest(cur-p_days,panda_private.access_today(p_client)));
 if next is distinct from cur then perform panda_private.access_write(p_client,next,jsonb_build_object('kind',p_kind,'order_ref',p_ref,'days',next-cur));
 else perform panda_private.access_note(p_client,p_kind,p_ref); end if;
 return cur-next;
end $$;

-- 4. Credit --------------------------------------------------------------------------------------------------------------------------
-- up: the second package has everything of the first and more; down: the other way round.
create or replace function panda_private.package_step(p_from text, p_to text) returns text
language sql stable security definer set search_path='' as $$
 select case when p_from=p_to then 'same' when a.f is null or b.f is null or a.f@>b.f and b.f@>a.f then 'other' when b.f@>a.f then 'up' when a.f@>b.f then 'down' else 'other' end
 from (select (select r.data->'features' from public.panda_records r where r.kind='packages' and r.id=p_from) f) a,(select (select r.data->'features' from public.panda_records r where r.kind='packages' and r.id=p_to) f) b
$$;
-- What was paid for an order and not given back. open: a refund waits for the coach.
create or replace function panda_private.order_money(p_ref text) returns table(paid numeric, net numeric, currency text, open boolean)
language sql stable security definer set search_path='' as $$
 select o.amount,o.amount*(1-least(1,coalesce((select sum(k.share) from (select max(least(f.refunded/f.total,1)) share from panda_private.order_refunds f where f.order_ref=p_ref group by f.kind) k),0))),o.currency,
  exists(select 1 from panda_private.order_refunds f where f.order_ref=p_ref and f.state='waiting')
 from (select x.amount,x.currency,0 rank from panda_private.access_orders x where x.order_ref=p_ref
  union all select s.amount,s.currency,1 from public.panda_signups s where s.order_ref=p_ref order by rank limit 1) o
$$;
-- The value of days that are left, each part on its own. why: the first reason that it cannot be counted.
create or replace function panda_private.parts_value(p_parts jsonb, p_currency text, p_today date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare x jsonb; m record; v numeric; total numeric:=0; list jsonb:='[]'; why text; w text; unused integer:=0;
begin
 for x in select e.value from jsonb_array_elements(p_parts) with ordinality e order by e.ordinality loop
  v:=0;w:=null;unused:=unused+(x->>'to')::date-(x->>'from')::date+1;
  if x->>'ref' is null then w:=case when (x->>'to')::date>p_today then 'free_days' end;
  else
   select * into m from panda_private.order_money(x->>'ref');
   if coalesce(m.paid,0)=0 then w:=case when (x->>'to')::date>p_today then 'free_days' end;
   elsif m.open then w:='refund_open';
   elsif m.currency is distinct from p_currency then w:='currency';
   else v:=m.net*(x->>'od')::numeric/(x->>'base')::numeric; end if;
  end if;
  why:=coalesce(why,w);total:=total+v;list:=list||to_jsonb(v);
 end loop;
 return jsonb_strip_nulls(jsonb_build_object('why',why,'credit',total,'values',list,'unused',unused));
end $$;
-- Those days as days of the new package: p_price money buys p_days days. p_credit: the amount the coach typed.
create or replace function panda_private.parts_convert(p_parts jsonb, p_value jsonb, p_credit numeric, p_days numeric, p_price numeric, p_today date) returns jsonb
language plpgsql immutable set search_path='' as $$
declare x record; o jsonb:='[]'; known numeric:=(p_value->>'credit')::numeric; scale numeric:=1; run numeric:=0; given integer:=0; n integer; at date:=p_today; total integer;
begin
 if coalesce(p_price,0)=0 or coalesce(p_credit,known)=0 then return o; end if;
 if p_credit is not null and p_credit<known then scale:=p_credit/known; end if;
 total:=ceil(round(coalesce(p_credit,known)*p_days/p_price,6));
 for x in select e.value,(p_value->'values'->>(e.ordinality::integer-1))::numeric v from jsonb_array_elements(p_parts) with ordinality e order by e.ordinality loop
  -- Rounded up once, over all of them.
  run:=run+x.v*scale;n:=least(total,ceil(round(run*p_days/p_price,6))::integer)-given;
  if n>0 then o:=o||panda_private.access_part(x.value->>'ref',at,at+n-1,(x.value->>'od')::numeric*scale,(x.value->>'base')::numeric,null);given:=given+n;at:=at+n; end if;
 end loop;
 if total>given then o:=o||panda_private.access_part(null,at,at+total-given-1,null,null,null); end if;
 return o;
end $$;

-- What a client has: today, the package, the last day and the days that are left. For one who never chose a password: what they
-- will have, with the orders that wait for it. open: no end date.
create or replace function panda_private.access_state(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare today date:=panda_private.access_today(p_client); cur date; pkg text; st jsonb; pl jsonb; r record; s public.panda_signups;
begin
 select a.access_expires_on into cur from public.panda_accounts a where a.user_id=p_client;
 select c.data->>'package_id' into pkg from public.panda_records c where c.kind='clients' and c.id=p_client::text;
 st:=jsonb_build_object('today',today,'pkg',pkg,'end',cur,'open',cur is null,'unstarted',false,'parts',coalesce((select jsonb_agg(
   case when (x->>'from')::date<today then panda_private.access_part(x->>'ref',today,(x->>'to')::date,(x->>'od')::numeric*((x->>'to')::date-today+1)/((x->>'to')::date-(x->>'from')::date+1),(x->>'base')::numeric,x->>'pkg') else x end order by (x->>'from')::date)
  from jsonb_array_elements(case when cur is null then '[]'::jsonb else panda_private.parts_fit(panda_private.access_parts(p_client),cur,today) end) x where (x->>'to')::date>=today),'[]'::jsonb));
 if not panda_private.access_unstarted(p_client) then return st; end if;
 select * into s from public.panda_signups x where x.user_id=p_client and x.state in ('created','completed');
 st:=st||jsonb_build_object('open',false,'unstarted',true,'end',today+s.access_days-1,'parts',jsonb_build_array(panda_private.access_part(s.order_ref,today,today+s.access_days-1,s.access_days,s.access_days,null)));
 for r in select o.* from panda_private.access_orders o where o.client_id=p_client and o.state='queued' order by o.paid_at,o.created_at loop
  pl:=panda_private.access_plan(st,r.order_ref,r.package_id,r.access_days,r.amount,r.currency,r.how,r.credit);
  if not pl ? 'why' then st:=st||jsonb_build_object('pkg',pl->'pkg','end',pl->'end','parts',pl->'parts'); end if;
 end loop;
 return st;
end $$;
-- What an order does to it. p_how null: by the rules; now: today, with credit; after: when the dearer days end; days: only more
-- days, the package stays. {why} when the coach has to decide or to type the amount.
create or replace function panda_private.access_plan(p_state jsonb, p_ref text, p_pkg text, p_days integer, p_amount numeric, p_currency text, p_how text, p_credit numeric) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare today date:=(p_state->>'today')::date; cur text:=p_state->>'pkg'; live jsonb:=p_state->'parts'; n integer:=jsonb_array_length(p_state->'parts');
 how text:=p_how; step text:=panda_private.package_step(p_state->>'pkg',p_pkg); conv jsonb; rest jsonb; v jsonb; o jsonb; x jsonb; pos integer; at date; tag text; got integer:=0; why text;
begin
 if (p_state->>'open')::boolean and coalesce(how,'after')='after' then return jsonb_build_object('why','no_end_date'); end if;
 if how is null then
  how:=case when step='same' then 'days' when n=0 or step='up' then 'now' when step='down' then 'after' end;
  if how is null then return jsonb_build_object('why','other_package'); end if;
  -- Days that nobody paid for: another package is the coach's decision.
  if step<>'same' and exists(select 1 from jsonb_array_elements(live) p where p->>'ref' is null and (p->>'to')::date>today) then why:='free_days'; end if;
 elsif how='after' and n=0 then how:='now'; end if;
 if how='now' then
  select coalesce(jsonb_agg(p order by (p->>'from')::date) filter (where coalesce(p->>'pkg',cur) is distinct from p_pkg),'[]'),coalesce(jsonb_agg(p order by (p->>'from')::date) filter (where coalesce(p->>'pkg',cur)=p_pkg),'[]') into conv,rest from jsonb_array_elements(live) p;
  v:=panda_private.parts_value(conv,p_currency,today);
  why:=coalesce(why,v->>'why',case when coalesce(p_amount,0)=0 and jsonb_array_length(conv)>0 then 'no_amount' end);
  if p_credit is null and why is not null then return jsonb_build_object('why',why,'how',how,'credit',round((v->>'credit')::numeric,2),'currency',p_currency,'unused',v->'unused'); end if;
  if coalesce(p_credit,(v->>'credit')::numeric)*p_days>3660*coalesce(nullif(p_amount,0),0.01) then return jsonb_build_object('why','too_long','how',how,'credit',round((v->>'credit')::numeric,2),'currency',p_currency); end if;
  o:=panda_private.parts_convert(conv,v,p_credit,p_days,p_amount,today);
  select coalesce(sum((p->>'to')::date-(p->>'from')::date+1),0) into got from jsonb_array_elements(o) p;
  at:=today+got;
  for x in select p from jsonb_array_elements(rest) with ordinality e(p,i) order by e.i loop
   o:=o||((x-'pkg')||jsonb_build_object('from',at,'to',at+((x->>'to')::date-(x->>'from')::date)));at:=at+((x->>'to')::date-(x->>'from')::date)+1;
  end loop;
  o:=o||panda_private.access_part(p_ref,at,at+p_days-1,p_days,p_days,null);
  return jsonb_build_object('how',how,'pkg',p_pkg,'parts',o,'end',at+p_days-1,'starts_on',today,'credit',round(coalesce(p_credit,(v->>'credit')::numeric),2),'currency',p_currency,'credit_days',got,'unused',v->'unused');
 end if;
 if why is not null then return jsonb_build_object('why',why,'how',how); end if;
 -- Behind the days of the same or a dearer package, before those of a cheaper one that wait.
 pos:=n;
 if how='after' or step='same' then
  while pos>0 and live->(pos-1) ? 'pkg' and panda_private.package_step(live->(pos-1)->>'pkg',p_pkg)='up' loop pos:=pos-1; end loop;
 end if;
 at:=case when pos=0 then today else (live->(pos-1)->>'to')::date+1 end;
 tag:=case when how='days' and step<>'same' then live->(n-1)->>'pkg' when pos>0 and live->(pos-1) ? 'pkg' or p_pkg<>cur then p_pkg end;
 o:='[]';
 for x in select e.p||jsonb_build_object('i',e.i) from jsonb_array_elements(live) with ordinality e(p,i) order by e.i loop
  if (x->>'i')::integer=pos+1 then o:=o||panda_private.access_part(p_ref,at,at+p_days-1,p_days,p_days,tag); end if;
  o:=o||case when (x->>'i')::integer>pos then (x-'i')||jsonb_build_object('from',(x->>'from')::date+p_days,'to',(x->>'to')::date+p_days) else x-'i' end;
 end loop;
 if pos=n then o:=o||panda_private.access_part(p_ref,at,at+p_days-1,p_days,p_days,tag); end if;
 return jsonb_build_object('how',how,'pkg',cur,'parts',o,'end',(o->-1->>'to')::date,'starts_on',at);
end $$;
-- What is remembered of a change of package, and told to the website.
create or replace function panda_private.plan_change(p_plan jsonb, p_from text, p_to text) returns jsonb
language sql immutable set search_path='' as $$
 select case when p_from is distinct from p_to and p_plan->>'how' in ('now','after') then jsonb_strip_nulls(jsonb_build_object('how',p_plan->'how','from',p_from,'to',p_to,'credit',p_plan->'credit','currency',case when p_plan ? 'credit' then p_plan->'currency' end,
  'credit_days',p_plan->'credit_days','unused',p_plan->'unused','starts_on',p_plan->'starts_on')) end
$$;

-- Gives an order in access_orders to a client: now, or with their first password. Returns why the coach has to decide, or null.
create or replace function panda_private.order_give(p_ref text, p_client uuid, p_how text, p_credit numeric) returns text
language plpgsql volatile security definer set search_path='' as $$
declare o panda_private.access_orders; st jsonb; pl jsonb; ch jsonb; k text;
begin
 select * into o from panda_private.access_orders where order_ref=p_ref for update;
 st:=panda_private.access_state(p_client);
 pl:=panda_private.access_plan(st,p_ref,o.package_id,o.access_days,o.amount,o.currency,p_how,p_credit);
 if pl ? 'why' then return pl->>'why'; end if;
 ch:=panda_private.plan_change(pl,st->>'pkg',o.package_id);
 if (st->>'unstarted')::boolean then
  update panda_private.access_orders set state='queued',reason=null,client_id=p_client,how=pl->>'how',credit=p_credit,change=ch-'starts_on'-'credit'-'currency'-'credit_days'-'unused',updated_at=now() where order_ref=p_ref;
  return null;
 end if;
 k:=case when exists(select 1 from panda_private.access_history h where h.order_ref=p_ref and h.kind='order') then 'moved_in' else 'order' end;
 -- days: how much longer the access is now. A dearer package with a long rest of the old one can make it shorter.
 perform panda_private.access_set(p_client,(pl->>'end')::date,jsonb_build_object('kind',k,'order_ref',p_ref,'parts',pl->'parts','change',ch,
  'days',(pl->>'end')::date-greatest(coalesce((st->>'end')::date,(st->>'today')::date-1),(st->>'today')::date-1)),case when pl->>'pkg' is distinct from st->>'pkg' then pl->>'pkg' end);
 update panda_private.access_orders set state='applied',reason=null,client_id=p_client,expires_on=(pl->>'end')::date,change=ch,how=pl->>'how',credit=p_credit,updated_at=now() where order_ref=p_ref;
 return null;
end $$;
create or replace function panda_private.order_apply(p_ref text, p_client uuid) returns void
language plpgsql volatile security definer set search_path='' as $$ begin perform panda_private.order_give(p_ref,p_client,'days',null); end $$;
create or replace function panda_private.apply_queued() returns trigger
language plpgsql security definer set search_path='' as $$
declare r record; w text;
begin
 for r in select o.order_ref,o.how,o.credit from panda_private.access_orders o where o.client_id=new.user_id and o.state='queued' order by o.paid_at,o.created_at loop
  w:=panda_private.order_give(r.order_ref,new.user_id,coalesce(r.how,'days'),r.credit);
  -- Something changed since: a refund waits for the coach, for example.
  if w is not null then update panda_private.access_orders set state='waiting',reason=w,updated_at=now() where order_ref=r.order_ref; end if;
 end loop;
 return null;
end $$;

-- 5. A package that was waiting begins -------------------------------------------------------------------------------------------------
create or replace function panda_private.access_flip(p_client uuid) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare st jsonb:=panda_private.access_state(p_client); tag text; p jsonb; cur text;
begin
 tag:=st->'parts'->0->>'pkg';
 if tag is null or (st->>'unstarted')::boolean or not exists(select 1 from public.panda_records r where r.kind='packages' and r.id=tag) then return false; end if;
 -- The mark goes from the days of this package only: the next one still waits.
 select jsonb_agg(case when x.i<=coalesce((select min(y.i)-1 from jsonb_array_elements(st->'parts') with ordinality y(v,i) where y.v->>'pkg' is distinct from tag),1000) then x.v-'pkg' else x.v end order by x.i) into p from jsonb_array_elements(st->'parts') with ordinality x(v,i);
 cur:=st->>'pkg';
 perform panda_private.access_set(p_client,(st->>'end')::date,jsonb_build_object('kind','package','order_ref',p->0->>'ref','days',0,'parts',p,'change',jsonb_build_object('how','began','from',cur,'to',tag)),case when cur is distinct from tag then tag end);
 return true;
end $$;
create or replace function panda_private.access_tick() returns integer
language plpgsql volatile security definer set search_path='' as $$
declare r record; n integer:=0;
begin
 perform pg_advisory_xact_lock(hashtext('panda_signup'));
 for r in select a.user_id from public.panda_accounts a cross join lateral (select panda_private.access_parts(a.user_id) p) h
  where a.role='client' and jsonb_typeof(h.p)='array' and exists(select 1 from jsonb_array_elements(h.p) x where x ? 'pkg' and (x->>'from')::date<=panda_private.access_today(a.user_id)) loop
  begin
   if panda_private.access_flip(r.user_id) then n:=n+1; end if;
  exception when others then raise warning 'A package did not begin: %',sqlstate; end;
 end loop;
 return n;
end $$;
-- For the client's own page: the package that comes next.
create or replace function panda_private.next_package(p_client uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('name',(select r.data->>'name' from public.panda_records r where r.kind='packages' and r.id=x->>'pkg'),'from',x->>'from')
 from jsonb_array_elements(case when jsonb_typeof(panda_private.access_parts(p_client))='array' then panda_private.access_parts(p_client) else '[]'::jsonb end) x where x ? 'pkg' order by (x->>'from')::date limit 1
$$;
do $migration$
declare def text; f constant regprocedure:='public.panda_access_status()'::regprocedure; anchor constant text:=$p$  'timezone',tz,$p$; marker constant text:='-- Panda package credit: the package that comes next (051).';
begin
 select pg_get_functiondef(f) into def;
 if position(marker in def)=0 then
  if (length(def)-length(replace(def,anchor,'')))/length(anchor)<>1 then raise exception 'Unexpected panda_access_status() source; review migration 051'; end if;
  execute replace(def,anchor,anchor||$p$
  $p$||marker||$p$
  'next_package',case when a.role='client' then panda_private.next_package(a.user_id) end,$p$);
 end if;
end $migration$;

-- 6. The website's orders -----------------------------------------------------------------------------------------------------------------
create or replace function panda_private.order_answer(p_ref text) returns jsonb
language sql stable security definer set search_path='' as $$
 select case o.state when 'waiting' then jsonb_build_object('code','order_waiting') when 'closed' then jsonb_build_object('code','order_closed')
  when 'cancelled' then jsonb_build_object('code','order_refunded')
  else jsonb_build_object('code','renewed','username',a.username,'package_id',o.package_id,'days',o.access_days,'access_expires_on',o.expires_on,
   'paused',coalesce(not a.active,false),'setup_completed',not exists(select 1 from public.panda_signups s where s.user_id=a.user_id and s.state='created'))
   ||case when o.change is null then '{}'::jsonb else jsonb_build_object('change',o.change-'from'-'to') end end
 from panda_private.access_orders o left join public.panda_accounts a on a.user_id=o.client_id where o.order_ref=p_ref
$$;
-- 050's panda_order_begin with the rules above. p_who: the client is known already (a later migration).
create or replace function panda_private.order_begin(p_order_ref text, p_email text, p_name text, p_slug text, p_request_hash text,
 p_paid_at timestamptz, p_amount numeric, p_currency text, p_max_per_hour integer, p_renewals boolean, p_who uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare s public.panda_signups; o panda_private.access_orders; w panda_private.access_switches; p public.panda_signup_products; who uuid; strong integer; prof jsonb; why text;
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
 select * into w from panda_private.access_switches;
 if s.order_ref is null and o.order_ref is null and p_renewals and w.renewals then
  if p_who is not null then who:=p_who;strong:=1;
  else
   -- Another order of this email is being turned into an account at this moment.
   if exists(select 1 from public.panda_signups x where x.email_norm=p_email and x.state='claimed' and x.updated_at>now()-interval '10 minutes') then return jsonb_build_object('code','in_progress'); end if;
   select count(*) filter (where m.strong),(array_agg(m.client_id order by m.strong desc))[1] into strong,who from panda_private.order_matches(p_email) m;
  end if;
  if who is not null then
   select * into p from public.panda_signup_products x where x.slug=p_slug and x.active;
   if p.slug is null then return jsonb_build_object('code','unknown_package'); end if;
   perform panda_private.access_flip(who);
   select r.data into prof from public.panda_records r where r.kind='clients' and r.id=who::text for update;
   why:=case when strong=0 then 'contact_email' when strong>1 then 'several' when prof->>'status'='archived' then 'archived'
    when prof->>'package_id' is distinct from p.package_id and not w.credit then 'other_package' end;
   insert into panda_private.access_orders(order_ref,state,reason,email_norm,name,slug,package_id,access_days,request_hash,paid_at,amount,currency,wanted)
   values(p_order_ref,'waiting',why,p_email,p_name,p_slug,p.package_id,p.access_days,p_request_hash,p_paid_at,p_amount,p_currency,p_who);
   if why is null then
    why:=panda_private.order_give(p_order_ref,who,null,null);
    if why is not null then update panda_private.access_orders set reason=why where order_ref=p_order_ref; end if;
   end if;
   return panda_private.order_answer(p_order_ref);
  end if;
 end if;
 return public.panda_signup_begin(p_order_ref,p_email,p_name,p_slug,p_request_hash,p_paid_at,p_amount,p_currency,p_max_per_hour);
end $$;
create or replace function public.panda_order_begin(p_order_ref text, p_email text, p_name text, p_slug text, p_request_hash text,
 p_paid_at timestamptz, p_amount numeric, p_currency text, p_max_per_hour integer, p_renewals boolean) returns jsonb
language sql volatile security definer set search_path='' as $$
 select panda_private.order_begin(p_order_ref,p_email,p_name,p_slug,p_request_hash,p_paid_at,p_amount,p_currency,p_max_per_hour,p_renewals,null)
$$;

-- 7. The coach -----------------------------------------------------------------------------------------------------------------------------
-- "Switch now" for a package that waits: the days before it become days of that package. The price of a day is that of its order.
create or replace function panda_private.switch_plan(p_state jsonb, p_credit numeric) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare today date:=(p_state->>'today')::date; live jsonb:=p_state->'parts'; i integer; tag text; conv jsonb; v jsonb; m record; o jsonb; got integer; at date; x jsonb; lead boolean:=true;
begin
 select min(e.pos)-1 into i from jsonb_array_elements(live) with ordinality e(p,pos) where e.p ? 'pkg';
 if coalesce(i,0)=0 or (p_state->>'unstarted')::boolean then return jsonb_build_object('why','nothing'); end if;
 tag:=live->i->>'pkg';
 select * into m from panda_private.order_money(live->i->>'ref');
 select jsonb_agg(e.p order by e.pos) into conv from jsonb_array_elements(live) with ordinality e(p,pos) where e.pos<=i;
 v:=panda_private.parts_value(conv,m.currency,today);
 if coalesce(m.net,0)<=0 or m.open then return jsonb_build_object('why',case when m.open then 'refund_open' else 'no_amount' end,'to',tag); end if;
 if p_credit is null and v ? 'why' then return jsonb_build_object('why',v->'why','how','now','to',tag,'credit',round((v->>'credit')::numeric,2),'currency',m.currency,'unused',v->'unused'); end if;
 if coalesce(p_credit,(v->>'credit')::numeric)*(live->i->>'base')::numeric>3660*m.net then return jsonb_build_object('why','too_long','how','now','to',tag,'credit',round((v->>'credit')::numeric,2),'currency',m.currency); end if;
 o:=panda_private.parts_convert(conv,v,p_credit,(live->i->>'base')::numeric,m.net,today);
 select coalesce(sum((p->>'to')::date-(p->>'from')::date+1),0) into got from jsonb_array_elements(o) p;
 at:=today+got;
 for x in select e.p from jsonb_array_elements(live) with ordinality e(p,pos) where e.pos>i order by e.pos loop
  lead:=lead and x->>'pkg' is not distinct from tag;
  o:=o||(case when lead then x-'pkg' else x end||jsonb_build_object('from',at,'to',at+((x->>'to')::date-(x->>'from')::date)));at:=at+((x->>'to')::date-(x->>'from')::date)+1;
 end loop;
 return jsonb_build_object('how','now','pkg',tag,'to',tag,'parts',o,'end',at-1,'starts_on',today,'credit',round(coalesce(p_credit,(v->>'credit')::numeric),2),'currency',m.currency,'credit_days',got,'unused',v->'unused');
end $$;

-- What an order would do, before it is saved: only more days, now with credit, or after the days that are left. Without an order:
-- "Switch now". pick: the choice that the rules would make.
create or replace function public.panda_access_quote(p_order_ref text, p_client uuid, p_credit numeric) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare st jsonb; o panda_private.access_orders; s public.panda_signups; step text; r jsonb; k text;
begin
 if not panda_private.coach() then raise exception 'Coach access required.' using errcode='42501'; end if;
 if not exists(select 1 from public.panda_accounts a where a.user_id=p_client and a.role='client') then raise exception 'Choose an existing client.' using errcode='P0002'; end if;
 st:=panda_private.access_state(p_client);
 if p_order_ref is null then return jsonb_build_object('package',st->'pkg','now',panda_private.switch_plan(st,p_credit)-'parts'); end if;
 select * into o from panda_private.access_orders where order_ref=p_order_ref;
 if o.order_ref is null then
  select * into s from public.panda_signups where order_ref=p_order_ref;
  if s.order_ref is null then raise exception 'This order is not here.' using errcode='P0002'; end if;
  o.package_id:=s.package_id;o.access_days:=s.access_days;o.amount:=s.amount;o.currency:=s.currency;
 end if;
 step:=panda_private.package_step(st->>'pkg',o.package_id);
 r:=jsonb_build_object('package',st->'pkg','to',o.package_id,'step',step,'pick',case when step='same' or not (select w.credit from panda_private.access_switches w) then 'days' when step='down' and not (st->>'open')::boolean and jsonb_array_length(st->'parts')>0 then 'after' else 'now' end);
 foreach k in array case when r->>'pick'='days' then array['days'] else array['now','after','days'] end loop
  r:=r||jsonb_build_object(k,panda_private.access_plan(st,p_order_ref,o.package_id,o.access_days,o.amount,o.currency,k,case when k='now' then p_credit end)-'parts');
 end loop;
 return r;
end $$;
create or replace function panda_private.how_checked(p_how text, p_credit numeric) returns text
language plpgsql stable security definer set search_path='' as $$
begin
 if coalesce(p_how,'days') not in ('days','now','after') or p_credit is not null and (p_credit<0 or p_credit>10000000 or p_how is distinct from 'now')
  or p_how in ('now','after') and not (select w.credit from panda_private.access_switches w) then raise exception 'Choose what to do with this order.' using errcode='22023'; end if;
 return coalesce(p_how,'days');
end $$;
create or replace function panda_private.why_refused(p_why text) returns void
language plpgsql immutable set search_path='' as $$
begin
 if p_why is null then return;
 elsif p_why='too_long' then raise exception 'That is more than ten years. Check the amount.' using errcode='22023';
 elsif p_why='no_end_date' then raise exception 'This client has no end date. Choose the last day of access first.' using errcode='22023';
 elsif p_why='nothing' then raise exception 'This changed in the meantime. Look again before you change it.' using errcode='PT409'; end if;
 raise exception 'Type what the client paid for the days that are left.' using errcode='22023';
end $$;

create or replace function public.panda_access_order(p_order_ref text, p_decision text, p_client uuid, p_how text, p_credit numeric) returns jsonb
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
  perform panda_private.access_flip(p_client);
  perform panda_private.why_refused(panda_private.order_give(p_order_ref,p_client,panda_private.how_checked(p_how,p_credit),p_credit));
 elsif p_decision='new' and o.reason is distinct from 'undone' then update panda_private.access_orders set state='released' where order_ref=p_order_ref;
 elsif p_decision='close' then update panda_private.access_orders set state='closed' where order_ref=p_order_ref;
 else raise exception 'Choose what to do with this order.' using errcode='22023'; end if;
 update panda_private.access_orders set decided_by=auth.uid(),decided_at=now(),updated_at=now() where order_ref=p_order_ref returning * into o;
 return jsonb_build_object('state',o.state,'client_id',o.client_id,'access_expires_on',o.expires_on);
end $$;
create or replace function public.panda_access_order(p_order_ref text, p_decision text, p_client uuid default null) returns jsonb
language sql volatile security definer set search_path='' as $$ select public.panda_access_order(p_order_ref,p_decision,p_client,null::text,null::numeric) $$;

create or replace function public.panda_access_switch(p_client uuid, p_credit numeric, p_seen bigint) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare st jsonb; pl jsonb;
begin
 perform panda_private.access_guard(p_client,p_seen);
 if p_credit is not null and (p_credit<0 or p_credit>10000000) then raise exception 'Type what the client paid for the days that are left.' using errcode='22023'; end if;
 st:=panda_private.access_state(p_client);pl:=panda_private.switch_plan(st,p_credit);
 perform panda_private.why_refused(pl->>'why');
 perform panda_private.access_set(p_client,(pl->>'end')::date,jsonb_build_object('kind','switch','days',(pl->>'end')::date-(st->>'end')::date,'parts',pl->'parts','change',panda_private.plan_change(pl,st->>'pkg',pl->>'to')),pl->>'pkg');
 return public.panda_access_history(p_client);
end $$;

create or replace function public.panda_access_history(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare cur date; top panda_private.access_history; first text; st jsonb;
begin
 if not panda_private.coach() then raise exception 'Coach access required.' using errcode='42501'; end if;
 select a.access_expires_on into cur from public.panda_accounts a where a.user_id=p_client and a.role='client';
 if not found then raise exception 'Choose an existing client.' using errcode='P0002'; end if;
 select * into top from panda_private.access_lines h where h.client_id=p_client order by h.id desc limit 1;
 select s.order_ref into first from public.panda_signups s where s.user_id=p_client;
 st:=panda_private.access_state(p_client);
 return jsonb_build_object('expires_on',cur,'last',coalesce((select max(h.id) from panda_private.access_history h where h.client_id=p_client),0),
  -- Only the newest line can be undone: the date goes back to what it was before it, and the package too. The start of the access
  -- cannot, and neither can a package that began by itself.
  'undo',case when top.after is not distinct from cur and (top.days is distinct from 0 or top.change is not null) and not (top.kind='order' and top.order_ref is not distinct from first) and top.kind not in ('moved_out','package') then top.id
   when top.kind='refund' and top.before is null and top.after is not distinct from cur then top.id end,
  'unstarted',panda_private.access_unstarted(p_client),
  -- The package that waits for the days before it.
  'next',case when not (st->>'unstarted')::boolean then (select jsonb_build_object('package',x->>'pkg','from',x->>'from') from jsonb_array_elements(st->'parts') x where x ? 'pkg' order by (x->>'from')::date limit 1) end,
  'lines',coalesce((select jsonb_agg(jsonb_build_object('id',h.id,'at',h.at,'kind',h.kind,'order_ref',h.order_ref,'days',h.days,'before',h.before,'after',h.after,'change',h.change,'by',
     (select a.username from public.panda_accounts a where a.user_id=h.by_user),'undone',exists(select 1 from panda_private.access_history u where u.undoes=h.id)) order by h.id desc)
    from (select * from panda_private.access_history x where x.client_id=p_client order by x.id desc limit 100) h),'[]'::jsonb),
  -- The orders this client has now: these can be moved to another client.
  'orders',coalesce((select jsonb_agg(q.x order by q.at desc) from (
    select o.paid_at at,jsonb_build_object('ref',o.order_ref,'days',o.access_days,'package',o.package_id,'paid_at',o.paid_at,'amount',o.amount,'currency',o.currency,'state',o.state) x from panda_private.access_orders o where o.client_id=p_client and o.state in ('applied','queued')
    union all select s.paid_at,jsonb_build_object('ref',s.order_ref,'days',s.access_days,'package',s.package_id,'paid_at',s.paid_at,'amount',s.amount,'currency',s.currency,'state',case when s.access_started_at is null then 'queued' else 'applied' end)
     from public.panda_signups s where s.user_id=p_client and s.state in ('created','completed') and not exists(select 1 from panda_private.access_orders o where o.order_ref=s.order_ref)) q),'[]'::jsonb));
end $$;

create or replace function public.panda_access_waiting() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not panda_private.coach() then raise exception 'Coach access required.' using errcode='42501'; end if;
 return jsonb_build_object(
  'orders',coalesce((select jsonb_agg(jsonb_build_object('ref',o.order_ref,'state',o.state,'reason',o.reason,'name',o.name,'email',o.email_norm,'days',o.access_days,'package_id',o.package_id,
     'amount',o.amount,'currency',o.currency,'paid_at',o.paid_at,'refunded',(select max(f.refunded) from panda_private.order_refunds f where f.order_ref=o.order_ref and f.kind='refund'),
     'clients',case when o.client_id is not null then jsonb_build_array(o.client_id) when exists(select 1 from public.panda_accounts a where a.user_id=o.wanted) then jsonb_build_array(o.wanted) else coalesce((select jsonb_agg(m.client_id order by m.strong desc) from panda_private.order_matches(o.email_norm) m where m.strong or o.reason in ('contact_email','undone')),'[]'::jsonb) end) order by o.created_at)
    from panda_private.access_orders o where o.state in ('waiting','released')),'[]'::jsonb),
  'refunds',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'ref',f.order_ref,'kind',f.kind,'refunded',f.refunded,'total',f.total,'currency',f.currency,'full',f.is_full,'client_id',f.client_id,'at',f.created_at,
     'days',x.days,'unused',x.unused,'expires_on',(select a.access_expires_on from public.panda_accounts a where a.user_id=f.client_id),
     -- The same share of the days as of the money, less what an earlier refund of this order took already. Days that became days of
     -- another package count as those: 60 days of Starter can be 20 days of Elite.
     'suggested',greatest(0,least(coalesce(x.unused,x.days),round(x.days*least(f.refunded/f.total,1)*x.rate)::integer-coalesce((select sum(g.days_removed)::integer from panda_private.order_refunds g where g.order_ref=f.order_ref and g.state='applied'),0)))) order by f.created_at)
    from panda_private.order_refunds f cross join lateral (select coalesce((select o.access_days from panda_private.access_orders o where o.order_ref=f.order_ref),(select s.access_days from public.panda_signups s where s.order_ref=f.order_ref)) days,
     case when f.client_id is not null then panda_private.order_unused(f.client_id,f.order_ref) end unused,
     coalesce((select ((p->>'to')::date-(p->>'from')::date+1)/nullif((p->>'od')::numeric,0) from jsonb_array_elements(case when jsonb_typeof(panda_private.access_parts(f.client_id))='array' then panda_private.access_parts(f.client_id) else '[]'::jsonb end) p where p->>'ref'=f.order_ref limit 1),1) rate) x
    where f.state='waiting' and f.client_id is not null),'[]'::jsonb));
end $$;

-- The newest line only. An order that is undone waits for the coach again; a package goes back to the one before.
create or replace function public.panda_access_undo(p_client uuid, p_id bigint) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare h panda_private.access_history; view_ jsonb; p jsonb; back text;
begin
 perform panda_private.access_guard(p_client,null);
 view_:=public.panda_access_history(p_client);
 if p_id is null or view_->>'undo' is distinct from p_id::text then raise exception 'This changed in the meantime. Look again before you change it.' using errcode='PT409'; end if;
 select * into h from panda_private.access_history where id=p_id;
 if h.before is not null then
  select x.parts into p from panda_private.access_history x where x.client_id=p_client and x.id<h.id order by x.id desc limit 1;
  p:=panda_private.parts_fit(p,h.before,panda_private.access_today(p_client));
 end if;
 -- Not when the coach has chosen another package since.
 if h.change->>'how'='now' and exists(select 1 from public.panda_records r where r.kind='clients' and r.id=p_client::text and r.data->>'package_id'=h.change->>'to') then back:=h.change->>'from'; end if;
 perform panda_private.access_set(p_client,h.before,jsonb_build_object('kind','undo','order_ref',h.order_ref,'days',-h.days,'undoes',h.id,'parts',p),back);
 -- moved_in: an order that was given a second time, or came from another client. It waits for the coach too.
 if h.kind in ('order','moved_in') then
  update panda_private.access_orders set state='waiting',reason='undone',client_id=null,expires_on=null,change=null,how=null,credit=null,decided_by=auth.uid(),decided_at=now(),updated_at=now() where order_ref=h.order_ref;
 elsif h.kind='refund' then
  update panda_private.order_refunds set state='closed',days_removed=0,decided_by=auth.uid(),decided_at=now() where order_ref=h.order_ref and client_id=p_client and state='applied';
  -- A first order that had not begun: it can begin again.
  if h.before is null then update public.panda_signups set access_started_at=null,updated_at=now() where order_ref=h.order_ref and user_id=p_client; end if;
 end if;
 return public.panda_access_history(p_client);
end $$;

create or replace function public.panda_access_move(p_order_ref text, p_from uuid, p_to uuid, p_how text, p_credit numeric) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare s public.panda_signups; o panda_private.access_orders; n integer; days integer; how text:=panda_private.how_checked(p_how,p_credit); left_ numeric;
begin
 perform panda_private.access_guard(p_from,null);
 if p_to is null or p_to=p_from then raise exception 'Choose the other client.' using errcode='22023'; end if;
 perform panda_private.access_guard(p_to,null);
 perform panda_private.access_flip(p_to);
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
  select (x->>'base')::numeric into left_ from jsonb_array_elements(case when jsonb_typeof(panda_private.access_parts(p_from))='array' then panda_private.access_parts(p_from) else '[]'::jsonb end) x where x->>'ref'=p_order_ref limit 1;
  days:=greatest(1,coalesce(round(left_)::integer,days-coalesce((select sum(-h.days) from panda_private.access_lines h where h.client_id=p_from and h.order_ref=p_order_ref and h.kind='refund'),0)::integer));
  n:=panda_private.order_unused(p_from,p_order_ref);
  if n is null then perform panda_private.access_note(p_from,'moved_out',p_order_ref); else perform panda_private.access_take(p_from,n,'moved_out',p_order_ref); end if;
 end if;
 insert into panda_private.access_orders(order_ref,state,client_id,email_norm,name,slug,package_id,access_days,request_hash,paid_at,amount,currency)
 select s.order_ref,'applied',p_to,s.email_norm,s.name,s.slug,s.package_id,days,s.request_hash,s.paid_at,s.amount,s.currency where o.order_ref is null
 on conflict do nothing;
 update panda_private.access_orders set access_days=days,decided_by=auth.uid(),decided_at=now() where order_ref=p_order_ref;
 perform panda_private.why_refused(panda_private.order_give(p_order_ref,p_to,how,p_credit));
 update panda_private.order_refunds set client_id=p_to where order_ref=p_order_ref and state='waiting';
 return public.panda_access_history(p_from);
end $$;
create or replace function public.panda_access_move(p_order_ref text, p_from uuid, p_to uuid) returns jsonb
language sql volatile security definer set search_path='' as $$ select public.panda_access_move(p_order_ref,p_from,p_to,null::text,null::numeric) $$;

-- 8. Privileges -------------------------------------------------------------------------------------------------------------------------------
do $migration$
declare f record;
begin
 for f in select p.oid::regprocedure::text sig,n.nspname ns,p.proname name from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='panda_private' and p.proname in ('access_clock','access_switch','access_part','parts_fit','parts_take','parts_next','access_parts','log_access','access_set','access_write','access_note','order_unused','access_take','package_step','order_money','parts_value',
    'parts_convert','access_state','access_plan','plan_change','order_give','order_apply','apply_queued','access_flip','access_tick','next_package','order_answer','order_begin','switch_plan','how_checked','why_refused')
   or n.nspname='public' and p.proname in ('panda_order_begin','panda_access_quote','panda_access_switch','panda_access_history','panda_access_waiting','panda_access_order','panda_access_undo','panda_access_move') loop
  execute 'revoke all on function '||f.sig||' from public, anon, authenticated, service_role';
  if f.name='panda_order_begin' then execute 'grant execute on function '||f.sig||' to service_role';
  elsif f.ns='public' then execute 'grant execute on function '||f.sig||' to authenticated'; end if;
 end loop;
end $migration$;
commit;
