-- TRAIN WITH PANDA · Media storage (033): images move out of panda_records into Supabase Storage.
-- Records keep a path, never the image. Two private buckets:
--   progress-photos  {client user id}/{uuid}.jpg  plus  {client user id}/{uuid}.thumb.jpg
--   coach-media      {exercises|recipes|articles}/{uuid}.jpg  plus  ….thumb.jpg
-- Each bucket takes image/jpeg and image/webp up to 1 MiB. Files never change: there is no UPDATE rule,
-- so an upload cannot overwrite, and a replaced image is a new file under a new uuid.
--
-- Access (storage.objects, signed-in users only; a signed-out visitor matches no rule):
--   progress-photos  upload: the client into their own folder (needs the progress feature), or the
--                    coach into a client's folder. read (also signed links, listing): the coach, or the
--                    client in their own folder with the progress feature. delete: the coach, or the
--                    client in their own folder.
--   coach-media      read: every signed-in user whose account is ready. upload and delete: the coach.
--
-- Records (panda_save, patched in place):
--   photos         {id, client_id, date, pose, path}; path must sit in the owner's folder. A record with
--                  image data ("data") is refused.
--   recipe_images  {id, image}; image must be a coach-media path under recipes/.
--   articles and settings/exercise_edits photo variants: '' or a coach-media path under articles/ or
--                  exercises/ (validate_studio_entry, patched in place). Base64 is refused everywhere.
-- A new or changed path is accepted only if the file and its thumbnail are already in Storage.
--
-- Removed files: SQL cannot delete stored files (Supabase's storage.protect_delete trigger refuses it),
-- and deleting a user leaves their files behind. So every path that stops being referenced (record
-- deleted, image replaced, client account deleted through the cascade) is written to
-- panda_private.media_trash, with its thumbnail. The portal also deletes the file straight away; the
-- media sweep Edge Function empties the queue through the Storage API.
--
-- Re-runs: safe. panda_save and validate_studio_entry are patched once (marker below). If migration 003,
-- 007 or 013 is ever re-run, re-run 023, 025, 026, 032 as database/README.md says, and then this one.
begin;

-- 1. Buckets ---------------------------------------------------------------------------------------
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('progress-photos','progress-photos',false,1048576,array['image/jpeg','image/webp']),
 ('coach-media','coach-media',false,1048576,array['image/jpeg','image/webp'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

-- With versioning on, a deleted file is kept as an old version: deleting a photo would not remove it.
do $migration$
declare bad text;
begin
 if exists(select 1 from information_schema.columns where table_schema='storage' and table_name='buckets' and column_name='versioning_status') then
  execute $q$select string_agg(id,', ' order by id) from storage.buckets where id in ('progress-photos','coach-media') and coalesce(versioning_status,'DISABLED')<>'DISABLED'$q$ into bad;
  if bad is not null then raise exception 'Versioning is on for bucket(s) %: deleted photos would be kept. Turn it off, then re-run migration 033.',bad; end if;
 end if;
end $migration$;

-- 2. Path rules --------------------------------------------------------------------------------------
-- Any stored file name: a main image or its thumbnail.
create or replace function panda_private.media_name_ok(bucket text, name text) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(case bucket
  when 'progress-photos' then name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.thumb)?\.(jpg|webp)$'
  when 'coach-media' then name ~ '^(exercises|recipes|articles)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.thumb)?\.(jpg|webp)$'
 end,false)
$$;
-- A path a record may hold: a main image (not a thumbnail) in the given folder.
create or replace function panda_private.media_in_folder(bucket text, name text, folder text) returns boolean
language sql immutable set search_path='' as $$
 select panda_private.media_name_ok(bucket,name) and name !~ '\.thumb\.' and split_part(name,'/',1)=folder
$$;
-- The thumbnail stored next to a main image.
create or replace function panda_private.media_thumb(name text) returns text
language sql immutable set search_path='' as $$
 select regexp_replace(name,'\.(jpg|webp)$','.thumb.\1')
$$;
create or replace function panda_private.is_client(folder text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.panda_accounts where user_id::text=folder and role='client')
$$;
-- Every image a record refers to (main paths only). Progress photos: the path of a photos record.
-- Coach media: any matching string in a record only the coach writes (shared records, and the recipe
-- copies in recipe_assignments), wherever it sits, so copies of a path count as references too.
create or replace function panda_private.media_refs(k text, owner uuid, d jsonb) returns table(bucket text, name text)
language sql immutable set search_path='' as $$
 select 'progress-photos'::text, d->>'path'
  where k='photos' and panda_private.media_name_ok('progress-photos',d->>'path') and (d->>'path') !~ '\.thumb\.'
 union
 select 'coach-media'::text, s.v#>>'{}' from jsonb_path_query(coalesce(d,'null'::jsonb),'strict $.**') as s(v)
  where k is not null and (owner is null or k='recipe_assignments') and jsonb_typeof(s.v)='string'
   and panda_private.media_name_ok('coach-media',s.v#>>'{}') and (s.v#>>'{}') !~ '\.thumb\.'
$$;

-- 3. Access rules on storage.objects -------------------------------------------------------------------
drop policy if exists "panda progress photos: upload" on storage.objects;
drop policy if exists "panda progress photos: read" on storage.objects;
drop policy if exists "panda progress photos: delete" on storage.objects;
drop policy if exists "panda coach media: read" on storage.objects;
drop policy if exists "panda coach media: upload" on storage.objects;
drop policy if exists "panda coach media: delete" on storage.objects;
create policy "panda progress photos: upload" on storage.objects for insert to authenticated with check (
 bucket_id='progress-photos' and panda_private.media_name_ok(bucket_id,name) and (
  ((storage.foldername(name))[1]=(select auth.uid()::text) and panda_private.ready() and panda_private.feature('progress'))
  or (panda_private.coach() and panda_private.is_client((storage.foldername(name))[1]))
 )
);
create policy "panda progress photos: read" on storage.objects for select to authenticated using (
 bucket_id='progress-photos' and (
  panda_private.coach()
  or ((storage.foldername(name))[1]=(select auth.uid()::text) and panda_private.ready() and panda_private.feature('progress'))
 )
);
create policy "panda progress photos: delete" on storage.objects for delete to authenticated using (
 bucket_id='progress-photos' and (
  panda_private.coach()
  or ((storage.foldername(name))[1]=(select auth.uid()::text) and panda_private.ready())
 )
);
create policy "panda coach media: read" on storage.objects for select to authenticated using (
 bucket_id='coach-media' and panda_private.ready()
);
create policy "panda coach media: upload" on storage.objects for insert to authenticated with check (
 bucket_id='coach-media' and panda_private.media_name_ok(bucket_id,name) and panda_private.coach()
);
create policy "panda coach media: delete" on storage.objects for delete to authenticated using (
 bucket_id='coach-media' and panda_private.coach()
);

-- 4. Record validation -------------------------------------------------------------------------------
create or replace function panda_private.validate_progress_photo(b jsonb, owner uuid) returns void
language plpgsql set search_path='' as $$
begin
 if b ? 'data' then raise exception 'Progress photos are now uploaded as files. Reload the page and add the photo again.'; end if;
 if exists(select 1 from jsonb_object_keys(b) as x(f) where x.f not in ('id','client_id','date','pose','path')) then raise exception 'Invalid progress photo'; end if;
 if owner is null or not panda_private.media_in_folder('progress-photos',b->>'path',owner::text) then raise exception 'Invalid progress photo'; end if;
end $$;
create or replace function panda_private.validate_media_variants(p jsonb, folder text) returns void
language plpgsql set search_path='' as $$
declare k text; v jsonb;
begin
 if p is null then return; end if;
 if jsonb_typeof(p) is distinct from 'object' then raise exception 'Invalid photograph variants'; end if;
 for k,v in select * from jsonb_each(p) loop
  if k not in ('neutral','male','female') or jsonb_typeof(v) is distinct from 'string' or (v#>>'{}'<>'' and not panda_private.media_in_folder('coach-media',v#>>'{}',folder)) then raise exception 'Invalid uploaded photograph'; end if;
 end loop;
end $$;

do $migration$
declare def text; i int;
 marker constant text:='-- Panda media storage (033): a progress photo is a file in Storage; the record holds its path.';
 origs constant text[]:=array[
  $a$if rid !~ '^recipe-image:[A-Za-z0-9_-]+$' or not coalesce(panda_private.valid_text(body->'image',180000),false) or body->>'image' !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$' then raise exception 'Invalid recipe photograph'; end if;$a$,
  $b$if length(body->>'data')>500000 or (body->>'data') !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$' then raise exception 'Invalid progress photo'; end if;$b$,
  $c$if k='photos' and (not coalesce(panda_private.valid_text(body->'pose',50),false) or not coalesce(panda_private.valid_text(body->'data',500000),false)) then raise exception 'Invalid photograph'; end if;$c$];
 repls constant text[]:=array[
  $a$if rid !~ '^recipe-image:[A-Za-z0-9_-]+$' or exists(select 1 from jsonb_object_keys(body) as x(f) where x.f not in ('id','image')) or not panda_private.media_in_folder('coach-media',body->>'image','recipes') then raise exception 'Invalid recipe photograph'; end if;$a$,
  marker||E'\n   perform panda_private.validate_progress_photo(body,owner);',
  $c$if k='photos' and not coalesce(panda_private.valid_text(body->'pose',50),false) then raise exception 'Invalid photograph'; end if;$c$];
 s_marker constant text:='validate_media_variants(';
 s_origs constant text[]:=array[
  $a$perform panda_private.validate_photo_variants(new.data->'photos'->'cover');$a$,
  $b$perform panda_private.validate_photo_variants(v);$b$,
  $c$perform panda_private.validate_photo_variants(v->'photos');$c$];
 s_repls constant text[]:=array[
  $a$perform panda_private.validate_media_variants(new.data->'photos'->'cover','articles');$a$,
  $b$perform panda_private.validate_media_variants(v,'articles');$b$,
  $c$perform panda_private.validate_media_variants(v->'photos','exercises');$c$];
begin
 select pg_get_functiondef('public.panda_save(jsonb,text)'::regprocedure) into def;
 if position(marker in def)=0 then
  for i in 1..array_length(origs,1) loop
   if (length(def)-length(replace(def,origs[i],'')))/length(origs[i])<>1 then raise exception 'Unexpected panda_save source at patch %; review migration 033',chr(64+i); end if;
   def:=replace(def,origs[i],repls[i]);
  end loop;
  execute def;
  select pg_get_functiondef('public.panda_save(jsonb,text)'::regprocedure) into def;
 end if;
 foreach i in array array[1,2,3] loop
  if position(repls[i] in def)=0 or position(origs[i] in def)>0 then raise exception 'panda_save check failed after migration 033 (patch %)',chr(64+i); end if;
 end loop;
 if def ~ 'data:image' then raise exception 'panda_save still accepts image data after migration 033'; end if;

 select pg_get_functiondef('panda_private.validate_studio_entry()'::regprocedure) into def;
 if position(s_marker in def)=0 then
  for i in 1..array_length(s_origs,1) loop
   if (length(def)-length(replace(def,s_origs[i],'')))/length(s_origs[i])<>1 then raise exception 'Unexpected validate_studio_entry source at patch %; review migration 033',chr(64+i); end if;
   def:=replace(def,s_origs[i],s_repls[i]);
  end loop;
  execute def;
  select pg_get_functiondef('panda_private.validate_studio_entry()'::regprocedure) into def;
 end if;
 foreach i in array array[1,2,3] loop
  if position(s_repls[i] in def)=0 then raise exception 'validate_studio_entry check failed after migration 033 (patch %)',chr(64+i); end if;
 end loop;
 if position('validate_photo_variants' in def)>0 then raise exception 'validate_studio_entry still calls validate_photo_variants after migration 033'; end if;
end $migration$;
-- The base64 validator has no caller left.
drop function if exists panda_private.validate_photo_variants(jsonb);

-- 5. A new path must already be stored --------------------------------------------------------------
-- Only paths that are new to the record are checked, so a file removed by hand never blocks other edits.
create or replace function panda_private.require_media() returns trigger
language plpgsql security definer set search_path='' as $$
declare r record; o_kind text; o_owner uuid; o_data jsonb;
begin
 if tg_op='UPDATE' then o_kind:=old.kind; o_owner:=old.owner_id; o_data:=old.data; end if;
 for r in select n.bucket,n.name from panda_private.media_refs(new.kind,new.owner_id,new.data) n
  except select o.bucket,o.name from panda_private.media_refs(o_kind,o_owner,o_data) o loop
  if not exists(select 1 from storage.objects x where x.bucket_id=r.bucket and x.name=r.name)
   or not exists(select 1 from storage.objects x where x.bucket_id=r.bucket and x.name=panda_private.media_thumb(r.name)) then
   raise exception 'An image did not finish uploading. Add it again.' using errcode='23503';
  end if;
 end loop;
 return new;
end $$;
drop trigger if exists panda_require_media on public.panda_records;
create trigger panda_require_media before insert or update on public.panda_records
for each row execute function panda_private.require_media();

-- 6. Paths that stop being referenced ----------------------------------------------------------------
create table if not exists panda_private.media_trash(
 bucket text not null check (bucket in ('progress-photos','coach-media')),
 name text not null,
 queued_at timestamptz not null default now(),
 primary key(bucket,name)
);
revoke all on panda_private.media_trash from public, anon, authenticated, service_role;
create or replace function panda_private.queue_removed_media() returns trigger
language plpgsql security definer set search_path='' as $$
declare n_kind text; n_owner uuid; n_data jsonb;
begin
 if tg_op='UPDATE' then n_kind:=new.kind; n_owner:=new.owner_id; n_data:=new.data; end if;
 insert into panda_private.media_trash(bucket,name)
 select gone.bucket, f.name from (
  select o.bucket,o.name from panda_private.media_refs(old.kind,old.owner_id,old.data) o
  except select n.bucket,n.name from panda_private.media_refs(n_kind,n_owner,n_data) n
 ) gone cross join lateral (values (gone.name),(panda_private.media_thumb(gone.name))) as f(name)
 on conflict (bucket,name) do nothing;
 return null;
end $$;
drop trigger if exists panda_queue_removed_media on public.panda_records;
create trigger panda_queue_removed_media after update or delete on public.panda_records
for each row execute function panda_private.queue_removed_media();

-- 7. Privileges -----------------------------------------------------------------------------------------
-- The storage rules call media_name_ok and is_client as the signed-in user; everything else is internal.
revoke all on function panda_private.media_name_ok(text,text), panda_private.media_in_folder(text,text,text),
 panda_private.media_thumb(text), panda_private.is_client(text), panda_private.media_refs(text,uuid,jsonb),
 panda_private.validate_progress_photo(jsonb,uuid), panda_private.validate_media_variants(jsonb,text),
 panda_private.require_media(), panda_private.queue_removed_media() from public, anon, authenticated;
grant execute on function panda_private.media_name_ok(text,text), panda_private.is_client(text) to authenticated;
commit;
