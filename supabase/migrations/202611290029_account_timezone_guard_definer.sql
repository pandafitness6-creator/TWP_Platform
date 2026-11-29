-- TRAIN WITH PANDA · The account timezone guard runs with its owner's rights.
-- On a clean install (all migrations, then `npm run bootstrap:coach`) the coach insert into
-- public.panda_accounts failed with "permission denied for schema panda_private": migration 022's
-- BEFORE INSERT trigger function panda_private.guard_account_timezone() ran with the caller's rights,
-- and the service role has no access to panda_private (none is granted by any migration). Postgres
-- checks USAGE on the schema and EXECUTE on panda_private.valid_timezone when it prepares the guard's
-- check, even for a row without a timezone. It only worked where the coach was created before 022.
-- Access model, kept as it is: anon has nothing in panda_private; authenticated has USAGE plus EXECUTE
-- on the helpers its RLS policies and functions call; the service role has no access and reaches
-- private logic only through SECURITY DEFINER functions owned by the schema owner.
-- This migration makes the guard SECURITY DEFINER, like every other function that runs for the service
-- role, and pins search_path to '' (as all 65 panda functions do; every name in its body is
-- schema-qualified). No privilege is granted. The body and the trigger are unchanged, so every writer of
-- an account, the service role included, still gets the same validation. Safe to re-run. If 022 is ever
-- re-run (it re-creates the guard without SECURITY DEFINER), re-run 029 afterwards.
begin;

-- 1. Preflight ----------------------------------------------------------------------------------
do $migration$
declare f regprocedure:=to_regprocedure('panda_private.guard_account_timezone()'); def text;
begin
 if f is null or to_regprocedure('panda_private.valid_timezone(text)') is null then
  raise exception 'Migration 022 (client timezone) is not installed; review migration 029';
 end if;
 -- Exactly the 022 body (whitespace aside): two checks, nothing else that would now run with the owner's rights.
 select p2.prosrc into def from pg_proc p2 where p2.oid=f;
 if regexp_replace(def,'\s','','g')<>regexp_replace($p$
begin
 if new.timezone is not null and not panda_private.valid_timezone(new.timezone) then raise exception 'Choose a valid IANA timezone, for example Asia/Colombo.'; end if;
 if new.country_code is not null and new.country_code !~ '^[A-Z]{2}$' then raise exception 'Choose a valid country.'; end if;
 return new;
end $p$,'\s','','g') then
  raise exception 'guard_account_timezone() is not the version migration 029 expects (022); review migration 029';
 end if;
 if not exists(select 1 from pg_trigger where tgrelid='public.panda_accounts'::regclass and tgname='panda_account_timezone_guard' and tgfoid=f and not tgisinternal) then
  raise exception 'The panda_account_timezone_guard trigger is missing; review migration 029';
 end if;
 -- Keep a fingerprint of the body for the post-check (this transaction only).
 perform set_config('panda.m029_body',md5(def),true);
end $migration$;

-- 2. Owner's rights, pinned search_path ---------------------------------------------------------
alter function panda_private.guard_account_timezone() security definer set search_path = '';
revoke all on function panda_private.guard_account_timezone() from public, anon, authenticated, service_role;

-- 3. Post-check ---------------------------------------------------------------------------------
do $migration$
declare f constant regprocedure:='panda_private.guard_account_timezone()'::regprocedure; r record; role_name text;
begin
 select p.prosecdef,p.proconfig,p.prosrc,pg_get_userbyid(p.proowner) owner,n.nspowner=p.proowner same_owner into r
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.oid=f;
 if not r.prosecdef then raise exception 'guard_account_timezone() is not SECURITY DEFINER after migration 029'; end if;
 if r.proconfig is distinct from array['search_path=""'] then raise exception 'guard_account_timezone() search_path is not pinned to empty after migration 029 (%)',r.proconfig; end if;
 if md5(r.prosrc)<>current_setting('panda.m029_body',true) then raise exception 'guard_account_timezone() body changed during migration 029'; end if;
 if not r.same_owner then raise exception 'guard_account_timezone() is not owned by the panda_private schema owner after migration 029 (%)',r.owner; end if;
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_function_privilege(role_name,f,'execute') then raise exception '% can execute guard_account_timezone() after migration 029',role_name; end if;
 end loop;
 if (select count(*) from pg_trigger where tgrelid='public.panda_accounts'::regclass and tgname='panda_account_timezone_guard' and tgfoid=f and tgenabled<>'D')<>1 then
  raise exception 'The panda_account_timezone_guard trigger is missing or disabled after migration 029';
 end if;
 -- Every SECURITY DEFINER panda function pins its search_path.
 for r in select p.oid::regprocedure::text fn from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='panda_private' or (n.nspname='public' and p.proname like 'panda\_%')) and p.prosecdef and (p.proconfig is null or not ('search_path=""'=any(p.proconfig))) loop
  raise exception 'SECURITY DEFINER function % has no pinned search_path after migration 029',r.fn;
 end loop;
 -- The model this migration keeps: no migration grants the service role anything in panda_private.
 if has_schema_privilege('service_role','panda_private','usage') then
  raise notice 'Migration 029: service_role has USAGE on schema panda_private, which no migration grants and nothing needs; review and revoke it if it was added by hand';
 end if;
end $migration$;
commit;
