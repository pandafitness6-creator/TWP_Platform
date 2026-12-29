-- TRAIN WITH PANDA · Health log: what a client reports about injuries, illness, pain and limitations.
-- Separate from the intake questionnaire (023), which stays locked as the original record. In every package.
--
-- Three tables, not panda_records:
--   panda_health_issues   one row per problem, as it is now
--   panda_health_history  a copy of every version of it (written by a trigger, never changed)
--   panda_health_notes    the coach's side: a private note, why the entry needs attention, when it was seen
-- A client reads only their own issues and history. Nothing on those two tables changes when the coach marks an
-- entry as seen or writes a note, so a client cannot tell. panda_health_notes is for the coach only.
-- No API role can write to any of them. Every change goes through the panda_health_* functions, which check the
-- person, the values and the version (40001: somebody else changed it first).
-- Nothing is deleted one by one: "Entered by mistake" takes an entry off the list and keeps its history.
-- "Delete client and all data" (035) removes all of it: every row hangs on panda_accounts.
--
-- Attention: an entry that is new, worse or back again, as reported by the client, stays on the coach's list until
-- the coach marks that version as seen. health_worse() decides what is worse.
-- Notification (039): the coach's event 'update', "A client update needs your attention." Health is never named, in
-- the text, the event, the address or the tag. While an alert from the last hour is still unanswered, no other is sent.
--
-- Consent: asked once, before the first report, and saved in panda_accounts.health_consent as
-- {wording, language, given_at}. THE WORDING IS A DRAFT FOR LEGAL REVIEW, in both languages, and the Arabic is also
-- a DRAFT awaiting a native speaker's check. When it changes, change health_consent_wording() in a new migration.
--
-- PATCHES push_target() and panda_push_done() and replaces push_events() (039): re-run 040 after any re-run of 039.
-- Stops with "review migration 040", changing nothing, if 039 is missing. Safe to re-run.
begin;

do $migration$
begin
 if to_regclass('panda_private.push_queue') is null or to_regprocedure('panda_private.push_events(text)') is null then
  raise exception 'Migration 039 (notifications) is not installed; review migration 040';
 end if;
end $migration$;

-- 1. Tables -------------------------------------------------------------------------------------------------
alter table public.panda_accounts add column if not exists health_consent jsonb;

create table if not exists public.panda_health_issues(
 id uuid primary key,
 client_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 type text not null check (type in ('injury','illness','pain','limitation')),
 area text not null check (area in ('head','neck','shoulder','arm','elbow','wrist_hand','chest','upper_back','lower_back','abdomen','hip','thigh','knee','lower_leg','ankle_foot','whole_body','other')),
 side text not null check (side in ('none','left','right','both')),
 started_on date not null,
 effect text not null check (effect in ('none','harder','some','all')),
 note text not null default '' check (length(note)<=2000),
 status text not null default 'current' check (status in ('current','resolved','mistake')),
 resolved_on date check ((status='current')=(resolved_on is null) or status='mistake'),
 added_by text not null check (added_by in ('client','coach')),
 version integer not null default 1,
 change text not null check (change in ('reported','updated','resolved','returned','mistake')),
 changed_by text not null check (changed_by in ('client','coach')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists panda_health_issues_client on public.panda_health_issues(client_id);
create index if not exists panda_health_issues_current on public.panda_health_issues(client_id) where status='current';

create table if not exists public.panda_health_history(
 issue_id uuid not null references public.panda_health_issues(id) on delete cascade,
 version integer not null,
 client_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 type text not null, area text not null, side text not null, started_on date not null, effect text not null, note text not null,
 status text not null, resolved_on date, added_by text not null,
 change text not null, changed_by text not null, changed_at timestamptz not null,
 primary key (issue_id,version)
);
create index if not exists panda_health_history_client on public.panda_health_history(client_id);

create table if not exists public.panda_health_notes(
 issue_id uuid primary key references public.panda_health_issues(id) on delete cascade,
 client_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 note text not null default '' check (length(note)<=2000),
 note_version integer not null default 0,
 attention text check (attention in ('new','worse','returned')),   -- null: nothing waiting
 attention_at timestamptz,
 alerted_at timestamptz,                                           -- the last notification that covered it
 seen_at timestamptz,
 seen_version integer
);
create index if not exists panda_health_notes_client on public.panda_health_notes(client_id);
create index if not exists panda_health_notes_attention on public.panda_health_notes(attention_at) where attention is not null;

alter table public.panda_health_issues enable row level security;
alter table public.panda_health_history enable row level security;
alter table public.panda_health_notes enable row level security;
revoke all on public.panda_health_issues, public.panda_health_history, public.panda_health_notes from public, anon, authenticated;
grant select on public.panda_health_issues, public.panda_health_history, public.panda_health_notes to authenticated;
grant all on public.panda_health_issues, public.panda_health_history, public.panda_health_notes to service_role;

drop policy if exists health_issues_read on public.panda_health_issues;
create policy health_issues_read on public.panda_health_issues for select to authenticated
 using ((client_id=(select auth.uid()) and (select panda_private.ready())) or (select panda_private.coach()));
drop policy if exists health_history_read on public.panda_health_history;
create policy health_history_read on public.panda_health_history for select to authenticated
 using ((client_id=(select auth.uid()) and (select panda_private.ready())) or (select panda_private.coach()));
drop policy if exists health_notes_read on public.panda_health_notes;
create policy health_notes_read on public.panda_health_notes for select to authenticated
 using ((select panda_private.coach()));

-- 2. History: a copy of every version ----------------------------------------------------------------------------
create or replace function panda_private.health_copy() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.panda_health_history(issue_id,version,client_id,type,area,side,started_on,effect,note,status,resolved_on,added_by,change,changed_by,changed_at)
 values(new.id,new.version,new.client_id,new.type,new.area,new.side,new.started_on,new.effect,new.note,new.status,new.resolved_on,new.added_by,new.change,new.changed_by,new.updated_at);
 return null;
end $$;
drop trigger if exists panda_health_copy on public.panda_health_issues;
create trigger panda_health_copy after insert or update on public.panda_health_issues
for each row execute function panda_private.health_copy();

-- 3. Rules ----------------------------------------------------------------------------------------------------------
-- DRAFT FOR LEGAL REVIEW ('ar' also awaits a native speaker). The portal shows the same strings (25-health.js
-- CONSENT); tests/health-log.cjs checks they match.
create or replace function panda_private.health_consent_wording(lang text) returns text
language sql immutable set search_path='' as $$
 select case lang
  when 'en' then 'I agree that Train With Panda stores the health information I add to this health log, and that my coach uses it to plan and adjust my coaching.'
  when 'ar' then 'أوافق على أن تحتفظ Train With Panda بالمعلومات الصحية التي أضيفها إلى هذا السجل الصحي، وأن يستخدمها مدربي لتخطيط تدريبي وتعديله.'
 end
$$;
-- Worse: training is affected more than before, or one side has become both.
create or replace function panda_private.health_worse(was public.panda_health_issues, now_is public.panda_health_issues) returns boolean
language sql immutable set search_path='' as $$
 select array_position(array['none','harder','some','all'],now_is.effect)>array_position(array['none','harder','some','all'],was.effect)
  or (was.side in ('left','right') and now_is.side='both')
$$;
-- The latest date it can be anywhere on Earth: a client's own "today" is never refused.
create or replace function panda_private.health_today() returns date
language sql stable set search_path='' as $$ select (now() at time zone 'Pacific/Kiritimati')::date $$;

-- The checked values of an entry, or an error. Nothing outside these six fields is accepted.
create or replace function panda_private.health_entry(e jsonb) returns jsonb
language plpgsql stable set search_path='' as $$
declare k text; started date; words text;
begin
 if jsonb_typeof(e) is distinct from 'object' or (select count(*) from jsonb_object_keys(e))<>6 then raise exception 'This entry is not complete.' using errcode='22023'; end if;
 foreach k in array array['type','area','side','started_on','effect','note'] loop
  if jsonb_typeof(e->k) is distinct from 'string' then raise exception 'This entry is not complete.' using errcode='22023'; end if;
 end loop;
 if e->>'type' not in ('injury','illness','pain','limitation')
  or e->>'area' not in ('head','neck','shoulder','arm','elbow','wrist_hand','chest','upper_back','lower_back','abdomen','hip','thigh','knee','lower_leg','ankle_foot','whole_body','other')
  or e->>'side' not in ('none','left','right','both') or e->>'effect' not in ('none','harder','some','all') then
  raise exception 'Choose one of the listed answers.' using errcode='22023';
 end if;
 words:=btrim(replace(e->>'note',E'\r\n',E'\n'),E' \n\t');
 if length(words)>2000 then raise exception 'The note can have up to 2,000 characters.' using errcode='22023'; end if;
 begin
  if e->>'started_on' !~ '^\d{4}-\d{2}-\d{2}$' then raise exception using errcode='22007'; end if;
  started:=(e->>'started_on')::date;
 exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Choose a valid start date.' using errcode='22023'; end;
 if started>panda_private.health_today() or started<date '1900-01-01' then raise exception 'The start date cannot be in the future.' using errcode='22023'; end if;
 return jsonb_build_object('type',e->>'type','area',e->>'area','side',e->>'side','started_on',started,'effect',e->>'effect','note',words);
end $$;

-- Records the consent when there is none yet. What is saved is what was on the screen: a page that shows other
-- wording than the server's is told to reload.
create or replace function panda_private.health_require_consent(p_client uuid, p_consent jsonb) returns void
language plpgsql volatile security definer set search_path='' as $$
declare lang text:=p_consent->>'language'; words text:=panda_private.health_consent_wording(lang);
begin
 if exists(select 1 from public.panda_accounts a where a.user_id=p_client and a.health_consent is not null) then return; end if;
 if p_consent is null or jsonb_typeof(p_consent)<>'object' then raise exception 'Read and tick the consent statement first.' using errcode='22023'; end if;
 if words is null or p_consent->>'wording' is distinct from words then
  raise exception 'The consent statement has changed. Reload the page, read it and tick it again.' using errcode='22023';
 end if;
 update public.panda_accounts set health_consent=jsonb_build_object('wording',words,'language',lang,'given_at',now())
 where user_id=p_client and health_consent is null;
end $$;

-- Puts an entry on the coach's list and asks for one notification. The notification may fail; the report never does.
create or replace function panda_private.health_attention(i public.panda_health_issues, why text) returns void
language plpgsql volatile security definer set search_path='' as $$
begin
 insert into public.panda_health_notes as n(issue_id,client_id,attention,attention_at) values(i.id,i.client_id,why,now())
 on conflict (issue_id) do update set attention=case when n.attention='new' then 'new' else why end,attention_at=now();
 perform panda_private.health_alert();
end $$;
create or replace function panda_private.health_alert() returns void
language plpgsql volatile security definer set search_path='' set lock_timeout='250ms' as $$
begin
 perform panda_private.push_add(a.user_id,'update') from public.panda_accounts a where a.role='coach' and a.active;
exception when others then raise warning 'push: update not queued (%)',sqlstate;
end $$;

-- Every change to an existing entry. A client changes any entry in their own log; the coach only entries the coach
-- added. An entry that is not there and an entry that is someone else's give the same answer.
create or replace function panda_private.health_change(p_issue uuid, p_version integer, p_change text, p_entry jsonb, p_on date, p_consent jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare me uuid:=auth.uid(); is_coach boolean; i public.panda_health_issues; n public.panda_health_issues; v jsonb;
begin
 if not panda_private.ready() then raise exception 'Account unavailable. Sign in again.' using errcode='42501'; end if;
 is_coach:=panda_private.coach();
 select * into i from public.panda_health_issues x where x.id=p_issue and (x.client_id=me or is_coach) for update;
 if i.id is null then raise exception 'This entry is not available.' using errcode='42501'; end if;
 if is_coach and i.added_by<>'coach' then raise exception 'Only the client can change an entry they added.' using errcode='42501'; end if;
 if i.version is distinct from p_version then raise exception 'This entry was changed in the meantime. Nothing was saved. Reopen it and try again.' using errcode='40001'; end if;
 if (p_change in ('updated','resolved') and i.status<>'current') or (p_change='returned' and i.status<>'resolved') or i.status='mistake' then
  raise exception 'This is no longer possible for this entry.' using errcode='22023';
 end if;
 n:=i;
 if p_change in ('updated','returned') then
  v:=panda_private.health_entry(p_entry);
  if not is_coach then perform panda_private.health_require_consent(i.client_id,p_consent); end if;
  n.type:=v->>'type';n.area:=v->>'area';n.side:=v->>'side';n.started_on:=(v->>'started_on')::date;n.effect:=v->>'effect';n.note:=v->>'note';
  if p_change='updated' and n is not distinct from i then return to_jsonb(i); end if;
  n.status:='current';n.resolved_on:=null;
 elsif p_change='resolved' then
  if p_on is null or p_on<i.started_on or p_on>panda_private.health_today() then
   raise exception 'Choose a date between the start date and today.' using errcode='22023';
  end if;
  n.status:='resolved';n.resolved_on:=p_on;
 else n.status:='mistake'; end if;
 update public.panda_health_issues set type=n.type,area=n.area,side=n.side,started_on=n.started_on,effect=n.effect,note=n.note,
  status=n.status,resolved_on=n.resolved_on,version=i.version+1,change=p_change,changed_by=case when is_coach then 'coach' else 'client' end,updated_at=now()
 where id=i.id returning * into n;
 if not is_coach then
  if p_change='returned' then perform panda_private.health_attention(n,'returned');
  elsif p_change='updated' and panda_private.health_worse(i,n) then perform panda_private.health_attention(n,'worse'); end if;
 end if;
 return to_jsonb(n);
end $$;

-- 4. The functions the portal calls -----------------------------------------------------------------------------------
-- p_id is made by the browser, so sending the same report twice (a lost answer, a second try) adds it once.
create or replace function public.panda_health_report(p_id uuid, p_client uuid, p_entry jsonb, p_consent jsonb default null) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare me uuid:=auth.uid(); is_coach boolean; v jsonb; i public.panda_health_issues; who text;
begin
 if not panda_private.ready() then raise exception 'Account unavailable. Sign in again.' using errcode='42501'; end if;
 is_coach:=panda_private.coach();who:=case when is_coach then 'coach' else 'client' end;
 if p_client is null or not (is_coach or p_client=me) then raise exception 'This health log is not available.' using errcode='42501'; end if;
 -- One report at a time per client; also the check that this is a client.
 perform 1 from public.panda_accounts a where a.user_id=p_client and a.role='client' for no key update;
 if not found then raise exception 'This health log is not available.' using errcode='42501'; end if;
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
create or replace function public.panda_health_update(p_issue uuid, p_version integer, p_entry jsonb, p_consent jsonb default null) returns jsonb
language sql volatile security definer set search_path='' as $$ select panda_private.health_change(p_issue,p_version,'updated',p_entry,null,p_consent) $$;
create or replace function public.panda_health_resolve(p_issue uuid, p_version integer, p_on date) returns jsonb
language sql volatile security definer set search_path='' as $$ select panda_private.health_change(p_issue,p_version,'resolved',null,p_on,null) $$;
create or replace function public.panda_health_return(p_issue uuid, p_version integer, p_entry jsonb, p_consent jsonb default null) returns jsonb
language sql volatile security definer set search_path='' as $$ select panda_private.health_change(p_issue,p_version,'returned',p_entry,null,p_consent) $$;
create or replace function public.panda_health_mistake(p_issue uuid, p_version integer) returns jsonb
language sql volatile security definer set search_path='' as $$ select panda_private.health_change(p_issue,p_version,'mistake',null,null,null) $$;

-- The coach. "Seen" counts for the version on the coach's screen: if the client changed it since, it is refused.
create or replace function public.panda_health_seen(p_issue uuid, p_version integer) returns void
language plpgsql volatile security definer set search_path='' as $$
declare v integer;
begin
 if not panda_private.coach() then raise exception 'Only the coach can do this.' using errcode='42501'; end if;
 select x.version into v from public.panda_health_issues x where x.id=p_issue for update;
 if v is null then raise exception 'This entry is not available.' using errcode='42501'; end if;
 if v is distinct from p_version then raise exception 'This entry was changed in the meantime. Nothing was saved. Reopen it and try again.' using errcode='40001'; end if;
 update public.panda_health_notes set attention=null,attention_at=null,alerted_at=null,seen_at=now(),seen_version=v where issue_id=p_issue and attention is not null;
end $$;
create or replace function public.panda_health_note(p_issue uuid, p_version integer, p_note text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare c uuid; n public.panda_health_notes; words text:=btrim(replace(coalesce(p_note,''),E'\r\n',E'\n'),E' \n\t');
begin
 if not panda_private.coach() then raise exception 'Only the coach can do this.' using errcode='42501'; end if;
 if length(words)>2000 then raise exception 'The note can have up to 2,000 characters.' using errcode='22023'; end if;
 select x.client_id into c from public.panda_health_issues x where x.id=p_issue;
 if c is null then raise exception 'This entry is not available.' using errcode='42501'; end if;
 insert into public.panda_health_notes(issue_id,client_id) values(p_issue,c) on conflict (issue_id) do nothing;
 update public.panda_health_notes set note=words,note_version=note_version+1 where issue_id=p_issue and note_version=p_version returning * into n;
 if n.issue_id is null then raise exception 'This entry was changed in the meantime. Nothing was saved. Reopen it and try again.' using errcode='40001'; end if;
 return jsonb_build_object('note',n.note,'note_version',n.note_version);
end $$;

-- Reading. These run as the caller, so the policies above decide. They exist because a plain table read answers "no
-- rows" to someone who may not read, and the portal must never show that as "no problems": these refuse instead.
create or replace function public.panda_health_log(p_client uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare a record; is_coach boolean:=panda_private.coach();
begin
 if not panda_private.ready() or p_client is null or not (is_coach or p_client=auth.uid()) then raise exception 'This health log is not available.' using errcode='42501'; end if;
 select x.health_consent into a from public.panda_accounts x where x.user_id=p_client and x.role='client';
 if not found then raise exception 'This health log is not available.' using errcode='42501'; end if;
 return jsonb_build_object('client_id',p_client,'consent',a.health_consent,
  'issues',(select coalesce(jsonb_agg(to_jsonb(i) order by i.started_on desc,i.created_at desc),'[]') from public.panda_health_issues i where i.client_id=p_client),
  'history',(select coalesce(jsonb_agg(to_jsonb(h) order by h.changed_at desc,h.version desc),'[]') from public.panda_health_history h where h.client_id=p_client))
  ||case when is_coach then jsonb_build_object('notes',(select coalesce(jsonb_agg(to_jsonb(n)),'[]') from public.panda_health_notes n where n.client_id=p_client)) else '{}'::jsonb end;
end $$;
-- The coach's overview: every current problem and everything waiting to be seen, without the written notes.
create or replace function public.panda_health_board() returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
 if not panda_private.coach() then raise exception 'Only the coach can do this.' using errcode='42501'; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'client_id',i.client_id,'type',i.type,'area',i.area,'side',i.side,'effect',i.effect,'status',i.status,
   'started_on',i.started_on,'attention',n.attention,'attention_at',n.attention_at) order by n.attention_at,i.started_on desc,i.id),'[]')
  from public.panda_health_issues i left join public.panda_health_notes n on n.issue_id=i.id
  where i.status='current' or n.attention is not null);
end $$;

-- 5. The notification (039) ---------------------------------------------------------------------------------------------
alter table panda_private.push_queue drop constraint if exists push_queue_event_check;
alter table panda_private.push_queue add constraint push_queue_event_check check (event in ('message','checkin','intake','access','plan','update'));
-- Devices the coach already switched on get the new event too, once.
do $migration$
begin
 if not 'update'=any(panda_private.push_events('coach')) then
  update panda_private.push_subscriptions s set events=s.events||'update'::text
  from public.panda_accounts a where a.user_id=s.user_id and a.role='coach' and not 'update'=any(s.events);
 end if;
end $migration$;
create or replace function panda_private.push_events(p_role text) returns text[]
language sql immutable set search_path='' as $$
 select case when p_role='coach' then array['message','checkin','intake','access','update'] else array['message','checkin','plan'] end
$$;
do $migration$
declare def text; i int;
 marker constant text:='-- Panda health log (040).';
 fns constant text[]:=array['panda_private.push_target(panda_private.push_queue,text)','public.panda_push_done(bigint,integer,uuid[],uuid[],boolean)'];
 origs constant text[]:=array[
' elsif q.event=''access'' then return ''#/coach'';',
' if q.version<>p_version then'];
 repls constant text[]:=array[
' elsif q.event=''access'' then return ''#/coach'';
 elsif q.event=''update'' then -- Panda health log (040).
  -- Nothing waiting any more, or an alert from the last hour is still unanswered: quiet.
  return case when p_role=''coach'' and exists(select 1 from public.panda_health_notes n where n.attention is not null)
   and not (q.attempts=0 and exists(select 1 from public.panda_health_notes n where n.attention is not null and n.alerted_at>now()-interval ''1 hour'')) then ''#/coach'' end;',
' if q.event=''update'' and cardinality(coalesce(p_sent,''{}''))>0 then -- Panda health log (040).
  update public.panda_health_notes set alerted_at=now() where attention is not null;
 end if;
 if q.version<>p_version then'];
begin
 for i in 1..2 loop
  select pg_get_functiondef(fns[i]::regprocedure) into def;
  if position(marker in def)>0 then continue; end if;
  if (length(def)-length(replace(def,origs[i],'')))/length(origs[i])<>1 then raise exception '% is not as migration 039 left it; review migration 040',fns[i]; end if;
  execute replace(def,origs[i],repls[i]);
 end loop;
end $migration$;

-- 6. Privileges ------------------------------------------------------------------------------------------------------------
revoke all on function panda_private.health_copy(), panda_private.health_consent_wording(text),
 panda_private.health_worse(public.panda_health_issues,public.panda_health_issues), panda_private.health_today(), panda_private.health_entry(jsonb),
 panda_private.health_require_consent(uuid,jsonb), panda_private.health_attention(public.panda_health_issues,text), panda_private.health_alert(),
 panda_private.health_change(uuid,integer,text,jsonb,date,jsonb), panda_private.push_events(text)
 from public, anon, authenticated;
revoke all on function public.panda_health_report(uuid,uuid,jsonb,jsonb), public.panda_health_update(uuid,integer,jsonb,jsonb),
 public.panda_health_resolve(uuid,integer,date), public.panda_health_return(uuid,integer,jsonb,jsonb), public.panda_health_mistake(uuid,integer),
 public.panda_health_seen(uuid,integer), public.panda_health_note(uuid,integer,text), public.panda_health_log(uuid), public.panda_health_board()
 from public, anon;
grant execute on function public.panda_health_report(uuid,uuid,jsonb,jsonb), public.panda_health_update(uuid,integer,jsonb,jsonb),
 public.panda_health_resolve(uuid,integer,date), public.panda_health_return(uuid,integer,jsonb,jsonb), public.panda_health_mistake(uuid,integer),
 public.panda_health_seen(uuid,integer), public.panda_health_note(uuid,integer,text), public.panda_health_log(uuid), public.panda_health_board()
 to authenticated;
commit;
