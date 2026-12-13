-- An owner who also drives.
--
-- At five to ten trucks the owner is often in one of them. They dispatch in
-- the morning, drive a load, and invoice in the evening. TruckMates could not
-- let them: one person held one role in one carrier, and the driver app was
-- shut to anybody whose role was not literally 'driver'.
--
-- It did not refuse them, which was the worse part. auth_driver_ids() only
-- answered for a 'driver' membership, but the app decides who is a driver from
-- membership.driver_id, and reads came back through the office policy anyway.
-- So an owner with a driver row attached got into the driver app, saw a full
-- screen of their own loads, tapped Arrived — and nothing happened, because
-- driver_facts has exactly one insert policy and it asks auth_driver_ids().
-- Same for registering for push, same for uploading a photograph. A screen
-- that looks like it works and silently records nothing is worse than a door
-- marked shut.
--
-- The fix is to stop asking about the role. A driver_id on an active
-- membership means this person drives that truck; what else they do in the
-- carrier is a separate question, answered by auth_company_ids(), which is
-- unchanged.
--
-- Nothing is widened by accident. driver_id is null on every membership
-- except where somebody deliberately linked a login to a driver row, which
-- happens in one place: inviting a driver to the app from their page in
-- Fleet. Drivers still get no company from auth_company_ids(), so this does
-- not let a driver into the office. It lets the office into a truck.

create or replace function public.auth_driver_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.driver_id
  from public.memberships m
  join public.users u on u.id = m.user_id
  where u.auth_id = auth.uid()
    and m.status = 'active'
    and m.driver_id is not null;
$$;

comment on function public.auth_driver_ids() is
  'The driver rows this session is. Any active membership with a driver_id '
  'counts, not only one whose role is driver, so an owner who drives is both. '
  'Narrower than auth_company_ids() on purpose: it answers "which truck is '
  'this person in", not "which carrier do they work for".';
