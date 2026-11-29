-- Phase 4a — what the driver did, as a fact nobody can overwrite.
--
-- docs/spec/architecture.md, Offline driver app: "The driver never edits
-- records; the driver records facts. Every tap (arrived, departed, photo taken)
-- is an event saved on the phone first and sent later, so offline work can't
-- overwrite the office."
--
-- So a driver inserts here and writes nowhere else. The office reads this table
-- and cannot write it; the worker applies each fact to the load and stamps it.
-- Three things follow from that, and all three are the point:
--
--   * A phone with no signal for six hours cannot overwrite a dispatcher's
--     change made in the meantime, because it is not updating anything.
--   * The conflict rule in the spec — driver facts are append-only and always
--     kept, office fields belong to the office — is true at the storage layer
--     rather than in code that has to remember it.
--   * The id is made by the phone, so sending the same fact twice is a
--     conflict the database refuses, not a duplicate somebody has to find.

create type public.driver_fact_kind as enum ('arrived', 'departed', 'document_captured');

comment on type public.driver_fact_kind is
  'document_captured is recorded from phase 4b, when the camera screen exists.';

create table public.driver_facts (
  -- Made on the phone, before there is any signal. This is what makes a
  -- replayed outbox harmless.
  id uuid primary key,
  company_id uuid not null references public.companies (id) on delete cascade,
  driver_id uuid not null,
  load_id uuid not null,
  stop_id uuid,
  kind public.driver_fact_kind not null,

  -- When it really happened, by the phone's clock, which may be hours before
  -- it reached us. The detention figures and the load's history both read this
  -- and not the time it arrived.
  happened_at timestamptz not null,
  received_at timestamptz not null default now(),

  -- Stamped by the worker once the fact is on the load.
  applied_at timestamptz,
  -- Why it could not be applied, when it could not: the load was reassigned
  -- while the phone was offline, say. The fact is still kept.
  refused text,

  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),

  unique (company_id, id),
  foreign key (company_id, driver_id) references public.drivers (company_id, id),
  foreign key (company_id, load_id) references public.loads (company_id, id)
    on delete cascade,
  -- A stop removed from the load leaves the fact behind rather than deleting
  -- the record of what somebody did. Naming the column matters: without it
  -- Postgres nulls every column in the key, company_id included.
  foreign key (company_id, stop_id) references public.load_stops (company_id, id)
    on delete set null (stop_id)
);

create index driver_facts_company_load_idx
  on public.driver_facts (company_id, load_id, happened_at);
create index driver_facts_unapplied_idx
  on public.driver_facts (company_id, happened_at)
  where applied_at is null;

comment on table public.driver_facts is
  'Append-only. A driver inserts; the office reads; the worker applies. Never '
  'updated or deleted by anyone with a session.';

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
-- Select only for the office: a fact is the driver's, and an office that could
-- edit one would make the whole append-only argument above a decoration.
select public.tm_apply_tenant_rls('driver_facts', 'select');

create policy driver_facts_read_own on public.driver_facts
  for select to authenticated
  using (driver_id in (select public.auth_driver_ids()));

-- A driver may record a fact about their own load and no other. Both halves
-- are checked: the fact must be theirs, and the load must be theirs.
create policy driver_facts_insert_own on public.driver_facts
  for insert to authenticated
  with check (
    driver_id in (select public.auth_driver_ids())
    and load_id in (
      select l.id from public.loads l where l.driver_id in (select public.auth_driver_ids())
    )
  );

grant insert on table public.driver_facts to authenticated;

-- ---------------------------------------------------------------------------
-- Asking the worker to apply them
-- ---------------------------------------------------------------------------
-- Not an automation rule: there is no mode to set and nothing to accept, so it
-- does not go through events and suggestions. One job for everything pending,
-- coalesced on a job key, so a phone that syncs forty facts at once queues one
-- run — and the same task also runs on a schedule, for facts that arrived
-- while the worker was down.
create or replace function public.tm_tg_queue_driver_facts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if to_regproc('graphile_worker.add_job') is not null then
    execute 'select graphile_worker.add_job($1, $2::json, null, null, null, $3)'
      using 'apply_driver_facts', '{}', 'apply_driver_facts';
  end if;

  return new;
end;
$$;

comment on function public.tm_tg_queue_driver_facts() is
  'Asks the worker to put pending driver facts on their loads.';

revoke all on function public.tm_tg_queue_driver_facts() from public, anon, authenticated;

create trigger driver_facts_queue_apply
  after insert on public.driver_facts
  for each row execute function public.tm_tg_queue_driver_facts();

-- ---------------------------------------------------------------------------
-- Arriving at a stop
-- ---------------------------------------------------------------------------
-- docs/spec/spec.md, Event catalog — stop.arrived: "Driver or dispatcher marks
-- arrival. Detention timer starts." The timer is arrived_at itself, so there is
-- nothing for a rule to do; the event exists so the load's history has the
-- arrival in it and so phase 4b's retake and detention work has something to
-- listen to.
--
-- First arrival only, like the departure trigger beside it: correcting a time
-- on a stop that was reached yesterday is not another arrival.
create trigger load_stops_emit_arrived
  after update of arrived_at on public.load_stops
  for each row
  when (new.arrived_at is not null and old.arrived_at is null)
  execute function public.tm_tg_emit_event('stop.arrived', 'load_stop');

comment on trigger load_stops_emit_arrived on public.load_stops is
  'First arrival only. A later correction is not another arrival.';
