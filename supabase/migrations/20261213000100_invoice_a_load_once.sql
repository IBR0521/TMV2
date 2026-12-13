-- Phase 8b, pre-launch — two clicks arriving together billed the broker twice.
--
-- docs/build-plan.md, phase 8 item 11: "review every SECURITY INVOKER
-- function". create_invoice_for_load is the only one of them that a browser
-- can call and that writes money, so it got the closest reading. This is what
-- that reading found.
--
-- The function asks "is this load already on an invoice?" and refuses if it
-- is. Sequentially that works, and a test has covered it since phase 5. Two
-- calls arriving together is a different thing: under READ COMMITTED each one
-- answers that question from a snapshot taken before the other committed, so
-- both find nothing and both carry on. The update to number_sequences does
-- make them queue — but by then each has already decided it is the first.
--
-- The result was two invoices for one load, with two numbers, each carrying
-- the same charges. Both are drafts, so nothing was wrong with the money
-- itself; but a carrier who sends both has billed a broker twice for one
-- load, and finding out about that from the broker is not how any of this is
-- supposed to go. A double-click on "Invoice this load" is all it took.
--
-- The fix is to lock the load for the length of the decision. The second
-- caller then waits at the first statement instead of the fourth, and when it
-- is let through, READ COMMITTED gives it a fresh snapshot — in which the
-- first invoice exists, and the existing guard refuses it, in the existing
-- words. Nothing else about the function changes.
--
-- FOR NO KEY UPDATE rather than FOR UPDATE: it is the lock an ordinary UPDATE
-- of the row takes, so two invoicing attempts still queue behind each other,
-- while a stop or a charge being written against this load is not held up by
-- the foreign key it checks.
--
-- Proven by tests/rls/billing.test.ts, "refuses the second of two clicks that
-- arrive together", which fails without this line.

create or replace function public.create_invoice_for_load(p_load_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_load record;
  v_terms integer;
  v_default_terms integer;
  v_next bigint;
  v_prefix text;
  v_invoice uuid;
  v_subtotal integer;
begin
  -- The one changed line, and the reason for this migration. Still SECURITY
  -- INVOKER, so RLS decides which load this is allowed to be: a carrier can
  -- only lock, and only invoice, a load of their own.
  select l.id, l.company_id, l.customer_id, l.status, l.load_number
    into v_load
    from public.loads l
   where l.id = p_load_id
     for no key update;

  if not found then
    raise exception 'that load is not there' using errcode = 'P0002';
  end if;

  if v_load.status <> 'delivered' then
    raise exception 'a load is invoiced once it has been delivered'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1
      from public.invoice_lines il
      join public.invoices i on i.id = il.invoice_id
     where il.load_id = p_load_id
       and i.status <> 'void'
  ) then
    raise exception 'that load is already on an invoice' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.load_charges c
     where c.load_id = p_load_id and c.bill_customer
  ) then
    raise exception 'that load has nothing to bill' using errcode = 'P0001';
  end if;

  select co.default_payment_terms_days into v_default_terms
    from public.companies co
   where co.id = v_load.company_id;

  select c.payment_terms_days into v_terms
    from public.customers c
   where c.id = v_load.customer_id;

  -- The customer's own terms, then the carrier's default, then thirty days,
  -- which is what a broker assumes when nobody has said otherwise.
  v_terms := coalesce(v_terms, v_default_terms, 30);

  update public.number_sequences
     set next_value = next_value + 1
   where company_id = v_load.company_id
     and name = 'invoice'
  returning next_value - 1, prefix into v_next, v_prefix;

  if v_next is null then
    raise exception 'this company has no invoice numbering set up'
      using errcode = 'P0001';
  end if;

  insert into public.invoices (
    company_id, invoice_number, customer_id, status, issued_on, due_on
  )
  values (
    v_load.company_id,
    coalesce(v_prefix, '') || v_next::text,
    v_load.customer_id,
    'draft',
    current_date,
    current_date + v_terms
  )
  returning id into v_invoice;

  insert into public.invoice_lines (
    company_id, invoice_id, load_id, load_charge_id, kind, description, amount_cents, seq
  )
  select
    v_load.company_id,
    v_invoice,
    p_load_id,
    c.id,
    c.kind,
    coalesce(nullif(btrim(c.description), ''), public.tm_charge_words(c.kind)),
    c.amount_cents,
    row_number() over (order by c.created_at)
  from public.load_charges c
  where c.load_id = p_load_id
    and c.bill_customer;

  select coalesce(sum(amount_cents), 0) into v_subtotal
    from public.invoice_lines
   where invoice_id = v_invoice;

  -- Tax is applied by the caller through src/domain/invoice.ts, which is the
  -- one place that knows how a tax-inclusive rate is backed out. Putting that
  -- arithmetic in SQL as well would be two of it.
  update public.invoices
     set subtotal_cents = v_subtotal,
         tax_cents = 0,
         total_cents = v_subtotal
   where id = v_invoice;

  return v_invoice;
end;
$$;

-- CREATE OR REPLACE keeps the privileges the function already had, and the
-- default privileges changed in 20261210000200 do not apply to a replacement.
-- Said out loud anyway, because this is a door the office needs open and
-- finding out it had closed would mean finding out from a carrier who could
-- not invoice.
grant execute on function public.create_invoice_for_load(uuid) to authenticated;
