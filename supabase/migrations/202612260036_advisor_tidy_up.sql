-- TRAIN WITH PANDA · Performance advisor tidy-up (036).
-- Nothing changes in who can read what, in any table, function or grant.
-- 1. Four read policies called auth.uid() once per row. It is now wrapped as (select auth.uid()), which
--    Postgres works out once per query: account_read, event_read (001), chat_thread_read and
--    chat_reads_read (017). They are altered in place: name, command (select) and role (authenticated) stay.
-- 2. Five foreign keys had no index, so deleting a client or a website order scanned the whole table:
--    panda_chat_reads.user_id, panda_chat_threads.client_id, panda_events.actor_id, panda_events.owner_id
--    and panda_setup_tokens.order_ref.
-- Stops with "review migration 036", changing nothing, if a policy is not the one 001 or 017 installed.
-- Re-runs: safe; a policy that is already wrapped is accepted. Creating the indexes blocks writes to those
-- four small tables for a moment.
begin;

-- The four policies, in either the original or the wrapped form (spaces, brackets and the "AS uid" that
-- Postgres adds aside).
create function pg_temp.m036_policy(t regclass, p name) returns text language sql stable set search_path='' as $$
 select regexp_replace(replace(lower(pg_catalog.pg_get_expr(polqual,polrelid)),' as uid',''),'[\s()]','','g')
 from pg_catalog.pg_policy where polrelid=t and polname=p and polcmd='r' and polpermissive and polwithcheck is null
  and polroles=array['authenticated'::regrole::oid]
$$;

do $migration$
declare x record; found text;
begin
 for x in select * from (values
  ('public.panda_accounts','account_read','user_id=auth.uidorpanda_private.coach'),
  ('public.panda_events','event_read','panda_private.readyandpanda_private.coachorowner_id=auth.uid'),
  ('public.panda_chat_threads','chat_thread_read','panda_private.readyandauth.uid=coach_idorauth.uid=client_id'),
  ('public.panda_chat_reads','chat_reads_read','panda_private.readyanduser_id=auth.uid')) as v(tab,pol,original)
 loop
  if to_regclass(x.tab) is null then raise exception 'Table % is missing; review migration 036',x.tab; end if;
  found:=pg_temp.m036_policy(x.tab::regclass,x.pol::name);
  if replace(coalesce(found,''),'selectauth.uid','auth.uid') is distinct from x.original then
   -- "auth.uid() in (a, b)" may also be shown as "= any(array[a, b])".
   if x.pol<>'chat_thread_read' or replace(coalesce(found,''),'selectauth.uid','auth.uid')<>'panda_private.readyandauth.uid=anyarray[coach_id,client_id]' then
    raise exception 'Policy % on % is not the one migration 036 expects; review migration 036',x.pol,x.tab;
   end if;
  end if;
 end loop;
 if to_regclass('public.panda_setup_tokens') is null then raise exception 'Migration 026 is not installed; review migration 036'; end if;
end $migration$;

alter policy account_read on public.panda_accounts using (user_id=(select auth.uid()) or panda_private.coach());
alter policy event_read on public.panda_events using (panda_private.ready() and (panda_private.coach() or owner_id=(select auth.uid())));
alter policy chat_thread_read on public.panda_chat_threads using (panda_private.ready() and (select auth.uid()) in (coach_id, client_id));
alter policy chat_reads_read on public.panda_chat_reads using (panda_private.ready() and user_id=(select auth.uid()));

create index if not exists panda_chat_reads_user on public.panda_chat_reads(user_id);
create index if not exists panda_chat_threads_client on public.panda_chat_threads(client_id);
create index if not exists panda_events_actor on public.panda_events(actor_id);
create index if not exists panda_events_owner on public.panda_events(owner_id);
create index if not exists panda_setup_tokens_order on public.panda_setup_tokens(order_ref);

-- Post-check: every auth.uid() in the four policies is wrapped.
do $migration$
declare x record; found text;
begin
 for x in select * from (values ('public.panda_accounts','account_read'),('public.panda_events','event_read'),
  ('public.panda_chat_threads','chat_thread_read'),('public.panda_chat_reads','chat_reads_read')) as v(tab,pol)
 loop
  found:=pg_temp.m036_policy(x.tab::regclass,x.pol::name);
  if found is null or position('selectauth.uid' in found)=0 or position('auth.uid' in replace(found,'selectauth.uid',''))>0 then
   raise exception 'Policy % was not updated; review migration 036',x.pol;
  end if;
 end loop;
end $migration$;
drop function pg_temp.m036_policy(regclass,name);
commit;
