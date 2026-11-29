-- Phase 4a — a driver can read the docks on their own loads.
--
-- CLAUDE.md rule 1: "Drivers get a narrower policy: only their own loads,
-- documents and settlements." A facility is none of those, so until now a
-- driver could read their stops but not the name or address of the place the
-- stop is at — which is most of what a driver needs at a dock.
--
-- The policy is as narrow as the sentence it comes from: a facility is
-- readable if one of this driver's own loads stops there. Nothing about the
-- rest of the carrier's facilities, and nothing about detention terms or
-- notes meant for the office — those columns exist on the row, so the driver
-- app reads only name and address and the policy keeps the row out of reach
-- the moment the load is reassigned.
create policy facilities_read_on_own_loads on public.facilities
  for select to authenticated
  using (
    id in (
      select s.facility_id
      from public.load_stops s
      join public.loads l on l.id = s.load_id
      where l.driver_id in (select public.auth_driver_ids())
        and s.facility_id is not null
    )
  );

comment on policy facilities_read_on_own_loads on public.facilities is
  'A dock a driver is actually going to. Phase 4a.';
