-- TRAIN WITH PANDA · Who added a progress photo (034).
-- Every photos record carries uploaded_by: 'client' or 'coach'. The database sets it from the signed-in
-- account when the record is created: 'client' when the signed-in user is the photo's owner, 'coach' when
-- it is the coach. Whatever a caller sends is discarded, and later saves keep the first value. A save by
-- anyone else (no signed-in client or coach) is refused. The coach sees it on each photo.
-- Re-runs: safe. Migration 033 re-creates validate_progress_photo without uploaded_by: if 033 is ever
-- re-run, re-run this one afterwards.
begin;

-- uploaded_by may be sent (a page re-saving a record it loaded), but its value is replaced below.
create or replace function panda_private.validate_progress_photo(b jsonb, owner uuid) returns void
language plpgsql set search_path='' as $$
begin
 if b ? 'data' then raise exception 'Progress photos are now uploaded as files. Reload the page and add the photo again.'; end if;
 if exists(select 1 from jsonb_object_keys(b) as x(f) where x.f not in ('id','client_id','date','pose','path','uploaded_by')) then raise exception 'Invalid progress photo'; end if;
 if owner is null or not panda_private.media_in_folder('progress-photos',b->>'path',owner::text) then raise exception 'Invalid progress photo'; end if;
end $$;

create or replace function panda_private.stamp_photo_uploader() returns trigger
language plpgsql security definer set search_path='' as $$
declare who text;
begin
 if tg_op='UPDATE' then
  if old.data ? 'uploaded_by' then new.data:=new.data||jsonb_build_object('uploaded_by',old.data->'uploaded_by');
  else new.data:=new.data-'uploaded_by'; end if;
  return new;
 end if;
 who:=case when auth.uid() is not null and auth.uid()=new.owner_id then 'client' when panda_private.coach() then 'coach' end;
 if who is null then raise exception 'Only the client or the coach can add a progress photo' using errcode='42501'; end if;
 new.data:=new.data||jsonb_build_object('uploaded_by',who);
 return new;
end $$;
drop trigger if exists panda_photo_uploader on public.panda_records;
create trigger panda_photo_uploader before insert or update on public.panda_records
for each row when (new.kind='photos') execute function panda_private.stamp_photo_uploader();

revoke all on function panda_private.validate_progress_photo(jsonb,uuid), panda_private.stamp_photo_uploader() from public, anon, authenticated;
commit;
