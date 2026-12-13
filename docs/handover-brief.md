# TruckMates v2 — the whole picture

**A briefing for someone who has never seen the code.**
Written 13 December 2026. Everything below describes the system as it actually
stands, not as it was planned.

If you are an AI assistant reading this to help with TruckMates: this document
is meant to be enough on its own. It tells you what the product is, who it is
for, how it is built, which rules may not be broken, and where the work has
got to. Where something is a decision rather than a fact, it says so and gives
the reasoning, because the reasoning is usually the part that matters.

---

## 1. What TruckMates is

A multi-tenant web application for small **US trucking carriers** — companies
that own 5 to 50 trucks and haul full truckloads, mostly for freight brokers.

It runs the one job that defines such a business, end to end:

> **load → dispatch → delivery and POD → invoice → driver settlement**

That chain is called "the spine" throughout the codebase and the documents.
Everything in the product either serves the spine or was cut.

### Who uses it

| Role | What they do in it |
| --- | --- |
| **Owner** | Everything, plus billing, settings, and the profit view |
| **Dispatcher** | Loads, the dispatch board, check calls, documents |
| **Accounting** | Invoices, factoring, payments, settlements, expenses, IFTA |
| **Driver** | A separate phone app: my loads, my stops, photograph paperwork, my pay |

Each role sees only its own menu. The driver app is a different application at
a different URL (`/d`), not a responsive view of the office one.

### The shape of the customer

A 5–15 truck carrier is usually one person doing all four jobs out of
spreadsheets and QuickBooks; they need speed and simplicity. A 15–50 truck
carrier has a couple of dispatchers and a bookkeeper; they need roles and
clean handoffs. Both are the target. Anything that only makes sense at 200
trucks is out of scope.

### Why there is a "v2"

v1 ("Spaghetti") failed by doing too much: 174 dashboard pages, ~243,000 lines
of code, 39 test files, around 15 paid services. v2 is a ground-up rebuild
that keeps the domain knowledge and drops the sprawl: about forty office
routes and four driver screens against v1's 174 dashboard pages, one paid
service that scales with use, and tenant isolation designed in rather than
bolted on.

Several of v2's hardest rules exist because of a specific v1 failure:

| v1 did this | v2 forbids it |
| --- | --- |
| Server actions took a caller-supplied `companyId` and used the admin client | The company comes from the session, never from input |
| `SECURITY DEFINER` database functions trusted a `p_company_id` argument | No user-callable function takes a company id at all |
| Three payment providers, two sources of plan truth | One provider, one table decides entitlements |
| 14 entities had both `/add` and `/create` routes | One way to do each thing |
| Hours-of-service maths was wrong, which is a compliance risk | No HOS or ELD logic exists in v2 |

---

## 2. Where the build has got to

The work is organised into eight phases. **Phases 1 through 8a are built and
proven on a local machine.** Phase 8b — the pre-launch pass — is done apart
from the billing integration.

| Phase | What it delivered | State |
| --- | --- | --- |
| 1 | Foundation: tenants, roles, RLS, the automation skeleton | Done |
| 2 | Fleet, customers, imports, the setup wizard | Done |
| 3a / 3b | Loads, dispatch, and reading rate confirmations with AI | Done |
| 4a / 4b / 4c | The offline driver app, paperwork capture, push alerts | Done |
| 5a / 5b | Invoices, payments, the document packet, factoring | Done |
| 6a / 6b | Driver settlements, and the statement a driver sees | Done |
| 7a | Expenses, fuel, IFTA | Done |
| 7b | Valhalla routing on a real server | **Not built** — needs a server |
| 8a | Maintenance, reports, QuickBooks export, the public site, trial and read-only, the Monday digest | Done |
| 8b | Pre-launch security pass, rate limiting | Done |
| 8b | **Paddle billing** — checkout, webhook, quantity sync | **Not built** — needs an account |

Everything runs against a local Supabase stack. **Nothing is deployed, no
cloud accounts exist yet.** That is deliberate: the owner's instruction has
been to build the whole platform on localhost first and deal with accounts and
API keys at the end.

Two consequences worth knowing:

- Where a real service would be called, there is a **seam** with a stand-in
  behind it (described in section 9). The app is fully usable with no API key
  for anything.
- Miles are typed in rather than routed, because the routing server is phase
  7b. The tables do not change when it arrives.

---

## 3. The stack

| Piece | Used for | Why this one |
| --- | --- | --- |
| **Next.js (App Router)**, TypeScript strict, pnpm | The web app | Server actions keep data access on the server |
| **Supabase** | Postgres + PostGIS, Auth, Storage, Realtime | One managed thing instead of five |
| **Tailwind CSS v4** | Styling, tokens only | See section 12 — the token scale is enforced |
| **Graphile Worker** | Job queue, in Postgres | No Redis, no paid queue |
| **Paddle Billing** | The only payment provider | Merchant of record; handles US sales tax for a non-US seller |
| **Resend** | Email | Free tier |
| **Claude API** | Reading documents, and nothing else | The only metered cost; capped per carrier |
| **MapLibre GL + Protomaps** | Maps | A static basemap file, no per-request cost |
| **Valhalla** (self-hosted, phase 7b) | Truck routing and miles | Fixed server cost instead of per-request |
| **US Census geocoder** | Addresses to coordinates | Free |
| **Vitest + Playwright + Sentry** | Tests and errors | — |

**Banned, permanently:** Google Maps, Twilio or any SMS, Firebase, Redis,
ProMiles, load board APIs. Any new dependency that charges per use needs a
cap, a fallback, or a price passed to the customer, and the owner must approve
it first.

### What it costs to run

At ten carriers, roughly $59–267 a month all in: Vercel $20–40, Supabase
$25–40, storage $0–5, Resend $0–20, Claude $5–90, Hetzner $7–70, domain ~$2.
Three customers on the $99 plan cover the top of that range. Keeping it that
way is a design constraint, not an aspiration.

---

## 4. How the code is laid out

```
app/
  (site)/        public: landing, pricing, terms, privacy
  (marketing)/   login, signup, invitations, password reset
  (setup)/       onboarding wizard for a new carrier
  (office)/      the application: Today, loads, dispatch, billing, pay,
                 fleet, costs, customers, reports, settings
  d/             the driver PWA (offline-capable)
  api/           driver sync; webhooks
src/
  domain/        pure functions — money, pay rules, IFTA, state machines
  server/
    context.ts   session -> { userId, companyId, role, driverId }
    action.ts    the one wrapper every server action goes through
    actions/     thin "use server" wrappers, nothing else
    services/    business logic per module; always takes ctx
    db/          RLS-enforced Supabase client, generated types
  ui/            the design kit — every screen is built from it
  driver/        offline store, outbox, sync client
worker/          job consumer, rules, AI extraction, scheduled jobs
supabase/migrations/
tests/           domain/, rls/, actions/, e2e/, visual/
scripts/         seed, demo carrier, utilities
docs/            spec/, build-plan.md, progress.md, owner-checklist.md
```

### The layering rule

| Layer | May do | May not do |
| --- | --- | --- |
| `domain/` | Calculate, validate, decide state transitions | Touch the database, the network, or the clock |
| `actions/`, `api/` | Parse input, build ctx from the session, call one service | Contain business logic; accept a company id |
| `services/` | Business logic, role checks, write events | Import the service-role client |
| `db/` | Query as the signed-in user, with RLS on | Bypass RLS |
| `worker/` | Hold the service-role key, run rules, call AI | Be imported by the web app |

The worker shares `src/domain` with the web app, so a rule and the screen it
affects always compute the same number. This is the reason `domain/` has no
I/O: it has to be callable from both sides and testable without either.

---

## 5. The rules that are not negotiable

These are in `CLAUDE.md` at the repository root and are enforced by tests
where enforcement is possible.

### 5.1 Tenant isolation

This is the one that matters most. A carrier seeing another carrier's loads
would end the business.

1. Every tenant table has `company_id NOT NULL` and an index — child tables
   (stops, lines, charges) too.
2. Foreign keys between tenant tables are **composite**: `(company_id, id)`.
   A row therefore cannot point at another company's row; the database refuses
   it rather than the application remembering to check.
3. RLS is on every tenant table:
   `company_id in (select auth_company_ids())`. Drivers get a narrower policy
   — only their own loads, documents and settlements.
4. Server actions are only exported through the wrapper
   `action(schema, allowedRoles, handler)`. `ctx` comes from the session.
   **Input schemas may never contain a company id** — the wrapper throws at
   module load time if one does, so it cannot ship.
5. The service-role client is imported only inside `worker/`. An ESLint
   `no-restricted-imports` rule enforces it and a test pins the allowlist.
6. **No database function callable by authenticated users takes a company id
   argument.** Multi-step money writes are `SECURITY INVOKER`, so RLS still
   applies inside them.
7. Every new tenant table is swept automatically by the RLS test suite: two
   companies, and read / insert / update / delete across the boundary must all
   fail.

A pre-launch review in December 2026 also shut a gap that had been open since
the first migration: Postgres grants `EXECUTE` on a new function to `PUBLIC`
by default, and Supabase additionally grants it to `anon` and `authenticated`.
Both defaults are now revoked, nothing in the `public` schema is reachable
before sign-in, and a test reads the catalogue and checks every
browser-reachable function against a list with a written reason per entry.

### 5.2 Data conventions

- **Money is integer cents.** Never a float, anywhere.
- Times are `timestamptz`. An appointment window **also stores the facility's
  IANA time zone**, because "08:00" means eight in the morning at the dock,
  not on the server.
- Master data is archived (`archived_at`), never deleted. Financial records
  are voided, never deleted.
- Human-readable numbers (load, invoice, settlement) come from
  `number_sequences`, one row per carrier.
- **A migration that has been applied is never edited.** Add a new one.

### 5.3 State machines

Transitions happen only through `src/domain`.

- **Load:** `draft → booked → dispatched → in_transit → delivered`.
  `cancelled` is reachable from draft, booked and dispatched; cancelling after
  dispatch adds a TONU charge (truck ordered, not used).
  `dispatched → booked` means unassign.
- **Invoice:** `draft, sent, partly_paid, paid, void`. Overdue is **computed**
  from `due_on`, never stored.
- **Settlement:** `draft, approved (locked), paid, void`. Corrections go on
  the next settlement, never by editing an approved one.
- **Document extraction:** `uploaded, extracting, needs_review, confirmed,
  failed`.

Load status covers operations only. **Whether a load is billed or paid is
never stored on the load** — it is read from the invoice and the settlement
lines. Two sources of truth about money is how v1 drifted.

### 5.4 Automation

- A database trigger on a state change inserts an `events` row **and** queues
  a Graphile Worker job in the same transaction. A change cannot happen
  without its event.
- Rules live in `worker/rules`: one small pure function per rule, event in,
  actions out.
- Each carrier sets every rule to **auto**, **suggest**, or **off**
  (`automation_settings`).
- Auto actions write `audit_log` with the actor "automation" and store what is
  needed to undo them.
- Suggestions are upserted by `(company_id, dedupe_key)`, so a repeated event
  updates the open card instead of making a second one.
- Accepting a suggestion calls **the same service the manual screen calls**,
  with the clicking user's ctx — so roles and RLS still apply to an automated
  step.

### 5.5 Scope

Out of scope unless a brief says otherwise: ELD, HOS, load marketplace, load
board integrations, EDI, LTL, hazmat, SSO, public API, white-label portal,
gamification, voice AI, chat-with-your-data, autonomous agents,
multi-terminal, predictive maintenance, SMS, any language but English.

---

## 6. The data model

49 tables. Every business table carries `company_id`; the **load** is the
centre everything else hangs from.

**Tenant:** `companies`, `users`, `memberships`, `invitations`,
`subscriptions`

**Fleet:** `drivers`, `trucks`, `trailers`, `compliance_documents`

**Customers:** `customers`, `customer_contacts`, `facilities`

**Loads:** `loads`, `load_stops`, `load_charges`, `load_state_miles`,
`check_calls`

**Documents:** `files`, `documents`

**Billing:** `invoices`, `invoice_lines`, `payments`, `payment_allocations`,
`factoring_companies`, `factoring_submissions`

**Settlements:** `pay_profiles`, `recurring_deductions`, `settlements`,
`settlement_lines`, `driver_advances`

**Costs:** `expenses`, `fuel_purchases`, `ifta_reports`, `ifta_tax_rates`
(global, not per-carrier)

**Maintenance:** `maintenance_schedules`, `work_orders`

**Automation:** `events`, `suggestions`, `automation_settings`,
`driver_facts`

**Platform:** `ai_usage`, `audit_log`, `number_sequences`, `import_mappings`,
`push_subscriptions`, `fmcsa_carriers` (global FMCSA census data for DOT
autofill), `rate_limits`, `rate_limit_rules`, `automation_test_pings`

### The important relationships

- A **load** has ordered `load_stops` (pickups and deliveries, each with an
  appointment window and the facility's time zone) and `load_charges` (what it
  earns and what the driver is paid for it, separately flagged
  `bill_customer` / `pay_driver`).
- An **invoice** has `invoice_lines`, usually drawn from a load's charges. A
  **payment** is one cheque, split across invoices through
  `payment_allocations` — a broker paying $8,400 for four loads is entered
  once.
- A **settlement** is one driver's pay for one period, built from
  `settlement_lines` of five kinds: earning, deduction, reimbursement,
  advance, adjustment.
- `documents` point at `files` and may carry AI-extracted JSON plus an
  extraction status.

---

## 7. The automation engine

Everything runs on Postgres. No Redis, no paid queue, no cron daemon.

1. **The event is written atomically.** A trigger on the changed table inserts
   an `events` row inside the same transaction as the change.
2. **A job is queued** in the same transaction (Graphile Worker). It handles
   retries; its scheduled tasks replace cron.
3. **Rules run** in the worker. It loads every rule listening for that event
   type and checks the carrier's mode for it.
4. **The result is applied.** Auto: do it, write `audit_log` with actor
   "automation", keep what is needed to undo. Suggest: upsert a card keyed by
   `(company_id, dedupe_key)`.
5. **Accepting runs as the person who clicked**, through the same service the
   manual screen uses.

The **Today inbox** is the home screen: ready-made next steps, most urgent
first, each with accept / edit / dismiss. It updates live over Supabase
Realtime.

### The event catalogue

Twenty events exist. The main ones:

| Event | Fires when | What happens |
| --- | --- | --- |
| `document.uploaded` (rate_con) | A rate confirmation PDF arrives | AI drafts a load → suggest review |
| `load.booked` | A draft is confirmed | Rank drivers and trucks → suggest assign |
| `load.dispatched` | Driver and truck assigned | The load appears in the driver's app |
| `stop.arrived` | Arrival marked | The detention timer starts |
| `stop.departed` | Departure recorded | Dwell beyond free time becomes a detention charge; the first pickup moves the load to in transit |
| `document.uploaded` (pod) | POD on the last stop | The load is marked delivered |
| `load.delivered` | Delivery | An invoice is drafted with its documents attached |
| `invoice.sent` | Sent to broker or factor | Due date set, factoring tracked |
| `invoice.overdue` | Daily job | A reminder is drafted → suggest send |
| `payment.recorded` | Payment entered | Invoices paid or partly paid |
| `week.closed` | Weekly job | Draft settlements built from delivered loads |
| `document.uploaded` (receipt) | A receipt photo | AI drafts an expense or fuel purchase |
| `fuel_import.completed` | Fuel-card CSV imported | Purchases matched to trucks and trips |
| `compliance.expiring` | Daily job, 30 and 7 days out | Alert the owner and the driver |
| `maintenance.due` | Daily job or odometer update | Suggest a work order |
| `quarter.closed` | Daily job, first day of a quarter | Draft the IFTA report |

The Monday owner digest is not an event — it is a template filled from the
reports, with no AI.

---

## 8. The driver app

A separate PWA at `/d`, built to work with no signal, because that is the
normal condition of the job.

**The governing idea: a driver never edits a record, a driver records a
fact.** Every tap — arrived, departed, photo taken — is an event saved on the
phone first and sent later, so offline work can never overwrite the office.

| Piece | How it works |
| --- | --- |
| App shell | A service worker caches the app so it opens with no signal |
| Local data | IndexedDB holds the driver's current and next loads, refreshed whenever online |
| Outbox | Each tap becomes an item with a phone-generated id and the time it really happened |
| Sync | On opening or regaining signal, the outbox is POSTed in order to `api/driver/sync`. The id makes each item safe to send twice |
| Photos | Saved locally, then uploaded with resumable (TUS) uploads, so a dropped connection resumes |

**The conflict rule:** driver facts are append-only and always accepted,
stamped with the phone's time. Office fields (stops, appointments, rate,
assignment) belong to the office; after a sync the phone replaces its copy. If
a load was reassigned while the driver was offline, the facts are kept and a
suggestion asks the dispatcher what to do with them.

iPhone limits shaped this: Safari has no background sync, so sync runs on open
or on regaining signal; web push works only once the app is on the Home
Screen, so onboarding walks drivers through adding it.

---

## 9. The seams

Three places where the app would spend money or need a server have a typed
interface with a stand-in behind it. This is why the whole platform runs on a
laptop with no accounts.

| Seam | Real implementation | Stand-in |
| --- | --- | --- |
| **Reader** (`worker/ai`) | Claude API reads a document | Invents a plausible draft, and every screen showing one says in words that nothing read the document |
| **Sender** (`src/server/email`) | Resend | Sends nothing, and says so on every invoice it touches |
| **Router** | Valhalla truck routing | Great-circle distance |

Which one ran is written onto the record, so "sent" can always be traced to
what sent it. A carrier can never mistake a stand-in for a bill that actually
left the building.

---

## 10. The AI pipeline

AI turns a document into a structured draft. Code validates it, and a person
confirms it. It is never trusted further than that.

1. **Upload.** The file is stored and hashed. The same file twice reuses the
   first result at no cost.
2. **Quota check.** `ai_usage` for this month is checked against the plan's
   quota *before* the call. Over quota means manual entry, never a surprise
   bill.
3. **Extract.** `claude-haiku-5-5` with a strict output schema per document
   kind.
4. **Validate in code.** Schema plus business checks: dates in order, the rate
   equal to the sum of charges, known state codes. One failure retries once on
   `claude-sonnet-5-5`; a second failure falls back to manual entry. No retry
   loop.
5. **Match.** Broker, facilities and load are matched to existing records by
   MC number, address and reference. Unmatched become "create new?" choices.
6. **Review.** The person sees the draft with uncertain fields highlighted.

The raw output is kept with the document, so any extracted value can be traced
back to what the model actually said.

---

## 11. Security, beyond tenant isolation

- **Sign-in and sign-up never reach TruckMates' own code.** The browser talks
  to Supabase Auth directly, so the only rate limits on those doors are
  Supabase's own, per IP. There is deliberately **no per-account lockout**
  after repeated wrong passwords: that needs an auth hook Supabase sells on
  its Teams plan. This is written down as a known gap rather than left to be
  discovered.
- **Everything the app itself does is rate limited**, counted in Postgres
  (`rate_limits`, `rate_limit_rules`, and one `SECURITY DEFINER` function).
  The function takes **no subject and no allowance**: the subject is
  `auth_user_id()`, so a session can only spend its own budget, and the limits
  come from a table no session can read. Had the subject been an argument, any
  account could have locked any other one out. Buckets cover uploads, outbound
  mail, invitations, imports, creating a carrier, accepting an invitation, and
  driver sync.
- **It fails open.** If the limiter cannot count, the request goes through and
  Sentry is told. A limiter that shuts the product when it cannot count turns
  one carrier's bad afternoon into everybody's.
- **Uploaded bytes go straight from the browser to Storage**, so what is
  limited is how fast a session gets paths and rows, not the bytes. The
  bucket's own 25 MB file limit, its MIME allowlist, and a storage policy
  keeping each session inside its own carrier's folder are what bound that. A
  per-carrier byte budget is a known open question.
- **Errors go to Sentry with the company id attached and no customer data.**

---

## 12. The design system — and why it is strict

Every screen is assembled from components exported by `@/ui`. This is enforced
by a script (`pnpm check:ui`) that fails the build.

- **Tokens only.** The theme deliberately removed Tailwind's default colours,
  shadows, radii and text sizes. No hex colours, no `rgb()`, no inline styles,
  no arbitrary values like `text-[13px]`, no gradients, no shadows, no blur,
  no decorative animation, no emoji.
- **No UI libraries.** No shadcn, Radix, MUI, lucide-react, framer-motion.
  Icons are 19 hand-written SVGs in `src/ui/icons.tsx`.
- **No raw `<button>`, `<input>`, `<select>`, `<textarea>` or `<table>`** in
  pages — use `Button`, `Input`, `Select`, `Textarea`, `DataTable`.
  (`<input type="file">` is allowed.)
- **One primary button per screen**: the next step for the record on screen.
  Orange is only for problems, and always with words.
- **Dark mode is the default.** Geist for text, Geist Mono for money.
- **One screen per thing** — "new" and "edit" share one form.
- If a needed component does not exist, **stop and ask the owner**. Do not
  improvise one inside a page.
- Four screens have approved visual baselines (`tests/visual/__baseline__`).
  **They are never updated without the owner's written approval.**

The strictness is the point: it is what stops thirty screens drifting into
thirty different-looking screens.

---

## 13. The screens that exist

**Public:** landing, pricing, terms, privacy.
**Auth:** login, signup, forgot/reset password, accept invitation.
**Onboarding:** a four-step wizard (carrier, fleet, customers, team).

**Office:**

| Area | Screens |
| --- | --- |
| Today | The inbox of suggestions — the home screen |
| Loads | List, detail (overview / charges / check calls), new, edit |
| Dispatch | The board: trucks down the side, four days across |
| Billing | Invoices, invoice detail, payments, factoring |
| Pay | Settlements list, settlement detail |
| Fleet | Units, unit detail, drivers, driver detail, maintenance |
| Costs | Expenses, fuel, IFTA |
| Customers | Customers, customer detail, facilities |
| Reports | Profit by load, truck, driver, lane |
| Settings | Company, team, invoicing, automation, plan, import/export |
| Search | One box in the header, across loads, drivers, invoices |

**Driver (`/d`):** my loads with their stops, capture paperwork, my pay, me.
Four screens, because a phone in a truck is not the place to put a tenth.

---

## 14. Money, and the numbers that matter

- **Pricing:** $99/month includes 5 trucks, then $12 per extra truck. Annual
  billing gives 2 months free. 14-day trial, no card.
- **Trial end and failed payment:** a banner a week out, a 7-day grace period,
  then **read-only mode** — never deletion. Exports keep working, because
  "your data stays readable and exportable" is a promise in the terms. The
  driver app keeps working in read-only mode: a carrier whose trial lapsed on
  a Wednesday still has trucks on the road, and a driver who cannot send a POD
  is being punished for someone else's billing.
- **Entitlements:** `subscriptions` is the only source of plan, truck limit
  and AI quota, read through `getEntitlements(companyId)`. Nothing else writes
  that table but the Paddle webhook.
- **The extra-truck quantity follows the fleet**: activating or archiving a
  truck updates the Paddle quantity, and Paddle prorates.

---

## 15. Testing

Five layers, all of which must pass before anything is considered done.

| Layer | Proves | Tool | Count today |
| --- | --- | --- | --- |
| Domain | Pay rules, invoice totals, detention, IFTA, state machines | Vitest | part of 652 |
| Actions | Every exported action is wrapped, role-checked, carries no company id, and spends the right rate-limit allowance | Vitest | part of 652 |
| RLS | Every tenant table, two-company isolation, driver-only access, function grants | Vitest against a local Supabase | 575 |
| End to end | The spine, including an offline POD that syncs | Playwright | 21 |
| Visual | Four approved screens, pixel-compared | Playwright | 4 |

Several of these tests are **guards rather than examples** — they read the
database catalogue or scan the source and fail on a category of mistake rather
than one instance of it. Examples: the RLS sweep picks up new tables
automatically; the grants test checks every browser-reachable function against
an agreed list; one test scans every `Intl.DateTimeFormat` in the codebase and
fails on any that does not name a time zone.

That last one exists because the same mistake had been made four times: a date
formatted without naming a zone renders in the server's zone, which looks
correct on a developer's laptop and is UTC in production.

### Definition of done, for every task

1. Typecheck, lint, unit, RLS, action and end-to-end tests pass; CI is green.
2. Migrations apply from an empty database and the seed script works.
3. `docs/progress.md` says what was done, what is next, and any open
   questions.

---

## 16. Running it

```bash
pnpm db:start      # the local Supabase stack (Docker must be running)
pnpm db:env        # writes .env.local from that stack
pnpm db:reset      # every migration from empty, plus the job queue schema
pnpm db:seed       # three demo carriers
pnpm dev           # http://127.0.0.1:3000
pnpm worker:dev    # the job worker, a separate process
```

Checks: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:rls`,
`pnpm e2e`, `pnpm check:ui`, `pnpm test:visual`.

The seed builds **Redline Carriers**, a full demo carrier: 8 drivers, 8
trucks, 10 facilities across three time zones, 72 loads over ten weeks with
the invoices, payments, settlements, fuel, costs, work orders and Today cards
those loads would really have produced. Sign in as `owner@redline.test`; the
seed prints the password. It exists so the product can be looked at as a
working business rather than as empty screens.

---

## 17. How the work is done

Conventions that matter if you are going to contribute:

- **Plan first, then build.** The plan for a phase is shown and approved
  before any code is written.
- One branch per phase; small commits with messages that explain the *why*,
  not the *what*. Commit messages in this repository are long and argue for
  the decision; match that.
- **Never edit an applied migration** — add a new one.
- Ask before anything destructive: dropping tables, deleting files,
  force-pushing, changing CI secrets.
- Ask before adding any paid or metered service.
- **Never start the next phase without the owner's go-ahead.**
- The owner reviews each phase and merges the pull request themselves.

---

## 18. Known gaps and open questions

Written down deliberately — a known gap is a decision, a forgotten one is a
surprise.

1. **Paddle is not built.** The billing half of phase 8b needs a sandbox
   account.
2. **Valhalla is not built** (phase 7b). Miles are typed in; the routing
   server needs a Hetzner box.
3. **No cloud accounts exist.** `docs/owner-checklist.md` lists everything to
   be set at launch: backups first (Supabase's free plan takes none at all),
   the auth rate limits, a trap where the built-in email sender's 2-per-hour
   cap silently breaks signup once confirmations are on, spend limits on every
   account that can bill, and Sentry alerts.
4. **No per-account login lockout** — see section 11.
5. **No per-carrier storage byte budget** — see section 11.
6. **The legal entity is a placeholder.** `app/(site)/legal.ts` has four
   blanks (registered name, address, two contact addresses); the terms and
   privacy pages show a draft notice until they are filled, and both need a
   lawyer.
7. Smaller, carried from earlier phases: the `fmcsa_carriers` table is
   populated but unused; the basemap choice is not final; "Navigate" opens
   Apple Maps; the page header wraps awkwardly at laptop width (fixing it
   would need new visual baselines, which is the owner's call); the `main`
   branch is not protected on GitHub.

---

## 19. If you are helping with this codebase

The things most likely to trip you up, in order:

1. **Never put a company id in a server action's input schema.** The wrapper
   throws at module load. The company comes from the session.
2. **Never import the service-role client outside `worker/`.** Lint blocks it
   and a test pins the allowlist.
3. **Money is integer cents.** Rates are basis points.
4. **Never format a date without naming a time zone** — a test will fail.
5. **Never style anything outside `src/ui`.** Build the screen from the kit;
   if a component is missing, ask rather than improvise.
6. **Never edit an applied migration.**
7. **Never update the visual baselines** without written approval.
8. When a new tenant table is added, declare it through
   `tm_apply_tenant_rls(table, ops)` — it refuses a table that breaks the
   rules, and the RLS suite then covers it automatically.
9. A Supabase `select` must be a **single string literal**; concatenating
   parts produces a confusing runtime error.
10. Read the relevant part of `docs/spec/` before starting, and update
    `docs/progress.md` after finishing.
