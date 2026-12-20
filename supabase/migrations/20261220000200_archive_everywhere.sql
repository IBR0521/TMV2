-- Archiving means gone, everywhere it matters; and deleting what was never used.
--
-- The owner archived a driver on the live site (17 December 2026) and found
-- that only the Fleet list had heard about it: the driver could still sign
-- in. Two changes here, the rest is in the services.
--
-- 1. A driver's sign-in follows the driver. Archiving a driver disables the
--    membership linked to them, in the same transaction; restoring the driver
--    turns it back on. A disabled membership already counts for nothing in
--    auth_company_ids() and getContext(), so nothing else has to know.
--
-- 2. Deleting, for a record that was never used. The rule stays "archive, not
--    delete" (CLAUDE.md rule 2) for anything with history: a load, a pay
--    statement, an invoice, a cost, a fuel line. But a driver, truck, trailer
--    or customer typed in and never used has no history to keep, and an Archive
--    button was the only way to make a mistake go away. The owner asked for a
--    real delete on 20 December 2026; this is it, for the owner only, and only
--    when nothing points at the record.
--
--    SECURITY DEFINER because the tables grant no DELETE to anyone, on
--    purpose. It takes no company id: the record names its company, and the
--    caller must be that company's owner.

-- ---------------------------------------------------------------------------
-- 1. Sign-in follows the driver
-- ---------------------------------------------------------------------------
create or replace function public.tm_tg_driver_sign_in()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.archived_at is null and new.archived_at is not null then
    update public.memberships m
    set status = 'disabled'
    where m.company_id = new.company_id
      and m.driver_id = new.id
      and m.status = 'active';
  elsif old.archived_at is not null and new.archived_at is null then
    update public.memberships m
    set status = 'active'
    where m.company_id = new.company_id
      and m.driver_id = new.id
      and m.status = 'disabled';
  end if;
  return new;
end;
$$;

drop trigger if exists drivers_sign_in_follows on public.drivers;
create trigger drivers_sign_in_follows
  after update of archived_at on public.drivers
  for each row
  execute function public.tm_tg_driver_sign_in();

-- Drivers archived before this existed: the one on the live site still signs in.
update public.memberships m
set status = 'disabled'
from public.drivers d
where d.company_id = m.company_id
  and d.id = m.driver_id
  and d.archived_at is not null
  and m.status = 'active';

-- ---------------------------------------------------------------------------
-- 2. Deleting what was never used
-- ---------------------------------------------------------------------------
create or replace function public.tm_delete_unused(p_kind text, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := public.auth_user_id();
  v_company uuid;
  v_name text;
  v_used boolean;
begin
  if p_kind = 'driver' then
    select d.company_id, d.name into v_company, v_name from public.drivers d where d.id = p_id;
  elsif p_kind = 'truck' then
    select t.company_id, t.unit_number into v_company, v_name from public.trucks t where t.id = p_id;
  elsif p_kind = 'trailer' then
    select t.company_id, t.unit_number into v_company, v_name from public.trailers t where t.id = p_id;
  elsif p_kind = 'customer' then
    select c.company_id, c.name into v_company, v_name from public.customers c where c.id = p_id;
  else
    raise exception 'Nothing of that kind can be deleted.' using errcode = '22023';
  end if;

  -- One message whether the record is somebody else's or not there at all:
  -- the difference would tell a stranger that an id exists.
  if v_user_id is null
    or v_company is null
    or not exists (
      select 1 from public.memberships m
      where m.company_id = v_company
        and m.user_id = v_user_id
        and m.status = 'active'
        and m.role = 'owner'
    )
  then
    raise exception 'Only the owner can delete, and only their own carrier''s records.'
      using errcode = '42501';
  end if;

  v_used := case p_kind
    when 'driver' then
      exists (select 1 from public.loads x where x.driver_id = p_id)
      or exists (select 1 from public.settlements x where x.driver_id = p_id)
      or exists (select 1 from public.driver_advances x where x.driver_id = p_id)
      or exists (select 1 from public.expenses x where x.driver_id = p_id)
      or exists (select 1 from public.fuel_purchases x where x.driver_id = p_id)
      or exists (select 1 from public.driver_facts x where x.driver_id = p_id)
      or exists (select 1 from public.driver_positions x where x.driver_id = p_id)
      or exists (select 1 from public.memberships x where x.driver_id = p_id)
      or exists (select 1 from public.trucks x where x.owner_driver_id = p_id)
    when 'truck' then
      exists (select 1 from public.loads x where x.truck_id = p_id)
      or exists (select 1 from public.expenses x where x.truck_id = p_id)
      or exists (select 1 from public.fuel_purchases x where x.truck_id = p_id)
      or exists (select 1 from public.work_orders x where x.truck_id = p_id)
    when 'trailer' then
      exists (select 1 from public.loads x where x.trailer_id = p_id)
      or exists (select 1 from public.work_orders x where x.trailer_id = p_id)
    when 'customer' then
      exists (select 1 from public.loads x where x.customer_id = p_id)
      or exists (select 1 from public.invoices x where x.customer_id = p_id)
      or exists (select 1 from public.payments x where x.customer_id = p_id)
  end;

  if v_used then
    raise exception 'That has history on it, so it can only be archived.'
      using errcode = 'P0001';
  end if;

  if p_kind = 'driver' then
    delete from public.drivers d where d.id = p_id;
  elsif p_kind = 'truck' then
    delete from public.trucks t where t.id = p_id;
  elsif p_kind = 'trailer' then
    delete from public.trailers t where t.id = p_id;
  else
    delete from public.customers c where c.id = p_id;
  end if;

  insert into public.audit_log (company_id, actor_type, actor_id, action, subject_type, subject_id, before)
  values (v_company, 'user', v_user_id, p_kind || '.deleted', p_kind, p_id, jsonb_build_object('name', v_name));
end;
$$;

revoke all on function public.tm_delete_unused(text, uuid) from public, anon;
grant execute on function public.tm_delete_unused(text, uuid) to authenticated;

comment on function public.tm_delete_unused(text, uuid) is
  'The owner deleting a driver, truck, trailer or customer that nothing points at. Anything with history is archived instead.';
