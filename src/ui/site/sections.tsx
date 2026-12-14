import Link from "next/link";
import {
  EXTRA_TRUCK_CENTS,
  INCLUDED_TRUCKS,
  money,
  MONTHLY_CENTS,
  monthlyFor,
  perTruckCents,
  priceWords,
} from "@/domain/pricing";
import { TRIAL_DAYS } from "@/domain/trial";
import { AmountRow, Button, Cell, CellGroup, CellLabel, Panel, PanelHeader, StatusChip } from "../index";
import { DispatchPreview } from "../previews/DispatchPreview";
import { DriverPreview } from "../previews/DriverPreview";
import { LoadPreview } from "../previews/LoadPreview";
import { TodayPreview } from "../previews/TodayPreview";
import { Phone, Screen } from "./frames";
import { PriceTable } from "./pieces";
import "./site.css";

/**
 * The public home page, below the nav. design/SITE.md says why it is shaped
 * like this: it follows the order every TMS site measured there uses — the
 * product up front, short proof, the problem, how it works one feature per
 * row, everything else, the price, questions, one closing call.
 *
 * The pictures are the app's own approved screens, not drawings of them.
 *
 * No testimonials nobody gave, no logos nobody agreed to, no numbers that
 * cannot be stood behind. Every price is computed from src/domain/pricing.
 */

const PAINS = [
  [
    "Friday night",
    "The week is closed in a spreadsheet",
    "Rates in one tab, driver miles in another, fuel receipts in a shoebox. Three hours to find out what the week made.",
  ],
  [
    "Tuesday, 11am",
    "The broker calls about a POD",
    "It is on a driver's phone, in a text, two hundred messages up. The invoice waits for it, and so does the money.",
  ],
  [
    "Every settlement",
    "A driver disputes the pay",
    "Nobody can show the arithmetic, so the argument is about trust instead of numbers.",
  ],
  [
    "Month end",
    "Nobody knows which lane made money",
    "Revenue per load is easy. Revenue minus that driver's pay and that truck's fuel is the number nobody has.",
  ],
] as const;

const STEPS = [
  ["book", "Book"],
  ["dispatch", "Dispatch"],
  ["deliver", "Deliver"],
  ["invoice", "Invoice"],
  ["pay", "Pay drivers"],
] as const;

const MORE = [
  ["Factoring", "Send the invoice and its packet to your factor instead of the broker, and track what they paid."],
  ["IFTA", "Miles by state come from the route of every load, so the quarter is already added up."],
  ["Fuel and costs", "Fuel receipts and costs attach to the truck and the load, so profit is real profit."],
  ["Maintenance", "Service records and what is due next, per truck and trailer."],
  ["Driver files", "Licences and medical cards on file, with a reminder before anything expires."],
  ["Profit by lane", "Per load, per truck, per driver and per lane, with the costs counted against the miles."],
  ["QuickBooks and CSV", "Spreadsheet import on day one; CSV and QuickBooks files out whenever you like."],
  ["Unlimited users", "Owner, dispatch and accounting each see their own menu. Every driver gets the app."],
] as const;

const QS = [
  [
    "Do I have to move everything at once?",
    "No. Bring in your trucks, drivers and customers from a spreadsheet, run one week alongside what you do now, and keep going when you trust it.",
  ],
  [
    "What if the rate confirmation is a photo?",
    "It is read the same way. If the numbers on it do not add up, it is handed back to you rather than guessed at, and whatever it did read is still there to use.",
  ],
  [
    "Does the driver need to be good with a phone?",
    "Four buttons: arrived, left, photograph, done. It works with no signal and does not ask them to type.",
  ],
  [
    "Does it replace my ELD?",
    "No. TruckMates does not do hours of service or ELD. It runs the business side: loads, paperwork, invoices and pay.",
  ],
  [
    "Who else can see my loads?",
    "Nobody. Every row in the database is fenced to your company and checked on the way out, not just hidden on the screen.",
  ],
  [
    "What happens to my data if I stop paying?",
    "It stays readable and exportable. You are never locked out of your own invoices.",
  ],
] as const;

const SIZES = [5, 10, 20, 30, 50];

function Arrow() {
  return (
    <span className="arrow" aria-hidden="true">
      &rarr;
    </span>
  );
}

/** Step 1: what a rate confirmation becomes. Drawn in HTML: there is no screen of a PDF to show. */
function RateConRead() {
  return (
    <div className="ratecon" role="img" aria-label="A broker's rate confirmation, with the broker, stops and rate read off it into a new load">
      <div className="doc" aria-hidden="true">
        <div className="doc-head">
          <div>
            <div className="doc-who">Northline Logistics</div>
            <div className="doc-what">Rate confirmation</div>
          </div>
          <div className="doc-ref">
            REF NL-883102
            <br />
            MC 884210
          </div>
        </div>
        <dl>
          <dt>Broker</dt>
          <dd className="hit">Northline Logistics LLC</dd>
          <dt>Pick up</dt>
          <dd className="hit">Lone Star Packaging, Dallas TX · Nov 24 08:00–10:00</dd>
          <dt>Deliver</dt>
          <dd className="hit">Harbor Foods DC 12, Atlanta GA · Nov 25 14:00</dd>
          <dt>Equip.</dt>
          <dd>53&apos; dry van · 42,000 lbs</dd>
          <dt>Rate</dt>
          <dd className="hit">USD 2,712.00 all in · 790 mi</dd>
          <dt>Terms</dt>
          <dd>Net 30 from signed POD</dd>
        </dl>
        <div className="doc-sign">
          <span>Carrier signature</span>
          <span>Page 1 of 2</span>
        </div>
      </div>
      <div className="read" aria-hidden="true">
        <div className="read-head">
          New load
          <span className="read-time">Read in 4s</span>
        </div>
        <div className="read-row">
          <div className="read-k">Customer</div>
          <div className="read-v">Northline Logistics</div>
        </div>
        <div className="read-row">
          <div className="read-k">Stops</div>
          <div className="read-v">Dallas, TX &rarr; Atlanta, GA</div>
        </div>
        <div className="read-row">
          <div className="read-k">Windows</div>
          <div className="read-v mono">Nov 24 08:00 · Nov 25 14:00</div>
        </div>
        <div className="read-row">
          <div className="read-k">Rate</div>
          <div className="read-v">
            <span className="mono">$2,712.00</span> · 790 mi · <span className="mono">$3.43/mi</span>
          </div>
        </div>
        <div className="read-foot">
          <span className="read-btn">Book load</span>
        </div>
      </div>
    </div>
  );
}

/** Step 5: a driver's week, from the kit's own parts — what the settlement screen is made of. */
function Settlement() {
  return (
    <div className="panel-shot">
      <div className="panel-shot-in app-frame text-text font-sans text-14" inert role="img" aria-label="A driver's weekly settlement: earnings, deductions and net pay">
        <Panel label="Settlement">
          <PanelHeader title="Luis Ortega · week to Nov 25" action={<StatusChip tone="idle">Draft</StatusChip>} />
          <CellGroup>
            <Cell>
              <CellLabel>6 loads · 4,180 mi</CellLabel>
              <AmountRow label="Mileage pay · $0.62/mi" cents={259160} />
              <AmountRow label="Detention · #1038" cents={12500} />
              <AmountRow label="Lumper, reimbursed" cents={9000} />
              <CellLabel>Deductions</CellLabel>
              <AmountRow label="Fuel advance" cents={-15000} />
              <AmountRow label="Escrow" cents={-3000} />
              <AmountRow label="Net pay" cents={262660} total />
            </Cell>
          </CellGroup>
          <div className="flex justify-end gap-2 px-5 py-4 border-t border-border">
            <Button size="sm">Statement PDF</Button>
            <Button size="sm" variant="primary">
              Approve
            </Button>
          </div>
        </Panel>
      </div>
    </div>
  );
}

export function HomeSections() {
  return (
    <>
      {/* ---- hero: the promise, then the product ---- */}
      <section className="hero">
        <div className="wrap">
          <span className="eyebrow">For US carriers with 5 to 50 trucks</span>
          <h1 className="h1">
            The whole job, <em>in one place.</em>
          </h1>
          <p className="lede">
            Book the load off the rate con, dispatch it, get the POD from the driver&rsquo;s phone,
            invoice the broker and pay the driver &mdash; without a spreadsheet in the middle.
          </p>
          <div className="actions">
            <Link className="btn btn-primary" href="/signup">
              Start free <Arrow />
            </Link>
            <Link className="btn btn-secondary" href="/pricing">
              See the price
            </Link>
          </div>
          <p className="fine">
            {TRIAL_DAYS} days free · No card · {priceWords()}
          </p>
        </div>
        <div className="hero-shot">
          <div className="wrap">
            <Screen
              url="app.truckmates.com/today"
              label="The TruckMates Today screen: loads in transit, money ready to bill, and the six things that need you"
            >
              <TodayPreview />
            </Screen>
          </div>
        </div>
      </section>

      {/* ---- proof: only what is simply true ---- */}
      <section className="proof" aria-label="At a glance">
        <div className="wrap proof-grid">
          <div>
            <div className="proof-k">Built for 5 to 50 trucks</div>
            <div className="proof-v">Small carriers, not enterprise brokerages.</div>
          </div>
          <div>
            <div className="proof-k">Unlimited users</div>
            <div className="proof-v">Owner, dispatch, accounting and every driver. No seat fees.</div>
          </div>
          <div>
            <div className="proof-k">
              {money(MONTHLY_CENTS)} a month, published
            </div>
            <div className="proof-v">
              {INCLUDED_TRUCKS} trucks included, then {money(EXTRA_TRUCK_CENTS)} a truck. No sales call.
            </div>
          </div>
          <div>
            <div className="proof-k">{TRIAL_DAYS} days free</div>
            <div className="proof-v">No card, nothing to cancel. Your data exports any time.</div>
          </div>
        </div>
      </section>

      {/* ---- the problem ---- */}
      <section className="section">
        <div className="wrap">
          <div className="section-head">
            <span className="eyebrow">The week now</span>
            <h2 className="h2">You already do all of this. It just lives in four places.</h2>
          </div>
          <div className="pains">
            {PAINS.map(([when, head, body]) => (
              <div className="pain" key={when}>
                <div className="pain-when">{when}</div>
                <h3>{head}</h3>
                <p>{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---- how it works: one load, start to finish ---- */}
      <section className="section white" id="how">
        <div className="wrap">
          <div className="section-head center">
            <span className="eyebrow">How it works</span>
            <h2 className="h2">One load, from rate con to driver pay.</h2>
            <p className="lede">
              Five steps every load takes. Each one hands the next everything it needs, so nothing is
              typed twice.
            </p>
            <nav className="steps-rail" aria-label="Steps">
              {STEPS.map(([id, name], i) => (
                <a href={`#${id}`} key={id}>
                  <b>0{i + 1}</b>
                  {name}
                </a>
              ))}
            </nav>
          </div>

          <div className="feature" id="book">
            <div className="feature-text">
              <span className="feature-num">01 · Book</span>
              <h3 className="h3">Drop in the rate con. Get a booked load.</h3>
              <p>
                Forward the broker&rsquo;s PDF or snap a photo. The customer, stops, appointment windows
                and rate come off it in seconds, checked before you see them.
              </p>
              <ul className="checks">
                <li>
                  <b>Checked, not guessed.</b> If the numbers on the page do not add up, it tells you.
                </li>
                <li>Windows stored in the facility&rsquo;s own time zone.</li>
                <li>Rate per mile worked out before you accept.</li>
              </ul>
            </div>
            <div className="feature-visual">
              <RateConRead />
            </div>
          </div>

          <div className="feature wide" id="dispatch">
            <div className="feature-text">
              <div>
                <span className="feature-num">02 · Dispatch</span>
                <h3 className="h3">See every truck&rsquo;s week. Assign in one click.</h3>
              </div>
              <div>
                <p>
                  The board shows who is where and who is free. Put a load on a truck and it lands on
                  the driver&rsquo;s phone with the stops, times and reference numbers.
                </p>
                <ul className="checks">
                  <li>Loads that need a driver, listed beside the board.</li>
                  <li>Late and at-risk loads flagged in words, not just colour.</li>
                  <li>Unassign and reassign without losing anything.</li>
                </ul>
              </div>
            </div>
            <div className="feature-visual">
              <Screen url="app.truckmates.com/dispatch" label="The dispatch board: trucks down the side, days across, loads as blocks">
                <DispatchPreview />
              </Screen>
            </div>
          </div>

          <div className="feature flip" id="deliver">
            <div className="feature-text">
              <span className="feature-num">03 · Deliver</span>
              <h3 className="h3">A driver app that works with no signal.</h3>
              <p>
                Arrived, departed, photograph the BOL and POD. It queues at the dock and in the
                mountains, then syncs when there is a bar. The office sees it as it happens.
              </p>
              <ul className="checks">
                <li>Four buttons. Nothing to type.</li>
                <li>Paperwork lands on the load it belongs to.</li>
                <li>On Android and in any phone browser.</li>
              </ul>
            </div>
            <div className="feature-visual stage">
              <Phone label="The driver app at a delivery stop, offline, with two updates waiting to sync">
                <DriverPreview />
              </Phone>
            </div>
          </div>

          <div className="feature" id="invoice">
            <div className="feature-text">
              <span className="feature-num">04 · Invoice</span>
              <h3 className="h3">Delivered today, invoiced today.</h3>
              <p>
                Each load keeps its own money and paperwork: revenue, costs and profit per mile. When the
                POD lands, the invoice and the whole packet are ready for the broker or your factor.
              </p>
              <ul className="checks">
                <li>Rate con, BOL, POD and receipts sent as one packet.</li>
                <li>Detention, lumper and TONU charges added where they happen.</li>
                <li>Overdue invoices surface on Today, not in a drawer.</li>
              </ul>
            </div>
            <div className="feature-visual">
              <Screen zoom url="app.truckmates.com/loads/1041" label="A load page: stops, revenue, costs, profit per mile and the timeline">
                <LoadPreview />
              </Screen>
            </div>
          </div>

          <div className="feature flip" id="pay">
            <div className="feature-text">
              <span className="feature-num">05 · Pay drivers</span>
              <h3 className="h3">Settlements your drivers can check.</h3>
              <p>
                The week adds itself up from the loads that were run. Per mile, percentage or hourly, with
                advances and deductions, and a statement that shows the arithmetic.
              </p>
              <ul className="checks">
                <li>Company drivers and owner-operators.</li>
                <li>Approved settlements lock; corrections go on the next one.</li>
                <li>A PDF statement for every driver, every week.</li>
              </ul>
            </div>
            <div className="feature-visual">
              <Settlement />
            </div>
          </div>
        </div>
      </section>

      {/* ---- everything else ---- */}
      <section className="section dark">
        <div className="wrap">
          <div className="section-head">
            <span className="eyebrow">Also included</span>
            <h2 className="h2">The rest of the back office, in the same place.</h2>
            <p className="lede">No add-ons and no modules to buy. Every carrier gets all of it.</p>
          </div>
          <div className="more">
            {MORE.map(([head, body]) => (
              <div key={head}>
                <h3>{head}</h3>
                <p>{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---- price ---- */}
      <section className="section" id="price">
        <div className="wrap">
          <div className="section-head center">
            <span className="eyebrow">Pricing</span>
            <h2 className="h2">One published price. It does not grow with your team.</h2>
          </div>
          <div className="price">
            <div className="price-card">
              <div className="price-name">TruckMates</div>
              <div className="price-big">
                <b>{money(MONTHLY_CENTS)}</b>
                <span>a month</span>
              </div>
              <div className="price-then">
                Includes {INCLUDED_TRUCKS} trucks. Then {money(EXTRA_TRUCK_CENTS)} a truck a month.
              </div>
              <ul className="checks">
                <li>Unlimited users and drivers</li>
                <li>Every feature, at every size</li>
                <li>Rate con reading included</li>
                <li>{TRIAL_DAYS}-day trial, no card</li>
              </ul>
              <div className="actions">
                <Link className="btn btn-primary" href="/signup">
                  Start free <Arrow />
                </Link>
              </div>
            </div>
            <div className="price-table-card">
              <h3>What your fleet would pay</h3>
              <p className="fine">Monthly, by number of active trucks.</p>
              <PriceTable
                caption=""
                head={["Trucks", "A month", "Per truck"]}
                rows={SIZES.map((n) => [String(n), money(monthlyFor(n)), money(perTruckCents(n))])}
              />
              <p className="fine">
                <Link className="tlink" href="/pricing">
                  Full pricing and yearly plans
                </Link>
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ---- questions ---- */}
      <section className="section white">
        <div className="wrap">
          <div className="section-head center">
            <span className="eyebrow">Questions</span>
            <h2 className="h2">What carriers ask first.</h2>
          </div>
          <div className="faq">
            {QS.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ---- close ---- */}
      <section className="close">
        <div className="wrap">
          <h2 className="h2">Run next week from one screen.</h2>
          <p className="lede">Set up in an afternoon. Bring your trucks, drivers and customers in from a spreadsheet.</p>
          <div className="actions">
            <Link className="btn btn-primary" href="/signup">
              Start free <Arrow />
            </Link>
            <Link className="btn btn-on-dark" href="/pricing">
              See pricing
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
