-- A deadline that moves is a new time too.
--
-- The owner, 21 December 2026: a deadline added or changed did nothing. The
-- driver heard about a moved appointment (stop.rescheduled, phase 4c) but not
-- a moved deadline, because the trigger watched appt_start alone. It now
-- watches both ends of the window; the rule still decides whether anybody is
-- driving the load yet.
drop trigger if exists load_stops_emit_rescheduled on public.load_stops;

create trigger load_stops_emit_rescheduled
  after update of appt_start, appt_end on public.load_stops
  for each row
  when (
    new.appt_start is distinct from old.appt_start
    or new.appt_end is distinct from old.appt_end
  )
  execute function public.tm_tg_emit_event('stop.rescheduled', 'load_stop');

comment on trigger load_stops_emit_rescheduled on public.load_stops is
  'Any change to an appointment or a deadline. Whether a driver hears about '
  'it is the rule''s decision, not this trigger''s.';
