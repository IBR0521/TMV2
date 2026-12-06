-- Phase 7a — importing a fuel-card file.
--
-- docs/build-plan.md, phase 7 step 6: "Fuel-card CSV import with remembered
-- column matching; a rule matches purchases to trucks and loads and suggests
-- fixes for unmatched ones."
--
-- The import is the same importer phase 2 built for trucks, drivers and
-- customers — the same column matching, the same remembered choices — with
-- one more kind.
alter type public.import_kind add value if not exists 'fuel';

-- ---------------------------------------------------------------------------
-- One event for a whole file
-- ---------------------------------------------------------------------------
-- A row trigger would raise four hundred events for a four-hundred-row file
-- and the office would get four hundred cards. This is a statement trigger
-- over the transition table: one insert, one event, however many rows went in
-- — and still in the same transaction as the rows themselves (CLAUDE.md rule
-- 4).
create or replace function public.tm_tg_fuel_import_done()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid;
  v_imported integer;
  v_event uuid := gen_random_uuid();
  v_queued boolean := false;
begin
  select count(*), min(i.company_id)::uuid
    into v_imported, v_company
    from inserted i
   where i.source = 'import';

  if coalesce(v_imported, 0) = 0 or v_company is null then
    return null;
  end if;

  if to_regproc('graphile_worker.add_job') is not null then
    execute 'select graphile_worker.add_job($1, $2::json)'
      using 'process_event',
            jsonb_build_object(
              'event_id', v_event,
              'company_id', v_company,
              'type', 'fuel_import.completed'
            )::text;
    v_queued := true;
  end if;

  insert into public.events (
    id, company_id, type, subject_type, subject_id, payload,
    actor_type, actor_id, job_queued
  )
  values (
    v_event,
    v_company,
    'fuel_import.completed',
    'company',
    v_company,
    jsonb_build_object('imported', v_imported),
    case when public.auth_user_id() is null then 'system' else 'user' end,
    public.auth_user_id(),
    v_queued
  );

  return null;
end;
$$;

revoke all on function public.tm_tg_fuel_import_done() from public;

create trigger fuel_purchases_import_done
  after insert on public.fuel_purchases
  referencing new table as inserted
  for each statement
  execute function public.tm_tg_fuel_import_done();

comment on trigger fuel_purchases_import_done on public.fuel_purchases is
  'One event per imported file, not per row: a four-hundred-row card file '
  'should put one thing on Today.';
