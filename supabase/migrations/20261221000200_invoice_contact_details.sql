-- What a freight invoice prints that TruckMates did not hold.
--
-- A broker's accounts payable matches an invoice against the rate con and
-- calls or emails the carrier when something does not line up; an invoice
-- with no phone and no email on it is one they set aside. And "Bill to" with
-- only a name is half an address block.
--
-- Free text, one line each, as the carrier writes them: these are printed,
-- not computed on. Existing RLS on both tables covers the new columns.

alter table public.companies
  add column phone text,
  add column billing_email text;

comment on column public.companies.phone is
  'Printed on every invoice, beside the address. As the carrier writes it.';
comment on column public.companies.billing_email is
  'Where a broker writes about an invoice. Printed on every invoice.';

alter table public.customers
  add column address text;

comment on column public.customers.address is
  'Mailing address, one line, printed under Bill to on invoices.';
