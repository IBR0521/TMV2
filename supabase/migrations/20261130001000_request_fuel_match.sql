-- Phase 7a — asking for the fuel to be matched again.
--
-- The import queues the matching by itself. This is for the two times
-- somebody wants it again: a carrier who set the rule to suggest rather than
-- auto, and an office that has just added the truck a file's rows were
-- waiting for.
--
-- Takes no company_id: it comes from the session, like every other function a
-- user may call (CLAUDE.md rule 1).
create or replace function public.request_fuel_match()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_companies uuid[];
  v_company uuid;
  v_event uuid := gen_random_uuid();
  v_queued boolean := false;
begin
  select array_agg(c) into v_companies
    from (select public.auth_company_ids() as c) ids;

  if coalesce(array_length(v_companies, 1), 0) <> 1 then
    raise exception 'that account is not in exactly one carrier' using errcode = 'P0001';
  end if;

  v_company := v_companies[1];

  if to_regproc('graphile_worker.add_job') is not null then
    execute 'select graphile_worker.add_job($1, $2::json, null, null, null, $3)'
      using 'process_event',
            jsonb_build_object(
              'event_id', v_event,
              'company_id', v_company,
              'type', 'fuel_import.completed'
            )::text,
            'fuel_match:' || v_company::text;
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
    -- The count the rule needs: everything still waiting for a truck.
    jsonb_build_object(
      'imported',
      (select count(*) from public.fuel_purchases f
        where f.company_id = v_company and f.truck_id is null)
    ),
    'user',
    public.auth_user_id(),
    v_queued
  );
end;
$$;

revoke all on function public.request_fuel_match() from public, anon;
grant execute on function public.request_fuel_match() to authenticated, service_role;

comment on function public.request_fuel_match() is
  'Queues the fuel matching for the caller''s own carrier. Takes no '
  'company_id — it comes from the session.';
