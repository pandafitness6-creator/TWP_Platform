-- TRAIN WITH PANDA · Scheduled reminders: a client may ask for a friendly notification when something of the day is still open.
--
-- Off until the client chooses one. Kinds: supplements, steps, log (finish the day) and checkin (the weekly check-in, packages
-- with check-ins only). The client picks the time of each and can pause them all until a date.
--   panda_private.reminder_settings   one row per client who has answered the offer on Home or changed something: a time per
--                                     kind (null: off) and the day they start again after a pause.
--   panda_private.reminder_sent       what was sent: client, day, kind. No text and no health data; kept for 30 days.
--
-- They travel with the notifications of 039, as event 'reminder' and with the kind as ref. push_kick() (every 15 seconds)
-- queues what is due, and panda_push_take() asks reminder_left() again at the moment of sending. That one function decides:
--   - the account is active, set up and not expired, and the client's status is active (not paused, archived or onboarding)
--   - it is between the chosen time and 30 minutes later, and between 07:00 and 22:00, on the client's own clock (022)
--   - it was not sent today, and fewer than 2 were. On the check-in day one of the 2 is kept for an open check-in
--   - the task is still open in the day's log (043), and it is not a Busy Day that is already complete
-- What was sent is written down before it leaves, so a reminder is sent once or not at all, never twice. A device that is off
-- gets it within an hour of the chosen time or not at all. Other notifications (messages, reviews, plans) do not count
-- towards the 2 and are not held back.
--
-- Replaces panda_push_take() and push_kick() (039) and day_answer() (043): re-run 044 after any re-run of 039, 040 or 043.
-- Needs no new key, schedule or switch. Stops with "review migration 044", changing nothing, if 040 or 043 is missing.
-- Safe to re-run. Every row hangs on panda_accounts, so "Delete client and all data" (035) removes both tables' rows.
begin;

do $migration$
begin
 if to_regprocedure('panda_private.day_answer(uuid)') is null or to_regprocedure('panda_private.push_kick()') is null or to_regclass('public.panda_health_notes') is null then
  raise exception 'Migrations 039, 040 and 043 are not installed; review migration 044';
 end if;
end $migration$;

-- 1. Tables -------------------------------------------------------------------------------------------------
create table if not exists panda_private.reminder_settings(
 client_id uuid primary key references public.panda_accounts(user_id) on delete cascade,
 supplements time check (supplements between '07:00' and '21:30'),
 steps time check (steps between '07:00' and '21:30'),
 log time check (log between '07:00' and '21:30'),
 checkin time check (checkin between '07:00' and '21:30'),
 resume_on date,                                    -- paused before this day, on the client's calendar
 updated_at timestamptz not null default now()
);
create table if not exists panda_private.reminder_sent(
 client_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 day date not null,                                 -- the client's own day
 kind text not null check (kind in ('supplements','steps','log','checkin')),
 at timestamptz not null default now(),
 primary key (client_id,day,kind)
);
alter table panda_private.reminder_settings enable row level security;
alter table panda_private.reminder_sent enable row level security;
revoke all on panda_private.reminder_settings, panda_private.reminder_sent from public, anon, authenticated, service_role;

alter table panda_private.push_queue drop constraint if exists push_queue_event_check;
alter table panda_private.push_queue add constraint push_queue_event_check check (event in ('message','checkin','intake','access','plan','update','reminder'));

-- 2. What is open -------------------------------------------------------------------------------------------
-- An active client whose coaching has started. Null for everyone else.
create or replace function panda_private.reminder_client(p_client uuid, p_day date) returns jsonb
language sql stable security definer set search_path='' as $$
 select r.data from public.panda_records r where r.kind='clients' and r.id=p_client::text and r.data->>'status'='active'
  and not (coalesce(r.data->>'start_date','') ~ '^\d{4}-\d{2}-\d{2}$' and p_day::text<r.data->>'start_date')
$$;
create or replace function panda_private.reminder_checkins(p_profile jsonb) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.panda_records k where k.kind='packages' and k.id=p_profile->>'package_id' and k.data->'features' ? 'checkins')
$$;
-- The kinds this client's package and plans ask for in the coming week, in the order the portal shows them.
create or replace function panda_private.reminder_kinds(p_client uuid, p_day date) returns text[]
language plpgsql stable security definer set search_path='' as $$
declare c jsonb:=panda_private.reminder_client(p_client,p_day); p jsonb; asked jsonb:='{}';
begin
 if c is null then return '{}'; end if;
 for i in 0..6 loop p:=panda_private.day_plan(p_client,p_day+i);asked:=asked||p; end loop;
 return array_remove(array[case when asked ? 'supplements' then 'supplements' end,case when asked ? 'steps' then 'steps' end,
  case when asked<>'{}' then 'log' end,case when panda_private.reminder_checkins(c) then 'checkin' end],null);
end $$;
-- Is there still something to do? p_state is day_state() of 043, p_time the client's clock.
--   supplements  Morning ones; from 12:00 also those around the workout, from 17:00 also the evening ones. A client who has
--                none of those yet is asked about the ones they have.
--   log          Anything not logged. A meal marked "missed" is logged.
create or replace function panda_private.reminder_open(p_state jsonb, p_kind text, p_time time) returns boolean
language plpgsql immutable set search_path='' as $$
declare plan jsonb:=p_state->'plan'; busy boolean:=(p_state->>'busy')::boolean; train boolean; targets jsonb; due integer; due_left integer; every_left integer; eaten integer;
begin
 targets:=case when busy then plan||coalesce(plan->'busy','{}') else plan end;
 train:=plan ? 'workout' and (not busy or coalesce((plan->'busy'->>'workout')::boolean,false));
 select count(*) filter (where s.now_),count(*) filter (where s.now_ and not s.taken),count(*) filter (where not s.taken) into due,due_left,every_left from (
  select case x->>'slot' when 'evening' then p_time>='17:00' when 'pre_workout' then p_time>='12:00' when 'post_workout' then p_time>='12:00' else true end now_,p_state->'supplements' ? (x->>'k') taken
  from jsonb_array_elements(coalesce(plan->'supplements','[]')) x where not (busy and plan ? 'workout' and not train and x->>'slot' in ('pre_workout','post_workout'))) s;
 if p_kind='supplements' then return case when due>0 then due_left>0 else every_left>0 end; end if;
 if plan ? 'steps' and coalesce((p_state->>'steps')::numeric,0)<(targets->>'steps')::numeric then return true; end if;
 if p_kind='steps' then return false; end if;
 if every_left>0 or (train and not (p_state->>'workout')::boolean) or (plan ? 'water' and coalesce((p_state->>'water')::numeric,0)<(targets->>'water')::numeric) then return true; end if;
 select count(*) into eaten from jsonb_array_elements_text(coalesce(plan->'meals','[]')) m where p_state->'meals'->>m in ('followed','swapped');
 return exists(select 1 from jsonb_array_elements_text(coalesce(plan->'meals','[]')) m where not p_state->'meals' ? m)
  and eaten<case when busy then (targets->>'meals')::numeric else jsonb_array_length(plan->'meals') end;
end $$;
-- The client's check-in day, and no check-in sent for this week (Monday to Sunday).
create or replace function panda_private.reminder_checkin_open(p_client uuid, p_profile jsonb, p_day date) returns boolean
language sql stable security definer set search_path='' as $$
 select lower(btrim(coalesce(p_profile->>'checkin_day','')))=(array['monday','tuesday','wednesday','thursday','friday','saturday','sunday'])[extract(isodow from p_day)::integer]
  and panda_private.reminder_checkins(p_profile)
  and not exists(select 1 from public.panda_records r where r.kind='checkins' and r.owner_id=p_client
   and r.data->>'week' between (p_day-extract(isodow from p_day)::integer+1)::text and (p_day-extract(isodow from p_day)::integer+7)::text)
$$;

-- May this reminder be sent at p_at? The seconds it may still be delivered, or null: no. p_again: a second try for the
-- devices the first one did not reach; it was counted already.
create or replace function panda_private.reminder_left(p_client uuid, p_kind text, p_at timestamptz default now(), p_again boolean default false) returns integer
language plpgsql stable security definer set search_path='' as $$
declare r panda_private.reminder_settings; a public.panda_accounts; c jsonb; s jsonb; tz text; clock time; today date; t time; most integer:=2;
begin
 select * into r from panda_private.reminder_settings x where x.client_id=p_client;
 t:=case p_kind when 'supplements' then r.supplements when 'steps' then r.steps when 'log' then r.log when 'checkin' then r.checkin end;
 if t is null then return null; end if;
 select * into a from public.panda_accounts x where x.user_id=p_client and x.role='client' and x.active and not x.must_change_password;
 if a.user_id is null then return null; end if;
 tz:=coalesce(a.timezone,panda_private.default_timezone());clock:=(p_at at time zone tz)::time;today:=(p_at at time zone tz)::date;
 if a.access_expires_on is not null and p_at>=panda_private.access_ends_at(a.access_expires_on,tz) then return null; end if;
 if clock<t or clock>=t+interval '30 minutes' or clock<'07:00' or clock>='22:00' or r.resume_on>today then return null; end if;
 c:=panda_private.reminder_client(p_client,today);
 if c is null then return null; end if;
 if not p_again then
  if exists(select 1 from panda_private.reminder_sent x where x.client_id=p_client and x.day=today and x.kind=p_kind) then return null; end if;
  if p_kind<>'checkin' and clock<r.checkin+interval '30 minutes' and panda_private.reminder_checkin_open(p_client,c,today)
   and not exists(select 1 from panda_private.reminder_sent x where x.client_id=p_client and x.day=today and x.kind='checkin') then most:=1; end if;
  if (select count(*) from panda_private.reminder_sent x where x.client_id=p_client and x.day=today)>=most then return null; end if;
 end if;
 s:=panda_private.day_state(p_client,today,today);
 if (s->>'busy')::boolean and (s->>'score')::integer>=100 then return null; end if;
 if not (case when p_kind='checkin' then panda_private.reminder_checkin_open(p_client,c,today) else panda_private.reminder_open(s,p_kind,clock) end) then return null; end if;
 return greatest(1,extract(epoch from least(t+interval '1 hour',time '22:00')-clock)::integer);
end $$;

-- 3. Sending --------------------------------------------------------------------------------------------------
-- Puts what is due now in the queue, for clients with a device that is switched on.
create or replace function panda_private.reminder_queue(p_at timestamptz default now()) returns integer
language plpgsql volatile security definer set search_path='' as $$
declare n integer;
begin
 with due as materialized (
  select r.client_id,k.kind,((p_at at time zone z.tz)::date+k.t) at time zone z.tz at
  from panda_private.reminder_settings r join public.panda_accounts a on a.user_id=r.client_id and a.active
  cross join lateral (select coalesce(a.timezone,panda_private.default_timezone()) tz) z
  cross join lateral (values ('checkin',r.checkin),('supplements',r.supplements),('steps',r.steps),('log',r.log)) k(kind,t)
  where (p_at at time zone z.tz)::time>=k.t and (p_at at time zone z.tz)::time<k.t+interval '30 minutes'
   and exists(select 1 from panda_private.push_subscriptions d where d.user_id=r.client_id and panda_private.session_live(d.session_id)))
 insert into panda_private.push_queue(user_id,event,ref,due_at)
 select d.client_id,'reminder',d.kind,least(d.at,now()) from due d where panda_private.reminder_left(d.client_id,d.kind,p_at) is not null
 on conflict (user_id,event,ref) do nothing;
 get diagnostics n=row_count;return n;
end $$;

-- As in 039, plus reminders: asked again here, just before sending, one caller at a time, and written down as sent
-- before they leave. A reminder whose sending broke off is dropped: it may have arrived.
create or replace function public.panda_push_take(p_limit integer default 20) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare q panda_private.push_queue; a public.panda_accounts; devices jsonb; target text; ttl integer; rows jsonb:='[]';
begin
 for q in select * from panda_private.push_queue x where x.due_at<=now() and (x.claimed_at is null or x.claimed_at<now()-interval '2 minutes')
  order by x.due_at limit least(greatest(coalesce(p_limit,20),1),100) for update skip locked loop
  select * into a from public.panda_accounts x where x.user_id=q.user_id and x.active and not x.must_change_password
   and (x.access_expires_on is null or now()<panda_private.access_ends_at(x.access_expires_on,coalesce(x.timezone,panda_private.default_timezone())));
  target:=null;ttl:=null;
  if a.user_id is not null and q.created_at>now()-interval '1 day' and q.attempts<5 then
   if q.event='reminder' then
    perform pg_advisory_xact_lock(8219044);
    if q.claimed_at is null then ttl:=panda_private.reminder_left(q.user_id,q.ref,now(),q.attempts>0); end if;
    if ttl is not null then target:=case q.ref when 'checkin' then '#/checkins' else '#/today' end; end if;
   else target:=panda_private.push_target(q,a.role); end if;
  end if;
  devices:=null;
  if target is not null then
   select jsonb_agg(jsonb_build_object('id',s.id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth,'language',s.language)) into devices
   from panda_private.push_subscriptions s where s.user_id=q.user_id and (q.event='reminder' or q.event=any(s.events)) and s.id<>all(q.sent) and panda_private.session_live(s.session_id);
  end if;
  if devices is null then delete from panda_private.push_queue where id=q.id; continue; end if;
  if q.event='reminder' and q.attempts=0 then
   insert into panda_private.reminder_sent(client_id,day,kind) values(q.user_id,panda_private.client_today(q.user_id),q.ref);
   delete from panda_private.reminder_sent x where x.client_id=q.user_id and x.day<panda_private.client_today(q.user_id)-30;
  end if;
  -- attempts counts here, so a row whose sending crashes the function is dropped after five tries.
  update panda_private.push_queue set claimed_at=now(),attempts=q.attempts+1,
   through_id=case when q.event='message' then (select max(m.id) from public.panda_chat_messages m where m.thread_id::text=q.ref) end where id=q.id;
  rows:=rows||(jsonb_build_object('id',q.id,'version',q.version,'event',q.event,'role',a.role,'ref',q.ref,'url',target,'devices',devices)
   ||case when ttl is null then '{}'::jsonb else jsonb_build_object('ttl',ttl) end);
 end loop;
 return rows;
end $$;

-- Every 15 seconds: does nothing unless a row is due, so an idle portal makes no calls. A problem with the reminders
-- never holds back the other notifications.
create or replace function panda_private.push_kick() returns void
language plpgsql volatile security definer set search_path='' as $$
declare target text; k text;
begin
 begin perform panda_private.reminder_queue(); exception when others then raise warning 'push: reminders not queued (%)',sqlstate; end;
 if not exists(select 1 from panda_private.push_queue x where x.due_at<=now() and (x.claimed_at is null or x.claimed_at<now()-interval '2 minutes')) then return; end if;
 select url into target from panda_private.push_settings;
 if target is null then return; end if;
 execute 'select decrypted_secret from vault.decrypted_secrets where name=''panda_push_key''' into k;
 execute 'select net.http_post(url:=$1,body:=''{}''::jsonb,headers:=jsonb_build_object(''Content-Type'',''application/json'',''x-panda-push-key'',$2::text),timeout_milliseconds:=60000)' using target,k;
end $$;

-- 4. What the portal calls ---------------------------------------------------------------------------------------
-- As in 043, plus remind: offer reminders on Home. True for the client only, once an earlier day was logged, until answered.
create or replace function panda_private.day_answer(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare today date:=panda_private.client_today(p_client); s jsonb:=panda_private.day_state(p_client,today,today);
begin
 return jsonb_build_object('client_id',p_client,'today',s,'yesterday',panda_private.day_state(p_client,today-1,today),
  'streak',panda_private.day_streak(p_client,today,(s->>'score')::integer),
  'remind',p_client is not distinct from auth.uid() and s->'plan'<>'{}'
   and not exists(select 1 from panda_private.reminder_settings r where r.client_id=p_client)
   and exists(select 1 from public.panda_days d where d.client_id=p_client and d.day<today and (d.supplements<>'{}' or d.meals<>'{}' or d.workout or d.score>0))
   and panda_private.reminder_client(p_client,today) is not null);
end $$;

-- The client's own settings: {kinds, times {kind: "HH:MM" or null}, resume_on (null: not paused), today, timezone}.
create or replace function public.panda_reminders() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid(); today date; k text[]; r panda_private.reminder_settings;
begin
 if not panda_private.ready() or not exists(select 1 from public.panda_accounts a where a.user_id=me and a.role='client') then
  raise exception 'Account unavailable. Sign in again.' using errcode='42501';
 end if;
 today:=panda_private.client_today(me);k:=panda_private.reminder_kinds(me,today);
 select * into r from panda_private.reminder_settings x where x.client_id=me;
 return jsonb_build_object('kinds',to_jsonb(k),'today',today,'resume_on',case when r.resume_on>today then r.resume_on end,
  'timezone',(select coalesce(a.timezone,panda_private.default_timezone()) from public.panda_accounts a where a.user_id=me),
  'times',(select coalesce(jsonb_object_agg(x.kind,left(x.t::text,5)),'{}') from (values ('supplements',r.supplements),('steps',r.steps),('log',r.log),('checkin',r.checkin)) x(kind,t) where x.kind=any(k)));
end $$;
-- p_changes: any of {supplements, steps, log, checkin: "HH:MM" (whole or half hour) or null, resume_on: "YYYY-MM-DD" or null}.
-- What is not named stays. {} only answers the offer on Home. Answers panda_reminders().
create or replace function public.panda_reminders_save(p_changes jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare me uuid:=auth.uid(); today date; allowed text[]; x record; d date;
begin
 if not panda_private.ready() or not exists(select 1 from public.panda_accounts a where a.user_id=me and a.role='client') then
  raise exception 'Account unavailable. Sign in again.' using errcode='42501';
 end if;
 if jsonb_typeof(p_changes) is distinct from 'object' then raise exception 'Invalid reminder' using errcode='22023'; end if;
 today:=panda_private.client_today(me);allowed:=panda_private.reminder_kinds(me,today);
 for x in select e.key k,e.value v,e.value#>>'{}' s from jsonb_each(p_changes) e loop
  if x.k not in ('supplements','steps','log','checkin','resume_on') then raise exception 'Invalid reminder' using errcode='22023'; end if;
  continue when x.v='null'::jsonb;
  if x.k='resume_on' then
   d:=null;begin if x.s ~ '^\d{4}-\d{2}-\d{2}$' then d:=x.s::date; end if; exception when others then null; end;
   if d is null or d not between today+1 and today+366 then raise exception 'Choose a date from tomorrow up to a year from now.' using errcode='22023'; end if;
  elsif x.s !~ '^(0[7-9]|1\d|2[01]):(00|30)$' then raise exception 'Choose a time from 07:00 to 21:30.' using errcode='22023';
  elsif not x.k=any(allowed) then raise exception 'This reminder is not part of your plan.' using errcode='22023'; end if;
 end loop;
 insert into panda_private.reminder_settings(client_id) values(me) on conflict (client_id) do nothing;
 update panda_private.reminder_settings r set
  supplements=case when p_changes ? 'supplements' then (p_changes->>'supplements')::time else r.supplements end,
  steps=case when p_changes ? 'steps' then (p_changes->>'steps')::time else r.steps end,
  log=case when p_changes ? 'log' then (p_changes->>'log')::time else r.log end,
  checkin=case when p_changes ? 'checkin' then (p_changes->>'checkin')::time else r.checkin end,
  resume_on=case when p_changes ? 'resume_on' then (p_changes->>'resume_on')::date else r.resume_on end,updated_at=now()
 where r.client_id=me;
 return public.panda_reminders();
end $$;

-- 5. Privileges ----------------------------------------------------------------------------------------------------
revoke all on function panda_private.reminder_client(uuid,date), panda_private.reminder_checkins(jsonb), panda_private.reminder_kinds(uuid,date),
 panda_private.reminder_open(jsonb,text,time), panda_private.reminder_checkin_open(uuid,jsonb,date), panda_private.reminder_left(uuid,text,timestamptz,boolean),
 panda_private.reminder_queue(timestamptz), panda_private.push_kick(), panda_private.day_answer(uuid) from public, anon, authenticated, service_role;
revoke all on function public.panda_reminders(), public.panda_reminders_save(jsonb) from public, anon;
grant execute on function public.panda_reminders(), public.panda_reminders_save(jsonb) to authenticated;
revoke all on function public.panda_push_take(integer) from public, anon, authenticated;
grant execute on function public.panda_push_take(integer) to service_role;
commit;
