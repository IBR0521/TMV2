-- Phase 4c — where a notification is sent.
--
-- docs/build-plan.md, phase 4 step 9: "Web Push (standard VAPID, no Firebase)
-- for a new load, a retake request and a changed appointment."
--
-- One row per device. A driver with a phone and a tablet has two, and the
-- endpoint is what identifies each — it is issued by the browser's own push
-- service and is the address the worker posts to.
--
-- This is the second thing a driver may write, after driver_facts, and the
-- exception is deliberate: a push endpoint is not a fact about a load, and
-- squeezing device registration through a table of facts would make both
-- harder to read. It is kept as narrow as it can be — a driver may register a
-- device of their own and take it off again, and may read nothing at all.

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  driver_id uuid not null,
  -- The browser's push service address for this device. Unique everywhere: a
  -- phone that re-registers replaces its own row rather than collecting them.
  endpoint text not null unique,
  -- The two keys the payload is encrypted with, from the browser.
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  last_sent_at timestamptz,
  -- Set when the push service says this device is gone. Kept rather than
  -- deleted so a driver who stops getting alerts can be told why.
  gone_at timestamptz,
  gone_reason text,

  unique (company_id, id),
  foreign key (company_id, driver_id) references public.drivers (company_id, id)
    on delete cascade
);

create index push_subscriptions_company_driver_idx
  on public.push_subscriptions (company_id, driver_id)
  where gone_at is null;

comment on table public.push_subscriptions is
  'One per device a driver has turned alerts on for. Written by the driver, '
  'read and retired by the worker; the office sees nothing here.';

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
-- Nothing for the office: which devices a driver carries is not a carrier
-- record, and no office screen has any use for it.
alter table public.push_subscriptions enable row level security;
revoke all on table public.push_subscriptions from anon, authenticated;
grant insert, delete on table public.push_subscriptions to authenticated;

create policy push_subscriptions_insert_own on public.push_subscriptions
  for insert to authenticated
  with check (driver_id in (select public.auth_driver_ids()));

-- Turning alerts off, and nothing else. There is no select policy at all, so
-- a driver cannot list the devices on their own account either — they know
-- what is in their pocket.
create policy push_subscriptions_delete_own on public.push_subscriptions
  for delete to authenticated
  using (driver_id in (select public.auth_driver_ids()));
