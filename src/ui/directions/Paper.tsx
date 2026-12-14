import "./paper.css";

/** World 3 — PAPER, on both surfaces. Same content as the approved screens. */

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

export function PaperToday() {
  return (
    <div className="w-paper">
      <Rail />
      <div className="main">
        <div className="formhead">
          <div>
            <h1>Today</h1>
            <div className="date">Wednesday 25 November 2026</div>
          </div>
          <button className="new">New load</button>
        </div>

        <div className="band">
          <div className="box">
            <div className="k">In transit</div>
            <div className="v">7</div>
            <div className="s flag">1 running late</div>
          </div>
          <div className="box">
            <div className="k">Delivered this week</div>
            <div className="v">23</div>
            <div className="s">$61,940 revenue</div>
          </div>
          <div className="box">
            <div className="k">Ready to bill</div>
            <div className="v">$18,450</div>
            <div className="s">6 loads</div>
          </div>
          <div className="box">
            <div className="k">Overdue</div>
            <div className="v">$4,100</div>
            <div className="s flag">2 invoices</div>
          </div>
        </div>

        <div className="cols">
          <div className="sheet">
            <div className="sheethead">
              <h2>Needs you · 6</h2>
              <a href="#">View all</a>
            </div>

            <div className="item">
              <div className="k">New load</div>
              <div className="t">
                Northline Logistics · Dallas, TX → Atlanta, GA ·{" "}
                <span className="money">$2,850.00</span>
              </div>
              <button className="btn stamp">Review</button>
            </div>
            <div className="item">
              <div className="k">Invoice ready</div>
              <div className="t">
                <span className="money">#1042</span> · Bluestem Freight ·{" "}
                <span className="money">$3,120.00</span>{" "}
                <span className="quiet">to Ridgeway Factoring</span>
              </div>
              <button className="btn">Send</button>
            </div>
            <div className="item">
              <div className="k">Detention</div>
              <div className="t">
                <span className="money">#1038</span> · waited 3h 40m at Harbor Foods DC 12 ·{" "}
                <span className="money">$125.00</span>
              </div>
              <button className="btn">Add charge</button>
            </div>
            <div className="item">
              <div className="k">Needs a driver</div>
              <div className="t">
                <span className="money">#1045</span> · Memphis → Chicago · tomorrow 08:00{" "}
                <span className="quiet">· suggested: Marcus Reed</span>
              </div>
              <button className="btn">Assign</button>
            </div>
            <div className="item">
              <div className="k">Document</div>
              <div className="t">Luis Ortega · medical card · expires Dec 2</div>
              <button className="btn">Remind</button>
            </div>
            <div className="item">
              <div className="k">POD unreadable</div>
              <div className="t">
                <span className="money">#1036</span> · Kim Pham · page 2 is blurry
              </div>
              <button className="btn">Ask for retake</button>
            </div>
          </div>

          <div className="sheet">
            <div className="sheethead">
              <h2>Trucks</h2>
              <a href="#">Dispatch board</a>
            </div>
            <div className="truck">
              <div>
                <div className="unit">Unit 117</div>
                <div className="driver">Luis Ortega</div>
              </div>
              <div>
                <div className="state">In transit</div>
                <div className="where">Atlanta, ETA 14:30</div>
              </div>
            </div>
            <div className="truck">
              <div>
                <div className="unit">Unit 121</div>
                <div className="driver">Kim Pham</div>
              </div>
              <div>
                <div className="state flag">45 min late</div>
                <div className="where">Chicago, ETA 16:15</div>
              </div>
            </div>
            <div className="truck">
              <div>
                <div className="unit">Unit 112</div>
                <div className="driver">Marcus Reed</div>
              </div>
              <div>
                <div className="state ok">Available</div>
                <div className="where">Memphis, TN</div>
              </div>
            </div>
            <div className="truck">
              <div>
                <div className="unit">Unit 104</div>
                <div className="driver">Andre Wilson</div>
              </div>
              <div>
                <div className="state ok">Available</div>
                <div className="where">Atlanta, GA</div>
              </div>
            </div>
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

export function PaperSite() {
  return (
    <div className="w-paper site">
      <div className="top">
        <div className="mark">TruckMates</div>
        <nav>
          <a href="#">Pricing</a>
          <a href="#">Sign in</a>
          <button className="new">Start free</button>
        </nav>
      </div>

      <div className="hero">
        <div className="rule">Dispatch · Billing · Settlement</div>
        <h1>The whole job, on one piece of paper.</h1>
        <p>
          Software for US carriers with 5 to 50 trucks. Book the load, send the driver, get the POD
          off their phone, invoice the broker and pay the driver — without a spreadsheet in the
          middle of it.
        </p>
        <div className="acts">
          <button className="new">Start free</button>
          <span className="terms">14 days · no card · $99 a month for 5 trucks</span>
        </div>
      </div>

      <div className="run">
        <div className="runhead">One run, start to finish</div>
        {STEPS.map(([no, name, text]) => (
          <div className="step" key={no}>
            <div className="no">{no}</div>
            <h3>{name}</h3>
            <p>{text}</p>
          </div>
        ))}
      </div>

      <div className="pricewrap">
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
    </div>
  );
}
