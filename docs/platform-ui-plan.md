# The platform: tracking, light and dark, layout — the plan

Written 14 December 2026, after walking through the office app signed in as
the demo owner (Alpha Freight seed data) and comparing it with the product
screens Truckbase, Alvys and Rose Rocket publish. Nothing here is built yet:
this is for the owner to approve, change or cut.

## What is wrong now (seen, not guessed)

**Keeping track**
1. A load does not say where it is in the whole job. The load page shows the
   trip status ("In transit") but not whether it has been invoiced, paid by
   the customer, or settled with the driver. You have to visit Billing and
   Driver pay to find out.
2. Delivered loads can go un-invoiced silently. The seed has 5 delivered
   loads, Billing shows 0 invoices, and Today says "Ready to bill $0" with
   nothing in "Needs you" about it.
3. The Loads list answers "what is booked", not "what is happening": no
   next stop, no ETA, no money stage, no filter by driver, customer or date.
   Lanes and customer names wrap onto two lines, so ten loads fill the screen.
4. Today's "Needs you" cards are run-on sentences ("Unit T450: Annual
   inspection — 3 days left · Expires 2026-12-17. Upload the renewal on the
   unit page, then clear this card.") with buttons that do not fit the job:
   "Accept" on an expiring document means nothing.

**Polish**
5. Developer notes are shown to customers: "Driver pay and fuel are
   placeholders until phases 6 and 7", "Typed in until the routing server
   arrives in phase 7", and a "Send test event" button on Today.
6. Dates appear as 2026-12-17 in places; everywhere else they read Dec 17.
7. The load page keeps forms permanently open (arrival and departure time
   pickers under every stop, the whole Details form), so it reads as a
   form rather than a record.

**Light and dark**
8. Dark only. `app/layout.tsx` fixes `colorScheme: 'dark'` and the tokens
   have a single set. Every competitor's app is light by default; office
   staff working daytime hours on a bright screen are the main users.

**Layout**
9. The dispatch board shows a load in one day's cell even when it runs two
   days, and shows four days only. Competitors draw the load as a bar across
   the days it occupies.
10. Opening anything means leaving the list. Competitors open a load in a
    side panel over the list or board, so you keep your place.

## The plan, in four parts, each shippable on its own

### Part 1 — Light and dark mode
- A second set of colour tokens for light, chosen and checked for contrast
  (text and warning colours at least 4.5:1). Same names, so no screen changes
  its code.
- Settings → Appearance: Dark, Light, or Match my computer. Kept in the browser
  and applied by a small script in <head> before the page paints, so there is
  no flash and the marketing pages stay static (a cookie read on the server
  would have made every page dynamic).
- No pick means the screen follows the computer (owner's decision below).
- **Done 14 December 2026**, branch `light-and-dark`: see docs/progress.md.
- New visual baselines for the four approved screens in light. The dark
  baselines stay untouched. **Needs the owner's written approval.**

### Part 2 — Keeping track
- **One progress line on every load**: Booked → Dispatched → In transit →
  Delivered → Invoiced → Paid → Driver settled, each step with its date,
  read from invoices and settlement lines (never stored on the load, rule 3).
  Shown on the load page under the title and, in short form, in the Loads
  list. **Needs a new kit component** (a step track); rule 7 says to ask.
- **Loads list views that match the questions people ask**: Needs a driver,
  On the road (with next stop and ETA), Delivered not invoiced, Invoiced not
  paid, All. Filters for driver, customer and date range. One line per row.
- **Today flags the gaps**: delivered with no invoice after a day, invoice
  past due, POD missing after delivery, settlement waiting for approval.
- **"Needs you" cards rewritten**: a short title, one line of detail, and
  the button that does the job ("Upload renewal", "Create invoice",
  "Ask for POD").
- **Done 14 December 2026**, branch `keeping-track`: see docs/progress.md.
  "Ask for POD" became "Open load": the office has no way to message a
  driver yet.

### Part 3 — Clean-up
- Remove developer notes and the test-event button from customer screens.
- One date format everywhere (Dec 17, 08:00), from one formatter.
- Load page reads as a record: stop times recorded from a button on the stop
  ("Record arrival"), Details shown as text with an Edit button, like Money.

### Part 4 — Layout (largest, last)
- Dispatch board: loads as bars spanning their days, a week at a time.
- Quick view: clicking a load in a list or on the board opens it in a side
  panel; the full page is still one click away. **Needs a new kit
  component** (side panel).
- **Done 15 December 2026**, branch `layout`: see docs/progress.md.

## What this does not touch
The driver phone app, the public site, the database schema (Part 2 reads
existing tables), and anything out of scope in CLAUDE.md rule 8.

## Suggested order
Part 3 first (a day, low risk, visible at once), then Part 1, then Part 2,
then Part 4. One branch per part, each with its own tests and progress note.

## Owner's decisions, 14 December 2026
- **What is hard to track:** all four — where each load is, the money,
  paperwork, and drivers and trucks. Part 2 covers all four.
- **Default look:** match the user's computer (light or dark), each user can
  override in Settings. This replaces "dark mode is the default" in CLAUDE.md
  rule 7 once Part 1 ships.
- **Order:** Part 3 (clean-up) first.
- **Approved:** a step-track component and a side-panel component in the kit,
  and new light-mode visual baselines for the four approved screens. The dark
  baselines stay untouched.
