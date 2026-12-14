-- Paddle Billing: what the carrier is paying for, and what Paddle has told us.
--
-- CLAUDE.md rule 6: the subscriptions table is the only source of plan, truck
-- limit and AI quota, and only the webhook writes it. The browser has select
-- and nothing else, which is already true from phase 1 and stays true here.

-- ---------------------------------------------------------------------------
-- What Paddle calls this carrier
-- ---------------------------------------------------------------------------

alter table public.subscriptions
  add column paddle_customer_id text,
  add column paddle_subscription_id text,
  -- Cancelled, but paid up until the period ends. Not the same as cancelled:
  -- the carrier keeps working until the day they have paid for, and the app
  -- must not lock them out early.
  add column cancel_at_period_end boolean not null default false,
  -- monthly or yearly, so the Plan screen can say which and offer the switch.
  add column billing_period text check (billing_period in ('monthly', 'yearly')),
  -- What Paddle is currently billing for trucks above the included five. The
  -- worker compares this with the real count and only calls Paddle when they
  -- disagree, because every call is a write somebody is paying for and a
  -- proration line on the carrier's next invoice.
  add column billed_extra_trucks integer not null default 0
    check (billed_extra_trucks >= 0);

-- One Paddle subscription belongs to one carrier. Without this a mistake in
-- the webhook could point two companies at the same subscription and both
-- would look paid.
create unique index subscriptions_paddle_subscription_id_key
  on public.subscriptions (paddle_subscription_id)
  where paddle_subscription_id is not null;

create unique index subscriptions_paddle_customer_id_key
  on public.subscriptions (paddle_customer_id)
  where paddle_customer_id is not null;

comment on column public.subscriptions.billed_extra_trucks is
  'Extra-truck quantity as Paddle currently has it. The worker reconciles it.';

-- ---------------------------------------------------------------------------
-- Every notification Paddle has sent us
-- ---------------------------------------------------------------------------

-- Deliberately not a tenant table, and deliberately without company_id.
--
-- A webhook arrives with no session and sometimes no carrier we can name: an
-- event for a checkout that was abandoned, or one that reaches us before the
-- row it refers to exists. Writing it down is how the endpoint stays
-- idempotent, so it has to be writable before anybody knows whose it is.
--
-- Any table in public with a company_id column is swept by tests/rls, which
-- is the right rule and the reason this one does not have the column. What
-- happened to a particular carrier is recorded in audit_log, with the company,
-- where it belongs. This table is the raw post, kept for support.
create table public.billing_events (
  event_id text primary key,
  event_type text not null,
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  -- Paddle's own ids, for matching a post to a carrier by hand later.
  paddle_subscription_id text,
  paddle_customer_id text,
  payload jsonb not null,
  -- False means it was stored but changed nothing: an event type we do not
  -- act on, or one whose carrier could not be found.
  applied boolean not null default false,
  note text
);

create index billing_events_subscription_idx
  on public.billing_events (paddle_subscription_id)
  where paddle_subscription_id is not null;

create index billing_events_received_at_idx
  on public.billing_events (received_at desc);

alter table public.billing_events enable row level security;

-- No policy, on purpose: nothing holding an authenticated session may read
-- this, and the service-role client in worker/ bypasses RLS. A payload can
-- carry an email address and the last four digits of a card.
revoke all on public.billing_events from anon, authenticated;

comment on table public.billing_events is
  'Every webhook Paddle has sent, by its own event id. Idempotency lives here: '
  'an event id already present is a repeat and is dropped. No company_id, so '
  'it is not a tenant table; see the comment in the migration.';

-- The raw post, kept so the worker can check the signature for itself.
alter table public.billing_events
  add column raw_body text not null,
  add column signature text not null;

-- ---------------------------------------------------------------------------
-- The letterbox
-- ---------------------------------------------------------------------------

-- How a webhook reaches the database without the website holding the keys.
--
-- CLAUDE.md: worker/ is the ONLY place with the service-role key, and only the
-- webhook writes subscriptions. Those two together mean the Next.js route
-- cannot write anything — it has no session to act under and no key to bypass
-- one. So it posts the signed body here, and the worker, which does have the
-- key, is the only thing that acts on it.
--
-- The point of the arrangement: if the website is ever compromised, what the
-- attacker gains is a letterbox that accepts payloads signed by Paddle. Not
-- the ability to mark any carrier as paid, which is what a service-role client
-- in a route handler would have handed them.
--
-- It takes no company_id (CLAUDE.md rule 1), returns nothing about anybody,
-- and cannot be used to read: an event id that is already present is a repeat,
-- and repeats are dropped silently, which is exactly what Paddle's retries
-- need.
create or replace function public.tm_record_billing_event(
  p_event_id text,
  p_event_type text,
  p_occurred_at timestamptz,
  p_raw_body text,
  p_signature text
)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.billing_events (
    event_id, event_type, occurred_at, raw_body, signature, payload
  )
  select
    p_event_id,
    p_event_type,
    p_occurred_at,
    left(p_raw_body, 262144),
    left(p_signature, 500),
    -- Parsed for support and for the worker; the raw body is what gets
    -- verified, because re-serialising JSON changes the bytes and any
    -- signature over them stops matching.
    coalesce(left(p_raw_body, 262144)::jsonb, '{}'::jsonb)
  -- A ceiling on what an unsigned caller can pile up.
  --
  -- The anon key is public: it ships in the browser bundle, so anybody at all
  -- can call this function. They cannot make anything happen — the worker
  -- checks the signature before a single field reaches subscriptions — but
  -- without this they could fill the table and the disk.
  --
  -- The number is high enough that real traffic never meets it (the worker
  -- settles each event within five minutes, signed or not, so the unapplied
  -- count sits near zero), and low enough to bound the damage. The proper
  -- answer is rate limiting in front of the route; this is the floor under it.
  where (select count(*) from public.billing_events where applied = false) < 10000
  on conflict (event_id) do nothing;
$$;

revoke all on function public.tm_record_billing_event(
  text, text, timestamptz, text, text
) from public;

-- anon, because a webhook arrives with no session at all.
grant execute on function public.tm_record_billing_event(
  text, text, timestamptz, text, text
) to anon, authenticated;

comment on function public.tm_record_billing_event is
  'The webhook letterbox. Writes the signed post and nothing else; the worker '
  'checks the signature again before acting on it. Returns void on purpose: a '
  'caller learns nothing, not even whether the event was new.';

-- ---------------------------------------------------------------------------
-- Asking the worker to deal with it
-- ---------------------------------------------------------------------------

create or replace function public.tm_tg_queue_billing_event()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- Coalesced on a job key: ten events arriving together become one run that
  -- works through all of them, rather than ten runs racing for the same row.
  if to_regproc('graphile_worker.add_job') is not null then
    execute 'select graphile_worker.add_job($1, $2::json, null, null, null, $3)'
      using 'apply_billing_events', '{}', 'apply_billing_events';
  end if;

  return new;
end;
$$;

revoke all on function public.tm_tg_queue_billing_event() from public;

create trigger billing_events_queue_apply
  after insert on public.billing_events
  for each row execute function public.tm_tg_queue_billing_event();

comment on function public.tm_tg_queue_billing_event() is
  'Asks the worker to apply whatever has arrived. The route cannot do it: it '
  'has no key, which is the point of the letterbox.';
