-- TRAIN WITH PANDA · Push notifications (039), and ending "stay signed in" sessions.
-- How a notification travels: a trigger on the saved record or message adds one row to push_queue; every 15
-- seconds pg_cron looks at the queue (push_kick) and, only when something is due, calls the Edge Function
-- panda-push, which takes the due rows, sends them to the person's devices and reports back.
--  * A save is never blocked or slowed by this: the triggers only insert a row, wait at most 250 ms for a lock,
--    make no network call, and swallow every error.
--  * No personal content is stored or sent: a queue row holds who, which kind of event and where a tap opens.
--    The wording is fixed in the function (supabase/functions/panda-push/handler.js).
--  * Everything is checked again when a row is taken: the account is active and not expired, the device's sign-in
--    still exists, the event is switched on for that device, and there is still something to tell (the message is
--    unread, the check-in still waits, the plan is still assigned and published).
-- Events: coach: message, checkin (submitted), intake (submitted), access (ends in 7 days, then 1 day).
--         client: message, checkin (reviewed), plan (published, updated or assigned).
-- Grouping: one waiting row per person, event and conversation. A conversation that was notified stays quiet until
-- it is read, or for an hour. Plan changes wait until 10 minutes after the last save (an hour at most).
-- Stopping: a subscription belongs to one sign-in (session). Signing out removes that device's; signing out of all
-- devices, a password reset, pausing, archiving and deleting remove all of the person's. Pausing and archiving also
-- end the account's sessions, so "Stay signed in" ends on every device. Sessions not used for 30 days are ended (push_housekeeping, hourly).
-- The two cron jobs are created by panda_private.push_schedule(url), run through npm run push:schedule:<env>.
-- Stops with "review migration 039", changing nothing, if 017 or 022 is missing. Safe to re-run.
begin;

do $migration$
begin
 if to_regclass('public.panda_chat_reads') is null then raise exception 'Migration 017 (chat) is not installed; review migration 039'; end if;
 if to_regprocedure('panda_private.access_ends_at(date,text)') is null then raise exception 'Migration 022 (client timezone) is not installed; review migration 039'; end if;
end $migration$;

-- 1. Tables (reached only through the functions below) ------------------------------------------------------
create table if not exists panda_private.push_subscriptions(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 session_id uuid not null,
 -- The four push services browsers use. Nothing else is accepted, so the function never calls another address.
 endpoint text not null unique check (length(endpoint)<=1000 and endpoint ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)+push\.services\.mozilla\.com|([a-z0-9-]+\.)+notify\.windows\.com|([a-z0-9-]+\.)+push\.apple\.com)/[!-~]+$'),
 p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
 auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
 language text not null default 'en' check (language in ('en','ar')),
 events text[] not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user on panda_private.push_subscriptions(user_id);
create table if not exists panda_private.push_queue(
 id bigint generated always as identity primary key,
 user_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 event text not null check (event in ('message','checkin','intake','access','plan')),
 ref text not null default '',            -- message: the conversation; otherwise empty
 pages text[] not null default '{}',      -- plan: training, cardio, nutrition
 version integer not null default 1,      -- goes up when the same event happens again while the row waits
 due_at timestamptz not null,
 created_at timestamptz not null default now(),
 claimed_at timestamptz,
 attempts integer not null default 0,
 sent uuid[] not null default '{}',       -- devices already reached, when others are tried again
 through_id bigint,                       -- message: the newest message this notification covers
 unique (user_id,event,ref)
);
create index if not exists push_queue_due on panda_private.push_queue(due_at);
-- The last notification per conversation, for "quiet until read, or for an hour".
create table if not exists panda_private.push_shown(
 user_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 thread_id uuid not null references public.panda_chat_threads(id) on delete cascade,
 through_id bigint not null,
 shown_at timestamptz not null default now(),
 primary key (user_id,thread_id)
);
create index if not exists push_shown_thread on panda_private.push_shown(thread_id);
-- Which "access ends soon" notices were already given, per client, last day and level (7 days, 1 day).
create table if not exists panda_private.push_access_notices(
 client_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 expires_on date not null,
 level integer not null check (level in (1,7)),
 primary key (client_id,expires_on,level)
);
-- The function's address, the hash of its key (the key itself is in Vault), and the day access was last checked.
create table if not exists panda_private.push_settings(
 id integer primary key default 1 check (id=1),
 url text,
 key_hash bytea check (length(key_hash)=32),
 access_checked_on date
);
revoke all on panda_private.push_subscriptions, panda_private.push_queue, panda_private.push_shown,
 panda_private.push_access_notices, panda_private.push_settings from public, anon, authenticated, service_role;

-- 2. Helpers --------------------------------------------------------------------------------------------------
create or replace function panda_private.push_events(p_role text) returns text[]
language sql immutable set search_path='' as $$
 select case when p_role='coach' then array['message','checkin','intake','access'] else array['message','checkin','plan'] end
$$;
-- Does this sign-in still exist? Signing out and an admin password change delete it from auth.sessions.
create or replace function panda_private.session_live(p_session uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare found_it boolean;
begin
 if to_regclass('auth.sessions') is null then return true; end if;
 execute 'select exists(select 1 from auth.sessions where id=$1 and (not_after is null or not_after>now()))' into found_it using p_session;
 return found_it;
end $$;
-- Adds an event for one person, or folds it into the one already waiting. People without a device get no row.
create or replace function panda_private.push_add(p_user uuid, p_event text, p_ref text default '', p_page text default null, p_delay interval default interval '10 seconds') returns void
language sql volatile security definer set search_path='' as $$
 insert into panda_private.push_queue as q(user_id,event,ref,pages,due_at)
 select p_user,p_event,p_ref,case when p_page is null then '{}'::text[] else array[p_page] end,now()+p_delay
 where exists(select 1 from panda_private.push_subscriptions s where s.user_id=p_user and p_event=any(s.events))
 on conflict (user_id,event,ref) do update set version=q.version+1,
  pages=case when p_page is null or p_page=any(q.pages) then q.pages else q.pages||p_page end,
  due_at=case when p_event='plan' then least(now()+p_delay,q.created_at+interval '1 hour') else q.due_at end
$$;

-- 3. The triggers. Each swallows its own errors: a notification may be lost, a save never is. -------------------
create or replace function panda_private.push_on_message() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='250ms' as $$
begin
 begin
  perform panda_private.push_add(case when t.coach_id=new.sender_id then t.client_id else t.coach_id end,'message',t.id::text)
  from public.panda_chat_threads t where t.id=new.thread_id;
 exception when others then raise warning 'push: message not queued (%)',sqlstate; end;
 return null;
end $$;
drop trigger if exists panda_push_message on public.panda_chat_messages;
create trigger panda_push_message after insert on public.panda_chat_messages
for each row execute function panda_private.push_on_message();

create or replace function panda_private.push_on_record() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='250ms' as $$
declare was text:=case when tg_op='UPDATE' then old.data->>'status' end; now_is text:=new.data->>'status'; me uuid:=auth.uid();
begin
 begin
  if new.kind in ('checkins','client_intake') and now_is='submitted' and was is distinct from now_is then
   perform panda_private.push_add(a.user_id,case new.kind when 'checkins' then 'checkin' else 'intake' end)
   from public.panda_accounts a where a.role='coach' and a.active and a.user_id is distinct from me;
  elsif new.kind='checkins' and now_is='reviewed' and was is distinct from now_is then
   perform panda_private.push_add(new.owner_id,'checkin');
  elsif tg_op='UPDATE' and new.kind='clients' then
   -- A plan was assigned (it is checked for being published when the notification is sent).
   perform panda_private.push_add(new.owner_id,'plan','',x.page,interval '10 minutes')
   from (values ('program_id','training'),('cardio_id','cardio'),('nutrition_id','nutrition')) x(field,page)
   where coalesce(new.data->>x.field,'')<>'' and new.data->>x.field is distinct from old.data->>x.field;
  elsif tg_op='UPDATE' and new.kind in ('programs','nutrition_plans') and now_is='published'
   and (new.data-'versions'-'version') is distinct from (old.data-'versions'-'version') then
   perform panda_private.push_add(c.owner_id,'plan','',x.page,interval '10 minutes')
   from (values ('programs','program_id','training'),('programs','cardio_id','cardio'),('nutrition_plans','nutrition_id','nutrition')) x(kind,field,page)
   join public.panda_records c on c.kind='clients' and c.data->>x.field=new.id
   where x.kind=new.kind;
  end if;
 exception when others then raise warning 'push: % not queued (%)',new.kind,sqlstate; end;
 return null;
end $$;
drop trigger if exists panda_push_record on public.panda_records;
create trigger panda_push_record after insert or update on public.panda_records
for each row when (new.kind in ('checkins','client_intake','clients','programs','nutrition_plans')) execute function panda_private.push_on_record();

-- A password reset (session_cutoff moves) removes the person's devices. Pausing or archiving does too, and ends
-- their sessions, so a device that stayed signed in is signed out even if access is given back later.
-- (Supabase Auth itself ends the sessions when a password is reset; deleting an account cascades.)
create or replace function panda_private.push_on_account() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='2s' as $$
begin
 begin
  delete from panda_private.push_subscriptions where user_id=new.user_id;
  delete from panda_private.push_queue where user_id=new.user_id;
 exception when others then raise warning 'push: devices not removed (%)',sqlstate; end;
 if old.active and not new.active and to_regclass('auth.sessions') is not null then
  begin execute 'delete from auth.sessions where user_id=$1' using new.user_id;
  exception when others then raise warning 'sessions not ended (%)',sqlstate; end;
 end if;
 return null;
end $$;
drop trigger if exists panda_push_account on public.panda_accounts;
create trigger panda_push_account after update of active, session_cutoff on public.panda_accounts
for each row when ((old.active and not new.active) or old.session_cutoff is distinct from new.session_cutoff) execute function panda_private.push_on_account();

-- 4. The device's own RPCs ---------------------------------------------------------------------------------------
create or replace function public.panda_push_save(p_endpoint text, p_p256dh text, p_auth text, p_language text, p_events text[]) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare me uuid:=auth.uid(); sid uuid:=nullif(auth.jwt()->>'session_id','')::uuid; mine text[]; chosen text[];
begin
 if not panda_private.ready() or sid is null then raise exception 'Account unavailable. Sign in again.' using errcode='42501'; end if;
 select panda_private.push_events(a.role) into mine from public.panda_accounts a where a.user_id=me;
 select coalesce(array_agg(e order by array_position(mine,e)),'{}') into chosen from unnest(mine) e where e=any(coalesce(p_events,mine));
 begin
  insert into panda_private.push_subscriptions as s(user_id,session_id,endpoint,p256dh,auth,language,events)
  values(me,sid,p_endpoint,p_p256dh,p_auth,case when p_language='ar' then 'ar' else 'en' end,chosen)
  on conflict (endpoint) do update set user_id=excluded.user_id,session_id=excluded.session_id,p256dh=excluded.p256dh,auth=excluded.auth,language=excluded.language,events=excluded.events,updated_at=now();
 exception when check_violation or not_null_violation then raise exception 'This browser cannot receive notifications from the portal.' using errcode='22023'; end;
 -- At most 10 devices each: the ones not used for longest go.
 delete from panda_private.push_subscriptions s where s.user_id=me and s.id not in (select x.id from panda_private.push_subscriptions x where x.user_id=me order by x.updated_at desc,(x.endpoint=p_endpoint) desc limit 10);
 return jsonb_build_object('events',to_jsonb(chosen));
end $$;

-- After signing in or opening the portal: ties the device to this sign-in. Null when it is not switched on here
-- (never, removed, or it was another person's: theirs is removed, so a shared browser never shows their events).
create or replace function public.panda_push_sync(p_endpoint text, p_language text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare me uuid:=auth.uid(); sid uuid:=nullif(auth.jwt()->>'session_id','')::uuid; kept text[];
begin
 if not panda_private.ready() or sid is null then raise exception 'Account unavailable. Sign in again.' using errcode='42501'; end if;
 delete from panda_private.push_subscriptions where endpoint=p_endpoint and user_id<>me;
 update panda_private.push_subscriptions set session_id=sid,language=case when p_language='ar' then 'ar' else 'en' end,updated_at=now()
 where endpoint=p_endpoint and user_id=me returning events into kept;
 return case when kept is null then null else jsonb_build_object('events',to_jsonb(kept)) end;
end $$;

-- Switches off this device, or (no address) every device of the signed-in person (sign out of all devices). Works for
-- an expired or paused account too; it only removes the caller's own rows.
create or replace function public.panda_push_off(p_endpoint text default null) returns void
language plpgsql volatile security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Sign in first.' using errcode='42501'; end if;
 delete from panda_private.push_subscriptions where user_id=auth.uid() and (p_endpoint is null or endpoint=p_endpoint);
end $$;

-- 5. Taking and finishing queue rows (service role: the Edge Function) ---------------------------------------------
-- Where a tap on this row opens, or null when there is nothing to tell any more.
create or replace function panda_private.push_target(q panda_private.push_queue, p_role text) returns text
language plpgsql stable security definer set search_path='' as $$
declare t public.panda_chat_threads; seen bigint; shown panda_private.push_shown; pages text[];
begin
 if q.event='message' then
  select * into t from public.panda_chat_threads x where x.id::text=q.ref;
  select r.through_id into seen from public.panda_chat_reads r where r.thread_id=t.id and r.user_id=q.user_id;
  if not exists(select 1 from public.panda_chat_messages m where m.thread_id=t.id and m.sender_id<>q.user_id and m.id>coalesce(seen,0)) then return null; end if;
  select * into shown from panda_private.push_shown s where s.user_id=q.user_id and s.thread_id=t.id;
  -- A second try for the remaining devices is not held back by the first.
  if q.attempts=0 and shown.shown_at>now()-interval '1 hour' and coalesce(seen,0)<shown.through_id then return null; end if;
  return '#/messages?peer='||case when t.coach_id=q.user_id then t.client_id else t.coach_id end;
 elsif q.event='checkin' and p_role='coach' then
  return case when exists(select 1 from public.panda_records r where r.kind='checkins' and r.data->>'status'='submitted') then '#/reviews' end;
 elsif q.event='checkin' then
  return case when exists(select 1 from public.panda_records r where r.kind='checkins' and r.owner_id=q.user_id and r.data->>'status'='reviewed') then '#/checkins' end;
 elsif q.event='intake' then
  return case when exists(select 1 from public.panda_records r where r.kind='client_intake' and r.data->>'status'='submitted') then '#/clients' end;
 elsif q.event='access' then return '#/coach';
 elsif q.event='plan' then
  -- Only pages whose plan is still assigned, published and in the client's package.
  select array_agg(x.page) into pages
  from (values ('training','program_id','programs','training'),('cardio','cardio_id','programs','training'),('nutrition','nutrition_id','nutrition_plans','nutrition')) x(page,field,kind,feature)
  join public.panda_records c on c.kind='clients' and c.owner_id=q.user_id
  join public.panda_records p on p.kind=x.kind and p.id=c.data->>x.field and p.data->>'status'='published'
  join public.panda_records k on k.kind='packages' and k.id=c.data->>'package_id' and k.data->'features' ? x.feature
  where x.page=any(q.pages);
  return case cardinality(pages) when 1 then '#/'||pages[1] else case when pages is not null then '#/dashboard' end end;
 end if;
 return null;
end $$;

-- Hands out due rows with the devices to send to. A row is held for 2 minutes; if the function dies, it is due again.
create or replace function public.panda_push_take(p_limit integer default 20) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare q panda_private.push_queue; a public.panda_accounts; devices jsonb; target text; rows jsonb:='[]';
begin
 for q in select * from panda_private.push_queue x where x.due_at<=now() and (x.claimed_at is null or x.claimed_at<now()-interval '2 minutes')
  order by x.due_at limit least(greatest(coalesce(p_limit,20),1),100) for update skip locked loop
  select * into a from public.panda_accounts x where x.user_id=q.user_id and x.active and not x.must_change_password
   and (x.access_expires_on is null or now()<panda_private.access_ends_at(x.access_expires_on,coalesce(x.timezone,panda_private.default_timezone())));
  target:=case when a.user_id is not null and q.created_at>now()-interval '1 day' and q.attempts<5 then panda_private.push_target(q,a.role) end;
  devices:=null;
  if target is not null then
   select jsonb_agg(jsonb_build_object('id',s.id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth,'language',s.language)) into devices
   from panda_private.push_subscriptions s where s.user_id=q.user_id and q.event=any(s.events) and s.id<>all(q.sent) and panda_private.session_live(s.session_id);
  end if;
  if devices is null then delete from panda_private.push_queue where id=q.id; continue; end if;
  -- attempts counts here, so a row whose sending crashes the function is dropped after five tries.
  update panda_private.push_queue set claimed_at=now(),attempts=q.attempts+1,
   through_id=case when q.event='message' then (select max(m.id) from public.panda_chat_messages m where m.thread_id::text=q.ref) end where id=q.id;
  rows:=rows||jsonb_build_object('id',q.id,'version',q.version,'event',q.event,'role',a.role,'ref',q.ref,'url',target,'devices',devices);
 end loop;
 return rows;
end $$;

-- After sending: p_sent the devices reached, p_gone the addresses the push service no longer knows, p_retry whether
-- some should be tried again (after 1, 5, 15 and 60 minutes).
create or replace function public.panda_push_done(p_id bigint, p_version integer, p_sent uuid[], p_gone uuid[], p_retry boolean) returns void
language plpgsql volatile security definer set search_path='' as $$
declare q panda_private.push_queue;
begin
 delete from panda_private.push_subscriptions where id=any(coalesce(p_gone,'{}'));
 select * into q from panda_private.push_queue where id=p_id for update;
 if q.id is null then return; end if;
 if q.event='message' and cardinality(coalesce(p_sent,'{}'))>0 and q.through_id is not null then
  insert into panda_private.push_shown(user_id,thread_id,through_id)
  select q.user_id,t.id,q.through_id from public.panda_chat_threads t where t.id::text=q.ref
  on conflict (user_id,thread_id) do update set through_id=excluded.through_id,shown_at=now();
 end if;
 if q.version<>p_version then
  -- It happened again while this one was being sent: start afresh.
  update panda_private.push_queue set claimed_at=null,attempts=0,sent='{}',created_at=now() where id=q.id;
 elsif p_retry and q.attempts<5 then
  update panda_private.push_queue set claimed_at=null,sent=q.sent||coalesce(p_sent,'{}'),
   due_at=now()+make_interval(mins=>(array[1,5,15,60])[least(q.attempts,4)]) where id=q.id;
 else delete from panda_private.push_queue where id=q.id; end if;
end $$;

-- 6. The hourly job -------------------------------------------------------------------------------------------------
-- Once a day, from 08:00 in the coach's time zone: clients whose last day is at most 7 days, then at most 1 day, away.
-- One notification for all of them.
create or replace function panda_private.push_access_check(p_at timestamptz default now()) returns integer
language plpgsql volatile security definer set search_path='' as $$
declare tz text:=panda_private.default_timezone(); today date:=(p_at at time zone tz)::date; n integer;
begin
 if extract(hour from p_at at time zone tz) not between 8 and 19 then return 0; end if;
 insert into panda_private.push_settings(id) values(1) on conflict do nothing;
 update panda_private.push_settings set access_checked_on=today where id=1 and access_checked_on is distinct from today;
 if not found then return 0; end if;
 delete from panda_private.push_access_notices where expires_on<today-30;
 insert into panda_private.push_access_notices(client_id,expires_on,level)
 select a.user_id,a.access_expires_on,case when d.days<=1 then 1 else 7 end from public.panda_accounts a
 cross join lateral (select a.access_expires_on-panda_private.local_today(coalesce(a.timezone,tz),p_at) days) d
 where a.role='client' and a.active and d.days between 0 and 7
 on conflict do nothing;
 get diagnostics n=row_count;
 if n>0 then perform panda_private.push_add(a.user_id,'access') from public.panda_accounts a where a.role='coach' and a.active; end if;
 return n;
end $$;
-- Also ends sessions unused for 30 days (an open portal renews its session every hour), which is what limits "Stay
-- signed in" on the server, and removes devices whose sign-in ended 30 days ago and old cron history.
create or replace function panda_private.push_housekeeping() returns void
language plpgsql volatile security definer set search_path='' as $$
begin
 begin perform panda_private.push_access_check(); exception when others then raise warning 'push: access check failed (%)',sqlstate; end;
 begin
  if to_regclass('auth.sessions') is not null then
   execute 'delete from auth.sessions where greatest(created_at,coalesce(refreshed_at at time zone ''utc'',created_at))<now()-interval ''30 days''';
  end if;
 exception when others then raise warning 'old sessions not ended (%)',sqlstate; end;
 delete from panda_private.push_subscriptions s where s.updated_at<now()-interval '30 days' and not panda_private.session_live(s.session_id);
 delete from panda_private.push_queue where created_at<now()-interval '2 days';
 begin
  if to_regclass('cron.job_run_details') is not null then
   execute 'delete from cron.job_run_details d using cron.job j where j.jobid=d.jobid and j.jobname like ''panda-push-%'' and d.end_time<now()-interval ''1 day''';
  end if;
 exception when others then raise warning 'cron history not cleared (%)',sqlstate; end;
end $$;

-- 7. Calling the function -----------------------------------------------------------------------------------------------
create or replace function public.panda_push_authorized(p_key text) returns boolean
language sql stable security definer set search_path='' as $$
 select length(coalesce(p_key,''))>=32 and exists(select 1 from panda_private.push_settings s where s.key_hash=sha256(convert_to(p_key,'UTF8')))
$$;
-- Every 15 seconds: does nothing unless a row is due, so an idle portal makes no calls.
create or replace function panda_private.push_kick() returns void
language plpgsql volatile security definer set search_path='' as $$
declare target text; k text;
begin
 if not exists(select 1 from panda_private.push_queue x where x.due_at<=now() and (x.claimed_at is null or x.claimed_at<now()-interval '2 minutes')) then return; end if;
 select url into target from panda_private.push_settings;
 if target is null then return; end if;
 execute 'select decrypted_secret from vault.decrypted_secrets where name=''panda_push_key''' into k;
 execute 'select net.http_post(url:=$1,body:=''{}''::jsonb,headers:=jsonb_build_object(''Content-Type'',''application/json'',''x-panda-push-key'',$2::text),timeout_milliseconds:=60000)' using target,k;
end $$;
-- Creates (or replaces) the key and the two cron jobs. Run by npm run push:schedule:<env>.
create or replace function panda_private.push_schedule(p_url text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare k text:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''); sid uuid;
begin
 if p_url !~ '^https://[a-z]{20}\.supabase\.co/functions/v1/panda-push$' then
  raise exception 'Use https://<project ref>.supabase.co/functions/v1/panda-push' using errcode='22023';
 end if;
 if not exists(select 1 from pg_namespace where nspname='vault') then raise exception 'Vault is not available in this database' using errcode='0A000'; end if;
 execute 'create extension if not exists pg_net with schema extensions';
 execute 'create extension if not exists pg_cron';
 execute 'select id from vault.secrets where name=$1' into sid using 'panda_push_key';
 if sid is null then execute 'select vault.create_secret($1,$2,$3)' using k,'panda_push_key','Key for the scheduled panda-push call';
 else execute 'select vault.update_secret($1,$2)' using sid,k; end if;
 insert into panda_private.push_settings(id,url,key_hash) values(1,p_url,sha256(convert_to(k,'UTF8')))
  on conflict (id) do update set url=excluded.url,key_hash=excluded.key_hash;
 execute 'select cron.schedule($1,$2,$3)' using 'panda-push-send','15 seconds','select panda_private.push_kick()';
 execute 'select cron.schedule($1,$2,$3)' using 'panda-push-hourly','7 * * * *','select panda_private.push_housekeeping()';
 return jsonb_build_object('url',p_url,'jobs',jsonb_build_array('panda-push-send every 15 seconds','panda-push-hourly at minute 7'));
end $$;

-- 8. Privileges -----------------------------------------------------------------------------------------------------------
revoke all on function panda_private.push_events(text), panda_private.session_live(uuid), panda_private.push_add(uuid,text,text,text,interval),
 panda_private.push_on_message(), panda_private.push_on_record(), panda_private.push_on_account(),
 panda_private.push_target(panda_private.push_queue,text), panda_private.push_access_check(timestamptz), panda_private.push_housekeeping(),
 panda_private.push_kick(), panda_private.push_schedule(text) from public, anon, authenticated, service_role;
revoke all on function public.panda_push_save(text,text,text,text,text[]), public.panda_push_sync(text,text), public.panda_push_off(text),
 public.panda_push_authorized(text), public.panda_push_take(integer), public.panda_push_done(bigint,integer,uuid[],uuid[],boolean) from public, anon, authenticated;
grant execute on function public.panda_push_save(text,text,text,text,text[]), public.panda_push_sync(text,text), public.panda_push_off(text) to authenticated;
grant execute on function public.panda_push_authorized(text), public.panda_push_take(integer), public.panda_push_done(bigint,integer,uuid[],uuid[],boolean) to service_role;
commit;
