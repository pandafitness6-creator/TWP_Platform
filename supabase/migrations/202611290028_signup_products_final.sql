-- TRAIN WITH PANDA · Website package mapping: the final package structure.
-- Adds twelve website product slugs to panda_signup_products (migration 026):
--   starter-1/3/6/12-months -> essential,      30/90/180/365 days
--   pro-1/3/6/12-months     -> nutrition_only, 30/90/180/365 days
--   elite-1/3/6/12-months   -> coaching,       30/90/180/365 days
-- Each tier takes its default plans (program, nutrition, cardio) and check-in day from the level row it
-- replaces (starter <- level-1, pro <- level-2, elite <- level-3): the 12-week row, else the 4-week row,
-- else 026's seed defaults. So a mapping the coach has changed carries over.
-- The six level-* rows are left exactly as they are, active, so orders the website has queued or is
-- retrying with an old slug still finish. Deactivate them once the website sends only the new slugs
-- and its retry window (48 hours) has passed:
--   update public.panda_signup_products set active=false,updated_at=now() where slug like 'level-%';
-- Orders the portal has already created never need their product row again (the signup row keeps the
-- package and access_days). Existing rows are never overwritten, so a re-run keeps the coach's edits to
-- the new rows. No function, table or privilege is changed. Safe to re-run.
begin;

-- 1. Preflight ----------------------------------------------------------------------------------
do $migration$
declare p text;
begin
 if to_regclass('public.panda_signup_products') is null or to_regclass('public.panda_signups') is null
    or to_regprocedure('panda_private.signup_product_problem(public.panda_signup_products)') is null
    or to_regprocedure('public.panda_signup_begin(text,text,text,text,text,timestamp with time zone,numeric,text,integer)') is null then
  raise exception 'Migration 026 (website signup) is not installed; review migration 028';
 end if;
 foreach p in array array['slug','package_id','program_id','nutrition_id','cardio_id','checkin_day','access_days','active','updated_at'] loop
  if not exists(select 1 from pg_attribute where attrelid='public.panda_signup_products'::regclass and attname=p and not attisdropped) then
   raise exception 'panda_signup_products.% is missing; review migration 028',p;
  end if;
 end loop;
 -- The rows 028 adds must fit the table's rules (026): 1-3660 days and a valid slug.
 if not exists(select 1 from pg_constraint where conrelid='public.panda_signup_products'::regclass and contype='c' and pg_get_constraintdef(oid) like '%access_days >= 1%access_days <= 3660%') then
  raise exception 'panda_signup_products.access_days is not the 026 rule; review migration 028';
 end if;
end $migration$;

-- 2. The twelve products ------------------------------------------------------------------------
-- 026's seed defaults, used only when neither level row of a tier exists.
with tiers(tier,level,package_id) as (values ('starter',1,'essential'),('pro',2,'nutrition_only'),('elite',3,'coaching')),
terms(term,access_days) as (values ('1-month',30),('3-months',90),('6-months',180),('12-months',365)),
source as (
 select t.tier,t.package_id,
  coalesce(l12.program_id,l4.program_id,'plan_strength') program_id,
  coalesce(l12.nutrition_id,l4.nutrition_id,'nutrition_balanced') nutrition_id,
  case when l12.slug is not null then l12.cardio_id when l4.slug is not null then l4.cardio_id end cardio_id,
  coalesce(l12.checkin_day,l4.checkin_day,'Sunday') checkin_day
 from tiers t
 left join public.panda_signup_products l12 on l12.slug='level-'||t.level||'-12-weeks'
 left join public.panda_signup_products l4 on l4.slug='level-'||t.level||'-4-weeks'
)
insert into public.panda_signup_products(slug,package_id,program_id,nutrition_id,cardio_id,checkin_day,access_days)
select s.tier||'-'||m.term,s.package_id,s.program_id,s.nutrition_id,s.cardio_id,s.checkin_day,m.access_days
from source s cross join terms m
on conflict (slug) do nothing;

-- 3. Post-check ---------------------------------------------------------------------------------
do $migration$
declare r record; p text;
 slugs constant text[]:=array['starter-1-month','starter-3-months','starter-6-months','starter-12-months','pro-1-month','pro-3-months','pro-6-months','pro-12-months',
  'elite-1-month','elite-3-months','elite-6-months','elite-12-months'];
begin
 if (select count(*) from public.panda_signup_products where slug=any(slugs))<>12 then
  raise exception 'The twelve website products are not all present after migration 028';
 end if;
 if not (select c.relrowsecurity from pg_class c where c.oid='public.panda_signup_products'::regclass) then raise exception 'RLS is off on panda_signup_products after migration 028'; end if;
 foreach p in array array['anon','authenticated'] loop
  if has_table_privilege(p,'public.panda_signup_products','select') or has_table_privilege(p,'public.panda_signup_products','insert')
     or has_table_privilege(p,'public.panda_signup_products','update') or has_table_privilege(p,'public.panda_signup_products','delete') then
   raise exception '% can access panda_signup_products after migration 028',p;
  end if;
 end loop;
 -- A mapping that cannot be used yet is not an error (026 answers portal_configuration for it), but say so.
 for r in select x.slug,panda_private.signup_product_problem(x) problem from public.panda_signup_products x where x.slug=any(slugs) and x.active loop
  if r.problem is not null then raise notice 'Migration 028: website product % cannot be used yet: %',r.slug,r.problem; end if;
 end loop;
end $migration$;
commit;
