# Progress

## Locations are deleted after 30 days, and the privacy page tells the truth

**Status: built, not merged. No migration.** 24 December 2026. The public
privacy page said "there is no continuous tracking" while the Android app
records the truck with the app closed, and the driver_positions migration
said rows were swept at 30 days by a job nobody had written.

- `worker/tasks/sweep-positions.ts`: every hour, deletes locations older than
  `POSITION_DAYS` (`src/domain/retention.ts`), for every carrier. Arrival and
  departure times on the stops stay. The privacy page prints the same number.
- **Privacy page** (dated 24 December): when the app and the browser record
  location, what for, and for how long. The list of companies adds Google
  (push alerts), Cloudflare (support email), Photon, the Census Bureau,
  OpenFreeMap and the USDOT lookup. "Everything can be exported" is now what
  can be: invoices, payments, costs, driver pay and reports.
- Tests: `tests/rls/sweep-positions.test.ts`, `tests/domain/retention.test.ts`,
  and the public-site end-to-end test reads the 30-day sentence.

Next: restart the live worker on the merged code. Until it runs, nothing is
deleted.

Open questions:
- In a browser, the driver page records location with no load under way. The
  page says so; the Android app stops. Should the browser stop too?
- The terms and the home page still say everything can be exported. There is
  no download of documents, drivers, customers or full load records.
- "Close your account and we delete it after 90 days" has no button and no
  job: it is done by hand.
- The new wording has not been read by a lawyer.

## Tracking survives the app being swiped away and the phone restarting

**Status: done, PR open.** 22 December 2026, the owner's next ask after the
background fix: track like Life360 does. The plugin could not: it hands each
reading to the page and stops its service when the page goes, which is what
swiping the app away does, and nothing started it after a restart.

- **Our own service** (`android/.../tracking/TrackingService.java`): Android's
  fused location, the same buffer and timings as the browser
  (25 m, 90 s "still here", one request a minute), and the request to
  `/api/driver/position` itself, signed with the app's own session cookie
  from the WebView's store, refreshed cookies written back. Nothing in it
  needs the page.
- **After a restart or an update** (`TrackingBoot.java`): starts again if it
  was on, but only with "Allow all the time"; Android refuses location to a
  service started that way otherwise. The app explains this once (and again
  after a week if refused) before opening Android's settings for it.
- **When it stops:** the endpoint now answers `onLoad`, whether the driver
  has a load dispatched or in transit, and the service stops itself when it
  is false; also on signing out (straight away from Me, or at the next
  request when the server no longer knows the driver). Opening the app starts
  it again. A driver between loads is not the office's to follow.
- The background-geolocation plugin is gone, and with it last fix's
  legacy-bridge setting and native posting from the page, which only existed
  for it.
- Checked on the Android 16 emulator against this branch: swiped away with
  "Clear all", readings every minute for four minutes along a route; rebooted
  with "Allow all the time", the service came back without the app being
  opened and readings arrived every minute; signed out from Me, the service
  stopped. `tests/rls/positions.test.ts` covers `onLoad` both ways.

### Worth knowing

- The install file and the site have to match: an install file from before
  this change has no tracking service to talk to, and one from after it has
  no plugin for an older site. Install the new file after the deploy.
- "Allow all the time" needs a Play Store declaration (a background-location
  form and a short video) when the app goes on the store.
- A phone maker's own battery saver can still stop any of this; the driver
  sets TruckMates to "Unrestricted" if it does.

## The Android app keeps tracking in the background

**Status: done, PR open.** 22 December 2026. Found by the owner on their own
phone, with the installed app: 22 readings in two hours, all while the app was
on screen, and none for the 44 minutes and 937 metres driven with it in the
background. The background-geolocation plugin's README names three things an
Android app must do, and we had done none of them.

- `capacitor.config.ts`: `android.useLegacyBridge`. Without it the plugin
  stops handing readings to the page after five minutes in the background
  (plugin issue 89). This was the silence.
- `src/driver/position.ts` posts readings through `CapacitorHttp` in the
  installed app: Android throttles the page's own requests after five minutes
  in the background (plugin issue 14). The native client shares the page's
  cookies, so the endpoint and the session are unchanged.
- It asks for notification permission before tracking starts (Android 13 and
  later), so "Telling the office where the truck is" shows and the service
  runs in the foreground where Android leaves it alone.
- Checked on the Android 16 emulator against this branch: app sent to the
  background, a route driven for eight and a half minutes, readings kept
  arriving at four or five a minute through minutes 5, 6 and 7. The
  notification was up throughout.
- The config change is in the install file, the other two come from the
  site, so a driver needs both the new file and the deploy.

### Not yet

- Starting again by itself after the phone restarts, and carrying on after
  the app is swiped away. Those need native code of our own.
- A real phone's own battery saver (Samsung and others) can still stop it;
  the driver may need to set TruckMates to "Unrestricted".

## A driver can open their own pay statement

**Status: done, PR open.** 22 December 2026. Found by the owner on the live
site: My pay showed the approved statement, and "Open statement" answered
"That statement could not be opened". The PDF is in the documents bucket, and
reading that bucket is for the office only (auth_company_ids() leaves drivers
out), so a driver could never get a link to it. `driver-pay.spec.ts` stopped
at checking the button was there.

- Migration `20261222000400_driver_reads_own_statement.sql`: a driver may
  read a file only when it is the statement of their own approved or paid
  settlement. Nothing else in the bucket changes for them.
- `tests/rls/driver-statement.test.ts`: own approved and paid open; a draft,
  a colleague's, another carrier's, and any other file do not; the office
  still opens everything. Checked to fail with the rule switched off.
- `driver-pay.spec.ts` now presses Open statement and waits for the signed
  PDF to answer.
- Drivers seeing their statements is the spec (screens.md D4, flows.md
  "Approve all"), not a new permission.

## A delivered load stays on the phone until its paperwork is in

**Status: done, PR open.** 22 December 2026. Found by the owner on the live
site: the moment the load turned delivered, the driver app said "Nothing
assigned to you", and the POD and BOL had nowhere to go. Both phone screens
(Loads and Capture) only ever looked at loads not yet delivered, and the
comment on `myLoads` promising otherwise was not true on the phone.

- The Loads screen lists delivered loads under "Delivered" with what is
  missing ("Send the signed POD and the BOL…", or "The POD is in…") and a
  Send paperwork button that opens Capture on that load.
- Capture files photographs on the load being run or a delivered one, and
  asks which when there is a choice. On a delivered load it starts at POD.
- Which delivered loads stay (`delivered()` in `src/domain/driver.ts`): any
  still missing a POD, any with a photograph sent back, and anything
  delivered in the last day; nothing older than 14 days, the window the
  driver's website already nags about a missing POD in.
- "Take it again" requests now show for delivered loads too, not only for
  the load being run.
- The server sends the phone only the last 14 days of delivered loads
  (`myLoads(ctx, { forPhone: true })`); the driver's website keeps the whole
  history as before.
- Tests: `tests/domain/driver.test.ts` (which loads stay) and a new
  driver-paperwork e2e (delivered → still on the phone → POD sent from it →
  "The POD is in").

### Also asked: Driver pay was empty
Not a bug, but confusing. The load page's driver pay is an estimate from the
carrier's rates per mile in Settings. Statements are built per week, after
the week closes (Sunday for BHK), and "Build this week" with no date builds
the week that just ended, so a load delivered on Tuesday shows nowhere yet.
The test driver also has no pay rate of their own (Fleet → driver → Pay),
which the statement needs. Worth a follow-up: say on Driver pay what this
week holds so far, and which drivers have no pay rate.

## The office sees what the driver did without reloading

**Status: done, PR open.** 22 December 2026. Found by the owner on the live
site: a driver tapped a stop in the app, it reached the database, and the
office went on showing the old state until somebody reloaded. Only the
Dispatch map re-read itself (every minute); every other office screen was
still.

- Every office screen follows the company's `events` over Supabase Realtime
  (`app/(office)/_live/office-live.tsx`, in the office layout) and re-reads
  itself a moment after one arrives: arrived, departed, paperwork in,
  dispatched, delivered. A burst is one re-read; a hidden tab re-reads once
  when looked at; what somebody is typing is kept.
- Migration `20261222000300_events_realtime.sql` adds `events` to the
  Realtime publication. RLS applies: a browser only hears its own company
  (`tests/rls/events-live.test.ts`, which also asks for another carrier's by
  name and hears nothing).
- **Why Today's live suggestions never worked either:** a Realtime join goes
  out at once and the browser client loads its session lazily, so every
  channel joined as nobody and RLS refused it. `liveDb()` in
  `src/server/db/browser.ts` loads the session and signs Realtime in first;
  both live components use it, with a fresh channel name per mount.
- If the live connection drops, the screen re-reads every 30 seconds until it
  is back, then once more for whatever it missed.
- `tests/e2e/office-live.spec.ts`: an arrival written behind an open load page
  shows on it with no reload.

### Worth knowing
- The office only hears a driver's tap once the worker has applied it to the
  stop, and the live worker still runs on the owner's Mac. While the Mac
  sleeps, taps are stored and wait for it, and nothing moves in the office;
  the "Automatic steps are paused" banner says so. The Hetzner
  server fixes that, when the first carriers sign up.
- Local e2e: `.env.local` sets NEXT_PUBLIC_APP_URL to port 3000, which
  Playwright uses as its address, so `PORT=3300` alone still tests whatever
  runs on 3000. Set both to test a branch.

## A driver typed in during setup can be given the app

**Status: done, PR open.** 22 December 2026. Found by the owner signing up on
the live site: the "Add a driver" form had no email, and inviting that driver
afterwards from the team step or Settings made a second driver with the login,
leaving the first with the history. The only way to link a login to an
existing driver was the App access panel on the driver's own page in Fleet,
which nobody setting up would find. And no invite was ever emailed: the link
was only on screen to copy.

- "Add a driver", in setup and on New driver, has an optional "Email for the
  driver app" box for the owner. Filled in, the invitation is made tied to
  that driver. It is checked before the driver is saved, so a refused email
  never leaves a driver behind.
- Inviting a driver from the team step or Settings asks "Which driver",
  listing the drivers who have no login and no link out, with "Someone new"
  last (which keeps the old behaviour: accepting makes the driver).
- Every invitation is emailed through Resend, with the copy link kept for
  texting. Wording in `src/domain/invitations.ts` (`invitationLetter`). The
  screen says "Invite sent" only when Resend took it; with no key it says
  "Invite ready" and points at the link.
- One driver, one link: a second link for a driver who has one waiting, or a
  second invitation to the same address, is refused in words.
- Tests: `tests/domain/invitations.test.ts` (the email),
  `tests/rls/driver-app-invite.test.ts` (typed-in driver → invite → accept is
  one driver), and a new setup-wizard e2e.

### Open
- The invite email comes from RESEND_FROM, the same address as invoices.
  Vercel's production settings have RESEND_API_KEY and RESEND_FROM (checked
  22 December); if either goes missing, the screen says "Invite ready" and
  nothing is sent. To check on the live site once merged: invite a test
  address and see that it arrives.

## The live site moves from Sydney to Virginia

**Status: in progress.** 22 December 2026. The database (Supabase,
ap-southeast-2) and the website's functions (Vercel, syd1) both ran in
Sydney, so every page a US carrier opened went to Australia and back. The
owner decided on 15 December to move to the US and, with only their own test
companies on the live site, chose a fresh start over copying them.

- A new Supabase project in East US (North Virginia), every migration applied
  from empty, the job queue installed, and the auth settings of the Sydney
  project redone by hand: custom SMTP through Resend, emails 30 an hour,
  passwords at least 8 characters, the site and redirect URLs, the six email
  templates word for word.
- `vercel.json`: functions in `iad1` (Washington, D.C.), beside the database.
- The Sydney project is left as it was, as a fallback, until the owner
  deletes it.
## Founding carriers get their six months, and no trial ends at a dead button

**Status: merged (#64). Its migration is applied with the move to Virginia.** 22 December 2026. Every
carrier who signed up got 14 days. On day 14 the account went read-only and
said "Pick a plan in Settings", beside a "Pick a plan" button that was switched
off, because paying (Paddle, phase 8b) is not on yet: a carrier had no way to
keep working. And the owner's founding-carrier offer (the first ten, six
months free, decided 15 December) lived only in a note, to be set by hand.

- `20261222000200_founding_carriers.sql`: sign-up gives the first ten
  carriers `plan = 'founding'` and six months; everybody after them the
  14-day trial. An advisory lock makes sign-ups in the same moment take turns,
  so the tenth place is given once. Carriers who signed up before keep what
  they have; moving one onto a founding place is the owner's call, by hand.
- `src/domain/trial.ts`: `FOUNDING_PLACES`, `FOUNDING_MONTHS`,
  `FOUNDING_OPEN` (the public site's half, set to false by hand when the
  tenth place goes: nothing on the site may call the database before sign-in)
  and `PAYING_IS_ON` (false until Paddle). While paying is off, no banner says
  "pick a plan": they say to write to us, and the plan page shows the support
  address instead of the switched-off button. The sidebar says "Founding
  carrier · N days left".
- The site, the sign-up form and the terms (section 3, now "The free period";
  terms dated 22 December) say "6 months free for the first 10 carriers".
- Tests: `tests/rls/founding.test.ts` signs twelve carriers up at once and
  checks there are never more than ten founding places, six months each, and
  14 days for the rest; domain tests for the words; the read-only end-to-end
  test pins its carrier to an ordinary trial, because in a fresh database the
  first ten are founding carriers.

When the tenth place is taken: set `FOUNDING_OPEN` to false.

## The home page's app pictures show the real address

Done (22 December 2026): the three app pictures on the home page had
"app.truckmates.com" in their address bar; the app lives at
truckmates-logistic.com, as the explainer video already shows. Text only;
no screenshot test covers the home page.

## A same-day run is not called late

**Status: merged (#62). No migration.** 22 December 2026. Found while
re-filming: a 249-mile run, Atlanta 08:00 to Nashville 14:00, showed
"Misses its deadline · gets there about 19:51". src/domain/deadline.ts drove
every leg at 550 miles per 24 hours, about 23 mph. It now drives at 50 mph
with a 10-hour rest after every 11 hours of driving (driveHours), which
agrees with 550 miles a day over a long haul and gets a short one there the
same day.

## The IFTA card only for a quarter with something in it

**Status: merged (#61). No migration.** 22 December 2026. Found while
rebuilding the demo for the re-film: a carrier that started in October was
asked in December for its Q3 return. worker/tasks/close-the-quarter.ts
counted state miles over every quarter, and ran each quarter to the 31st, so
June and September made the fuel count fail quietly. It now counts fuel
bought in the quarter and the state miles of loads delivered in it, the way
the IFTA screen builds the return (tests/rls/quarter-close.test.ts).

## Fifteen things a reviewer's pass over the how-to videos found

**Status: built, not merged. One migration
(20261222000100_own_number_prefixes) to push after merging, with the
owner's word.** 22 December 2026. Built on top of "Five things an outside
review found" (PR #59). Watching all 15 how-to videos as a carrier would
turned up 15 product problems; the owner said fix them before re-filming.

- **Paperwork never says "In order" for an empty file.** src/domain/fleet.ts
  `paperworkChip`: a driver needs a CDL and medical card, a truck its
  registration, insurance and inspection, a trailer registration and
  inspection. Missing ones read "No medical card on file", all missing
  "Nothing on file".
- **Numbers cannot clash.** New companies' invoices start INV- and
  settlements ST- (a trigger on number_sequences). A company that already
  has invoices or settlements keeps its bare numbers, so nothing printed
  changes.
- **Today's menu number matches "Needs you".** The menu counts open cards;
  things not done yet (no invoice, no POD) now sit in their own "Not done
  yet" panel. The demo seed no longer writes cards by hand; that was where
  the second medical-card card came from.
- **Billing says what is not due yet** and the buckets say "days late".
  **Driver pay's "Net this week" counts the whole week** and says how much
  is still to approve; a settlement that carries money to next week shows
  it in a "To next week" column.
- **Cost a mile includes driver pay** (settlement earnings on the loads
  each truck delivered), with its own column and a line on the truck page.
- **The IFTA card says the quarter has ended and the return is to build.**
  It said "is ready" when nothing had been built.
- **A stop's times say their zone** (EST, CST) when the office's clock reads
  them differently, as Dispatch already did.
- **Maintenance does not ask to book in a service already booked in.**
- **A driver already offered for a load that day is not offered again.**
  An open needs-a-driver card for another load on the same pickup day
  counts that driver and truck as taken.
- **Dates read "Dec 18, 2026" everywhere**, and date fields are pickers.
- **Field examples cannot pass for entries**: "e.g." on samples, 0.00 on
  money, a description instead of a name; no real businesses.
- **The customers import in signup starts on Customers**, automation
  choices use the same words on every rule, and a document nothing read
  says "document reading is not switched on".

Checked: typecheck, lint, check:ui, unit and action (827), RLS (650), visual
and e2e pass locally, except the offline driver reload, which fails here
the same way with nothing in this branch touching the driver app; CI decides.

Next: re-film all 15 on Chicago time with a rebuilt demo (the recording
problems: the Loading flash, the clock, speed, demo data that looks made
up, video 7 dispatching an overdue truck).


## Five things an outside review found

**Status: built, not merged. No migration.** 22 December 2026. A review of
the demo company listed five product problems; the owner decided two of the
fixes (warn rather than block; rename profit rather than add fixed costs).

- **A held truck is never suggested.** Unit 131 was offered for a load with
  its DOT annual inspection 6 days overdue, and the fleet list said "In
  order". src/domain/road-ready.ts says what holds a driver, truck or
  trailer: an expired document or an overdue service (any schedule, so a
  truck 1,400 miles past its oil change is held too). The dispatch rule skips
  them, the assign form warns ("Check first") but still lets you, and the
  units list column is now "Paperwork and service". A suggestion card raised
  before this may still name a held truck until it is acted on.
- **Check calls in the carrier's clock.** The field opened at the server's
  hour, and the typed time was parsed on the server too, so on the live site
  (UTC) every check call saved hours off. Both now use the company's zone.
  Check calls already saved on the live site keep their wrong times.
- **IFTA says when a return is not complete** (missing rates, loads with no
  state miles), and "Mark filed" is not the primary button until it is. The
  "routing server" developer note is gone.
- **A load's profit is "Profit before fixed costs".** Reports already spread
  each truck's other costs over its miles.
- **Today and Dispatch agree** (src/domain/deadline.ts deadlineTrouble):
  Today now says "N will miss a deadline". **The assign form starts on the
  suggested driver and truck**, not the top of the lists.

Checked: typecheck, lint, check:ui, unit and action (822), RLS (650), e2e
and visual (CI build) pass locally; all five seen on the local demo copy.

Open questions:
- **Nothing in the app writes a load's miles by state** (load_state_miles):
  only the demo seed does. So every real carrier's IFTA has no state miles.
  Needs a way to type them on the load, or the routing server (phase 7b).
- The review also raised the name (Trimble sells "TruckMate"), ELD and
  trust items on the home page: business decisions for the owner.

## Five things filming turned up

**Status: built, waiting to merge; one migration
(20261221000300_void_week_rebuilds) to push after merging.** 21 December
2026. Found while recording the how-to videos; the owner said fix them.

- **A picked road keeps its name.** Picking a road (not a building) in the
  address search gave "South Fulton, GA 30336": Photon puts a road's name in
  `name` with no `street`. src/domain/address.ts now uses it as the street.
- **A facility picked from the search is "On the map".** It was saved as
  `manual` and read "Placed by hand". Now `found`; the geocoding job only
  touches pending facilities, so it keeps its spot. Facilities picked before
  this still say "Placed by hand": they cannot be told from real hand-placed
  pins.
- **"Assign a driver" goes to choose one.** On a booked load with nobody on
  it, the button tried to dispatch and was refused. It now opens Dispatch
  with that load's assign form open (`/dispatch?assign=`); a booked load that
  already has a driver gets "Dispatch it". src/domain/load.ts `nextMove`.
- **A voided week can be built again, so its loads get paid.** This one was
  money: voiding gave the week's loads back, but the build skipped any driver
  with a settlement for that week, void included, and the unique key refused
  a second row. Those loads were then on no settlement at all. The key is now
  a partial unique index that ignores void settlements, and the build does
  too. Driver pay → "Build this week" with a day in that week redoes it.
- **Finishing a service takes "Service due" off Today, and the next round
  reminds again.** The card stayed after the work order was done. Worse, its
  key was the schedule and band only, never raised twice in any state, so
  after the first service a schedule was never reminded about again. The key
  now carries the round (what the schedule counts from); cards with the old
  key count only in the round they were raised in.

Checked: typecheck, lint, check:ui, unit and action (813), RLS (646) pass
locally; the address, facility and assign fixes were tried in the app on the
local copy. E2E left to CI.

## A rate printed with "USD" is read

**Status: merged (#57).** 21 December 2026. Found while filming
the rate con how-to: a rate con whose total said "$1,650.00 USD" was refused
as "No rate on it." Claude read the total right; parseMoneyToCents
(src/domain/load.ts) only took digits, "$" and commas. It now takes a US
dollar marker before or after the figure ("USD", "US$"). Any other currency
("CAD 1,650.00", "C$1,650") is still left unread, so it is never booked as
dollars. The same function reads every money field, so "1650 USD" typed by
hand is read too.

- Tests: tests/domain/load.test.ts (dollars marked, other currencies refused).
  Typecheck, lint, unit and action (806) and RLS (642) pass locally; e2e left
  to CI.
- Open question: a rate con in Canadian dollars still says "No rate on it.",
  which is true of US dollars but does not say why. Whether to say "This rate
  is in CAD" is the owner's call.
## The 45-second explainer video

**Status: on the home page (#55), the owner's go-ahead.** 21 December 2026.
The owner asked for a 45-second video on what a 5–50 truck carrier gets from
TruckMates, not a tour of every function.

- **The story** (docs/video/explainer-45s.md): the job lives in four places
  (email, whiteboard, spreadsheet, the driver's phone); then book, dispatch,
  deliver, invoice, pay, each as a benefit over a real screen; then "The whole
  job, in one place." True claims only: no numbers, testimonials or price.
- **All code, nothing edited by hand.** Words in scripts/video/script.json;
  the seven scenes in src/ui/video/Explainer.tsx, built from the kit and the
  site's frames and drawn as a function of time; filmed frame by frame with
  Playwright and ffmpeg (scripts/video/render.mjs). Shown only on the
  dev-only /design-preview/video.
- **Voice: Kokoro af_heart**, run on the Mac (the owner's choice of 15
  December). Each scene is timed by its line, and clicks land on the words
  that name them. Music is generated from sine waves (scripts/video/music.py):
  nothing to license. Sound normalised to −16 LUFS, stereo.
- **Output:** out/video/truckmates-45s.mp4, 1920×1080, 30 fps, 45.0 s. Not
  in git (out/ is ignored); remake it with the three commands in the doc.
- **The look was redone the same day.** The owner called the first look
  (warm paper, small capitals, tilted cards) generic AI design. The new one
  comes from Alvys, Rose Rocket, Motive and Samsara's own videos
  (docs/video/market-study.md): a flat blue field, the app's light theme in a
  browser window, one white headline, dim-and-bring-forward for details, and
  real footage (four free Pexels clips, credited in the doc) in the opening
  and the delivery.

### Worth knowing

- Kokoro needs Python 3.12 (its text tools do not build on 3.14). Its
  environment lives in ~/.cache/truckmates/video-venv, outside the repo, so
  lint does not walk into it. One spaCy plugin is uninstalled there because it
  breaks on current PyTorch; the doc has the setup.
- Frames were checked by eye, sound by measurement; nobody has listened yet.

- **On the home page** (21 December 2026): the hero's second button, "Watch it
  in 45 seconds", opens the film over the page with captions. The web copy
  (5 MB), still and captions in public/video are written by render.mjs at the
  end of every full render; `--site` remakes them from the last film.

### Next

- The owner asked for it on the website; the fifteen how-to videos go to a
  TruckMates YouTube channel instead, once the owner opens it.
- A 9:16 cut for social, from the same scenes, if wanted.

## A sent invoice can be built again

**Status: built, waiting to merge.** 21 December 2026. #1000 was sent this
morning with the old one-line page, and "Build it again" only showed on
drafts, so the new layout could not reach it. It now shows on any invoice
that is not void (the server refuses a void one). The charges never change
after sending; only the pages around them: a late POD, the carrier's phone
and MC filled in, a broker asking for the packet again.

## A freight invoice that looks like one

**Status: merged (#54), migration pushed.** 21 December 2026. The
owner opened #1000's packet: a name, one line and a total.

- **The invoice page is a freight bill.** Carrier name, address, phone,
  invoice email, MC and USDOT; INVOICE with number, date, terms and due date;
  Bill to (name, address, MC, email) beside Remit to (the carrier, or the
  factor it was assigned to, "Pay them only"); per load the load number, the
  customer's own load / PO number, driver, truck / trailer and loaded miles;
  every stop with shipper or consignee, address, the day it happened (or
  "Appt" and the appointment), and the PU or delivery number; the charges;
  Total due; how to pay and what is attached. It runs onto more pages instead
  of off the bottom, every page footed "Page n of m". Researched against
  factoring and freight-billing guides (Apex Capital, Bubba): brokers match
  the invoice to the rate con and BOL before paying.
- **New fields** for what it prints: Settings → Company gets Phone and
  Invoice email, a customer gets a Billing address.
- **Due date before the packet.** Send drew the packet first and set the due
  date after, so a draft that waited printed the date it was drafted with.
  Terms now fall back to the carrier's default in Settings → Invoicing, not a
  flat 30 days.
- **A rate con the AI could not read still goes in the packet** (and counts
  for Settings → Invoicing): "failed" on a rate con is about the reading, not
  the PDF. #1000's was left out.
- **"Send it yourself" says why**: no billing email on file, the customer's
  portal, or a factor with no submission email. It said "portal" for all
  three.

## The invoice follows the paperwork

**Status: merged (#53).** 21 December 2026. The owner asked how a
delivered load gets invoiced; #1000's draft said "Missing POD" with no way
out.

- **The block is worked out, not stored.** "Missing POD" was written once,
  when the worker drafted the invoice, and nothing ever cleared it: a POD that
  came in the next morning left the invoice blocked for good. Now the invoice
  list, the invoice page and Send all work it out from the paperwork on the
  load as it is, by one rule in src/domain/paperwork.ts that the worker uses
  too. A paper sent back for a retake does not count.
- **Drafts made by hand follow the same rule.** Billing's own "invoice this
  load" never checked paperwork at all; Settings → Invoicing now holds for
  every draft. A carrier who wants to send without a POD turns it off there.
- **The office can put paper on a load.** A Paperwork panel on the load page
  lists what the driver sent and the rate con, and takes a POD, BOL or rate
  con that came another way (PDF, JPEG or PNG). It goes in confirmed: the
  photo check is for a driver who can still retake it, and a "send it again"
  raised over an office upload would land on the driver's phone.
- **The packet holds photos.** It only merged PDFs, so a JPEG POD was left
  out as unreadable. A JPEG or PNG now goes in on a letter page of its own.

## Address suggestions on New load

**Status: merged (#52).** 21 December 2026. The owner asked where
the maps were; the New load form's stop address was the one address field
without suggestions.

- A new stop's address uses AddressInput with the same Photon suggestions
  as the facility form. A pick fills the address, the stop's time zone, the
  name when none is typed, and saves the dock's coordinates with the new
  facility, so it is on the map at once without waiting for the geocoder.
- AddressInput opens its list only while the field still has focus: an
  answer that arrived after somebody moved on used to open over the next
  field.

## The deadline drives everything

**Status: merged (#51); migration live.** 21 December 2026. The owner
added a deadline and nothing changed: "if deadline is changed or added, then
whole thing should do its thing based on what changed".

### What was wrong

Every screen worked out "late" for itself, from the appointment alone: the
board, Today's count and fleet words, the loads list. The deadline was shown
and then ignored, and the driver was not told when it moved.

### What changed

- src/domain/deadline.ts: one rule. A stop is due at its deadline, or its
  appointment without one, with 30 minutes' grace. loadOutlook projects when
  the truck reaches each stop: from what happened (departed/arrived) or the
  first appointment, legs between geocoded docks × 1.2 scaled to the load's
  miles (shared evenly when docks are not on the map), 550 miles a day,
  2 hours a dock, waiting for appointments, never in the past. It stops
  projecting at a leg it cannot measure.
- Load page and quick view: a stop says "Late · due …" or "Misses its
  deadline · gets there about …" in orange.
- Board: orange "late" or "misses deadline Dec 23 12:00"; the truck stays
  busy until the later of the deadline and the projected arrival.
- Today: running-late count and fleet "3 h late" count from the deadline.
- Loads list: the next stop's Late chip uses the deadline.
- Driver: the stop.rescheduled trigger fires on appt_end too, and the
  notification says the deadline ("by 12:00 on Dec 23").

## A deadline on every stop

**Status: merged (#50).** 21 December 2026. The owner: "where do
I add the deadline if it doesn't read it from the document", and it should be
there when the load is made, not only when editing.

- Each stop has a Deadline beside its Appointment, on the New load form and
  in the load page's stop editor. It is the stop's appt_end (no migration).
  Either can be left empty; a deadline before the appointment is refused in
  words.
- Words: "Dec 22, 08:00–17:00", "By Dec 22, 17:00" for a deadline alone,
  "Dec 22 · any time" for a date with no time. Driver app the same.
- A load ends at its last delivery's deadline when it has one (lastDeliveryAt
  = appt_end, else appt_start), so the board and lateness use it. A pickup
  with only a deadline still has a time.

## Delivery dates kept, and the board ends a load where it ends

**Status: merged (#49).** 20 December 2026. The owner's two loads
had no delivery dates, so Dispatch drew them to the end of the week "as if
the load goes on forever".

### What was wrong

The reader was told to drop any appointment printed without a time, and rate
cons print delivery dates that way ("Deliver: 12/22"). Every one of the 13
deliveries on the BHK reading came back null and flagged. And the board,
given no delivery time, ran the load to the last day of the week.

### What changed

- The reader returns a date with no time as YYYY-MM-DD, takes a "deliver by"
  date as the end of the window, and copies a date printed once for the
  whole load to each delivery (flagged). wholeDayWindow keeps it as
  00:00–23:59 at the dock; the load page, quick view, New load form and
  driver app say "Dec 22 · any time".
- Board: a load with no delivery time ends at its pickup plus a day per 550
  miles (estimatedDeliveryAt), titled "no delivery date". One whose estimate
  has passed and is still not delivered stays on the board up to today.
- Not done: loads already saved keep their missing dates; add them on the
  load's stops.

## A rate by the mile, and the stop editor where the stop is

**Status: merged (#48).** 20 December 2026. The owner typed $2.80 a mile for a
2,201-mile load and it was saved as $2.80 for the whole load; and Edit on the
first of fourteen stops opened its form under the last stop, off the screen,
so the page looked frozen.

- New load: "The rate is" — for the whole load, or per mile. Per mile needs
  the total miles; the form shows the sum as it is typed
  ("2,201 mi × $2.80 = $6,162.80"). The linehaul is saved in whole cents with
  the description "2,201 mi at $2.80" (perMileCents, perMileWords in
  src/domain/load.ts).
- The load's Money panel: the linehaul can be switched between whole load and
  per mile × the load's miles, and opens as it was typed.
- Stops: Edit and Record arrival open right under their stop.
- Not done: changing a load's miles does not redo a per-mile linehaul by
  itself; edit the linehaul in Money after changing the miles.

## Dispatch sees every load waiting for a driver

**Status: merged (#47).** 20 December 2026. The owner booked a
load (pickup Dec 18, no delivery times) and could not find it on Dispatch:
Loads said "Needs a driver 1", Dispatch said "Every load has a driver".

### What was wrong

The board only took loads with a date inside the week on screen, and built
"Needs a driver" from those. A pickup already passed, with no delivery time,
fell outside every week. The same rule showed truck 117 as "Available" all
week while it was on dispatched load #1000, picked up on the 18th.

### What changed

- `needsADriver` (src/domain/dispatch.ts): booked and no driver, whatever the
  dates, the same rule as the Loads tab.
- `stillRunningInto`: a booked, dispatched or in-transit load begun before
  the week and not known to have finished before it stays on its truck,
  across the week (marked late when it is dispatched and its pickup passed).

## The form takes what the reader found, and any number of stops

**Status: merged (#46, with #45; its migration live).** 20 December 2026. The owner, on a refused reading with
thirteen deliveries listed above the form: the form still demanded a pickup
and a delivery from scratch, and typing several deliveries meant one at a
time, save, and back.

### What changed

- **Stops are a list** on New load (`app/(office)/loads/new/type-it-in.tsx`):
  each stop a row with Edit and Remove, pickups always on top, and one editor
  under the list. "Add delivery" puts the stop on the list and leaves the
  editor empty and ready for the next; nothing is saved until the load is.
  A stop typed in but not added yet still goes with the load.
- **A refused reading fills the form** (`formFromReading` in
  `src/server/services/rate-con.ts`): every stop it found, matched to a saved
  place or as a new place with the name, address and time zone off the
  document; the broker as a new customer when it is not one yet; the rate
  when the money passed its check. The stops are no longer shown twice.
- `typeInLoad` takes `stops: [...]` instead of one pickup and one delivery;
  booking needs a customer, a rate, a pickup, a delivery, and a place for
  every stop. The same new place twice on one load is made once.

## Pickups on top by themselves

**Status: merged (#45); migration live.** 20 December 2026. The owner, on a BHK
load with its pickup thirteenth of fourteen stops: "when it's pick up, it
should automatically be on the top of the list", not moved there with Up.

### What was wrong

Fix 4 (#40) only placed a newly added pickup in front of the deliveries and
offered Up and Down for everything else. A load whose stops came off a rate
con in the printed order kept its pickup near the bottom.

### What changed

- **Always pickups, then deliveries** (`pickupsFirst` in
  `src/domain/stop-order.ts`), enforced in `saveStop` on every add and every
  edit (changing a stop from delivery to pickup moves it up) and on removal.
  Every way a stop is made goes through `saveStop`: the stop form, a typed-in
  load, a confirmed reading and "use the stops it read".
- **Up and Down** only reorder pickups among pickups and deliveries among
  deliveries; the button that would cross over is disabled.
- **Migration `20261220000400_pickups_first.sql`** puts existing loads in
  order once, keeping the order within each kind. Delivered and cancelled
  loads are left as history. On the live site that is one load (the BHK one);
  one delivered load is out of order and stays so.

## Maps: placing a dock, and where the trucks are

**Status: merged (#36), 20 December 2026.** Built 15 December 2026,
at the owner's request: "easier to find or choose addresses" and "show where
the driver is, from the driver app's GPS".

### Decided by the owner (15 December 2026)

- **The basemap is OpenFreeMap**: free, no key or account, OpenStreetMap data,
  commercial use allowed. It replaces the plan's Protomaps file on R2
  (docs/spec/architecture.md), which nobody had set up; a self-hosted file
  stays possible later without touching the screens.
- **Address suggestions come from Photon** (komoot's free OpenStreetMap
  search, no key), called from the browser, so what is typed never passes
  through TruckMates. Only the typed text is sent.
- **The truck map is a view on Dispatch**, beside the week board.

### What was built

- **Two kit components** (src/ui): `MapView` (MapLibre GL 5, light and dark
  basemaps following the theme, labelled dots or one draggable pin) and
  `AddressInput` (an Input that suggests as it is typed). Added with the
  owner's go-ahead on the three choices above; both use tokens only.
- **Facilities.** The address field suggests places. Picking one fills the
  name if it is empty, sets the dock's time zone from the state on a new
  facility, and saves the coordinates with it, marked placed by hand, so the
  Census geocoder never goes looking for it. Costco Woodstock, which the
  Census cannot find, is found by name. The facility page shows the dock on a
  map; dragging the pin moves it, and a facility nobody could place takes a
  click where the gate is (`placeFacilityPin`, already built in phase 2, now
  has a screen).
- **Dispatch → Map.** Every active truck where its driver's phone last put it
  (`fleetMap`): the driver on the load it is running, or the owner-operator
  when it is parked, the same rule the board uses for "seen 4 minutes ago".
  Positions older than two hours are drawn faded. The list beside the map
  names the trucks with no location yet, and a truck on a load whose phone has
  gone quiet says "No recent location" in orange. Clicking a truck on a load
  opens the load's quick view. The page refreshes itself every minute while
  it is showing.

### Tests

- tests/domain/address.test.ts: search results to addresses (state names to
  codes, cities and other countries skipped, repeats dropped).
- tests/rls/facility-place.test.ts: a picked place is saved, kept on later
  edits, replaced by a new pick, and dropped when the address is retyped.
- tests/rls/fleet-map.test.ts: whose phone speaks for a truck, fresh and old
  positions, unplaced trucks, and no other carrier's phones.
- tests/e2e/maps.spec.ts: pick a suggestion, the facility is placed at once;
  Dispatch switches between the board and the map. Both outside services are
  answered from fixtures, so the test needs neither to be up.

### Worth knowing

- **Tiles are slow from Uzbekistan** (about 13 seconds for one tile when this
  was built); from the US they come from a nearby cache. The map draws in the
  background and nothing waits on it.
- **MapLibre 6 was tried first and dropped.** It ships its worker as a separate
  file the bundler does not serve; version 5 carries it inside and needs
  nothing extra. Pinned at 5.24.1 because 5.24.2 is younger than pnpm's
  minimum release age, and that rule was kept rather than excepted.
- **The map needs the driver app.** Positions come from the Android app (all
  day, screen off) or the web app while it is open. A truck whose driver has
  not opened either shows as "No location yet".

### Next

- Merge after CI. Then the explainer and how-to videos with Kokoro voices
  (owner's choice, 15 December 2026).
## The office can see when the worker is paused

**Status: merged (#44); migration live.** 20 December 2026, fix 6 of the seven from
the owner's walkthrough ("the AI worker").

### What was wrong

The worker ran on the owner's Mac (`pnpm worker:live`). When the Mac slept,
nothing automatic happened (reading documents, invoices, pay weeks, the
digest), and the only sign was a document stuck at "Reading it now".

### What changed

- **A heartbeat.** Migration `20261220000300_worker_heartbeat.sql`: one row,
  `worker_heartbeat.seen_at`. The worker stamps it every minute while taking
  jobs (`worker/heartbeat.ts`). Signed-in people may read it, nobody but the
  worker may write it. Not a tenant table: one timestamp, the same for all.
- **A banner on every office screen** when the stamp is over three minutes
  old: "Automatic steps are paused. Nothing has run by itself for 2 hours…
  Loads can still be typed in." (`src/domain/worker-status.ts`, the office
  layout). A failed read counts as running, so a hiccup does not cry wolf.
- **New load stops waiting** on a document as soon as the worker is known to
  be paused, instead of after 45 seconds.
- **The server.** `scripts/worker-server.sh` already set up a box; it now
  restarts the worker when run again (that is how to update it), never stops
  to ask about pnpm, and says to use the session pooler (5432) for
  `DATABASE_URL`, not 6543, which the job runner cannot use. Tried in a clean
  Ubuntu 24.04 container: installs, and the worker starts as its own user
  (stopping only because the secrets file was empty).
- **docs/ops.md**: the owner's steps, Hetzner account to running worker.

### Still the owner's

- Rent the server and follow docs/ops.md. Until then the banner is honest:
  it shows whenever the Mac's worker is not running.
- Push the migration to the live database after merging.

## A document that is not a rate con is read once

**Status: merged (#43).** 20 December 2026, fix 7 of the seven from
the owner's walkthrough (AI cost).

### What was wrong

Every refused document was read twice: once on claude-haiku-5-5, then again on
claude-sonnet-5-5, which costs twenty times as much per token. On the live site
all seven refused documents failed for the same reason, "no pickup and no
rate": they were not rate cons. The second reading never found a rate that was
not printed, and it was most of the $0.26 spent.

### What changed

- `worthReadingAgain` in `src/domain/rate-con.ts`: a failed reading is retried
  only when something it read is wrong (lines that do not add up, a bad state
  or time, an odd mileage). When the only complaints are things the document
  lacks, and those include the rate or every stop, it is not retried.
- A missing pickup on a document that has a delivery and a rate is still
  retried: that looks like a stop read as the wrong kind.
- The pipeline (`worker/ai/pipeline.ts`) stops after the first reading in that
  case; the office sees the same sentence as before ("No pickup and no rate on
  it."), and the load can be typed in.
- The architecture spec and the reader's comment say so.

### Next

- Fix 6: the worker on an always-on server, and a notice when it is paused.

## A load typed in whole, never waiting on the reader

**Status: merged (#42).** 20 December 2026, fix 5 of the seven from
the owner's walkthrough ("when AI was not working I was stuck with no way to
add loads manually").

### What was wrong

- The form on New load made an empty draft: customer, reference, miles. Stops
  and the rate went on afterwards, one at a time, on the load, and every stop
  needed a place already saved on the Facilities screen. With the reader down,
  typing a rate con in took four screens and felt like no way at all.
- While a document was being read the screen said "Reading it now" and offered
  nothing else for 45 seconds, until it decided the reader was down.

### What changed

- **One form, first on the page** (`app/(office)/loads/new/type-it-in.tsx`):
  customer, rate, their load number, miles, the pickup and the delivery (place,
  appointment, their reference), notes. A new customer or a new place is typed
  in right there ("A new customer…", "A new place…") and kept for next time.
- **Save as booked** (the primary button) books it in one go; the fields a
  booking needs are checked first and named one by one. **Save as draft** asks
  for nothing. More stops and extra charges go on the load, as before.
- `createTypedLoad` (`src/server/services/typed-load.ts`) makes the customer,
  places, load, stops and linehaul charge through the same services as
  everything else, then books it with the usual rule. Nothing in it touches
  the reader or the worker.
- The rate con drop is below the form ("Or drop a rate con"). While a document
  is being read, **Type it in instead** opens the form with the file attached.
- A refused reading still fills in the reference and miles, and the file still
  goes on the load.

### Also fixed: scheduled jobs skipped carriers past the first thousand

- The database API returns at most 1,000 rows and says nothing when it stops.
  Closing the week, overdue invoices, compliance and maintenance checks, the
  weekly digest and the quarter each read "every carrier" in one request, so
  carrier 1,001 onwards never got any of them. Found when the local test
  database reached 1,300 carriers and the pay test stopped passing. Each job now
  reads carriers in pages (`worker/every-row.ts`); a week the office asks for
  reads only that carrier. Not a problem on the live site yet.

### Tests

- `tests/e2e/typing-a-load-in.spec.ts`: booking asks for what is missing; a
  load typed in with a new customer and two new places is booked, with its
  stops and rate; the new customer and places are in the lists next time.
- `tests/domain/every-row.test.ts`: past the cap, a short page, an exact page,
  an error.
- `rate-con.spec.ts` and `editing-in-place.spec.ts` use Save as draft where
  they used Create load.

## Archived means gone everywhere; Restore, and Delete for what was never used

**Status: merged (#41); migration 20261220000200 live 20 December 2026.** Fix 3 of the seven from
the owner's walkthrough.

### What was wrong

- Archiving a driver took them off the Fleet list and nothing else: they could
  still sign in, and archiving somebody on a load still going left that load
  with a driver nobody could see or pick.
- Trucks and trailers had no Archive button at all, nothing archived could be
  brought back, and a record typed in by mistake could not be got rid of.
- The Archive buttons ignored a refusal: a failed archive simply did nothing.

### What changed

- **Sign-in follows the driver.** Archiving a driver switches off the sign-in
  linked to them, in the same transaction; restoring switches it back on
  (trigger in migration 20261220000200). The one driver already archived on the
  live site is switched off by the same migration.
- **Not while a load is going.** A driver, truck or trailer on a load that is
  not delivered or cancelled cannot be archived, nor a customer with such a
  load; the message names the loads (`src/server/services/archive.ts`).
- **One Archive button** (`app/(office)/_archive/archive-button.tsx`) on
  drivers, customers, and now trucks and trailers. It asks first and, when
  refused, says why instead of doing nothing.
- **Archived lists with Restore** at the bottom of Drivers, Trucks and
  trailers, and Customers, shown only once something is archived.
- **Delete, owner only, for a record nothing points at.** This changes CLAUDE.md
  rule 2 for master data, at the owner's request (20 December 2026): anything
  with history (loads, pay, costs, fuel, invoices, payments, a sign-in) still
  can only be archived. `tm_delete_unused(kind, id)` is SECURITY DEFINER because
  the tables grant no DELETE to anybody; it takes no company id, checks that the
  caller is the record's company's owner, refuses anything referenced, and
  writes `<kind>.deleted` to the audit log. It asks once more in words.
- The pickers and boards already left archived records out; the names stay on
  old loads, which is the history being kept.

### Tests

- `tests/rls/archive.test.ts`: sign-in off and back on; refused on a load
  still going, with its number; listing and restoring; delete for the owner
  only, never with history, never another carrier's, four kinds only.
- `tests/e2e/archiving.spec.ts`: a truck archived, found, restored, archived
  again and deleted.
- `function-grants.test.ts` lists `tm_delete_unused`.

## Everything that can be added can be changed; stops in driving order

**Status: merged (#40); migration 20261220000100 live 20 December 2026.** Fixes 2 and 4 of the
seven from the owner's walkthrough (they share the stops panel, so they ship
together).

### What was wrong

- Charges, stops, contacts, licence and card records and costs had Add and
  Remove and nothing else; costs could not even be removed from the screen.
  Changing a charge's amount added a second line, and the load's profit counted
  both. The services could already update a record; the screens never asked.
- A new stop always went on the end, so a pickup typed in after a rate con was
  read with only its deliveries sat under all of them, and no stop could move.

### What changed

- Charges, stops, contacts and paperwork: each row has Edit, which puts it back
  in the panel's own form; saving replaces it ("Save changes", with Cancel).
- Costs: each row has Edit (`/costs?edit=<id>`), which opens the same form as
  "Change a cost" with Save changes, Cancel and Remove. A cost already on a
  settlement has no Edit: the correction goes on the next one (rule 3). A
  receipt read into a cost stays attached when it is corrected by hand.
- Paperwork keeps its scan when edited; replacing the scan is remove and add.
- Stops: Up and Down on every stop, and a new pickup goes in front of the
  deliveries, a new delivery last (`src/domain/stop-order.ts`). Removing a stop
  closes the gap. Editing a stop keeps its place and its appointment window.
- `tm_order_stops` (migration 20261220000100): renumbers a load's stops in one
  transaction, since (load, seq) is unique. SECURITY INVOKER; it refuses a list
  that is not exactly the load's stops, which is also what another carrier's
  load looks like through RLS.
- Check calls stay add and remove: each is a timestamped note, and a wrong one
  is replaced, not rewritten.
- The two driver browser tests that waited on one page load now reload the
  office list until the load moves; they failed by timing on the #39 run.

### Tests

- `tests/domain/stop-order.test.ts`, `tests/rls/stop-order.test.ts` (own
  carrier orders; a short or doubled list, another carrier and a driver cannot).
- `tests/e2e/changing-records.spec.ts`: a charge changed stays one line and the
  rate is the new sum; a later pickup lands before the delivery, a stop moves
  and is edited; a contact, a cost (and its removal) and paperwork are changed.
- `function-grants.test.ts` lists `tm_order_stops`.

## Sign-up, email links and invitations

**Status: merged (#39).** 20 December 2026, the first of seven
fixes from the owner's walkthrough (the other six: editing, archive, stop
order, typing a load in, the worker, AI cost).

### What was wrong

- Nothing turned an email link into a session. A confirmation link landed on
  the home page with its code unused, so the person was still signed out. One
  live sign-up on 17 December never got past this.
- Sign-up ignored where the person came from. An invitation's "Create an
  account" button opened /signup?next=/join/…, and sign-up sent them to carrier
  setup instead, so invited people started carriers of their own.
- The password reset link relied on the browser picking the code up itself,
  which only works in the browser that asked for it.

### What changed

- `app/auth/confirm/route.ts`: every email link lands here. It accepts
  Supabase's default `?code=` and the `?token_hash=&type=` form, signs the
  person in and sends them to `next`. A code opened in another browser (sign
  up on a laptop, open the email on a phone) goes to sign-in with "Email
  confirmed", destination kept; a used or expired link says so; a reset link
  that fails goes back to Forgot password for a new one.
- Sign-up keeps `next`. It sends the confirmation email back through
  /auth/confirm to that place, and when coming from an invitation it explains
  the invitation instead of warning people off, then returns them to accept it.
- Sign-in says what an email link left behind, and on an invitation offers
  "No account yet? Create one" with the invitation kept.
- `src/domain/next-path.ts`: one check for "a path on this site", now also
  refusing `/\…`, which browsers treat as another site.
- The proxy sends a signed-in person at /login or /signup to `next` (the same
  change as #38, so the two merge cleanly).

### Needs the owner, in the Supabase dashboard (Authentication → URL
configuration)

- Site URL: `https://www.truckmates-logistic.com`.
- Redirect URLs: add `https://www.truckmates-logistic.com/auth/confirm`.
  Without it Supabase ignores the link's destination and uses the Site URL.

### Tests

- `tests/domain/next-path.test.ts`.
- `tests/e2e/email-links.spec.ts`: a real link signs in and keeps `next`; the
  same link twice says expired; another browser's code says confirmed and keeps
  the invitation; an expired reset link goes back for a new one; `//evil`
  never leaves the site.
- `tests/e2e/signup-and-team.spec.ts`: the dispatcher now opens the invitation,
  creates the account from there and lands back on it.

## Drivers on the website

**Status: merged (#38).** 15–20 December 2026, after the owner
asked that a driver signing in on the website see the website, not the phone
app's screens.

### What the owner decided

- Website everywhere: anybody signing in at truckmates-logistic.com gets the
  website's layout, on a computer or a phone browser. Only the installed
  TruckMates Driver app keeps the phone screens (it opens /d itself).
- A driver's menu is Today, Loads, Pay and Settings.

### What changed

- `src/ui/navigation.ts`: a driver menu (`MENU_BY_ROLE.driver`), with Driver
  pay called Pay. AppShell, Sidebar and MobileNav take any role.
- Routing: the office layout draws the frame for a driver too; `requireSection`
  answers "not found" to a driver instead of sending them to /d, so every
  office screen stays closed to them. The four pages in their menu check
  `driverOnPage()` first and render a driver version. Search is closed to
  drivers. The home page sends everyone to /today.
- The app stays the app: its pages send a signed-out phone to
  `/login?next=/d...`, its sign-out returns there, and the proxy honours `next`
  for somebody already signed in.
- Pages (`app/(office)/_driver` and a `driver-*.tsx` beside each page):
  - Today: the load they are on with its stops and its one next step ("I've
    arrived", then "Loaded and leaving"), the loads after it, and what is
    waiting on them (a photo to retake, a delivered load with no POD, a card
    running out).
  - Loads: their own loads, ahead and delivered; a load page with stops, the
    papers on it and a form to send more. Never a rate, a customer or the rate
    confirmation.
  - Pay: their settlements; a settlement page with its lines, "Question this"
    and the statement.
  - Settings: who they are, their licence and medical card with a way to send a
    renewal, light or dark, sign out.
- `src/server/services/driver-web.ts` and `src/server/actions/driver-web.ts`:
  the website writes the same driver facts the phone does, so the worker and
  the office cannot tell the two apart. A paper is joined into one PDF in the
  browser by the app's own code, uploaded to the same folder, and recorded as
  the same `document_captured` fact. A stop can only be given its next step.
  Facts the worker has not applied yet are shown as done, as the phone does.
- Fixed in passing: the app's sync refused a renewal photo (it has no load),
  and refusing it refused the whole outbox — arrivals queued behind it
  included. `loadId` may now be null for a photograph and nothing else.

### Tests

- `tests/rls/driver-web.test.ts` (7): an arrival shows at once, only the next
  step is taken, a colleague's load is refused, a paper is the phone's fact,
  the rate confirmation is never listed, a renewal with no load is taken.
- `tests/e2e/driver-website.spec.ts`: sign in, the four-section menu, arrive,
  open the load, send two photos as a BOL, Settings, and four office pages
  that show "not found". The three phone tests now open /d after accepting
  the invitation, since accepting lands on the website.
- Ran locally against a build pointed at the local database: the new test and
  the three phone tests pass. `driver-paperwork` failed once with the capture
  screen opening on BOL before the worker had applied the arrival, and passed
  on the rerun; that timing is older than this change.

### Open

- A blocked office page shows the not-found page with status 200, because the
  office shell streams behind a loading screen. True for every role; not
  changed here.
- The driver's website pages have no visual baselines; the approved ones are
  unchanged.

## A driver invited from Settings, and the loop it caused

**Status: merged (#37); the migration went on the live database on 20 December 2026, and linked Ibrohim Raxmatov at TruckDrive to a new driver record.**
15 December 2026, after the owner tried it with a second account. Until
20261215000100 is pushed, the stuck account still sees "Not set up yet".

### What happened

Somebody signed up on /signup, which starts a new carrier, so it asked for a
company name and DOT number. The carrier then invited that account from
Settings → Users and roles with the role Driver. That invitation names no
driver record (only invites sent from Fleet do), so accepting it gave the
person a driver membership with no driver behind it. Signing in then went
round in a circle: Today sends a driver to /d, /d sent anyone without a driver
record back to /login, and /login sends a signed-in person to Today. The page
and the app kept reloading.

### What changed

- `tm_accept_invitation` (migration 20261215000100): accepting a driver
  invitation that names no driver keeps the driver the account is already
  linked to at that company, or makes one named after the person, links the
  invitation to it, and writes `driver.created` to the audit log. Fleet invites
  are unchanged.
- The same migration repairs every account already in this state, once: on
  production that is Ibrohim Raxmatov at TruckDrive, who appears under Fleet →
  Drivers after the deploy. The office should fill in his pay rule there.
- The driver app no longer sends an unlinked account to /login: it shows "Not
  set up yet" with a sign-out button and says to ask the office for an invite
  from Fleet.
- Sign-up and company setup both say, at the top, that a driver or office
  person at a carrier that already uses TruckMates should not fill them in but
  open their invitation instead.
- `tests/rls/driver-invite.test.ts` (3); the test fixture now invites its
  driver from a driver record, as Fleet does.

### Open

- An office person who signed up by mistake still owns an empty carrier of
  their own. Nothing stops that yet beyond the new line on the page.

## The driver app, as a real Android app

**Status: it builds, and installs from a file.** Started 13 December 2026,
after the owner asked why the driver app cannot track a truck the way Life360
tracks a phone.

### Why this exists

Because the honest answer to that question is that it cannot, and never will
as a web page. A page may read its position only while it is visible — the
specification says a hidden page waits until it is shown again, the service
worker (the one part that keeps running) has no access to geolocation at all,
and the W3C request to change that has been open for years with nothing
shipped. A driver's phone spends the day face-down in a cradle. So the web
version cannot know where a truck is, cannot notice it arriving at a dock, and
cannot save anybody from typing that in.

That is a limit of what a web page is allowed to do, not a thing to engineer
around.

### What was built

Capacitor, not a rewrite. The same screens, the same offline store, the same
outbox and sync, loaded into a native shell that can keep a location service
running with the screen off. A driver who never installs it keeps the web
version exactly as it is — one codebase, two ways of delivering it.

- `capacitor.config.ts` is the whole configuration; `scripts/apk.sh` is the
  whole build. `pnpm apk` makes the file; `pnpm apk:install` puts it on a
  plugged-in phone.
- `server.url` rather than bundled files, because the driver app is served by
  Next.js and that is where its session lives. The service worker installs
  inside the shell, so what worked offline before works offline here.
- The address is baked in at build time from `CAP_SERVER_URL`, so a build made
  for a laptop cannot be mistaken for one made for production. The default
  reaches the laptop through `adb reverse`, and localhost counts as a secure
  origin, so the service worker behaves exactly as it will in production.
- `android/` is committed. It is generated, but it is where Android settings
  live and regenerating them from memory is how they get lost.

### Arriving without anybody saying so

The point of the native app, finished. A phone that reports where it is, and
a stop that closes itself when the truck stands at the dock.

- **`api/driver/position`**, its own endpoint rather than part of the outbox
  sync. The two have nothing in common but the phone: the outbox is a handful
  of taps that must all arrive and must not arrive twice, this is a drip of
  readings where losing one costs nothing. Sharing a request would mean a
  failed position holding up a POD.
- **`src/driver/position.ts`** collects them. In the installed Android app
  from Android's own location service, which keeps going with the screen off;
  in a browser from the page, which may only read a position while it is
  visible. The browser half is partial and says so — still worth having,
  because a driver at a dock has the app open to photograph paperwork.
- **The geofence closes the stop**, and the fact it writes is the one a thumb
  writes. Same row in driver_facts, same event, so detention, in transit and
  the board work afterwards without knowing which it was. The only difference
  is a note on the row saying what noticed it, for whoever later asks why the
  time is what it is.
- **Dispatch says when**, not just where: "Marcus Hill · seen 14 minutes ago".
  A position with no age on it is not an answer to "where is it".

### What stops it being wrong

Two numbers, and they are the whole design. Two radii rather than one, because
a truck parked at the edge of a yard sits on any single boundary and GPS
jitter alone would have it arriving and leaving every few minutes. And a
dwell, because passing a Costco at sixty puts you inside 250 metres for about
twenty seconds — that gap is the difference between "went there" and "drove
past", and a single distance check cannot see it.

Eighteen tests on the maths with no database, including a track sent out of
order by a phone that had no signal. Ten against the real thing: a real track,
a real session, through RLS, closing a real stop.

### What it does not do

1. **Decide anything about money.** Detention is still a suggestion, as it
   was. This only records when the wheels stopped.
2. **Work with the app shut, in a browser.** No web page may; that is what the
   Android app is for, and why an iPhone driver is still tapping until there
   is an App Store build or an ELD feeding the same table.
3. **Come from the truck.** `driver_positions.source` is `'app'` today and
   `'eld'` from 9b. The office never has to care which spoke, which is the
   reason the column exists before the second source does.

### Two things worth knowing next time

1. **Capacitor 9 will not compile below SDK 37**, and that platform is
   published as `android-37.2` on the beta channel rather than as a bare 37 on
   stable. The first build failed on exactly this. `android/variables.gradle`
   now says so where somebody will read it.
2. **The location plugin asks for a foreground service with a visible
   notification**, not the background-location permission. That is the pattern
   Google prefers, and it skips the written justification and review video
   that the other one needs at publishing time. One hurdle removed before
   meeting it.

### What it does not do yet

1. **Report its position.** This is the shell only. The location work is the
   next piece and the reason for all of it.
2. **Push notifications.** An Android app cannot use web push; the alternative
   is Firebase Cloud Messaging, which CLAUDE.md rule 5 bans by name. FCM is
   free and is the only route on Android, so the ban may have been written
   against a bigger thing than this — but it is explicit, so it is the owner's
   call and the app ships without notifications until it is made.
3. **iPhone.** Installing from a file is not realistic on iOS. It needs a Mac
   with Xcode and re-signing every seven days, or a paid Apple account and
   TestFlight. iPhone drivers stay on the web version, with the limits above.
4. **An icon of its own.** It wears Capacitor's default.

### Two decisions this reverses

`docs/spec/spec.md` says the driver app is a PWA, and that app store listings
happen "only if customers ask". The owner reversed both on 13 December 2026.
The PWA is still there and still the default way in; the native app is the
second route, for the carriers who want their trucks tracked.

## Clocks that name their zone

**Status: done and seen in the browser.** The oldest open question in
`docs/progress.md` — "dispatch shows appointment times in the server's zone
rather than the dock's" — closed on 13 December 2026, and it turned out to be
four places rather than one.

### What was wrong

`new Intl.DateTimeFormat('en-US', { hour: '2-digit' })` does not fail, does
not warn, and renders in whatever zone the machine is set to. On a laptop in
the carrier's own state it looks right; on Vercel it is UTC. Four screens did
it: the dispatch board's pickup time, the Pickup column in the loads list, and
the two event times on a load's page. On dispatch it was worse than a wrong
number, because the day columns beside it were already being worked out in the
carrier's zone — so the time and the column it sat in disagreed, on the one
screen where somebody decides whether a truck can make an appointment.

`src/domain/time.ts` had existed since phase 3 for exactly this, and the load
page's stops already used it. The four that did not were the ones nobody had
had to think about.

### What is there

1. **`apptWords(instant, dockZone, officeZone)`** — the appointment in the
   clock on the wall of the dock, and whose clock it is whenever that is not
   the office's: "Tue 08:00" at home, "Tue 08:00 MDT" when the dock is in
   Denver and the office is in Memphis.

   The marker is decided by rendering both clocks and comparing what they
   read, not by comparing the names of the zones. Two names for one zone
   (`America/New_York`, `US/Eastern`) read the same and get no marker; two
   zones that agree today because one has not yet changed for daylight saving
   also read the same, and a marker then would be noise. The question is
   "would this mislead them", and the honest way to answer it is to render
   both and look.

   A zone the database should never have held falls back to the office's
   rather than throwing, because one bad string in one facility row should not
   take the dispatch board down.

2. **Events read in the carrier's own clock.** A check call and a timeline
   entry are things that happened, not appointments, so they are the office's
   business and read in the office's zone.

3. **A test that catches the fifth one.**
   `tests/actions/clocks-name-their-zone.test.ts` scans `app/` and `src/` for
   every `Intl.DateTimeFormat` and fails on any that does not name a zone.
   There are no exceptions: a formatter that only renders a date still names
   one, usually `'UTC'`, because "which day is 2026-12-14T00:00:00Z" is also a
   question with a wrong answer. Four occurrences of one mistake is not four
   mistakes, it is one easy mistake — so the guard is the fix, and the four
   edits are the cleanup.

### Two things the demo carrier was getting wrong

Found while trying to see the change work, and both of them the same bug one
layer down. The demo could not show a dock in another zone because it did not
believe it had any.

1. **Every facility was on Central time**, including Atlanta and Denver,
   because the seed never set a zone and the column defaults to
   `America/Chicago`. Nine of the ten being genuinely Central is what made it
   look right.
2. **Every appointment was 08:00 UTC**, which is 03:00 in Memphis — so the
   demo showed a fleet collecting freight in the middle of the night. The seed
   had the same bug the app had, and now uses `instantFromWallClock` the way a
   dispatcher's form does.

The demo carrier now runs across three zones, which is the ordinary day of a
US carrier and the thing the owner asked to be able to see.

### What has actually been proven on localhost

- The loads list shows `Oct 5, 08:00 MDT` for a Denver pickup and
  `Oct 3, 08:00` for a Houston one — the same 08:00 at each dock, marked only
  where the office's clock would disagree.
- A check call recorded at 21:30 UTC reads `Oct 5, 16:30` to a Memphis office.
- Every `Intl.DateTimeFormat` in `app/` and `src/` names a zone: zero
  exceptions, enforced by a test.
- 652 domain and action tests, 575 RLS tests, the end-to-end suite and the
  four visual baselines all pass.

## Phase 8b — The pre-launch pass

**Status: the half that needs no accounts is done and proven on localhost.**
Phase 8 item 11: "rerun every RLS test, review every SECURITY INVOKER
function, rate-limit auth and uploads, confirm daily database backups, Sentry
alerts on, a spend limit on every paid account." The owner said on 10 December
2026 to start it while the Paddle account waits.

The other half of 8b — Paddle itself — is still waiting on a sandbox account.

### What this pass found

1. **Rule 1 was holding, and now it is held by a test.** Every function in the
   database was read, with its grants. The three that take a `company_id`
   (`tm_next_settlement_number`, `tm_record_ai_cost`, `tm_reserve_ai_document`)
   are service-role only. The SECURITY DEFINER functions a browser can call all
   derive the carrier from the session, and `tm_create_company_with_owner`
   refuses when `auth_user_id()` is null. That was true by care; it is now true
   by `tests/rls/function-grants.test.ts`, which reads `pg_proc` rather than
   anybody's memory.
2. **Every trigger function, and the helper that writes the RLS policies, were
   callable over the API by anyone with a login** — since the day each was
   written. Postgres grants EXECUTE on a new function to PUBLIC by default.
   Neither was exploitable: a trigger function refuses to run outside a
   trigger, and `tm_apply_tenant_rls` is SECURITY INVOKER, so a browser's role
   cannot create a policy with it. Shut anyway, because "not exploitable today"
   is a statement about today: the day somebody makes that helper DEFINER to
   fix something in a hurry, it becomes a way for any account to rewrite tenant
   isolation. Revoking does not stop a trigger firing — Postgres checks that
   privilege when the trigger is created, not each time it runs — and the whole
   RLS suite passing afterwards exercises every one of them.
3. **The migration that shut those doors claimed to shut the next one too, and
   was wrong.** It said a function added later would start out shut. There are
   two layers of default grant on functions in `public`, not one: Postgres's
   own to PUBLIC, and Supabase's to `anon`, `authenticated` and `service_role`.
   Only the first had been revoked. The very next function written — the rate
   limiter — arrived callable by `anon` and `authenticated`, which is precisely
   what the migration before it had set out to prevent, demonstrated one
   migration later. Found by reading `pg_proc` after applying it rather than by
   reading the SQL.

   The first version of `function-grants.test.ts` did not catch it either,
   because it checked for the *shapes* of a mistake — a `company_id` argument,
   a trigger function, the policy writer — and a new INVOKER function reachable
   by `anon` is none of those shapes. It now checks the *set*: every function a
   browser can reach against a list with a reason per entry, and nothing in
   `public` reachable by `anon` at all. A migration that opens a door has to
   come and say which door and why.

4. **Two clicks arriving together billed a broker twice.**
   `create_invoice_for_load` is the only SECURITY INVOKER function a browser
   can call that writes money, so it got the closest reading, and this is what
   the reading found. It asks "is this load already on an invoice?" and
   refuses if it is — which works sequentially, and has been tested since
   phase 5. Two calls arriving together each answer that question from a
   snapshot taken before the other committed, so both find nothing and both
   carry on. The update to `number_sequences` does make them queue, but by
   then each has already decided it is the first.

   The result was two invoices for one load, each with the same charges. Both
   drafts, so nothing was wrong with the money itself — but a carrier who
   sends both has billed a broker twice, and hearing about that from the
   broker is not how any of this is meant to go. A double-click was all it
   took. Fixed by locking the load row for the length of the decision
   (`for no key update`), so the second caller waits at the first statement
   instead of the fourth and then finds the invoice the first one made. The
   test that proves it fails without the line is in
   `tests/rls/billing.test.ts`.

### What is there

1. **A rate limiter, counted in Postgres** — `rate_limit_rules` and
   `rate_limits`, with one function, `tm_rate_take(bucket)`. Not in Node
   memory, because Vercel runs many instances and recycles them, so each would
   hand out the whole allowance and then forget it. Not in Redis, which rule 5
   forbids.

   It is safe to hand to a browser because of what it does not take. No subject
   argument: the subject is `auth_user_id()`, so a session can only spend its
   own budget — had the subject been an argument, any account could have locked
   any other out, a rate limiter turned into a denial of service. No allowance
   argument either: the numbers come from a table no session can read. The
   counter table has RLS on and no policy at all, so the person being counted
   cannot clear their own count, and `tests/rls/rate-limits.test.ts` proves
   each of those by trying.

2. **Applied where the money actually leaves**: uploads (the path, and the row
   that makes the file real), outbound mail, invitations, imports, creating a
   carrier, accepting an invitation, and the driver sync endpoint. Declared
   next to each action as one option, the way `readsOnly` is, with the list of
   which action spends which allowance pinned in
   `tests/actions/wrapped.test.ts` — so adding a way to spend money without a
   ceiling fails a test rather than a bill.

   The allowances are sized from real work, with the reasoning stored in the
   row beside each number: 300 upload calls in five minutes is a whole
   fifty-truck fleet's paperwork, past what hands can do and well short of
   what a loop can; 60 emails an hour is a week of invoices for fifty trucks,
   sent twice.

3. **It fails open.** If it cannot count — database unreachable, or a bucket
   with no rule — the request goes through and Sentry is told, under a
   `limiter` tag. A limiter that shuts the product when it cannot count has
   turned one carrier's bad afternoon into everybody's, and what it guards
   against is survivable for the minutes it is broken. That makes the Sentry
   alert part of the control, which is why it is in the checklist below.

4. **`docs/owner-checklist.md`** — the pre-launch list, which is entirely
   settings in other people's dashboards: backups first (Supabase's Free plan
   takes none at all, so the first real customer must not be on it), the auth
   rate limits, the email trap, a spend limit on every account that can bill,
   the alerts worth having, and what is knowingly left open.

### Two things sign-in does not get, and why

Sign-in and sign-up never reach TruckMates' own code: the browser talks to
Supabase Auth directly. So no limiter written here can bind them, and a check
that can be skipped by not calling it is not a check.

1. **Per-IP limits are Supabase's**, set in `[auth.rate_limit]` locally and in
   the dashboard in production. The local number for sign-ins is raised to 300
   on purpose — one full run of the suite signs in about thirty times in a few
   minutes — and production keeps the default of 30 per five minutes.
2. **There is no lockout on a single account after repeated wrong passwords.**
   That wants Supabase's Password Verification Attempt auth hook, which runs a
   Postgres function on every attempt and which Supabase sells on Teams and
   above only. Not worth the plan on its own today. What is in place instead: a
   10-character minimum to be set at launch, leaked-password protection where
   it is offered, and a sign-in page that does not reveal whether an email
   exists. It is written down in the checklist rather than left to be noticed.

A third was considered and left alone: the Before User Created hook, which is
available on Pro and could cap signups in Postgres. A junk auth user costs
nothing — no carrier, no storage, no AI, until somebody onboards — and the
confirmation emails it would send are already capped by the email limit. A
global signup cap would be a real risk of refusing real customers on a good
day, to prevent something that is already bounded. Not built.

### What has actually been proven on localhost

- Every migration applies from an empty database, and the seed runs: the demo
  carrier is back with its 72 loads.
- 575 RLS tests, 643 domain and action tests, 21 end-to-end tests, the four
  visual baselines, typecheck, lint and the UI guard all pass. The end-to-end
  run matters more than usual here: it drives every limited path — the import,
  the rate con upload, signing up, inviting, accepting, and a driver's phone
  syncing — through the real limiter, and nothing legitimate trips it.
- The limiter counts, refuses, counts the refusals, keeps each bucket and each
  person apart, cannot be read, cleared or raised by the person it counts, and
  gives an anonymous caller nothing. A driver — who belongs to no company the
  auth helpers can see — is counted correctly.
- `takeToken` reads what the database actually returns, tested against the real
  database rather than a mock, because a mock would have agreed with whatever
  was written.
- Nothing in `public` is callable before sign-in.

### What 8b does not do yet

1. **Paddle.** The whole billing half of the phase: checkout, the webhook,
   `subscriptions` as the one source of plan and quota. It needs a sandbox
   account, which is the owner's to create.
2. **A byte budget per carrier.** Uploaded bytes go straight from the browser
   to Storage, so the only things in that path are the bucket's 25 MB file
   limit, its allowed types, and the policy keeping a session inside its own
   carrier's folder. A real quota wants a figure in the storage policy itself
   or a nightly job totalling each carrier's folder against their plan. Open
   question, not code.
3. **Anything about the accounts themselves.** Every item in
   `docs/owner-checklist.md` is still unticked, because the accounts do not
   exist yet. That is the agreed order: build it all on localhost first.

### Waiting on the owner

1. **A Paddle sandbox account**, for the rest of 8b.
2. **The legal entity** — the four placeholders in `app/(site)/legal.ts`. The
   terms and the privacy notice show a Draft notice until all four are filled
   in, and both need a lawyer before launch.
3. **A Hetzner server**, for 7b and Valhalla.
4. **Still open from earlier phases**: the unused `fmcsa_carriers` table, the
   basemap choice, "Navigate" opening Apple Maps, the PageHeader wrap at
   laptop width, and main-branch protection on GitHub. The appointment times
   on dispatch are no longer among them — see "Clocks that name their zone" at
   the top of this file.

## Phase 8a — Launch, minus the money

**Status: built and proven on localhost.** Maintenance, reports, the
QuickBooks exports, the public site, the trial running out, and the Monday
letter. Everything in phase 8 that does not need a Paddle account, which is
8b. The owner asked on 30 November 2026 for a demo carrier to be seeded
alongside it, "so I can see the full image of how the platform fully works".

### What is there

1. **A demo carrier.** Redline Carriers: 8 drivers, 8 trucks, 5 trailers, 10
   facilities, 8 customers and 72 loads over ten weeks, with the invoices,
   payments, settlements, fuel, costs, work orders and Today cards those loads
   would really have produced. `scripts/lib/demo-carrier.ts`, seeded from a
   fixed number sequence so it is identical every run. Sign in as
   `owner@redline.test`.
2. **Reports** (screens.md row 23): profit by load, truck, driver and lane,
   with revenue and profit a mile on each, and a CSV of whichever table is on
   screen. A group's profit a mile is the group's profit over the group's
   miles, never the average of the per-load figures — the two differ whenever
   the loads are different lengths, which is always.
3. **Maintenance** (row 16), the twentieth and last event in the catalogue:
   schedules by miles, by the calendar, or by whichever arrives first; work
   orders; and a daily `maintenance.due` rule that offers to open one.
   Finishing a work order rolls its schedule forward, moves the truck's
   odometer up to the reading the shop took, and posts the cost to expenses as
   a repair, so what a truck costs to run includes the shop. The unit page now
   shows all four things row 15 asks for.
4. **QuickBooks exports** (row 29): an IIF for QuickBooks Desktop and three
   CSVs for everyone else, from Settings → Import and export. Invoices that
   were sent, payments that were received, costs that were paid; drafts and
   voids stay out. Each kind of charge lands in its own income account.
5. **The public site**: landing, pricing, terms and privacy, built from the
   kit. The root is the landing page now; a signed-in visitor still goes
   straight to the app. The price is published and worked out for real fleet
   sizes from `src/domain/pricing.ts`, which the site, the trial banner and
   Settings → Plan all read.
6. **The trial, the grace and read-only**: a banner a week before the trial
   ends, orange in the last three days, and read-only after it. A failed
   payment gets a week of grace first. Settings → Plan is a real screen.
7. **The Monday letter**: last week in numbers and the three things waiting,
   plain text, by email to every owner, from the same Reports call the screen
   makes. `pnpm digest:preview "<carrier>"` prints it without sending it.

### Three decisions, stated rather than asked

- **Read-only stops the office, not the drivers.** A carrier whose trial runs
  out on a Wednesday still has trucks on the road, and a driver who cannot
  mark a stop or send a POD is being punished for somebody else's billing. The
  office can make no new work while it is read-only, so what the drivers have
  drains and then there is nothing left to do. The e2e suite caught this: the
  first cut blocked the driver app too.
- **Exports never stop.** Ten actions are marked `readsOnly` and still run
  when an account is read-only — the exports above all. "Your data stays
  readable and exportable" is a promise in the terms, and
  `tests/actions/wrapped.test.ts` holds the whole list by name so marking a
  write `readsOnly` has to be done twice and on purpose.
- **No QuickBooks API, now or later.** Two sets of books that disagree are
  worse than one set and a file. docs/spec/spec.md said CSV/IIF and this keeps
  to it.

### What this phase found

- **A composite foreign key cannot be set null as a pair.** `on delete set
  null` over `(company_id, expense_id)` nulls *both* columns, and `company_id`
  is not null, so voiding a work order failed with 23502 and left its cost in
  the books. Named the column instead, which Postgres 15 and later allow. The
  RLS test found it; nothing shipped. Every composite FK in TruckMates that is
  not a cascade should be written this way.
- **A select built by concatenating strings loses its literal type**, and with
  it every column the generated types would have checked. Two of them in this
  phase came back as `GenericStringError` until the strings were written on
  one line.
- **A delivered load needs a driver and a truck**, which a check constraint
  says and a test fixture found out the hard way.
- **The demo fleet's last delivery was three weeks back**, which left the
  Monday letter with nothing to say. Its ten weeks now end a few days ago.

### What has actually been proven on localhost

- Redline Carriers, from an empty database: 72 loads, 66 invoices, 55
  settlements, 67 tanks of fuel, 5 work orders and a Today inbox with eight
  cards on it.
- A service coming round: unit 122 overdue by 1,400 miles and unit 112 due in
  five days, on screen and as cards on Today — raised by the real daily job
  through the real rule. Accepting one opens a planned work order; finishing
  it rolled the schedule forward, moved the odometer to 525,400 and put $860
  against the truck, once.
- The IIF file for a window balances to the penny, and an unbalanced
  transaction is refused rather than written.
- A trial set to yesterday: the banner across every screen, "Send test event"
  refused in the banner's own words with nothing written, and the QuickBooks
  export still downloading.
- The Monday letter for Redline: 4 delivered, 2,744 miles, $7,671 revenue,
  $3,268 profit, $1.19 a mile, and the three cards worth opening the app for.

### What 8a does not do

- **No Paddle.** Nothing can be paid for yet; Settings → Plan says so and the
  button is disabled. That is 8b, with the webhook, the checkout and the plan
  changes.
- **The terms and the privacy notice are drafts.** They carry a visible Draft
  notice and bracketed placeholders in `app/(site)/legal.ts` for the legal
  entity, its address and the two contact addresses. They need a lawyer who
  practises where the company is registered, before launch. An invented
  company address on a legal document is worse than a visible gap.
- **No predictive maintenance**, no parts inventory, no shop scheduling: a
  schedule, a work order and what it cost.
- **The digest is email only.** No weekly PDF, no attachments.

### Waiting on the owner

1. **The legal entity.** `app/(site)/legal.ts` holds four placeholders — the
   registered name, the address, and the support and privacy email addresses.
   The terms and the privacy notice show a Draft notice until all four are
   filled in, and both need a lawyer before launch.
2. **The marketing hero is 24px**, the largest size in the token scale. It
   reads as deliberate restraint beside the app, but a bigger display size for
   the public site would be a kit change and so the owner's call.
3. **Still open from earlier phases**: the unused `fmcsa_carriers` table, the
   basemap choice, dispatch showing appointment times in the server's zone
   rather than the dock's, "Navigate" opening Apple Maps, the PageHeader wrap
   at laptop width (which needs new visual baselines), and 7b — Valhalla on
   Hetzner.

## Phase 7a — Costs, fuel and IFTA

**Status: built and proven on localhost.** What a carrier spends, where the
fuel went, and the quarterly return built out of both. The owner approved
splitting phase 7 into 7a (everything that works on a laptop) and 7b (the
Valhalla routing server) on 30 November 2026.

### What is there

1. **Four tables**: expenses, fuel_purchases, ifta_reports, and
   ifta_tax_rates — the last one global like fmcsa_carriers, because a
   published rate is the same for every carrier.
2. **src/domain/ifta.ts**, from v1's corrected formula: the fleet's own miles
   per gallon for the quarter, taxable gallons from it, and tax net of the
   credit for fuel already taxed at the pump. A jurisdiction where more was
   bought than burned shows as a credit, which is most of them for a carrier
   who fuels where it is cheap.
3. **A receipt a driver photographs** goes through the same quota-checked
   pipeline that reads rate cons and PODs, is checked by
   src/domain/receipt.ts, and becomes a card carrying its figures — a fuel
   purchase when it has gallons and a jurisdiction on it, an ordinary cost
   otherwise. Never filed without somebody accepting it.
4. **A fuel-card file** goes through phase 2's importer, with the headings
   WEX, Comdata, EFS and TCS actually print as aliases and the carrier's own
   column choices remembered. One statement trigger raises one event for a
   whole file rather than four hundred.
5. **Matching**: "117", "TRK117", "0117" and "unit 117" all find unit 117,
   and the purchase lands on the load that truck was running that day. What
   it cannot place keeps the card's own unit and waits on the Fuel screen,
   unmatched first, because that is the only part anybody has to touch.
6. **Three screens** (screens.md rows 17–19): Expenses with cost per truck,
   Fuel, and IFTA with the quarter by jurisdiction and a CSV to type into a
   state portal.
7. **quarter.closed**, a daily job that does nothing on eighty-nine days of
   the quarter and on the ninetieth puts the return on Today to be read.
8. **Miles behind a seam.** A load booked without miles gets a card offering
   roughly how far it goes, worked out across the ground and stretched by how
   much a road usually wanders. Accepting it writes the figure; nothing
   writes it on its own. The Valhalla half of the seam is written and waits
   for the server in 7b.
9. **Real fuel in the profit estimate**: a load with a matched purchase is
   costed at what the diesel actually cost rather than at the carrier's
   cents-a-mile setting, and the Unit page shows cost per mile per truck.

### What v1's ifta.ts said, and the one fix

- **The fleet's own MPG**, not a figure from settings: total miles over total
  gallons for the quarter. v1 had this right and it is the whole return.
- **Tax net of the pump credit** — also right, and the reason a jurisdiction
  can owe a carrier money.
- **The fix: v1 fell back to an invented 25¢ a gallon** for a jurisdiction it
  had no rate for. A return filed on a made-up rate is worse than one that is
  late, so this reports the gap instead: the miles and gallons are shown, the
  tax on them is not counted, and the screen names the jurisdiction.

### What this phase found

- **The fuel-import trigger picked its company with min(uuid)**, which
  Postgres has no operator for — the same mistake request_week_build made in
  6b. The RLS fixture caught this one within the hour, because every tenant
  table gets a row in it.
- **A straight line is a tenth short on some lanes.** Memphis to Atlanta
  comes out within a few per cent; Dallas to Denver says 780 miles against a
  real 880, because I-25 goes round the mountains. The test keeps that lane
  as an example on purpose, and it is why nothing built on the estimate is
  saved without a person accepting it.
- **A demo that cannot be believed is worse than no demo.** The first seed
  put forty tanks of fuel against two thousand miles of loads, so the IFTA
  screen showed a fleet doing half a mile to the gallon. The fuel is worked
  out from the miles now: 2,422 miles, 411 gallons, 5.89 miles a gallon.

### What has actually been proven on localhost

Against real rows: 48 purchases imported from a card file, the same file
imported again adding nothing, 44 of them matched to trucks by four different
spellings of a unit number, and the four for a truck nobody has set up left
waiting and then put right in one click.

A hand-calculated quarter, to the cent: 28,800 miles and 4,800 gallons —
exactly six miles a gallon — Tennessee owing $129.60, Georgia $39.12, Texas a
**credit** of $24.00, Alabama reported as having no published rate, and
$144.72 net.

And on the demo carrier's own screens: Q4 2026 built from the loads and the
fuel, 2,422 miles across four jurisdictions, 5.89 miles a gallon, $12.16 due
with a credit in Texas and Alabama flagged.

### What 7a does not do

- **No routing server**, so miles are typed in or accepted from an estimate,
  and `load_state_miles` is entered by hand. Valhalla, the US map tiles, the
  state-boundary split in PostGIS and the five lanes checked within 2% are
  7b, and they need a server the owner has to stand up.
- **The published tax rates are a sample.** Three jurisdictions are seeded so
  the screen can be used; a real quarter needs the real file, and the screen
  says plainly which jurisdictions it has no rate for.
- **No maintenance, no reports, no Paddle** — phase 8.

## The frame: a menu that stays put, and things the right size

**Status: built on localhost.** Three things the owner pointed at on 30
November 2026.

- **The menu scrolled away with the page**, on every screen. It is pinned now
  and scrolls on its own if a role ever has more sections than fit. The
  breakpoint is 780px, which is exactly where this shell wraps (220 + 560
  basis), so there is no width at which a full-width menu is also pinned.
  Below it the menu is a band across the top as before: pinning a 400px menu
  to a phone screen would be worse than useless.
- **The view tabs under "Invoices"** sat inside the panel, flush against its
  border, while the heading above them was indented 20px. Tabs draw flush
  because on a detail page they sit on the page itself; a Panel insets every
  row it holds. They are above the panel now, which is where the approved list
  screen puts them, and the same fix went to Driver pay.
- **The AR strip carried five figures** and the fifth wrapped onto a row of
  its own, which is what was lopsided. A strip holds four (design/KIT.md), so
  the two oldest buckets are one column: past sixty days is one problem, not
  two, and the Overdue view below still has them apart.

Checked across every office screen at 390, 640, 820 and 1440 pixels: nothing
overflows its width at any of them.

**The phone menu is a drawer**, approved by the owner on 30 November 2026 and
built the same day. Below 780px the sidebar is replaced by a bar that stays at
the top — wordmark, Today's count, and a Menu button — which opens the same
menu over the page. The same `menuFor(role)`, so a phone can never reach a
section a desktop cannot; 44px rows, like the driver app's; Escape and
following a link both close it. The four approved baselines are untouched,
because none of it shows at the width they are rendered at.

Before it, the first screenful of every office page on a phone was ten rows
of menu and the page began 830px down.

## Today, finished

**Status: built on localhost.** Today was one panel — "Needs you" — on a page
with nothing else on it, which is not the screen the owner approved.

- **The summary strip** the mockup has, filled from real rows: how many trucks
  are out and how many are running late, what was delivered this week and what
  it earned, what is drafted and waiting to be billed, and what is overdue. The
  week is the carrier's own pay week (phase 6a), so "this week" means the same
  thing here as it does on a settlement.
- **The Trucks panel** down the side: every truck, who is on it, what it is
  doing and where. Late means an appointment passed by more than half an hour
  with nobody saying they arrived — the same rule the dispatch board uses, with
  grace added, because a warning that paints the whole fleet orange is one
  nobody reads.
- **"New load" is the primary button**, as the mockup says. The phase 1 "Send
  test event" button was primary, which meant Today had two primary buttons and
  one of them was ours; it now shows only where the app is being built or
  tested.
- **Spacing**: the Needs you panel ran the full width of the screen, so its
  rows were a metre long and the page was empty below. It is in the approved
  two-column layout now. A truck's place is "Memphis, TN" rather than the
  dock's full street address, which was wrapping "Unit 104" onto three lines in
  a 300px column.
- **The weekly pay card** lost its third sentence. "Nothing is paid until you
  approve it" is reassurance that belongs on the screen the card opens.

One thing was looked at and left alone: at a laptop width, a third button in a
page header wraps to the left under the title instead of staying right. Fixing
it in `PageHeader` moved every approved screen down by eighteen pixels, and the
visual baselines are the owner's — so the kit is untouched and this is here
instead. It only shows with the test-event button on screen, which a carrier
never sees.

## Phase 6b — Settlements: the driver sees it

**Status: built and proven on localhost.** An approved settlement becomes a PDF
the driver can read on their phone, with a notification telling them it is
there and a way to question any line on it that does not change a figure.
Phase 6 is complete.

### What is there

1. **The pay statement PDF** (src/server/packet/statement.ts), built the
   moment a settlement is approved — which is the moment the figures stop
   moving, so a stored PDF can never disagree with the rows it came from. The
   lines are signed and in order, because the point of a statement is that a
   driver can add it up themselves. A long week runs onto a second sheet.
2. **My pay, D4.** Their own settlements, newest open, every line with its
   figure, and the statement to open through a link signed for five minutes.
   Read from the server every time rather than cached like loads: a driver
   does not need last month's pay at a dock with no signal, and a phone that
   gets handed in should not be carrying it.
3. **The notification**, through 4c's own plumbing: "Your pay is ready. Nov 16
   – Nov 22. $555.00." One per settlement however often it is approved.
4. **"Question this"** on any line. It goes through a database function that
   proves the line is on a settlement of the caller's own, then writes the
   card for accounting with the driver's words on it. It never changes a
   figure — an approved settlement is locked, and the correction goes on next
   week as an adjustment line.
5. **The bank**: a payment reference kept on each settlement, bulk mark-paid,
   and a CSV of the approved run. Plain columns rather than any provider's own
   format — every one of them differs, and a carrier can map plain columns
   into whatever their bank wants in a minute.
6. **Pay, deductions and advances on the Driver page.** A new deal never edits
   the old one: saving one closes the previous the day before, so last week's
   loads keep the rate they were delivered under. This is also the only place
   a new driver's pay can be set up, which until now was the database.
7. **The placeholder estimate is gone.** Phase 3 costed every load at one
   carrier-wide 60¢ a mile. A load with a driver on it is now estimated at
   that driver's own per-mile deal, so the figure on the board changes the
   moment somebody is assigned — which is what a dispatcher choosing between
   two drivers wants to see.
8. **"Build a week"**, by a day in it. The weekly job covers the Monday it
   exists for; this covers the two times an office actually needs it — a week
   the worker was down for, and the week before they started using TruckMates.

### What this phase found

- **"Build this week" had never worked.** The function picked the caller's
  company with `min()` over a set of uuids, and Postgres has no `min(uuid)`:
  every press raised. Nothing caught it because the weekly job does not go
  through that function, and 6a built its weeks from the schedule. It has a
  test of its own now, which is the only reason the next one like it will be
  caught.
- **An advance pointed at a settlement with no foreign key.** Written in 6a as
  a bare uuid column, so nothing stopped it holding another carrier's id.
  Composite key now, like every other link between tenant tables.
- **A test that was only true on one day.** The invoicing settings test
  compared a due date against a date written in the file; the clock rolled
  past midnight and it failed. It reads the issue date off the invoice now.

### What has actually been proven on localhost

End to end, in one Playwright run: a load from a rate con, dispatched; the
driver's pay set up on their own page at 62¢ a mile; the load picked up and
delivered with no POD ever photographed; the week built on demand; the
settlement held the load out and said why; "Pay it anyway" paid it at 390
miles — **$241.80**; "Approve all" approved the week; the driver signed in on
their phone, saw $241.80 and the statement; questioned a line in their own
words, and the office found the card on Today with those words on it.

And against the demo carrier: Ray Kim's statement, approved and opened as a
PDF — "Alpha Freight · Pay statement · $853.80", the $125 lumper handed back
on its own line, 28% of what was billed, $100 of escrow off, and the net
agreeing with the screen to the cent.

### What phase 6 does not do

- **No bank payouts.** The transfer happens at the bank; TruckMates records
  that it did, with the reference the carrier gives it.
- **No per diem**, and no payroll-provider formats.
- **A driver cannot see their pay profile**, only what each week came to. The
  rate is a conversation for the office, not a screen in a truck stop.

## Phase 6a — Settlements: the money is right

**Status: built and proven on localhost.** A week closes and every driver's
pay drafts itself from the loads they delivered, their own pay deal, what
comes off and what they were handed mid-week. The office looks at the ones
that need a decision and approves the rest. An approved settlement cannot be
changed by anybody, including the app.

The owner approved splitting phase 6 into 6a (the money is right) and 6b (the
driver sees it) on 30 November 2026.

### What is there

1. **Five tables**: pay_profiles (versioned by effective dates, with a trigger
   that refuses two covering the same day), recurring_deductions,
   driver_advances, settlements and settlement_lines.
2. **src/domain/pay.ts**, carried over from v1's settlement-pay-rules.ts: per
   mile, percentage, flat per load and hourly; company drivers and
   owner-operators; the minimum pay guarantee; a negative owner-operator
   balance carried forward. Thirty-five hand-calculated figures in the tests,
   worked out on paper before they were typed.
3. **A load is paid by the profile in force on the day it was delivered.** A
   carrier who gives a raise on Thursday has not promised to repay Monday's
   load at the new rate — and the settlement says out loud when a week was
   worked out two different ways.
4. **The weekly job** runs every hour and builds only the carriers whose week
   has just closed on their own clock, so one in Los Angeles and one in New
   York each get their Monday without the job knowing anything about either.
   It builds nothing twice: the database has a unique key on (company, driver,
   period), and a load already paid on another settlement is never paid again.
5. **The Monday card**: "3 settlements are ready for Nov 16 – Nov 22. $1,795.94
   in all. 1 needs a look. Nothing is paid until you approve it." It leads to
   the screen rather than doing anything — approving eight people's pay is not
   a click on Today.
6. **Settlements and the Settlement page** (screens.md rows 10 and 11), with
   the ones that need a look sorted to the top, "Approve all" taking only the
   ones nobody has to read, and a statement that reads down in signed lines so
   anybody can add the column up and get the net.
7. **Approval locks it at the database.** Not in a service — a service can be
   bypassed by the next person who writes a query. A trigger refuses to change
   an approved settlement, refuses to add, change or remove a line on one, and
   refuses to delete one at all; the test does it with the office's own client
   and watches it fail.
8. **Who may approve is the carrier's setting**: the owner always, accounting
   only if they say so. A dispatcher never.

### What v1's pay rules actually said, and the two fixes

- **Four bases, and v1's "hybrid" is gone.** Per mile plus a percentage at the
  same time is a deal nobody at this fleet size runs, and a driver who cannot
  say in one sentence how they are paid will not trust the statement.
- **A percentage driver was being paid twice for a lumper.** v1 took its
  percentage of the whole load value with the lumper in it, then reimbursed
  the lumper as well. Here a charge the driver is paid back for is left out of
  the percentage, and there is a test named after it.
- **Floating-point dollars again**, rounded at every step. Integer cents here.
- **The minimum pay guarantee was worth keeping**: a thin week is topped up to
  what the driver was promised, as its own line, so nobody has to work out why
  the figure is not the miles.

### Three decisions, stated rather than asked

The plan put three questions to the owner and the answer was "approved", so
these are the defaults and each is one line to change:

- **Hourly drivers' hours are typed on the settlement.** There is no timeclock
  in TruckMates and stop times are not one.
- **A percentage is of everything billed**, less anything reimbursed to the
  driver. `companies.pay_percent_base` switches it to the linehaul alone.
- **Per-mile pay covers loaded and empty miles.** The deadhead to a pickup is
  the carrier's choice, not the driver's.

### What this phase found

- **The seed never stamped delivered_at.** Every demo load said "delivered"
  with no day attached, because the demo inserts rows straight into the
  database and the state machine that stamps those columns never ran. Pay is
  worked out by the day a load was delivered, so this would have paid nobody.
  The seed stamps it now, and the demo carries a real closed week: three
  drivers on three different deals, one of them with a POD that never arrived.

### What has actually been proven on localhost

A week built from the demo data, every figure checked by hand first:

- Luis Ortega, 62¢ a mile: 612 loaded and 85 empty miles = **$432.14**, less
  $45 of insurance → **$387.14**.
- Ray Kim, 28% of what was billed: 28% of $2,960 = **$828.80**, plus the $125
  lumper he paid at the dock handed straight back, less $100 of escrow →
  **$853.80**. His monthly truck lease did not come off, because the week does
  not contain the first of the month.
- Dee Baker, whose load has no POD: it is held out and the settlement says so.
  Her $900 guarantee tops the week up, less $45 insurance and the $300 she was
  advanced on the road → **$555.00**. Clicking "Pay it anyway" paid the load at
  454 miles × 58¢ = $263.32, shrank the top-up to $636.68, left the net exactly
  where it was and cleared the exception.
- "Approve all" offered two of the three, not all three.
- An approved settlement then refused a direct update, a new line, a changed
  line, a deleted line and a delete — through the office's own database client.

### What 6a does not do

- **No pay statement PDF, and the driver cannot see any of this yet.** My pay
  still says settlements are not here. That, the push notification and
  "Question this" are 6b.
- **No CSV export for the bank**, and no pay profile editor on the Driver page.
  Both are 6b; profiles are seeded and set up in the database until then.
- **No per diem.** v1 had it; the phase brief does not ask for it.

## Phase 5b — Sending, the packet and factoring

**Status: built and proven on localhost.** An invoice leaves the building as a
packet: the invoice page and the paper behind it in one PDF, addressed either
to the broker or to the factor who is buying it. What a carrier decides about
their own invoices — numbering, terms, tax, and which documents an invoice
cannot go out without — is now theirs to set rather than ours to assume.

### What is there

1. **The packet** (`src/server/packet/build.ts`): the invoice page drawn with
   pdf-lib, then every document on its loads copied in behind it — rate con,
   BOL, POD. One file, which is what a broker's accounts payable asks for.
   It is built when the invoice is sent and listed on the invoice screen, so
   anybody can see what went.
2. **The email behind a seam** (`src/server/email/`). Resend when there is a
   key, a stand-in when there is not, and the stand-in is written onto the
   invoice: every screen showing a sent invoice says in words when nothing
   actually left. An invoice a carrier believes went out, and did not, is the
   worst bug this phase could have.
3. **Factoring**: the companies, and a submission per invoice with the advance,
   the reserve and the fee worked out when it is sent and then stored. The
   packet goes to the factor instead of the broker, which is the whole point —
   the factor pays, and then chases. The reserve is the remainder, not a second
   percentage of the face value: that was v1's bug and it made every
   reconciliation a cent or two out.
4. **invoice.overdue**, a daily job that raises one event per invoice per aging
   bucket, and a rule that offers a reminder. Suggest, never auto: a reminder
   is a letter to somebody the carrier has to keep working with, and a broker
   who posted a cheque yesterday does not want chasing by a computer.
5. **Settings → Invoicing and factoring** (screens.md, row 27): the prefix and
   the next number, default terms, tax, and which documents block an invoice.
   The owner's screen, not the whole office's — a wrong digit here is wrong on
   every invoice at once. Numbering only ever moves forward; setting it back
   would hand out a number some invoice already has.
6. **Tax, as the carrier sets it.** Off by default, because most US freight has
   none. When it is on, the figure is worked out by `resolveTaxes` in
   src/domain/invoice.ts on both paths — the office's and the worker's — so
   the tax-inclusive case is backed out one way and only one way.
7. **The broker scorecard** (build plan, step 7; screens.md rows 20 and 21):
   what a customer actually takes to pay, against the terms they themselves
   agreed to, with what they are sitting on right now. Worked out from the
   invoices every time and never stored — a column saying "pays slowly" is
   somebody else's opinion from a year ago. Three paid invoices before it will
   say anything, and a week over terms before it will call anybody slow:
   freight is paid by post and in batch runs, and a flag that fires on
   everybody is worth nothing.
8. **A lumper the driver paid becomes a billable line** (build plan, step 8).
   The receipt arrives from the phone, the card names the dock and the driver,
   and accepting it puts a charge on the load with `bill_customer` and
   `pay_driver` both set. It carries no figure: reading an amount off a
   photograph of a thermal till roll is exactly the number that must not be
   wrong on an invoice, so the office types it from the receipt on screen.

### What this phase found

- **A draft invoice did not follow its own load.** Phase 5a copied the charges
  once, at drafting. But 5a's own detention card adds a charge with no amount
  for somebody to fill in, and a lumper arrives after the POD did — so the
  invoice showed figures the load had since moved past. A charge saved or
  removed on a load that is sitting on a **draft** invoice now rebuilds that
  invoice's lines and re-totals it. A sent invoice is never touched: that one
  is corrected by voiding it or billing the difference, on purpose.
- **A carrier default nobody could ever use.** `customers.payment_terms_days`
  arrived in phase 2 as "not null default 30", so every customer carried an
  explicit thirty whether anyone had agreed to it or not — and a carrier who
  set their default to fifteen would still bill all of them on thirty. The
  column is optional now: empty means "whatever my default is", and a figure
  means this broker negotiated their own. Existing rows were emptied only
  where they already matched that carrier's default, so no invoice changed.
- **The settings index offered an owner-only screen to everyone.** The page
  itself asked for the owner role, so a dispatcher got a refusal where they
  had been shown a button. The row is owner-only now, like Users and roles.
- **Blocking on a POD was ours to assume and is theirs to decide.** 5a
  hard-coded it. Plenty of carriers also want the BOL on file, and plenty of
  loads never have a separate one, so `invoice_requires` holds the list and
  the wording follows it ("Missing POD and BOL"). Everything missing is still
  listed either way, so somebody can chase it.

### What has actually been proven on localhost

The whole chain, unchanged from 5a and now carried through to the customer: a
POD photographed at a dock, a load that finishes itself, an invoice that
drafts from the rate con's charges — and then a packet of three documents
addressed to the broker's accounts payable, with the screen saying plainly
that the stand-in sender did not post it.

Factoring against real rows too: 90% of $3,000 advanced, a 3% fee, the reserve
as the remainder, the packet addressed to the factor rather than the broker,
and a second submission of the same invoice refused — factored twice is a
carrier paid twice for one load. And a broker who takes fifty days on net 30
is flagged as slow from their own payment history.

Against real rows: a carrier default of fifteen days setting the due date for
a customer with no terms of their own; 8.25% added on top of a rate and the
same 8.25% backed out of one that already contained it (108,250 cents in,
100,000 and 8,250 out); invoice numbering refusing to go backwards; a lumper
charge appearing on a draft invoice at nothing and the total following to
$1,925.00 when the office typed the figure; a removed charge coming back off;
and a sent invoice staying exactly as the customer has it.

### What 5b does not do

- **Nothing is emailed yet.** There is no Resend account, by the owner's
  decision to keep everything on localhost until the platform is finished. The
  seam is built, tested and honest about which side it is on.
- **Reminders are drafted, not sent.** The overdue card carries what is owed
  and how late; sending is a click that does not exist yet.
- **Factoring submissions are recorded, not transmitted.** No factor has an
  API worth integrating; the packet goes to their submission email, which is
  how every carrier this size already does it.
- **Tax is one rate for the carrier.** `src/domain/invoice.ts` takes a list of
  rules with their own conditions, and nothing stores those yet. A carrier who
  needs per-state tax will say so.

## Phase 5a — Invoices and payments

**Status: built and proven on localhost.** A delivered load drafts its own
invoice, and a broker's cheque is recorded once and split across what it
covers. The owner approved splitting phase 5 into 5a (the money) and 5b
(sending, the packet and factoring) on 29 November 2026, and sent v1 over so
the arithmetic could be carried across rather than invented.

### What is there

1. **src/domain/invoice.ts**, from v1's formulas. Tax, detention, the fuel
   surcharge, aging and what is owed — in integer cents, where v1 used
   floating-point dollars rounded at every step.
2. **Four tables**: invoices, invoice_lines, payments, payment_allocations.
   Nothing is deleted; a financial record is voided (rule 2), so the grants
   carry no delete on invoices or payments — only on allocations, which are
   not a record of anything but a split somebody is working out.
3. **create_invoice_for_load**, SECURITY INVOKER, taking only a load id. The
   caller's own RLS decides which load it may touch and there is no company_id
   to pass wrongly. It takes the number, makes the invoice and copies the
   lines in one transaction, so a failure halfway leaves neither a gap in the
   numbering nor an invoice with no lines.
4. **The load.delivered rule** drafts it automatically — drafting is
   arithmetic, and a draft nobody sends has cost nobody anything — and never
   sends it, because that is a bill going to a customer.
5. **Invoices with AR aging as a view in the address**, so "the overdue ones"
   is a link somebody can send. Overdue, aging and part-paid are all worked out
   against today and the payments, never stored.
6. **Payments**: tick the invoices a cheque covers and the split fills itself
   in, oldest first, as much as each is owed, until the cheque runs out —
   every figure editable, because a broker who short-pays one and overpays
   another is a Tuesday.

### What v1's two files actually said

- **Detention is straight hours by the hourly rate, default $75.** No minimum
  and no rounding up to the next hour. Worth knowing: neither was ever agreed
  with a broker, and inventing one produces invoices that get short-paid.
- **Two fixes in the tax resolver**, both about the figure already containing
  tax. The pre-tax subtotal has to be backed out before any per-line tax is
  worked out, and the tax reported is the difference between the total and
  that subtotal rather than the sum of the lines. Without the second one the
  three numbers on an invoice disagree by a cent often enough to matter.
- **The fuel surcharge came free in the same file**: percentage of linehaul,
  flat fee or cents a mile, with a figure printed on the rate con beating any
  setting of ours.

### What this phase found

- **initcap() writes "Fuel Surcharge" and "Truck Ordered, Not Used".** An
  invoice is the most customer-facing text the app produces, and TruckMates
  writes in sentences. The words are spelled out in SQL now, mirroring
  CHARGE_LABELS in src/domain/load.ts — they are stored on the line, because
  an invoice says what it said when it was sent.
- **A five-minute poll is not a retry.** Making 4b's half-minute poll a
  backstop in 4c left one failed send waiting five minutes for the next one,
  which the offline test caught. A phone can fire the online event while its
  radio is still settling, so a failure now schedules another try in five
  seconds. The whole end-to-end suite went from three minutes to one.

### What has actually been proven on localhost

The chain runs from a photograph at a dock to a bill: the driver captures a
POD, the office accepts it, the load goes delivered, its invoice drafts itself
from the charges that came off the rate con, and one click sends it. Nobody
types a figure anywhere in that.

Against real rows: a $8,400 cheque split across four invoices with each one
showing the right balance; a short payment leaving an invoice part paid; a
bounced cheque voided and the invoice going back to what it was; a split that
is more than the cheque refused; more than an invoice is owed refused; the
same load refused a second invoice; and AR aging totals matching a five-row
fixture, counting what is left rather than what was billed.

### What 5a does not do

- **No packet, no email, no factoring.** Sending marks the invoice sent and
  starts the clock; attaching the invoice, rate con, BOL and POD as one PDF
  and emailing it through Resend is 5b.
- **No tax rules to set up.** The arithmetic is there and tested; where a
  carrier enters their rates is Settings → Invoicing, in 5b. Until then every
  invoice is its lines, and tax is nothing.
- **Only a missing POD blocks an invoice.** A rate con or BOL missing from
  the packet is said out loud so somebody can chase it, but plenty of loads
  never have a separate BOL and blocking those would mean never invoicing
  them. Which documents a carrier insists on belongs in Settings, in 5b.

## Phase 4c — Alerts and installing

**Status: built and proven on localhost, as far as a laptop can.** The driver
app now tells a driver about a new load, a changed appointment and a
photograph that has to be taken again, and walks them through putting it on
their Home Screen. This finishes phase 4.

### What is there

1. **Keys of our own.** `pnpm vapid` generates the carrier's VAPID keypair —
   no account, no service, nothing to sign up for, which is why the spec chose
   standard Web Push over Firebase. It refuses to overwrite an existing pair,
   because changing them makes every driver turn alerts on again.
2. **push_subscriptions**, one row per device, written by the driver and read
   only by the worker. A device the push service says is gone is retired with
   the reason rather than deleted, so a driver who stops getting alerts can be
   told what happened.
3. **A third kind of rule action: notify.** Not an auto action, because an auto
   action stores what is needed to undo it and a notification that has arrived
   on a phone cannot be unsent. It writes no audit entry either — nothing
   about the carrier's records changed.
4. **Three alerts**, each a rule a carrier can turn off: a load dispatched to
   you, an appointment moved on a load you are already running, and a
   photograph the office cannot use. Each says where and when in the body,
   because a notification somebody has to open the app to understand is one
   that interrupted them twice.
5. **The install walkthrough** on Me: the browser's own offer where there is
   one (Chromium), and the Share → Add to Home Screen steps where there is not
   (every iPhone). It matters more than it looks: on iOS push does not work at
   all until the app is on the Home Screen, so the walkthrough is a
   prerequisite for the feature and not decoration.
6. **The half-minute poll from 4b is now five minutes**, and is a backstop
   rather than the mechanism: it catches a phone whose driver never turned
   alerts on, or whose browser cannot do them.

### Departures and false starts worth knowing about

- **A seventeenth event.** docs/spec/spec.md says every automation starts from
  one of sixteen, and none of them is "the broker moved the appointment" — but
  the build plan asks for that notification, so `stop.rescheduled` exists. It
  is named here rather than quietly making sixteen into seventeen.
- **A second write surface for drivers**, after driver_facts. A push endpoint
  is not a fact about a load, and squeezing device registration through a
  table of facts would have made both harder to read.
- **Three migrations to settle what a driver may do with it.** The intention
  was that a driver could register a device and remove it while reading
  nothing: a one-column grant, no select policy. Postgres refused the delete
  outright without the grant, then silently matched no rows with it. The
  purity was not worth the fight — a driver reads the devices in their own
  pocket, and the line that matters is untouched: the office sees none of it.

### What has actually been proven on localhost

A test runs a push service of its own — a real HTTPS server with a certificate
it makes — registers devices with genuine P-256 keypairs, and watches what
arrives: the VAPID signature, the encrypted body, one notification per device,
and a device retired with its reason when the service answers 410. Nothing is
mocked; this is the same library and the same path a phone would be on.

### What this laptop cannot check

- **That a notification lands on an iPhone.** It needs a real phone with the
  app on its Home Screen, and goes on the end-of-project list beside the
  accounts.
- **That the app installs and opens with no network on Android Chrome and
  iPhone Safari**, which was already on that list from 4a.

## Phase 4b — Paperwork

**Status: built and proven on localhost.** Photographs of freight paperwork,
from a phone at a dock to the office's records, with a POD that finishes the
load. Push and the install walkthrough are 4c, which the owner approved
splitting off on 29 November 2026.

### What is there

1. **A PDF writer with no library** (`src/domain/pdf.ts`). A JPEG goes in
   under /DCTDecode exactly as it is, so the whole job is a header, three
   objects per page and a table of byte offsets. The same reasoning as the
   IndexedDB layer: this runs on a driver's phone, and a dependency here is a
   dependency in the one place where a broken build means somebody in a yard
   unable to send a POD. The test reads the file back and checks every offset
   lands on the object it claims; a PDF built from two real JPEGs opens, and
   macOS Quick Look renders it with the photo centred.
2. **The camera step.** A four-megabyte photo of a flat piece of paper is
   resized before it is anything else — which also turns an iPhone's HEIC into
   a JPEG and gives the driver exactly the bytes that will be sent. A file
   already a small JPEG is left alone.
3. **Pages are written to the phone as they are taken**, not when send is
   pressed, and nothing uploads until the driver says it is finished: half a
   bill of lading is worse than none, because it looks like a whole one.
4. **A resumable upload**, and the file always goes up before the fact that
   points at it. Nothing is ever overwritten — each capture has its own name,
   made on the phone — which is why a driver needs permission only to put a
   file in, and not to read the folder or replace what is in it.
5. **The worker files it.** A driver never writes the files row or the
   documents row; those are the carrier's records, and making them is what
   sets off the look.
6. **Looking at a photograph** is a much smaller question than reading a rate
   con, so it runs the cheapest model at the lowest effort through the same
   seam phase 3b built, with the same quota and cost ledger.
7. **One line, drawn in a pure function** (`src/domain/photo.ts`): only
   "nobody can read it" sends a driver back to the paperwork. A wrong button
   or an unsigned POD is kept and reported, because a driver already walking
   away should not be sent back over a tick box.
8. **A signed POD on the last stop delivers the load** — and never on a
   stand-in verdict. With no API key the reader invents "readable, signed",
   so there the rule offers the card instead and accepting it runs the same
   service the automatic move would have run.
9. **D5, Me**: the driver's own paperwork, read-only, with a camera for a
   renewal. The renewal goes through driver_facts like everything else, and
   lands with no expiry date — a driver who could type their own would make
   the compliance rule a formality. The office gets a card to put the date on.

### What this phase found

- **Three bugs of mine, all caught by the end-to-end tests.** Starting a
  capture and adding its first page in one tap read a stale closure, so the
  page vanished. A fact dropped from the outbox the moment the office took it
  sprang back off the screen until the worker applied it — it is now kept
  until the office's own copy shows it. And nothing told a phone its POD was
  no good: the app now syncs every half minute while it is open and in front
  of somebody, until push arrives in 4c.
- **The RLS sweep caught a policy that was too wide.** Drivers were given
  select on their carrier's whole storage folder along with insert. "A driver
  reaches nothing in the bucket" stopped being true, which it should not have.
  Insert only now — and dropping the read turned out to need the upload to
  stop asking to overwrite, which it never needed to do.
- **Two rules asking the same question** would have cost two model calls per
  photograph. Facts are now fetched once per event.
- **A stale worker cost an hour, for the second time in this phase.** There is
  a `pnpm worker:dev` now, which reloads.

### What has actually been proven on localhost

A driver works both stops, photographs a two-page POD, drops the bad page,
sends it; the file reaches storage, the worker files it and looks at it, and
the office gets the card that finishes the load. And a photograph nobody can
read comes back to the driver on the screen they are standing in front of,
with the office told separately that a load is waiting on it.

### What 4b does not do

- **No real photograph has ever been read.** The Claude reader for photos is
  written, typechecked and unreachable without a key. Its prompt is a
  considered guess at what a blurred POD looks like to a model; the first ten
  real photographs will change it.
- **A retake can take up to half a minute to reach the phone.** That is the
  poll, and it is what there is until push lands in 4c.
- **The office cannot look at a driver's photograph yet** on the load screen.
  The document row is there with its file; a viewer is a small piece of office
  work that belongs with the invoice attachments in phase 5.

## Phase 4a — The driver app, offline

**Status: built and proven on localhost.** The owner approved splitting phase 4
into 4a (the offline spine) and 4b (photos, paperwork and push) on 29 November
2026. This is 4a. Nothing here needs an account or a key.

### What is there

1. **driver_facts**, the driver app's entire write surface. A driver inserts,
   the office reads, the worker applies. Three things the spec asks for follow
   from the shape rather than from code remembering them: a phone with no
   signal for six hours cannot overwrite a dispatcher's change, because it is
   not updating anything; the conflict rule is true at the storage layer; and
   the id is made by the phone, so a replayed outbox is a primary key conflict
   rather than a duplicate somebody has to find.
2. **api/driver/sync**, one request: the whole outbox up in the order the taps
   happened, the office's version of the loads back down. A fact already on
   record is ignored rather than refused, so a phone that loses the connection
   after the insert can retry the batch quietly.
3. **The worker applies each fact.** First fact wins. A load reassigned while
   the phone was offline is the case the spec singles out: the facts are kept,
   not applied, and the dispatcher gets a card. The audit entry names the
   driver, not the automation — the worker only carried it.
4. **Auto actions**, which `process-event.ts` had a comment promising since
   phase 1. A rule says what should happen and the company's mode says how: an
   auto action carries the card it becomes when a carrier sets that rule to
   suggest. Audit with actor "automation" and an undo payload, written only
   when something actually changed.
5. **The first automatic action**: leaving the first pickup moves the load to
   in transit. It is a fact, not a judgement, which is why it is allowed to be
   automatic. Detention stays a card beside it, because the figure depends on
   a contract TruckMates does not hold.
6. **The phone's own copy**, in IndexedDB, written by hand rather than with a
   library — two object stores and six operations, in the one place where a
   broken build means a driver standing at a dock with nothing on their screen.
7. **A service worker** that caches the shell and nothing else, scoped to /d so
   the office app is never served stale.
8. **D1 and D2 as one screen**, which is what the approved mockup shows. A
   separate stop page would leave a driver in a standalone app on an iPhone —
   no browser chrome, so no back button — with no way back to their list.
9. **An invitation that names a driver**, which is how a login is linked to a
   driver row at all (see below).

### What this phase found

- **A driver could never have used the app.** An accepted invitation made a
  membership with no `driver_id`, so `auth_driver_ids()` returned nothing. The
  seed script links them with the service-role key, which is why the demo
  carrier worked and nobody noticed. Invitations now carry the driver row, and
  the office sends one from the driver's own page in Fleet.
- **Drivers could not read the docks on their own loads**, which is most of
  what a driver needs at a dock. One narrow policy: a facility is readable if
  one of this driver's own loads stops there.
- **With exactly one driver and one truck**, the dispatch panel looked stuck in
  testing. It was not — the panel pre-selects the only option — but the test
  that found it wasted four minutes on a Playwright call waiting for a second
  option that will never exist. Worth knowing when writing tests against these
  screens.
- **The RLS isolation sweep had a latent flake.** `oneRow()` read "some row"
  with no ORDER BY, and an UPDATE moves a row in the heap, so an update probe
  could read different rows before and after and report a leak that never
  happened. The worker stamping `files.sha256` in the background was enough to
  trigger it.
- **A bug of my own, found by the end-to-end test:** the stops are stored as
  instants and the driver screen wanted a wall clock at the dock. The first
  version passed one straight through and brought the screen down. The service
  converts it now, and the domain refuses a value that is not a wall clock
  rather than throwing.

### What has actually been proven on localhost

One test does the whole spine: the office adds a driver and a truck, drops a
rate con, saves the load and dispatches it; the driver is invited, accepts in a
second browser, and lands in the app; the network is cut; two taps are recorded
and shown immediately with the badge counting them; signal returns and the app
sends them itself; the worker applies both and the load moves itself to in
transit; and the office, untouched, shows the driver's own times on its
history. Green against the dev server and a production build, three runs each.

### What 4a does not do

- **Photos, push and the install walkthrough are 4b.** Capture, My pay and Me
  are honest placeholders — the tab bar links to them, and a driver who taps
  one should be told rather than shown a missing page.
- **No position reporting.** The brief lists arrived, departed and document
  captured. A comment left in phase 3a said the driver app would report its
  position; that was getting ahead of the spec. Check calls stay office-entered
  unless the owner wants tracking, which is a conversation about battery and
  about what drivers will accept.
- **Two "done when" lines cannot be checked on this laptop**: that the app
  installs and opens with no network on Android Chrome and on iPhone Safari.
  Both need a real phone, and web push on iPhone only works once the app is on
  the Home Screen. They go on the end-of-project list beside the accounts.
- **Signing out does not clear the shell cache**, because signing out of
  TruckMates is not possible yet at all — still the owner's call on where it
  belongs. 4b should clear the caches when it lands.
- **The "Navigate" button** opens Apple Maps, which hands off natively on an
  iPhone and opens a usable map elsewhere. Which map a carrier's drivers
  actually use is the owner's call; it is one line in `src/domain/driver.ts`.
- **The dispatch board shows appointment times in the server's zone**, not the
  dock's — the same class of bug fixed for load stops in 3a, spotted while
  reading a test snapshot here. It is phase 3a's screen and is not fixed in
  this phase.

## Phase 3b — Reading rate confirmations

**Status: built and proven on localhost, with no API key involved.** The owner's
instruction on 27 November 2026 was to leave every account and API connection
until the end and keep building against the local stack, so that is what this
is: the whole path works, and the one step that needs money is behind a seam
with a stand-in on the other side of it.

### What is there

1. **The checks, before anything else.** `src/domain/rate-con.ts` decides
   whether a reading is believable: charges that do not add up to the printed
   total, a state code that is not a state, a mileage nobody could drive, a
   missing pickup or delivery. It separates a *problem* (the draft is wrong, so
   it is refused) from *uncertainty* (it may be right, so the field is marked
   and a person looks). 29 tests.
2. **One seam, two readers.** `worker/ai/reader.ts` is the whole surface
   TruckMates has for reading a document: bytes in, a claim out.
   `worker/ai/claude.ts` is the real one — claude-haiku-5-5 with a strict output
   schema, one retry on claude-sonnet-5-5 at a higher effort, typed error
   handling, refusal and truncation handled, and prices in one table so the
   recorded cost can be checked against the bill. `worker/ai/stand-in.ts`
   invents a draft when there is no key.
3. **The model transcribes; code converts.** Every figure is asked for as the
   document printed it — "$2,520.00", not 252000 — and turned into integer cents
   by the same parser the manual form uses. A model that multiplies by a hundred
   for us is a model we have to trust with arithmetic.
4. **The pipeline, in the spec's order.** `worker/ai/pipeline.ts`: claim the
   document so a repeated job cannot pay twice, hash the bytes and reuse an
   earlier reading of the same file for nothing, refuse a file no model can read
   *before* touching the quota, reserve one document of quota atomically, read,
   check, retry once, store. A ten-minute takeover means a crashed worker does
   not leave a document saying "being read" for ever.
5. **Off means off.** The reading happens in a fact fetcher, which
   `worker/tasks/process-event.ts` only calls once the company's mode for the
   rule is not "off". A carrier who turns rate con reading off in Settings has
   no model called and nothing billed.
6. **The review screen** is `/loads/new?document=…`: the same screen as typing a
   load in, because it is the same thing being made. Uncertain fields are
   outlined and say "Check this". The broker and every dock are matched to
   records the carrier already has, and where there is no match the choice is to
   add one — never a silent new facility. Charges are shown and not editable
   there; they go on the load as printed, and a line is changed on the load,
   where it is audited.
7. **Cards lead, they do not act.** A rate con card on Today is a link to the
   review screen, not an Accept button. A load made from a draft nobody looked
   at is exactly what the review step exists to prevent.
8. **The money counter is honest.** One rate con read by haiku costs about six
   hundredths of a cent, which an integer-cent column rounds to nothing, so
   `ai_usage` now accumulates in millionths of a dollar and keeps the cent
   figure as the rounded total.

### What the guard found

`tm_company_id_functions()` is a new migration that lists every function in
`public` which takes a company_id argument and which `authenticated` may
execute. CLAUDE.md rule 1 says there must be none; `tests/rls/functions.test.ts`
asserts the list is empty.

It found two the moment it existed — both of the quota functions written an hour
earlier in this same phase. Supabase's default privileges grant EXECUTE on every
new function in `public` to `anon` and `authenticated` directly, so the
`revoke all ... from public` they were created with did nothing, and any
signed-in user could have called them with any company's id. Migration
`20261127000500_ai_function_grants.sql` revokes them properly. The lesson is the
guard, not the fix: this is a mistake that would have been made again.

### A defect the end-to-end test found

The review screen offered a draft that the checks had already refused, with a
"Save as booked" button on it. The failed reading is deliberately kept on the
document row — the first thing anyone asks is what it got wrong — and
`getRateCon` was handing that stored draft to the screen without looking at the
document's status. The server would still have refused to write it, but a screen
that shows a refused reading as a load to save undoes the entire point of
validating in code. Both the service and the worker's repeat-job path now offer
a draft only when its checks passed.

### What has actually been proven on localhost

- A rate con PDF uploaded through the screen becomes a draft, is reviewed, and
  is saved as a **booked** load with both stops, both facilities created, the
  broker added as a customer, and both charges — then `load.booked` puts
  "#1000 needs a driver" on Today. The whole spine, in one run.
- The same file uploaded a second time is read again for free from the first
  reading, and the screen says load #1000 already carries that reference rather
  than letting somebody make a second load for one job.
- A reading whose lines come to $2,220 against a printed $2,400 is refused in
  those words, with the manual form on the same screen.
- `ai_usage` records one document per rate con — not two for the retry, and not
  a second one for the re-upload.
- `authenticated` cannot call either quota function, and nothing is written by
  the attempt.

### What 3b does not do

- **No real extraction has ever run.** `worker/ai/claude.ts` is written,
  typechecked and unreachable without `ANTHROPIC_API_KEY`. Its prompt and its
  schema are a considered guess at what reads a rate con well; the first ten
  real documents will change them, and that is the work the owner's ten rate
  cons are for.
- **PODs and receipts** are the same event in the spec's catalogue and the same
  pipeline, but their rules are phases 4 and 6. The trigger fires for rate cons
  only, so nothing queues work no rule can do.
- **Corrections are recorded, not used.** Every field the office types over is
  stored on the document. Tuning the prompt from them needs real readings first.

## Phase 3a — Loads and dispatch

**Status: everything 3a set out to do is built on branch `phase-3a-loads`.**
The owner approved the plan and the three-way split on 26 November 2026. It is
pushed, pull request 4 is open with Auto-fix on, and the owner has not merged
it yet.

### What is there

1. **Five tables** — loads, load_stops, load_charges, load_state_miles,
   documents — plus check_calls, which the spec's 37 do not include. The
   isolation sweep found them all on its own: 283 RLS tests, up from 226.
   Two things the schema enforces rather than trusting code: a load cannot be
   dispatched without a driver and a truck, and whether it is billed, paid or
   settled is not stored on it at all.
2. **The state machine** in `src/domain/load.ts`, with the whole six-by-six
   grid tested — thirty-six cases stated once, so no transition can be widened
   without the test file disagreeing. Refusals are specific: "A load needs a
   delivery before it can be booked".
3. **Services and actions.** A load number is one UPDATE ... RETURNING with a
   single retry, so two dispatchers get different numbers; a status move only
   lands if the load is still where it was read, so the second person to press
   Dispatch is told rather than ignored.
4. **The three screens** — Loads list, New load, Load page with its tabs,
   stops, money and timeline — from the approved preview in `src/ui/previews`.
5. **The dispatch board**, derived entirely from loads and stops. There is no
   schedule table that could disagree with them.
6. **The dispatch suggestion.** Booking a load ranks the drivers who are free
   and suggests the closest, with the reason on the card. Accepting it assigns
   them; dispatching stays a person's decision.
7. **Check calls and detention.** Leaving a dock longer than it allows offers a
   detention line — the hours, not the figure, because no contract rate is on
   record. The event fires on the first departure only, so a correction does
   not raise a second card.
8. **Loads in search**, by number and by the broker's reference.
9. **The company screen**, owner only, holding the two placeholder rates every
   profit estimate leans on.

All green: typecheck, lint, UI guard (148 files), 270 unit and action tests,
283 RLS tests, 10 end-to-end, 4 visual, production build. The visual baselines
are untouched.

### Two bugs worth remembering

- **A composite `ON DELETE SET NULL` nulls every column in the key.** Deleting
  a load with a document attached failed outright, because company_id is NOT
  NULL. Postgres 15's column list fixes it; found by trying to clear demo data,
  not by a test.
- **An 08:00 Memphis pickup saved as 21:00 the previous day.** Three zones were
  in play — the browser's, the server's and the facility's — and
  `new Date("2026-11-30T08:00")` reads the string in whichever one the machine
  is set to. `src/domain/time.ts` now converts with the zone always named, and
  the action passes the wall clock through untouched because only the service
  knows which dock it belongs to.

### Three tables the spec's 37 do not include

`import_mappings` (phase 2), `check_calls` and nothing else. Each is noted
where it was added and why.

### What 3a does not do

Reading a rate confirmation (3b) and running in production (3c). The Load page
shows no Documents tab for that reason, and New load says plainly that
dropping a rate con is the next piece of work.

## Phase 2 — Fleet and customers

**Status: everything phase 2 asked for is built on branch `phase-2-fleet`,
except two things waiting on the owner (below). Nothing is pushed and there is
no pull request yet.**
The plan was approved on 26 November 2026. Nothing is pushed and there is no
pull request yet.

### Done

1. **Schema.** `drivers`, `trucks`, `trailers`, `compliance_documents`,
   `customers`, `customer_contacts`, `facilities`, `import_mappings`, and the
   global `fmcsa_carriers`. All applied from an empty database. The isolation
   sweep found the eight tenant tables on its own: 210 RLS tests, up from 129.
   The driver policies are tested rather than assumed — the fixture now ties a
   driver login to a driver row, so a driver provably reads its own row and its
   own paperwork, cannot change that paperwork, and sees nothing in the other
   six tables.
2. **Domain rules.** `src/domain/fleet.ts`, `customers.ts` and
   `spreadsheet.ts`: expiry, labels, the tidying of VIN, phone, MC and email,
   and the column matching the import needs. 58 new tests.
3. **Services and actions.** `services/fleet.ts`, `customers.ts` and
   `facilities.ts`, each taking ctx; `actions/fleet.ts`, `customers.ts` and
   `facilities.ts`, thin wrappers whose schemas carry no company_id. The truck
   limit lives in `src/domain/plan.ts` so it can be tested without a database:
   no limit during the trial, an already-active truck does not count twice.
4. **All seven screens**, from the patterns in design/KIT.md, assembled only
   from `@/ui`: Drivers, the driver page, trucks and trailers in one list with
   a toggle, the unit page, Customers, the customer page with its contacts,
   and Facilities with the facility page. One compliance panel serves drivers,
   trucks and trailers; one form each serves new and edit. Seeded demo fleet
   and customer list for both carriers, with paperwork dated relative to the
   day the seed runs so the expiry chips are alive.

All green: typecheck, lint, UI guard (132 files), 169 unit and action tests,
226 RLS tests, 10 end-to-end, 4 visual, production build. The visual baselines
are untouched.

5. **The expiring paperwork rule.** A card on Today 30 days before a CDL,
   medical card, registration, insurance or inspection expires, and a second
   at 7. The daily job raises an `events` row like any trigger, so the card is
   produced by the same pipe; the rule itself is pure. The dedupe key carries
   the threshold, and a document whose card already exists in any state is
   skipped, so each window is raised once and a dismissed card does not come
   back. Today is read in each carrier's own zone.

   Checked against the real stack: the job raised exactly the five cards the
   seeded paperwork deserves and none for the carrier with nothing due; a
   second run with one card dismissed added no events and no cards.

### What the screens deliberately do not show

- **The customer scorecard** (pay speed, detention history) is read from
  invoices and loads, so it waits for phases 3 and 5 — and "New load", the
  primary action the spec gives the customer page, waits with it.
- **The facility map.** A chip and the coordinates, not a map: the pin that
  corrects a bad geocode is a later step and the basemap is still undecided.
  A map that cannot be corrected would be worse than none.
- **Which truck a driver is driving.** We know which truck they *own*;
  assignment arrives with loads in phase 3, so the column says "Truck owned".

### Two deliberate departures from the spec

- **`compliance_documents` has no polymorphic `subject_id`.** The spec
  describes subject_type plus subject_id; a polymorphic key can carry no
  foreign key, and CLAUDE.md rule 1 requires composite keys between tenant
  tables. So the subject is three nullable keys with "exactly one" enforced,
  and `subject_type` and `subject_id` are generated from them. Reads look as
  the spec says; a document cannot point at a row that does not exist.
- **`import_mappings` is a table the spec's 37 do not include.** The import has
  to remember each company's column choices and they need somewhere to live.

### Defect found and fixed

The worker's health endpoint went on answering "ok" after Graphile Worker had
shut itself down over a schema change, so Playwright reused a worker that was
never going to run a job and an end-to-end test failed for the wrong reason.
It now answers 503 once the runner stops, and the process exits non-zero
rather than lingering as something that answers requests but does no work.

6. **Geocoding.** Saving a facility queues a worker job that looks the address
   up with the US Census geocoder and stores the coordinates. A trigger queues
   it; a job key coalesces a burst of saves into one run; a quarter-hourly
   schedule catches rows saved while the worker was down. It never overwrites
   a pin placed by hand, never looks up an address it has already resolved,
   and never marks an address "not found" because the network failed.
   Checked against the real geocoder: a facility whose address changed was
   re-queued and placed at 35.0396, -89.9223.

7. **The DOT number lookup.** Typing a USDOT number at signup and moving on
   fills the carrier name from FMCSA's public data, with the address shown
   underneath as proof it is the right carrier. Live rather than mirrored (see
   below). It never overwrites a name already typed, and every failure falls
   back to the manual form. Checked in the browser against the real service.

8. **The spreadsheet import.** Trucks, drivers and customers from a carrier's
   own export, with column matching, a preview and the company's choices
   remembered. The file is read in the browser and never uploaded; the server
   re-reads the cells with the same pure functions the preview used, so the
   preview is honest and the server is still the authority. Nothing is ever
   updated: a row already on the list is skipped and said so. A sheet that
   would pass the plan's truck limit is refused whole.

   `src/domain/csv.ts` is written rather than installed — quoted fields,
   doubled quotes, the byte-order mark, CRLF — with fifteen tests.
   `read-excel-file` (MIT, current, no advisories) reads .xlsx and is loaded
   only when somebody opens one.

   Checked in the browser with a 21-row export: 19 added, 1 already on the
   list, 1 rejected for a short VIN, flagged on its own line beforehand.

   **Rough edge:** the preview marks a row "Ready" even when that unit number
   is already on the list; only the result afterwards says it was skipped. The
   preview would have to read the existing list to know. Worth doing if it
   bothers anyone.

9. **Uploads.** A private `documents` bucket, isolated the way the tables are:
   every object's path begins with the company id and the storage policies
   only let a session touch its own company's folder. Ten new tests prove it —
   cross-tenant write, read, list, delete and signed link all refused, drivers
   locked out until phase 4, and a path that is not a company id refused
   rather than raising.

   The browser asks where to put a file, uploads there, then asks for the row,
   so it never chooses its own path and the object is named with a uuid rather
   than the carrier's own file name. Removing a document takes the compliance
   row, the file row and the stored object together — checked end to end in
   the browser. `files` became deletable to allow that; phase 1 had not
   anticipated uploads.

10. **The setup wizard.** Carrier, fleet, customers, team — every step after
    the carrier skippable, the steps reusing the same importer and invite form
    Settings uses. Today keeps the checklist, worked out from what is actually
    in the company rather than a flag, so it disappears as the carrier fills
    it in and never has to be dismissed.
11. **Global search.** Drivers, trucks, trailers, customers and facilities,
    scoped by company and proved so by six tests — including two carriers with
    a driver of the same name. What a carrier types is text, not a pattern:
    "%%" finds nothing. The box in all fourteen page headers submits to it,
    and the results page shows the same box with what was typed still in it.

### Phase 2 "done when", line by line

- **A sample CSV of 20 trucks and 20 drivers imports in under 15 minutes from
  a fresh signup, including the setup wizard.** Done, and covered by
  `tests/e2e/import-a-fleet.spec.ts`: signup, carrier, both imports and both
  fleet screens, in about two seconds of machine time.
- **A DOT number from the census file fills the company form.** Done, live
  rather than mirrored.
- **A facility saved with an address shows on the map at the right place.**
  Half done: it is geocoded and placed, and checked against the real service.
  There is no map yet — that waits on the basemap decision.
- **Documents expiring in 30 and 7 days produce one suggestion each, never
  duplicates.** Done, and checked against the real stack twice over.
- **RLS tests cover every new table.** Done; the sweep picks them up on its
  own, and storage and search have tests of their own.
- **Playwright covers the setup wizard.** Done, three tests.

### Something missing that nobody has asked for yet

**There is no way to sign out.** Phase 1 built sign-in and never built its
opposite, and the kit's sidebar has no slot for it — the footer takes a
company name and a plan label and nothing else. So this needs both a decision
and, probably, a change to `src/ui`, which rule 7 says is the owner's to make.
Worth doing before anyone outside this laptop sees the app.

### What the FMCSA census file actually contains

Checked on 26 November 2026 against the dataset itself
(data.transportation.gov, `az4n-8mr2`):

- **4,535,564 rows**, of which **2,248,264 are active** carriers.
- Columns include `dot_number`, `legal_name`, `phy_street`, `phy_city`,
  `phy_state`, `phy_zip`, `status_code`.
- **There is no MC (docket) number in it.** The open question above is
  answered: a DOT lookup can fill the name and address, and the MC has to stay
  a typed field unless a second federal file is added, which would be a new
  dependency and needs the owner's approval.
- A single lookup by DOT number through the public Socrata API answers
  instantly and needs no key.

The owner chose on 26 November 2026 to look a DOT number up live rather than
mirror the file: one public request when somebody types a number, nothing to
store and nothing to keep fresh. **`fmcsa_carriers` is therefore unused.** It
is still in the schema; dropping a table is destructive, so it waits for the
owner's word.

### Two things the kit did not have

1. **A form-level error line.** A field error has `Field error=`, but a problem
   about the whole form — "Your plan covers 5 active trucks" — has nowhere of
   its own. It is shown on the first field, which is what the phase 1 invite
   form does. The owner decided on 26 November 2026 to leave it.
2. **A search box that can be submitted.** `SearchField` took no name and no
   handler, so it could not be submitted. **Closed on 26 November 2026:** the
   owner asked me to make the change, so `SearchField` now takes an optional
   `action` and becomes a plain GET form when it is set. Without `action` it
   renders exactly as before — which the four visual tests confirm against the
   untouched baselines — so nothing that already used it changed.

### Next

Nothing in the phase 2 brief. What is left is the owner's: the basemap
decision for the facility pin, whether to drop the now-unused
`fmcsa_carriers` table, and whether to add a way to sign out. Then the pull
request, and phase 3. The owner decided on 26 November 2026 to leave the
form-level error as it is.

### Waiting on the owner

- **The basemap.** The facility map exists only so a pin can be dragged when
  geocoding misses. Protomaps' planet file is 100–130GB; their hosted tiles
  are free for non-commercial use and ask for sponsorship commercially. The
  recommendation is a US extract at a capped zoom served from Supabase
  Storage, measured before it is committed to; if it comes out too large, the
  pin waits for phase 7 and phase 2 confirms addresses as text. No paid tile
  service without asking.
- **The MC number.** The FMCSA census file may not carry docket numbers. If it
  does not, the DOT lookup fills name and address and the MC stays a typed
  field — a second federal data source would be a new dependency and needs
  approval.

## Phase 1 — Foundation

**Status: built, verified, CI green, waiting for the owner's merge.** Branch
`phase-1-foundation`, pull request IBR0521/TMV2#1. Every "done when" item is
true, the last one included: CI ran for the first time on 26 November 2026 and
both jobs passed. Typecheck, lint, the UI guard and the 43 unit and action
tests in 42s; migrations from an empty database, seed, 129 RLS tests, 4
end-to-end tests and 4 visual tests in 2m45s. Nothing of phase 2 has been
started.

### What is there

1. **Repo scaffold.** Next.js 16 (App Router) with TypeScript strict and
   `noUncheckedIndexedAccess`, pnpm, Tailwind 4 with `src/ui/tokens.css`
   generated from `design/tokens.json` by `pnpm tokens`, Geist and Geist Mono,
   ESLint with the boundary rules below, Vitest (domain, actions, rls),
   Playwright, Sentry, and GitHub Actions running typecheck, lint, all four test
   layers and the migrations against an empty database.
2. **Supabase locally.** `supabase/config.toml` from the CLI; PostGIS enabled in
   the first migration, before any data exists.
3. **Migrations** (8 files): companies, users, memberships, invitations,
   subscriptions, audit_log, number_sequences, files, events, suggestions,
   automation_settings, ai_usage, plus `automation_test_pings` (phase 1
   scaffolding). `auth_company_ids()` and friends; RLS on every tenant table
   through one helper that refuses to secure a table missing `company_id`, its
   index or its `(company_id, id)` unique key.
4. **`src/server/context.ts`** (session → `{ userId, companyId, role }`) and the
   **`action(schema, roles, handler)`** wrapper, which refuses at load time to
   build an action whose input schema carries a company id.
5. **Auth.** Email and password signup, login, password reset. Signup creates
   the carrier (name, MC, DOT, time zone), makes the account its owner and opens
   a 14-day trial.
6. **Team.** Invite by email with a role; the link is shown and copyable for
   every role, including drivers. No SMS anywhere.
7. **Office shell** in the approved style: the 220px sidebar, role-filtered menu
   (owner 9, dispatcher 5, accounting 8, Settings on its own), placeholder pages
   for every section, and the global search field (finds nothing yet).
8. **Today** renders open suggestions and follows them over Supabase Realtime.
9. **Worker** (`worker/`): Graphile Worker, the trigger helper that writes the
   events row and queues its job in one transaction, one test rule that turns a
   `test.ping` event into a suggestion, a scheduled sweep for events whose job
   was never queued, and a `/health` endpoint.
10. **Seed**: two demo carriers with a person in every role, created the way a
    real carrier is (signup, invite, accept) — `pnpm db:seed`.

### What has actually been proven

Everything below was run against the real local Supabase stack (PostgreSQL 17
with PostGIS, Auth, Storage, Realtime) on 26 November 2026.

| Check | Result |
| --- | --- |
| `pnpm typecheck` | passes |
| `pnpm lint` | passes, zero warnings |
| `pnpm test` (domain + actions) | 39 tests pass |
| `pnpm test:rls` | 129 tests pass |
| `pnpm e2e` | 4 tests pass |
| `pnpm build` | 27 routes compile |
| `pnpm db:reset` | all 8 migrations apply to an empty database |
| `pnpm db:seed` | two carriers, 8 people, created through signup and invitations |

What the RLS run covers: the 12 tables carrying a `company_id` — read, insert,
update and delete, in both directions between two carriers — judged by whether
the other carrier's data actually changed rather than by which error came back,
so an attempt that trips a not-null constraint before RLS sees it cannot pass
for proof. Plus the driver's narrower view, and a check that the committed
database types still match the database.

What the end-to-end run covers: an owner signs up, sets the carrier up and sees
9 sections; invites a dispatcher; the dispatcher accepts in a separate browser
and sees exactly 5, with `/billing` answering 404 rather than merely hiding a
link; a signed-out visitor is redirected to sign in; and one click on Today
becomes a card without the page reloading — trigger, events row, queued job,
worker rule, suggestion, Realtime, screen.

Before Docker was available the same schema was also checked against a scratch
PostgreSQL 16 cluster with a Supabase shim (41 policy probes). That harness has
served its purpose; the real stack covers it now.

The office shell, Today and Users and roles were opened in a browser at desktop
and phone width and match the approved style.

### Three defects the test run found

1. **The sign-in form put the password in the address bar.** `next dev` serves
   its own chunks only to hosts listed in `allowedDevOrigins`, and everything
   local here is `127.0.0.1`, so no page ever hydrated: React never took over,
   the submit button stayed a plain HTML submit button, and the browser sent the
   form as a GET — `/signup?...&password=...`. Fixed three ways: the origin is
   allowed in `next.config.ts`; every form carries `method="post"`, so a submit
   that escapes the handler cannot put values in a URL; and every submit button
   waits for hydration (`src/ui/use-hydrated.ts`), which also stops someone
   pressing Enter into a dead form.
2. **`pnpm db:reset` and `pnpm db:seed` crashed.** Both scripts used top-level
   `await`, which tsx compiles as CommonJS here. Wrapped in `main()`.
3. **Users and roles had an overloaded header.** The invite form (three
   controls) sat beside the global search and wrapped into a jumble. It has its
   own panel now, and the header holds the title, subline and search, as the
   approved layout says.

### What is still not done

- **Nothing is deployed.** Everything runs on the owner's machine: the local
  Supabase stack, the dev server and the worker. There is no Supabase cloud
  project, no Vercel deployment and no public URL. Phase 1 does not ask for
  one, but nobody off this machine can look until there is.
- **Sentry** is wired and silent: no DSN yet.
- The PWA manifest ships an SVG icon only; proper PNG icons are still to come.

### The look was reworked on 26 November 2026

The owner rejected the v1 navy-and-blue system and the three layout variations
that followed it. What shipped instead, after reading how dark product software
is actually constructed:

- `design/tokens.json` is version 2. Depth is four surface steps (`bg`,
  `surface`, `surface-raised`, `selected`), hairlines are white at 7-16% rather
  than drawn grey, text runs in four tones (92/62/44/28%), and weight stops at
  500.
- Sodium amber is the one saturated colour: the next step on a screen and the
  active section, never decoration. Guide green and signal red are state only.
- Lists carry no dividers; a row lifts onto `surface-raised` under the pointer.
- Figures are mono and tabular throughout. Selection, focus rings and
  scrollbars are themed rather than left to the browser.
- `design/README.md` is rewritten around all of it, `CLAUDE.md` rule 7 now
  matches, and `docs/spec/approved-mockups.md` carries a note that its colour
  names describe the first draft while what each screen *shows* still stands.
- `/design/a|b|c|d` are development-only preview routes that carry the sample
  figures from the approved mockup. `d` is what shipped; the rest are kept only
  for comparison and should be deleted once nobody needs them.

Two local-stack problems surfaced while verifying and are fixed in
`supabase/config.toml`: the auth rate limit (30 sign-ins per 5 minutes) was
tripping intermittently because one full run of the suite signs in around thirty
times, and the Logflare analytics container times out its health check on
restart and is not used by anything here.

Still open from the rework: a phone has no navigation yet (the sidebar simply
hides below `md`), and Today has no summary figures or fleet column because
loads and trucks do not exist until phases 2 and 3 — the design preview shows
them with sample data, the real screen cannot.

### The application frame, 26 November 2026

Four attempts at the look all failed for the same reason: each one was a single
column with a list of six rows on it. That is a widget, not an application.
Dispatch work is a table you sort and select from, a view for the question you
are asking, a detail that opens beside the list, and a board you assign on.
None of that existed.

What is there now:

- **A real frame.** `src/ui/app-frame.tsx`: a top bar that belongs to the
  account (mark, carrier, global search with its shortcut, help, avatar), a
  216px rail that belongs to the carrier, and a workspace that belongs to the
  screen. On a desktop the frame is fixed and the workspace scrolls inside it;
  on a phone the page scrolls and the rail becomes a row.
- **Table primitives** (`src/ui/table.tsx`): sticky header, sortable columns
  with direction carets, checkbox selection, a selection bar that names what
  will happen to the rows, and figures that line up down the right.
- **A detail pane** (`src/ui/detail-panel.tsx`) that opens beside the list
  rather than replacing it, and covers the screen only on a phone.
- **Status pills, filter chips, saved-view tabs and a route strip** — the
  stops of a load as a line with progress, which answers "where is it and will
  it make the appointment" without needing the map that arrives in phase 7.
- **Loads** (`/loads`): twelve rows, five saved views with counts, a late
  filter, six sortable columns, selection with bulk actions, and the detail
  pane with route, assignment, money per mile, documents and timeline.
- **Dispatch** (`/dispatch`): the board — six trucks down the side, four days
  across, blocks spanning days in the state colours, a legend, and the loads
  with nobody on them in a rail beside it.

Loads and Dispatch carry the spec's own sample figures and say so in a notice
at the top of the screen, because phase 1 has no loads table. The structure,
the views, the sorting, the selection and the detail pane are real; phase 3
swaps the data underneath and the screens do not change.

### Decisions taken while building

1. **TypeScript 5.9.3, not 7.0.2.** 7.0.2 is the current stable, but
   `eslint-config-next@16.4.6` depends on `typescript-eslint@8`, whose peer range
   is `>=4.8.4 <6.1.0`. Lint matters more than the newest compiler here; revisit
   when typescript-eslint supports TypeScript 7.
2. **`auth_company_ids()` returns office memberships only** (owner, dispatcher,
   accounting). This is what makes the uniform tenant policy safe by default: a
   table added in a later phase is invisible to drivers until someone writes an
   explicit driver policy for it. Drivers reach their own company row, profile
   and membership through three narrow policies.
3. **Two SECURITY DEFINER functions**, `tm_create_company_with_owner()` and
   `tm_accept_invitation()`. At signup and at invite acceptance the account
   belongs to no company, so RLS correctly refuses a plain insert. Neither takes
   a `company_id`; both act only for `auth.uid()`.
4. **The generated database types are committed** (`pnpm db:types`), so the
   static CI job can typecheck without a database. `tests/rls/schema.test.ts`
   fails if a migration adds a table and nobody regenerated them.
5. **`automation_test_pings` and one `test.ping` rule** are phase 1 scaffolding:
   the only way to prove the automation pipe before loads exist. Phase 3 replaces
   them with the real load triggers and removes the table.
6. **The worker serves `/health`.** Its VPS will need it, and it is how
   Playwright knows the worker is up before the end-to-end tests run.
7. **`proxy.ts`, not `middleware.ts`.** Next.js 16 renamed the convention and
   warns on the old name.
8. **A few packages are one release behind the newest.** pnpm's supply-chain
   policy on this machine rejects anything published in the last 24 hours, so
   `@sentry/nextjs` 11.17.0, `lucide-react` 1.79.0, `vitest` 5.1.1, `supabase`
   3.3.0, `@types/node` and `@types/react` are pinned one step back. Worth
   bumping at the start of phase 2.
9. **The service-role boundary is an allowlist**, not a blanket ban: `worker/`
   holds the key, and `scripts/` (the seed) and `tests/` (the RLS fixtures) need
   it to create two carriers. ESLint blocks it in `app/` and `src/`, and
   `tests/actions/service-role-boundary.test.ts` proves both halves — that lint
   really fails on such an import, and that the key appears in no other file.
10. **Today shows only the "Needs you" panel.** The summary strip and the Trucks
    panel in the approved mockup need loads and trucks, so they arrive with
    phases 2 and 3.
11. **`.claude/launch.json`** is a one-entry file so the app can be previewed in
    a browser pane with a single command. It changes nothing about the app.
12. **Invitations are links, as agreed**, for every role. Email delivery waits
    for Resend in phase 5. Icons are the kit's own: 19 line SVGs in
    `src/ui/icons.tsx`, stroke 1.8 on currentColor, no icon library installed.

### Open questions

None blocking. The repository exists, both branches are pushed, CI is green
and pull request 1 is open.

Two things are the owner's to decide, whenever they want them: whether to
stand up the cloud accounts in `docs/owner-setup.md` (Supabase, Vercel,
Sentry) so this can be opened from somewhere other than this laptop, and the
shape of phase 2 once the plan is on the table.

### Running it yourself

```
pnpm db:start      # the local Supabase stack (needs Docker running)
pnpm db:env        # writes .env.local from that stack
pnpm db:reset      # every migration from empty, plus the job queue schema
pnpm db:seed       # two demo carriers
pnpm dev           # http://127.0.0.1:3000
```

The demo accounts are listed in `scripts/seed.ts` — `owner@alpha.test` and the
rest, all with the password printed by the seed. Local development only.

To run the checks: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:rls`,
`pnpm e2e`.

Then the review list in `docs/owner-setup.md`. The owner gave the go-ahead for
phase 2 on 26 November 2026, conditional on this pull request being merged.
**The plan is shown and approved before any phase 2 code is written.**

## 13 December 2026 — the half of setup that was never built

Found by the owner on the live site, the evening it went up: step three
of signup said "Import your trucks and your drivers", and the only thing
on it was a spreadsheet importer. The spec for that step reads "Upload a
spreadsheet of trucks and drivers, **or type a few rows**". A carrier
with five trucks does not keep a spreadsheet of them, so the first
screen after naming their company had nothing on it they could use.

Both halves now. The forms are the ones Fleet uses, not copies — one
rule about what a unit number may be, wherever you are standing. Two
things about them were wrong in a wizard, and both are fixed behind the
same flag: Cancel went to Fleet, which walks somebody out of setup they
have not finished, and a second primary button broke rule 7. In setup
the forms clear and stay, because somebody adding a fleet has five more
to add.

Also this day: the redirect loop a confirmed account with no carrier hit
(getContext() returns null for a stranger and for somebody mid-signup,
and the office sent both to /login, where the proxy sent them back); a
signup screen that claimed to have sent an email to an address that
already had an account; a parked truck re-announcing its arrival every
ninety seconds because arrived_at only lands when the worker catches up;
and four upload screens that each guessed a different list of file
types, one of them excluding the format an iPhone writes.

Next: Paddle is the last unbuilt thing in the plan. The worker still
runs on the owner's laptop.

## 14 December 2026 — slow, and a screen that showed the answer without giving it

Two complaints from Steve, both right.

**Five to ten seconds a click.** The functions were running in iad1
(Washington) and the database is in ap-southeast-2 (Sydney), so every query
crossed the Pacific — about 200ms each way. Worse, nothing memoised the
session: `getSession` validates the token over the network and then reads a
row, `getContext` calls it again, `requireContext` called both, and the shell
and the page each did the whole thing. Seven crossings to work out who you
are, before a page loaded anything: roughly 1.4 seconds of doing nothing.

- `getSession` and `getContext` are wrapped in React `cache()`, so one request
  asks once.
- `requireContext` no longer resolves the session twice.
- `vercel.json` pins the functions to `syd1`, beside the database.

**"There is almost no way to manually edit or add something."** Half
discoverability, half a hole I left:

- The Money panel was a dead end — zeroes and no way out, which reads as
  "you cannot touch this" rather than "it is on the next tab". It now links
  to Charges, where Add charge has been all along.
- "What was read" showed seven docks and made you type all seven in again.
  There is now a button that makes the stops. It was left out on purpose and
  the purpose was wrong: the checks that refused the reading were about money
  and booking, and stops are neither. It writes no charge, no status and no
  customer, so the load still cannot be booked until a person supplies what
  was actually missing.
- `zoneForState` reads a dock's time zone off its state, because a document
  prints "04:00" meaning 04:00 at the dock. Thirteen states are split and get
  the majority zone, which is a correct-looking guess, so the screen says the
  docks came from the document and every one stays editable.

**Next**
- Measure the live site again once syd1 is deployed; if pages are still slow
  the remaining suspect is cold starts, not distance.

## 14 December 2026 — measured the live site from a signed-in session

Steve gave me a login, so the numbers are real rather than inferred.

| | time |
|---|---|
| static file (pure network, his Mac to Sydney) | 105ms |
| warm page, signed in | 0.7 – 1.4s |
| first request after an idle spell | **6.1s** |

So the "five to ten seconds" is a **cold start**, not distance: the network
is a tenth of a second and the warm pages are around a second. Moving to
syd1 took the database round trips from ~200ms each to ~2ms, which is why
the warm figures are what they are, but it could never have fixed the first
click after a quiet period.

`fluid: true` in vercel.json turns on Vercel's fluid compute, which reuses
warm instances and pre-warms production deployments. It may already have
been on — it is the default for projects created after April 2025 — in which
case this changes nothing and the next suspect is the size of the function
bundle, not the execution model.

Also confirmed working on production, on the real document: the seven Costco
stops were made from the reading in one click, in order, and every dock
stored `America/New_York` with 04:00 Eastern written as 09:00 UTC. The load
still has no pickup and no rate, so it still cannot be booked — which is the
point.

## 14 December 2026 — where the cold start actually goes

Chased it with measurements instead of suspicion, and was wrong twice on the
way.

Wrong once: "64MB of server chunks" — 54.8MB of that is source maps, which are
never loaded at runtime. The real server JavaScript is 11.8MB, which is
unremarkable. Wrong twice: Sentry looked like the culprit because it is
bundled and has no DSN, so it loads and reports nothing. Timed in a cold Node
process it costs **87ms**. All six heavy dependencies together cost 255ms.
Neither explains 4.4 seconds.

What the numbers say:

| | |
|---|---|
| cold process, launch to first page served, locally | 0.89s |
| page render, locally | 7 – 22ms |
| network, his Mac to Sydney | 105ms |
| warm page, live | 0.7 – 1.4s |
| first click after idle, live | 4.4s |

The app boots in under a second and renders in milliseconds. So most of the
4.4s is Vercel provisioning a container, which is not ours to fix.

The part that *is* ours: `auth.getUser()` asks the Auth server, over the
network, whether a token is good. `proxy.ts` did it on every request the
matcher covers — nearly all of them — and `getSession` did it again during the
render. React `cache()` cannot span those: the proxy runs in a different
runtime from the page. Three crossings per page load, two of them avoidable.

The project signs its tokens with **ES256**, confirmed at the JWKS endpoint, so
`getClaims()` verifies the signature locally with WebCrypto against a public key
fetched once per instance. A warm instance now makes no auth call at all.

What that gives up, stated plainly: a token stays valid until it expires, so
revoking at the Auth server — an admin sign-out, a password reset — is not felt
until then. Removing somebody from the company still bites immediately, because
`getSession` still reads their `users` row. And the proxy is a routing gate; RLS
and the action wrapper's role check are what guard the data.

Not done: source maps. `experimental.turbopackSourceMaps: false` would drop
54.8MB from the build, but nothing I found shows Vercel ships them into the
function, and guessing is what cost two wrong turns above. Measure before
touching it.

## 14 December 2026 — what the speed work actually bought

Measured on the live site from a signed-in session, before and after
getClaims. Every figure is best-of-N with the network baseline subtracted,
because the baseline moved a great deal during the session (see below) and
raw page times are not comparable without it.

**Warm pages, server-side time:**

| page | before | after, round 1 | after, round 2 |
|---|---|---|---|
| /today | ~1190ms | ~370ms | ~500ms |
| /loads | ~685ms | ~315ms | ~426ms |

The spread between the two after-rounds is noise; both are less than half of
before. Two auth round trips per page load, removed, did what the mechanism
said it would. This is most of what using the app feels like.

**Cold start: 4.4s before, 5.0s after.** Not an improvement. That sample
carried a 321ms network baseline, and cold starts are dominated by Vercel
provisioning a container, so the honest reading is unchanged within noise —
not better, not worse.

**The network is not a constant.** The static-file baseline from Steve's Mac
to Sydney measured 105ms, then 175ms, 199ms, 260ms and 321ms over about an
hour. Three times the difference, nothing to do with this code, and enough to
swamp any server-side change if it is not subtracted. Any future measurement
has to carry its own baseline or it means nothing.

### Where the remaining cold start lives

Not in our code, and this was measured rather than assumed:

| | |
|---|---|
| cold process, launch to first page served, locally | 0.89s |
| page render, locally | 7 – 22ms |
| @sentry/nextjs, loaded in a cold Node process | 87ms |
| all six heavy dependencies together | 255ms |
| real server JavaScript | 11.8MB |
| source maps in the same build output | 54.8MB |

The app boots in under a second and renders in milliseconds. The rest of the
five seconds is Vercel provisioning, and no change to this repository reaches
it.

Two levers remain and neither is worth pulling yet:

- **Real traffic.** Cold starts happen because there is one visitor. Carriers
  logging in across a working day keep instances warm, and the problem largely
  goes away on its own. Do not spend money solving something the first week of
  real use solves for free.
- **A keep-warm ping.** A cron on a cheap endpoint every few minutes would
  paper over it. It works, it burns invocations, and it is a workaround for a
  problem that users fix. Not taken.

Still untouched, deliberately: `experimental.turbopackSourceMaps: false` would
drop 54.8MB from the build output, but nothing found shows Vercel ships source
maps into the function. Two suspicions already died this session from being
acted on before being measured. Measure before touching it.

## 14 December 2026 — the money is changed where it is read

Steve: "when I press edit what the hell is this... on the money part when
pressed add or edit charges instead of it is going to the whole new page it
should let the user change numbers right from the page they are standing on."

He was right twice over. The Money panel's link said "Add or edit charges",
and the Charges tab it led to could add and remove but **not edit** — there
was no way to change an amount anywhere in the app short of removing the line
and typing it again.

Pressing Edit now turns each revenue line's figure into a field in the row it
was being read in. Same mono font, same right edge, so nothing moves. Cancel
and Save sit where Edit was. The total adds up as you type, before anything is
saved.

Asked first, per rule 7: the kit had `AmountRow` (read-only) and `Input`
(full width, 38px tall), and dropping the latter into a money row would have
shoved the number out of its place — the exact complaint. Approved and added:

- `AmountInput` — narrow, right-aligned, Geist Mono, so the digits keep their
  shape between reading and typing. It spells out its own classes rather than
  composing `control`, because `cn()` joins and does not merge: appending a
  width to `w-full` would leave both in the attribute.
- `AmountRow` takes either `cents` or an `amount` node, never both.
- `PanelHeader`'s action takes a node as well as a link, the way `ListRow`
  already did, and groups what it is given — two buttons in a justify-between
  row otherwise fly to opposite ends.

Decisions worth keeping:

- **Only the lines billed to the customer.** Driver pay and fuel are estimates
  from rates per mile, not figures anybody typed, until phases 6 and 7.
- **Adding and removing stay on the Charges tab.** Those need the kind and
  who-it-touches dropdowns. That is a form; this is a number.
- **Only what changed is sent.** Saving an untouched line would put somebody's
  name in its audit trail for nothing.
- **A total that cannot be trusted is not shown.** While an amount does not
  read as money, the total shows a dash rather than quietly counting that line
  as zero, and Save is refused.
- **Profit waits.** Recomputing it live would mean a second copy of
  `estimateProfit` on the client. It says "Updates when you save" instead.

No server work: `saveCharge` already took an optional `id`, so editing an
existing line was supported all along — the UI just never passed it.

Checked by hand on the seeded demo load as well as in tests: $175.00 to
$225.50 took the total to $2,025.50 and profit from $1,368.52 to $1,419.02,
without the page moving.

## 14 December 2026 — the load edits like every other record

Steve: "I bet my ass this problem wasn't only with the money part."

Surveyed every office screen before answering. He was half right, and the
half he was right about was worse than he put it.

**Already editing in place, before any of this:** customers (`CustomerForm`),
facilities (`FacilityForm`), drivers (`DriverForm`), trucks and trailers
(`TruckForm`). Open the record, the Details panel *is* the form. The house
pattern existed; the load simply did not follow it.

**The load was the only record in the app with its own `/edit` route** — one
of six. And its page had exactly two panels, Stops and Timeline: the customer,
the broker reference, the miles and the notes had no home on it at all. So
"edit" did not merely send you away, it sent you away to the only place those
facts existed. Accounting, who can reach /loads, could not see them at all,
because the edit page allowed owner and dispatcher only.

`/loads/[loadId]/edit` is deleted. The same `LoadForm`, with the same five
fields, is now a Details panel on the load itself, and the header's Edit
button is gone with the route.

Two things the embedded form needed, under `inPlace`:

- **Save stops being the primary button.** The screen's primary is the next
  thing that happens to the load — Book it, Assign a driver (KIT.md: one per
  screen). Two blue buttons was the first build and it was wrong.
- **Cancel puts the fields back** instead of linking to `/loads/<id>`, which
  is the page you are already standing on.

Placement: the approved Load preview (`src/ui/previews/LoadPreview.tsx`, which
is what the visual baselines capture) is Stops, Money, Timeline, with no
Details panel. Rather than reorder an approved screen, Details goes last in the
main column — nothing that was approved moves, and the missing capability is
added. Worth revisiting with the owner if it proves hard to find.

Deliberately unchanged: **settlement lines stay read-only**, because approved
is locked and corrections go on the next settlement (CLAUDE.md rule 3). Still
open, and a decision rather than an oversight: **invoice lines cannot be
edited either**, and the only actions on an invoice are Send, Send to the
factor and Void. Lines derive from the load's charges, so the argument for
fixing the load instead is real — but a draft invoice nobody can touch is
worth deciding on rather than assuming.

### 14 December 2026 — the first charge goes in where the rest are read

Editing an amount in place only helps a load that already has amounts. On a
load with no charges — a reading that failed, a load typed in by hand, the
case the owner actually hit — the Money panel was a column of zeroes with one
link out of it, to the Charges tab. The complaint that started this work was
still true on exactly the loads where there is most to do.

So the panel now adds the first one too. The header button says what it can
do: **Add a charge** when there is nothing there, **Edit** when there is. Both
open the same mode, and a new line sits in the same two slots as every row
above it — what it is on the left (a Select of the charge kinds), what it
comes to on the right (an `AmountInput`). The total adds it up live, before
anything is saved, and one Save writes the edits and the new line together.

A line added here is **billed to the customer and not paid to the driver**,
because that is what the Revenue column means. A charge the driver is paid, or
both, still goes through the Charges tab, where saying so is the point of the
form. The new line is written last, so a failure part-way leaves the figures
already on the load correct rather than half-written.

Nothing new in the kit: `AmountRow`'s `amount` slot and `AmountInput` were
added for the edit work in #21, and `Select` was already there.

**Draft invoices keep themselves in step, and this rides on that.** The owner
chose fixing the load over editing invoice lines, which turned out to be the
architecture already: `refreshDraftInvoiceFor` rebuilds a draft invoice's
lines from the load's charges on every charge save, and a *sent* invoice is
deliberately left alone — that one is corrected by voiding it or billing the
difference. Both halves are covered in `tests/rls/billing.test.ts`. Because
the panel saves through the same `saveCharge`, a charge added here reaches the
draft invoice without anything further.

Still open, and named rather than built: nothing tells you when a load has
changed since its invoice was **sent**. The invoice is right to stay as the
customer has it, but the disagreement is silent.

### 14 December 2026 — the reading is used, not just its stops

The owner asked why the estimated costs on his load were zero and never
moved. They are miles times a rate, and the load had no miles. Then the real
question: the document had them, didn't it?

It did, and the extraction had read them. `worker/ai/claude.ts` asks for
`totalMiles` — "Total miles if the document states them. Do not estimate." —
and the rate-con confirm screen writes them onto the load it creates. But the
button on an existing load, "Make N stops from this", called `useTheReading`,
which made stops and **nothing else**: not the broker, not their reference,
not the miles, not the money. A load came out with seven stops and an
estimate stuck at zero, and everything else sat on the page to be copied out
by hand. The function's own comment calls that "not a feature" — one field
further along, it was still doing it.

It now takes the lot, under two rules.

**Only into an empty field.** A figure a person typed is theirs, and a
document does not overwrite it.

**Only the parts that pass their own check.** The reading was refused, so
something on it is wrong — but the refusal is per field, and the money
failing says nothing about the miles. `checkDraft`'s problems are grouped by
field, and each piece is applied only if its field is clean. So charges whose
lines do not add up stay off, as does a mileage nobody could drive, while the
broker and the reference go on. Nothing here books or invoices anything.

The button now says **Use this reading · N stops**, because that is what it
does.

**A bug this uncovered:** the Details form seeds its boxes from props with
`useState` and then owns them, so a load changed by anything other than the
form itself saved correctly and went on showing the old blanks — the page
lying about what is in the database. It is now keyed on the saved values, so
it re-seeds when they change and never while somebody is typing.

A notice saying what had been filled was written and then deleted: the panel
holding it only renders while the load has no stops, so making them unmounts
it before anyone could read it. The page shows the result instead.

Covered by `tests/rls/use-the-reading.test.ts` — everything lands; a broken
piece does not; a typed figure is never overwritten — and the refused-reading
e2e now asserts the split on a real document.

### 14 December 2026 — the public site, rebuilt from the market

The owner asked for the site to be built from how real TMS sites are built,
not from taste. Four were opened in a browser and measured from the live page:
Truckbase, Alvys, Rose Rocket and Motive. The findings and the rules that came
out of them are in `design/SITE.md`. In short: every one of them shows its own
product as the main picture, on a light page with one or two dark bands, with
one grotesque typeface, one accent colour and square-ish buttons, in the same
order — product, proof, problem, how it works, everything else, price,
questions, close.

**What was wrong with the version before.** Below the hero the home page was
blank: every block waited for a scroll script to reveal it, and the script
never fired. It also leaned on effects (grain, chamfered buttons, a ticker,
a drawn map) instead of the product.

**What it is now.** `src/ui/site` rewritten. The pictures are the app's own
approved screens (Today, Dispatch, Load, Driver) rendered live in a browser or
phone frame (`frames.tsx`) and scaled to fit, so the site changes when the app
does. The settlement picture is assembled from kit parts. The rate con is drawn
in HTML, because there is no app screen of a PDF. The accent is the app's own
blue. No scroll animation; content is always visible. Prices are still computed
from `src/domain/pricing`. Pricing, terms and privacy restyled; their text is
unchanged.

**Set aside, not lost.** The previous session left uncommitted changes that
recoloured the whole product, office app included, to amber and brown with new
fonts. That was outside the site, against rule 7 and would have broken the
visual baselines, so it is in `git stash` as "previous session: app-wide amber
re-theme + site tweaks (set aside 14 Dec)".

Checks: typecheck, lint, UI guard, 696 unit, public-site e2e (3) and visual (4,
baselines untouched) pass. RLS and the full e2e suite were not run; nothing
outside the public site changed.

Next / open:
- `src/ui/site/LaneMap.tsx`, `usa.ts` and `scripts/mkmap.py` are no longer used
  by the site; delete them if the owner agrees.
- No customer quotes or logos yet. When a real carrier agrees to be quoted,
  the page has room for it after the proof strip.

### 14 December 2026 — the platform, part 3: clean-up

The owner asked for the office app to be easier to keep track of, to have a
light mode, and for its layout and UX to be worked on. The app was walked
through as the demo owner and compared with the product screens Truckbase,
Alvys and Rose Rocket publish; the findings and a four-part plan are in
`docs/platform-ui-plan.md`, with the owner's decisions at the end (theme
follows the computer; step track, side panel and light baselines approved;
clean-up first). Branch `platform-cleanup`.

Done in this part:
- **Developer notes off customer screens.** "Placeholders until phases 6 and
  7", "typed in until the routing server arrives in phase 7", "where the
  invoice goes from phase 5" and six more now say what the screen does today.
  The Today "Send test event" button was already hidden outside local and CI.
- **"3.43 per mile" had no dollar sign**; it is "$3.43 per mile".
- **One way to write a date.** `dayWords` in `src/domain/time.ts` ("Dec 17,
  2026", no time zone involved, tested). Used for paperwork expiry, invoice
  issued and due, payments, advances, maintenance, the overdue-invoice and
  expiring-paperwork cards, and the legal pages. Cards already on Today keep
  the text they were written with; new ones use the new format.
- **The load page reads as a record.** Details is text with an Edit button,
  like Money, and accounting can now read it (only owner and dispatch can
  edit). Stop times are recorded from "Record arrival" / "Record departure"
  on the current stop, which opens one time field set to the dock's clock,
  instead of two date pickers sitting open under every load.

Checks: typecheck, lint, UI guard, 699 unit (3 new), 607 RLS, full e2e 29/29
(the stop-time step is new in editing-in-place), visual 4/4 with baselines
untouched. One run of the full e2e suite failed `setup-wizard.spec.ts:42` once
and passed on rerun; it does not touch anything changed here, so it looks
like a timing flake in the Today checklist and is worth watching.

Next: part 1, light and dark mode (`docs/platform-ui-plan.md`).

### 14 December 2026 — the platform, part 1: light and dark

The owner's decision: the screen matches the person's computer, and anyone
can pick Light or Dark instead. CLAUDE.md rule 7 now says so.

Done:
- A light colour set under the same token names (design/tokens.json
  "color-light", src/ui/theme.css), so no screen changed its code. Every
  text colour is at least 4.5:1 on every light background; the token test
  now checks that, and that light has exactly the colours dark has.
- `src/ui/appearance.tsx`: a small script in <head> sets
  <html data-theme> before the first paint, from the pick or the computer,
  and follows the computer when it switches. The pick is kept in the
  browser, not a cookie, so the public pages stay static.
- Settings has an Appearance panel: Match my computer, Light, Dark. It
  applies at once, with no save button.
- The app pictures on the public site stay dark, as designed, whatever the
  visitor's computer says (pinned in site.css, held equal by the token test).
- Light visual baselines for the four approved screens
  (`tests/visual/__baseline__/*-light.png`), approved by the owner, rendered
  from a production build so the dev badge is not in them. The four dark
  baselines are byte-for-byte unchanged.
- `tests/e2e/appearance.spec.ts`: follows the computer, a pick wins and
  survives a reload, Match my computer hands it back.

Checks: typecheck, lint, UI guard (289 files), unit 703, e2e and visual 34/34.

Next / open:
- The driver app follows the phone; it has no pick of its own yet. Easy to
  add to the Me screen if drivers ask.
- The light baselines were rendered on a Mac; CI renders on Linux. They
  passed locally against the production build; if CI differs by more than
  the 2% tolerance, re-render from CI's report rather than loosening it.
- Part 2 (keeping track) is next and needs the owner's go-ahead.

### 14 December 2026 — the platform, part 2: keeping track

The owner's answer to "what is hard to track": where each load is, the
money, paperwork, and drivers and trucks. Four pieces, one commit each.

Done:
- **Every load says where it is in the whole job.** A progress line under
  the title: Booked, Dispatched, In transit, Delivered, Invoiced, Paid,
  Driver paid, each with its day; the waiting step says why in words, in
  orange when late ("Not invoiced · 6 days", "Overdue 3 days"). Nothing
  new is stored (rule 3): `src/domain/journey.ts` decides, from facts read
  by `src/server/services/journey.ts` out of the audit log, stops,
  invoices, payments and settlement lines. `StepTrack` joins the kit, as
  approved.
- **The Loads list answers what is happening.** Views: Needs a driver, On
  the road (where each truck is heading, "Late" when an appointment passed
  with nobody arriving), Not invoiced, Waiting on payment, All. Filters for
  driver, customer and pickup date, all in the address. After delivery
  the status chip is the money stage. Lanes read as cities from the
  facility address (`cityOf`), every row is one line, and the kit table
  gains `nowrap` and `truncate` columns. Miles moved to the load page.
- **Today flags the work nobody did**, worked out on every read so a gap
  leaves the moment it is closed: delivered and not invoiced after a day,
  delivered with no POD while unpaid, pay still a draft two days after the
  week ended. Each role sees what it can close. "Ready to bill" now counts
  delivered loads on no invoice at all; the demo read $0 with five
  waiting.
- **Cards are short and their buttons say what they do**: "Assign", "Add
  charge", "Mark in transit", "Create invoice", "Upload renewal" instead
  of "Accept" on everything. Expiring paperwork reads "Luis Ortega · CDL /
  Expires Dec 19, 2026 · 5 days left" and goes to the page where the
  renewal is uploaded.

Checks: typecheck, lint, UI guard (294 files), 1324 unit/action/RLS,
e2e and visual 35/35 (new: `keeping-track.spec.ts`). The paperwork e2e
now waits for its card to clear before leaving Today; it had been racing
its own click.

Next / open:
- Cards already on a carrier's Today keep their old wording until their
  rule runs again (most run each morning). Nothing to migrate.
- "Ask for POD" is "Open load" for now: the office cannot message a
  driver. Drivers already see a missing POD in their own paperwork list.
- The "Send test event" button is still on Today; the Realtime e2e test
  uses it. Hide it outside development if the owner agrees.
- The gaps have no test of their own against a database yet; the rules
  under them are covered in `tests/domain/journey.test.ts`.
- Part 4 (layout: dispatch board bars, quick-view side panel) is next and
  needs the owner's go-ahead.

### 15 December 2026 — the platform, part 4: layout

The last part of docs/platform-ui-plan.md.

Done:
- **The dispatch board is a week, and moves.** Seven days from today; the
  ‹ › arrows go a week back or forward (`?from=`), with a Today button to
  come back. Loads are bars across the days their stops cover, and past
  days show what ran, delivered loads included, so last week can be read
  back. "Available" gaps appear only from today on. Blocks read in two
  short lines ("#1004", "Houston → Memphis") so a week fits a 1440 screen
  without scrolling sideways. Day labels read "Mon 14", not "14 Mon".
- **Quick view.** A load number in the Loads list, or a block on the
  board, opens the load in a side panel over the right of the screen: its
  chip (the money stage once delivered, as in the list), progress line,
  driver and truck, stops, and money, with "Open load" to the full page.
  It is part of the address (`?load=`), so back, reload and a pasted link
  work; Close or Escape returns to the same view and filters. Full screen
  on a phone. Read only: changes happen on the load page.
- Kit: `SidePanel` and `SidePanelSection` (owner-approved 14 December);
  `LoadBlock` and `DateRange` take optional links; `UiLink` and `TextLink`
  take `scroll`. Without the new props they render exactly as before, and
  the approved screens' baselines are unchanged.

Checks: typecheck, lint, UI guard (296 files), 1324 unit/action/RLS,
e2e and visual 36/36 (new test in `keeping-track.spec.ts`). Two e2e
tests that went from a list straight to a load now click "Open load".

Next / open:
- "Needs a driver" beside the board follows the week shown, as it did
  for its four days; a booked load picking up next month is only there
  when that week is.
- The progress line scrolls sideways in the panel; the chip above it says
  the stage in words, so nothing is hidden only in the part off screen.
- Other lists (Billing, Driver pay, Fleet) still go straight to their
  pages; the same panel can open there when the owner wants it.

### 15 December 2026 — a reading that never came, and clicks that looked frozen

Steve uploaded a BOL for a multi-stop load on the live site; the screen said
"Reading it now" and never changed. He also called the platform very slow.

Found:
- **Nothing was reading documents.** The worker runs only when started on
  the owner's Mac (`pnpm worker:live`), and it was not running. The upload
  sits in the queue, unread, until a worker starts. The screen's poll gave
  up after two minutes without a word, so it looked frozen for good.
- **No office page had a loading screen.** A click left the old page on
  screen, unchanged, until the new one arrived: about a second warm, and
  4 to 6 seconds on a cold start (measured 14 December). That reads as frozen.
- From this Mac the site is reached through Hong Kong to Sydney: 0.16s to
  connect, 0.5 to 0.8s per page before signing in. The proxy ran on every
  public page, so none of them could be served from the edge.

Done:
- The new-load screen says so when nothing is reading the document
  (still "uploaded" after 45 seconds) or reading is stuck (over three
  minutes), offers the form to type the load in, and has "check again".
  It refreshes into that on its own; it does not refresh again afterwards,
  so it never throws away what is being typed.
- `app/(office)/loading.tsx`: a loading panel the moment a link is
  clicked. Next prefetches it for every link on screen.
- The proxy skips /pricing, /privacy and /terms, which now build as static
  pages. The home page keeps it: it sends a signed-in visitor to the app.
- A hidden section typed into the address still shows "not found" and
  nothing of the section, but now with status 200 rather than 404: the
  loading screen starts the response before the section check. The e2e
  test checks what is shown instead of the code.

Checks: typecheck, lint, UI guard (297 files), 1324 unit/action/RLS,
e2e and visual 36/36. Tested on the local copy with no worker running: the
screen turned to "Not read yet" by itself after about 50 seconds.

Next / open:
- **The worker needs a server.** `scripts/worker-server.sh` sets one up on
  a fresh Ubuntu box (Hetzner is on the allowed list). Until then every
  automatic step on the live site, document reading included, happens only
  while `pnpm worker:live` runs on the owner's Mac.
- Cold starts are Vercel provisioning a container and are not reachable
  from this repository. Real use keeps instances warm.
- A BOL is not a rate con: it has no rate, so its reading will be refused
  for booking, but the stops can still be made from it in one click.

### 15 December 2026 — walking through the live site, signed in

Steve signed in on the live site and asked me to try everything. The
account (TruckDrive) is nearly empty: one draft load of seven Costco
stops, the BOL from earlier, no trucks, drivers or customers. I read every
screen, opened loads in the new side panel, and timed pages. I did not
send, approve, pay, delete or invite anything.

**Speed, measured from his browser (Asia):**

| | |
|---|---|
| static file, nearest edge (Hong Kong) | ~165ms |
| a server endpoint that only says no | 420–800ms (1.7s cold) |
| Settings, the simplest page | 440–520ms |
| Today, Loads, Dispatch | 500–750ms |
| a click, to the loading screen | 5ms |
| a click, to the Loads page | 1.2s |

A page that does nothing costs nearly what a real one does, so the time
is the trip, not our queries: Hong Kong to the functions and the database
in Sydney, about 250ms of fixed cost on every request. **The bigger
point: the database is in Sydney (ap-southeast-2) and the customers are
US carriers.** From the US every request crosses the Pacific. Moving it is
a new Supabase project in a US region and a data move; worth doing before
the first real carrier, not now without the owner's say.

Fixed:
- **Settings → Automation was a placeholder on the live site** ("not
  available yet"), though CLAUDE.md rule 4 says every company sets every
  rule. Now built: each rule with its own choices. A rule that can do the
  step itself has "Do it automatically", "Suggest it on Today" and "Off";
  one that only suggests, or only messages a driver, has On and Off. The
  owner changes them, everyone else reads them; the worker already read
  `automation_settings`, so nothing on its side changed.
- **A BOL that was read sounded like the AI had failed.** "The reading
  does not hold up: no pickup on the document; no rate on the document" is
  now "No pickup and no rate on it." The new-load notice says "Read, but
  can't be booked", and when stops were found, that creating the load puts
  them on in one click on the next page (that step was never mentioned).
  The Today card is "Rate con needs a look". The table of what was read
  shows "Delivery" and "Mar 12, 2025, 04:00 – 21:00" instead of "delivery"
  and "2025-03-12 04:00".
- **Loads and Dispatch disagreed on "Needs a driver"**: the list counted a
  draft, the board did not. Both now count booked loads only.
- **US spelling** on screen: check, not cheque; Colors; recognize;
  license.
- **Driver pay's "Build a week"** was a text box showing "2026-11-25",
  with the hint "A day in it". Now a date picker with a plain hint.

Not changed, for the owner:
- The database region (above).
- Costs opens on the Add a cost form rather than the list.
- The document reader still runs only on the owner's Mac. The copy running
  now has the old card wording until it is restarted.

Checks: typecheck, lint, UI guard (298 files), 1332 unit/action/RLS,
e2e and visual 37/37 (new: `automation-settings.spec.ts`).

### 15 December 2026 — no price on the public site

Owner's decision: no public price until carriers have used TruckMates and
said so. The first ten get it free as founding carriers (plan in the
"First 10 carriers" doc).

Done:
- `/pricing` is gone; it redirects to the home page (not permanent, so it
  can come back).
- Home page: the price section, "See the price", the "$99 a month" tile and
  the price line under the hero are gone. The hero's second button is "See
  how it works"; the tile is now the driver app.
- Header and footer: no Pricing link.
- Terms, section 4: the price is shown in Settings → Plan before anyone
  subscribes, and nothing is charged until a plan is picked.
- Kept: billing, Paddle, `src/domain/pricing`, Settings → Plan (it no longer
  links to the public page), and `PriceTable` in the site pieces for when
  the page returns.

Open:
- The trial is still 14 days. A founding carrier's six months is their
  `subscriptions.trial_ends_at`, set by hand, until there is a reason to
  build more.
- `app/(site)/legal.ts` still has placeholders for the company name,
  address and emails; the terms and privacy pages say so. Outreach email
  needs a real postal address (CAN-SPAM).

### 15 December 2026 — legal details, support email, two small fixes

- **Legal pages filled in.** TruckMates is run by Ibrohim Rakhmatov, an
  individual based in Uzbekistan; no company is registered yet. The terms
  and privacy notice say so, name support@truckmates-logistic.com, and no
  longer show the "Draft" notice. No street address on the site on
  purpose. Still open: a lawyer's read, and which law governs the terms.
- **The domain's DNS moved from Vercel to Cloudflare** (nameservers
  chance/dee.ns.cloudflare.com) so Cloudflare Email Routing can forward
  support@ to the owner's inbox. Five records, all "DNS only": the two
  apex A records and www CNAME for Vercel, and Resend's `send` CNAME and
  `resend._domainkey` TXT. The Vercel wildcard record was left out on
  purpose. Email Routing is switched on once Cloudflare marks the zone
  active.
- **Costs** lists what was spent first and the "Add a cost" form after it.
- **Reports** opens on "By load" instead of "By driver".
