-- Phase 5b — where to send the cheque.
--
-- An invoice with no address on it is one a broker's accounts payable cannot
-- act on, and the carrier's own address is the first thing printed at the top
-- of the page. It has never been asked for: signup takes the DOT number and
-- fills in the name and MC number from FMCSA, and nothing since has needed
-- the address.
alter table public.companies add column address text;

comment on column public.companies.address is
  'Printed at the top of every invoice. One line, as the carrier writes it.';
