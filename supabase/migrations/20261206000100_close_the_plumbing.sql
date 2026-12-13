-- Phase 8b, pre-launch — nothing a browser has no business calling.
--
-- docs/build-plan.md, phase 8 item 11: "review every SECURITY INVOKER
-- function". The review found the important rule already holding: no function
-- an authenticated user can call takes a company_id, and the three SECURITY
-- DEFINER ones a browser can reach (question_settlement_line,
-- request_fuel_match, request_week_build) all derive the carrier from the
-- session and refuse an account that is not in exactly one.
--
-- What it also found is this: Postgres grants EXECUTE on a new function to
-- PUBLIC by default, so the trigger functions and the RLS helper have been
-- callable over PostgREST by anyone with a login since the day they were
-- written. None of them is exploitable today — a trigger function refuses to
-- run outside a trigger, and tm_apply_tenant_rls is SECURITY INVOKER, so a
-- browser's role cannot create a policy with it. They are shut anyway.
--
-- The reason is that "not exploitable today" is a statement about today. The
-- day somebody makes tm_apply_tenant_rls SECURITY DEFINER to fix something in
-- a hurry, it becomes a way for any account to rewrite the rules that keep
-- carriers apart. Shut doors do not have that failure mode.
--
-- Revoking EXECUTE does not stop a trigger firing: Postgres checks that
-- privilege when the trigger is created, not every time it runs. The RLS
-- suite proves it — every tenant table is written to in those tests, and
-- every one of these triggers fires.

-- The helper that writes RLS policies. Only a migration should ever call it.
revoke all on function public.tm_apply_tenant_rls(text, text) from public, anon, authenticated;

-- Trigger functions. They run as part of a statement on their table; nothing
-- needs to call them by name.
revoke all on function public.tm_tg_emit_event() from public, anon, authenticated;
revoke all on function public.tm_tg_fuel_import_done() from public, anon, authenticated;
revoke all on function public.tm_tg_pay_profile_no_overlap() from public, anon, authenticated;
revoke all on function public.tm_tg_queue_geocode() from public, anon, authenticated;
revoke all on function public.tm_tg_settlement_line_locked() from public, anon, authenticated;
revoke all on function public.tm_tg_settlement_locked() from public, anon, authenticated;
revoke all on function public.tm_tg_sync_auth_user() from public, anon, authenticated;
revoke all on function public.tm_tg_touch_updated_at() from public, anon, authenticated;

-- tm_tg_queue_driver_facts was already service-role only; the rest were not.

/**
 * From here on, a new function is shut unless it is opened on purpose.
 *
 * The default grant to PUBLIC is the trap: every migration that adds a
 * function has to remember to revoke it, and one that forgets leaves a door
 * open silently. Changing the default means forgetting is safe and opening a
 * door is the thing that has to be written down.
 */
alter default privileges in schema public revoke execute on functions from public;
