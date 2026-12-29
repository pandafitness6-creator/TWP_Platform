-- TRAIN WITH PANDA · Today screen: a client logs the day on Home, and the database works out the daily score.
--
-- One number, one place. Steps and water stay where they were: the client's one activity record per date (panda_records,
-- kind 'activity'), also changed on the Activity and Nutrition pages. Targets stay where the coach sets them: steps on the
-- client, water and meals in the nutrition plan, supplements in the supplement plan, sessions in the training plan. New:
--   panda_days               one row per client and day: supplements taken, meal answers, workout done, Busy Day, and the
--                            score. plan holds what counted that day (ids and targets, no names), so a plan that changes
--                            later does not change a day that is over.
--   panda_private.day_taps   the ids of taps already saved, for 7 days. The portal sends a tap again when it got no answer;
--                            its id makes sure it counts once.
-- Two new optional fields for the coach: slot on a supplement (when to take it) and busy_day on the client (Busy Day targets).
-- No existing row is changed.
--
-- Score: the average of the areas that count that day, each from 0 to 1, as a whole percentage rounded down.
--   supplements  taken / planned        meals    (followed + swapped) / planned       workout  done or not
--   steps        steps / target, at most 1            water    litres / target, at most 1
-- An area counts only if the package includes it and a plan or target asks for it that day. Nothing counts: no score.
-- Busy Day: smaller targets, at most 2 a week (Monday to Sunday). Streak: days in a row with 80 or more; a day on which
-- nothing counts is skipped, and today never breaks it.
-- A client changes today and yesterday, in their own time zone (022). Nobody writes to the tables directly: changes go
-- through panda_today_save(). "Delete client and all data" (035) removes both: every row hangs on panda_accounts.
-- src/js/25-today.js works the same score out while a tap is on its way; tests/today.cjs checks that both agree.
--
-- Stops with "review migration 043", changing nothing, if 010 or 022 is missing. Safe to re-run.
begin;

do $migration$
begin
 if to_regprocedure('panda_private.local_today(text,timestamptz)') is null or to_regprocedure('panda_private.validate_activity(jsonb)') is null then
  raise exception 'Migrations 010 and 022 are not installed; review migration 043';
 end if;
end $migration$;

-- 1. Tables -------------------------------------------------------------------------------------------------
create table if not exists public.panda_days(
 client_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 day date not null,
 busy boolean not null default false,
 variant text check (length(variant)<=100),                                   -- the day menu the client chose; null: automatic
 supplements jsonb not null default '{}' check (jsonb_typeof(supplements)='object'),   -- {key: true}
 meals jsonb not null default '{}' check (jsonb_typeof(meals)='object'),               -- {key: followed|swapped|missed}; no key: not logged
 workout boolean not null default false,
 plan jsonb not null default '{}' check (jsonb_typeof(plan)='object'),
 score smallint check (score between 0 and 100),                              -- null: nothing counted that day
 updated_at timestamptz not null default now(),
 primary key (client_id,day)
);
create table if not exists panda_private.day_taps(
 client_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 id uuid not null,
 at timestamptz not null default now(),
 primary key (client_id,id)
);
alter table public.panda_days enable row level security;
alter table panda_private.day_taps enable row level security;
revoke all on public.panda_days from public, anon, authenticated;
revoke all on panda_private.day_taps from public, anon, authenticated, service_role;
grant select on public.panda_days to authenticated;
grant all on public.panda_days to service_role;
drop policy if exists days_read on public.panda_days;
create policy days_read on public.panda_days for select to authenticated
 using ((client_id=(select auth.uid()) and (select panda_private.ready())) or (select panda_private.coach()));

-- 2. What counts on a day -------------------------------------------------------------------------------------
create or replace function panda_private.client_today(p_client uuid) returns date
language sql stable security definer set search_path='' as $$
 select panda_private.local_today(coalesce((select a.timezone from public.panda_accounts a where a.user_id=p_client),panda_private.default_timezone()))
$$;
-- When a supplement is taken: the coach's choice, else read from the name and timing the plan already has.
-- as_needed ("only on days…", "optional") is never asked for and never counts.
create or replace function panda_private.day_slot(x jsonb) returns text
language sql immutable set search_path='' as $$
 select case when x->>'slot' in ('morning','pre_workout','post_workout','evening','as_needed') then x->>'slot'
  when t ~ '\m(if needed|as needed|when needed|optional|only on|on selected|on days)\M' then 'as_needed'
  when t ~ '\mpre[- ]?workout\M|\mbefore (your |the |each )?(training|workout|session|gym)\M' then 'pre_workout'
  when t ~ '\mpost[- ]?workout\M|\mafter (your |the |each )?(training|workout|session|gym)\M' then 'post_workout'
  when t ~ '\m(evening|night|bed|bedtime|dinner)\M' then 'evening' else 'morning' end
 from (select lower(coalesce(x->>'name','')||' '||coalesce(x->>'timing','')) t) s
$$;
-- The keys of a list of meals or supplements, in order: the id, else the name; a repeated one gets #2, #3…
create or replace function panda_private.day_keys(p_list jsonb) returns table(ord bigint, k text, x jsonb)
language sql immutable set search_path='' as $$
 select s.ord,s.k||case when s.n>1 then '#'||s.n else '' end,s.x from (
  select i.ord,i.x,i.k,row_number() over (partition by i.k order by i.ord) n from (
   select e.ord,e.x,left(coalesce(nullif(e.x->>'id',''),'n:'||coalesce(e.x->>'name','')),100) k
   from jsonb_array_elements(case when jsonb_typeof(p_list)='array' then p_list else '[]'::jsonb end) with ordinality e(x,ord)) i) s order by s.ord
$$;
create or replace function panda_private.day_plan(p_client uuid, p_day date, p_variant text default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c jsonb; f jsonb; p jsonb; v jsonb; b jsonb; list jsonb; ids jsonb; plan jsonb:='{}'; busy jsonb:='{}'; target numeric; n integer; scheduled boolean:=false; training boolean:=false;
 names constant text[]:=array['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
begin
 select r.data into c from public.panda_records r where r.kind='clients' and r.id=p_client::text;
 if c is null then return plan; end if;
 select r.data->'features' into f from public.panda_records r where r.kind='packages' and r.id=c->>'package_id';
 f:=coalesce(f,'[]'::jsonb);
 b:=case when jsonb_typeof(c->'busy_day')='object' then c->'busy_day' else '{}'::jsonb end;

 -- Today's session. A plan without weekdays plans no particular day.
 if f ? 'training' then
  select r.data into p from public.panda_records r where r.kind='programs' and r.id=c->>'program_id' and r.data->>'status'='published' and coalesce(r.data->>'plan_type','')<>'cardio';
  if jsonb_typeof(p->'sessions')='array' then
   select coalesce(bool_or(lower(btrim(s.x->>'day'))=any(names)),false),
    jsonb_agg(coalesce(s.x->>'id','') order by s.ord) filter (where lower(btrim(s.x->>'day'))=names[extract(isodow from p_day)::integer])
    into scheduled,ids from jsonb_array_elements(p->'sessions') with ordinality s(x,ord);
   if ids is not null and not (coalesce(c->>'start_date','') ~ '^\d{4}-\d{2}-\d{2}$' and p_day::text<c->>'start_date') then
    training:=true;plan:=plan||jsonb_build_object('workout',ids);
    busy:=busy||jsonb_build_object('workout',coalesce(b->'workout'='true'::jsonb,false));
   end if;
  end if;
 end if;

 if f ? 'activity' and panda_private.valid_number(c->'steps_target',1,100000) then
  target:=(c->>'steps_target')::numeric;plan:=plan||jsonb_build_object('steps',target);
  busy:=busy||jsonb_build_object('steps',least(target,case when panda_private.valid_number(b->'steps',0,100000) then (b->>'steps')::numeric else ceil(target/1000)*500 end));
 end if;

 if f ? 'nutrition' then
  select r.data into p from public.panda_records r where r.kind='nutrition_plans' and r.id=c->>'nutrition_id' and r.data->>'status'='published';
  if panda_private.valid_number(p->'targets'->'water',0.1,15) then
   target:=(p->'targets'->>'water')::numeric;plan:=plan||jsonb_build_object('water',target);
   busy:=busy||jsonb_build_object('water',trim_scale(least(target,case when panda_private.valid_number(b->'water',0,15) then (b->>'water')::numeric else ceil(target)/2 end)));
  end if;
  if jsonb_typeof(p->'variants')='array' and jsonb_array_length(p->'variants')>0 then
   select jsonb_agg(k order by ord) into list from panda_private.day_keys(p->'variants');
   -- The client's choice, else the training or rest day menu, else the first.
   select jsonb_build_object('k',d.k,'meals',d.x->'meals') into v from panda_private.day_keys(p->'variants') d
    order by (d.k is not distinct from p_variant) desc,
     (scheduled and lower(coalesce(d.x->>'id','')||' '||coalesce(d.x->>'name','')) ~ case when training then '\m(training|workout)' else '\m(rest|recovery)' end) desc, d.ord limit 1;
   select jsonb_agg(k order by ord),count(*) into ids,n from panda_private.day_keys(v->'meals');
   if n>0 then
    plan:=plan||jsonb_build_object('meals',ids,'variant',v->'k','variants',list);
    busy:=busy||jsonb_build_object('meals',least(n,case when panda_private.valid_number(b->'meals',0,12) then floor((b->>'meals')::numeric) else ceil(n/2.0) end));
   end if;
  end if;
 end if;

 -- Pre- and post-workout supplements belong to training days, unless no training days are known.
 if f ? 'supplements' then
  select jsonb_agg(jsonb_build_object('k',s.k,'slot',s.slot) order by array_position(array['morning','pre_workout','post_workout','evening'],s.slot),s.ord) into ids
  from (select d.k,d.ord,panda_private.day_slot(d.x) slot,d.x from public.panda_records r cross join lateral panda_private.day_keys(r.data->'items') d where r.kind='supplements' and r.id=p_client::text) s
  where s.slot<>'as_needed' and coalesce(s.x->>'status','active')<>'paused'
   and (coalesce(s.x->>'start_date','')='' or s.x->>'start_date'<=p_day::text) and (coalesce(s.x->>'end_date','')='' or s.x->>'end_date'>=p_day::text)
   and (training or not scheduled or s.slot not in ('pre_workout','post_workout'));
  if ids is not null then plan:=plan||jsonb_build_object('supplements',ids); end if;
 end if;
 return case when plan='{}'::jsonb then plan else plan||jsonb_build_object('busy',busy) end;
end $$;

-- 3. The score --------------------------------------------------------------------------------------------------
create or replace function panda_private.day_score(plan jsonb, busy boolean, supplements jsonb, meals jsonb, workout boolean, steps numeric, water numeric) returns smallint
language plpgsql immutable set search_path='' as $$
declare total numeric:=0; areas integer:=0; need numeric; have numeric; targets jsonb:=case when busy then plan||coalesce(plan->'busy','{}'::jsonb) else plan end;
 train boolean:=plan ? 'workout' and (not busy or coalesce((plan->'busy'->>'workout')::boolean,false));
begin
 if not coalesce(plan,'{}'::jsonb) ?| array['workout','steps','water','meals','supplements'] then return null; end if;
 if plan ? 'supplements' then
  -- A Busy Day without training does not ask for the supplements around it.
  select count(*),count(*) filter (where supplements ? (s->>'k')) into need,have from jsonb_array_elements(plan->'supplements') s
   where not (busy and plan ? 'workout' and not train and s->>'slot' in ('pre_workout','post_workout'));
  if need>0 then areas:=areas+1;total:=total+have/need; end if;
 end if;
 if plan ? 'meals' then
  need:=case when busy then (targets->>'meals')::numeric else jsonb_array_length(plan->'meals') end;
  select count(*) into have from jsonb_array_elements_text(plan->'meals') m where meals->>m in ('followed','swapped');
  if need>0 then areas:=areas+1;total:=total+least(1,have/need); end if;
 end if;
 if plan ? 'steps' and (targets->>'steps')::numeric>0 then areas:=areas+1;total:=total+least(1,coalesce(steps,0)/(targets->>'steps')::numeric); end if;
 if plan ? 'water' and (targets->>'water')::numeric>0 then areas:=areas+1;total:=total+least(1,coalesce(water,0)/(targets->>'water')::numeric); end if;
 if train then areas:=areas+1;total:=total+case when workout then 1 else 0 end; end if;
 -- Only a Busy Day on which the coach asks for nothing gets here without an area.
 if areas=0 then return 100; end if;
 return floor(round(100*total/areas,6));
end $$;

-- One day as the portal shows it. Today always follows the current plan; a day that is over keeps the plan it had.
create or replace function panda_private.day_state(p_client uuid, p_day date, p_today date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare d public.panda_days; a jsonb; plan jsonb; steps numeric; water numeric;
begin
 select * into d from public.panda_days x where x.client_id=p_client and x.day=p_day;
 select r.data into a from public.panda_records r where r.kind='activity' and r.owner_id=p_client and r.data->>'date'=p_day::text limit 1;
 if panda_private.valid_number(a->'steps',0,100000) then steps:=(a->>'steps')::numeric; end if;
 if panda_private.valid_number(a->'water',0,15) then water:=(a->>'water')::numeric; end if;
 plan:=case when d.client_id is null or p_day>=p_today then panda_private.day_plan(p_client,p_day,d.variant) else d.plan end;
 return jsonb_build_object('day',p_day,'plan',plan,'busy',coalesce(d.busy,false),'supplements',coalesce(d.supplements,'{}'),'meals',coalesce(d.meals,'{}'),
  'workout',coalesce(d.workout,false),'steps',steps,'water',water,
  'score',panda_private.day_score(plan,coalesce(d.busy,false),coalesce(d.supplements,'{}'),coalesce(d.meals,'{}'),coalesce(d.workout,false),steps,water),
  'logged',coalesce(d.supplements<>'{}' or d.meals<>'{}' or d.workout,false) or coalesce(steps,0)>0 or coalesce(water,0)>0,
  'busy_left',greatest(0,2-(select count(*) from public.panda_days o where o.client_id=p_client and o.busy and o.day<>p_day
    and o.day between date_trunc('week',p_day)::date and date_trunc('week',p_day)::date+6)));
end $$;
-- Saves the score (and what counted) of today or yesterday. A day nobody logged gets no row: "not logged" stays visible.
create or replace function panda_private.day_refresh(p_client uuid, p_day date) returns void
language plpgsql volatile security definer set search_path='' as $$
declare s jsonb; today date;
begin
 -- While a client is being deleted the account is already gone: nothing to keep.
 if not exists(select 1 from public.panda_accounts a where a.user_id=p_client and a.role='client') then return; end if;
 today:=panda_private.client_today(p_client);
 if p_day is null or p_day not between today-1 and today then return; end if;
 s:=panda_private.day_state(p_client,p_day,today);
 if not (s->>'logged')::boolean and not exists(select 1 from public.panda_days d where d.client_id=p_client and d.day=p_day) then return; end if;
 insert into public.panda_days as d(client_id,day,plan,score) values(p_client,p_day,s->'plan',(s->>'score')::smallint)
 on conflict (client_id,day) do update set plan=excluded.plan,score=excluded.score,updated_at=now();
end $$;
-- Steps and water entered on the Activity or Nutrition page count too. A problem here never stops that save.
create or replace function panda_private.day_activity() returns trigger
language plpgsql volatile security definer set search_path='' as $$
declare x text;
begin
 begin
  foreach x in array array[case when tg_op<>'DELETE' then new.data->>'date' end,case when tg_op<>'INSERT' then old.data->>'date' end] loop
   if x ~ '^\d{4}-\d{2}-\d{2}$' then perform panda_private.day_refresh(case when tg_op='DELETE' then old.owner_id else new.owner_id end,x::date); end if;
  end loop;
 exception when others then raise warning 'The daily score was not refreshed: %',sqlstate; end;
 return null;
end $$;
drop trigger if exists panda_day_activity on public.panda_records;
create trigger panda_day_activity after insert or update on public.panda_records
for each row when (new.kind='activity') execute function panda_private.day_activity();
drop trigger if exists panda_day_activity_removed on public.panda_records;
create trigger panda_day_activity_removed after delete on public.panda_records
for each row when (old.kind='activity') execute function panda_private.day_activity();

create or replace function panda_private.day_streak(p_client uuid, p_today date, p_score integer) returns integer
language plpgsql stable security definer set search_path='' as $$
declare n integer:=case when p_score>=80 then 1 else 0 end; d date:=p_today; s smallint; quiet integer:=0;
begin
 while n<3650 and quiet<14 loop
  d:=d-1;select x.score into s from public.panda_days x where x.client_id=p_client and x.day=d;
  if s>=80 then n:=n+1;quiet:=0;
  -- Nothing counted that day: skipped, not broken.
  elsif s is null and (found or panda_private.day_plan(p_client,d)='{}'::jsonb) then quiet:=quiet+1;
  else exit; end if;
 end loop;
 return n;
end $$;
create or replace function panda_private.day_answer(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare today date:=panda_private.client_today(p_client); s jsonb:=panda_private.day_state(p_client,today,today);
begin
 return jsonb_build_object('client_id',p_client,'today',s,'yesterday',panda_private.day_state(p_client,today-1,today),
  'streak',panda_private.day_streak(p_client,today,(s->>'score')::integer));
end $$;

-- 4. What the portal calls ---------------------------------------------------------------------------------------
create or replace function public.panda_today(p_client uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare who uuid:=coalesce(p_client,auth.uid());
begin
 if not panda_private.ready() then raise exception 'Account unavailable. Sign in again.' using errcode='42501'; end if;
 if not (who=auth.uid() or panda_private.coach()) or not exists(select 1 from public.panda_accounts a where a.user_id=who and a.role='client') then
  raise exception 'This day is not available.' using errcode='42501';
 end if;
 return panda_private.day_answer(who);
end $$;

-- p_taps: [{id, day, item, key, value}], in the order they were made. item:
--   supplement  key, value true|false        meal  key, value followed|swapped|missed|null       workout, busy  value true|false
--   variant     value: the day menu          steps, water  value: the exact number or null       steps_add, water_add  value: more (or less, for undo)
-- Answers panda_today() plus activity (the changed steps and water records) and refused: [{id, reason}], reason
-- closed (not today or yesterday), plan (no longer in the plan), busy_limit or value. A refused tap stops no other.
create or replace function public.panda_today_save(p_taps jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare me uuid:=auth.uid(); today date; x jsonb; v jsonb; d date; why text; item text; k text; plan jsonb; amount numeric; row_ public.panda_records; body jsonb;
 refused jsonb:='[]'; days date[]:='{}'; changed jsonb;
begin
 if not panda_private.ready() then raise exception 'Account unavailable. Sign in again.' using errcode='42501'; end if;
 if not exists(select 1 from public.panda_accounts a where a.user_id=me and a.role='client') then raise exception 'Only the client can log their day.' using errcode='42501'; end if;
 if jsonb_typeof(p_taps) is distinct from 'array' or jsonb_array_length(p_taps) not between 1 and 200 then raise exception 'Invalid taps' using errcode='22023'; end if;
 -- The lock panda_save takes, so there is never a second activity record for a date; then one save at a time per client.
 if exists(select 1 from jsonb_array_elements(p_taps) t where t->>'item' in ('steps','steps_add','water','water_add')) then perform pg_advisory_xact_lock(8219034); end if;
 perform pg_advisory_xact_lock(8219043,hashtext(me::text));
 delete from panda_private.day_taps t where t.client_id=me and t.at<now()-interval '7 days';
 today:=panda_private.client_today(me);
 for x in select value from jsonb_array_elements(p_taps) loop
  if coalesce(x->>'id','') !~ '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$' then raise exception 'Invalid taps' using errcode='22023'; end if;
  continue when exists(select 1 from panda_private.day_taps t where t.client_id=me and t.id=(x->>'id')::uuid);
  why:=null;item:=x->>'item';k:=x->>'key';v:=coalesce(x->'value','null'::jsonb);d:=null;
  if x->>'day'=today::text then d:=today; elsif x->>'day'=(today-1)::text then d:=today-1; end if;
  if d is null then why:='closed';
  else
   plan:=panda_private.day_state(me,d,today)->'plan';
   if item in ('steps','steps_add','water','water_add') then
    if not plan ? split_part(item,'_',1) then why:='plan';
    elsif not (panda_private.valid_number(v,-100000,100000) or (item in ('steps','water') and v='null'::jsonb)) then why:='value';
    else
     item:=split_part(item,'_',1);select * into row_ from public.panda_records r where r.kind='activity' and r.owner_id=me and r.data->>'date'=d::text for update;
     amount:=case when v='null'::jsonb then null else (v#>>'{}')::numeric end;
     if x->>'item' like '%\_add' then amount:=amount+case when panda_private.valid_number(row_.data->item,0,100000) then (row_.data->>item)::numeric else 0 end; end if;
     amount:=case item when 'steps' then least(100000,greatest(0,round(amount))) else trim_scale(least(15,greatest(0,round(coalesce(amount,0),2)))) end;
     if row_.id is null then
      body:=jsonb_build_object('id','activity_'||gen_random_uuid(),'client_id',me,'date',d,'water',0,'steps',null,'cardio',null,'sleep',null,'habits','{}'::jsonb,'notes','')||jsonb_build_object(item,amount);
      insert into public.panda_records(kind,id,owner_id,data) values('activity',body->>'id',me,body);
     else update public.panda_records r set data=r.data||jsonb_build_object(item,amount),revision=r.revision+1,updated_at=now() where r.kind='activity' and r.id=row_.id;
     end if;
    end if;
   else
    if item='supplement' then
     if jsonb_typeof(v) is distinct from 'boolean' then why:='value';
     elsif not exists(select 1 from jsonb_array_elements(coalesce(plan->'supplements','[]')) s where s->>'k'=k) then why:='plan'; end if;
    elsif item='meal' then
     if v not in ('"followed"','"swapped"','"missed"','null') then why:='value';
     elsif not coalesce(plan->'meals','[]') ? coalesce(k,'') then why:='plan'; end if;
    elsif item='variant' then
     if not coalesce(plan->'variants','[]') ? coalesce(v#>>'{}','') then why:='plan'; end if;
    elsif item='workout' then
     if jsonb_typeof(v) is distinct from 'boolean' then why:='value'; elsif not plan ? 'workout' then why:='plan'; end if;
    elsif item='busy' then
     if jsonb_typeof(v) is distinct from 'boolean' then why:='value'; elsif not plan ? 'busy' then why:='plan';
     elsif v='true'::jsonb and (panda_private.day_state(me,d,today)->>'busy_left')::integer<1 then why:='busy_limit'; end if;
    else why:='value';
    end if;
    if why is null then
     insert into public.panda_days(client_id,day,plan) values(me,d,plan) on conflict (client_id,day) do nothing;
     update public.panda_days p set
      supplements=case when item<>'supplement' then p.supplements when v='true'::jsonb then p.supplements||jsonb_build_object(k,true) else p.supplements-k end,
      meals=case when item<>'meal' then p.meals when v='null'::jsonb then p.meals-k else p.meals||jsonb_build_object(k,v) end,
      workout=case when item='workout' then v='true'::jsonb else p.workout end,
      busy=case when item='busy' then v='true'::jsonb else p.busy end,
      variant=case when item='variant' then v#>>'{}' else p.variant end,
      -- Another menu for yesterday: its meals come from the plan as it is now, everything else stays.
      plan=case when item='variant' and d<today then p.plan||coalesce((select jsonb_object_agg(e.key,e.value) from jsonb_each(panda_private.day_plan(me,d,v#>>'{}')) e where e.key in ('meals','variant','variants')),'{}')
       ||jsonb_build_object('busy',coalesce(p.plan->'busy','{}')||coalesce(jsonb_build_object('meals',panda_private.day_plan(me,d,v#>>'{}')->'busy'->'meals'),'{}')) else p.plan end
     where p.client_id=me and p.day=d;
    end if;
   end if;
  end if;
  if why is null then insert into panda_private.day_taps(client_id,id) values(me,(x->>'id')::uuid);days:=days||d;
  else refused:=refused||jsonb_build_object('id',x->>'id','reason',why); end if;
 end loop;
 for d in select distinct unnest(days) loop perform panda_private.day_refresh(me,d); end loop;
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'revision',r.revision,'data',r.data)),'[]') into changed
  from public.panda_records r where r.kind='activity' and r.owner_id=me and r.data->>'date'=any(select unnest(days)::text);
 return panda_private.day_answer(me)||jsonb_build_object('refused',refused,'activity',changed);
end $$;

-- 5. Privileges ----------------------------------------------------------------------------------------------------
revoke all on function panda_private.client_today(uuid), panda_private.day_slot(jsonb), panda_private.day_keys(jsonb), panda_private.day_plan(uuid,date,text),
 panda_private.day_score(jsonb,boolean,jsonb,jsonb,boolean,numeric,numeric), panda_private.day_state(uuid,date,date), panda_private.day_refresh(uuid,date),
 panda_private.day_activity(), panda_private.day_streak(uuid,date,integer), panda_private.day_answer(uuid) from public, anon, authenticated, service_role;
revoke all on function public.panda_today(uuid), public.panda_today_save(jsonb) from public, anon;
grant execute on function public.panda_today(uuid), public.panda_today_save(jsonb) to authenticated;
commit;
