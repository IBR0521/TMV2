import "./sheet.css";

/**
 * World 1 — SHEET, on both surfaces.
 *
 * The content is identical to the approved Today screen and to the live
 * marketing page on purpose: what changes here is the design, and nothing
 * else, so the three worlds can be judged against each other.
 */

const NAV = [
  ["Today", "6"],
  ["Loads", ""],
  ["Dispatch", ""],
  ["Billing", ""],
  ["Driver pay", ""],
  ["Fleet", ""],
  ["Costs", ""],
  ["Customers", ""],
  ["Reports", ""],
  ["Settings", ""],
] as const;

function Rail() {
  return (
    <div className="rail">
      <div className="mark">TruckMates</div>
      <nav className="nav">
        {NAV.map(([name, count]) => (
          <a key={name} href="#" className={name === "Today" ? "on" : undefined}>
            <span>{name}</span>
            {count === "" ? null : <span className="n">{count}</span>}
          </a>
        ))}
      </nav>
      <div className="who">
        <b>Prairie Line Transport</b>
        Owner
      </div>
    </div>
  );
}

export function SheetToday() {
  return (
    <div className="w-sheet">
      <Rail />
      <div className="sheet">
        <div className="masthead">
          <h1>Today</h1>
          <div className="date">WED 25 NOV 2026</div>
        </div>

        <div className="figures">
          <div className="fig">
            <div className="k">In transit</div>
            <div className="v">7</div>
            <div className="s late">1 running late</div>
          </div>
          <div className="fig">
            <div className="k">Delivered this week</div>
            <div className="v">23</div>
            <div className="s">$61,940 revenue</div>
          </div>
          <div className="fig">
            <div className="k">Ready to bill</div>
            <div className="v">$18,450</div>
            <div className="s">6 loads</div>
          </div>
          <div className="fig">
            <div className="k">Overdue</div>
            <div className="v">$4,100</div>
            <div className="s late">2 invoices</div>
          </div>
        </div>

        <div className="two">
          <div>
            <section className="block">
              <header>
                <h2>
                  Needs you <span>6</span>
                </h2>
                <a className="more" href="#">
                  View all
                </a>
              </header>
              <div className="rows">
                <div className="row">
                  <div className="kind">New load</div>
                  <div className="what">
                    Northline Logistics
                    <span className="sep">·</span>
                    Dallas, TX → Atlanta, GA
                    <span className="sep">·</span>
                    <span className="money">$2,850.00</span>
                  </div>
                  <button className="do first">Review</button>
                </div>
                <div className="row">
                  <div className="kind">Invoice ready</div>
                  <div className="what">
                    <span className="num">#1042</span>
                    <span className="sep">·</span>
                    Bluestem Freight
                    <span className="sep">·</span>
                    <span className="money">$3,120.00</span>
                    <span className="quiet"> to Ridgeway Factoring</span>
                  </div>
                  <button className="do">Send</button>
                </div>
                <div className="row">
                  <div className="kind">Detention</div>
                  <div className="what">
                    <span className="num">#1038</span>
                    <span className="sep">·</span>
                    waited 3h 40m at Harbor Foods DC 12
                    <span className="sep">·</span>
                    <span className="money">$125.00</span>
                  </div>
                  <button className="do">Add charge</button>
                </div>
                <div className="row">
                  <div className="kind">Needs a driver</div>
                  <div className="what">
                    <span className="num">#1045</span>
                    <span className="sep">·</span>
                    Memphis → Chicago
                    <span className="sep">·</span>
                    tomorrow 08:00
                    <span className="quiet"> · suggested: Marcus Reed</span>
                  </div>
                  <button className="do">Assign</button>
                </div>
                <div className="row">
                  <div className="kind">Document</div>
                  <div className="what">
                    Luis Ortega
                    <span className="sep">·</span>
                    medical card expires Dec 2
                  </div>
                  <button className="do">Remind</button>
                </div>
                <div className="row">
                  <div className="kind">POD unreadable</div>
                  <div className="what">
                    <span className="num">#1036</span>
                    <span className="sep">·</span>
                    Kim Pham
                    <span className="sep">·</span>
                    page 2 is blurry
                  </div>
                  <button className="do">Ask for retake</button>
                </div>
              </div>
            </section>
          </div>

          <div>
            <section className="block">
              <header>
                <h2>Trucks</h2>
                <a className="more" href="#">
                  Dispatch board
                </a>
              </header>
              <div className="rows">
                <div className="truck">
                  <div>
                    <div className="unit">UNIT 117</div>
                    <div className="driver">Luis Ortega</div>
                  </div>
                  <div>
                    <div className="state">In transit</div>
                    <div className="where">Atlanta, ETA 14:30</div>
                  </div>
                </div>
                <div className="truck">
                  <div>
                    <div className="unit">UNIT 121</div>
                    <div className="driver">Kim Pham</div>
                  </div>
                  <div>
                    <div className="state late">45 min late</div>
                    <div className="where">Chicago, ETA 16:15</div>
                  </div>
                </div>
                <div className="truck">
                  <div>
                    <div className="unit">UNIT 112</div>
                    <div className="driver">Marcus Reed</div>
                  </div>
                  <div>
                    <div className="state">Available</div>
                    <div className="where">Memphis, TN</div>
                  </div>
                </div>
                <div className="truck">
                  <div>
                    <div className="unit">UNIT 104</div>
                    <div className="driver">Andre Wilson</div>
                  </div>
                  <div>
                    <div className="state">Available</div>
                    <div className="where">Atlanta, GA</div>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

const STEPS = [
  ["01", "Book", "Drop the rate confirmation in and the load fills itself — broker, stops, dates, rate. Check it and book it."],
  ["02", "Dispatch", "A board of who is where, which truck is free, and who is closest to the pickup. One click sends it to the driver's phone."],
  ["03", "Deliver", "The driver works offline, photographs the POD at the dock, and the load moves on by itself when the paperwork lands."],
  ["04", "Invoice", "The invoice and the packet — rate con, BOL, POD, receipts — are ready the moment the load is delivered."],
  ["05", "Pay", "The week closes itself: per mile, percentage or hourly, with deductions and advances, and a statement the driver can read."],
  ["06", "Know", "Profit per load, per truck, per driver and per lane. Fuel, IFTA and what the shop costs, against the miles that earned it."],
] as const;

export function SheetSite() {
  return (
    <div className="w-sheet site">
      <div className="top">
        <div className="mark">TruckMates</div>
        <nav>
          <a href="#">Pricing</a>
          <a href="#">Sign in</a>
          <button className="start">Start free</button>
        </nav>
      </div>

      <div className="lede">
        <h1>
          The whole job, in one place.
          <br />
          <em>Load to invoice to driver pay.</em>
        </h1>
        <p>
          Dispatch, billing and settlement software for US carriers with 5 to 50 trucks. Book the
          load, send the driver, get the POD off their phone, invoice the broker and pay the driver
          — without a spreadsheet in the middle of it.
        </p>
        <div className="acts">
          <button className="start">Start free</button>
          <span className="terms">14 DAYS · NO CARD · $99/MO FOR 5 TRUCKS</span>
        </div>
      </div>

      <div className="run">
        {STEPS.map(([no, name, text]) => (
          <div className="step" key={no}>
            <div className="no">{no}</div>
            <h3>{name}</h3>
            <p>{text}</p>
          </div>
        ))}
      </div>

      <div className="price">
        <div>
          <div className="k">Built for</div>
          <div className="v">5—50</div>
          <div className="s">trucks. Owner, dispatcher, accounting, driver.</div>
        </div>
        <div>
          <div className="k">Price</div>
          <div className="v">$99</div>
          <div className="s">a month. 5 trucks included, then $12 a truck. Unlimited users.</div>
        </div>
        <div>
          <div className="k">Trial</div>
          <div className="v">14</div>
          <div className="s">days. No card, nothing to cancel.</div>
        </div>
      </div>
    </div>
  );
}
