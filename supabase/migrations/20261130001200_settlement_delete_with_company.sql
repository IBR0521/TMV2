-- Phase 8a — a settlement goes when its carrier does.
--
-- The lock from 6a refuses to delete a settlement, which is right: through
-- the app a financial record is voided, never deleted. But Postgres fires the
-- same row trigger for a cascade, so deleting a whole company — the one case
-- where the records really are meant to go — raised "a settlement is voided,
-- never deleted" and left the carrier half-deleted.
--
-- The settlement_lines trigger next door already draws this distinction. The
-- test is the same: during a cascade the parent row has gone, so a company
-- that is no longer there means the carrier is being removed.
create or replace function public.tm_tg_settlement_locked()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.companies c where c.id = old.company_id) then
      -- The carrier itself is being deleted; its records go with it.
      return old;
    end if;

    raise exception 'a settlement is voided, never deleted' using errcode = 'P0001';
  end if;

  if old.status = 'draft' then
    return new;
  end if;

  if old.status = 'approved' and new.status not in ('approved', 'paid', 'void') then
    raise exception 'that settlement has been approved' using errcode = 'P0001';
  end if;

  if old.status = 'paid' and new.status not in ('paid', 'void') then
    raise exception 'that settlement has been paid' using errcode = 'P0001';
  end if;

  if old.status = 'void' then
    raise exception 'that settlement is void' using errcode = 'P0001';
  end if;

  if new.gross_cents is distinct from old.gross_cents
     or new.deductions_cents is distinct from old.deductions_cents
     or new.net_cents is distinct from old.net_cents
     or new.carried_in_cents is distinct from old.carried_in_cents
     or new.carried_out_cents is distinct from old.carried_out_cents
     or new.driver_id is distinct from old.driver_id
     or new.period_start is distinct from old.period_start
     or new.period_end is distinct from old.period_end
     or new.settlement_number is distinct from old.settlement_number then
    raise exception
      'an approved settlement cannot be changed; put the correction on the next one'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;
