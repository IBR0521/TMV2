-- Phase 5a — invoices, and the money that comes back.
--
-- docs/spec/spec.md, Data model: Billing. Four tables, and the one that makes
-- the difference to a carrier is payment_allocations: a broker pays one cheque
-- for four loads, and until that can be recorded as one payment split four
-- ways, somebody is doing it on paper.
--
-- Nothing here is ever deleted. A financial record is voided (CLAUDE.md rule
-- 2), so the grants below carry no delete on invoices or payments — only on
-- allocations, which are not a record of anything but a split somebody is
-- still working out.

create type public.invoice_status as enum ('draft', 'sent', 'partly_paid', 'paid', 'void');

create type public.payment_method as enum ('check', 'ach', 'wire', 'card', 'cash', 'factoring', 'other');

-- ---------------------------------------------------------------------------
-- invoices
-- ---------------------------------------------------------------------------
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  -- Human-readable, per company, from number_sequences (rule 2).
  invoice_number text not null check (length(btrim(invoice_number)) > 0),
  customer_id uuid,

  status public.invoice_status not null default 'draft',
  issued_on date not null default current_date,
  -- From the customer's payment terms when the invoice is sent.
  due_on date not null,

  -- Worked out from the lines and the tax rules at the moment it was made,
  -- and kept, because an invoice is what was sent and not what today's
  -- settings would produce.
  subtotal_cents integer not null default 0,
  tax_cents integer not null default 0,
  total_cents integer not null default 0,

  -- Why it cannot be sent yet: "Missing BOL" (docs/spec/flows.md, flow 3).
  blocked_reason text,

  sent_at timestamptz,
  voided_at timestamptz,
  void_reason text,

  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (company_id, id),
  unique (company_id, invoice_number),
  foreign key (company_id, customer_id) references public.customers (company_id, id)
    on delete set null (customer_id),

  constraint invoices_total_adds_up check (total_cents = subtotal_cents + tax_cents),
  constraint invoices_void_has_a_reason check (voided_at is null or void_reason is not null)
);

create index invoices_company_status_idx on public.invoices (company_id, status, due_on);
create index invoices_company_customer_idx on public.invoices (company_id, customer_id)
  where customer_id is not null;

create trigger invoices_touch_updated_at
  before update on public.invoices
  for each row execute function public.tm_tg_touch_updated_at();

comment on table public.invoices is
  'What a customer owes. Overdue is worked out from due_on and never stored '
  '(rule 3); so is whether it is partly paid, which comes from the '
  'allocations against it.';

-- ---------------------------------------------------------------------------
-- invoice_lines
-- ---------------------------------------------------------------------------
create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  invoice_id uuid not null,
  -- Which load this line is for. An invoice usually covers one, but a broker
  -- who wants them batched gets several on one invoice.
  load_id uuid,
  -- Where it came from, so a line can be traced back to the charge on the
  -- load rather than looking like it was typed.
  load_charge_id uuid,

  kind public.charge_kind not null default 'other',
  description text not null check (length(btrim(description)) > 0),
  amount_cents integer not null,
  seq integer not null default 1,

  created_at timestamptz not null default now(),

  unique (company_id, id),
  foreign key (company_id, invoice_id) references public.invoices (company_id, id)
    on delete cascade,
  foreign key (company_id, load_id) references public.loads (company_id, id)
    on delete set null (load_id),
  foreign key (company_id, load_charge_id) references public.load_charges (company_id, id)
    on delete set null (load_charge_id)
);

create index invoice_lines_company_invoice_idx
  on public.invoice_lines (company_id, invoice_id, seq);

comment on table public.invoice_lines is
  'Usually one per billable charge on the load. A negative amount is a credit '
  'and is allowed: an adjustment is part of the record, not a reason to '
  'rewrite the invoice.';

-- ---------------------------------------------------------------------------
-- payments
-- ---------------------------------------------------------------------------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  customer_id uuid,

  amount_cents integer not null check (amount_cents > 0),
  received_on date not null default current_date,
  method public.payment_method not null default 'check',
  -- The cheque number, the ACH trace, whatever is written on it.
  reference text,
  notes text,

  voided_at timestamptz,
  void_reason text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (company_id, id),
  foreign key (company_id, customer_id) references public.customers (company_id, id)
    on delete set null (customer_id),
  constraint payments_void_has_a_reason check (voided_at is null or void_reason is not null)
);

create index payments_company_received_idx on public.payments (company_id, received_on desc);

create trigger payments_touch_updated_at
  before update on public.payments
  for each row execute function public.tm_tg_touch_updated_at();

comment on table public.payments is
  'One cheque, once. What it covers is in payment_allocations.';

-- ---------------------------------------------------------------------------
-- payment_allocations
-- ---------------------------------------------------------------------------
create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  payment_id uuid not null,
  invoice_id uuid not null,
  amount_cents integer not null check (amount_cents > 0),
  created_at timestamptz not null default now(),

  unique (company_id, id),
  -- One line per invoice on a payment: a cheque covering an invoice twice is
  -- somebody having entered it twice.
  unique (company_id, payment_id, invoice_id),
  foreign key (company_id, payment_id) references public.payments (company_id, id)
    on delete cascade,
  foreign key (company_id, invoice_id) references public.invoices (company_id, id)
    on delete cascade
);

create index payment_allocations_company_invoice_idx
  on public.payment_allocations (company_id, invoice_id);

comment on table public.payment_allocations is
  'How one payment is split across the invoices it covers. Deletable, unlike '
  'the payment itself: a split is somebody working out what a cheque was for.';

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
-- No delete on the money itself: a financial record is voided (rule 2).
select public.tm_apply_tenant_rls('invoices', 'select,insert,update');
select public.tm_apply_tenant_rls('invoice_lines', 'select,insert,update,delete');
select public.tm_apply_tenant_rls('payments', 'select,insert,update');
select public.tm_apply_tenant_rls('payment_allocations', 'select,insert,update,delete');
