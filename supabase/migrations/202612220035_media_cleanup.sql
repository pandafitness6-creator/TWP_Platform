-- TRAIN WITH PANDA · Removing stored files, and deleting a client with all their data.
--
-- SQL cannot delete files in Storage (Supabase's storage.protect_delete refuses it), so files are deleted
-- through the Storage API in two ways:
--  1. Straight away, by the portal, after the record that used the file is saved (16-cloud.js), for the
--     paths panda_media_unused says no record uses any more.
--  2. As a safety net, by the Edge Function panda-media-sweep (with the secret key), on a schedule:
--     - every 15 minutes: the paths migration 033 queued in panda_private.media_trash, unless a record uses
--       the path again (panda_media_trash_take). A path leaves the queue only once its file is gone
--       (panda_media_trash_done), so a failed delete is tried again next time.
--     - once a day: files older than 24 hours that no record uses (panda_media_orphans), for example an
--       upload whose save never finished. Younger files are never touched: an upload in progress stores
--       its files before the record.
--     The schedule (pg_cron + pg_net) is created by panda_private.media_sweep_schedule(url), run through
--     npm run media:schedule:dev|prod, not by this migration: it needs the project's own function URL.
--
-- "Delete client and all data" (panda_delete_client): the coach types the client's name; in one
-- transaction the client's invoices move to the coach with a copy of the client's name and email (and are
-- read-only from then on), the coach's activity log gets one entry (who: the coach, when, which account:
-- username and user id; no health data), and the Auth user is deleted. Everything else the client owned
-- goes with it through the existing cascades: account, records (profile, intake, check-ins, measurements,
-- photos records, drafts, notes, recipe assignments), events, chat, setup tokens. Website orders
-- (panda_signups) have no link to the account and are kept unchanged. Migration 033's trigger queues the
-- client's photo paths; the portal deletes the client's folder right away and the sweep removes anything
-- left. Safe to re-run.
begin;

-- 1. References ---------------------------------------------------------------------------------------
-- The main file of a thumbnail path ("….thumb.jpg" -> "….jpg"); other paths unchanged.
create or replace function panda_private.media_main(name text) returns text
language sql immutable set search_path='' as $$ select regexp_replace(name,'\.thumb(\.(jpg|webp))$','\1') $$;

-- Every file a record uses now (main paths; a thumbnail is in use when its main file is).
create or replace function panda_private.media_in_use() returns table(bucket text, name text)
language sql stable security definer set search_path='' as $$
 select distinct r.bucket,r.name from public.panda_records p
  cross join lateral panda_private.media_refs(p.kind,p.owner_id,p.data) r
  where p.kind='photos' or p.owner_id is null or p.kind='recipe_assignments'
$$;

-- For the portal, after a save: which of these paths no record uses any more (so it can delete those files
-- straight away). Signed-in, ready accounts only; at most 200 paths; it answers nothing about other paths.
create or replace function public.panda_media_unused(p_paths text[]) returns text[]
language plpgsql stable security definer set search_path='' as $$
begin
 if not panda_private.ready() then raise exception 'Access denied' using errcode='42501'; end if;
 if coalesce(cardinality(p_paths),0)>200 then raise exception 'Too many paths' using errcode='22023'; end if;
 return coalesce((select array_agg(distinct x.p order by x.p) from unnest(p_paths) x(p)
  where (panda_private.media_name_ok('progress-photos',x.p) or panda_private.media_name_ok('coach-media',x.p)) and x.p !~ '\.thumb\.'
   and not exists(select 1 from panda_private.media_in_use() u where u.name=x.p)),'{}');
end $$;

-- 2. The queue (service role only) -----------------------------------------------------------------------
-- Drops queued paths that a record uses again, then returns the oldest queued paths to delete.
create or replace function public.panda_media_trash_take(p_limit integer default 500) returns table(bucket text, name text)
language plpgsql volatile security definer set search_path='' as $$
begin
 delete from panda_private.media_trash t using panda_private.media_in_use() u
  where u.bucket=t.bucket and u.name=panda_private.media_main(t.name);
 return query select t.bucket,t.name from panda_private.media_trash t
  order by t.queued_at,t.bucket,t.name limit least(greatest(coalesce(p_limit,500),1),1000);
end $$;

-- After the Storage API delete: removes from the queue only the paths whose file is really gone.
create or replace function public.panda_media_trash_done(p_bucket text, p_names text[]) returns integer
language plpgsql volatile security definer set search_path='' as $$
declare n integer;
begin
 delete from panda_private.media_trash t where t.bucket=p_bucket and t.name=any(coalesce(p_names,'{}'))
  and not exists(select 1 from storage.objects o where o.bucket_id=t.bucket and o.name=t.name);
 get diagnostics n=row_count;return n;
end $$;

-- Files in either bucket that are more than 24 hours old and that no record uses.
create or replace function public.panda_media_orphans(p_limit integer default 1000) returns table(bucket text, name text)
language sql stable security definer set search_path='' as $$
 select o.bucket_id::text,o.name::text from storage.objects o
  where o.bucket_id in ('progress-photos','coach-media') and o.created_at < now()-interval '24 hours'
   and not exists(select 1 from panda_private.media_in_use() u where u.bucket=o.bucket_id and u.name=panda_private.media_main(o.name))
  order by o.created_at,o.name limit least(greatest(coalesce(p_limit,1000),1),1000)
$$;

-- 3. The sweep's own key -----------------------------------------------------------------------------------
-- The scheduled call sends a random key kept in Vault; only its SHA-256 is here. The function asks the
-- database whether the key it received is the right one, so the key works for nothing but the sweep.
create table if not exists panda_private.media_sweep_auth(
 id integer primary key default 1 check (id=1),
 key_hash bytea not null check (length(key_hash)=32),
 created_at timestamptz not null default now()
);
revoke all on panda_private.media_sweep_auth from public, anon, authenticated, service_role;
create or replace function public.panda_media_sweep_authorized(p_key text) returns boolean
language sql stable security definer set search_path='' as $$
 select length(coalesce(p_key,''))>=32 and exists(select 1 from panda_private.media_sweep_auth a where a.key_hash=sha256(convert_to(p_key,'UTF8')))
$$;

-- Creates (or replaces) the key and the two scheduled calls. Run by npm run media:schedule:<env> with the
-- project's function URL. Needs pg_cron, pg_net and Vault (Supabase); turns on pg_cron and pg_net.
create or replace function panda_private.media_sweep_schedule(p_url text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare k text:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''); sid uuid; cmd text; job text;
begin
 if p_url !~ '^https://[a-z]{20}\.supabase\.co/functions/v1/panda-media-sweep$' then
  raise exception 'Use https://<project ref>.supabase.co/functions/v1/panda-media-sweep' using errcode='22023';
 end if;
 if not exists(select 1 from pg_namespace where nspname='vault') then raise exception 'Vault is not available in this database' using errcode='0A000'; end if;
 execute 'create extension if not exists pg_net with schema extensions';
 execute 'create extension if not exists pg_cron';
 execute 'select id from vault.secrets where name=$1' into sid using 'panda_media_sweep_key';
 if sid is null then execute 'select vault.create_secret($1,$2,$3)' using k,'panda_media_sweep_key','Key for the scheduled panda-media-sweep call';
 else execute 'select vault.update_secret($1,$2)' using sid,k; end if;
 insert into panda_private.media_sweep_auth(id,key_hash,created_at) values(1,sha256(convert_to(k,'UTF8')),now())
  on conflict (id) do update set key_hash=excluded.key_hash,created_at=excluded.created_at;
 foreach job in array array['queue','orphans'] loop
  cmd:=format($c$select net.http_post(url:=%L,body:=%L::jsonb,headers:=jsonb_build_object('Content-Type','application/json','x-panda-sweep-key',(select decrypted_secret from vault.decrypted_secrets where name='panda_media_sweep_key')),timeout_milliseconds:=120000)$c$,
   p_url,json_build_object('task',job)::text);
  execute 'select cron.schedule($1,$2,$3)' using 'panda-media-sweep-'||job,case job when 'queue' then '*/15 * * * *' else '17 3 * * *' end,cmd;
 end loop;
 return jsonb_build_object('url',p_url,'jobs',jsonb_build_array('panda-media-sweep-queue every 15 minutes','panda-media-sweep-orphans daily at 03:17 UTC'));
end $$;

-- 4. Invoices of a deleted client are read-only -------------------------------------------------------------
create or replace function panda_private.lock_deleted_client_invoice() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.kind='invoices' and old.data ? 'client_deleted' then
  raise exception 'This invoice belongs to a deleted client and cannot be changed.' using errcode='42501';
 end if;
 return new;
end $$;
drop trigger if exists panda_lock_deleted_client_invoice on public.panda_records;
create trigger panda_lock_deleted_client_invoice before update on public.panda_records
for each row when (old.kind='invoices') execute function panda_private.lock_deleted_client_invoice();

-- 5. Delete client and all data (the coach) --------------------------------------------------------------
create or replace function public.panda_delete_client(p_user uuid, p_name text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare me uuid:=auth.uid(); acc public.panda_accounts; prof jsonb; expected text; typed text; kept integer; files text[];
begin
 if not panda_private.coach() then raise exception 'Coach access required.' using errcode='42501'; end if;
 select * into acc from public.panda_accounts a where a.user_id=p_user for update;
 if acc.user_id is null or acc.role<>'client' or acc.user_id=me then raise exception 'Choose an existing client.' using errcode='P0002'; end if;
 select r.data into prof from public.panda_records r where r.kind='clients' and r.id=p_user::text;
 expected:=regexp_replace(btrim(coalesce(nullif(btrim(prof->>'name'),''),acc.username)),'\s+',' ','g');
 typed:=regexp_replace(btrim(coalesce(p_name,'')),'\s+',' ','g');
 if typed<>expected then raise exception 'Type the client''s name exactly as shown to confirm.' using errcode='22023'; end if;
 -- Invoices are kept: they move to the coach with the client's name and email, and are locked (section 4).
 update public.panda_records r set owner_id=me,revision=r.revision+1,updated_at=now(),
  data=r.data||jsonb_build_object('client_deleted',jsonb_build_object('name',expected,'email',coalesce(prof->>'email',''),'at',to_char(now() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS"Z"')))
  where r.kind='invoices' and r.owner_id=p_user;
 get diagnostics kept=row_count;
 select coalesce(array_agg(o.name::text order by o.name),'{}') into files from storage.objects o
  where o.bucket_id='progress-photos' and o.name like p_user::text||'/%';
 -- The activity log: who (actor), when (at), which account. No name, email or health data.
 insert into public.panda_events(actor_id,owner_id,label)
  values(me,null,format('Deleted client account %s (user id %s) and all their data',acc.username,p_user));
 delete from auth.users u where u.id=p_user;
 return jsonb_build_object('username',acc.username,'invoices_kept',kept,'files',to_jsonb(files));
end $$;

-- 6. Privileges ---------------------------------------------------------------------------------------------
revoke all on function panda_private.media_main(text), panda_private.media_in_use(), panda_private.media_sweep_schedule(text),
 panda_private.lock_deleted_client_invoice() from public, anon, authenticated;
revoke all on function public.panda_media_trash_take(integer), public.panda_media_trash_done(text,text[]), public.panda_media_orphans(integer),
 public.panda_media_sweep_authorized(text), public.panda_delete_client(uuid,text), public.panda_media_unused(text[]) from public, anon, authenticated;
grant execute on function public.panda_media_trash_take(integer), public.panda_media_trash_done(text,text[]), public.panda_media_orphans(integer),
 public.panda_media_sweep_authorized(text) to service_role;
grant execute on function public.panda_delete_client(uuid,text), public.panda_media_unused(text[]) to authenticated;
commit;
