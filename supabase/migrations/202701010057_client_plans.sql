-- TRAIN WITH PANDA · Plans made for one client (migration 057).
-- A training, cardio, nutrition or supplement plan can belong to one client: "client_id" in its record. Without it the plan is a
-- template, as every plan was until now. Nothing is marked by this migration.
--  1. guard_plan_owner(): the client exists, nobody else uses the plan, and a plan never moves to another client. A client is
--     never given a plan of somebody else, also not from a page that was opened before this release.
--  2. remove_client_plans(): when a client's account is deleted, the plans made for them go too, with their versions and notes.
--     Templates, shared plans and plans that are not marked stay.
--  3. panda_delete_plan(): the coach deletes a plan. The page sends the clients it showed; if others use the plan by now nothing is
--     deleted. Whoever had the plan has none afterwards. Supplements stay: a client always had their own copy.
--  4. Goal weight is optional, also for an active client (PATCHED: validate_profile). The intake may hold it (validate_intake_personal);
--     intakes that were sent stay as they are and stay valid.
--  5. Marking a plan as a client's own is not a change of the plan: no notification (PATCHED: push_on_record).
-- No record is changed. Safe to re-run. After a re-run of 026, 039 or 046 this one is needed again.
begin;
set local lock_timeout='15s';

-- 1. Preflight ----------------------------------------------------------------------------------
do $migration$
begin
 if to_regprocedure('panda_private.plan_waiting(uuid)') is null or to_regprocedure('panda_private.validate_intake_personal(jsonb,boolean)') is null
  or to_regprocedure('panda_private.push_on_record()') is null or to_regprocedure('public.panda_delete_client(uuid,text)') is null
  or to_regprocedure('panda_private.split_coach_texts()') is null then raise exception 'Migrations 035, 039, 046, 054 and 056 are not installed; review migration 057'; end if;
end $migration$;

-- 2. Whose plan ---------------------------------------------------------------------------------
-- Checked at the end of the save, so a plan and its client can be saved together in any order.
create or replace function panda_private.guard_plan_owner() returns trigger
language plpgsql security definer set search_path='' as $$
declare me text; f record;
begin
 if new.kind='clients' then
  for f in select * from (values ('program_id','programs'),('cardio_id','programs'),('nutrition_id','nutrition_plans'),('supplement_template_id','supplement_templates')) x(field,kind) loop
   if coalesce(new.data->>f.field,'')='' or (tg_op='UPDATE' and old.data->>f.field is not distinct from new.data->>f.field) then continue; end if;
   if exists(select 1 from public.panda_records p where p.kind=f.kind and p.id=new.data->>f.field and p.data->>'client_id'<>new.id) then
    raise exception 'This plan belongs to another client. Make a clean copy instead.';
   end if;
  end loop;
  return null;
 end if;
 me:=new.data->>'client_id';
 if tg_op='UPDATE' and old.data->>'client_id' is not distinct from me then return null; end if;
 if me is null then return null; end if;
 if tg_op='UPDATE' and old.data->>'client_id' is not null then raise exception 'This plan belongs to another client. Make a clean copy instead.'; end if;
 -- The plan may be gone again within the same transaction.
 if not exists(select 1 from public.panda_records p where p.kind=new.kind and p.id=new.id) then return null; end if;
 if not exists(select 1 from public.panda_records c where c.kind='clients' and c.id=me) then raise exception 'Choose an existing client.'; end if;
 if exists(select 1 from public.panda_records c where c.kind='clients' and c.id<>me and case new.kind
   when 'programs' then new.id in (c.data->>'program_id',c.data->>'cardio_id')
   when 'nutrition_plans' then c.data->>'nutrition_id'=new.id
   else c.data->>'supplement_template_id'=new.id end) then
  raise exception 'Other clients use this plan. Make a clean copy instead.';
 end if;
 return null;
end $$;
revoke all on function panda_private.guard_plan_owner() from public,anon,authenticated,service_role;
drop trigger if exists panda_plan_owner_guard on public.panda_records;
create constraint trigger panda_plan_owner_guard after insert or update on public.panda_records deferrable initially deferred
for each row when (new.kind in ('clients','programs','nutrition_plans','supplement_templates')) execute function panda_private.guard_plan_owner();

-- 3. A deleted client's own plans ----------------------------------------------------------------
-- On the account, so it holds for "Delete client and all data" and for a user deleted anywhere else.
create or replace function panda_private.drop_plans(p_kind text, p_ids text[]) returns void
language sql security definer set search_path='' as $$
 delete from public.panda_records r where r.kind='plan_history' and r.id in (select x.prefix||p_kind||':'||i.id from unnest(p_ids) i(id) cross join (values (''),('notes:')) x(prefix));
 delete from public.panda_records r where r.kind=p_kind and r.id=any(p_ids);
$$;
create or replace function panda_private.remove_client_plans() returns trigger
language plpgsql security definer set search_path='' as $$
declare k text;
begin
 foreach k in array array['programs','nutrition_plans','supplement_templates'] loop
  perform panda_private.drop_plans(k,array(select r.id from public.panda_records r where r.kind=k and r.data->>'client_id'=old.user_id::text));
 end loop;
 return null;
end $$;
revoke all on function panda_private.drop_plans(text,text[]), panda_private.remove_client_plans() from public,anon,authenticated,service_role;
drop trigger if exists panda_remove_client_plans on public.panda_accounts;
create trigger panda_remove_client_plans after delete on public.panda_accounts
for each row when (old.role='client') execute function panda_private.remove_client_plans();

-- 4. The coach deletes a plan --------------------------------------------------------------------
create or replace function public.panda_delete_plan(p_kind text, p_id text, p_clients text[]) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare used text[];
begin
 if not panda_private.coach() then raise exception 'Coach access required.' using errcode='42501'; end if;
 if p_kind is null or p_kind not in ('programs','nutrition_plans','supplement_templates') then raise exception 'Choose an existing plan.' using errcode='22023'; end if;
 -- The same lock as every save: nobody assigns the plan meanwhile.
 perform pg_advisory_xact_lock(8219034);
 if not exists(select 1 from public.panda_records r where r.kind=p_kind and r.id=p_id) then raise exception 'This plan no longer exists. Refresh the portal.' using errcode='P0002'; end if;
 select coalesce(array_agg(c.id order by c.id),'{}') into used from public.panda_records c where c.kind='clients' and case p_kind
  when 'programs' then p_id in (c.data->>'program_id',c.data->>'cardio_id')
  when 'nutrition_plans' then c.data->>'nutrition_id'=p_id
  else c.data->>'supplement_template_id'=p_id end;
 if used is distinct from array(select distinct x from unnest(coalesce(p_clients,'{}')) x order by x) then
  raise exception 'The clients who use this plan have changed. Nothing was deleted. Refresh the portal and look again.' using errcode='40001';
 end if;
 update public.panda_records c set revision=c.revision+1,updated_at=now(),data=case p_kind
   when 'programs' then c.data||case when c.data->>'program_id'=p_id then '{"program_id":""}'::jsonb else '{}'::jsonb end||case when c.data->>'cardio_id'=p_id then '{"cardio_id":""}'::jsonb else '{}'::jsonb end
   when 'nutrition_plans' then c.data||'{"nutrition_id":""}'::jsonb
   else c.data-'supplement_template_id'-'supplement_template_version' end
  where c.kind='clients' and c.id=any(used);
 perform panda_private.drop_plans(p_kind,array[p_id]);
 insert into public.panda_events(actor_id,owner_id,label) values(auth.uid(),null,'Deleted a plan');
 return jsonb_build_object('clients',to_jsonb(used));
end $$;
revoke all on function public.panda_delete_plan(text,text,text[]) from public,anon,authenticated;
grant execute on function public.panda_delete_plan(text,text,text[]) to authenticated;

-- 5. Goal weight in the intake --------------------------------------------------------------------
-- Three shapes: the two measurements (023), with the six answers (046), with the optional goal weight as well (057).
create or replace function panda_private.validate_intake_personal(x jsonb, submitting boolean) returns void
language plpgsql immutable set search_path='' as $$
begin
 if panda_private.intake_shape(x,array['neck_cm','waist_cm']) then return; end if;
 if jsonb_typeof(x) is distinct from 'object' or not panda_private.intake_shape(x-'goal_weight',array['neck_cm','waist_cm','name','sex','age','height','weight','goal']) then raise exception 'Invalid personal details'; end if;
 if not coalesce(panda_private.valid_text(x->'name',80),false) or length(trim(x->>'name'))=0 then raise exception 'Enter your full name (up to 80 characters)'; end if;
 if jsonb_typeof(x->'sex') is distinct from 'string' or x->>'sex' not in ('Male','Female','Not specified') then raise exception 'Choose your gender'; end if;
 if not panda_private.intake_number(x->'age',16,100,1,true) then raise exception 'Enter your age as a whole number from 16 to 100'; end if;
 if not panda_private.intake_number(x->'height',100,250,0.1,true) then raise exception 'Enter a height of 100–250 cm'; end if;
 if not panda_private.intake_number(x->'weight',20,400,0.1,true) then raise exception 'Enter a weight of 20–400 kg'; end if;
 if x ? 'goal_weight' and x->'goal_weight'<>'null'::jsonb and not panda_private.intake_number(x->'goal_weight',20,400,0.1,true) then raise exception 'Enter a goal weight of 20–400 kg, or leave it empty'; end if;
 if not coalesce(panda_private.valid_text(x->'goal',500),false) then raise exception 'Keep your training goals to 500 characters'; end if;
 if coalesce(submitting,false) and length(trim(x->>'goal'))=0 then raise exception 'Enter your training goals'; end if;
end $$;
revoke all on function panda_private.validate_intake_personal(jsonb,boolean) from public,anon,authenticated;

-- 6. Patches ------------------------------------------------------------------------------------
-- Each old text must occur exactly once; a new text that is there already is skipped (re-run).
do $migration$
declare p record; def text;
begin
 for p in select * from (values
  ('panda_private.validate_profile(jsonb)',
   $o$not panda_private.valid_measure(b->'goal_weight',20,400,false,b->>'status')$o$,
   $r$not (coalesce(b->'goal_weight'='null'::jsonb,false) /* optional (057) */ or panda_private.valid_measure(b->'goal_weight',20,400,false,b->>'status'))$r$),
  ('panda_private.push_on_record()',
   $o$(new.data-'versions'-'version') is distinct from (old.data-'versions'-'version')$o$,
   $r$(new.data-'versions'-'version'-'client_id') is distinct from (old.data-'versions'-'version'-'client_id')$r$)
 ) x(f,orig,repl) loop
  select replace(pg_get_functiondef(to_regprocedure(p.f)),E'\r\n',E'\n') into def;
  continue when position(p.repl in def)>0;
  if (length(def)-length(replace(def,p.orig,'')))/length(p.orig)<>1 then raise exception 'Unexpected % source; review migration 057',p.f; end if;
  execute replace(def,p.orig,p.repl);
 end loop;
end $migration$;
commit;
