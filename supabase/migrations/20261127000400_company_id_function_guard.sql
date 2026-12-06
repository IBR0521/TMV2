-- Phase 3b — the guard behind CLAUDE.md rule 1.
--
-- "No database function callable by authenticated users takes a company_id
-- argument." A function like that is a way around RLS: it runs as its owner,
-- it is handed a company id by whoever calls it, and a signed-in user who
-- passes somebody else's id reads somebody else's business.
--
-- Postgres grants EXECUTE to PUBLIC on a new function by default, and
-- authenticated inherits that, so forgetting one REVOKE is all it takes. This
-- lists the functions that have slipped through, and tests/rls asserts the
-- list is empty — so a function added in a later phase is covered without
-- anyone remembering to check.
create or replace function public.tm_company_id_functions()
returns table (function_name text, arguments text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.proname::text,
         pg_catalog.pg_get_function_identity_arguments(p.oid)
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and pg_catalog.pg_get_function_identity_arguments(p.oid) ilike '%company_id%'
    and pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
  order by p.proname;
$$;

comment on function public.tm_company_id_functions() is
  'Functions in public that take a company_id argument and that authenticated '
  'may execute. CLAUDE.md rule 1 says there must be none; tests/rls proves it.';

revoke all on function public.tm_company_id_functions() from public;
grant execute on function public.tm_company_id_functions() to service_role;
