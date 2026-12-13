# Things to test

A walk through everything TruckMates does, in the order worth doing it.
Written 13 December 2026, for the local build on this laptop.

Nothing here needs an account anywhere. Everything runs against the demo
carrier on your own machine.

---

## Before you start

Three things running, in three terminals:

```bash
pnpm db:start
```

```bash
pnpm dev
```

```bash
pnpm worker:dev
```

The worker is the one that is easy to forget, and without it half of this
document does nothing: every automatic step — invoices drafting themselves,
loads moving on, cards appearing on Today — is the worker reacting to an
event. If something in this list "does not happen", check the worker is
running before you check anything else.

The office is at **http://localhost:3000**.

### Who to sign in as

Every demo account uses the password **`truckmates-demo`**.

| Carrier | Role | Email |
| --- | --- | --- |
| **Redline Carriers** — the full one, 72 loads | Owner | `owner@redline.test` |
| | Dispatcher | `dispatcher@redline.test` |
| | Accounting | `accounting@redline.test` |
| | Driver (Marcus Hill) | `driver@redline.test` |
| Alpha Freight — small, 11 loads | Owner | `owner@alpha.test` |
| Beta Logistics — nearly empty | Owner | `owner@beta.test` |

Redline is the one to test with. Alpha and Beta exist so you can check that
one carrier cannot see another's anything.

### Putting it back

Any test that changes data can be undone:

```bash
pnpm db:reset && pnpm db:seed
```

That rebuilds the database from the migrations and reseeds all three
carriers. It takes about a minute, and the demo comes back identical every
time — same loads, same numbers.

### How to read this

Each test says what to do and what should happen. Where something is a
judgement rather than a yes or no, it says what to look at. Tick as you go;
where something is wrong, note the screen and what you expected, because
"it looked odd" a day later is not something anybody can act on.

---

## Part 1 — The spine

The chain the whole product exists for: **load → dispatch → delivery and POD
→ invoice → settlement**. If only one part of this document gets done, do
this part. Everything else is detail hanging off it.

### 1.1 A rate confirmation becomes a load

- [ ] Sign in as the dispatcher. Go to **Loads → New load**.
- [ ] Drop a PDF on the drop zone.
- [ ] **Expect:** an orange notice saying *Not read — nothing on this screen
      came off your document*. That is correct and important: there is no
      Claude API key on this laptop, so nothing read your file. The figures
      below it are invented so the screen can be used.
- [ ] Check the fields can be edited, that the stops list matches the number
      of stops in the draft, and that **Save** creates a load.
- [ ] **Expect:** the new load appears in Loads with a number from the
      carrier's own sequence, and its status is *booked*.

> With a real reading key this is the best feature in the product. Without
> one you are testing the screen, not the extraction. Do not judge the
> extraction quality from this.

### 1.2 Typing a load in by hand

- [ ] **Loads → New load**, ignore the drop zone, fill the form.
- [ ] Add a customer, a pickup and a delivery, a rate.
- [ ] **Expect:** it saves, and the estimated profit shows on the load page
      — revenue less driver pay and fuel, with a per-mile figure.

### 1.3 Dispatch

- [ ] Go to **Dispatch**.
- [ ] **Expect:** trucks down the side, four days across the top, today
      marked. Loads waiting for a driver in the panel on the left.
- [ ] **Expect:** each waiting load shows its pickup time in the dock's own
      clock, with the zone named when it differs from the carrier's —
      `Tue 08:00 MDT` for a Denver pickup, plain `Tue 08:00` for a local one.
- [ ] Assign a driver and a truck to a waiting load.
- [ ] **Expect:** it disappears from the waiting panel and appears as a block
      on that truck's row, spanning pickup day to delivery day.
- [ ] **Expect:** the load's status is now *dispatched*.

### 1.4 The driver does the work

Either in a browser at `/d` signed in as `driver@redline.test`, or on the
phone (Part 2).

- [ ] **Expect:** the load you dispatched appears, with its stops in order.
- [ ] Mark arrived at the first stop, then departed.
- [ ] **Expect on the office screen:** the load moves to *in transit* by
      itself. Not when you refresh — the card appears live.
- [ ] At the last stop, photograph a POD (**Paperwork** tab, choose POD,
      take a photo, **Send**).
- [ ] **Expect:** the load marks itself *delivered*, and an invoice is
      drafted with the documents attached.

> This is the moment to watch both screens at once. It is the whole product
> in one gesture.

### 1.5 The invoice

- [ ] As accounting, go to **Billing**.
- [ ] **Expect:** a draft invoice for that load, with lines drawn from its
      charges and a due date from the customer's payment terms.
- [ ] Open it and **Send** it.
- [ ] **Expect:** the status becomes *sent*, and the screen says which sender
      sent it. On this laptop that is the stand-in, and it says so — nothing
      actually left the building.
- [ ] Check the document packet: the invoice with the rate con, BOL and POD
      behind it, as one PDF.

### 1.6 Getting paid

- [ ] **Billing → Payments → record a payment.**
- [ ] Enter one amount and split it across more than one invoice.
- [ ] **Expect:** each invoice shows the right balance, and one that is
      fully covered becomes *paid* while a part-covered one becomes
      *partly paid*.
- [ ] **Expect:** AR aging on the billing screen moves accordingly.

### 1.7 Paying the driver

- [ ] Go to **Pay**.
- [ ] **Expect:** draft settlements built from delivered loads, one per
      driver per week.
- [ ] Open one. Check the earning lines match the loads, and that deductions
      and reimbursements are itemised.
- [ ] **Approve** it.
- [ ] **Expect:** it locks. Try to change a line — it should refuse, and say
      corrections go on the next settlement.
- [ ] Sign in to the driver app as that driver and open **Pay**.
- [ ] **Expect:** the same figures the office approved, itemised, and a
      statement they can open.

---

## Part 2 — The driver app on a phone

Install it with the phone plugged in:

```bash
pnpm apk:install
```

Everything in Part 1.4 should work the same, plus the following.

### 2.1 It behaves like an app

- [ ] It is on the home screen with its own icon and name.
- [ ] Opening it shows no browser bars, no address bar, and it stays
      portrait.
- [ ] The tab bar at the bottom stays put when a screen is long.
- [ ] On the Paperwork screen, **Send** sits above the tabs and stays there
      however many pages you photograph.

### 2.2 Paperwork

- [ ] Choose a document type, photograph one page.
- [ ] **Expect:** it appears as *Page 1*, and the Send button appears.
- [ ] Add two more pages, remove the middle one.
- [ ] **Expect:** the remaining pages renumber.
- [ ] **Send**.
- [ ] **Expect on the office screen:** one PDF with the pages in order,
      attached to the load.

### 2.3 Offline — the one that matters

- [ ] With a load open, put the phone in **airplane mode**.
- [ ] **Expect:** the app keeps working. A badge says *Offline*.
- [ ] Mark arrived, mark departed, photograph a POD. All while offline.
- [ ] **Expect:** everything is accepted, and a count of items waiting
      appears.
- [ ] Turn signal back on.
- [ ] **Expect:** the queue drains in order and the office catches up.
      Nothing you recorded is lost, and nothing is recorded twice.
- [ ] Force-close the app while offline, reopen it, then restore signal.
- [ ] **Expect:** the same — the queue survives the app being killed.

### 2.4 Where the truck is

- [ ] Open the app. Allow location when asked.
- [ ] **Expect:** a notification saying *telling the office where the truck
      is*. That notification is not optional — it is what Android demands in
      exchange for tracking with the screen off.
- [ ] Leave it a couple of minutes, then on the laptop:

```bash
psql "$DATABASE_URL" -c "select at, lat, lng, accuracy_m from driver_positions order by at desc limit 5"
```

- [ ] **Expect:** rows arriving, accurate to tens of metres or better.
- [ ] Open **Dispatch** on the laptop.
- [ ] **Expect:** that driver's truck reads *seen just now* beside the name.
- [ ] Lock the phone, put it in a pocket, walk around for five minutes.
- [ ] **Expect:** positions keep arriving with the screen off. This is the
      whole reason the app is native rather than a web page.

### 2.5 A stop that closes itself

This needs a dock where you actually are. Point one at yourself — local
database only, never committed:

```bash
psql "$DATABASE_URL" -c "update facilities set lat = (select lat from driver_positions order by at desc limit 1), lng = (select lng from driver_positions order by at desc limit 1) where name = 'Gulf Coast Houston Cold'"
```

- [ ] Keep the app open where you are for four minutes.
- [ ] **Expect:** the pickup on load #1066 records an arrival by itself.
- [ ] **Look at the time it recorded.** It should be when you first got
      there, not when the system worked it out. That gap is the point: a
      detention charge is billed from when the truck arrived.
- [ ] Go about 500 metres away and stay five minutes.
- [ ] **Expect:** a departure is recorded, and the load moves to
      *in transit*.
- [ ] Drive past the dock without stopping.
- [ ] **Expect: nothing.** Passing within 250 metres at speed is not
      arriving, and the system must not think it is.
- [ ] Turn it off: **Settings → Company**, switch off letting the phone
      record arrivals. Repeat 2.5.
- [ ] **Expect:** positions still recorded, no arrival written. The carrier
      chooses.

---

## Part 3 — The office, screen by screen

### 3.1 Today

- [ ] Sign in as the owner.
- [ ] **Expect:** cards for what needs doing, most urgent first, each with
      accept, edit or dismiss.
- [ ] Accept one.
- [ ] **Expect:** it does the same thing the manual screen would have done,
      and the card goes.
- [ ] Dismiss one.
- [ ] **Expect:** it goes and does not come back when the same event fires
      again.

### 3.2 Loads

- [ ] The list, the saved views along the top (All, Needs a driver, On the
      road, Delivered), and sorting by each sortable column.
- [ ] **Expect:** the Pickup column shows the dock's own clock, with the zone
      named when it is not the carrier's.
- [ ] Open a load. Check the three tabs: overview, charges, check calls.
- [ ] Add a charge, remove one.
- [ ] **Expect:** the estimated profit changes with it.
- [ ] Add a stop to a load that already has two.
- [ ] **Expect:** it slots in, and the board redraws to span it.
- [ ] Cancel a dispatched load.
- [ ] **Expect:** a TONU charge is offered, because a truck was ordered and
      not used.

### 3.3 Fleet

- [ ] Units: add a truck, archive one.
- [ ] **Expect:** an archived truck leaves the board and the lists but is
      never deleted.
- [ ] Drivers: add one, open their page.
- [ ] Compliance: upload a document with an expiry date.
- [ ] **Expect:** it shows how long is left, and goes orange when close.
- [ ] Maintenance: add a schedule by miles, and one by date.
- [ ] Raise a work order, complete it with a cost and an odometer reading.
- [ ] **Expect:** the schedule rolls forward, the truck's odometer moves up,
      and the cost appears under Costs as a repair.

### 3.4 Customers and facilities

- [ ] Add a customer with payment terms.
- [ ] **Expect:** a load for that customer uses those terms for its invoice
      due date.
- [ ] Open a customer who has history.
- [ ] **Expect:** how fast they actually pay, worked out from your own
      invoices, and plainly said when there is not enough history to say.
- [ ] Add a facility.
- [ ] **Expect:** it gets coordinates by itself within a minute or two (the
      worker geocodes it). Check Dispatch and the load page show its
      appointment times in its own zone.

### 3.5 Costs, fuel and IFTA

- [ ] Add an expense against a truck, and one against a load.
- [ ] **Expect:** the load's profit drops by the second one.
- [ ] Import a fuel CSV from **Settings → Import and export**.
- [ ] **Expect:** purchases match to trucks, and anything unmatched is
      offered as a card to fix rather than silently dropped.
- [ ] Open **Costs → IFTA**.
- [ ] **Expect:** miles and gallons per state for the quarter, and a draft
      that can be exported.

### 3.6 Reports

- [ ] Profit by load, truck, driver and lane.
- [ ] **Expect:** revenue and profit per mile on each.
- [ ] **Check one number by hand.** Pick a load, add up its charges, subtract
      its costs, and see whether the report agrees. A report nobody has
      checked once is a report nobody should trust.
- [ ] Export the table on screen to CSV.

### 3.7 Settings

- [ ] **Company:** name, address, time zone, the default payment terms.
- [ ] **Team:** invite someone, see the link, accept it in another browser,
      check they land in the right role and see only that role's menu.
- [ ] Revoke a pending invitation and check the link stops working.
- [ ] **Invoicing:** change the invoice prefix and terms; check the next
      invoice uses them.
- [ ] **Automation:** every rule set to auto, suggest or off. Change one to
      off and check it stops firing.
- [ ] **Plan:** trucks counted, AI quota used.
- [ ] **Import and export:** the QuickBooks IIF and the three CSVs. Open the
      IIF in a text editor and check the debits equal the credits.

### 3.8 Search

- [ ] Type a driver's name in the header box.
- [ ] **Expect:** it finds loads, drivers and invoices, and lands you on the
      right page.
- [ ] Search for something that does not exist.
- [ ] **Expect:** it says so plainly.

---

## Part 4 — Automation

Twenty rules, each of which a carrier can set to auto, suggest or off. The
ones worth watching happen by themselves while you do Part 1.

- [ ] **A load is booked** → a card suggests a driver and truck.
- [ ] **A truck sits at a dock too long** → a card offers a detention charge.
      Check the free time comes from that facility's own setting.
- [ ] **A POD lands on the last stop** → the load marks itself delivered.
- [ ] **A load is delivered** → an invoice drafts itself.
- [ ] **An invoice goes past due** → a reminder is drafted (daily job).
- [ ] **The week closes** → draft settlements appear (weekly job).
- [ ] **A document expires in 30 or 7 days** → an alert (daily job).
- [ ] **Service is due** → a work order is suggested (daily job).

For the daily and weekly jobs, you do not have to wait a day. They are
Graphile Worker scheduled tasks and the worker log says when each runs.

- [ ] Set one rule to **off**, cause its event, and check nothing happens.
- [ ] Set one to **suggest** that was **auto**, and check you get a card
      instead of the thing being done.
- [ ] Accept a card and check the audit log records who did it and when.

---

## Part 5 — The edges

These are the ones that cost real money when they are wrong.

### 5.1 One carrier cannot see another

- [ ] Sign in as `owner@alpha.test` in one browser and `owner@redline.test`
      in another.
- [ ] **Expect:** completely separate loads, customers, drivers, invoices,
      numbers.
- [ ] Copy a load's URL from Redline and paste it into the Alpha window.
- [ ] **Expect:** not found. Not an error page, not an empty load — not
      found.

### 5.2 Roles

- [ ] As the dispatcher, look for Billing and Pay in the menu.
- [ ] **Expect:** not there.
- [ ] Paste a billing URL in anyway.
- [ ] **Expect:** refused.
- [ ] As the driver, try to reach anything in the office.
- [ ] **Expect:** sent to the driver app.

### 5.3 A trial that ends

- [ ] **Settings → Plan.** Note what it says.
- [ ] Expire the trial:

```bash
psql "$DATABASE_URL" -c "update subscriptions set trial_ends_at = now() - interval '9 days' where company_id = (select id from companies where name = 'Redline Carriers')"
```

- [ ] **Expect:** a banner on every screen, and writes refused with words
      rather than an error.
- [ ] **Expect:** exports still work. That is a promise in the terms.
- [ ] **Expect:** the driver app still works. A carrier whose trial lapsed on
      a Wednesday still has trucks on the road.
- [ ] Put it back:

```bash
psql "$DATABASE_URL" -c "update subscriptions set trial_ends_at = now() + interval '14 days' where company_id = (select id from companies where name = 'Redline Carriers')"
```

### 5.4 Limits

- [ ] Try to upload a file larger than 25 MB.
- [ ] **Expect:** refused, with the size said plainly.
- [ ] Try a file that is not a PDF or a photo.
- [ ] **Expect:** refused.

### 5.5 The phone at the edge of signal

- [ ] One bar of signal, or airplane mode toggled repeatedly mid-send.
- [ ] **Expect:** nothing lost, nothing duplicated, and the app never shows a
      blank screen.

---

## Part 6 — The public site

- [ ] **http://localhost:3000** signed out.
- [ ] **Expect:** the landing page, with the price on it rather than behind a
      form.
- [ ] Pricing, terms, privacy all one click from any page.
- [ ] **Expect:** the terms and privacy pages carry a draft notice, because
      the legal entity is not filled in yet.
- [ ] Sign up as a new carrier and walk the whole wizard.
- [ ] **Expect:** a working, empty carrier at the end, and a 14-day trial
      with no card asked for.
- [ ] Skip every step of the wizard.
- [ ] **Expect:** it tells you what is left and lets you finish later.

---

## Part 7 — On a phone, for the office

The office is meant to work at phone width too, because at five trucks the
owner is often running the business from a phone.

- [ ] Open the office on your phone's browser.
- [ ] **Expect:** the menu becomes a bar with a drawer, and every screen is
      usable without sideways scrolling.
- [ ] Check Today, Dispatch, a load, and Billing.
- [ ] Note anything that needs pinching or scrolling sideways — tables are
      the usual offender.

---

## What is not in this document, and why

- **Paying for TruckMates.** Not built; it needs a Paddle account.
- **Real document reading.** The extraction needs a Claude API key. Without
  one you get an honest stand-in that says it is one.
- **Real email.** Same: without a Resend key, the sender says nothing left
  the building, and writes that on the record.
- **Real truck miles.** Typed in until the routing server exists. What you
  see is a straight line stretched by a road factor, and everything built on
  it says "about".
- **Push notifications on the Android app.** The web version has them; the
  native one needs Firebase, which is now agreed but not built.
- **iPhone.** The web version works; the native app needs an Apple account.

---

## When something is wrong

Write down three things: **the screen**, **what you did**, and **what you
expected instead**. A screenshot of the whole screen beats a cropped one,
because the thing that explains a bug is usually not the thing that looks
wrong.

If something did not happen that should have, check in this order:

1. Is `pnpm worker:dev` running? Most automatic things are the worker.
2. Does the worker's log show an error?
3. Is the browser console showing anything? On the phone, plug it in and run
   `adb logcat | grep Capacitor`.
