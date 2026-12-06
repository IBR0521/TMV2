-- Phase 6b — an approved settlement tells the driver.
--
-- docs/build-plan.md, phase 6 step 7: "the driver sees it under My pay with a
-- push notification". The alert itself is a rule in worker/rules, like every
-- other; this is the event that starts it, written in the same transaction as
-- the approval so a settlement can never be approved without the driver being
-- told (CLAUDE.md rule 4).
create trigger settlements_emit_approved
  after update of status on public.settlements
  for each row
  when (new.status = 'approved' and old.status is distinct from 'approved')
  execute function public.tm_tg_emit_event('settlement.approved', 'settlement');

comment on trigger settlements_emit_approved on public.settlements is
  'Into approved only. The statement PDF is filed against the row a moment '
  'later by the service; the notification waits for nothing.';
