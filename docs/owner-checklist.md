# The owner's checklist, before the first paying customer

Everything in this file is a setting in somebody else's dashboard. None of it
can be done from the code, and none of it has been done yet — the accounts do
not exist. It is written down now, while the reasoning is fresh, so that at
launch it is a list to work through rather than a thing to remember.

Each item says what to set, where, and how to tell afterwards that it took.

Figures marked **(checked 10 Dec 2026)** came from Supabase's own
documentation on that date. Check them again at launch: they change, and a
default that moved is exactly the kind of thing that is discovered by a
customer.

---

## 1. Backups. Nothing else on this list matters as much

A carrier's loads, invoices and settlements are their books. Losing a week of
them is not an outage, it is the end of the business relationship.

- [ ] **Supabase on the Pro plan.** The Free plan takes no automatic backups at
      all. Pro takes one a day and keeps seven **(checked 10 Dec 2026)**. The
      first real customer must not be on Free, for this reason alone.
- [ ] **Look at the Backups page and see a backup on it.** Database → Backups.
      A backup policy nobody has ever looked at is a belief, not a backup.
- [ ] **Download one and restore it somewhere.** Once, before launch, by hand.
      `supabase db dump` into a fresh local stack. Fifteen minutes to find out
      whether the thing you are relying on works.
- [ ] **Decide about point-in-time recovery.** It is a paid add-on — Supabase
      lists $100 a month for seven days of it **(checked 10 Dec 2026)**. Daily
      backups mean the worst case is losing a day's work; PITR makes it
      minutes. That is the owner's call and a real cost, so it is a decision,
      not a default. CLAUDE.md rule 5: nothing metered gets switched on
      without being asked.

## 2. The auth limits, which are the only ones in front of sign-in

Sign-in and sign-up do not pass through TruckMates' own code at all: the
browser talks to Supabase Auth directly. So these numbers are the whole
defence on those two doors, and they are per IP.

Authentication → Rate Limits.

| Setting | Default | Set it to | Why |
| --- | --- | --- | --- |
| Sign-ups and sign-ins | 30 per 5 min per IP **(checked 10 Dec 2026)** | leave at 30 | A carrier's whole office is one or two IPs and signs in a handful of times a day. 30 is already generous. |
| Token refresh | leave it | leave it | Every open tab refreshes; tightening this signs people out. |
| Emails sent | 2 per hour on the built-in sender | 30 per hour, with custom SMTP on | See the next section — this one is a trap. |

- [ ] **Minimum password length to 10.** Authentication → Policies. The local
      config says 6, which is Supabase's own default and too short. The signup
      form already asks for 8; make the server agree, and make it 10.
- [ ] **Leaked-password protection on**, if the plan has it. It checks a new
      password against HaveIBeenPwned. Free to turn on where it is offered.

### The email trap, which will break signup if it is missed

Supabase's built-in email sender is capped at **two messages an hour for the
whole project, on every plan** **(checked 10 Dec 2026)**. Email confirmation
has to be **on** in production — without it anybody can sign up as anybody,
including as a competitor's accounting address — and the moment it is on,
every signup needs an email. Two an hour means the third carrier to sign up
that hour never gets their link and never comes back.

So these three are one job, not three:

- [ ] **Resend as custom SMTP.** Authentication → Emails → SMTP Settings.
      Resend is already the sender for invoices; this points the auth emails at
      it too. The limit becomes 30 an hour and is adjustable.
- [ ] **Confirm email on.** Authentication → Sign In / Providers.
- [ ] **Sign up for a new account from a phone on mobile data** and get the
      link. Not from the laptop that set it up.

## 3. A spend limit on every account that can bill

The failure this prevents is not fraud. It is a loop — ours, or a customer's
phone with no signal — turning a $40 month into a $4,000 one overnight.

- [ ] **Anthropic.** Console → Limits. A monthly cap, low: document reading is
      the only thing that calls it, and `ai_usage` already counts every call
      against the carrier's plan quota before making it. The cap is for when
      that counting is wrong.
- [ ] **Vercel.** Settings → Billing → Spend Management, with a hard pause and
      an email alert well below it.
- [ ] **Supabase.** Organization → Billing → spend cap on. With it on, the
      project is throttled rather than billed when it runs past the plan.
- [ ] **Resend.** A monthly sending cap and an alert.
- [ ] **Hetzner.** Fixed-price VPS, so nothing to cap — but check the backup
      box when creating it (about 20% of the server price) so the worker and
      the routing data are restorable.
- [ ] **Paddle.** Not a spend, but: the webhook secret into the environment,
      the sandbox keys out of it, and one real card charged and refunded before
      launch.

## 4. Alerts, so a failure is something we hear about

- [ ] **Sentry alerts on**, to an address someone actually reads. Settings →
      Alerts. The two that matter: a new issue type appearing, and the error
      rate rising. One tag is worth an alert of its own: `limiter`, which is
      set on anything the rate limiter could not count (see section 5, item 3 —
      that alert is what makes failing open safe).
- [ ] **A Sentry alert for a failed job.** Graphile Worker retries, then gives
      up; a job that gave up is work a carrier asked for that silently did not
      happen.
- [ ] **The worker's health check watched from outside.** `/health` on the VPS
      answers 503 the moment the runner stops. Something has to be looking at
      it — a free uptime checker is fine, and the same check already runs in
      the end-to-end tests.
- [ ] **Supabase database health.** Reports → Database. Look at it once a week
      for the first month; disk filling up is the one that arrives quietly.

## 5. What this leaves open, on purpose

Written down because a gap that is known is a decision, and a gap that is
forgotten is a surprise.

1. **There is no lockout on a single account after repeated wrong passwords.**
   Supabase's limits are per IP, so an attacker with a thousand IPs can try a
   thousand passwords against one carrier's owner. The fix is Supabase's
   Password Verification Attempt auth hook, which runs a Postgres function on
   every sign-in attempt — and which Supabase sells on the Teams plan and
   above only **(checked 10 Dec 2026)**. Not worth the plan on its own.
   Mitigations that are already in place: a 10-character minimum, leaked-
   password protection where it is offered, and nothing on the sign-in page
   that says whether an email exists. If this matters more later, the hook is
   where to go.
2. **Uploaded bytes are not rate limited, only the paths and the rows.** The
   browser PUTs files straight to Storage, so the only things in that path are
   the bucket's own 25 MB file limit, its list of allowed types, and the policy
   that keeps a session inside its own carrier's folder. TruckMates limits how
   fast a session is handed paths and has rows made for them, which is what
   makes a file visible — an object with no row is invisible to the carrier.
   A real byte budget per carrier wants a figure in the storage policy itself,
   or a nightly job that totals each carrier's folder against their plan. It is
   in `docs/progress.md` as an open question, not in the code.
3. **The rate limiter fails open.** If it cannot count — the database
   unreachable, or a bucket with no rule — it lets the request through and
   tells Sentry. A limiter that shuts the product when it cannot count has
   turned one bad afternoon into everybody's. So an alert on the `limiter` tag
   is the thing that makes this safe, which is why it is in section 4.

## 6. Where the numbers live

The limits TruckMates applies to itself are rows in `rate_limit_rules`, each
with its reasoning in the row. Read them with:

```bash
psql "$DATABASE_URL" -c "select bucket, allowance, per_seconds, because from rate_limit_rules order by bucket"
```

They are also asserted in `tests/rls/rate-limits.test.ts`, so raising one is a
change in two places and a sentence in a commit message — which is the point.
The reasoning behind each number, and behind the shape of the thing, is in
`supabase/migrations/20261210000100_rate_limits.sql`.
