-- TRAIN WITH PANDA · Health log: the consent wording approved for use.
-- Approved by the business owner, 29 December 2026, in English and Arabic. Legal review still open.
-- Version 2 is version 1 (041) word for word, copied from it, no longer marked as a draft: the form stops showing the
-- DRAFT mark. It does not switch the health log on. Consents given earlier are not touched.
-- Stops with "review migration 042", changing nothing, if 041 is missing. Safe to re-run.
begin;
do $migration$
begin
 if to_regclass('panda_private.health_consents') is null then raise exception 'Migration 041 (health log switch) is not installed; review migration 042'; end if;
 insert into panda_private.health_consents(version,en,ar,draft)
 select 2,c.en,c.ar,false from panda_private.health_consents c where c.version=1
 on conflict (version) do nothing;
end $migration$;
commit;
