-- TRAIN WITH PANDA · Coach overview: every client by colour, who stopped logging, and what the coach's page per client reads.
--
-- All of it comes from the daily scores of 043. One function, client_light(), decides everything below, for every reader:
--   days    The last 7 finished days on the client's own calendar (today is not finished). A day without a log is 0; a day on
--           which the plans ask for nothing is left out. Days before the client could log do not exist: before their start
--           date, before the account was made, and before the first day anyone logged (counts_from, kept at installation).
--   colour  green 80 or more, yellow 50 to 79, red under 50 or 3 days in a row without a log. grey: new, for the first 7 days
--           and until the client has signed in and is active; or nothing is planned. Paused, archived and expired: left out.
--   quiet   Finished days in a row without a log. Logging today ends it at once.
-- At risk:
--   2 quiet days  one gentle notification to the client at 10:00 their time, only if a reminder of 044 is on and not paused.
--                 It is a reminder like the others ('nudge'): all rules of reminder_left() apply and it counts in the 2 a day.
--   3 quiet days  on the coach's attention list until the client logs. One notification a day to the coach at most, from 09:00
--                 in the default time zone, only when someone new is on the list, and without a name.
-- New tables, all in panda_private and read only through the functions below:
--   overview_settings   one row: counts_from, and the day the coach's notification was last looked at.
--   quiet_notices       per client the day the coach was last told. No text and no health data.
--   plan_assignments    which package and plans a client had, from when to when. Filled by a trigger from now on; what a client
--                       has at installation gets no start date, because none was kept.
--
-- PATCHES push_target() (039, 040); replaces push_events() (041), push_housekeeping() (039), reminder_left() and
-- reminder_queue() (044): re-run 045 after any re-run of 039, 040, 041 or 044. Needs no new key, schedule or switch.
-- Stops with "review migration 045", changing nothing, if 041 or 044 is missing. Safe to re-run. Every row hangs on
-- panda_accounts, so "Delete client and all data" (035) removes it.
begin;

do $migration$
begin
 if to_regprocedure('panda_private.reminder_left(uuid,text,timestamptz,boolean)') is null or to_regprocedure('panda_private.health_on()') is null then
  raise exception 'Migrations 041 and 044 are not installed; review migration 045';
 end if;
end $migration$;

-- 1. Tables -------------------------------------------------------------------------------------------------
create table if not exists panda_private.overview_settings(
 id integer primary key default 1 check (id=1),
 counts_from date not null,
 checked_on date
);
insert into panda_private.overview_settings(id,counts_from)
 select 1,least(coalesce((select min(d.day) from public.panda_days d),current_date),current_date) on conflict (id) do nothing;
create table if not exists panda_private.quiet_notices(
 client_id uuid primary key references public.panda_accounts(user_id) on delete cascade,
 on_day date not null
);
create table if not exists panda_private.plan_assignments(
 id bigint generated always as identity primary key,
 client_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 part text not null check (part in ('package','training','cardio','nutrition','supplements')),
 plan_id text not null,
 name text,                                         -- as it was called then: a plan can be renamed or deleted
 from_at timestamptz,                               -- null: before this was kept
 until_at timestamptz                               -- null: still assigned
);
create index if not exists plan_assignments_client on panda_private.plan_assignments(client_id,part,id);
alter table panda_private.overview_settings enable row level security;
alter table panda_private.quiet_notices enable row level security;
alter table panda_private.plan_assignments enable row level security;
revoke all on panda_private.overview_settings, panda_private.quiet_notices, panda_private.plan_assignments from public, anon, authenticated, service_role;
-- One client's activity of one date, without reading all their dates. The Today screen asks for it too.
create index if not exists panda_records_activity_day on public.panda_records(owner_id,(data->>'date')) where kind='activity';

-- 2. Which plans a client had, and when -----------------------------------------------------------------------
create or replace function panda_private.plan_parts(p jsonb) returns table(part text, plan_id text, kind text)
language sql immutable set search_path='' as $$
 values ('package',nullif(p->>'package_id',''),'packages'),('training',nullif(p->>'program_id',''),'programs'),('cardio',nullif(p->>'cardio_id',''),'programs'),
  ('nutrition',nullif(p->>'nutrition_id',''),'nutrition_plans'),('supplements',nullif(p->>'supplement_template_id',''),'supplement_templates')
$$;
-- A problem here never stops the save.
create or replace function panda_private.plan_assigned() returns trigger
language plpgsql volatile security definer set search_path='' set lock_timeout='250ms' as $$
declare x record;
begin
 begin
  for x in select n.part,n.plan_id,n.kind from panda_private.plan_parts(new.data) n
   where n.plan_id is distinct from (select o.plan_id from panda_private.plan_parts(case when tg_op='UPDATE' then old.data else '{}'::jsonb end) o where o.part=n.part) loop
   update panda_private.plan_assignments a set until_at=now() where a.client_id=new.owner_id and a.part=x.part and a.until_at is null;
   if x.plan_id is not null then
    insert into panda_private.plan_assignments(client_id,part,plan_id,name,from_at)
    values(new.owner_id,x.part,x.plan_id,(select left(r.data->>'name',200) from public.panda_records r where r.kind=x.kind and r.id=x.plan_id),now());
   end if;
  end loop;
 exception when others then raise warning 'The plan history was not written: %',sqlstate; end;
 return null;
end $$;
drop trigger if exists panda_plan_assigned on public.panda_records;
create trigger panda_plan_assigned after insert or update on public.panda_records
for each row when (new.kind='clients') execute function panda_private.plan_assigned();
insert into panda_private.plan_assignments(client_id,part,plan_id,name)
 select r.owner_id,p.part,p.plan_id,(select left(k.data->>'name',200) from public.panda_records k where k.kind=p.kind and k.id=p.plan_id)
 from public.panda_records r cross join lateral panda_private.plan_parts(r.data) p
 where r.kind='clients' and p.plan_id is not null and not exists(select 1 from panda_private.plan_assignments a where a.client_id=r.owner_id);

-- 3. One client's days, and their colour ----------------------------------------------------------------------
create or replace function panda_private.day_logged(p_client uuid, p_day date) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.panda_days d where d.client_id=p_client and d.day=p_day and (d.supplements<>'{}' or d.meals<>'{}' or d.workout))
  or exists(select 1 from public.panda_records r where r.kind='activity' and r.owner_id=p_client and r.data->>'date'=p_day::text
   and (case when panda_private.valid_number(r.data->'steps',0,100000) then (r.data->>'steps')::numeric>0 else false end
     or case when panda_private.valid_number(r.data->'water',0,15) then (r.data->>'water')::numeric>0 else false end))
$$;
-- The finished days that count, newest first: at most p_count days back, none before p_from.
create or replace function panda_private.client_days(p_client uuid, p_today date, p_from date, p_count integer) returns table(day date, score integer, logged boolean, busy boolean)
language plpgsql stable security definer set search_path='' as $$
declare r record; plan jsonb; steady boolean:=false;
begin
 for r in select p_today-g.n d,x.client_id is not null kept,x.score s,coalesce(x.busy,false) b,panda_private.day_logged(p_client,p_today-g.n) l
  from generate_series(1,p_count) g(n) left join public.panda_days x on x.client_id=p_client and x.day=p_today-g.n
  where p_today-g.n>=p_from order by g.n loop
  day:=r.d;logged:=r.l;busy:=r.b;score:=r.s;
  if r.kept then continue when r.s is null;             -- nothing counted that day
  elsif r.l then                                        -- steps or water entered later, on the Activity page
   score:=(panda_private.day_state(p_client,r.d,p_today)->>'score')::integer;
   continue when score is null;
  else
   -- Nobody logged: did the plans ask for anything? Steps, water and meals are asked for every day, so one look is enough.
   if not steady then
    plan:=panda_private.day_plan(p_client,r.d);
    continue when plan='{}'::jsonb;
    steady:=plan ?| array['steps','water','meals'];
   end if;
   score:=0;
  end if;
  return next;
 end loop;
end $$;
-- {id, out: paused|archived|expired|null, colour, why, risk, quiet, last_log, average, counted, logged, week, today, from}
--   why   signin, setup, starts, first_week (new) · not_logging, behind (red) · slipping (yellow) · on_track (green) · no_plan
--   week  the last 7 finished days, oldest first: the score, -1 without a log, null when the day does not count
create or replace function panda_private.client_light(p_client uuid, p_at timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare a public.panda_accounts; c jsonb; tz text; today date; first date; starts date; out_ text; r record; n integer:=0; total integer:=0; did integer:=0; silent integer:=0; open_ boolean:=true;
 last_ date; week jsonb:='[null,null,null,null,null,null,null]'; why text; mean numeric;
begin
 select * into a from public.panda_accounts x where x.user_id=p_client and x.role='client';
 select x.data into c from public.panda_records x where x.kind='clients' and x.id=p_client::text;
 if a.user_id is null or c is null then return null; end if;
 tz:=coalesce(a.timezone,panda_private.default_timezone());today:=(p_at at time zone tz)::date;
 out_:=case when c->>'status' in ('paused','archived') then c->>'status' when not a.active then 'paused'
  when a.access_expires_on is not null and p_at>=panda_private.access_ends_at(a.access_expires_on,tz) then 'expired' end;
 if coalesce(c->>'start_date','') ~ '^\d{4}-\d{2}-\d{2}$' then begin starts:=(c->>'start_date')::date; exception when others then starts:=null; end; end if;
 first:=greatest((a.created_at at time zone tz)::date,starts,(select s.counts_from from panda_private.overview_settings s));
 for r in select * from panda_private.client_days(p_client,today,first,30) loop
  if r.day>=today-7 then
   n:=n+1;total:=total+r.score;if r.logged then did:=did+1; end if;
   week:=jsonb_set(week,array[(7-(today-r.day))::text],to_jsonb(case when r.logged then r.score else -1 end));
  end if;
  if r.logged then last_:=coalesce(last_,r.day);open_:=false; elsif open_ then silent:=silent+1; end if;
 end loop;
 if panda_private.day_logged(p_client,today) then silent:=0;last_:=today; end if;
 mean:=case when n>0 then total::numeric/n end;
 why:=case when a.must_change_password then 'signin' when c->>'status'<>'active' then 'setup' when starts>today then 'starts' when today-first<7 then 'first_week'
  when silent>=3 then 'not_logging' when n=0 then 'no_plan' when mean>=80 then 'on_track' when mean>=50 then 'slipping' else 'behind' end;
 return jsonb_build_object('id',p_client,'out',out_,'why',why,
  'colour',case when why in ('not_logging','behind') then 'red' when why='slipping' then 'yellow' when why='on_track' then 'green' when why='no_plan' then 'none' else 'new' end,
  'risk',out_ is null and silent>=3 and why not in ('signin','setup','starts'),
  'quiet',silent,'last_log',last_,'average',floor(mean),'counted',n,'logged',did,'week',week,'today',today,'from',first);
end $$;

-- 4. What the coach's portal calls ------------------------------------------------------------------------------
-- {clients: [client_light of everyone who is coached now], left_out: {paused, archived, expired}}
create or replace function public.panda_overview() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare answer jsonb;
begin
 if not panda_private.coach() then raise exception 'Coach access required' using errcode='42501'; end if;
 with everyone as materialized (select panda_private.client_light(a.user_id) l from public.panda_accounts a where a.role='client')
 select jsonb_build_object('clients',coalesce(jsonb_agg(l) filter (where l->>'out' is null),'[]'),
  'left_out',jsonb_build_object('paused',count(*) filter (where l->>'out'='paused'),'archived',count(*) filter (where l->>'out'='archived'),'expired',count(*) filter (where l->>'out'='expired')))
 into answer from everyone where l is not null;
 return answer;
end $$;
-- One client: client_light(), the average of 30 days and each of those days, oldest first.
create or replace function public.panda_client_scores(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare l jsonb;
begin
 if not panda_private.coach() then raise exception 'Coach access required' using errcode='42501'; end if;
 l:=panda_private.client_light(p_client);
 if l is null then raise exception 'Client not found' using errcode='P0002'; end if;
 return l||(select jsonb_build_object('average30',floor(avg(d.score)),'counted30',count(*),'logged30',count(*) filter (where d.logged),
  'days',coalesce(jsonb_agg(jsonb_build_object('day',d.day,'score',d.score,'logged',d.logged,'busy',d.busy) order by d.day),'[]'))
  from panda_private.client_days(p_client,(l->>'today')::date,(l->>'from')::date,30) d);
end $$;
create or replace function public.panda_client_plans(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not panda_private.coach() then raise exception 'Coach access required' using errcode='42501'; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('part',a.part,'plan_id',a.plan_id,'name',a.name,'from',a.from_at,'until',a.until_at) order by a.id desc),'[]')
  from (select * from panda_private.plan_assignments x where x.client_id=p_client order by x.id desc limit 200) a);
end $$;

-- 5. Two quiet days: one gentle reminder to the client (044) --------------------------------------------------------
alter table panda_private.reminder_sent drop constraint if exists reminder_sent_kind_check;
alter table panda_private.reminder_sent add constraint reminder_sent_kind_check check (kind in ('supplements','steps','log','checkin','nudge'));
-- As in 044, plus the kind 'nudge': on when any reminder is, at 10:00, once per quiet spell.
create or replace function panda_private.reminder_left(p_client uuid, p_kind text, p_at timestamptz default now(), p_again boolean default false) returns integer
language plpgsql stable security definer set search_path='' as $$
declare r panda_private.reminder_settings; a public.panda_accounts; c jsonb; s jsonb; l jsonb; tz text; clock time; today date; t time; most integer:=2;
begin
 select * into r from panda_private.reminder_settings x where x.client_id=p_client;
 t:=case p_kind when 'supplements' then r.supplements when 'steps' then r.steps when 'log' then r.log when 'checkin' then r.checkin
  when 'nudge' then case when coalesce(r.supplements,r.steps,r.log,r.checkin) is not null then time '10:00' end end;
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
 if p_kind='nudge' then
  if panda_private.day_logged(p_client,today) then return null; end if;
  l:=panda_private.client_light(p_client,p_at);
  if (l->>'quiet')::integer is distinct from 2 or (not p_again and exists(select 1 from panda_private.reminder_sent x where x.client_id=p_client and x.kind='nudge'
   and x.day>coalesce((l->>'last_log')::date,today-31))) then return null; end if;
 else
  s:=panda_private.day_state(p_client,today,today);
  if (s->>'busy')::boolean and (s->>'score')::integer>=100 then return null; end if;
  if not (case when p_kind='checkin' then panda_private.reminder_checkin_open(p_client,c,today) else panda_private.reminder_open(s,p_kind,clock) end) then return null; end if;
 end if;
 return greatest(1,extract(epoch from least(t+interval '1 hour',time '22:00')-clock)::integer);
end $$;
create or replace function panda_private.reminder_queue(p_at timestamptz default now()) returns integer
language plpgsql volatile security definer set search_path='' as $$
declare n integer;
begin
 with due as materialized (
  select r.client_id,k.kind,((p_at at time zone z.tz)::date+k.t) at time zone z.tz at
  from panda_private.reminder_settings r join public.panda_accounts a on a.user_id=r.client_id and a.active
  cross join lateral (select coalesce(a.timezone,panda_private.default_timezone()) tz) z
  cross join lateral (values ('checkin',r.checkin),('supplements',r.supplements),('steps',r.steps),('log',r.log),
   ('nudge',case when coalesce(r.supplements,r.steps,r.log,r.checkin) is not null then time '10:00' end)) k(kind,t)
  where (p_at at time zone z.tz)::time>=k.t and (p_at at time zone z.tz)::time<k.t+interval '30 minutes'
   and exists(select 1 from panda_private.push_subscriptions d where d.user_id=r.client_id and panda_private.session_live(d.session_id)))
 insert into panda_private.push_queue(user_id,event,ref,due_at)
 select d.client_id,'reminder',d.kind,least(d.at,now()) from due d where panda_private.reminder_left(d.client_id,d.kind,p_at) is not null
 on conflict (user_id,event,ref) do nothing;
 get diagnostics n=row_count;return n;
end $$;

-- 6. Three quiet days: the coach (039) --------------------------------------------------------------------------------
alter table panda_private.push_queue drop constraint if exists push_queue_event_check;
alter table panda_private.push_queue add constraint push_queue_event_check check (event in ('message','checkin','intake','access','plan','update','reminder','quiet'));
-- Devices the coach already switched on get the new event too, once.
do $migration$
begin
 if not 'quiet'=any(panda_private.push_events('coach')) then
  update panda_private.push_subscriptions s set events=s.events||'quiet'::text
  from public.panda_accounts a where a.user_id=s.user_id and a.role='coach' and not 'quiet'=any(s.events);
 end if;
end $migration$;
create or replace function panda_private.push_events(p_role text) returns text[]
language sql stable set search_path='' as $$
 select case when p_role='coach' then array['message','checkin','intake','access','quiet']||case when panda_private.health_on() then array['update'] else '{}'::text[] end
  else array['message','checkin','plan'] end
$$;
do $migration$
declare def text; marker constant text:='-- Panda coach overview (045).';
 orig constant text:=' elsif q.event=''access'' then return ''#/coach'';';
begin
 select pg_get_functiondef('panda_private.push_target(panda_private.push_queue,text)'::regprocedure) into def;
 if position(marker in def)=0 then
  if (length(def)-length(replace(def,orig,'')))/length(orig)<>1 then raise exception 'push_target is not as migration 040 left it; review migration 045'; end if;
  execute replace(def,orig,orig||'
 elsif q.event=''quiet'' then -- Panda coach overview (045).
  -- Someone the coach was told about lately still has not logged.
  return case when p_role=''coach'' and exists(select 1 from panda_private.quiet_notices n where n.on_day>=current_date-2
   and (panda_private.client_light(n.client_id)->>''risk'')::boolean) then ''#/coach'' end;');
 end if;
end $migration$;
-- Once a day, from 09:00 in the coach's time zone. Tells the coach only when someone reached 3 quiet days who was not told
-- about in this quiet spell; one notification for all of them.
create or replace function panda_private.push_quiet_check(p_at timestamptz default now()) returns integer
language plpgsql volatile security definer set search_path='' as $$
declare tz text:=panda_private.default_timezone(); today date:=(p_at at time zone tz)::date; n integer;
begin
 if extract(hour from p_at at time zone tz) not between 9 and 19 then return 0; end if;
 update panda_private.overview_settings set checked_on=today where id=1 and checked_on is distinct from today;
 if not found then return 0; end if;
 insert into panda_private.quiet_notices as q(client_id,on_day)
 select x.id,today from (select a.user_id id,panda_private.client_light(a.user_id,p_at) l from public.panda_accounts a where a.role='client' and a.active) x
 where (x.l->>'risk')::boolean
 on conflict (client_id) do update set on_day=excluded.on_day
  where q.on_day<=(select (panda_private.client_light(q.client_id,p_at)->>'last_log')::date);
 get diagnostics n=row_count;
 if n>0 then perform panda_private.push_add(a.user_id,'quiet') from public.panda_accounts a where a.role='coach' and a.active; end if;
 return n;
end $$;
-- As in 039, plus the check above.
create or replace function panda_private.push_housekeeping() returns void
language plpgsql volatile security definer set search_path='' as $$
begin
 begin perform panda_private.push_access_check(); exception when others then raise warning 'push: access check failed (%)',sqlstate; end;
 begin perform panda_private.push_quiet_check(); exception when others then raise warning 'push: quiet check failed (%)',sqlstate; end;
 begin
  if to_regclass('auth.sessions') is not null then
   execute 'delete from auth.sessions where greatest(created_at,coalesce(refreshed_at at time zone ''utc'',created_at))<now()-interval ''30 days''';
  end if;
 exception when others then raise warning 'old sessions not ended (%)',sqlstate; end;
 delete from panda_private.push_subscriptions s where s.updated_at<now()-interval '30 days' and not panda_private.session_live(s.session_id);
 delete from panda_private.push_queue where created_at<now()-interval '2 days';
 begin
  if to_regclass('cron.job_run_details') is not null then
   execute 'delete from cron.job_run_details d using cron.job j where j.jobid=d.jobid and j.jobname like ''panda-push-%'' and d.end_time<now()-interval ''1 day''';
  end if;
 exception when others then raise warning 'cron history not cleared (%)',sqlstate; end;
end $$;

-- 7. Privileges ----------------------------------------------------------------------------------------------------
revoke all on function panda_private.plan_parts(jsonb), panda_private.plan_assigned(), panda_private.day_logged(uuid,date), panda_private.client_days(uuid,date,date,integer),
 panda_private.client_light(uuid,timestamptz), panda_private.reminder_left(uuid,text,timestamptz,boolean), panda_private.reminder_queue(timestamptz),
 panda_private.push_events(text), panda_private.push_target(panda_private.push_queue,text), panda_private.push_quiet_check(timestamptz), panda_private.push_housekeeping()
 from public, anon, authenticated, service_role;
revoke all on function public.panda_overview(), public.panda_client_scores(uuid), public.panda_client_plans(uuid) from public, anon;
grant execute on function public.panda_overview(), public.panda_client_scores(uuid), public.panda_client_plans(uuid) to authenticated;
commit;
