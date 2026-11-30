-- Phase 6b — a driver questioning a line on their own statement.
--
-- docs/spec/flows.md, flow 4: "Driver disagrees with a line — 'Question this'
-- on the statement; a card goes to accounting."
--
-- A driver cannot write to suggestions: that table is the office's, and the
-- uniform tenant policy covers office roles only. So this is the one way in,
-- and it is deliberately narrow — it takes a line id and a sentence, proves
-- the line belongs to a settlement of the caller's own, and writes the card
-- itself.
--
-- It takes no company_id (CLAUDE.md rule 1): the company comes from the line,
-- which came from a settlement the driver is on.
create or replace function public.question_settlement_line(
  p_line_id uuid,
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line record;
  v_driver_name text;
  v_suggestion uuid;
  v_note text := btrim(coalesce(p_note, ''));
begin
  if length(v_note) < 3 then
    raise exception 'say what looks wrong' using errcode = 'P0001';
  end if;

  select l.id,
         l.company_id,
         l.description,
         l.amount_cents,
         s.id as settlement_id,
         s.settlement_number,
         s.status,
         s.driver_id
    into v_line
    from public.settlement_lines l
    join public.settlements s
      on s.id = l.settlement_id
     and s.company_id = l.company_id
   where l.id = p_line_id
     -- The caller's own settlement, and only one they have been shown.
     and s.driver_id in (select public.auth_driver_ids())
     and s.status in ('approved', 'paid');

  if not found then
    raise exception 'that line is not on a statement of yours' using errcode = 'P0002';
  end if;

  select d.name into v_driver_name
    from public.drivers d
   where d.id = v_line.driver_id;

  insert into public.suggestions (
    company_id, type, title, detail, subject_type, subject_id,
    dedupe_key, action_name, action_params, status
  )
  values (
    v_line.company_id,
    'settlement.questioned',
    coalesce(v_driver_name, 'A driver')
      || ' is asking about settlement ' || v_line.settlement_number,
    '"' || left(v_note, 400) || '"  ·  ' || v_line.description
      || ' (' || to_char(v_line.amount_cents / 100.0, 'FM999,999,990.00') || ')',
    'settlement',
    v_line.settlement_id,
    -- One open card per line: a driver tapping twice does not make two.
    'settlement.questioned:' || p_line_id::text,
    'open_settlement',
    jsonb_build_object('settlementId', v_line.settlement_id, 'lineId', p_line_id),
    'open'
  )
  on conflict (company_id, dedupe_key) do update
    set detail = excluded.detail,
        title = excluded.title,
        status = 'open',
        resolved_at = null,
        resolved_by = null
  returning id into v_suggestion;

  return v_suggestion;
end;
$$;

revoke all on function public.question_settlement_line(uuid, text) from public, anon;
grant execute on function public.question_settlement_line(uuid, text) to authenticated, service_role;

comment on function public.question_settlement_line(uuid, text) is
  'A driver questions one line of their own approved statement; accounting '
  'gets a card. Never changes a figure: an approved settlement is locked and '
  'the correction goes on the next one.';
