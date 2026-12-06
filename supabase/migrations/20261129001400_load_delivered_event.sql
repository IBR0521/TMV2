-- Phase 5a — a delivered load asks to be invoiced.
--
-- docs/spec/spec.md, Event catalog — load.delivered: "Invoice drafted with
-- documents attached. Auto draft, suggest: send to broker or factor."
--
-- The load moves to delivered either by hand or, since phase 4b, by a signed
-- POD arriving on the last stop. Both go through the same state machine, so
-- both arrive here.
create trigger loads_emit_delivered
  after update of status on public.loads
  for each row
  when (new.status = 'delivered' and old.status is distinct from 'delivered')
  execute function public.tm_tg_emit_event('load.delivered', 'load');

comment on trigger loads_emit_delivered on public.loads is
  'Into delivered only, however it got there.';
