-- Phase 8a — the Monday letter to the owner.
--
-- docs/spec/spec.md: "The weekly owner digest email is not an event; it is a
-- template filled from the reports every Monday (no AI)." Not an event, so
-- not an automation_settings row either: it is a company preference, and it
-- lives beside the other things a carrier chooses about itself.
--
-- On by default. A carrier who never opens it turns it off in one click, and
-- an email nobody can turn off is an email that gets marked as spam.

alter table public.companies
  add column weekly_digest boolean not null default true;

comment on column public.companies.weekly_digest is
  'Send the owner the Monday digest. The job records when it last went, so a '
  'worker restarted on a Monday does not send it twice.';

-- When it last went, so the job is safe to run again.
alter table public.companies
  add column weekly_digest_sent_for date;

comment on column public.companies.weekly_digest_sent_for is
  'The period_end of the last week a digest was sent for. The job skips a '
  'company whose week is already covered, which is what makes running it '
  'twice on a Monday harmless.';
