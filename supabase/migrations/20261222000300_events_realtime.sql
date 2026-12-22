-- Office screens follow the company's events live.
--
-- Found by the owner on the live site, 22 December 2026: a driver tapped
-- Arrived in the app and the office saw nothing until somebody reloaded the
-- page. Every change worth showing already writes an events row in the same
-- transaction (arrived, departed, paperwork uploaded, dispatched, delivered;
-- architecture.md, "Event written atomically"), so the office follows that one
-- table over Realtime and re-reads its screen when a row arrives.
--
-- RLS applies to a Realtime subscription as it does to a query: events already
-- has the tenant select policy, so a browser is only ever sent its own
-- company's rows. Inserts are all that is followed, so the default replica
-- identity is enough.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'events'
     ) then
    alter publication supabase_realtime add table public.events;
  end if;
end;
$$;
