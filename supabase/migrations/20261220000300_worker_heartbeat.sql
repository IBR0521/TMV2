-- When the worker last said it was alive.
--
-- The worker is the half of TruckMates that waits: it reads documents, drafts
-- invoices, builds pay weeks, applies what phones report. When it is not
-- running none of that happens, and until now nothing on screen said so — a
-- document sat at "Reading it now" and the office found out by waiting.
--
-- One row. The worker writes it every minute while it is taking jobs; the
-- office reads it and says "Automatic steps are paused" when it is stale.
--
-- Not a tenant table: it holds one timestamp about the service, the same for
-- every carrier, and nothing about any of them. Signed-in people may read it;
-- nobody but the worker (service role, which skips RLS) may write it.

create table public.worker_heartbeat (
  id boolean primary key default true check (id),
  seen_at timestamptz not null default now()
);

alter table public.worker_heartbeat enable row level security;

revoke all on public.worker_heartbeat from anon, authenticated;
grant select on public.worker_heartbeat to authenticated;

create policy worker_heartbeat_read on public.worker_heartbeat
  for select to authenticated using (true);
