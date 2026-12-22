-- A driver can open their own pay statement.
--
-- Found by the owner on the live site, 22 December 2026: the driver app
-- showed an approved statement and "Open statement" answered "That statement
-- could not be opened". The PDF is in the documents bucket, and reading that
-- bucket (documents_read) is for the office only: auth_company_ids() leaves
-- drivers out on purpose, so a driver could never sign a link to the file.
-- driver-pay.spec.ts only checked that the button was there.
--
-- This lets a driver read exactly one kind of file: a statement that belongs
-- to a settlement they may already see, which is their own, approved or paid
-- (settlements_read_own, 20261130000100). Nothing else in the bucket changes.
create policy documents_driver_read_statements on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'documents'
    and exists (
      select 1
      from public.settlements s
      where s.statement_path = storage.objects.name
        and s.driver_id in (select public.auth_driver_ids())
        and s.status in ('approved', 'paid')
    )
  );

comment on policy documents_driver_read_statements on storage.objects is
  'A driver reads the statement PDF of their own approved or paid settlement, and nothing else.';

-- The policy looks a file up by its path.
create index if not exists settlements_statement_path_idx
  on public.settlements (statement_path)
  where statement_path is not null;
