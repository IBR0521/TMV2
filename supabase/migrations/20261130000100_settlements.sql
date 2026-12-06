-- Phase 6a — how a driver is paid, and the week that pays them.
--
-- docs/spec/spec.md, Data model: Settlements. docs/spec/flows.md, flow 4.
--
-- Five tables. The one a driver cares about is settlement_lines: a statement
-- they can read down and add up themselves, because a driver who cannot
-- check their own pay stops trusting the carrier, and that is how a small
-- fleet loses the driver it just spent six weeks finding.
--
-- Amounts on a line are SIGNED. An earning is positive, a deduction is
-- negative, and the lines add up to the net. v1 kept deductions positive in
-- a separate bucket and then subtracted them somewhere else, which is how a
-- statement ends up disagreeing with itself.
--
-- Nothing here is deleted once it has been approved: an approved settlement
-- is a document a driver has been shown, and the trigger at the bottom of
-- this file refuses to change one even through a direct update from the
-- app's own role.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
-- The four ways a driver is paid. v1 also had "hybrid" (per mile plus a
-- percentage); nobody at this fleet size runs one, and a driver who cannot
-- say in one sentence how they are paid does not trust the statement.
create type public.pay_basis as enum ('per_mile', 'percent', 'flat', 'hourly');

create type public.deduction_frequency as enum ('weekly', 'monthly');

create type public.settlement_status as enum ('draft', 'approved', 'paid', 'void');

create type public.settlement_line_kind as enum (
  'earning', 'deduction', 'reimbursement', 'advance', 'adjustment'
);

-- ---------------------------------------------------------------------------
-- pay_profiles: how a driver is paid, versioned
-- ---------------------------------------------------------------------------
create table public.pay_profiles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  driver_id uuid not null,

  basis public.pay_basis not null,
  -- per_mile: cents a mile. flat: cents a load. hourly: cents an hour.
  -- Zero for a percentage driver.
  rate_cents integer not null default 0 check (rate_cents >= 0 and rate_cents <= 1_000_000),
  -- Basis points for a percentage driver: 2800 is 28%. Zero for the rest.
  percent_bp integer not null default 0 check (percent_bp >= 0 and percent_bp <= 10_000),

  -- What this driver is promised whatever the week does. Null for most.
  minimum_cents integer check (minimum_cents is null or minimum_cents >= 0),

  effective_from date not null,
  -- Null while this is the one in force.
  effective_to date,

  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (company_id, id),
  constraint pay_profiles_driver_fkey
    foreign key (company_id, driver_id)
    references public.drivers (company_id, id) on delete cascade,

  -- Exactly the figure its basis uses, and no other.
  constraint pay_profiles_rate_matches_basis check (
    case basis
      when 'percent' then percent_bp > 0 and rate_cents = 0
      else rate_cents > 0 and percent_bp = 0
    end
  ),
  constraint pay_profiles_dates check (effective_to is null or effective_to >= effective_from)
);

create index pay_profiles_company_driver_idx
  on public.pay_profiles (company_id, driver_id, effective_from desc);

create trigger pay_profiles_touch_updated_at
  before update on public.pay_profiles
  for each row execute function public.tm_tg_touch_updated_at();

comment on table public.pay_profiles is
  'How a driver is paid, with the dates it applied. A load is paid by the '
  'profile in force on the day it was delivered, so changing pay today never '
  'rewrites what last week was worth.';

-- Two profiles covering the same day would make a week's pay depend on which
-- row was read first. A constraint cannot say this without btree_gist, and a
-- trigger can say it in words somebody can act on.
create or replace function public.tm_tg_pay_profile_no_overlap()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_clash date;
begin
  select p.effective_from into v_clash
    from public.pay_profiles p
   where p.company_id = new.company_id
     and p.driver_id = new.driver_id
     and p.id <> new.id
     and daterange(p.effective_from, p.effective_to, '[]')
         && daterange(new.effective_from, new.effective_to, '[]')
   limit 1;

  if found then
    raise exception
      'this driver already has a pay profile covering %', v_clash
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create trigger pay_profiles_no_overlap
  before insert or update on public.pay_profiles
  for each row execute function public.tm_tg_pay_profile_no_overlap();

-- ---------------------------------------------------------------------------
-- recurring_deductions: insurance, a lease, escrow
-- ---------------------------------------------------------------------------
create table public.recurring_deductions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  driver_id uuid not null,

  kind text not null check (kind in ('insurance', 'lease', 'escrow', 'other')),
  description text,
  amount_cents integer not null check (amount_cents > 0),
  frequency public.deduction_frequency not null default 'weekly',

  starts_on date not null default current_date,
  -- Null while it runs.
  ends_on date,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (company_id, id),
  constraint recurring_deductions_driver_fkey
    foreign key (company_id, driver_id)
    references public.drivers (company_id, id) on delete cascade,
  constraint recurring_deductions_dates check (ends_on is null or ends_on >= starts_on)
);

create index recurring_deductions_company_driver_idx
  on public.recurring_deductions (company_id, driver_id);

create trigger recurring_deductions_touch_updated_at
  before update on public.recurring_deductions
  for each row execute function public.tm_tg_touch_updated_at();

comment on column public.recurring_deductions.frequency is
  'weekly: every settlement. monthly: the first settlement whose period ends '
  'in that calendar month, so a lease is taken once a month however the weeks '
  'fall.';

-- ---------------------------------------------------------------------------
-- driver_advances: money handed over before the week closed
-- ---------------------------------------------------------------------------
-- The spec lists an "advance" line kind but nowhere to keep one before the
-- week closes, and a driver who asks for $300 on Wednesday is the commonest
-- thing in this business. Recorded here, taken off the settlement that covers
-- the day it was paid.
create table public.driver_advances (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  driver_id uuid not null,

  paid_on date not null default current_date,
  amount_cents integer not null check (amount_cents > 0),
  note text,

  -- Set when it lands on a settlement, so it is taken off once and once only.
  settlement_id uuid,

  voided_at timestamptz,
  void_reason text,
  created_by uuid references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (company_id, id),
  constraint driver_advances_driver_fkey
    foreign key (company_id, driver_id)
    references public.drivers (company_id, id) on delete cascade
);

create index driver_advances_company_driver_idx
  on public.driver_advances (company_id, driver_id, paid_on);
create index driver_advances_open_idx
  on public.driver_advances (company_id, driver_id)
  where settlement_id is null and voided_at is null;

create trigger driver_advances_touch_updated_at
  before update on public.driver_advances
  for each row execute function public.tm_tg_touch_updated_at();

-- ---------------------------------------------------------------------------
-- settlements
-- ---------------------------------------------------------------------------
create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  -- Human-readable, per company, from number_sequences (rule 2).
  settlement_number text not null check (length(btrim(settlement_number)) > 0),
  driver_id uuid not null,

  period_start date not null,
  period_end date not null,

  status public.settlement_status not null default 'draft',

  -- Worked out from the lines and kept, because a settlement is what the
  -- driver was shown and not what today's rates would produce.
  gross_cents integer not null default 0,
  deductions_cents integer not null default 0,
  net_cents integer not null default 0,

  -- An owner-operator who ended last week owing money starts this one with
  -- it (flows.md, flow 4). Never positive: a carrier does not carry a
  -- driver's surplus forward, it pays it.
  carried_in_cents integer not null default 0 check (carried_in_cents <= 0),
  carried_out_cents integer not null default 0 check (carried_out_cents <= 0),

  approved_at timestamptz,
  approved_by uuid references public.users (id),
  paid_at timestamptz,
  paid_by uuid references public.users (id),
  paid_reference text,
  void_reason text,

  -- The statement PDF, in storage. Phase 6b.
  statement_path text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (company_id, id),
  unique (company_id, settlement_number),
  -- One settlement per driver per period: the weekly job can run twice and
  -- an office can click twice.
  unique (company_id, driver_id, period_start),
  constraint settlements_driver_fkey
    foreign key (company_id, driver_id)
    references public.drivers (company_id, id) on delete cascade,
  constraint settlements_period check (period_end >= period_start)
);

create index settlements_company_status_idx
  on public.settlements (company_id, status, period_end desc);
create index settlements_company_driver_idx
  on public.settlements (company_id, driver_id, period_end desc);

create trigger settlements_touch_updated_at
  before update on public.settlements
  for each row execute function public.tm_tg_touch_updated_at();

-- ---------------------------------------------------------------------------
-- settlement_lines
-- ---------------------------------------------------------------------------
create table public.settlement_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  settlement_id uuid not null,

  kind public.settlement_line_kind not null,
  -- The load this line pays for, where there is one.
  load_id uuid,
  description text not null check (length(btrim(description)) > 0),
  -- Signed: an earning is positive, a deduction negative. The lines add up
  -- to the net.
  amount_cents integer not null,
  seq integer not null default 1,
  -- Whether the weekly job put it there or a person did.
  source text not null default 'auto' check (source in ('auto', 'manual')),

  created_by uuid references public.users (id),
  created_at timestamptz not null default now(),

  unique (company_id, id),
  constraint settlement_lines_settlement_fkey
    foreign key (company_id, settlement_id)
    references public.settlements (company_id, id) on delete cascade,
  constraint settlement_lines_load_fkey
    foreign key (company_id, load_id)
    references public.loads (company_id, id) on delete set null,
  -- An earning and a reimbursement are owed; a deduction and an advance come
  -- off. An adjustment is a correction and goes either way.
  constraint settlement_lines_sign check (
    case kind
      when 'earning' then amount_cents >= 0
      when 'reimbursement' then amount_cents >= 0
      when 'deduction' then amount_cents <= 0
      when 'advance' then amount_cents <= 0
      else true
    end
  )
);

create index settlement_lines_company_settlement_idx
  on public.settlement_lines (company_id, settlement_id, seq);
-- "Has this load been paid already?", asked once per load by the weekly job.
create index settlement_lines_company_load_idx
  on public.settlement_lines (company_id, load_id)
  where load_id is not null;

comment on column public.settlement_lines.amount_cents is
  'Signed. Earnings and reimbursements positive, deductions and advances '
  'negative, adjustments either way. The lines add up to the net.';

-- ---------------------------------------------------------------------------
-- An approved settlement is locked, at the database
-- ---------------------------------------------------------------------------
-- docs/build-plan.md, phase 6 "done when": "An approved settlement cannot be
-- changed, even by a direct database update from the app's user role."
--
-- So this is a trigger rather than a check in a service. A service can be
-- bypassed by the next person who writes a query; a trigger cannot.
create or replace function public.tm_tg_settlement_locked()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'a settlement is voided, never deleted' using errcode = 'P0001';
  end if;

  if old.status = 'draft' then
    return new;
  end if;

  -- Past draft, only the three things that happen afterwards may happen:
  -- it is paid, it is voided, or the statement PDF is filed against it.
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

create trigger settlements_locked
  before update or delete on public.settlements
  for each row execute function public.tm_tg_settlement_locked();

create or replace function public.tm_tg_settlement_line_locked()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.settlement_status;
  v_settlement uuid := coalesce(new.settlement_id, old.settlement_id);
begin
  select s.status into v_status
    from public.settlements s
   where s.id = v_settlement;

  -- The parent going with it (a company deleted) takes its lines too.
  if not found then
    return coalesce(new, old);
  end if;

  if v_status <> 'draft' then
    raise exception
      'that settlement has been approved; put the correction on the next one'
      using errcode = 'P0001';
  end if;

  return coalesce(new, old);
end;
$$;

create trigger settlement_lines_locked
  before insert or update or delete on public.settlement_lines
  for each row execute function public.tm_tg_settlement_line_locked();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
-- Pay is money, so nothing here is deleted but a line on a draft somebody is
-- still working out.
select public.tm_apply_tenant_rls('pay_profiles', 'select,insert,update');
select public.tm_apply_tenant_rls('recurring_deductions', 'select,insert,update,delete');
select public.tm_apply_tenant_rls('driver_advances', 'select,insert,update');
select public.tm_apply_tenant_rls('settlements', 'select,insert,update');
select public.tm_apply_tenant_rls('settlement_lines', 'select,insert,update,delete');

-- A driver sees their own settlements, once they have been approved. A draft
-- is the office still working: showing a driver a figure that is about to
-- change is how an argument starts.
create policy settlements_read_own on public.settlements
  for select to authenticated
  using (
    driver_id in (select public.auth_driver_ids())
    and status in ('approved', 'paid')
  );

create policy settlement_lines_read_own on public.settlement_lines
  for select to authenticated
  using (
    settlement_id in (
      select s.id from public.settlements s
       where s.driver_id in (select public.auth_driver_ids())
         and s.status in ('approved', 'paid')
    )
  );

-- ---------------------------------------------------------------------------
-- What the carrier decides about pay
-- ---------------------------------------------------------------------------
alter table public.companies
  -- The last day of the pay period, 0 = Sunday. The week closes at the hour
  -- after it, in this carrier's own zone, which is what makes the Monday
  -- card land on a Monday.
  add column week_ends_on smallint not null default 0 check (week_ends_on between 0 and 6),
  add column week_closes_at_hour smallint not null default 0
    check (week_closes_at_hour between 0 and 23),

  -- Who may approve pay. The owner always may.
  add column settlement_approvers text not null default 'owner'
    check (settlement_approvers in ('owner', 'owner_and_accounting')),

  -- What a percentage driver takes a percentage OF. all_billed is everything
  -- the customer was billed for the load; linehaul_only keeps the fuel
  -- surcharge and the accessorials with the carrier. Either way a charge the
  -- driver is separately reimbursed for — a lumper they paid at the dock —
  -- is left out, or they would be paid for it twice.
  add column pay_percent_base text not null default 'all_billed'
    check (pay_percent_base in ('all_billed', 'linehaul_only'));

comment on column public.companies.week_ends_on is
  'Last day of the pay period: 0 = Sunday, so the default week is Monday to '
  'Sunday and settlements are built in the small hours of Monday.';
comment on column public.companies.pay_percent_base is
  'What a percentage driver is paid a percentage of. Charges reimbursed to '
  'the driver are excluded from both: see src/domain/pay.ts.';
