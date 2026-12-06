-- Phase 5a — one load, one invoice, in one transaction.
--
-- docs/build-plan.md, phase 5 step 2: "Postgres function create_invoice_for_load
-- as SECURITY INVOKER (RLS applies), taking only a load id. No company_id
-- argument."
--
-- Both halves of that matter. SECURITY INVOKER means the caller's own row
-- level security decides which load this is allowed to touch, so the function
-- cannot be used to reach into another carrier. And taking only a load id
-- means there is no company_id to pass wrongly — the company comes from the
-- load, which RLS has already vouched for (CLAUDE.md rule 1).
--
-- It is one function rather than five statements in the app because it is a
-- money write: the number is taken, the invoice is made and the lines are
-- copied, and a failure halfway through must leave a carrier with neither a
-- gap in their invoice numbers nor an invoice with no lines on it.
create function public.create_invoice_for_load(p_load_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_load record;
  v_terms integer;
  v_next bigint;
  v_prefix text;
  v_invoice uuid;
  v_subtotal integer;
begin
  -- RLS decides whether this load exists as far as the caller is concerned.
  select l.id, l.company_id, l.customer_id, l.status, l.load_number
    into v_load
    from public.loads l
   where l.id = p_load_id;

  if not found then
    raise exception 'that load is not there' using errcode = 'P0002';
  end if;

  if v_load.status <> 'delivered' then
    raise exception 'a load is invoiced once it has been delivered'
      using errcode = 'P0001';
  end if;

  -- Never twice. A rule that fires again, or an office that clicks twice,
  -- must not produce a second invoice for the same load.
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

  select coalesce(c.payment_terms_days, 30) into v_terms
    from public.customers c
   where c.id = v_load.customer_id;

  v_terms := coalesce(v_terms, 30);

  -- The number, taken under the row's own lock so two invoices made at the
  -- same moment cannot share one.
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
    coalesce(nullif(btrim(c.description), ''), initcap(replace(c.kind::text, '_', ' '))),
    c.amount_cents,
    row_number() over (order by c.created_at)
  from public.load_charges c
  where c.load_id = p_load_id
    and c.bill_customer;

  select coalesce(sum(amount_cents), 0) into v_subtotal
    from public.invoice_lines
   where invoice_id = v_invoice;

  -- Tax is nothing until a carrier sets some up, which is the Invoicing
  -- settings screen in 5b. src/domain/invoice.ts already knows how to work it
  -- out when there is some.
  update public.invoices
     set subtotal_cents = v_subtotal,
         tax_cents = 0,
         total_cents = v_subtotal
   where id = v_invoice;

  return v_invoice;
end;
$$;

comment on function public.create_invoice_for_load(uuid) is
  'Draft an invoice for a delivered load from its billable charges. SECURITY '
  'INVOKER, so RLS decides which load the caller may invoice, and it takes no '
  'company_id (CLAUDE.md rule 1).';

revoke all on function public.create_invoice_for_load(uuid) from public, anon;
grant execute on function public.create_invoice_for_load(uuid) to authenticated, service_role;
