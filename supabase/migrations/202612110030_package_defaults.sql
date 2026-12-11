-- TRAIN WITH PANDA · Package defaults: the three seeded packages get the names and features the business sells.
-- Migration 002 seeded them as Training Library, Nutrition Coaching and Complete Coaching. This sets:
--   essential      -> Starter  library, training, progress, activity, education
--   nutrition_only -> Pro      library, training, nutrition, supplements, progress, activity, education
--   coaching       -> Elite    all nine features
-- It is meant for a new project. A package is changed only while it is exactly as 002 seeded it: the same
-- name and the same set of features (order aside). One that was renamed or had its features changed, or
-- that no longer exists, is left alone and reported in a notice. Records are updated in place by id (name
-- and features only; weeks, price, currency and archived are kept), never inserted, deleted or recreated.
-- The revision is bumped, as every save does. Clients keep their package_id, so they get the new features
-- at their next load. No function, table, trigger or privilege is changed. Safe to re-run: a package this
-- migration has set no longer has its 002 name, so a re-run changes nothing.
begin;

-- 1. Preflight ----------------------------------------------------------------------------------
do $migration$
begin
 if to_regclass('public.panda_records') is null then
  raise exception 'public.panda_records is missing (migration 001); review migration 030';
 end if;
 -- The features 030 writes must be ones the portal and panda_save accept (001).
 if not exists(select 1 from pg_constraint where conrelid='public.panda_records'::regclass and contype='c' and pg_get_constraintdef(oid) like '%''packages''%') then
  raise exception 'panda_records does not allow kind packages; review migration 030';
 end if;
end $migration$;

-- 2. The three packages -------------------------------------------------------------------------
do $migration$
declare
 d record; pkg jsonb;
begin
 for d in select * from (values
   ('essential','Training Library','["training","library","roadmap","education"]'::jsonb,
    'Starter','["library","training","progress","activity","education"]'::jsonb),
   ('nutrition_only','Nutrition Coaching','["library","nutrition","supplements","progress","checkins","education","roadmap"]'::jsonb,
    'Pro','["library","training","nutrition","supplements","progress","activity","education"]'::jsonb),
   ('coaching','Complete Coaching','["training","library","nutrition","supplements","progress","checkins","activity","education","roadmap"]'::jsonb,
    'Elite','["library","training","nutrition","supplements","progress","checkins","activity","education","roadmap"]'::jsonb)
 ) v(id,seed_name,seed_features,new_name,new_features) loop
  select r.data into pkg from public.panda_records r where r.kind='packages' and r.id=d.id for update;
  if pkg is null then
   raise notice 'Migration 030: package % does not exist; left alone',d.id;
  elsif (pkg->>'name')=d.new_name and (pkg->'features') @> d.new_features and d.new_features @> (pkg->'features') then
   raise notice 'Migration 030: package % already has the 030 defaults',d.id;
  elsif ((pkg->>'name') is distinct from d.seed_name) then
   raise notice 'Migration 030: package % was renamed (%); left alone',d.id,pkg->>'name';
  elsif (jsonb_typeof(pkg->'features') is distinct from 'array')
        or not ((pkg->'features') @> d.seed_features and d.seed_features @> (pkg->'features')) then
   raise notice 'Migration 030: package % has customised features; left alone',d.id;
  else
   update public.panda_records r
      set data=r.data||jsonb_build_object('name',d.new_name,'features',d.new_features),revision=r.revision+1,updated_at=now()
    where r.kind='packages' and r.id=d.id;
   raise notice 'Migration 030: package % is now % (%)',d.id,d.new_name,d.new_features;
  end if;
 end loop;
end $migration$;

-- 3. Post-check ---------------------------------------------------------------------------------
-- No package may still be exactly as 002 seeded it: every one that was untouched has been set.
do $migration$
begin
 if exists(select 1 from public.panda_records r
            join (values ('essential','Training Library','["training","library","roadmap","education"]'::jsonb),
                         ('nutrition_only','Nutrition Coaching','["library","nutrition","supplements","progress","checkins","education","roadmap"]'::jsonb),
                         ('coaching','Complete Coaching','["training","library","nutrition","supplements","progress","checkins","activity","education","roadmap"]'::jsonb)) s(id,name,features)
              on r.kind='packages' and r.id=s.id
           where (r.data->>'name')=s.name and (r.data->'features') @> s.features and s.features @> (r.data->'features')) then
  raise exception 'A package is still as migration 002 seeded it after migration 030';
 end if;
end $migration$;
commit;
