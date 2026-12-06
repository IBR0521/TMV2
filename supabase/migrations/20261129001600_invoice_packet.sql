-- Phase 5b — the packet, and who the invoice went to.
--
-- docs/spec/flows.md, flow 3: the packet is the invoice with the rate con,
-- the BOL and the POD behind it, as one file. It is built when the invoice is
-- drafted and rebuilt when a missing document turns up, so the column points
-- at a file rather than holding one.
alter table public.invoices
  add column packet_file_id uuid,
  add column packet_built_at timestamptz,
  -- What went into it, in order, so the office can see what the broker got
  -- without opening it: ["Invoice 1041", "Rate con", "POD"].
  add column packet_contents jsonb,
  -- Where it was sent, and by what. "stand-in" means nothing left the
  -- building, which every screen showing it says out loud.
  add column sent_to text,
  add column sent_by text,
  add constraint invoices_company_id_packet_file_id_fkey
    foreign key (company_id, packet_file_id) references public.files (company_id, id)
    on delete set null (packet_file_id);

comment on column public.invoices.packet_contents is
  'What the packet is made of, in order. Null until it has been built.';
comment on column public.invoices.sent_by is
  'resend, or stand-in when no email key is set up and nothing was sent.';
