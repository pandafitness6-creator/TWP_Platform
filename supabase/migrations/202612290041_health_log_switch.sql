-- TRAIN WITH PANDA · Health log: an on/off switch, versioned consent wording, and consent before the coach adds an entry.
--
-- Switch. panda_private.health_settings.enabled, OFF in every new database. It is the only switch: the portal reads it
-- with the account status (panda_access_status, "health_log") and shows nothing of the health log while it is off.
-- While it is off the database refuses every new entry and change (a trigger on the tables, so whichever function is
-- used), the reading functions refuse, the tables read as empty, and the coach's notification event 'update' does not
-- exist. Entries made earlier are kept, and come back when it is switched on. Deleting a client still removes them.
--   npm run health:on:<env>    npm run health:off:<env>      (panda_private.health_log_switch)
-- It cannot be switched on while the current consent wording is a draft, unless the caller says so (dev does).
--
-- Consent wording. One row per version in panda_private.health_consents, both languages together. The newest version is
-- the one shown and asked for. A client's consent keeps {version, wording, language, given_at}: the words they accepted,
-- copied into their account, whatever is added later. Rows are never changed. APPROVED TEXT GOES IN A NEW MIGRATION:
--   insert into panda_private.health_consents(version,en,ar,draft) values(2,'…','…',false) on conflict (version) do nothing;
-- Clients who agreed to an earlier version are not asked again.
--
-- The coach adds an entry for a client only after that client's recorded consent: the intake's (032) or the health log's.
--
-- Replaces functions and policies of 040 and patches panda_access_status() (022): re-run 041 after any re-run of 022,
-- 039 or 040. Stops with "review migration 041", changing nothing, if 040 is missing. Safe to re-run: the switch and the
-- wordings stay as they are.
begin;

do $migration$
begin
 if to_regclass('public.panda_health_notes') is null or to_regprocedure('panda_private.health_change(uuid,integer,text,jsonb,date,jsonb)') is null then
  raise exception 'Migration 040 (health log) is not installed; review migration 041';
 end if;
end $migration$;

-- 1. The switch ---------------------------------------------------------------------------------------------------------
create table if not exists panda_private.health_settings(
 id integer primary key default 1 check (id=1),
 enabled boolean not null default false,
 changed_at timestamptz not null default now()
);
insert into panda_private.health_settings(id) values(1) on conflict (id) do nothing;
revoke all on panda_private.health_settings from public, anon, authenticated, service_role;

create or replace function panda_private.health_on() returns boolean
language sql stable security definer set search_path='' as $$ select coalesce((select s.enabled from panda_private.health_settings s where s.id=1),false) $$;
create or replace function panda_private.health_require_on() returns void
language plpgsql stable set search_path='' as $$
begin
 if not panda_private.health_on() then raise exception 'The health log is switched off.' using errcode='PHOFF'; end if;
end $$;
-- Nothing is written while it is off. Deleting is not covered: "Delete client and all data" always works.
create or replace function panda_private.health_guard() returns trigger
language plpgsql security definer set search_path='' as $$ begin perform panda_private.health_require_on(); return null; end $$;
drop trigger if exists panda_health_guard on public.panda_health_issues;
create trigger panda_health_guard before insert or update on public.panda_health_issues for each statement execute function panda_private.health_guard();
drop trigger if exists panda_health_guard on public.panda_health_notes;
create trigger panda_health_guard before insert or update on public.panda_health_notes for each statement execute function panda_private.health_guard();

drop policy if exists health_issues_read on public.panda_health_issues;
create policy health_issues_read on public.panda_health_issues for select to authenticated
 using ((select panda_private.health_on()) and ((client_id=(select auth.uid()) and (select panda_private.ready())) or (select panda_private.coach())));
drop policy if exists health_history_read on public.panda_health_history;
create policy health_history_read on public.panda_health_history for select to authenticated
 using ((select panda_private.health_on()) and ((client_id=(select auth.uid()) and (select panda_private.ready())) or (select panda_private.coach())));
drop policy if exists health_notes_read on public.panda_health_notes;
create policy health_notes_read on public.panda_health_notes for select to authenticated
 using ((select panda_private.health_on()) and (select panda_private.coach()));

-- 2. Consent wording, by version --------------------------------------------------------------------------------------------
create table if not exists panda_private.health_consents(
 version integer primary key check (version>0),
 en text not null check (btrim(en)<>'' and length(en)<=2000),
 ar text not null check (btrim(ar)<>'' and length(ar)<=2000),
 draft boolean not null,                     -- shown as a draft; keeps the switch off unless the caller allows it
 added_at timestamptz not null default now()
);
revoke all on panda_private.health_consents from public, anon, authenticated, service_role;
create or replace function panda_private.health_consents_fixed() returns trigger
language plpgsql set search_path='' as $$ begin raise exception 'A consent wording is never changed or removed. Add a new version.' using errcode='22023'; end $$;
drop trigger if exists panda_health_consents_fixed on panda_private.health_consents;
create trigger panda_health_consents_fixed before update or delete or truncate on panda_private.health_consents
for each statement execute function panda_private.health_consents_fixed();
-- Version 1: DRAFT FOR LEGAL REVIEW, both languages; the Arabic also awaits a native speaker. The wording of 040.
insert into panda_private.health_consents(version,en,ar,draft) values(1,
 'I agree that Train With Panda stores the health information I add to this health log, and that my coach uses it to plan and adjust my coaching.',
 'أوافق على أن تحتفظ Train With Panda بالمعلومات الصحية التي أضيفها إلى هذا السجل الصحي، وأن يستخدمها مدربي لتخطيط تدريبي وتعديله.',
 true) on conflict (version) do nothing;
-- Consents given under 040 (dev only) have no number yet. Only the number is added.
update public.panda_accounts a set health_consent=a.health_consent||'{"version":1}'::jsonb
from panda_private.health_consents c where c.version=1 and a.health_consent is not null and not a.health_consent ? 'version' and a.health_consent->>'wording' in (c.en,c.ar);

create or replace function panda_private.health_consent_current() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('version',c.version,'en',c.en,'ar',c.ar,'draft',c.draft) from panda_private.health_consents c order by c.version desc limit 1
$$;
-- Records the consent when there is none yet. What is saved is what was on the screen: a page that shows another
-- version or other words than the current ones is told to reload.
create or replace function panda_private.health_require_consent(p_client uuid, p_consent jsonb) returns void
language plpgsql volatile security definer set search_path='' as $$
declare c jsonb:=panda_private.health_consent_current(); lang text:=p_consent->>'language'; words text:=case when lang in ('en','ar') then c->>lang end;
begin
 if exists(select 1 from public.panda_accounts a where a.user_id=p_client and a.health_consent is not null) then return; end if;
 if p_consent is null or jsonb_typeof(p_consent)<>'object' then raise exception 'Read and tick the consent statement first.' using errcode='22023'; end if;
 if words is null or p_consent->'version' is distinct from c->'version' or p_consent->>'wording' is distinct from words then
  raise exception 'The consent statement has changed. Reload the page, read it and tick it again.' using errcode='22023';
 end if;
 update public.panda_accounts set health_consent=jsonb_build_object('version',c->'version','wording',words,'language',lang,'given_at',now())
 where user_id=p_client and health_consent is null;
end $$;
drop function if exists panda_private.health_consent_wording(text);

-- May the coach add an entry for this client? Only with a consent the server recorded, with its words and date: in the
-- health log, or at an intake submission since 032. (An intake that is not submitted yet holds none.)
create or replace function panda_private.health_agreed(p_client uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(select 1 from public.panda_accounts a where a.user_id=p_client and a.health_consent is not null)
  or exists(select 1 from public.panda_records r where r.kind='client_intake' and r.owner_id=p_client
   and coalesce(r.data->'consent'->>'wording','')<>'' and coalesce(r.data->'consent'->>'given_at','')<>'')
$$;

-- 3. The functions of 040 that change -------------------------------------------------------------------------------------------
create or replace function public.panda_health_report(p_id uuid, p_client uuid, p_entry jsonb, p_consent jsonb default null) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare me uuid:=auth.uid(); is_coach boolean; v jsonb; i public.panda_health_issues; who text;
begin
 if not panda_private.ready() then raise exception 'Account unavailable. Sign in again.' using errcode='42501'; end if;
 perform panda_private.health_require_on();
 is_coach:=panda_private.coach();who:=case when is_coach then 'coach' else 'client' end;
 if p_client is null or not (is_coach or p_client=me) then raise exception 'This health log is not available.' using errcode='42501'; end if;
 -- One report at a time per client; also the check that this is a client.
 perform 1 from public.panda_accounts a where a.user_id=p_client and a.role='client' for no key update;
 if not found then raise exception 'This health log is not available.' using errcode='42501'; end if;
 if is_coach and not panda_private.health_agreed(p_client) then
  raise exception 'You can’t add a problem yet. This client has not given consent in the intake questionnaire or the health log.' using errcode='42501';
 end if;
 v:=panda_private.health_entry(p_entry);
 if p_id is null then raise exception 'This entry is not complete.' using errcode='22023'; end if;
 select * into i from public.panda_health_issues x where x.id=p_id;
 if i.id is not null then
  if i.client_id=p_client and i.added_by=who then return to_jsonb(i); end if;
  raise exception 'This entry could not be added. Try again.' using errcode='22023';
 end if;
 if (select count(*) from public.panda_health_issues x where x.client_id=p_client)>=200 then raise exception 'This health log is full. Contact your coach.' using errcode='22023'; end if;
 if not is_coach then perform panda_private.health_require_consent(p_client,p_consent); end if;
 insert into public.panda_health_issues(id,client_id,type,area,side,started_on,effect,note,added_by,change,changed_by)
 values(p_id,p_client,v->>'type',v->>'area',v->>'side',(v->>'started_on')::date,v->>'effect',v->>'note',who,'reported',who) returning * into i;
 if not is_coach then perform panda_private.health_attention(i,'new'); end if;
 return to_jsonb(i);
end $$;

-- Also answers: for a client who has not agreed yet, the wording to show (consent_ask); for the coach, whether an entry
-- may be added (may_add).
create or replace function public.panda_health_log(p_client uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare a record; is_coach boolean:=panda_private.coach();
begin
 if not panda_private.ready() or p_client is null or not (is_coach or p_client=auth.uid()) then raise exception 'This health log is not available.' using errcode='42501'; end if;
 perform panda_private.health_require_on();
 select x.health_consent into a from public.panda_accounts x where x.user_id=p_client and x.role='client';
 if not found then raise exception 'This health log is not available.' using errcode='42501'; end if;
 return jsonb_build_object('client_id',p_client,'consent',a.health_consent,
  'issues',(select coalesce(jsonb_agg(to_jsonb(i) order by i.started_on desc,i.created_at desc),'[]') from public.panda_health_issues i where i.client_id=p_client),
  'history',(select coalesce(jsonb_agg(to_jsonb(h) order by h.changed_at desc,h.version desc),'[]') from public.panda_health_history h where h.client_id=p_client))
  ||case when is_coach then jsonb_build_object('may_add',panda_private.health_agreed(p_client),
    'notes',(select coalesce(jsonb_agg(to_jsonb(n)),'[]') from public.panda_health_notes n where n.client_id=p_client))
   when a.health_consent is null then jsonb_build_object('consent_ask',panda_private.health_consent_current()) else '{}'::jsonb end;
end $$;
create or replace function public.panda_health_board() returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
 if not panda_private.coach() then raise exception 'Only the coach can do this.' using errcode='42501'; end if;
 perform panda_private.health_require_on();
 return (select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'client_id',i.client_id,'type',i.type,'area',i.area,'side',i.side,'effect',i.effect,'status',i.status,
   'started_on',i.started_on,'attention',n.attention,'attention_at',n.attention_at) order by n.attention_at,i.started_on desc,i.id),'[]')
  from public.panda_health_issues i left join public.panda_health_notes n on n.issue_id=i.id
  where i.status='current' or n.attention is not null);
end $$;

-- 4. The notification event exists only while the switch is on ---------------------------------------------------------------------
create or replace function panda_private.push_events(p_role text) returns text[]
language sql stable set search_path='' as $$
 select case when p_role='coach' then array['message','checkin','intake','access']||case when panda_private.health_on() then array['update'] else '{}'::text[] end
  else array['message','checkin','plan'] end
$$;
create or replace function panda_private.health_push_off() returns void
language plpgsql volatile security definer set search_path='' as $$
begin
 update panda_private.push_subscriptions set events=array_remove(events,'update') where 'update'=any(events);
 delete from panda_private.push_queue where event='update';
end $$;
-- 040 gave the event to the coach's devices; without the switch they do not keep it.
do $migration$ begin if not panda_private.health_on() then perform panda_private.health_push_off(); end if; end $migration$;

-- Turns the health log on or off. On: the coach's devices that have notifications on get "Client updates" too.
create or replace function panda_private.health_log_switch(p_on boolean, p_draft_ok boolean default false) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare c jsonb:=panda_private.health_consent_current();
begin
 if p_on is null then raise exception 'Say on (true) or off (false).' using errcode='22023'; end if;
 if p_on and (c->>'draft')::boolean and not coalesce(p_draft_ok,false) then
  raise exception 'The consent wording (version %) is still a draft. Add the approved text in a new migration first. The health log stays off.',c->>'version' using errcode='22023';
 end if;
 update panda_private.health_settings set enabled=p_on,changed_at=now() where id=1 and enabled is distinct from p_on;
 if found and p_on then
  update panda_private.push_subscriptions s set events=s.events||'update'::text
  from public.panda_accounts a where a.user_id=s.user_id and a.role='coach' and not 'update'=any(s.events);
 elsif found then perform panda_private.health_push_off(); end if;
 return jsonb_build_object('health_log',case when p_on then 'on' else 'off' end,'consent_version',c->'version','consent_is_draft',c->'draft');
end $$;

-- 5. The portal learns it with the account status it already asks for, so signing in and Home make no extra request ----------------
do $migration$
declare def text; f constant regprocedure:='public.panda_access_status()'::regprocedure;
 orig constant text:=$o$  'state',case when not a.active then$o$;
begin
 select pg_get_functiondef(f) into def;
 if position('-- Panda health log switch (041).' in def)>0 then return; end if;
 if (length(def)-length(replace(def,orig,'')))/length(orig)<>1 then raise exception '% is not as migration 022 left it; review migration 041',f; end if;
 execute replace(def,orig,E'  \'health_log\',panda_private.health_on(), -- Panda health log switch (041).\n'||orig);
end $migration$;

-- 6. Privileges ---------------------------------------------------------------------------------------------------------------------
revoke all on function panda_private.health_on(), panda_private.health_require_on(), panda_private.health_guard(), panda_private.health_consents_fixed(),
 panda_private.health_consent_current(), panda_private.health_require_consent(uuid,jsonb), panda_private.health_agreed(uuid), panda_private.push_events(text),
 panda_private.health_push_off(), panda_private.health_log_switch(boolean,boolean) from public, anon, authenticated, service_role;
-- Used by the policies and by the two reading functions, which run as the caller. health_agreed() sees what the caller may see.
grant execute on function panda_private.health_on(), panda_private.health_require_on(), panda_private.health_consent_current(), panda_private.health_agreed(uuid) to authenticated;
revoke all on function public.panda_health_report(uuid,uuid,jsonb,jsonb), public.panda_health_log(uuid), public.panda_health_board() from public, anon;
grant execute on function public.panda_health_report(uuid,uuid,jsonb,jsonb), public.panda_health_log(uuid), public.panda_health_board() to authenticated;
commit;
