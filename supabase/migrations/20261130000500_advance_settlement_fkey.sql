-- Phase 6b — an advance points at the settlement that took it off.
--
-- driver_advances.settlement_id was written in 6a without a foreign key, so
-- nothing stopped it holding an id from another carrier, and the Driver page
-- could not read "which settlement took this one" in a single query.
--
-- Composite, like every other foreign key between tenant tables (CLAUDE.md
-- rule 1): an advance can only ever point at a settlement of its own carrier.
alter table public.driver_advances
  add constraint driver_advances_settlement_fkey
  foreign key (company_id, settlement_id)
  references public.settlements (company_id, id)
  on delete set null;

comment on column public.driver_advances.settlement_id is
  'The settlement that took this advance off, or empty while it waits. Set by '
  'the weekly build; cleared when a settlement is voided.';
