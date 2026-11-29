-- TRAIN WITH PANDA · Website clients: the access period starts on every route to a working password.
-- Migration 026 starts a website client's access period only in panda_setup_finish (the emailed setup
-- link). The coach's "new start password" (panda-accounts reset_password) and the client's own
-- change_password never started it, so such a client kept access_expires_on empty: unlimited access,
-- with no expiry banner and no coach attention item. This migration adds:
--  1. panda_private.start_signup_access(user_id, chose_password): starts the access period once, with
--     the same steps panda_setup_finish uses (start_date = today in the client's timezone, then
--     panda_extend_access(user_id, panda_signups.access_days), then access_started_at). It does nothing
--     for a client without a website signup, and never extends or restarts a period that has started.
--  2. A trigger on panda_accounts that calls it whenever a client gets a working password:
--      - must_change_password true -> false: the client chose a password (change_password, and
--        complete_setup through panda_setup_finish);
--      - must_change_password set with a later session_cutoff: the coach issued a start password
--        (reset_password, which locks the account this way before it sets the password).
--     A failure is recorded on the signup row (last_error_code) and never blocks the password change;
--     the next password event tries again.
--  3. A one-off repair for website clients who already chose a password without their period starting.
-- Nothing existing is replaced: no function from 026 or earlier is re-created or patched, and the
-- Edge Functions are unchanged. panda_setup_finish keeps working as before: the trigger starts the
-- period inside its first update, and its own "access_started_at is null" check then skips. Safe to
-- re-run. If 023 is ever re-run, re-run 025, 026 and then 027.
begin;

-- 1. Preflight ----------------------------------------------------------------------------------
do $migration$
declare def text; p text;
 profile_marker constant text:='-- Panda website signup: measurements may be null until the client is active (026).';
 intake_marker constant text:='-- Panda website signup: measurements are required to submit the intake (026).';
 finish_open constant text:=$p$update public.panda_accounts set must_change_password=false,session_cutoff=date_trunc('second',now()) where user_id=t.user_id;$p$;
 finish_read constant text:=$p$select * into s from public.panda_signups where order_ref=t.order_ref for update;$p$;
 finish_guard constant text:=$p$if s.order_ref is not null and s.access_started_at is null then$p$;
 finish_mark constant text:=$p$update public.panda_signups set state='completed',access_started_at=now(),updated_at=now() where order_ref=s.order_ref;$p$;
 extend_rule constant text:=$p$expires:=case when cur is null or cur<today then today-1 else cur end+n;$p$;
begin
 if to_regclass('public.panda_signups') is null or to_regprocedure('public.panda_extend_access(uuid,integer)') is null
    or to_regprocedure('public.panda_setup_finish(text)') is null then
  raise exception 'Migration 026 (website signup) is not installed; review migration 027';
 end if;
 if to_regprocedure('panda_private.local_today(text,timestamp with time zone)') is null or to_regprocedure('panda_private.default_timezone()') is null then
  raise exception 'Migration 022 (client timezone) is not installed; review migration 027';
 end if;
 select pg_get_functiondef('panda_private.validate_profile(jsonb)'::regprocedure) into def;
 if position(profile_marker in def)=0 then raise exception 'validate_profile() lacks the 026 patch; review migration 027'; end if;
 select pg_get_functiondef('panda_private.guard_client_intake()'::regprocedure) into def;
 if position(intake_marker in def)=0 then
  raise exception 'guard_client_intake() lacks the 026 patch (re-run 025 and then 026 after any re-run of 023); review migration 027';
 end if;
 -- The trigger relies on panda_setup_finish opening the account first and re-reading the signup row
 -- afterwards, and on it skipping a period that has already started.
 select pg_get_functiondef('public.panda_setup_finish(text)'::regprocedure) into def;
 foreach p in array array[finish_open,finish_read,finish_guard,finish_mark] loop
  if position(p in def)=0 then raise exception 'panda_setup_finish() is not the version migration 027 expects (%); review migration 027',left(p,80); end if;
 end loop;
 if position(finish_open in def)>position(finish_read in def) then
  raise exception 'panda_setup_finish() reads the signup before it opens the account; review migration 027';
 end if;
 select pg_get_functiondef('public.panda_extend_access(uuid,integer)'::regprocedure) into def;
 if position(extend_rule in def)=0 then raise exception 'panda_extend_access() is not the version migration 027 expects; review migration 027'; end if;
 foreach p in array array['panda_accounts.must_change_password','panda_accounts.session_cutoff','panda_accounts.active','panda_accounts.role',
  'panda_signups.access_started_at','panda_signups.access_days','panda_signups.last_error_code','panda_signups.state'] loop
  if not exists(select 1 from pg_attribute where attrelid=('public.'||split_part(p,'.',1))::regclass and attname=split_part(p,'.',2) and not attisdropped) then
   raise exception 'Column % is missing; review migration 027',p;
  end if;
 end loop;
end $migration$;

-- 2. Start a website client's access period (once) ----------------------------------------------
-- The same steps as panda_setup_finish (026). chose_password: the client set their own password, so
-- the signup is also marked 'completed' (website resend_setup then answers setup_completed). A coach's
-- start password leaves it 'created', so the emailed link keeps working until the client chooses one.
create or replace function panda_private.start_signup_access(p_user_id uuid, p_chose_password boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.panda_signups; tz text; today date; extended jsonb;
begin
 select * into s from public.panda_signups x where x.user_id=p_user_id and x.state in ('created','completed') for update;
 if s.order_ref is null then return jsonb_build_object('code','not_website_client'); end if;
 if s.access_started_at is null then
  -- The access period starts now: start_date is today in the client's timezone.
  select coalesce(a.timezone,panda_private.default_timezone()) into tz from public.panda_accounts a where a.user_id=p_user_id;
  today:=panda_private.local_today(tz);
  update public.panda_records r set data=r.data||jsonb_build_object('start_date',to_char(today,'YYYY-MM-DD')),revision=r.revision+1,updated_at=now()
  where r.kind='clients' and r.id=p_user_id::text;
  extended:=public.panda_extend_access(p_user_id,s.access_days);
  update public.panda_signups set access_started_at=now(),last_error_code=null,updated_at=now() where order_ref=s.order_ref;
 end if;
 if p_chose_password and s.state='created' then
  update public.panda_signups set state='completed',updated_at=now() where order_ref=s.order_ref;
 end if;
 return jsonb_build_object('code',case when extended is null then 'already_started' else 'started' end,'access_expires_on',extended->'access_expires_on');
end $$;

-- 3. Every route to a working password ----------------------------------------------------------
create or replace function panda_private.signup_access_on_password() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 begin
  perform panda_private.start_signup_access(new.user_id,not new.must_change_password);
 exception when others then
  -- Never block a password change or a coach reset over this; record it, and the next password
  -- event (or panda_setup_finish, which still refuses on failure) tries again.
  update public.panda_signups set last_error_code=left('access_start: '||sqlerrm,200),updated_at=now() where user_id=new.user_id;
  raise warning 'Access period not started for website client %: %',new.user_id,sqlerrm;
 end;
 return null;
end $$;
revoke all on function panda_private.start_signup_access(uuid,boolean), panda_private.signup_access_on_password() from public, anon, authenticated, service_role;

-- AFTER, so the account row is final when the period starts. Columns written by panda-accounts and
-- panda_setup_finish only; the 022 access sync writes access_expires_on and does not fire this.
drop trigger if exists panda_signup_access_on_password on public.panda_accounts;
create trigger panda_signup_access_on_password after update of must_change_password, session_cutoff on public.panda_accounts
for each row when (new.role='client' and new.active and (
 (old.must_change_password and not new.must_change_password)                       -- the client chose a password
 or (new.must_change_password and new.session_cutoff>old.session_cutoff)))           -- the coach issued a start password
execute function panda_private.signup_access_on_password();

-- 4. Repair ---------------------------------------------------------------------------------------
-- Website clients who already chose their own password (through a coach's start password) while the
-- period never started. If the coach has since set an expiry date by hand, that date is kept and only
-- recorded as started; otherwise the period starts today. Clients still on a start password start
-- when they choose their own (section 3).
do $migration$
declare r record; started integer:=0; kept integer:=0;
begin
 for r in select s.order_ref,s.user_id,a.access_expires_on from public.panda_signups s join public.panda_accounts a on a.user_id=s.user_id
  where s.state in ('created','completed') and s.access_started_at is null and a.role='client' and not a.must_change_password
  order by s.created_at
 loop
  if r.access_expires_on is null then
   perform panda_private.start_signup_access(r.user_id,true);started:=started+1;
  else
   update public.panda_signups set access_started_at=now(),state='completed',updated_at=now() where order_ref=r.order_ref;kept:=kept+1;
  end if;
 end loop;
 if started+kept>0 then raise notice 'Migration 027: access period started for % website client(s); % kept a date the coach had set',started,kept; end if;
end $migration$;

-- 5. Post-check ---------------------------------------------------------------------------------
do $migration$
declare def text; fn text; role_name text;
 profile_marker constant text:='-- Panda website signup: measurements may be null until the client is active (026).';
 intake_marker constant text:='-- Panda website signup: measurements are required to submit the intake (026).';
begin
 if (select count(*) from pg_trigger where tgrelid='public.panda_accounts'::regclass and not tgisinternal
     and tgfoid='panda_private.signup_access_on_password()'::regprocedure)<>1 then
  raise exception 'The access-start trigger is missing or duplicated after migration 027';
 end if;
 select pg_get_triggerdef(t.oid) into def from pg_trigger t where t.tgrelid='public.panda_accounts'::regclass and t.tgname='panda_signup_access_on_password' and t.tgenabled<>'D';
 if def is null or position('AFTER UPDATE OF must_change_password, session_cutoff ON public.panda_accounts FOR EACH ROW WHEN' in def)=0 then
  raise exception 'The access-start trigger is disabled or not as expected after migration 027';
 end if;
 foreach fn in array array['panda_private.start_signup_access(uuid,boolean)','panda_private.signup_access_on_password()'] loop
  foreach role_name in array array['anon','authenticated','service_role'] loop
   if has_function_privilege(role_name,fn,'execute') then raise exception '% can execute % after migration 027',role_name,fn; end if;
  end loop;
 end loop;
 -- 026 is untouched.
 select pg_get_functiondef('panda_private.validate_profile(jsonb)'::regprocedure) into def;
 if (length(def)-length(replace(def,profile_marker,'')))/length(profile_marker)<>1 then raise exception 'validate_profile() changed after migration 027'; end if;
 select pg_get_functiondef('panda_private.guard_client_intake()'::regprocedure) into def;
 if (length(def)-length(replace(def,intake_marker,'')))/length(intake_marker)<>1 then raise exception 'guard_client_intake() changed after migration 027'; end if;
 select pg_get_functiondef('public.panda_setup_finish(text)'::regprocedure) into def;
 if position($p$if s.order_ref is not null and s.access_started_at is null then$p$ in def)=0 then raise exception 'panda_setup_finish() changed after migration 027'; end if;
 if exists(select 1 from public.panda_signups s join public.panda_accounts a on a.user_id=s.user_id
           where s.state in ('created','completed') and s.access_started_at is null and a.role='client' and not a.must_change_password) then
  raise exception 'A website client with their own password still has no access period after migration 027';
 end if;
end $migration$;
commit;
