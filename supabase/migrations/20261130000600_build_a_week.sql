-- Phase 6b — building a week the office asks for by name.
--
-- request_week_build() built the week that had just closed and nothing else.
-- That covers the Monday morning it exists for, and not the two times an
-- office actually needs this: a week the worker was down for, and the week
-- before they started using TruckMates at all.
--
-- It takes a day, not a period: the carrier's own week is worked out from it
-- (src/domain/pay.ts, weekContaining), so nobody has to know whether their
-- weeks start on a Monday. Still no company_id — that comes from the session.
create or replace function public.request_week_build(p_day date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid;
  v_count integer;
begin
  select count(*), min(c) into v_count, v_company
    from (select public.auth_company_ids() as c) ids;

  if v_count <> 1 or v_company is null then
    raise exception 'that account is not in exactly one carrier' using errcode = 'P0001';
  end if;

  if p_day is not null and p_day > current_date then
    raise exception 'that week has not happened yet' using errcode = 'P0001';
  end if;

  if to_regproc('graphile_worker.add_job') is not null then
    -- One job per company per week asked for, however many times somebody
    -- clicks.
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

-- The no-argument version is gone: the default covers it, and two overloads
-- of the same name is how a caller ends up invoking the wrong one.
drop function if exists public.request_week_build();

comment on function public.request_week_build(date) is
  'Queues the settlement build for the caller''s own carrier: the week that '
  'has just closed, or the week containing the day given. Takes no '
  'company_id — it comes from the session.';
