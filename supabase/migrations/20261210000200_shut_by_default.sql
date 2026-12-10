-- Phase 8b, pre-launch — finishing the job 20261206000100 started.
--
-- That migration revoked EXECUTE from PUBLIC on the plumbing and changed the
-- schema default, and the comment in it claims that from then on "a new
-- function is shut unless it is opened on purpose". Applying it and then
-- reading pg_proc showed that claim was wrong, which is the whole argument for
-- checking a security change against the catalogue instead of against what the
-- SQL looks like it does.
--
-- There are two layers of default grant on functions in public, not one:
--
--   PUBLIC                            -- Postgres's own default; revoked.
--   anon, authenticated, service_role -- Supabase's, set with ALTER DEFAULT
--                                        PRIVILEGES for both postgres and
--                                        supabase_admin.
--
-- Only the first was shut. So tm_rate_take, created in the migration before
-- this one, arrived with EXECUTE for anon and authenticated that nobody asked
-- for — which is exactly the thing the earlier migration set out to stop
-- happening, demonstrated by the next function written after it.
--
-- Default privileges are not retroactive, so nothing already granted changes
-- here. What changes is what a function written next year starts out as.

-- ---------------------------------------------------------------------------
-- Nothing in public is callable before sign-in
-- ---------------------------------------------------------------------------
-- Every policy in this database is `to authenticated` (pg_policy agrees), so
-- an anonymous request is refused by RLS without the policy expression ever
-- being evaluated, which means anon needs EXECUTE on none of the auth helpers
-- to get the right answer. Nothing in the app calls an RPC before sign-in.
-- So anon's whole set goes.
revoke all on all functions in schema public from anon;

-- ---------------------------------------------------------------------------
-- And from here on, shut unless opened
-- ---------------------------------------------------------------------------
-- ALTER DEFAULT PRIVILEGES applies per granting role, so this covers what
-- migrations create (they run as postgres). supabase_admin's own default stays
-- as Supabase set it; we create nothing as supabase_admin.
--
-- A function meant for the browser now says so in one line next to itself —
-- `grant execute on function ... to authenticated` — and a reviewer reading a
-- migration can see which doors it opens. Forgetting the line leaves a door
-- shut, which is the failure that announces itself instead of the one that
-- waits.
alter default privileges in schema public revoke execute on functions from anon, authenticated;

-- tm_rate_take, created one migration ago under the old default, needs its
-- grant written down properly now that there is no default to lean on.
revoke all on function public.tm_rate_take(text) from anon;
grant execute on function public.tm_rate_take(text) to authenticated;

-- tm_create_company_with_owner refuses a null auth_user_id(), so an anonymous
-- caller got nothing from it. It no longer gets to ask.
