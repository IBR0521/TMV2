-- Phase 8b, pre-launch — a ceiling on what one person can ask for.
--
-- docs/build-plan.md, phase 8 item 11: "rate-limit auth and uploads".
--
-- Why this is in Postgres and not in the web process: CLAUDE.md rule 5 rules
-- out Redis, and a counter held in Node memory is no counter at all — Vercel
-- runs many instances and recycles them, so each one would hand out the full
-- allowance and forget it on the next deploy. The database is the one thing
-- every instance shares.
--
-- What it does NOT do, so nobody reads more into it than is there:
--
--   * Sign-in and sign-up do not pass through here. The browser talks to
--     Supabase Auth directly, so the only limits that bind are its own, per IP,
--     set in [auth.rate_limit] (local) and the dashboard (production). A
--     lockout per account would need the Password Verification Attempt auth
--     hook, which Supabase sells on Teams and Enterprise only. docs/owner-
--     checklist.md records the numbers to set and this gap.
--   * Uploaded bytes do not pass through here either: the browser PUTs them
--     straight to Storage under its own company folder. What is limited is how
--     fast a session can be handed paths and have rows made for them, which is
--     what makes a file visible to the carrier. The file-size limit and the
--     allowed types are on the bucket; the per-company folder is the wall.
--
-- Everything the web process itself does is limited here, because that process
-- holds the keys that cost money: Resend, and the paths into Storage.

-- ---------------------------------------------------------------------------
-- The limits themselves
-- ---------------------------------------------------------------------------
-- In a table and not in the function body, so that the numbers are data: one
-- place to read, one place to change, and a test that reads them back
-- (tests/rls/rate-limits.test.ts) rather than trusting a comment.
create table public.rate_limit_rules (
  bucket text primary key,
  allowance integer not null check (allowance > 0),
  per_seconds integer not null check (per_seconds > 0),
  -- Written down next to the number, because in a year nobody will remember
  -- why it is 300 and not 30, and a limit nobody understands gets raised the
  -- first time it is inconvenient.
  because text not null
);

comment on table public.rate_limit_rules is
  'What one signed-in person may ask for, per window. Read by tm_rate_take; '
  'reachable by nobody else.';

insert into public.rate_limit_rules (bucket, allowance, per_seconds, because) values
  (
    'upload',
    300,
    300,
    'Onboarding a fifty-truck fleet is about a hundred and fifty documents: '
    'insurance, registration, inspection. Each one costs two (a path, then a '
    'row), so this is that whole fleet inside five minutes — past what hands '
    'can do and well short of what a loop can.'
  ),
  (
    'email',
    60,
    3600,
    'A week of invoices for fifty trucks is about fifty. This is that, with '
    'room for the ones that get sent twice, and it caps our Resend bill and '
    'the carrier''s sending reputation at the same time.'
  ),
  (
    'invite',
    30,
    3600,
    'A carrier with fifty trucks invites fifty drivers once, over days. Thirty '
    'an hour is a busy afternoon of hiring; a thousand is somebody using our '
    'mail server to send theirs.'
  ),
  (
    'join',
    10,
    3600,
    'Accepting an invitation happens once. The token is 256 bits of randomness '
    'so guessing it is hopeless anyway, but this is the one auth-shaped door '
    'our own code owns, so it gets a bolt.'
  ),
  (
    'company',
    3,
    3600,
    'One carrier per account, with two tries for a name that would not take. A '
    'script making a thousand carriers makes a thousand trials.'
  ),
  (
    'import',
    20,
    3600,
    'A fleet import is one spreadsheet, done once, re-run a few times while '
    'the columns get matched up. Each run parses every row.'
  ),
  (
    'sync',
    180,
    600,
    'A phone syncs when it opens, when signal comes back, and every few '
    'minutes in between. Eighteen a minute is a generous phone; it is not a '
    'phone stuck in a retry loop on the far side of a dead spot.'
  );

-- ---------------------------------------------------------------------------
-- The counters
-- ---------------------------------------------------------------------------
-- A fixed window per (bucket, person): simpler than a sliding window and, for
-- the thing being defended against, no worse. The worst case is twice the
-- allowance across a window boundary, which for 300 uploads in five minutes is
-- not a difference anyone can spend.
create table public.rate_limits (
  bucket text not null,
  -- public.users.id as text. Not a uuid column: the subject is whatever the
  -- function derived from the session, and keeping it text means a later
  -- bucket keyed on something else needs no migration of this table.
  subject text not null,
  window_start timestamptz not null,
  hits integer not null,
  primary key (bucket, subject, window_start)
);

comment on table public.rate_limits is
  'How many times one person has asked for something inside the current '
  'window. Written only by tm_rate_take; no session may read or change it, '
  'which is what stops a counter being reset by the person it counts.';

-- Not a tenant table: it counts people, and a person's id means nothing to
-- another carrier. So it is not declared through tm_apply_tenant_rls. RLS is
-- on with no policy at all, which refuses everything that is not the owner or
-- a definer function — the strongest setting there is, and the right one for
-- a counter.
alter table public.rate_limits enable row level security;
alter table public.rate_limit_rules enable row level security;

revoke all on table public.rate_limits from anon, authenticated;
revoke all on table public.rate_limit_rules from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Taking one
-- ---------------------------------------------------------------------------
-- SECURITY DEFINER on purpose, and the one place in this codebase where that
-- needs saying out loud. CLAUDE.md rule 1 wants money writes INVOKER so RLS
-- still applies; this is the opposite case. The whole value of the counter is
-- that the person being counted cannot touch it, so it must be written by
-- something that is not them.
--
-- It is safe to hand to a browser because of what it does NOT take. There is
-- no subject argument: the subject is auth_user_id(), so the only budget a
-- caller can spend is their own. Were the subject an argument, any account
-- could lock any other out by burning theirs — a rate limiter turned into a
-- denial of service. There is no allowance argument either: the numbers come
-- out of rate_limit_rules, which no session can read, let alone write.
--
-- The refused attempt is counted too. Somebody hammering a door stays shut out
-- for the rest of the window instead of getting one through every time the
-- clock ticks over.
create function public.tm_rate_take(p_bucket text)
returns table (allowed boolean, remaining integer, retry_after integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rule public.rate_limit_rules;
  v_subject text := public.auth_user_id()::text;
  v_window timestamptz;
  v_hits integer;
begin
  select * into v_rule from public.rate_limit_rules where bucket = p_bucket;
  if not found then
    -- Our bug, not theirs: a bucket name that is not a rule means a caller
    -- asked for a limit nobody wrote. Loud, so it cannot ship quietly as
    -- "no limit".
    raise exception 'there is no rate limit called %', p_bucket;
  end if;

  -- Nobody signed in has no budget to spend. The web process never calls this
  -- without a session; this is the belt.
  if v_subject is null then
    return query select false, 0, v_rule.per_seconds;
    return;
  end if;

  v_window := to_timestamp(
    floor(extract(epoch from clock_timestamp()) / v_rule.per_seconds) * v_rule.per_seconds
  );

  insert into public.rate_limits (bucket, subject, window_start, hits)
  values (p_bucket, v_subject, v_window, 1)
  on conflict (bucket, subject, window_start)
    do update set hits = rate_limits.hits + 1
  returning rate_limits.hits into v_hits;

  -- First one through a new window tidies up after the last. Keeps the table
  -- proportional to who is actually working rather than to everyone who ever
  -- has, without a scheduled job that could be forgotten or fail silently.
  if v_hits = 1 then
    delete from public.rate_limits
     where subject = v_subject
       and window_start < clock_timestamp() - interval '1 day';
  end if;

  return query select
    v_hits <= v_rule.allowance,
    greatest(v_rule.allowance - v_hits, 0),
    greatest(ceil(extract(epoch from (v_window + make_interval(secs => v_rule.per_seconds)) - clock_timestamp()))::integer, 1);
end;
$$;

comment on function public.tm_rate_take(text) is
  'Takes one off this person''s allowance for a bucket and says whether they '
  'may proceed. SECURITY DEFINER so the counter is beyond the reach of the '
  'person it counts; takes no subject and no allowance, so the only budget a '
  'caller can spend is their own, by the rules in rate_limit_rules.';

revoke all on function public.tm_rate_take(text) from public;
grant execute on function public.tm_rate_take(text) to authenticated;

-- clock_timestamp() and not now(): now() is the start of the transaction, and
-- a long one would put several windows' worth of work in the window it began
-- in. The limiter is about wall clock, not about transactions.
