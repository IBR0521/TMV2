-- Where the truck is.
--
-- Until now the only answer to that was a check call: somebody rang the
-- driver, or the driver rang in, and somebody typed it. Everything downstream
-- of "the truck got there" — the board, detention, the load moving itself on
-- — waits on a person remembering.
--
-- A phone can answer it instead, and from phase 9b an ELD can. This table is
-- where either of them puts the answer, which is why `source` is here from the
-- first day: the office should never have to care which one spoke.
--
-- ---------------------------------------------------------------------------
-- How much of this there is going to be
-- ---------------------------------------------------------------------------
-- This is the first table in TruckMates that grows with time rather than with
-- work done, so the arithmetic belongs in the migration rather than in a
-- surprise:
--
--   50 trucks x 10 hours x one sample every 2 minutes = 15,000 rows a day,
--   about 450,000 a month, call it 45 MB a carrier a month.
--
-- Kept forever that is a bill. Swept at 30 days it is flat, and 30 days is
-- longer than any argument about detention stays open. sweep_positions does
-- the sweeping; the index below is what makes both the sweep and the "where
-- is truck 117" read cheap.

create table public.driver_positions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  driver_id uuid not null,
  /** The load being run, when there is one. Null between loads. */
  load_id uuid,

  /**
   * When the phone was there, not when the row arrived. A phone out of signal
   * for an hour sends an hour of history at once, and the order it happened in
   * is the only order that means anything.
   */
  at timestamptz not null,

  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),

  /** Metres. A fix from a cold start in a yard can be a hundred metres out. */
  accuracy_m real check (accuracy_m is null or accuracy_m >= 0),
  /** Metres per second, as the device reports it. */
  speed_mps real check (speed_mps is null or speed_mps >= 0),
  heading_deg real check (heading_deg is null or heading_deg between 0 and 360),

  /**
   * Which thing said so. 'app' is the driver's phone; 'eld' is the box in the
   * truck, from phase 9b. Kept as text rather than an enum because the second
   * one arrives with a vendor's name attached and an enum would make that a
   * migration.
   */
  source text not null default 'app' check (source in ('app', 'eld')),

  created_at timestamptz not null default now()
);

comment on table public.driver_positions is
  'Where a truck was, and when. Written by the driver app and, later, by an '
  'ELD. Swept at 30 days by sweep_positions.';

-- The tenant key, and the index every read of this table uses: one driver,
-- newest first.
create unique index driver_positions_company_id_id_key
  on public.driver_positions (company_id, id);

create index driver_positions_recent_idx
  on public.driver_positions (company_id, driver_id, at desc);

-- A phone that sends the same batch twice — which is the normal way a phone
-- behaves on a bad connection — must not double the history.
create unique index driver_positions_once_idx
  on public.driver_positions (company_id, driver_id, at);

-- Composite, so a position can never point at another carrier's driver or
-- load (CLAUDE.md, rule 1).
alter table public.driver_positions
  add constraint driver_positions_driver_fkey
    foreign key (company_id, driver_id) references public.drivers (company_id, id),
  add constraint driver_positions_load_fkey
    foreign key (company_id, load_id) references public.loads (company_id, id)
    on delete set null (load_id);

-- ---------------------------------------------------------------------------
-- Who may see it
-- ---------------------------------------------------------------------------
-- The office reads; nobody in the office writes, because the office is not
-- where a position comes from. The worker writes as service_role when an ELD
-- is the source.
select public.tm_apply_tenant_rls('driver_positions', 'select');

-- A driver writes their own, and reads their own. Reading their own matters
-- less than it sounds — the driver app does not draw a map of itself — but
-- refusing it would mean an insert that cannot return the row it wrote.
create policy driver_positions_insert_own on public.driver_positions
  for insert to authenticated
  with check (
    driver_id in (select public.auth_driver_ids())
    and (load_id is null or load_id in (
      select l.id from public.loads l
      where l.driver_id in (select public.auth_driver_ids())
    ))
  );

create policy driver_positions_read_own on public.driver_positions
  for select to authenticated
  using (driver_id in (select public.auth_driver_ids()));

grant insert on table public.driver_positions to authenticated;

comment on policy driver_positions_insert_own on public.driver_positions is
  'A driver records where they were. They cannot write a position for a '
  'colleague, or attach one to a load that is not theirs.';
