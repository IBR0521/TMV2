-- Phase 6b — request_week_build never ran.
--
-- It picked the caller's company with min() over a set of uuids, and Postgres
-- has no min(uuid): every call raised "function min(uuid) does not exist".
-- Nothing caught it because the button was never pressed in a test — the
-- week was always built by the worker's own schedule, which does not go
-- through this function at all.
--
-- Fixed with an array, which also reads as what it means: this account must
-- be in exactly one carrier for "my carrier" to mean anything.
create or replace function public.request_week_build(p_day date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_companies uuid[];
  v_company uuid;
begin
  select array_agg(c) into v_companies
    from (select public.auth_company_ids() as c) ids;

  if coalesce(array_length(v_companies, 1), 0) <> 1 then
    raise exception 'that account is not in exactly one carrier' using errcode = 'P0001';
  end if;

  v_company := v_companies[1];

  if p_day is not null and p_day > current_date then
    raise exception 'that week has not happened yet' using errcode = 'P0001';
  end if;

  if to_regproc('graphile_worker.add_job') is not null then
    execute 'select graphile_worker.add_job($1, $2::json, null, null, null, $3)'
      using 'close_the_week',
            json_build_object(
              'company_id', v_company,
              'requested', true,
              'day', p_day
            ),
            'close_the_week:' || v_company::text || ':' || coalesce(p_day::text, 'last');
  end if;
end;
$$;

revoke all on function public.request_week_build(date) from public, anon;
grant execute on function public.request_week_build(date) to authenticated, service_role;
