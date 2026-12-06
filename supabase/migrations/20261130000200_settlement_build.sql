-- Phase 6a — what the weekly build needs: a number, somewhere to put the
-- exceptions, and a way for the office to ask for the week again.

alter table public.settlements
  -- What the build found and could not decide by itself: a load with no POD,
  -- a driver with no pay profile, a week that ends short. Kept rather than
  -- worked out again on every read, because it is a record of what the build
  -- saw — the same reason blocked_reason sits on an invoice.
  add column exceptions jsonb not null default '[]'::jsonb,

  -- An hourly driver's hours, typed by the office. TruckMates has no
  -- timeclock and is not going to invent one out of stop times.
  add column hours_worked numeric(6, 2) not null default 0
    check (hours_worked >= 0 and hours_worked <= 200);

comment on column public.settlements.exceptions is
  'What the weekly build could not settle by itself, as written by '
  'src/domain/pay.ts. Rebuilt with the draft; frozen once approved.';

-- ---------------------------------------------------------------------------
-- The settlement number
-- ---------------------------------------------------------------------------
-- Takes a company_id, so it is granted to the worker and to nobody else:
-- CLAUDE.md rule 1 is about functions an authenticated user can call, and
-- this one they cannot. The office never creates a settlement; the weekly
-- job does.
create or replace function public.tm_next_settlement_number(p_company_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_next bigint;
  v_prefix text;
begin
  update public.number_sequences
     set next_value = next_value + 1
   where company_id = p_company_id
     and name = 'settlement'
  returning next_value - 1, prefix into v_next, v_prefix;

  if v_next is null then
    raise exception 'this company has no settlement numbering set up'
      using errcode = 'P0001';
  end if;

  return coalesce(v_prefix, '') || v_next::text;
end;
$$;

revoke all on function public.tm_next_settlement_number(uuid) from public, anon, authenticated;
grant execute on function public.tm_next_settlement_number(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- "Build this week now"
-- ---------------------------------------------------------------------------
-- The weekly job runs on its own, but an office that has just entered the
-- miles on a load, or set up a pay profile that was missing, wants the week
-- again without waiting until next Monday.
--
-- It takes no arguments: the company comes from the session, like every other
-- function a user may call.
create or replace function public.request_week_build()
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

  if to_regproc('graphile_worker.add_job') is not null then
    -- One job per company however many times somebody clicks: the key
    -- coalesces them, the way driver facts do.
    execute 'select graphile_worker.add_job($1, $2::json, null, null, null, $3)'
      using 'close_the_week',
            json_build_object('company_id', v_company, 'requested', true),
            'close_the_week:' || v_company::text;
  end if;
end;
$$;

revoke all on function public.request_week_build() from public, anon;
grant execute on function public.request_week_build() to authenticated, service_role;

comment on function public.request_week_build() is
  'Queues the weekly settlement build for the caller''s own carrier. Takes no '
  'company_id: it comes from the session.';
