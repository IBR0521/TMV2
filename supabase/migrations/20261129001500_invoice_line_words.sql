-- Phase 5a — what an invoice line calls a charge.
--
-- The first version used initcap(), which gives "Fuel Surcharge" and "Truck
-- Ordered, Not Used". TruckMates writes in sentences, not title case, and an
-- invoice is the most customer-facing text the app produces.
--
-- The words are spelled out here because the description is stored on the
-- line: an invoice says what it said when it was sent, not what today's code
-- would call it. They mirror CHARGE_LABELS in src/domain/load.ts, which is
-- what every screen uses, and the two should be changed together.
create or replace function public.tm_charge_words(p_kind public.charge_kind)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'linehaul' then 'Linehaul'
    when 'fuel_surcharge' then 'Fuel surcharge'
    when 'detention' then 'Detention'
    when 'lumper' then 'Lumper'
    when 'layover' then 'Layover'
    when 'tonu' then 'Truck ordered, not used'
    else 'Other'
  end;
$$;

comment on function public.tm_charge_words(public.charge_kind) is
  'The words an invoice line uses for a kind of charge. Mirrors CHARGE_LABELS '
  'in src/domain/load.ts.';

create or replace function public.create_invoice_for_load(p_load_id uuid)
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

  update public.invoices
     set subtotal_cents = v_subtotal,
         tax_cents = 0,
         total_cents = v_subtotal
   where id = v_invoice;

  return v_invoice;
end;
$$;

revoke all on function public.create_invoice_for_load(uuid) from public, anon;
grant execute on function public.create_invoice_for_load(uuid) to authenticated, service_role;
