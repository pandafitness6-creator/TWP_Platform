-- TRAIN WITH PANDA · Website mapping for the coach, and the level-* website products retired.
-- 1. public.panda_signup_mapping(): the coach can read which website slugs map to which package (slug,
--    package_id, active), so the Packages page can show it. panda_signup_products itself stays closed to
--    anon and signed-in users (026); this function is the only way in, it is read-only, it returns those
--    three columns only, and it refuses anyone who is not the active coach. SECURITY DEFINER with
--    search_path pinned to '', like every panda function that reads a closed table.
-- 2. The six level-* products are deactivated. The website sells only the twelve starter/pro/elite slugs
--    (migration 028) and can no longer send a level-* slug; 028 left them active only for the switch.
--    A row is deactivated only while it is still the one 026 seeded and 028 left behind: the same slug,
--    package and access days, and still active. Anything else is left alone and named in a notice.
--    Rows are never deleted: panda_signups rows refer to their slug, and the history stays readable.
--    After this an order with a level-* slug is refused (422 unknown_package); orders already created
--    are unaffected (the signup row keeps their package and access days).
-- No table, trigger or existing function is changed and no table privilege is granted. Safe to re-run.
begin;

-- 1. Preflight ----------------------------------------------------------------------------------
do $migration$
declare p text;
begin
 if to_regclass('public.panda_signup_products') is null then
  raise exception 'Migration 026 (website signup) is not installed; review migration 031';
 end if;
 if (select count(*) from public.panda_signup_products where slug in ('starter-1-month','starter-3-months','starter-6-months','starter-12-months',
      'pro-1-month','pro-3-months','pro-6-months','pro-12-months','elite-1-month','elite-3-months','elite-6-months','elite-12-months'))<>12 then
  raise exception 'Migration 028 (the twelve website products) is not installed; review migration 031';
 end if;
 if to_regprocedure('panda_private.coach()') is null then
  raise exception 'panda_private.coach() is missing (migration 001); review migration 031';
 end if;
 foreach p in array array['slug','package_id','access_days','active','updated_at'] loop
  if not exists(select 1 from pg_attribute where attrelid='public.panda_signup_products'::regclass and attname=p and not attisdropped) then
   raise exception 'panda_signup_products.% is missing; review migration 031',p;
  end if;
 end loop;
end $migration$;

-- 2. The coach's read-only view of the mapping ------------------------------------------------
create or replace function public.panda_signup_mapping() returns table(slug text, package_id text, active boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if not panda_private.coach() then raise exception 'Coach access required' using errcode='42501'; end if;
 return query select p.slug,p.package_id,p.active from public.panda_signup_products p order by p.package_id,p.slug;
end $$;
revoke all on function public.panda_signup_mapping() from public, anon, authenticated, service_role;
grant execute on function public.panda_signup_mapping() to authenticated;

-- 3. Retire the level-* products ----------------------------------------------------------------
do $migration$
declare d record; r public.panda_signup_products;
begin
 for d in select * from (values
   ('level-1-4-weeks','essential',28),('level-1-12-weeks','essential',84),
   ('level-2-4-weeks','nutrition_only',28),('level-2-12-weeks','nutrition_only',84),
   ('level-3-4-weeks','coaching',28),('level-3-12-weeks','coaching',84)
 ) v(slug,package_id,access_days) loop
  select * into r from public.panda_signup_products x where x.slug=d.slug for update;
  if r.slug is null then
   raise notice 'Migration 031: website product % does not exist; nothing to deactivate',d.slug;
  elsif not r.active then
   raise notice 'Migration 031: website product % is already inactive',d.slug;
  elsif r.package_id is distinct from d.package_id or r.access_days is distinct from d.access_days then
   raise notice 'Migration 031: website product % was changed (package %, % days); left active',d.slug,r.package_id,r.access_days;
  else
   update public.panda_signup_products x set active=false,updated_at=now() where x.slug=d.slug;
   raise notice 'Migration 031: website product % deactivated',d.slug;
  end if;
 end loop;
end $migration$;

-- 4. Post-check ---------------------------------------------------------------------------------
do $migration$
declare f regprocedure:=to_regprocedure('public.panda_signup_mapping()'); p text;
begin
 if f is null then raise exception 'panda_signup_mapping() is missing after migration 031'; end if;
 if not (select prosecdef from pg_proc where oid=f) or not coalesce((select proconfig from pg_proc where oid=f)::text[] @> array['search_path=""'],false) then
  raise exception 'panda_signup_mapping() is not SECURITY DEFINER with an empty search_path after migration 031';
 end if;
 if has_function_privilege('anon',f,'execute') or not has_function_privilege('authenticated',f,'execute') then
  raise exception 'panda_signup_mapping() privileges are wrong after migration 031';
 end if;
 if not (select c.relrowsecurity from pg_class c where c.oid='public.panda_signup_products'::regclass) then raise exception 'RLS is off on panda_signup_products after migration 031'; end if;
 foreach p in array array['anon','authenticated'] loop
  if has_table_privilege(p,'public.panda_signup_products','select') or has_table_privilege(p,'public.panda_signup_products','insert')
     or has_table_privilege(p,'public.panda_signup_products','update') or has_table_privilege(p,'public.panda_signup_products','delete') then
   raise exception '% can access panda_signup_products after migration 031',p;
  end if;
 end loop;
end $migration$;
commit;
