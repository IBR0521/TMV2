-- Phase 5b — a customer's terms become optional, so the carrier's own default
-- is worth setting.
--
-- payment_terms_days arrived in phase 2 as "not null default 30", which meant
-- every customer carried an explicit thirty whether anybody had agreed to it
-- or not. A carrier who then sets their default to fifteen in Settings →
-- Invoicing would still bill every existing customer on thirty, because the
-- column was filled in at insert time by the default rather than left for the
-- setting to answer.
--
-- Empty now means "whatever my default is". A figure in the column means this
-- customer negotiated their own, which is the only case worth storing.
alter table public.customers
  alter column payment_terms_days drop default,
  alter column payment_terms_days drop not null;

-- Existing rows holding the old default are emptied, but only where they match
-- what that carrier's default already says, so nothing about today's invoices
-- changes: the same number comes out either way. From here the setting is what
-- answers for them.
update public.customers c
   set payment_terms_days = null
  from public.companies co
 where co.id = c.company_id
   and c.payment_terms_days = co.default_payment_terms_days;

comment on column public.customers.payment_terms_days is
  'Days this customer has agreed to, or empty to use the carrier default in '
  'companies.default_payment_terms_days.';
