-- Founding carriers: the first ten get six months free.
--
-- The owner's decision of 15 December 2026: the first ten carriers to sign up
-- are "founding carriers", free for six months, while they help shape the
-- product. Until now that lived only in a note, and every sign-up got the
-- 14-day trial. On day 14 the account went read-only and said "pick a plan",
-- with paying not yet switched on: a carrier who signed up had no way to keep
-- working. Now sign-up hands out the places itself, and a founding carrier's
-- subscription says so (plan 'founding'), which is what the app's words read.
--
-- Carriers who signed up before this keep what they have; moving one onto a
-- founding place is a decision for the owner, made by hand.
--
-- The body is the one from 20261125000700_signup_and_invites.sql with only the
-- subscription insert (and the audit row) changed.

create or replace function public.tm_create_company_with_owner(
  p_name text,
  p_mc_number text,
  p_dot_number text,
  p_timezone text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := public.auth_user_id();
  v_company_id uuid;
  v_founding boolean;
begin
  if v_user_id is null then
    raise exception 'sign in before creating a company' using errcode = '42501';
  end if;

  if length(btrim(coalesce(p_name, ''))) = 0 then
    raise exception 'a company name is required' using errcode = '22023';
  end if;

  if not exists (select 1 from pg_timezone_names t where t.name = p_timezone) then
    raise exception '% is not an IANA time zone', p_timezone using errcode = '22023';
  end if;

  -- One company per account in v2. Joining another carrier happens by
  -- invitation, never by creating a second company here.
  if exists (
    select 1 from public.memberships m
    where m.user_id = v_user_id and m.status = 'active'
  ) then
    raise exception 'this account already belongs to a company' using errcode = '42501';
  end if;

  insert into public.companies (name, mc_number, dot_number, timezone)
  values (btrim(p_name), nullif(btrim(coalesce(p_mc_number, '')), ''),
          nullif(btrim(coalesce(p_dot_number, '')), ''), p_timezone)
  returning id into v_company_id;

  insert into public.memberships (company_id, user_id, role, status)
  values (v_company_id, v_user_id, 'owner', 'active');

  -- The first ten carriers are founding carriers: six months free (owner, 15
  -- December 2026). Everybody after them gets the 14-day trial. The lock
  -- makes two sign-ups in the same second take turns, so the tenth place is
  -- given once; it is released when this transaction ends.
  perform pg_advisory_xact_lock(hashtext('tm_founding_places'));

  select count(*) < 10 into v_founding
  from public.subscriptions s
  where s.plan = 'founding';

  insert into public.subscriptions (
    company_id, provider, plan, status, truck_limit, ai_quota, trial_ends_at
  )
  values (
    v_company_id, 'trial',
    case when v_founding then 'founding' else 'starter' end,
    'trialing', 5, 150,
    now() + case when v_founding then interval '6 months' else interval '14 days' end
  );

  insert into public.number_sequences (company_id, name, next_value)
  values (v_company_id, 'load', 1000),
         (v_company_id, 'invoice', 1000),
         (v_company_id, 'settlement', 1000);

  insert into public.audit_log (
    company_id, actor_type, actor_id, action, subject_type, subject_id, after
  )
  values (
    v_company_id, 'user', v_user_id, 'company.created', 'company', v_company_id,
    jsonb_build_object('name', btrim(p_name), 'timezone', p_timezone, 'founding', v_founding)
  );

  return v_company_id;
end;
$$;

comment on function public.tm_create_company_with_owner(text, text, text, text) is
  'Signup. Creates the carrier, makes the signed-in account its owner, opens '
  'its free period (six months for the first ten carriers, then 14 days) and '
  'seeds its number sequences. Takes no company_id.';

revoke all on function public.tm_create_company_with_owner(text, text, text, text) from public;
grant execute on function public.tm_create_company_with_owner(text, text, text, text) to authenticated;
