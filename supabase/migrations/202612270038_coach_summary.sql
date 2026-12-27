-- TRAIN WITH PANDA · Counts for the coach's daily email (038).
-- panda-signup (action coach_summary) asks for three numbers and the website emails them, at most once a day:
--  - unread_messages: client messages the coach has not opened, counted as the Messages badge does;
--  - unreviewed_checkins: check-ins with status "submitted";
--  - new_intakes: submitted intakes of clients who are still onboarding (an intake has no "reviewed" status).
-- Numbers only: no names, messages or answers. Nothing is stored. Service role only. Safe to re-run.
begin;
create or replace function public.panda_coach_summary() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'unread_messages',(select count(*) from public.panda_chat_threads t
    join public.panda_accounts c on c.user_id=t.coach_id and c.role='coach' and c.active
    join public.panda_chat_messages m on m.thread_id=t.id and m.sender_id<>t.coach_id
    where m.id>coalesce((select r.through_id from public.panda_chat_reads r where r.thread_id=t.id and r.user_id=t.coach_id),0)),
  'unreviewed_checkins',(select count(*) from public.panda_records r where r.kind='checkins' and r.data->>'status'='submitted'),
  'new_intakes',(select count(*) from public.panda_records i join public.panda_records c on c.kind='clients' and c.id=i.id
    where i.kind='client_intake' and i.data->>'status'='submitted' and c.data->>'status'='onboarding'))
$$;
revoke all on function public.panda_coach_summary() from public, anon, authenticated;
grant execute on function public.panda_coach_summary() to service_role;
commit;
