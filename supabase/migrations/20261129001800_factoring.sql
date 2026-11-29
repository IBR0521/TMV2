-- Phase 5b — the factor.
--
-- docs/spec/spec.md, Data model: Billing. Most carriers this size factor
-- their invoices: the factor pays most of it within a day, keeps a reserve
-- until the broker pays, and takes a fee. A carrier who can see the advance,
-- the reserve and the fee per invoice knows what their money is actually
-- worth; one who cannot is running on the factor's word.

create type public.factoring_status as enum (
  'submitted', 'advanced', 'reserve_released', 'rejected', 'charged_back'
);

create table public.factoring_companies (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  -- Where a batch of invoices is sent.
  submission_email text,
  -- Hundredths of a percent, so 9000 is 90% and 325 is 3.25%: the same
  -- integer discipline as money, for the same reason.
  advance_rate_bp integer not null default 9_000 check (advance_rate_bp between 0 and 10_000),
  fee_rate_bp integer not null default 300 check (fee_rate_bp between 0 and 10_000),
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (company_id, id)
);

create index factoring_companies_company_id_idx on public.factoring_companies (company_id);

create trigger factoring_companies_touch_updated_at
  before update on public.factoring_companies
  for each row execute function public.tm_tg_touch_updated_at();

comment on table public.factoring_companies is
  'The carrier''s factor. Master data: archived, never deleted (rule 2).';

create table public.factoring_submissions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  invoice_id uuid not null,
  factoring_company_id uuid not null,

  status public.factoring_status not null default 'submitted',
  submitted_at timestamptz not null default now(),

  -- What the factor paid now, what it is holding, and what it kept. Worked
  -- out from the rates when the invoice is submitted and then stored, because
  -- a rate that changes next year must not rewrite what happened last year.
  advance_cents integer not null default 0,
  reserve_cents integer not null default 0,
  fee_cents integer not null default 0,

  advanced_at timestamptz,
  released_at timestamptz,
  note text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (company_id, id),
  -- One live submission per invoice: an invoice factored twice is a carrier
  -- paid twice for one load, which is a conversation with a lawyer.
  unique (company_id, invoice_id),
  foreign key (company_id, invoice_id) references public.invoices (company_id, id)
    on delete cascade,
  foreign key (company_id, factoring_company_id)
    references public.factoring_companies (company_id, id)
);

create index factoring_submissions_company_status_idx
  on public.factoring_submissions (company_id, status, submitted_at desc);

create trigger factoring_submissions_touch_updated_at
  before update on public.factoring_submissions
  for each row execute function public.tm_tg_touch_updated_at();

comment on table public.factoring_submissions is
  'One invoice at one factor. The three figures are stored as they were on '
  'the day, not recomputed from today''s rates.';

-- An invoice knows which factor it went to, which is what the spec's
-- invoices.factoring_company_id is for.
alter table public.invoices
  add column factoring_company_id uuid,
  add constraint invoices_company_id_factoring_company_id_fkey
    foreign key (company_id, factoring_company_id)
    references public.factoring_companies (company_id, id)
    on delete set null (factoring_company_id);

select public.tm_apply_tenant_rls('factoring_companies', 'select,insert,update');
select public.tm_apply_tenant_rls('factoring_submissions', 'select,insert,update');
