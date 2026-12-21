-- A voided week can be built again.
--
-- One settlement per driver per pay period stays the rule (the weekly job can
-- run twice and an office can click twice), but a void settlement no longer
-- counts. Voiding releases the week's loads and advances, and a week's build
-- only takes loads delivered in that week, so with the old key a void left
-- those loads on no settlement at all: the driver was never paid for them.
-- Found while filming the how-to videos, 21 December 2026.

alter table public.settlements
  drop constraint settlements_company_id_driver_id_period_start_key;

create unique index settlements_one_live_per_driver_period
  on public.settlements (company_id, driver_id, period_start)
  where status <> 'void';
