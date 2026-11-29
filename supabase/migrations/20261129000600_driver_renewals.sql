-- Phase 4b — a driver photographs their own renewed licence.
--
-- docs/spec/screens.md, D5: "Profile, expiring documents, notification and
-- Home Screen setup. Upload renewal."
--
-- A renewal is a fact about the driver and not about a load, so load_id stops
-- being required. Everything else stays: it is still the one write surface a
-- driver has, still append-only, and the office's records are still written
-- by the worker — a driver cannot set their own CDL expiry date any more than
-- they could before.
alter table public.driver_facts
  alter column load_id drop not null,
  add constraint driver_facts_load_or_paperwork
    check (load_id is not null or kind = 'document_captured');

comment on constraint driver_facts_load_or_paperwork on public.driver_facts is
  'Only a photograph can be about the driver rather than a load: an arrival '
  'with no load is a bug, not a fact.';

-- The insert policy allowed a fact only on one of their own loads, which left
-- nowhere to put a renewal. Now: their own load, or no load at all.
drop policy driver_facts_insert_own on public.driver_facts;

create policy driver_facts_insert_own on public.driver_facts
  for insert to authenticated
  with check (
    driver_id in (select public.auth_driver_ids())
    and (
      load_id is null
      or load_id in (
        select l.id from public.loads l where l.driver_id in (select public.auth_driver_ids())
      )
    )
  );
