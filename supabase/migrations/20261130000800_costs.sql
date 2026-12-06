-- Phase 7a — what a carrier spends, and the quarter they file.
--
-- docs/spec/spec.md, Data model: Costs. Four tables, one of them global:
-- fuel tax rates are the same for everybody and come from a file each
-- quarter, like fmcsa_carriers.
--
-- Money is integer cents (CLAUDE.md rule 2). Gallons and miles are not money
-- and are stored as numerics with the precision a pump prints: a fuel receipt
-- says 118.432 gallons and an IFTA return wants that, not 118.

create type public.expense_category as enum (
  'fuel', 'tolls', 'scales', 'repair', 'tires', 'permits', 'insurance',
  'lumper', 'parking', 'supplies', 'other'
);

create type public.fuel_source as enum ('import', 'receipt', 'manual');

create type public.ifta_status as enum ('draft', 'reviewed', 'filed', 'void');

-- ---------------------------------------------------------------------------
-- expenses
-- ---------------------------------------------------------------------------
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,

  category public.expense_category not null default 'other',
  spent_on date not null default current_date,
  amount_cents integer not null check (amount_cents >= 0),
  vendor text,
  note text,

  -- What it belongs to. All optional: a cost can be the fleet's rather than
  -- any one truck's.
  truck_id uuid,
  driver_id uuid,
  load_id uuid,
  -- The receipt it was read from, where there was one.
  document_id uuid,

  -- The two flags that make an expense somebody's pay: a driver who paid for
  -- it out of pocket gets it back, and a cost that is theirs to carry comes
  -- off their settlement (phase 6).
  reimburse_driver boolean not null default false,
  deduct_driver boolean not null default false,
  -- The settlement that settled it, so it is handed over once.
  settlement_id uuid,

  created_by uuid references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (company_id, id),
  constraint expenses_truck_fkey
    foreign key (company_id, truck_id) references public.trucks (company_id, id) on delete set null,
  constraint expenses_driver_fkey
    foreign key (company_id, driver_id) references public.drivers (company_id, id) on delete set null,
  constraint expenses_load_fkey
    foreign key (company_id, load_id) references public.loads (company_id, id) on delete set null,
  constraint expenses_document_fkey
    foreign key (company_id, document_id) references public.documents (company_id, id) on delete set null,
  constraint expenses_settlement_fkey
    foreign key (company_id, settlement_id) references public.settlements (company_id, id) on delete set null,
  -- Paying a driver back for something and charging them for it at the same
  -- time is somebody's mistake, not a thing anybody means.
  constraint expenses_not_both check (not (reimburse_driver and deduct_driver))
);

create index expenses_company_date_idx on public.expenses (company_id, spent_on desc);
create index expenses_company_truck_idx on public.expenses (company_id, truck_id);
create index expenses_company_load_idx on public.expenses (company_id, load_id);
create index expenses_open_driver_idx on public.expenses (company_id, driver_id)
  where settlement_id is null and (reimburse_driver or deduct_driver);

create trigger expenses_touch_updated_at
  before update on public.expenses
  for each row execute function public.tm_tg_touch_updated_at();

comment on table public.expenses is
  'Any cost. Fuel bought on a fuel card lives in fuel_purchases instead, '
  'because IFTA needs the gallons and the state it was pumped in.';

-- ---------------------------------------------------------------------------
-- fuel_purchases
-- ---------------------------------------------------------------------------
create table public.fuel_purchases (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,

  bought_on date not null,
  -- Where it was pumped. The whole of IFTA turns on this.
  state text not null check (state ~ '^[A-Z]{2}$'),
  gallons numeric(9, 3) not null check (gallons > 0),
  amount_cents integer not null check (amount_cents >= 0),

  truck_id uuid,
  driver_id uuid,
  load_id uuid,
  document_id uuid,

  source public.fuel_source not null default 'manual',
  -- What the card file called the truck, kept so an unmatched row can be
  -- matched by hand later without opening the CSV again.
  card_unit text,
  vendor text,
  reference text,

  created_by uuid references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (company_id, id),
  -- One purchase per card reference: a file imported twice is the commonest
  -- way a carrier doubles their fuel cost.
  unique (company_id, reference),
  constraint fuel_purchases_truck_fkey
    foreign key (company_id, truck_id) references public.trucks (company_id, id) on delete set null,
  constraint fuel_purchases_driver_fkey
    foreign key (company_id, driver_id) references public.drivers (company_id, id) on delete set null,
  constraint fuel_purchases_load_fkey
    foreign key (company_id, load_id) references public.loads (company_id, id) on delete set null,
  constraint fuel_purchases_document_fkey
    foreign key (company_id, document_id) references public.documents (company_id, id) on delete set null
);

create index fuel_purchases_company_date_idx on public.fuel_purchases (company_id, bought_on desc);
create index fuel_purchases_company_state_idx on public.fuel_purchases (company_id, state, bought_on);
create index fuel_purchases_unmatched_idx on public.fuel_purchases (company_id, bought_on desc)
  where truck_id is null;

create trigger fuel_purchases_touch_updated_at
  before update on public.fuel_purchases
  for each row execute function public.tm_tg_touch_updated_at();

comment on column public.fuel_purchases.reference is
  'The fuel card''s own transaction id. Unique per carrier, so importing the '
  'same file twice adds nothing the second time.';

-- ---------------------------------------------------------------------------
-- ifta_reports
-- ---------------------------------------------------------------------------
create table public.ifta_reports (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,

  year integer not null check (year between 2020 and 2100),
  quarter integer not null check (quarter between 1 and 4),
  status public.ifta_status not null default 'draft',

  -- The whole return as it was worked out, state by state: miles, taxable
  -- gallons, gallons bought, the rate used and the tax or credit. Kept rather
  -- than recomputed, because a filed return is what was filed — and a rate
  -- that changes next year must not rewrite last year's.
  lines jsonb not null default '[]'::jsonb,

  total_miles numeric(10, 1) not null default 0,
  total_gallons numeric(10, 3) not null default 0,
  /** Miles per gallon for the quarter, the figure the whole return turns on. */
  fleet_mpg numeric(6, 3) not null default 0,
  net_tax_cents integer not null default 0,

  built_at timestamptz not null default now(),
  filed_at timestamptz,
  note text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (company_id, id),
  unique (company_id, year, quarter)
);

create index ifta_reports_company_period_idx
  on public.ifta_reports (company_id, year desc, quarter desc);

create trigger ifta_reports_touch_updated_at
  before update on public.ifta_reports
  for each row execute function public.tm_tg_touch_updated_at();

-- ---------------------------------------------------------------------------
-- ifta_tax_rates — global, not tenant-scoped
-- ---------------------------------------------------------------------------
-- The same published rate for every carrier in a jurisdiction, loaded from a
-- file each quarter like fmcsa_carriers. No company_id, readable by anyone
-- signed in, written only by the worker.
create table public.ifta_tax_rates (
  state text not null check (state ~ '^[A-Z]{2}$'),
  year integer not null check (year between 2020 and 2100),
  quarter integer not null check (quarter between 1 and 4),
  -- Dollars a gallon, as the jurisdictions publish it: 0.2950.
  rate numeric(8, 4) not null check (rate >= 0),
  -- Where the figure came from, so a wrong one can be traced.
  source text,
  refreshed_at timestamptz not null default now(),

  primary key (state, year, quarter)
);

alter table public.ifta_tax_rates enable row level security;
revoke all on table public.ifta_tax_rates from anon, authenticated;
grant select on table public.ifta_tax_rates to authenticated;

create policy ifta_tax_rates_read on public.ifta_tax_rates
  for select to authenticated
  using (true);

comment on table public.ifta_tax_rates is
  'Published fuel tax rates by jurisdiction and quarter. Public reference '
  'data: readable by any signed-in user, written only by the worker.';

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
-- An expense or a fuel purchase entered by mistake is removed, not voided:
-- it is a record of a cost, and a cost that never happened is not a record
-- of anything. A report is voided, because it may have been filed.
select public.tm_apply_tenant_rls('expenses', 'select,insert,update,delete');
select public.tm_apply_tenant_rls('fuel_purchases', 'select,insert,update,delete');
select public.tm_apply_tenant_rls('ifta_reports', 'select,insert,update');

-- A driver sees what they are owed or charged for, and nothing else of the
-- carrier's costs.
create policy expenses_read_own on public.expenses
  for select to authenticated
  using (
    driver_id in (select public.auth_driver_ids())
    and (reimburse_driver or deduct_driver)
  );
