-- Invoices and settlements get their own prefix, so no number means two things.
--
-- Load, invoice and settlement counters all start at 1000 with no prefix. A
-- week in, "#1066" was a load, "Invoice 1066" belonged to load #1073, and
-- settlement 1058 sat beside load #1058. Today showed "#1066 has a signed POD"
-- above "Invoice 1066 is ready", about two different loads.
--
-- From now on a new carrier's invoices read INV-1000 and settlements ST-1000.
-- Loads keep the bare number: it is the one people say on the phone.
--
-- A carrier who already has invoices or settlements keeps the numbering it
-- has, so no list ends up half one way and half the other. One that has not
-- issued any yet gets the prefix now. The prefix stays a setting either way
-- (Settings → Invoicing for invoices).

create or replace function public.tm_tg_number_prefix_default()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.prefix = '' then
    new.prefix := case new.name
      when 'invoice' then 'INV-'
      when 'settlement' then 'ST-'
      else ''
    end;
  end if;
  return new;
end;
$$;

create trigger number_sequences_prefix_default
  before insert on public.number_sequences
  for each row execute function public.tm_tg_number_prefix_default();

update public.number_sequences as sequence
   set prefix = 'INV-'
 where sequence.name = 'invoice'
   and sequence.prefix = ''
   and not exists (
     select 1 from public.invoices as invoice
      where invoice.company_id = sequence.company_id
   );

update public.number_sequences as sequence
   set prefix = 'ST-'
 where sequence.name = 'settlement'
   and sequence.prefix = ''
   and not exists (
     select 1 from public.settlements as settlement
      where settlement.company_id = sequence.company_id
   );
