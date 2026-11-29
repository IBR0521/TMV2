-- Phase 4b — a driver may put a photograph in their carrier's folder.
--
-- The storage policies from phase 2 key off auth_company_ids(), which returns
-- office memberships only, so a driver could not upload at all. The driver app
-- needs to, and the shape of the rest of phase 4 decides how far that goes:
--
--   * A driver uploads the file and records a fact saying where it is. They do
--     not create the files row or the documents row — those are the office's
--     records, and the worker writes them when it applies the fact.
--   * So this is insert and read, in their own company's folder, and nothing
--     else. No update and no delete: a photograph of paperwork is evidence,
--     and evidence that the person who took it can replace later is not.
--
-- The folder is compared as text and never cast to a uuid, so a malformed path
-- is refused rather than raising (the same care as the phase 2 policies).
create policy documents_driver_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] in (
      select c.id::text
      from public.companies c
      join public.memberships m on m.company_id = c.id
      where m.user_id = public.auth_user_id()
        and m.status = 'active'
        and m.driver_id is not null
    )
  );

create policy documents_driver_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] in (
      select c.id::text
      from public.companies c
      join public.memberships m on m.company_id = c.id
      where m.user_id = public.auth_user_id()
        and m.status = 'active'
        and m.driver_id is not null
    )
  );

comment on policy documents_driver_insert on storage.objects is
  'A driver puts photographs in their own carrier folder. The worker turns '
  'them into files and documents rows; the driver never writes either.';
