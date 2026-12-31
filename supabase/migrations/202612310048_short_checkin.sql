-- TRAIN WITH PANDA · The weekly check-in in one short form (migration 048).
-- The portal already knows meals, supplements, steps, workouts and weight. From here the client adds only a weight, photos,
-- how they feel and a note:
--  1. panda_save() (PATCHED) accepts a second shape of a check-in, marked "form": 2. It holds feeling (1 to 5), a note, the
--     ids of the progress photos that belong to it and the id of the measurement with the weight. The weight and the photos
--     themselves are saved once, in the client's measurements and photos. The shape of 001 stays valid, word for word:
--     every earlier check-in stays as it is, and the older portal keeps working.
--  2. panda_checkin_week(client, day) gives the numbers of the 7 days up to that day and of the 7 days before them, worked
--     out from the daily log (043). They are never copied into the check-in. What nobody logged is absent, never 0.
-- A coach can answer a check-in of the new shape but not change what the client wrote.
-- Voice replies are planned for later: nothing here is for them. They will need their own table and bucket.
-- No record, table or privilege is changed. Safe to re-run. A re-run of 003 needs the migrations after it again, this one too.
begin;

-- 1. Preflight ----------------------------------------------------------------------------------
do $migration$
begin
 if to_regprocedure('panda_private.day_state(uuid,date,date)') is null or to_regprocedure('panda_private.client_today(uuid)') is null then
  raise exception 'Migration 043 (Today screen) is not installed; review migration 048';
 end if;
end $migration$;

-- 2. The new shape ------------------------------------------------------------------------------
-- Messages name the question, never the answer. Owner, week, date, status and coach_feedback are checked by panda_save().
create or replace function panda_private.validate_checkin(x jsonb, old jsonb) returns void
language plpgsql immutable set search_path='' as $$
declare coach_fields constant text[]:=array['status','coach_feedback','reviewed_at'];
begin
 if old is not null and (x-coach_fields) is distinct from (old-coach_fields) then raise exception 'What the client wrote cannot be changed'; end if;
 if (x-coach_fields-array['id','client_id','week','date','form','feeling','note','measurement_id','photos'])<>'{}'::jsonb then raise exception 'Invalid check-in'; end if;
 if not panda_private.valid_number(x->'feeling',1,5) or (x->>'feeling')::numeric<>trunc((x->>'feeling')::numeric) then raise exception 'Choose how you feel'; end if;
 if not coalesce(panda_private.valid_text(x->'note',6000),false) then raise exception 'Keep your note to 6,000 characters'; end if;
 if x ? 'measurement_id' and not coalesce(panda_private.valid_text(x->'measurement_id',100),false) then raise exception 'Invalid check-in'; end if;
 if jsonb_typeof(x->'photos') is distinct from 'array' then raise exception 'Invalid check-in'; end if;
 if jsonb_array_length(x->'photos')>12 or exists(select 1 from jsonb_array_elements(x->'photos') p where not coalesce(panda_private.valid_text(p,100),false)) then raise exception 'Choose up to 12 photos'; end if;
end $$;
revoke all on function panda_private.validate_checkin(jsonb,jsonb) from public,anon,authenticated;

-- 3. Patches of panda_save() --------------------------------------------------------------------
-- Each: skip when the marker is there (re-run); otherwise the anchor must occur exactly once.
do $migration$
declare def text; i int;
 markers constant text[]:=array['-- Panda short check-in: its own rules (048).','-- Panda short check-in: the numbers of the first form (048).'];
 origs constant text[]:=array[
  $o$   foreach f in array array['energy','sleep_quality','hunger','digestion','stress'] loop
    if jsonb_typeof(body->f) is distinct from 'number' or (body->>f)::numeric not between 1 and 5 or (body->>f)::numeric<>trunc((body->>f)::numeric) then raise exception 'Invalid check-in rating'; end if;
   end loop;
   if (body->>'weight')::numeric not between$o$,
  $o$   if not panda_private.valid_number(body->'weight',20,400) or not panda_private.valid_number(body->'sleep_hours',0,24) or not panda_private.valid_number(body->'adherence',0,100) or not panda_private.valid_number(body->'training_days',0,7) or (body->>'training_days')::numeric<>trunc((body->>'training_days')::numeric) then raise exception 'Invalid check-in values'; end if;$o$];
 repls constant text[]:=array[
  $r$   if old.id is not null and (old.data->'form') is distinct from (body->'form') then raise exception 'What the client wrote cannot be changed'; end if;
   if body->'form'='2'::jsonb then perform panda_private.validate_checkin(body,old.data); end if; -- Panda short check-in: its own rules (048).
   foreach f in array case when body->'form'='2'::jsonb then '{}'::text[] else array['energy','sleep_quality','hunger','digestion','stress'] end loop
    if jsonb_typeof(body->f) is distinct from 'number' or (body->>f)::numeric not between 1 and 5 or (body->>f)::numeric<>trunc((body->>f)::numeric) then raise exception 'Invalid check-in rating'; end if;
   end loop;
   if (body->>'weight')::numeric not between$r$,
  $r$   -- Panda short check-in: the numbers of the first form (048).
   if body->'form' is distinct from '2'::jsonb and (not panda_private.valid_number(body->'weight',20,400) or not panda_private.valid_number(body->'sleep_hours',0,24) or not panda_private.valid_number(body->'adherence',0,100) or not panda_private.valid_number(body->'training_days',0,7) or (body->>'training_days')::numeric<>trunc((body->>'training_days')::numeric)) then raise exception 'Invalid check-in values'; end if;$r$];
begin
 select replace(pg_get_functiondef('public.panda_save(jsonb,text)'::regprocedure),E'\r\n',E'\n') into def;
 for i in 1..array_length(origs,1) loop
  if position(markers[i] in def)=0 then
   if (length(def)-length(replace(def,origs[i],'')))/length(origs[i])<>1 then raise exception 'Unexpected panda_save() source (%); review migration 048',i; end if;
   def:=replace(def,origs[i],repls[i]);
  end if;
 end loop;
 execute def;
end $migration$;

-- 4. The numbers of a week ----------------------------------------------------------------------
-- {from, to, meals {done, answered, planned, days}, supplements {taken, planned, days}, steps {average, days, target},
--  workouts {done, planned}}. An area is absent when no plan or target asked for it and nothing was logged.
--  meals: done (followed or swapped) of the meals the client answered; planned are all meals of these days.
--  supplements: of what was planned on the days on which at least one was ticked. steps: the days with steps.
--  days: on how many days something was logged. 0 means "Not logged", not 0%.
create or replace function panda_private.checkin_numbers(p_client uuid, p_from date, p_to date, p_today date, p_start date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare d date; s jsonb; plan jsonb; busy boolean; done integer; asked integer; seen integer; out jsonb;
 m_plan integer:=0; m_seen integer:=0; m_done integer:=0; m_days integer:=0; p_any boolean:=false; p_plan integer:=0; p_done integer:=0; p_days integer:=0;
 s_any boolean:=false; s_sum numeric:=0; s_days integer:=0; s_target numeric; w_plan integer:=0; w_done integer:=0;
begin
 for d in select g::date from generate_series(p_from,p_to,interval '1 day') g loop
  s:=panda_private.day_state(p_client,d,p_today);
  continue when d<p_start and not (s->>'logged')::boolean;   -- before the client's first day
  plan:=s->'plan';busy:=(s->>'busy')::boolean;
  if plan ? 'meals' then
   select count(*),count(*) filter (where s->'meals'->>k in ('followed','swapped','missed')),count(*) filter (where s->'meals'->>k in ('followed','swapped')) into asked,seen,done from jsonb_array_elements_text(plan->'meals') k;
   if busy then asked:=greatest(seen,least(asked,coalesce((plan->'busy'->>'meals')::integer,asked))); end if;
   m_plan:=m_plan+asked;m_seen:=m_seen+seen;m_done:=m_done+done;m_days:=m_days+(seen>0)::integer;
  end if;
  if plan ? 'supplements' then
   -- As in the score: a Busy Day without training does not ask for the supplements around it.
   select count(*),count(*) filter (where s->'supplements' ? (x->>'k')) into asked,done from jsonb_array_elements(plan->'supplements') x
    where not (busy and plan ? 'workout' and not coalesce((plan->'busy'->>'workout')::boolean,false) and x->>'slot' in ('pre_workout','post_workout'));
   p_any:=true;if done>0 then p_plan:=p_plan+asked;p_done:=p_done+done;p_days:=p_days+1; end if;
  end if;
  if plan ? 'steps' then s_any:=true;s_target:=(plan->>'steps')::numeric; end if;
  if (s->>'workout')::boolean then w_done:=w_done+1;w_plan:=w_plan+1;
  elsif plan ? 'workout' and not (busy and not coalesce((plan->'busy'->>'workout')::boolean,false)) then w_plan:=w_plan+1; end if;
  if (s->>'steps')::numeric>0 then
   s_any:=true;
   -- Today is not over: its steps count once the target is reached, or when there is nothing else.
   if d>=p_today and s_days>0 and (s->>'steps')::numeric<coalesce(s_target,0) then continue; end if;
   s_sum:=s_sum+(s->>'steps')::numeric;s_days:=s_days+1;
  end if;
 end loop;
 out:=jsonb_build_object('from',p_from,'to',p_to);
 if m_plan>0 then out:=out||jsonb_build_object('meals',jsonb_build_object('done',m_done,'answered',m_seen,'planned',m_plan,'days',m_days)); end if;
 if p_any then out:=out||jsonb_build_object('supplements',jsonb_build_object('taken',p_done,'planned',p_plan,'days',p_days)); end if;
 if s_any then out:=out||jsonb_build_object('steps',jsonb_build_object('average',case when s_days>0 then round(s_sum/s_days) end,'days',s_days,'target',s_target)); end if;
 if w_plan>0 then out:=out||jsonb_build_object('workouts',jsonb_build_object('done',w_done,'planned',w_plan)); end if;
 return out;
end $$;
revoke all on function panda_private.checkin_numbers(uuid,date,date,date,date) from public,anon,authenticated;

-- The client asks for themselves, the coach for any client. p_day: the last of the 7 days, today when left out.
create or replace function public.panda_checkin_week(p_client uuid default null, p_day date default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare who uuid:=coalesce(p_client,auth.uid()); today date; d date; start date; c jsonb;
begin
 if not panda_private.ready() or (not panda_private.coach() and (who is distinct from auth.uid() or not panda_private.feature('checkins'))) then
  raise exception 'Access denied' using errcode='42501';
 end if;
 select r.data into c from public.panda_records r where r.kind='clients' and r.id=who::text;
 if c is null then raise exception 'Client not found' using errcode='P0002'; end if;
 today:=panda_private.client_today(who);d:=coalesce(p_day,today);
 -- A check-in sent just before the client's time zone changed can carry tomorrow's date.
 if d>today+1 or d<date '2000-01-01' then raise exception 'Choose today or an earlier date.' using errcode='22023'; end if;
 start:=case when coalesce(c->>'start_date','') ~ '^\d{4}-\d{2}-\d{2}$' then (c->>'start_date')::date else date '2000-01-01' end;
 return jsonb_build_object('client_id',who,'day',d,'this',panda_private.checkin_numbers(who,d-6,d,today,start),'last',panda_private.checkin_numbers(who,d-13,d-7,today,start));
end $$;
revoke all on function public.panda_checkin_week(uuid,date) from public,anon;
grant execute on function public.panda_checkin_week(uuid,date) to authenticated;

-- 5. Post-check ---------------------------------------------------------------------------------
do $migration$
declare def text; p text;
begin
 select pg_get_functiondef('public.panda_save(jsonb,text)'::regprocedure) into def;
 foreach p in array array['-- Panda short check-in: its own rules (048).','-- Panda short check-in: the numbers of the first form (048).','Submitted check-ins are read-only',
  'Coach review fields are protected','A check-in already exists for this week','Invalid check-in rating','Invalid check-in week or status'] loop
  if (length(def)-length(replace(def,p,'')))/length(p)<>1 then raise exception 'panda_save() check failed after migration 048 (%)',p; end if;
 end loop;
end $migration$;
commit;
