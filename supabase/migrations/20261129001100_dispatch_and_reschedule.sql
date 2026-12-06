-- Phase 4c — the two moments a driver should hear about.
--
-- load.dispatched has been in the catalogue since phase 1 and nothing had
-- needed it: the load sheet "sent to the driver's app" is a notification, and
-- there was no driver app to send it to until now.
create trigger loads_emit_dispatched
  after update of status on public.loads
  for each row
  when (new.status = 'dispatched' and old.status is distinct from 'dispatched')
  execute function public.tm_tg_emit_event('load.dispatched', 'load');

comment on trigger loads_emit_dispatched on public.loads is
  'Into dispatched only. Re-saving a dispatched load is not a new dispatch.';

-- ---------------------------------------------------------------------------
-- An appointment that moved
-- ---------------------------------------------------------------------------
-- The seventeenth event. docs/spec/spec.md says every automation starts from
-- one of sixteen, and none of them is "the broker moved the appointment" —
-- but docs/build-plan.md, phase 4 step 9 asks for exactly that notification,
-- so here it is, named in docs/progress.md as a departure from the spec
-- rather than quietly making sixteen into seventeen.
--
-- The trigger stays dumb: it fires whenever an appointment time changes, and
-- the rule decides whether this is a load anybody is driving yet.
create trigger load_stops_emit_rescheduled
  after update of appt_start on public.load_stops
  for each row
  when (new.appt_start is distinct from old.appt_start)
  execute function public.tm_tg_emit_event('stop.rescheduled', 'load_stop');

comment on trigger load_stops_emit_rescheduled on public.load_stops is
  'Any change to an appointment. Whether a driver hears about it is the '
  'rule''s decision, not this trigger''s.';
