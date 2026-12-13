-- Letting the phone say the truck arrived.
--
-- Not an automation rule, and worth saying why, because it looks like one.
--
-- A rule listens for an event and decides what ought to happen next: offer a
-- detention line, draft an invoice, rank the drivers who are free. The
-- geofence decides nothing of the sort. It produces exactly the fact a
-- driver's thumb produces when they tap Arrived — same row in driver_facts,
-- same event, same rules firing off it afterwards. It is an input device, not
-- a decision.
--
-- So it belongs where the Monday digest went: a thing the carrier chooses
-- about itself, beside the other such things, rather than a row in
-- automation_settings pretending to be a rule nobody wrote.
--
-- On by default. The carriers who want this want it on; the ones who would
-- rather their drivers tapped can say so in one click, and then nothing about
-- how arrivals are recorded changes from today.

alter table public.companies
  add column auto_arrive boolean not null default true;

comment on column public.companies.auto_arrive is
  'Let a driver''s phone record arriving at and leaving a dock, instead of '
  'waiting for somebody to tap or type it. The fact it writes is identical to '
  'a tapped one, so everything downstream — detention, in transit, the board '
  '— is unchanged either way.';
