-- TRAIN WITH PANDA · Client intake: a recorded consent (INTAKE-DESIGN.md §1.10).
-- The intake's consent group becomes {health_data, language, wording, given_at}:
--  - health_data and language are the client's answer: the box they ticked, and the language the
--    statement was shown in ('en' or 'ar').
--  - wording and given_at are set by the server when the client submits: the exact statement for
--    that language, from intake_consent_wording(), and the time. Whatever a caller sends for them is
--    discarded. Other saves keep the last recorded values, so a reopened intake still shows the
--    consent given at the last submission until the client submits again.
-- Intakes submitted before this migration keep {"health_data": true} and no wording or date: the
-- portal shows "Consent not recorded" for them. No record is rewritten and no date is invented.
-- When the statement changes, change intake_consent_wording() in a new migration: stored records
-- keep the text each client agreed to.
-- ARABIC: the 'ar' statement is a DRAFT awaiting a native speaker's check before launch
-- (INTAKE-DESIGN.md §1.10). Do not treat it as verified.
-- PATCHED in place, one anchor each: validate_client_intake() and guard_client_intake() (023),
-- check_coach_intake() and intake_is_blank() (025). Re-running 023 or 025 re-creates those functions
-- without this patch: re-run 025, 026 and then 032 afterwards. Safe to re-run.
begin;

-- 1. Preflight ----------------------------------------------------------------------------------
do $migration$
declare def text;
 marker constant text:='-- Panda intake consent record (032).';
begin
 if to_regprocedure('panda_private.guard_client_intake()') is null or to_regprocedure('panda_private.validate_client_intake(jsonb,boolean)') is null then
  raise exception 'Migration 023 (client intake) is not installed; review migration 032';
 end if;
 if to_regprocedure('panda_private.check_coach_intake(jsonb,jsonb)') is null or to_regprocedure('panda_private.intake_is_blank(jsonb)') is null then
  raise exception 'Migration 025 (coach intake rule) is not installed; review migration 032';
 end if;
 select pg_get_functiondef('panda_private.guard_client_intake()'::regprocedure) into def;
 if position('-- Panda client intake: coach may change the status only (025).' in def)=0 then
  raise exception 'guard_client_intake() lacks the 025 patch (re-run 025 and 026 after any re-run of 023); review migration 032';
 end if;
end $migration$;

-- 2. The statement, by language -----------------------------------------------------------------
-- The text a client agrees to. null for any other language, which refuses the submission.
-- 'ar' is a DRAFT awaiting a native speaker's check before launch. The portal shows the same
-- strings (25-intake.js CONSENT); tests/intake-consent.cjs checks they match.
create or replace function panda_private.intake_consent_wording(lang text) returns text
language sql immutable set search_path='' as $$
 select case lang
  when 'en' then 'I consent to Train With Panda storing my health information and progress photos, and using them to plan and adjust my coaching.'
  when 'ar' then 'أوافق على أن تحتفظ Train With Panda بمعلوماتي الصحية وصور تقدّمي، وأن تستخدمها لتخطيط تدريبي وتعديله.'
 end
$$;

-- 3. Shape --------------------------------------------------------------------------------------
-- Types only. Completeness (health_data true on submit) stays in validate_client_intake.
create or replace function panda_private.validate_intake_consent(c jsonb) returns void
language plpgsql immutable set search_path='' as $$
begin
 if not panda_private.intake_shape(c,array['health_data','language','wording','given_at']) or not panda_private.intake_bool(c->'health_data',false) then
  raise exception 'Invalid consent answer';
 end if;
 if not (c->'language'='null'::jsonb or (jsonb_typeof(c->'language')='string' and c->>'language' in ('en','ar'))) then
  raise exception 'Invalid consent language';
 end if;
 if not (c->'wording'='null'::jsonb or coalesce(panda_private.valid_text(c->'wording',2000),false))
    or jsonb_typeof(c->'given_at') not in ('string','null') then
  raise exception 'Invalid consent record';
 end if;
end $$;

-- 4. The record ---------------------------------------------------------------------------------
-- previous: the stored consent group (null for a new intake). incoming: what was sent.
-- stamping: this write submits the intake (status changes to submitted).
create or replace function panda_private.intake_consent_record(previous jsonb, incoming jsonb, stamping boolean) returns jsonb
language plpgsql stable set search_path='' as $$
declare c jsonb:=incoming-'wording'-'given_at'; lang text;
begin
 if not c ? 'language' then c:=c||'{"language":null}'::jsonb; end if;
 if coalesce(stamping,false) and c->'health_data'='true'::jsonb then
  lang:=case when jsonb_typeof(c->'language')='string' then c->>'language' end;
  -- A page loaded before this migration sends no language. It showed the old statement, so the
  -- new one must not be recorded for it.
  if panda_private.intake_consent_wording(lang) is null then
   raise exception 'The consent statement has changed. Reload the page, read it and tick it again before you submit.';
  end if;
  return c||jsonb_build_object('wording',panda_private.intake_consent_wording(lang),'given_at',to_jsonb(now()));
 end if;
 -- Without consent the submission is refused by validate_client_intake; any other save keeps the
 -- consent recorded at the last submission (none for an intake submitted before 032).
 return c||jsonb_build_object('wording',coalesce(previous->'wording','null'::jsonb),'given_at',coalesce(previous->'given_at','null'::jsonb));
end $$;

-- 5. The coach ----------------------------------------------------------------------------------
-- The coach's answers comparison ignores the two server fields; a missing language (an intake from
-- before 032) counts as null.
create or replace function panda_private.intake_consent_answers(c jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select case when jsonb_typeof(c)='object' then (c-'wording'-'given_at')||case when c ? 'language' then '{}'::jsonb else '{"language":null}'::jsonb end else c end
$$;
-- Like submitted_at: the coach may leave the server fields out or send them unchanged, never change them.
create or replace function panda_private.check_coach_consent(previous jsonb, incoming jsonb) returns void
language plpgsql immutable set search_path='' as $$
begin
 if jsonb_typeof(incoming)<>'object' then return; end if;
 if incoming ? 'wording' and incoming->'wording' is distinct from coalesce(previous->'wording','null'::jsonb) then
  raise exception 'The coach cannot change the consent wording the client agreed to.' using errcode='42501';
 end if;
 if incoming ? 'given_at' and incoming->'given_at' is distinct from coalesce(previous->'given_at','null'::jsonb) then
  raise exception 'The coach cannot change the consent date.' using errcode='42501';
 end if;
end $$;
revoke all on function panda_private.intake_consent_wording(text),panda_private.validate_intake_consent(jsonb),
 panda_private.intake_consent_record(jsonb,jsonb,boolean),panda_private.intake_consent_answers(jsonb),
 panda_private.check_coach_consent(jsonb,jsonb)
 from public,anon,authenticated;

-- 6. Patches ------------------------------------------------------------------------------------
-- Each: skip when the marker is there (re-run); otherwise every anchor must occur exactly once.
do $migration$
declare def text; fn text; i int; j int;
 marker constant text:='-- Panda intake consent record (032).';
 fns constant text[]:=array['panda_private.validate_client_intake(jsonb,boolean)','panda_private.guard_client_intake()',
  'panda_private.check_coach_intake(jsonb,jsonb)','panda_private.intake_is_blank(jsonb)'];
 -- origs[i][j] / repls[i][j]: anchor j of function i ('' = none).
 origs constant text[][]:=array[
  [$o$if not panda_private.intake_shape(b->'consent',array['health_data']) or not panda_private.intake_bool(b->'consent'->'health_data',false) then raise exception 'Invalid consent answer'; end if;$o$,''],
  [$o$new.data:=new.data-'submitted_at'-'submitted_profile'-'health_flag';$o$,''],
  [$o$ if previous is null then$o$,$o$ for i in 1..array_length(sections,1) loop$o$],
  [$o$and x->'consent'='{"health_data":null}'::jsonb,false)$o$,'']];
 repls constant text[][]:=array[
  [$r$perform panda_private.validate_intake_consent(b->'consent'); -- Panda intake consent record (032).$r$,''],
  [$r$new.data:=new.data-'submitted_at'-'submitted_profile'-'health_flag';
 -- Panda intake consent record (032). The wording and time are set here, never by the caller.
 if jsonb_typeof(new.data->'consent')='object' then
  new.data:=jsonb_set(new.data,'{consent}',panda_private.intake_consent_record(previous->'consent',new.data->'consent',coalesce(next_status='submitted' and was is distinct from 'submitted',false)));
 end if;$r$,''],
  [$r$ -- Panda intake consent record (032). The coach cannot change the recorded consent.
 perform panda_private.check_coach_consent(previous->'consent',incoming->'consent');
 if previous is null then$r$,
   $r$ if jsonb_typeof(incoming->'consent')='object' and jsonb_typeof(previous->'consent')='object' then
  incoming:=jsonb_set(incoming,'{consent}',panda_private.intake_consent_answers(incoming->'consent'));
  previous:=jsonb_set(previous,'{consent}',panda_private.intake_consent_answers(previous->'consent'));
 end if;
 for i in 1..array_length(sections,1) loop$r$],
  [$r$and (x->'consent'='{"health_data":null}'::jsonb
    or x->'consent'='{"health_data":null,"language":null,"wording":null,"given_at":null}'::jsonb) -- Panda intake consent record (032).
   ,false)$r$,'']];
begin
 for i in 1..array_length(fns,1) loop
  fn:=fns[i];
  select pg_get_functiondef(fn::regprocedure) into def;
  if position(marker in def)=0 then
   for j in 1..2 loop
    continue when origs[i][j]='';
    if (length(def)-length(replace(def,origs[i][j],'')))/length(origs[i][j])<>1 then
     raise exception 'Unexpected % source at anchor %; review migration 032',fn,j;
    end if;
    def:=replace(def,origs[i][j],repls[i][j]);
   end loop;
   execute def;
  end if;
 end loop;
end $migration$;

-- 7. Post-check ---------------------------------------------------------------------------------
do $migration$
declare def text; p text;
 marker constant text:='-- Panda intake consent record (032).';
begin
 select pg_get_functiondef('panda_private.validate_client_intake(jsonb,boolean)'::regprocedure) into def;
 if (length(def)-length(replace(def,marker,'')))/length(marker)<>1 or position('perform panda_private.validate_intake_consent(b->''consent'');' in def)=0
    or position('Agree to the health information consent before submitting' in def)=0 then
  raise exception 'validate_client_intake() check failed after migration 032';
 end if;
 select pg_get_functiondef('panda_private.guard_client_intake()'::regprocedure) into def;
 if (length(def)-length(replace(def,marker,'')))/length(marker)<>1 or position('panda_private.intake_consent_record(previous->''consent''' in def)=0 then
  raise exception 'guard_client_intake() check failed after migration 032';
 end if;
 -- After the server fields are stripped, before validation; the 023 and 025 rules stay.
 if position(marker in def)<position($p$new.data:=new.data-'submitted_at'-'submitted_profile'-'health_flag';$p$ in def)
    or position(marker in def)>position($p$perform panda_private.validate_client_intake(new.data,next_status='submitted');$p$ in def) then
  raise exception 'guard_client_intake() patch is in the wrong place after migration 032';
 end if;
 foreach p in array array['-- Panda client intake: coach may change the status only (025).',$p$if auth.uid() is not null and not panda_private.coach() then$p$] loop
  if position(p in def)=0 then raise exception 'guard_client_intake() lost an earlier rule after migration 032 (%)',left(p,80); end if;
 end loop;
 select pg_get_functiondef('panda_private.check_coach_intake(jsonb,jsonb)'::regprocedure) into def;
 if (length(def)-length(replace(def,marker,'')))/length(marker)<>1 or position('perform panda_private.check_coach_consent(' in def)=0
    or position('panda_private.intake_consent_answers(previous->''consent'')' in def)=0 then
  raise exception 'check_coach_intake() check failed after migration 032';
 end if;
 select pg_get_functiondef('panda_private.intake_is_blank(jsonb)'::regprocedure) into def;
 if (length(def)-length(replace(def,marker,'')))/length(marker)<>1 then
  raise exception 'intake_is_blank() check failed after migration 032';
 end if;
 if not exists(select 1 from pg_trigger t where t.tgrelid='public.panda_records'::regclass and t.tgname='panda_client_intake_guard' and not t.tgisinternal and t.tgenabled<>'D') then
  raise exception 'panda_client_intake_guard trigger check failed after migration 032';
 end if;
end $migration$;
commit;
