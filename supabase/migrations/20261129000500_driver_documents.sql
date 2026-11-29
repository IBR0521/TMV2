-- Phase 4b — the paperwork a driver photographs.
--
-- Phase 3b fired document.uploaded for rate cons only, because the other
-- kinds had no rule that could do anything with them. Now they do: a photo is
-- looked at, a bad one is sent back, and a signed POD on the last stop
-- delivers the load (docs/spec/spec.md, Event catalog).

drop trigger documents_emit_uploaded on public.documents;

create trigger documents_emit_uploaded
  after insert on public.documents
  for each row
  execute function public.tm_tg_emit_event('document.uploaded', 'document');

comment on trigger documents_emit_uploaded on public.documents is
  'Every kind. The rules decide which of them they care about.';

-- ---------------------------------------------------------------------------
-- Asking for another photograph
-- ---------------------------------------------------------------------------
-- The driver is the only person who can fix a photograph nobody can read, and
-- only while they are still standing near the paper. So the request goes on
-- the document itself, which the driver app already reads for its own loads,
-- rather than into a table only the office can see.
alter table public.documents add column retake text;

comment on column public.documents.retake is
  'What to tell the driver to photograph again, or null. Cleared when a '
  'readable photograph of the same thing arrives.';
