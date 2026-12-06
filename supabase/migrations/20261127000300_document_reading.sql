-- Phase 3b — reading a rate confirmation.
--
-- docs/spec/architecture.md, AI document pipeline: upload and hash, check the
-- quota, extract, validate in code, match, review. This migration adds the
-- three things the database owes that pipeline: an honest cost ledger, an
-- atomic quota reservation, and the event that starts it.

-- ---------------------------------------------------------------------------
-- What a reading costs
-- ---------------------------------------------------------------------------
-- One rate con read by claude-haiku-5-5 costs a fraction of a cent. Adding it
-- to an integer-cent column rounds it to nothing, so a carrier who read five
-- hundred documents would see a bill of zero. The ledger accumulates in
-- millionths of a dollar and cost_cents carries the same number rounded for
-- display, which is the unit the owner reads it in.
alter table public.ai_usage
  add column cost_micros bigint not null default 0 check (cost_micros >= 0);

comment on column public.ai_usage.cost_micros is
  'Millionths of a dollar, which is what accumulates. 10000 micros = 1 cent.';
comment on column public.ai_usage.cost_cents is
  'cost_micros rounded down, for display. Written by tm_record_ai_cost only.';

-- ---------------------------------------------------------------------------
-- Reserving a document against the quota
-- ---------------------------------------------------------------------------
-- The check and the increment are one statement so two documents arriving
-- together cannot both pass the last place in the quota. Postgres re-evaluates
-- the WHERE clause against the row the other transaction just wrote, so the
-- second caller sees the new count and is refused.
--
-- A reservation is per document, not per model call: the retry on
-- claude-sonnet-5-5 is the same document being read again, and charging a
-- carrier two documents of quota because the first reading failed arithmetic
-- would be billing them for our mistake.
create function public.tm_reserve_ai_document(
  p_company_id uuid,
  p_month date,
  p_quota integer
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_used integer;
begin
  insert into public.ai_usage (company_id, month)
  values (p_company_id, v_month)
  on conflict (company_id, month) do nothing;

  update public.ai_usage
     set documents = documents + 1
   where company_id = p_company_id
     and month = v_month
     and documents < p_quota
  returning documents into v_used;

  return v_used is not null;
end;
$$;

comment on function public.tm_reserve_ai_document(uuid, date, integer) is
  'Takes one document off this month''s quota, or returns false if there is '
  'none left. SECURITY INVOKER and granted to the worker only: CLAUDE.md '
  'rule 1 forbids a company_id argument on anything authenticated can call.';

create function public.tm_record_ai_cost(
  p_company_id uuid,
  p_month date,
  p_cost_micros bigint
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_month date := date_trunc('month', p_month)::date;
begin
  insert into public.ai_usage (company_id, month, cost_micros, cost_cents)
  values (p_company_id, v_month, p_cost_micros, p_cost_micros / 10000)
  on conflict (company_id, month) do update
     set cost_micros = ai_usage.cost_micros + excluded.cost_micros,
         cost_cents = (ai_usage.cost_micros + excluded.cost_micros) / 10000;
end;
$$;

comment on function public.tm_record_ai_cost(uuid, date, bigint) is
  'Adds what one model call cost. Called once per call, so a document read '
  'twice records both.';

revoke all on function public.tm_reserve_ai_document(uuid, date, integer) from public;
revoke all on function public.tm_record_ai_cost(uuid, date, bigint) from public;
grant execute on function public.tm_reserve_ai_document(uuid, date, integer) to service_role;
grant execute on function public.tm_record_ai_cost(uuid, date, bigint) to service_role;

-- ---------------------------------------------------------------------------
-- What the person changed
-- ---------------------------------------------------------------------------
-- docs/spec/architecture.md, step 6: "Corrections are saved to tune prompts
-- later." The draft the model produced stays in documents.extracted; this is
-- what the office typed over it, so a pattern of the same field always being
-- wrong can be found later instead of guessed at.
alter table public.documents add column corrections jsonb;

comment on column public.documents.corrections is
  'Field name -> { from, to } for every value the person changed before '
  'confirming. Empty object means the reading was taken as it stood.';

-- ---------------------------------------------------------------------------
-- The event
-- ---------------------------------------------------------------------------
-- docs/spec/spec.md, Event catalog: document.uploaded (rate_con) — "AI
-- extracts a draft load. Suggest: review the load."
--
-- Only rate cons for now. The catalogue has the same event for a POD (phase 4)
-- and a receipt (phase 6); firing it for those today would queue work no rule
-- knows how to do.
create trigger documents_emit_uploaded
  after insert on public.documents
  for each row
  when (new.kind = 'rate_con')
  execute function public.tm_tg_emit_event('document.uploaded', 'document');

comment on trigger documents_emit_uploaded on public.documents is
  'Rate cons only until the POD and receipt rules exist.';
