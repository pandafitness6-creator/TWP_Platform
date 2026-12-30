-- TRAIN WITH PANDA · The intake keeps the client's own answers about themselves (migration 046).
-- Until now the first step of the intake wrote name, sex, age, height, weight and goal straight onto the client's
-- profile, over whatever the coach had entered. From here the intake holds them itself (client_intake.personal), and:
--  1. validate_client_intake() (PATCHED) accepts "personal" in two shapes: the two measurements of 023, or those two plus
--     the six answers. A half-filled set is refused. The older portal keeps working: it sends the first shape.
--  2. guard_client_intake() (PATCHED) builds submitted_profile from the answers when the intake holds them, else from the
--     profile as before. The coach's browser compares it with the profile and the coach chooses.
-- The portal copies an answer into a profile field only when that field is empty, in the same save as the submission.
-- 026 stays: an intake is not accepted while age, height or weight is missing on the profile.
-- No record is changed, no table, trigger or privilege of an existing function. Safe to re-run. A re-run of 023 needs
-- 025, 026, 032 and this one again, in that order.
begin;

-- 1. Preflight ----------------------------------------------------------------------------------
do $migration$
declare def text; p text;
begin
 if to_regprocedure('panda_private.intake_consent_record(jsonb,jsonb,boolean)') is null then
  raise exception 'Migration 032 (intake consent record) is not installed; review migration 046';
 end if;
 select pg_get_functiondef('panda_private.validate_client_intake(jsonb,boolean)'::regprocedure) into def;
 if position('-- Panda intake consent record (032).' in def)=0 then
  raise exception 'validate_client_intake() lacks the 032 patch (re-run 025, 026 and 032 after any re-run of 023); review migration 046';
 end if;
 select pg_get_functiondef('panda_private.guard_client_intake()'::regprocedure) into def;
 foreach p in array array['-- Panda client intake: coach may change the status only (025).','-- Panda website signup: measurements are required to submit the intake (026).','-- Panda intake consent record (032).'] loop
  if position(p in def)=0 then raise exception 'guard_client_intake() is missing an earlier patch (%); review migration 046',p; end if;
 end loop;
end $migration$;

-- 2. The six answers ----------------------------------------------------------------------------
-- Messages name the question, never the answer.
create or replace function panda_private.validate_intake_personal(x jsonb, submitting boolean) returns void
language plpgsql immutable set search_path='' as $$
begin
 if panda_private.intake_shape(x,array['neck_cm','waist_cm']) then return; end if;
 if not panda_private.intake_shape(x,array['neck_cm','waist_cm','name','sex','age','height','weight','goal']) then raise exception 'Invalid personal details'; end if;
 if not coalesce(panda_private.valid_text(x->'name',80),false) or length(trim(x->>'name'))=0 then raise exception 'Enter your full name (up to 80 characters)'; end if;
 if jsonb_typeof(x->'sex') is distinct from 'string' or x->>'sex' not in ('Male','Female','Not specified') then raise exception 'Choose your gender'; end if;
 if not panda_private.intake_number(x->'age',16,100,1,true) then raise exception 'Enter your age as a whole number from 16 to 100'; end if;
 if not panda_private.intake_number(x->'height',100,250,0.1,true) then raise exception 'Enter a height of 100–250 cm'; end if;
 if not panda_private.intake_number(x->'weight',20,400,0.1,true) then raise exception 'Enter a weight of 20–400 kg'; end if;
 if not coalesce(panda_private.valid_text(x->'goal',500),false) then raise exception 'Keep your training goals to 500 characters'; end if;
 if coalesce(submitting,false) and length(trim(x->>'goal'))=0 then raise exception 'Enter your training goals'; end if;
end $$;

-- What the client said about themselves at submission: their answers, or the profile for an intake without them.
create or replace function panda_private.intake_snapshot(profile jsonb, personal jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_object_agg(k,coalesce(case when jsonb_typeof(personal)='object' and personal ? k then personal->k else profile->k end,'null'::jsonb))
 from unnest(array['name','sex','age','height','weight','goal']) k
$$;
revoke all on function panda_private.validate_intake_personal(jsonb,boolean),panda_private.intake_snapshot(jsonb,jsonb) from public,anon,authenticated;

-- 3. Patches ------------------------------------------------------------------------------------
-- Each: skip when the marker is there (re-run); otherwise the anchor must occur exactly once.
do $migration$
declare def text; i int;
 marker constant text:='-- Panda intake answers kept apart from the profile (046).';
 fns constant text[]:=array['panda_private.validate_client_intake(jsonb,boolean)','panda_private.guard_client_intake()'];
 origs constant text[]:=array[
  $o$if not panda_private.intake_shape(x,array['neck_cm','waist_cm']) then raise exception 'Invalid personal details'; end if;$o$,
  $o$'submitted_profile',jsonb_build_object('name',profile->'name','sex',profile->'sex','age',profile->'age',
    'height',profile->'height','weight',profile->'weight','goal',profile->'goal'));$o$];
 repls constant text[]:=array[
  $r$perform panda_private.validate_intake_personal(x,submitting); -- Panda intake answers kept apart from the profile (046).$r$,
  $r$'submitted_profile',panda_private.intake_snapshot(profile,new.data->'personal')); -- Panda intake answers kept apart from the profile (046).$r$];
begin
 for i in 1..array_length(fns,1) loop
  select pg_get_functiondef(fns[i]::regprocedure) into def;
  def:=replace(def,E'\r\n',E'\n');
  if position(marker in def)=0 then
   if (length(def)-length(replace(def,origs[i],'')))/length(origs[i])<>1 then
    raise exception 'Unexpected % source; review migration 046',fns[i];
   end if;
   execute replace(def,origs[i],repls[i]);
  end if;
 end loop;
end $migration$;

-- 4. Post-check ---------------------------------------------------------------------------------
do $migration$
declare def text; p text; fn text;
 marker constant text:='-- Panda intake answers kept apart from the profile (046).';
begin
 foreach fn in array array['panda_private.validate_client_intake(jsonb,boolean)','panda_private.guard_client_intake()'] loop
  select pg_get_functiondef(fn::regprocedure) into def;
  if (length(def)-length(replace(def,marker,'')))/length(marker)<>1 then raise exception '% check failed after migration 046',fn; end if;
 end loop;
 -- The earlier rules of the trigger must have survived.
 foreach p in array array['-- Panda client intake: coach may change the status only (025).','-- Panda website signup: measurements are required to submit the intake (026).','-- Panda intake consent record (032).',
  $p$if auth.uid() is not null and not panda_private.coach() then$p$,$p$perform panda_private.validate_client_intake(new.data,next_status='submitted');$p$] loop
  if position(p in def)=0 then raise exception 'guard_client_intake() lost an earlier rule after migration 046 (%)',left(p,80); end if;
 end loop;
end $migration$;
commit;
