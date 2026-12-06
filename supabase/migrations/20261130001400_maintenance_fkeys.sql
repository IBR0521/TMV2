-- Phase 8a — a composite foreign key cannot be set null as a pair.
--
-- 20261130001300 declared both of the work order's soft references with
-- "on delete set null" over the composite key (company_id, <id>). Postgres
-- takes that literally: deleting the expense sets BOTH columns to null, and
-- company_id is not null, so the delete fails with 23502 and a voided work
-- order keeps its cost in the books.
--
-- Found by tests/rls/maintenance.test.ts, voiding a finished work order.
--
-- The fix is to name the column that may be nulled, which Postgres 15 and
-- later allow. Every composite FK in TruckMates that is not a cascade should
-- be written this way.

alter table public.work_orders
  drop constraint work_orders_expense_fkey,
  drop constraint work_orders_schedule_fkey;

alter table public.work_orders
  add constraint work_orders_expense_fkey
    foreign key (company_id, expense_id) references public.expenses (company_id, id)
    on delete set null (expense_id),
  add constraint work_orders_schedule_fkey
    foreign key (company_id, schedule_id)
    references public.maintenance_schedules (company_id, id)
    on delete set null (schedule_id);
