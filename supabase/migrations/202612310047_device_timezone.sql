-- TRAIN WITH PANDA · The client's time zone from their own device (migration 047).
-- Until now a client without a time zone from the coach lived in the portal's default (Asia/Colombo): their day, their
-- reminders and the end of their access followed a clock that was not theirs. From here:
--  1. panda_accounts gets device_timezone (the last zone of a device that was saved or answered about) and
--     device_timezone_at (when). Both NULL until the client opens the portal the next time.
--  2. panda_device_timezone(zone) is asked at the first sign-in. No zone on the profile: the device's zone is saved
--     there. A zone from the coach stays as it is.
--  3. panda_device_timezone(zone,'use' or 'keep') is the client's answer when they travel. Nothing changes without it.
--  4. sync_client_access() (PATCHED) still refuses a client's change of zone, except the one that 2 or 3 just recorded.
--     panda_save() refuses it as before, so the browser has no other way.
-- A change never ends a client's access on the spot. It can move the end by the hours between the two zones.
-- No record is changed here. Safe to re-run. A re-run of 022 needs this one again.
begin;

-- 1. Preflight ----------------------------------------------------------------------------------
do $migration$
begin
 if to_regprocedure('panda_private.sync_client_access()') is null or to_regprocedure('panda_private.access_ends_at(date,text)') is null
  or to_regprocedure('public.panda_access_status()') is null then
  raise exception 'Migration 022 (client timezone) is not installed; review migration 047';
 end if;
end $migration$;

-- 2. What the device said -----------------------------------------------------------------------
-- Accounts are written by the server only (001); the client may read their own row.
alter table public.panda_accounts add column if not exists device_timezone text;
alter table public.panda_accounts add column if not exists device_timezone_at timestamptz;

-- 3. The one exception in the trigger ------------------------------------------------------------
do $migration$
declare def text;
 marker constant text:='-- Panda time zone from the client''s device (047).';
 orig constant text:=$o$(old.data->>'timezone') is distinct from (new.data->>'timezone') or$o$;
 repl constant text:=$r$((old.data->>'timezone') is distinct from (new.data->>'timezone') and not exists( -- Panda time zone from the client's device (047).
   select 1 from public.panda_accounts a where a.user_id=new.owner_id and a.user_id=auth.uid() and a.device_timezone=new.data->>'timezone')) or$r$;
begin
 select replace(pg_get_functiondef('panda_private.sync_client_access()'::regprocedure),E'\r\n',E'\n') into def;
 if position(marker in def)=0 then
  if (length(def)-length(replace(def,orig,'')))/length(orig)<>1 then raise exception 'Unexpected sync_client_access() source; review migration 047'; end if;
  execute replace(def,orig,repl);
 end if;
end $migration$;

-- 4. The client's own call -----------------------------------------------------------------------
create or replace function public.panda_device_timezone(p_zone text, p_answer text default null) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare me uuid:=auth.uid(); a public.panda_accounts; saved text; take boolean:=false;
begin
 if not panda_private.ready() or not exists(select 1 from public.panda_accounts x where x.user_id=me and x.role='client') then
  raise exception 'Account unavailable. Sign in again.' using errcode='42501';
 end if;
 if p_answer is not null and p_answer not in ('use','keep') then raise exception 'Invalid answer' using errcode='22023'; end if;
 -- UTC is what a browser says when it hides where it is.
 if p_zone is null or p_zone ~ '^(UTC|Etc/)' or not panda_private.valid_timezone(p_zone) then raise exception 'This time zone is not known.' using errcode='22023'; end if;
 select nullif(btrim(coalesce(r.data->>'timezone','')),'') into saved from public.panda_records r where r.kind='clients' and r.owner_id=me for update;
 if not found then raise exception 'Account unavailable. Sign in again.' using errcode='42501'; end if;
 select * into a from public.panda_accounts x where x.user_id=me for update;
 take:=case when p_answer is null then saved is null else p_answer='use' and saved is distinct from p_zone end;
 if take and a.access_expires_on is not null and now()>=panda_private.access_ends_at(a.access_expires_on,p_zone) then
  if p_answer is not null then raise exception 'This is the last day of your access. Ask your coach to change your time zone.' using errcode='22023'; end if;
  take:=false;
 elsif p_answer is not null or a.device_timezone is null or take then
  update public.panda_accounts x set device_timezone=p_zone,device_timezone_at=now() where x.user_id=me;
 end if;
 if take then
  update public.panda_records r set data=r.data||jsonb_build_object('timezone',p_zone),revision=r.revision+1,updated_at=now() where r.kind='clients' and r.owner_id=me;
  insert into public.panda_events(actor_id,owner_id,label) values(me,me,'Updated time zone from device');
 end if;
 select * into a from public.panda_accounts x where x.user_id=me;
 return jsonb_build_object('changed',take,'device_timezone',a.device_timezone,'device_timezone_at',a.device_timezone_at,'timezone',a.timezone);
end $$;
revoke all on function public.panda_device_timezone(text,text) from public,anon;
grant execute on function public.panda_device_timezone(text,text) to authenticated;

-- 5. Post-check ---------------------------------------------------------------------------------
do $migration$
declare def text; p text;
begin
 select pg_get_functiondef('panda_private.sync_client_access()'::regprocedure) into def;
 foreach p in array array['-- Panda time zone from the client''s device (047).',$p$(old.data->>'access_expires_on') is distinct from (new.data->>'access_expires_on')$p$,
  $p$(old.data->>'country') is distinct from (new.data->>'country')$p$,'Only your coach can change assignments and access'] loop
  if position(p in def)=0 then raise exception 'sync_client_access() check failed after migration 047 (%)',left(p,80); end if;
 end loop;
end $migration$;
commit;
