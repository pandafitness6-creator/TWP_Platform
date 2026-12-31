-- TRAIN WITH PANDA · Meal reminders: "Time for your next meal", at the time the client chose, and a pause for Ramadan.
--
-- They are reminders like those of 044, and every rule of reminder_left() applies: off until chosen, only for an active client,
-- within 30 minutes of the chosen time, 07:00 to 22:00 on the client's own clock, never twice, none during a pause and none on
-- a Busy Day that is already complete. What is different:
--   who     packages with nutrition, while a published nutrition plan with meals is assigned.
--   which   the client chooses meal times of the plan. Meals of several day menus at the same time are one choice, so a plan
--           with a training day and a rest day is not asked about twice. The suggested time is the plan's own.
--   open    a meal of today's menu at that time has no answer yet ("missed" is an answer). On a Busy Day: only until its
--           smaller number of meals is reached.
--   limit   3 a day, counted apart from the 2 of the others.
--   apart   a meal reminder and any other reminder due within 30 minutes of each other: one is sent. The earlier one; at the
--           same time the meal. The weekly check-in always goes first. The others among themselves stay as they were.
-- The reminder itself says nothing about the meal. A tap opens Eat with ?meal=<its place in today's menu>.
--
-- New columns of panda_private.reminder_settings:
--   meals                          {slot: "HH:MM"}. slot is the planned time ("1230"), or the place in the day ("m3") when the
--                                  coach's text has no time. When the coach moves a meal by up to 90 minutes, or gives another
--                                  plan with other times, the choice goes with the closest meal; else it rests, and is not sent.
--   ramadan_from, ramadan_until    all reminders rest from ramadan_from on and start again on ramadan_until. Apart from
--                                  resume_on, so a pause for a day does not undo it. The dates are the client's own.
-- reminder_sent keeps a meal as kind "meal:<slot>": no name and no health data, for 30 days like the rest.
--
-- Replaces reminder_left() and reminder_queue() (045), panda_push_take(), panda_reminders() and panda_reminders_save() (044):
-- re-run 055 after any re-run of 044 or 045. A re-run of 045 stops, changing nothing, while a meal reminder of the last 30 days
-- is in reminder_sent: delete those rows first (kind like 'meal:%'). Needs no new key, schedule or switch. Stops with "review migration 055", changing nothing, if 045 is
-- missing. Safe to re-run.
begin;

do $migration$
begin
 if to_regprocedure('panda_private.reminder_open(jsonb,text,time)') is null or to_regprocedure('panda_private.client_light(uuid,timestamptz)') is null then
  raise exception 'Migrations 044 and 045 are not installed; review migration 055';
 end if;
end $migration$;

-- 1. Columns ------------------------------------------------------------------------------------------------
alter table panda_private.reminder_settings add column if not exists meals jsonb not null default '{}',
 add column if not exists ramadan_from date, add column if not exists ramadan_until date;
alter table panda_private.reminder_settings drop constraint if exists reminder_settings_meals_check, drop constraint if exists reminder_settings_ramadan_check;
alter table panda_private.reminder_settings
 add constraint reminder_settings_meals_check check (jsonb_typeof(meals)='object'
  and not jsonb_path_exists(meals,'$.* ? (@.type() != "string" || !(@ like_regex "^((0[7-9]|1[0-9]|20):[0-5][0-9]|21:([0-2][0-9]|30))$"))')),
 add constraint reminder_settings_ramadan_check check ((ramadan_from is null)=(ramadan_until is null) and ramadan_from<ramadan_until);
alter table panda_private.reminder_sent drop constraint if exists reminder_sent_kind_check;
alter table panda_private.reminder_sent add constraint reminder_sent_kind_check
 check (kind in ('supplements','steps','log','checkin','nudge') or kind ~ '^meal:(\d{4}|m\d{1,2})$');

-- 2. The meals of a plan ------------------------------------------------------------------------------------
-- The time in the coach's own words: "07:30", "12.30 pm", "7 am", "around 13:00". Without am, pm or a leading zero, 1 to 4
-- o'clock is the afternoon. Null: no time in it ("As planned", "2 hours after training").
create or replace function panda_private.meal_time(p_text text) returns time
language sql immutable set search_path='' as $$
 select case when z.h<24 then make_time(z.h,z.m,0) end from (
  select case when y.half like 'p%' and y.h<12 then y.h+12 when y.half like 'a%' and y.h=12 then 0
    when y.half is null and y.h between 1 and 4 and y.written not like '0%' then y.h+12 else y.h end h,y.m
  from (select x.f[1] written,x.f[1]::integer h,coalesce(nullif(x.f[2],''),'0')::integer m,x.f[3] half
   from (select coalesce(regexp_match(lower(p_text),'\m(\d{1,2})[:.]([0-5]\d)(?!\d)\s*([ap]\.?m)?'),regexp_match(lower(p_text),'\m(\d{1,2})()\s*([ap]\.?m)\M')) f) x) y) z
$$;
-- Every meal of the client's plan, menu by menu, with its slot and the time to suggest: the plan's, moved into the hours in
-- which reminders are sent; for meals without a time, spread from 08:00 to 20:00. No row: no nutrition in the package or no plan.
create or replace function panda_private.meal_slots(p_client uuid) returns table(menu_no bigint, menu text, place integer, k text, slot text, usual time, name text, name_ar text)
language sql stable security definer set search_path='' as $$
 select s.menu_no,s.menu,s.place,s.k,coalesce(to_char(s.t,'HH24MI'),'m'||s.place),
  least(time '21:30',greatest(time '07:00',coalesce(s.t,time '08:00'+make_interval(mins=>30*round(24.0*(s.place-1)/greatest(s.n-1,1))::integer)))),
  s.x->>'name',s.x->>'name_ar'
 from (select v.ord menu_no,v.k menu,m.k,m.x,(row_number() over (partition by v.k order by m.ord))::integer place,count(*) over (partition by v.k) n,panda_private.meal_time(m.x->>'time') t
  from public.panda_records c
  join public.panda_records g on g.kind='packages' and g.id=c.data->>'package_id' and g.data->'features' ? 'nutrition'
  join public.panda_records p on p.kind='nutrition_plans' and p.id=c.data->>'nutrition_id' and p.data->>'status'='published'
  cross join lateral panda_private.day_keys(p.data->'variants') v cross join lateral panda_private.day_keys(v.x->'meals') m
  where c.kind='clients' and c.id=p_client::text) s
$$;
-- The slots of the plan as it is now, each with the client's choice: chosen is the key it is stored under, at the time.
create or replace function panda_private.meal_choices(p_client uuid, p_meals jsonb) returns table(slot text, usual time, chosen text, at time)
language sql stable security definer set search_path='' as $$
 with s as (select x.slot,min(x.usual) usual,case when x.slot ~ '^\d{4}$' then left(x.slot,2)::integer*60+right(x.slot,2)::integer end mins from panda_private.meal_slots(p_client) x group by x.slot),
 c as (select e.key chosen,e.value::time at,case when e.key ~ '^\d{4}$' then left(e.key,2)::integer*60+right(e.key,2)::integer end mins from jsonb_each_text(p_meals) e),
 moved as (select distinct on (c.chosen) c.chosen,c.at,s.slot,abs(c.mins-s.mins) gap from c join s on abs(c.mins-s.mins)<=90
  where not exists(select 1 from s y where y.slot=c.chosen) and not exists(select 1 from c y where y.chosen=s.slot) order by c.chosen,gap,s.slot)
 select s.slot,s.usual,coalesce(c.chosen,m.chosen),coalesce(c.at,m.at) from s left join c on c.chosen=s.slot
  left join lateral (select y.chosen,y.at from moved y where y.slot=s.slot order by y.gap,y.chosen limit 1) m on true
$$;
-- The place in today's menu of the first meal of this choice that has no answer yet. Null: nothing to remind of. p_state is
-- day_state() of 043.
create or replace function panda_private.meal_open(p_client uuid, p_chosen text, p_meals jsonb, p_state jsonb) returns integer
language sql stable security definer set search_path='' as $$
 select min(x.place) from panda_private.meal_choices(p_client,p_meals) c join panda_private.meal_slots(p_client) x on x.slot=c.slot
 where c.chosen=p_chosen and x.menu=p_state->'plan'->>'variant' and not p_state->'meals' ? x.k
  and (not (p_state->>'busy')::boolean or (select count(*) from jsonb_array_elements_text(p_state->'plan'->'meals') m where p_state->'meals'->>m in ('followed','swapped'))<(p_state->'plan'->'busy'->>'meals')::numeric)
$$;

-- 3. May it be sent? ----------------------------------------------------------------------------------------
-- As in 045, plus the kinds "meal:<slot>", their own limit, one of two that are close together, and the pause for Ramadan.
create or replace function panda_private.reminder_left(p_client uuid, p_kind text, p_at timestamptz default now(), p_again boolean default false) returns integer
language plpgsql stable security definer set search_path='' as $$
declare r panda_private.reminder_settings; a public.panda_accounts; c jsonb; s jsonb; l jsonb; tz text; clock time; today date; t time; near timestamptz; most integer:=2; meal boolean:=p_kind like 'meal:%';
begin
 select * into r from panda_private.reminder_settings x where x.client_id=p_client;
 t:=case when meal then (r.meals->>substr(p_kind,6))::time else case p_kind when 'supplements' then r.supplements when 'steps' then r.steps when 'log' then r.log when 'checkin' then r.checkin
  when 'nudge' then case when coalesce(r.supplements,r.steps,r.log,r.checkin) is not null or r.meals<>'{}' then time '10:00' end end end;
 if t is null then return null; end if;
 select * into a from public.panda_accounts x where x.user_id=p_client and x.role='client' and x.active and not x.must_change_password;
 if a.user_id is null then return null; end if;
 tz:=coalesce(a.timezone,panda_private.default_timezone());clock:=(p_at at time zone tz)::time;today:=(p_at at time zone tz)::date;
 if a.access_expires_on is not null and p_at>=panda_private.access_ends_at(a.access_expires_on,tz) then return null; end if;
 if clock<t or clock>=t+interval '30 minutes' or clock<'07:00' or clock>='22:00' or r.resume_on>today or (today>=r.ramadan_from and today<r.ramadan_until) then return null; end if;
 c:=panda_private.reminder_client(p_client,today);
 if c is null then return null; end if;
 if not p_again then
  if exists(select 1 from panda_private.reminder_sent x where x.client_id=p_client and x.day=today and x.kind=p_kind) then return null; end if;
  near:=((today+t) at time zone tz)-interval '30 minutes';
  if meal then
   if (select count(*) from panda_private.reminder_sent x where x.client_id=p_client and x.day=today and x.kind like 'meal:%')>=3
    or exists(select 1 from panda_private.reminder_sent x where x.client_id=p_client and x.day=today and x.at>=near) then return null; end if;
   -- The check-in is about to come: it goes first.
   if r.checkin between t-interval '30 minutes' and t+interval '30 minutes' and clock<r.checkin+interval '30 minutes' and panda_private.reminder_checkin_open(p_client,c,today)
    and not exists(select 1 from panda_private.reminder_sent x where x.client_id=p_client and x.day=today and x.kind='checkin') then return null; end if;
  else
   if p_kind<>'checkin' and exists(select 1 from panda_private.reminder_sent x where x.client_id=p_client and x.day=today and x.kind like 'meal:%' and x.at>=near) then return null; end if;
   if p_kind<>'checkin' and clock<r.checkin+interval '30 minutes' and panda_private.reminder_checkin_open(p_client,c,today)
    and not exists(select 1 from panda_private.reminder_sent x where x.client_id=p_client and x.day=today and x.kind='checkin') then most:=1; end if;
   if (select count(*) from panda_private.reminder_sent x where x.client_id=p_client and x.day=today and x.kind not like 'meal:%')>=most then return null; end if;
  end if;
 end if;
 if p_kind='nudge' then
  if panda_private.day_logged(p_client,today) then return null; end if;
  l:=panda_private.client_light(p_client,p_at);
  if (l->>'quiet')::integer is distinct from 2 or (not p_again and exists(select 1 from panda_private.reminder_sent x where x.client_id=p_client and x.kind='nudge'
   and x.day>coalesce((l->>'last_log')::date,today-31))) then return null; end if;
 else
  s:=panda_private.day_state(p_client,today,today);
  if (s->>'busy')::boolean and (s->>'score')::integer>=100 then return null; end if;
  if not (case when meal then panda_private.meal_open(p_client,substr(p_kind,6),r.meals,s) is not null
   when p_kind='checkin' then panda_private.reminder_checkin_open(p_client,c,today) else panda_private.reminder_open(s,p_kind,clock) end) then return null; end if;
 end if;
 return greatest(1,extract(epoch from least(t+interval '1 hour',time '22:00')-clock)::integer);
end $$;

-- 4. Sending ------------------------------------------------------------------------------------------------
create or replace function panda_private.reminder_queue(p_at timestamptz default now()) returns integer
language plpgsql volatile security definer set search_path='' as $$
declare n integer;
begin
 with due as materialized (
  select r.client_id,k.kind,((p_at at time zone z.tz)::date+k.t) at time zone z.tz at
  from panda_private.reminder_settings r join public.panda_accounts a on a.user_id=r.client_id and a.active
  cross join lateral (select coalesce(a.timezone,panda_private.default_timezone()) tz) z
  cross join lateral (values ('checkin',r.checkin),('supplements',r.supplements),('steps',r.steps),('log',r.log),
   ('nudge',case when coalesce(r.supplements,r.steps,r.log,r.checkin) is not null or r.meals<>'{}' then time '10:00' end)
   union all select 'meal:'||e.key,e.value::time from jsonb_each_text(r.meals) e) k(kind,t)
  where (p_at at time zone z.tz)::time>=k.t and (p_at at time zone z.tz)::time<k.t+interval '30 minutes'
   and exists(select 1 from panda_private.push_subscriptions d where d.user_id=r.client_id and panda_private.session_live(d.session_id)))
 insert into panda_private.push_queue(user_id,event,ref,due_at)
 select d.client_id,'reminder',d.kind,least(d.at,now()) from due d where panda_private.reminder_left(d.client_id,d.kind,p_at) is not null
 on conflict (user_id,event,ref) do nothing;
 get diagnostics n=row_count;return n;
end $$;

-- As in 044, plus meals. Of reminders due at the same moment the check-in is looked at first, then the meals. The sender only
-- hears "meal", never which one.
create or replace function public.panda_push_take(p_limit integer default 20) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare q panda_private.push_queue; a public.panda_accounts; devices jsonb; target text; ttl integer; today date; rows jsonb:='[]';
begin
 for q in select * from panda_private.push_queue x where x.due_at<=now() and (x.claimed_at is null or x.claimed_at<now()-interval '2 minutes')
  order by x.due_at,case when x.event<>'reminder' or x.ref='checkin' then 0 when x.ref like 'meal:%' then 1 else 2 end,x.id
  limit least(greatest(coalesce(p_limit,20),1),100) for update skip locked loop
  select * into a from public.panda_accounts x where x.user_id=q.user_id and x.active and not x.must_change_password
   and (x.access_expires_on is null or now()<panda_private.access_ends_at(x.access_expires_on,coalesce(x.timezone,panda_private.default_timezone())));
  target:=null;ttl:=null;
  if a.user_id is not null and q.created_at>now()-interval '1 day' and q.attempts<5 then
   if q.event='reminder' then
    perform pg_advisory_xact_lock(8219044);
    if q.claimed_at is null then ttl:=panda_private.reminder_left(q.user_id,q.ref,now(),q.attempts>0); end if;
    if ttl is not null then
     today:=panda_private.client_today(q.user_id);
     target:=case when q.ref='checkin' then '#/checkins' when q.ref like 'meal:%' then '#/nutrition?meal='||panda_private.meal_open(q.user_id,substr(q.ref,6),
      (select r.meals from panda_private.reminder_settings r where r.client_id=q.user_id),panda_private.day_state(q.user_id,today,today)) else '#/today' end;
    end if;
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
  rows:=rows||(jsonb_build_object('id',q.id,'version',q.version,'event',q.event,'role',a.role,'ref',case when q.event='reminder' and q.ref like 'meal:%' then 'meal' else q.ref end,'url',target,'devices',devices)
   ||case when ttl is null then '{}'::jsonb else jsonb_build_object('ttl',ttl) end);
 end loop;
 return rows;
end $$;

-- 5. What the portal calls ----------------------------------------------------------------------------------
-- As in 044, plus meals: [{slot, usual, at (null: off), names: [{name, name_ar}]}], and ramadan: {from, until} or null.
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
  'ramadan',case when r.ramadan_until>today then jsonb_build_object('from',r.ramadan_from,'until',r.ramadan_until) end,
  'timezone',(select coalesce(a.timezone,panda_private.default_timezone()) from public.panda_accounts a where a.user_id=me),
  'times',(select coalesce(jsonb_object_agg(x.kind,left(x.t::text,5)),'{}') from (values ('supplements',r.supplements),('steps',r.steps),('log',r.log),('checkin',r.checkin)) x(kind,t) where x.kind=any(k)),
  'meals',(select coalesce(jsonb_agg(jsonb_build_object('slot',c.slot,'usual',left(c.usual::text,5),'at',left(c.at::text,5),'names',
    (select jsonb_agg(jsonb_build_object('name',n.name,'name_ar',n.name_ar) order by n.o) from (select x.name,x.name_ar,min(x.menu_no*100+x.place) o from panda_private.meal_slots(me) x where x.slot=c.slot group by 1,2) n)) order by c.usual,c.slot),'[]')
   from panda_private.meal_choices(me,r.meals) c where cardinality(k)>0));
end $$;
-- As in 044, plus meals: {slot: "HH:MM" (any minute from 07:00 to 21:30) or null}, what is not named stays; and
-- ramadan: {from, until} (the day reminders start again) or null.
create or replace function public.panda_reminders_save(p_changes jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare me uuid:=auth.uid(); today date; allowed text[]; x record; d date; e date; kept jsonb;
begin
 if not panda_private.ready() or not exists(select 1 from public.panda_accounts a where a.user_id=me and a.role='client') then
  raise exception 'Account unavailable. Sign in again.' using errcode='42501';
 end if;
 if jsonb_typeof(p_changes) is distinct from 'object' then raise exception 'Invalid reminder' using errcode='22023'; end if;
 today:=panda_private.client_today(me);allowed:=panda_private.reminder_kinds(me,today);
 for x in select c.key k,c.value v,c.value#>>'{}' s from jsonb_each(p_changes) c loop
  if x.k not in ('supplements','steps','log','checkin','resume_on','meals','ramadan') then raise exception 'Invalid reminder' using errcode='22023'; end if;
  if x.k='meals' then
   if jsonb_typeof(x.v)<>'object' then raise exception 'Invalid reminder' using errcode='22023'; end if;
   if exists(select 1 from jsonb_each(x.v) m where m.value<>'null'::jsonb and (jsonb_typeof(m.value)<>'string' or m.value#>>'{}' !~ '^((0[7-9]|1\d|20):[0-5]\d|21:([0-2]\d|30))$')) then
    raise exception 'Choose a time from 07:00 to 21:30.' using errcode='22023'; end if;
   if cardinality(allowed)=0 or exists(select 1 from jsonb_object_keys(x.v) m where not exists(select 1 from panda_private.meal_slots(me) y where y.slot=m)) then
    raise exception 'This reminder is not part of your plan.' using errcode='22023'; end if;
   continue;
  end if;
  continue when x.v='null'::jsonb;
  if x.k in ('resume_on','ramadan') then
   d:=null;e:=null;
   begin
    if x.k='resume_on' then if x.s ~ '^\d{4}-\d{2}-\d{2}$' then d:=x.s::date; end if;
    elsif x.v->>'from' ~ '^\d{4}-\d{2}-\d{2}$' and x.v->>'until' ~ '^\d{4}-\d{2}-\d{2}$' then d:=(x.v->>'until')::date;e:=(x.v->>'from')::date; end if;
   exception when others then d:=null;e:=null; end;
   if x.k='resume_on' and (d is null or d not between today+1 and today+366) then raise exception 'Choose a date from tomorrow up to a year from now.' using errcode='22023'; end if;
   -- The next Ramadan ends within 13 months; 40 days leave room for a few days around it.
   if x.k='ramadan' and (d is null or e is null or d not between today+1 and today+400 or d-e not between 1 and 40) then raise exception 'Check the two dates.' using errcode='22023'; end if;
  elsif x.s !~ '^(0[7-9]|1\d|2[01]):(00|30)$' then raise exception 'Choose a time from 07:00 to 21:30.' using errcode='22023';
  elsif not x.k=any(allowed) then raise exception 'This reminder is not part of your plan.' using errcode='22023'; end if;
 end loop;
 insert into panda_private.reminder_settings(client_id) values(me) on conflict (client_id) do nothing;
 select r.meals into kept from panda_private.reminder_settings r where r.client_id=me for update;
 -- What is stored is what the page showed: the choices for the plan as it is now, with the changes.
 if p_changes ? 'meals' then
  select coalesce(jsonb_object_agg(m.slot,to_char(m.at,'HH24:MI')),'{}') into kept from (
   select c.slot,case when p_changes->'meals' ? c.slot then (p_changes->'meals'->>c.slot)::time else c.at end at from panda_private.meal_choices(me,kept) c) m where m.at is not null;
 end if;
 update panda_private.reminder_settings r set
  supplements=case when p_changes ? 'supplements' then (p_changes->>'supplements')::time else r.supplements end,
  steps=case when p_changes ? 'steps' then (p_changes->>'steps')::time else r.steps end,
  log=case when p_changes ? 'log' then (p_changes->>'log')::time else r.log end,
  checkin=case when p_changes ? 'checkin' then (p_changes->>'checkin')::time else r.checkin end,
  resume_on=case when p_changes ? 'resume_on' then (p_changes->>'resume_on')::date else r.resume_on end,
  ramadan_from=case when p_changes ? 'ramadan' then (p_changes->'ramadan'->>'from')::date else r.ramadan_from end,
  ramadan_until=case when p_changes ? 'ramadan' then (p_changes->'ramadan'->>'until')::date else r.ramadan_until end,
  meals=kept,updated_at=now()
 where r.client_id=me;
 return public.panda_reminders();
end $$;

-- 6. Privileges ---------------------------------------------------------------------------------------------
revoke all on function panda_private.meal_time(text), panda_private.meal_slots(uuid), panda_private.meal_choices(uuid,jsonb), panda_private.meal_open(uuid,text,jsonb,jsonb),
 panda_private.reminder_left(uuid,text,timestamptz,boolean), panda_private.reminder_queue(timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.panda_reminders(), public.panda_reminders_save(jsonb) from public, anon;
grant execute on function public.panda_reminders(), public.panda_reminders_save(jsonb) to authenticated;
revoke all on function public.panda_push_take(integer) from public, anon, authenticated;
grant execute on function public.panda_push_take(integer) to service_role;
commit;
