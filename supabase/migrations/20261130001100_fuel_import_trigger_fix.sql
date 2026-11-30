-- Phase 7a — the fuel-import trigger picked its company with min(uuid).
--
-- Postgres has no min() for uuid, so every insert into fuel_purchases raised
-- "function min(uuid) does not exist" — the same mistake as
-- request_week_build made in 6b, caught here by the RLS fixture rather than
-- by anybody using the screen.
--
-- An insert statement is always one carrier's rows (RLS sees to that), so any
-- row's company_id is the company's.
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
  select count(*), (array_agg(i.company_id))[1]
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
