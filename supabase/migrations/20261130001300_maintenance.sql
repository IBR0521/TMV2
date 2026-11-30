-- Phase 8a — keeping the trucks on the road.
--
-- docs/spec/spec.md, Data model: Maintenance. Two tables: what comes round
-- again, and what was actually done about it.
--
-- A schedule is master data and is archived, never deleted. A work order is
-- a record of money spent and is voided the same way.

create type public.unit_kind as enum ('truck', 'trailer');

create type public.work_order_status as enum ('planned', 'in_progress', 'done', 'void');

-- ---------------------------------------------------------------------------
-- maintenance_schedules
-- ---------------------------------------------------------------------------
create table public.maintenance_schedules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,

  unit_type public.unit_kind not null default 'truck',
  truck_id uuid,
  trailer_id uuid,

  task text not null check (length(btrim(task)) > 0),

  -- Either or both: an oil change comes round on miles, an inspection on the
  -- calendar, and a brake check on whichever arrives first.
  interval_miles integer check (interval_miles is null or interval_miles > 0),
  interval_days integer check (interval_days is null or interval_days > 0),

  last_done_on date,
  last_done_odometer integer check (last_done_odometer is null or last_done_odometer >= 0),

  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (company_id, id),
  constraint maintenance_schedules_truck_fkey
    foreign key (company_id, truck_id) references public.trucks (company_id, id) on delete cascade,
  constraint maintenance_schedules_trailer_fkey
    foreign key (company_id, trailer_id) references public.trailers (company_id, id) on delete cascade,
  -- One unit, and the right kind of one.
  constraint maintenance_schedules_one_unit check (
    (unit_type = 'truck' and truck_id is not null and trailer_id is null)
    or (unit_type = 'trailer' and trailer_id is not null and truck_id is null)
  ),
  -- A schedule with neither interval never comes round at all.
  constraint maintenance_schedules_an_interval check (
    interval_miles is not null or interval_days is not null
  )
);

create index maintenance_schedules_company_idx
  on public.maintenance_schedules (company_id)
  where archived_at is null;
create index maintenance_schedules_company_truck_idx
  on public.maintenance_schedules (company_id, truck_id);

create trigger maintenance_schedules_touch_updated_at
  before update on public.maintenance_schedules
  for each row execute function public.tm_tg_touch_updated_at();

comment on table public.maintenance_schedules is
  'What comes round again on a unit: by miles, by days, or by whichever '
  'arrives first. When it was last done is on the row, so nothing has to be '
  'worked out from the work orders.';

-- ---------------------------------------------------------------------------
-- work_orders
-- ---------------------------------------------------------------------------
create table public.work_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,

  unit_type public.unit_kind not null default 'truck',
  truck_id uuid,
  trailer_id uuid,
  -- The schedule it came from, when it came from one.
  schedule_id uuid,

  description text not null check (length(btrim(description)) > 0),
  status public.work_order_status not null default 'planned',
  vendor text,
  cost_cents integer not null default 0 check (cost_cents >= 0),
  odometer_miles integer check (odometer_miles is null or odometer_miles >= 0),

  opened_on date not null default current_date,
  completed_on date,
  note text,
  -- The cost, once it is done, also lands in expenses so it counts towards
  -- what a truck costs to run.
  expense_id uuid,

  created_by uuid references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (company_id, id),
  constraint work_orders_truck_fkey
    foreign key (company_id, truck_id) references public.trucks (company_id, id) on delete cascade,
  constraint work_orders_trailer_fkey
    foreign key (company_id, trailer_id) references public.trailers (company_id, id) on delete cascade,
  constraint work_orders_schedule_fkey
    foreign key (company_id, schedule_id)
    references public.maintenance_schedules (company_id, id) on delete set null,
  constraint work_orders_expense_fkey
    foreign key (company_id, expense_id) references public.expenses (company_id, id) on delete set null,
  constraint work_orders_one_unit check (
    (unit_type = 'truck' and truck_id is not null and trailer_id is null)
    or (unit_type = 'trailer' and trailer_id is not null and truck_id is null)
  ),
  constraint work_orders_done_has_a_day check (
    status <> 'done' or completed_on is not null
  )
);

create index work_orders_company_status_idx
  on public.work_orders (company_id, status, opened_on desc);
create index work_orders_company_truck_idx on public.work_orders (company_id, truck_id);

create trigger work_orders_touch_updated_at
  before update on public.work_orders
  for each row execute function public.tm_tg_touch_updated_at();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
-- A schedule is archived and a work order is voided; neither is deleted.
select public.tm_apply_tenant_rls('maintenance_schedules', 'select,insert,update');
select public.tm_apply_tenant_rls('work_orders', 'select,insert,update');
