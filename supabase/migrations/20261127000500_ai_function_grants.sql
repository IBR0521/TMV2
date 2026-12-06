-- Phase 3b — closing what the guard found.
--
-- tm_reserve_ai_document and tm_record_ai_cost were created with REVOKE ALL
-- FROM public and a grant to service_role, which was not enough: Supabase sets
-- default privileges on the public schema that grant EXECUTE on every new
-- function to anon and authenticated directly, and revoking from PUBLIC does
-- not touch a direct grant. So both functions were callable by any signed-in
-- user, with the company id as an argument — exactly what CLAUDE.md rule 1
-- forbids.
--
-- tm_company_id_functions() found it the moment it existed. This is why that
-- guard is a migration and a test rather than a habit.
revoke all on function public.tm_reserve_ai_document(uuid, date, integer) from anon, authenticated;
revoke all on function public.tm_record_ai_cost(uuid, date, bigint) from anon, authenticated;
revoke all on function public.tm_company_id_functions() from anon, authenticated;
revoke all on function public.tm_tenant_tables() from anon, authenticated;
