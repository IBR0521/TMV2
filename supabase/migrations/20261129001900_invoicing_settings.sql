-- Phase 5b — what a carrier decides about their own invoices.
--
-- docs/spec/screens.md, row 27: Settings → Invoicing and factoring
-- ("numbering, terms, invoice layout, factoring companies").
--
-- These live on companies rather than in a table of their own because there
-- is exactly one of each per carrier, and a settings table with one row is a
-- join every screen pays for and nobody reads twice.
alter table public.companies
  -- Terms for a customer who has none of their own. 30 days is what a broker
  -- assumes when nobody says otherwise.
  add column default_payment_terms_days integer not null default 30
    check (default_payment_terms_days between 0 and 180),

  -- Tax. Most US freight has none, so it is off until a carrier turns it on.
  add column tax_enabled boolean not null default false,
  -- Basis points, like the factoring rates: 825 is 8.25%.
  add column tax_rate_bp integer not null default 0 check (tax_rate_bp between 0 and 10000),
  add column tax_name text not null default 'Tax',
  -- True when the figures on a load already contain the tax. This is the flag
  -- every reconciliation problem in v1 came from, which is why
  -- src/domain/invoice.ts has two tests named after it.
  add column tax_inclusive boolean not null default false,

  -- Which documents a carrier insists on before an invoice may be sent.
  -- Phase 5a hard-coded "a POD, and nothing else"; plenty of carriers also
  -- want the BOL, and plenty never have one.
  add column invoice_requires text[] not null default array['pod']::text[];

comment on column public.companies.invoice_requires is
  'Document kinds an invoice cannot be sent without. The packet lists what is '
  'missing either way; these are the ones that block it.';
comment on column public.companies.tax_inclusive is
  'True when a load''s figures already contain the tax. See resolveTaxes in '
  'src/domain/invoice.ts.';
