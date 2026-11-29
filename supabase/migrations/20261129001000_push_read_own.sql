-- Phase 4c — a driver reads their own devices after all.
--
-- The previous two migrations tried to give a driver the ability to remove a
-- device without the ability to read the table: a one-column grant, no select
-- policy. Postgres would not have it — the delete ran and matched nothing,
-- because the policy could not see the row it was asked about.
--
-- The purity was not worth the fight. A driver reading the list of devices in
-- their own pocket tells them nothing they did not already know, and the line
-- that actually matters is unchanged: the office sees none of it, because
-- which phones somebody carries is not a carrier record.
create policy push_subscriptions_read_own on public.push_subscriptions
  for select to authenticated
  using (driver_id in (select public.auth_driver_ids()));

grant select on table public.push_subscriptions to authenticated;
