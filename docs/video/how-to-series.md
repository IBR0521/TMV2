# How to use TruckMates — the video series (plan)

The owner asked on 21 December 2026 for short videos that teach a new user the whole platform,
one task per video, not one long tour: signing up, adding loads, inviting users, and the rest.

**Status: plan, not built.** Waiting on the owner's yes to the list and to the way it is
recorded (below).

## What the market does (looked at 21 December 2026)

Searched on YouTube for how-to videos by TMS makers and their customers:

| Video | Who | Length |
|---|---|---|
| How to Import and Create Trucks (Fleet Setup Tutorial) | Datatruck | 2:59 |
| How to add trucks? | Trucking365 | 2:24 |
| Get Started with the Driver Mobile App | Rose Rocket | 4:55 |
| Rose Rocket Set Up invoice | a Rose Rocket customer | 4:37 |
| Tutorial: How to Upload PODs | a Rose Rocket customer | 2:46 |

What they share: one task per video, named "How to …"; the real app filling the frame; a voice
saying what is being done while the pointer does it; 2–5 minutes. Most are rough screen captures
with dead time. TruckMates is simpler than any of these, so each video aims for **1 to 2
minutes**, with no dead time, and the same voice as the 45-second explainer.

## The list

Office app first, in the order a new company meets it; then the driver app.

| # | Title | What it shows | Screens |
|---|---|---|---|
| 1 | Sign up and set up your company | Start free, type your DOT number and watch the company fill in, add trucks and drivers, skip or add customers, land on Today | /signup, /onboarding/* |
| 2 | Invite your team and your drivers | Settings → Team: invite a dispatcher and accounting by email with a role; get a driver's invite link to text from your own phone; what each person sees | /settings/team, /join |
| 3 | Add trucks, trailers and drivers | Fleet: add one by hand, or import a spreadsheet; a driver's pay rule | /fleet, /settings/import |
| 4 | Add customers and facilities | A broker with billing email and terms; a facility with its time zone and free time | /customers |
| 5 | Add a load from a rate con | Drop the PDF, check the highlighted fields, book it | /loads/new |
| 6 | Add a load by hand | The same form, typed in; stops, charges, saving as booked | /loads/new |
| 7 | Dispatch a load | The board, the suggested driver, assign, unassign | /dispatch |
| 8 | Follow a load to delivery | The load page: timeline, check calls, documents, detention | /loads/[id] |
| 9 | The driver app | Install it from the invite link, see the next stop, arrived and departed, photograph the POD with no signal | /d |
| 10 | Invoice and get paid | The drafted invoice, the packet, send it, record a payment, factoring | /billing |
| 11 | Pay your drivers | The week's settlements, look at what needs a look, approve, mark paid, the statement the driver sees | /pay |
| 12 | Costs, fuel and IFTA | Add a cost, import fuel, the IFTA quarter | /costs |
| 13 | Maintenance | A service done, a schedule that reminds you | /fleet/maintenance |
| 14 | Today and automation | Reading Today each morning; choosing auto, suggest or off for each rule | /today, /settings/automation |
| 15 | Reports and settings | Reports; company, invoicing and plan settings; exporting your data | /reports, /settings |

## How each one is made

The same tools as the explainer (scripts/video), with one difference: these show the **real
app working**, not drawn scenes.

- A script drives the real app in a browser (Playwright): it signs up, types, drops the rate
  con PDF, clicks. A drawn pointer moves to each control before it is pressed, at a pace a
  person can follow.
- Frames are captured as it runs and cut to the voice: each step waits for its line.
- The voice is Kokoro `af_heart`, as in the explainer; captions on every video.
- A plain title card in TruckMates blue at the start ("How to add a load from a rate con") and
  the next video's name at the end. No music under instructions.
- Where it helps, the frame moves in on the part being used (as competitors' better videos do),
  and back out.

### Where it is recorded

**Recommended: a local copy of TruckMates, with a demo company made for the videos.** It runs on
this Mac against its own database, never the live one.

- Sign-up can be recorded as many times as needed, with no test companies left in the live
  database and no real emails sent.
- The demo company is made by a script (trucks, drivers, a broker, a rate con PDF), so the
  videos show the same believable data every time.
- When a screen changes, the affected video is re-made with one command, not re-recorded by
  hand.

The alternative the owner offered, their own new account on the live site, would show real
production, but it cannot be re-made automatically: a script would need that account's
password, which Claude does not type into the live site, and every sign-up take would create a
real company and send real emails.

### Where they are shown

To decide after the first videos exist: a public "Help" page on the site (one card per video,
no sign-in needed) and a link to the right video from the matching screen in the app. A link in
the app needs a kit component that does not exist yet, so that waits for the owner's yes
(CLAUDE.md rule 7).
