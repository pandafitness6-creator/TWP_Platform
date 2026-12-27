-- TRAIN WITH PANDA · Recovery email and "Forgot password" for clients (037).
-- The website emails the link; the portal issues it and sets the password (panda-signup, actions
-- request_reset, check_reset, complete_reset).
--  1. panda_recovery_emails: the one address a client's reset link goes to. Unique. Not the contact email on
--     the client's profile: a client can edit that one and two clients may share it. Only the coach sets or
--     changes it (panda_set_recovery_email). Website clients get their order email when they have set a
--     password (trigger on panda_signups; clients who already did are filled in below).
--  2. panda_reset_tokens: SHA-256 of one-time links, 60 minutes. Separate from panda_setup_tokens, because
--     finishing a setup link starts the access period and refuses clients who already have a password.
--     A reset writes panda_accounts.must_change_password and session_cutoff, and nothing else about the
--     client: never the package, the access dates or the intake.
--  3. panda_reset_requests: one row per email the website is asked to send, for the limits (3 per client and
--     p_max_per_hour in all, per hour).
--  4. The service-role RPCs panda-signup calls, and the coach's two RPCs.
-- Coach accounts are never found here: npm run coach:reset:<env> is their only way back in.
-- Stops with "review migration 037", changing nothing, if 026 or 027 is missing. Safe to re-run.
begin;

do $migration$
begin
 if to_regclass('public.panda_setup_tokens') is null or to_regclass('public.panda_signups') is null then
  raise exception 'Migration 026 (website signup) is not installed; review migration 037';
 end if;
 if to_regprocedure('panda_private.start_signup_access(uuid,boolean)') is null then
  raise exception 'Migration 027 (access start) is not installed; review migration 037';
 end if;
end $migration$;

-- 1. Tables (service role only) -------------------------------------------------------------------------
create table if not exists public.panda_recovery_emails (
 user_id uuid primary key references public.panda_accounts(user_id) on delete cascade,
 email_norm text not null unique check (length(email_norm) between 3 and 160 and email_norm=lower(btrim(email_norm))),
 source text not null check (source in ('order','coach')),
 updated_at timestamptz not null default now()
);
create table if not exists public.panda_reset_tokens (
 id uuid primary key,
 user_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 consumed_at timestamptz,
 finished_at timestamptz,
 revoked_at timestamptz
);
create index if not exists panda_reset_tokens_user on public.panda_reset_tokens(user_id);
create table if not exists public.panda_reset_requests (
 id bigint generated always as identity primary key,
 user_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 kind text not null check (kind in ('reset','setup','inactive')),
 created_at timestamptz not null default now()
);
create index if not exists panda_reset_requests_user on public.panda_reset_requests(user_id,created_at);
alter table public.panda_recovery_emails enable row level security;
alter table public.panda_reset_tokens enable row level security;
alter table public.panda_reset_requests enable row level security;
revoke all on public.panda_recovery_emails, public.panda_reset_tokens, public.panda_reset_requests from public, anon, authenticated;
grant select, insert, update, delete on public.panda_recovery_emails, public.panda_reset_tokens, public.panda_reset_requests to service_role;

-- 2. Website clients: the order email, once they have set a password ------------------------------------
-- Never replaces an address, and never takes one another client already has.
create or replace function panda_private.recovery_from_order() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.panda_recovery_emails(user_id,email_norm,source)
 select a.user_id,new.email_norm,'order' from public.panda_accounts a where a.user_id=new.user_id and a.role='client'
 on conflict do nothing;
 return null;
end $$;
drop trigger if exists panda_recovery_from_order on public.panda_signups;
create trigger panda_recovery_from_order after update of state on public.panda_signups
for each row when (new.state='completed' and old.state is distinct from new.state) execute function panda_private.recovery_from_order();

insert into public.panda_recovery_emails(user_id,email_norm,source)
select a.user_id,s.email_norm,'order' from public.panda_signups s join public.panda_accounts a on a.user_id=s.user_id and a.role='client'
where s.state='completed' order by s.created_at
on conflict do nothing;

-- 3. Links die when the password or the address changes some other way ------------------------------------
create or replace function panda_private.revoke_reset_tokens() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update public.panda_reset_tokens set revoked_at=now()
 where user_id=coalesce(new.user_id,old.user_id) and finished_at is null and revoked_at is null;
 return null;
end $$;
-- change_password and reset_password write these columns; finishing a reset does too (its own token is
-- already finished by then, so only the client's other links are revoked).
drop trigger if exists panda_reset_revoke_on_password on public.panda_accounts;
create trigger panda_reset_revoke_on_password after update of must_change_password, session_cutoff on public.panda_accounts
for each row when (new.role='client') execute function panda_private.revoke_reset_tokens();
drop trigger if exists panda_reset_revoke_on_pause on public.panda_accounts;
create trigger panda_reset_revoke_on_pause after update of active on public.panda_accounts
for each row when (old.active and not new.active) execute function panda_private.revoke_reset_tokens();
drop trigger if exists panda_reset_revoke_on_email on public.panda_recovery_emails;
create trigger panda_reset_revoke_on_email after update or delete on public.panda_recovery_emails
for each row execute function panda_private.revoke_reset_tokens();

-- 4. The coach's RPCs ------------------------------------------------------------------------------------
create or replace function public.panda_recovery_email(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r public.panda_recovery_emails;
begin
 if not panda_private.coach() then raise exception 'Coach access required.' using errcode='42501'; end if;
 select * into r from public.panda_recovery_emails where user_id=p_user;
 return jsonb_build_object('email',r.email_norm,'source',r.source,'updated_at',r.updated_at);
end $$;

-- An empty address removes it: the client can then not reset by email.
create or replace function public.panda_set_recovery_email(p_user uuid, p_email text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare v text:=lower(btrim(coalesce(p_email,''))); acc public.panda_accounts; before text;
begin
 if not panda_private.coach() then raise exception 'Coach access required.' using errcode='42501'; end if;
 select * into acc from public.panda_accounts a where a.user_id=p_user and a.role='client' for update;
 if acc.user_id is null then raise exception 'Choose an existing client.' using errcode='P0002'; end if;
 select email_norm into before from public.panda_recovery_emails where user_id=p_user;
 if v='' then
  delete from public.panda_recovery_emails where user_id=p_user;
 else
  if length(v)>160 or v !~ '^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$' then raise exception 'Enter a valid email address.' using errcode='22023'; end if;
  if v is distinct from before then
   begin
    insert into public.panda_recovery_emails(user_id,email_norm,source) values(p_user,v,'coach')
    on conflict (user_id) do update set email_norm=excluded.email_norm,source='coach',updated_at=now();
   exception when unique_violation then
    raise exception 'Another client already uses this recovery email.' using errcode='23505';
   end;
  end if;
 end if;
 -- The activity log never holds the address.
 if nullif(v,'') is distinct from before then
  insert into public.panda_events(actor_id,owner_id,label)
  values(auth.uid(),p_user,case when v='' then 'Removed recovery email' else 'Changed recovery email' end);
 end if;
 return public.panda_recovery_email(p_user);
end $$;

-- 5. The Edge Function's RPCs (service role) ---------------------------------------------------------------
-- What to email for this address: {kind}: reset (a new reset link), setup (the client never finished setup:
-- their setup link, the live one or a new one), inactive (paused or archived: no link) or none. "none" covers
-- an unknown address and a reached limit; the reason is for the function's log only.
-- p_id is a new random token id; the two hashes are of the reset and the setup token derived from it.
create or replace function public.panda_reset_begin(p_email text, p_id uuid, p_reset_hash text, p_setup_hash text, p_max_per_hour integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare v text:=lower(btrim(coalesce(p_email,''))); uid uuid; acc public.panda_accounts; s public.panda_signups; t public.panda_setup_tokens; what text; expires timestamptz;
begin
 -- Serialised, so the limits also hold for simultaneous requests. The same lock as signups (026).
 perform pg_advisory_xact_lock(hashtext('panda_signup'));
 delete from public.panda_reset_requests where created_at<now()-interval '2 days';
 delete from public.panda_reset_tokens where created_at<now()-interval '30 days';
 select r.user_id into uid from public.panda_recovery_emails r where r.email_norm=v;
 -- A website client who never set a password has no recovery email yet: their order email.
 if uid is null then
  select x.user_id into uid from public.panda_signups x join public.panda_accounts a on a.user_id=x.user_id
  where x.email_norm=v and x.state='created' and not exists(select 1 from public.panda_recovery_emails r where r.user_id=x.user_id)
  order by x.created_at desc limit 1;
 end if;
 select * into acc from public.panda_accounts a where a.user_id=uid and a.role='client';
 if acc.user_id is null then return jsonb_build_object('kind','none','reason','unknown'); end if;
 if (select count(*) from public.panda_reset_requests q where q.user_id=uid and q.created_at>now()-interval '1 hour')>=3 then
  return jsonb_build_object('kind','none','reason','client_limit');
 end if;
 if (select count(*) from public.panda_reset_requests q where q.created_at>now()-interval '1 hour')>=greatest(coalesce(p_max_per_hour,20),1) then
  return jsonb_build_object('kind','none','reason','hourly_limit');
 end if;
 select * into s from public.panda_signups x where x.user_id=uid and x.state='created';
 what:=case when not acc.active then 'inactive' when s.order_ref is not null then 'setup' else 'reset' end;
 insert into public.panda_reset_requests(user_id,kind) values(uid,what);
 if what='inactive' then return jsonb_build_object('kind',what); end if;
 if what='setup' then
  -- The live link again if it has an hour left (so nobody can cancel a client's link by asking); else a new one.
  select * into t from public.panda_setup_tokens x where x.user_id=uid and x.revoked_at is null and x.consumed_at is null and x.expires_at>now()+interval '1 hour';
  if t.id is null then
   update public.panda_setup_tokens set revoked_at=now() where user_id=uid and revoked_at is null and finished_at is null;
   insert into public.panda_setup_tokens(id,user_id,token_hash,purpose,order_ref,expires_at)
   values(p_id,uid,p_setup_hash,'resend',s.order_ref,now()+interval '48 hours') returning * into t;
  end if;
  return jsonb_build_object('kind',what,'username',acc.username,'token_id',t.id,'expires_at',t.expires_at);
 end if;
 insert into public.panda_reset_tokens(id,user_id,token_hash,expires_at) values(p_id,uid,p_reset_hash,now()+interval '60 minutes') returning expires_at into expires;
 return jsonb_build_object('kind',what,'username',acc.username,'token_id',p_id,'expires_at',expires);
end $$;

create or replace function panda_private.reset_token_state(t public.panda_reset_tokens, a public.panda_accounts) returns text
language sql stable set search_path='' as $$
 select case
  when t.id is null then 'reset_invalid'
  when t.finished_at is not null then 'reset_used'
  when t.revoked_at is not null then 'reset_invalid'
  when t.expires_at<=now() then 'reset_expired'
  when a.user_id is null or a.role<>'client' then 'reset_invalid'
  when not a.active then 'account_inactive'
  -- A reset must never start a website client's access period (027 starts it at the first own password).
  when exists(select 1 from public.panda_signups s where s.user_id=t.user_id and s.state in ('created','completed') and s.access_started_at is null) then 'reset_invalid'
  else 'ok' end
$$;

-- Read-only: is this link usable, and for which username?
create or replace function public.panda_reset_check(p_token_hash text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare t public.panda_reset_tokens; a public.panda_accounts; state text;
begin
 select * into t from public.panda_reset_tokens where token_hash=p_token_hash;
 select * into a from public.panda_accounts x where x.user_id=t.user_id;
 state:=panda_private.reset_token_state(t,a);
 if state<>'ok' then return jsonb_build_object('code',state); end if;
 return jsonb_build_object('code','ok','username',a.username,'expires_at',t.expires_at);
end $$;

-- Step 1 of complete_reset. While one submission is being handled, a second is refused; a submission that
-- was lost half-way can be repeated after a minute.
create or replace function public.panda_reset_consume(p_token_hash text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare t public.panda_reset_tokens; a public.panda_accounts; state text;
begin
 select * into t from public.panda_reset_tokens where token_hash=p_token_hash for update;
 select * into a from public.panda_accounts x where x.user_id=t.user_id;
 state:=panda_private.reset_token_state(t,a);
 if state<>'ok' then return jsonb_build_object('code',state); end if;
 if t.consumed_at>now()-interval '1 minute' then return jsonb_build_object('code','reset_busy'); end if;
 update public.panda_reset_tokens set consumed_at=now() where id=t.id;
 return jsonb_build_object('code','ok','user_id',t.user_id,'username',a.username);
end $$;

-- Undo step 1 when the password could not be set, so an outage does not burn the link.
create or replace function public.panda_reset_release(p_token_hash text) returns void
language sql volatile security definer set search_path='' as $$
 update public.panda_reset_tokens set consumed_at=null where token_hash=p_token_hash and finished_at is null and revoked_at is null
$$;

-- Step 3, after the password is set: every access token issued before now stops working (the cutoff is in whole
-- seconds, like a token's iat, so the client's own sign-in right after this is accepted). Supabase Auth ended
-- the sessions themselves when the password was set. Idempotent.
create or replace function public.panda_reset_finish(p_token_hash text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare t public.panda_reset_tokens;
begin
 select * into t from public.panda_reset_tokens where token_hash=p_token_hash for update;
 if t.id is null or t.consumed_at is null or (t.revoked_at is not null and t.finished_at is null) then return jsonb_build_object('code','reset_invalid'); end if;
 if t.finished_at is null then
  update public.panda_reset_tokens set finished_at=now() where id=t.id;
  update public.panda_accounts set must_change_password=false,session_cutoff=date_trunc('second',now()) where user_id=t.user_id;
  insert into public.panda_events(actor_id,owner_id,label) values(t.user_id,t.user_id,'Reset password by email link');
 end if;
 return jsonb_build_object('code','ok');
end $$;

-- 6. Privileges --------------------------------------------------------------------------------------------
revoke all on function panda_private.recovery_from_order(), panda_private.revoke_reset_tokens(),
 panda_private.reset_token_state(public.panda_reset_tokens,public.panda_accounts) from public, anon, authenticated, service_role;
revoke all on function public.panda_recovery_email(uuid), public.panda_set_recovery_email(uuid,text),
 public.panda_reset_begin(text,uuid,text,text,integer), public.panda_reset_check(text), public.panda_reset_consume(text),
 public.panda_reset_release(text), public.panda_reset_finish(text) from public, anon, authenticated;
grant execute on function public.panda_recovery_email(uuid), public.panda_set_recovery_email(uuid,text) to authenticated;
grant execute on function public.panda_reset_begin(text,uuid,text,text,integer), public.panda_reset_check(text), public.panda_reset_consume(text),
 public.panda_reset_release(text), public.panda_reset_finish(text) to service_role;
commit;
