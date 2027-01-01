-- TRAIN WITH PANDA · A new client starts without a plan (migration 056).
-- Until now every new client got one training plan and one nutrition plan by itself, the same for everybody: from the website as
-- panda_signup_products said, and from "Add client". From here the coach chooses, and until then the client waits for a plan.
--  1. "No plan" is an empty program_id or nutrition_id, as cardio_id always had it. Saving, assigning and registering allow it
--     (PATCHED: guard_client_assignment, panda_save, panda_register_client). Any other value must still be a published plan.
--  2. An order on the website makes a client without plans (PATCHED: panda_signup_register) and is no longer refused because of a
--     plan (signup_product_problem). program_id, nutrition_id and cardio_id of panda_signup_products stay as they are, unused.
--  3. A plan that is not there is never missed (PATCHED: day_plan, client_days, client_light):
--       without a nutrition plan water works as before, with 3 liters a day; PandaPlans.WATER in 25-plans.js is the same number;
--       a past day on which the client had no plan asks for no workout and no meals, also after a plan was assigned;
--       the coach's overview counts from the day of the first training plan, and a client who waits for one is 'needs_plan', not
--       "not logging", and raises no alert. 'plan_since' is the day from which the client waits.
-- Clients keep the plans they have. No ready-made plan or template is changed or deleted. The "plan is ready" notification (039)
-- already goes out when a plan is assigned where there was none.
-- Safe to re-run. After a re-run of an earlier migration that replaces one of these functions this one is needed again.
begin;
set local lock_timeout='15s';

-- 1. Preflight ----------------------------------------------------------------------------------
do $migration$
begin
 if to_regprocedure('panda_private.day_plan(uuid,date,text)') is null or to_regprocedure('panda_private.client_light(uuid,timestamptz)') is null or to_regclass('panda_private.plan_assignments') is null
  or to_regprocedure('panda_private.signup_product_problem(public.panda_signup_products)') is null then raise exception 'Migrations 026, 043 and 045 are not installed; review migration 056'; end if;
end $migration$;

-- 2. Did the client have a plan of this part on that day? ---------------------------------------------------------------
-- Today and later: what is assigned now counts. Without any history (it is written since 045) a plan counts as always there.
create or replace function panda_private.had_plan(p_client uuid, p_part text, p_day date) returns boolean
language sql stable security definer set search_path='' as $$
 select p_day>=panda_private.client_today(p_client)
  or not exists(select 1 from panda_private.plan_assignments a where a.client_id=p_client and a.part=p_part)
  or exists(select 1 from panda_private.plan_assignments a cross join (select coalesce(x.timezone,panda_private.default_timezone()) tz from public.panda_accounts x where x.user_id=p_client) z
   where a.client_id=p_client and a.part=p_part and (a.from_at is null or (a.from_at at time zone z.tz)::date<=p_day) and (a.until_at is null or (a.until_at at time zone z.tz)::date>=p_day))
$$;
-- Since which day a client waits for a plan; null when they have one, or a package without plans. The training plan decides; in a
-- package without training the nutrition plan does.
create or replace function panda_private.plan_waiting(p_client uuid) returns date
language sql stable security definer set search_path='' as $$
 select (greatest(a.created_at,(select max(h.until_at) from panda_private.plan_assignments h where h.client_id=p_client and h.part=w.part)) at time zone coalesce(a.timezone,panda_private.default_timezone()))::date
 from public.panda_accounts a
 join public.panda_records c on c.kind='clients' and c.id=p_client::text
 join public.panda_records k on k.kind='packages' and k.id=c.data->>'package_id'
 cross join lateral (select case when k.data->'features' ? 'training' then 'training' when k.data->'features' ? 'nutrition' then 'nutrition' end part) w
 where a.user_id=p_client and w.part is not null and coalesce(c.data->>(case w.part when 'training' then 'program_id' else 'nutrition_id' end),'')=''
$$;
revoke all on function panda_private.had_plan(uuid,text,date), panda_private.plan_waiting(uuid) from public, anon, authenticated, service_role;

-- 3. The product of an order: only its package counts ------------------------------------------------------------------
create or replace function panda_private.signup_product_problem(p public.panda_signup_products) returns text
language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 select x.data into r from public.panda_records x where x.kind='packages' and x.id=p.package_id;
 if r is null then return 'Package '||p.package_id||' does not exist.'; end if;
 if r->'archived'='true'::jsonb then return 'Package '||p.package_id||' is archived.'; end if;
 return null;
end $$;
revoke all on function panda_private.signup_product_problem(public.panda_signup_products) from public, anon, authenticated, service_role;
comment on column public.panda_signup_products.program_id is 'Unused since migration 056: a new client starts without plans.';
comment on column public.panda_signup_products.nutrition_id is 'Unused since migration 056: a new client starts without plans.';
comment on column public.panda_signup_products.cardio_id is 'Unused since migration 056: a new client starts without plans.';

-- 4. The patches -------------------------------------------------------------------------------
-- Each old text must occur exactly once; a new text that is there already is skipped (re-run).
do $migration$
declare p record; def text; todo text;
begin
 for p in select * from (values
  (1,'panda_private.guard_client_assignment()',
   $o$if field='cardio_id' and coalesce(new.data->>'cardio_id','')='' then continue; end if;$o$,
   $r$if coalesce(new.data->>field,'')='' then continue; end if; -- No plan (056).$r$),
  (2,'public.panda_save(jsonb,text)',
   $o$foreach f in array array['package_id','program_id','nutrition_id'] loop
    if not exists($o$,
   $r$foreach f in array array['package_id','program_id','nutrition_id'] loop
    if f<>'package_id' and coalesce(body->>f,'')='' then continue; end if; -- No plan (056).
    if not exists($r$),
  (3,'public.panda_register_client(uuid,text,jsonb)',
   $o$not exists(select 1 from public.panda_records where kind='programs' and id=profile->>'program_id') or$o$,
   $r$(coalesce(profile->>'program_id','')<>'' and not exists(select 1 from public.panda_records where kind='programs' and id=profile->>'program_id')) or$r$),
  (4,'public.panda_register_client(uuid,text,jsonb)',
   $o$not exists(select 1 from public.panda_records where kind='nutrition_plans' and id=profile->>'nutrition_id') then$o$,
   $r$(coalesce(profile->>'nutrition_id','')<>'' and not exists(select 1 from public.panda_records where kind='nutrition_plans' and id=profile->>'nutrition_id')) then$r$),
  (5,'public.panda_signup_register(text,uuid,text)',
   $o$'program_id',p.program_id,'nutrition_id',p.nutrition_id,$o$,
   $r$'program_id','','nutrition_id','',$r$),
  (6,'public.panda_signup_register(text,uuid,text)',
   $o$ if p.cardio_id is not null then profile:=profile||jsonb_build_object('cardio_id',p.cardio_id); end if;$o$,
   $r$ -- The coach chooses the plans (056).$r$),
  (7,'panda_private.day_plan(uuid,date,text)',
   $o$ if f ? 'training' then
  select$o$,
   $r$ if f ? 'training' and panda_private.had_plan(p_client,'training',p_day) then
  select$r$),
  (8,'panda_private.day_plan(uuid,date,text)',
   $o$  if panda_private.valid_number(p->'targets'->'water',0.1,15) then$o$,
   $r$  -- Without a plan water works as before (056).
  if coalesce(c->>'nutrition_id','')='' then p:='{"targets":{"water":3}}'::jsonb; end if;
  if panda_private.valid_number(p->'targets'->'water',0.1,15) then$r$),
  (9,'panda_private.day_plan(uuid,date,text)',
   $o$  if jsonb_typeof(p->'variants')='array' and jsonb_array_length(p->'variants')>0 then$o$,
   $r$  if jsonb_typeof(p->'variants')='array' and jsonb_array_length(p->'variants')>0 and panda_private.had_plan(p_client,'nutrition',p_day) then$r$),
  (10,'panda_private.client_days(uuid,date,date,integer)',
   $o$steady:=plan ?| array['steps','water','meals'];$o$,
   $r$steady:=plan ?| array['steps','water'];$r$),
  (12,'panda_private.client_light(uuid,timestamptz)',
   $o$ for r in select * from panda_private.client_days($o$,
   $r$ waits:=panda_private.plan_waiting(p_client);
 -- The days before the first training plan are not held against the client (056).
 if waits is null then first:=greatest(first,(select case when bool_and(h.from_at is not null) then (min(h.from_at) at time zone tz)::date end from panda_private.plan_assignments h where h.client_id=p_client and h.part='training')); end if;
 for r in select * from panda_private.client_days($r$),
  (11,'panda_private.client_light(uuid,timestamptz)',
   $o$declare a public.panda_accounts; c jsonb;$o$,
   $r$declare a public.panda_accounts; waits date; c jsonb;$r$),
  (13,'panda_private.client_light(uuid,timestamptz)',
   $o$when starts>today then 'starts' when$o$,
   $r$when starts>today then 'starts' when waits is not null then 'needs_plan' when$r$),
  (14,'panda_private.client_light(uuid,timestamptz)',
   $o$why not in ('signin','setup','starts'),$o$,
   $r$why not in ('signin','setup','starts','needs_plan'),'plan_since',waits,$r$)
 ) x(n,f,orig,repl) order by n loop
  if to_regprocedure(p.f) is null then raise exception '% is missing; review migration 056',p.f; end if;
  select replace(pg_get_functiondef(to_regprocedure(p.f)),E'\r\n',E'\n') into def;
  continue when position(p.repl in def)>0;
  if (length(def)-length(replace(def,p.orig,'')))/length(p.orig)<>1 then raise exception 'Unexpected % source (%); review migration 056',p.f,p.n; end if;
  execute replace(def,p.orig,p.repl);
 end loop;
end $migration$;
commit;
