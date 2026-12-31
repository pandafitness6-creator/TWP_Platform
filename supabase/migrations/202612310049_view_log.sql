-- TRAIN WITH PANDA · "View as client" is logged (migration 049).
--  1. panda_private.client_views: one row each time the coach opens the portal as a client: who, which client, when.
--  2. panda_view_open(client): writes that row. The portal calls it before it shows the client's pages and does not show
--     them when it fails (16-cloud.js), so no view goes unlogged.
--  3. panda_client_views(client): the newest 20, for the coach's page of that client.
-- The log is for the coach only. It is not written to panda_events, which a client can read for themselves.
-- Rows go with the account ("Delete client and all data"). Safe to re-run; changes nothing that exists.
begin;
do $migration$
begin
 if to_regprocedure('panda_private.coach()') is null then raise exception 'Migration 001 is not installed; review migration 049'; end if;
end $migration$;

create table if not exists panda_private.client_views (
 id bigint generated always as identity primary key,
 coach_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 client_id uuid not null references public.panda_accounts(user_id) on delete cascade,
 opened_at timestamptz not null default now()
);
create index if not exists client_views_client on panda_private.client_views(client_id,opened_at desc);
create index if not exists client_views_coach on panda_private.client_views(coach_id);
alter table panda_private.client_views enable row level security;
revoke all on panda_private.client_views from public, anon, authenticated, service_role;

create or replace function public.panda_view_open(p_client uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare at timestamptz;
begin
 if not panda_private.coach() then raise exception 'Coach access required' using errcode='42501'; end if;
 if not exists(select 1 from public.panda_accounts a where a.user_id=p_client and a.role='client') then
  raise exception 'Choose an existing client.' using errcode='P0002';
 end if;
 insert into panda_private.client_views(coach_id,client_id) values(auth.uid(),p_client) returning opened_at into at;
 return jsonb_build_object('client_id',p_client,'opened_at',at);
end $$;

create or replace function public.panda_client_views(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not panda_private.coach() then raise exception 'Coach access required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('at',v.opened_at,'by',v.username) order by v.opened_at desc,v.id desc)
  from (select x.id,x.opened_at,a.username from panda_private.client_views x join public.panda_accounts a on a.user_id=x.coach_id
        where x.client_id=p_client order by x.opened_at desc,x.id desc limit 20) v),'[]'::jsonb);
end $$;
revoke all on function public.panda_view_open(uuid), public.panda_client_views(uuid) from public, anon;
grant execute on function public.panda_view_open(uuid), public.panda_client_views(uuid) to authenticated;
commit;
