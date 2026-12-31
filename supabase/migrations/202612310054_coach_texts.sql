-- TRAIN WITH PANDA · The coach's own texts stay with the coach (migration 054).
-- Two things reached a client's browser and were only left out on the page:
--  1. The sentences for the coach in the notes of a plan ("Coach template: review suitability…", "Adjust servings, targets and
--     timing before publishing."): in the training, cardio and nutrition plan assigned to a client, and in the client's own
--     record once a supplement template was assigned (supplement_plan_notes).
--     From here the record a client reads holds only the part written for clients. The whole note is kept for the coach:
--       of a plan               in plan_history (id "notes:programs:<plan>" or "notes:nutrition_plans:<plan>"), next to its versions;
--       of a client's supplements  in client_private, next to coach_notes.
--     A trigger does this for every way of writing, so no portal, old or new, can put such a sentence back.
--  2. A hidden article. readable() (PATCHED) now gives a client only articles that are published and not hidden.
-- The coach reads and edits everything as before; the portal puts the whole note together again (16-cloud.js).
-- Which sentences are the coach's is decided by panda_private.client_text(). PandaCloud.clientText in 16-cloud.js has the same
-- patterns: change both together (tests/coach-texts.cjs compares them).
-- Moving the notes of existing plans sends no notification and writes no history: no other trigger runs meanwhile.
-- Safe to re-run. After a re-run of 003, 010, 014 or 023 this one is needed again.
begin;
set local lock_timeout='15s';

-- 1. Preflight ----------------------------------------------------------------------------------
do $migration$
declare def text;
begin
 select pg_get_functiondef('panda_private.readable(text,text,uuid,jsonb)'::regprocedure) into def;
 if position('-- Panda client intake.' in def)=0 or position('''client_private'',''checkin_private'',''invoices'',''plan_history''' in def)=0 then raise exception 'readable() is missing an earlier patch; review migration 054'; end if;
 -- Switched off below and on again at the end: one that somebody switched off on purpose must not come back by this.
 if exists(select 1 from pg_trigger where tgrelid='public.panda_records'::regclass and not tgisinternal and tgenabled<>'O') then raise exception 'A trigger on panda_records is switched off; review migration 054'; end if;
end $migration$;

-- 2. readable() ---------------------------------------------------------------------------------
-- Skip when it is there (re-run); otherwise the old text must occur exactly once.
do $migration$
declare def text;
 orig constant text:=$o$if k='articles' then return panda_private.feature('education') and body->>'status'='published'; end if;$o$;
 repl constant text:=$r$if k='articles' then return panda_private.feature('education') and body->>'status'='published' and coalesce(body->'hidden','false'::jsonb) in ('false'::jsonb,'null'::jsonb); end if;$r$;
begin
 select replace(pg_get_functiondef('panda_private.readable(text,text,uuid,jsonb)'::regprocedure),E'\r\n',E'\n') into def;
 if position(repl in def)>0 then return; end if;
 if (length(def)-length(replace(def,orig,'')))/length(orig)<>1 then raise exception 'Unexpected readable() source; review migration 054'; end if;
 execute replace(def,orig,repl);
end $migration$;

-- 3. The part of a note that is for the client ----------------------------------------------------
create or replace function panda_private.client_text(p_text text) returns text
language plpgsql immutable set search_path='' as $$
declare t text:=coalesce(p_text,''); p text;
begin
 foreach p in array array[
  '(?:Coach template|نموذج للمدرب|قالب للمدرب)[^.\n]*(?:[.\n]|$)\s*',
  '(?:Review experience[^.\n]*before publishing|راجع الخبرة[^.\n]*قبل النشر)(?:[.\n]|$)\s*',
  '(?:Template portions(?:(?!require individual review)[^\n])*require individual review|تحتاج حصص القالب(?:(?!مراجعة فردية)[^\n])*مراجعة فردية)(?:[.\n]|$)\s*',
  '(?:Targets initially match Menu 1|تطابق الأهداف القائمة الأولى)[^.\n]*(?:[.\n]|$)\s*',
  '(?:Adjust servings[^.\n]*before publishing|عدّل الحصص[^.\n]*قبل النشر)(?:[.\n]|$)\s*',
  '(?:Adult coaching template|قالب تدريب للبالغين)(?:[.\n]|$)\s*',
  '(?:Review diet[^.\n]*before assigning|راجع الطعام[^.\n]*قبل التخصيص)(?:[.\n]|$)\s*',
  '(?:Remove anything not needed|احذف ما لا يلزم)[^.\n]*(?:[.\n]|$)\s*'] loop
  t:=regexp_replace(t,p,'','gi');
 end loop;
 return btrim(t,E' \t\r\n');
end $$;

-- 4. The trigger --------------------------------------------------------------------------------
-- A note without a sentence for the coach passes unchanged, and what is kept for the coach stays: an upsert runs this twice,
-- and an older portal sends back the short note it was given. The portal removes the kept note when the coach does.
create or replace function panda_private.split_coach_texts() returns trigger
language plpgsql security definer set search_path='' as $$
declare en text:=case new.kind when 'clients' then 'supplement_plan_notes' else 'notes' end; f text; kept jsonb:='{}'; short text;
begin
 if jsonb_typeof(new.data) is distinct from 'object' then return new; end if;
 foreach f in array array[en,en||'_ar'] loop
  if jsonb_typeof(new.data->f) is distinct from 'string' then continue; end if;
  short:=panda_private.client_text(new.data->>f);
  if short=btrim(new.data->>f,E' \t\r\n') then continue; end if;
  kept:=kept||jsonb_build_object(f,new.data->>f);new.data:=jsonb_set(new.data,array[f],to_jsonb(short));
 end loop;
 if kept='{}'::jsonb then return new; end if;
 if new.kind='clients' then
  insert into public.panda_records as r(kind,id,owner_id,data) values('client_private',new.id,new.owner_id,jsonb_build_object('id',new.id,'coach_notes','')||kept)
  on conflict (kind,id) do update set data=r.data||kept,revision=r.revision+1,updated_at=now();
 else
  insert into public.panda_records as r(kind,id,data) values('plan_history','notes:'||new.kind||':'||new.id,jsonb_build_object('id','notes:'||new.kind||':'||new.id)||kept)
  on conflict (kind,id) do update set data=r.data||kept,revision=r.revision+1,updated_at=now();
 end if;
 return new;
end $$;
revoke all on function panda_private.client_text(text), panda_private.split_coach_texts() from public,anon,authenticated;

-- 5. The notes that are there now ----------------------------------------------------------------
-- Only the new trigger runs: it is made after the others are switched off. Otherwise every client with such a plan would
-- be told that the plan changed (039).
alter table public.panda_records disable trigger user;
drop trigger if exists panda_split_coach_texts on public.panda_records;
create trigger panda_split_coach_texts before insert or update on public.panda_records
for each row when (new.kind in ('programs','nutrition_plans','clients')) execute function panda_private.split_coach_texts();
update public.panda_records r set data=r.data,revision=r.revision+1,updated_at=now()
 where r.kind in ('programs','nutrition_plans','clients') and exists(
  select 1 from unnest(case r.kind when 'clients' then array['supplement_plan_notes','supplement_plan_notes_ar'] else array['notes','notes_ar'] end) f
  where jsonb_typeof(r.data->f)='string' and panda_private.client_text(r.data->>f)<>btrim(r.data->>f,E' \t\r\n'));
alter table public.panda_records enable trigger user;

-- 6. Check --------------------------------------------------------------------------------------
do $migration$
begin
 if exists(select 1 from public.panda_records r cross join unnest(array['notes','notes_ar','supplement_plan_notes','supplement_plan_notes_ar']) f
  where r.kind in ('programs','nutrition_plans','clients') and jsonb_typeof(r.data->f)='string' and (f like 'supplement%')=(r.kind='clients')
   and panda_private.client_text(r.data->>f)<>btrim(r.data->>f,E' \t\r\n')) then raise exception 'A note for the coach is left in a record clients read; review migration 054'; end if;
 if exists(select 1 from pg_trigger where tgrelid='public.panda_records'::regclass and not tgisinternal and tgenabled<>'O') then raise exception 'A trigger is still switched off; review migration 054'; end if;
end $migration$;
commit;
