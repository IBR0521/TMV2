import "./board.css";

/** World 2 — BOARD, on both surfaces. Same content as the approved screens. */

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

export function BoardToday() {
  return (
    <div className="w-board">
      <Rail />
      <div className="main">
        <div className="head">
          <div>
            <h1>Today</h1>
            <div className="date">WED 25 NOV 2026</div>
          </div>
          <button className="new">New load</button>
        </div>

        <div className="tape">
          <div className="cell warn">
            <div className="k">In transit</div>
            <div className="v">7</div>
            <div className="s">1 running late</div>
          </div>
          <div className="cell">
            <div className="k">Delivered this week</div>
            <div className="v">23</div>
            <div className="s">$61,940 revenue</div>
          </div>
          <div className="cell">
            <div className="k">Ready to bill</div>
            <div className="v">$18,450</div>
            <div className="s">6 loads</div>
          </div>
          <div className="cell bad">
            <div className="k">Overdue</div>
            <div className="v">$4,100</div>
            <div className="s">2 invoices</div>
          </div>
        </div>

        <div className="cols">
          <div className="col">
            <div className="colhead">
              <h2>Needs you · 6</h2>
              <a href="#">View all</a>
            </div>

            <div className="line late">
              <div className="body">
                <div className="k">New load · from rate con</div>
                <div className="t">
                  Northline Logistics · Dallas, TX → Atlanta, GA ·{" "}
                  <span className="money">$2,850</span>
                </div>
              </div>
              <button className="act go">Review</button>
            </div>

            <div className="line clear">
              <div className="body">
                <div className="k">Invoice ready</div>
                <div className="t">
                  <span className="money">#1042</span> · Bluestem Freight ·{" "}
                  <span className="money">$3,120</span>{" "}
                  <span className="quiet">to Ridgeway Factoring</span>
                </div>
              </div>
              <button className="act">Send</button>
            </div>

            <div className="line risk">
              <div className="body">
                <div className="k">Detention</div>
                <div className="t">
                  <span className="money">#1038</span> · waited 3h 40m at Harbor Foods DC 12 ·{" "}
                  <span className="money">$125</span>
                </div>
              </div>
              <button className="act">Add charge</button>
            </div>

            <div className="line late">
              <div className="body">
                <div className="k">Needs a driver</div>
                <div className="t">
                  <span className="money">#1045</span> · Memphis → Chicago · tomorrow 08:00{" "}
                  <span className="quiet">· suggested: Marcus Reed</span>
                </div>
              </div>
              <button className="act">Assign</button>
            </div>

            <div className="line">
              <div className="body">
                <div className="k">Document expiring</div>
                <div className="t">Luis Ortega · medical card · expires Dec 2</div>
              </div>
              <button className="act">Remind</button>
            </div>

            <div className="line">
              <div className="body">
                <div className="k">POD unreadable</div>
                <div className="t">
                  <span className="money">#1036</span> · Kim Pham · page 2 is blurry
                </div>
              </div>
              <button className="act">Ask for retake</button>
            </div>
          </div>

          <div className="col">
            <div className="colhead">
              <h2>Trucks</h2>
              <a href="#">Dispatch board</a>
            </div>

            <div className="truck rolling">
              <div>
                <div className="unit">117</div>
                <div className="driver">Luis Ortega</div>
              </div>
              <div>
                <div className="state">In transit</div>
                <div className="where">Atlanta, ETA 14:30</div>
              </div>
            </div>
            <div className="truck late">
              <div>
                <div className="unit">121</div>
                <div className="driver">Kim Pham</div>
              </div>
              <div>
                <div className="state">45 min late</div>
                <div className="where">Chicago, ETA 16:15</div>
              </div>
            </div>
            <div className="truck clear">
              <div>
                <div className="unit">112</div>
                <div className="driver">Marcus Reed</div>
              </div>
              <div>
                <div className="state">Available</div>
                <div className="where">Memphis, TN</div>
              </div>
            </div>
            <div className="truck clear">
              <div>
                <div className="unit">104</div>
                <div className="driver">Andre Wilson</div>
              </div>
              <div>
                <div className="state">Available</div>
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
  ["02", "Dispatch", "Who is where, which truck is free, and who is closest to the pickup. One click sends it to the driver's phone."],
  ["03", "Deliver", "The driver works offline, photographs the POD at the dock, and the load moves on by itself."],
  ["04", "Invoice", "The invoice and the packet — rate con, BOL, POD, receipts — ready the moment the load is delivered."],
  ["05", "Pay", "The week closes itself: per mile, percentage or hourly, with deductions and advances."],
  ["06", "Know", "Profit per load, per truck, per driver and per lane, against the miles that earned it."],
] as const;

export function BoardSite() {
  return (
    <div className="w-board site">
      <div className="top">
        <div className="mark">TruckMates</div>
        <nav>
          <a href="#">Pricing</a>
          <a href="#">Sign in</a>
          <button className="new">Start free</button>
        </nav>
      </div>

      <div className="hero">
        <div className="eyebrow">For US carriers · 5 to 50 trucks</div>
        <h1>Everything that happens to a load, on one board.</h1>
        <p>
          Dispatch, billing and settlement. Book the load, send the driver, get the POD off their
          phone, invoice the broker and pay the driver — without a spreadsheet in the middle of it.
        </p>
        <div className="acts">
          <button className="new">Start free</button>
          <span className="terms">14 DAYS · NO CARD · $99/MO FOR 5 TRUCKS</span>
        </div>
      </div>

      {/* The product is the hero. Shown, not described. */}
      <div className="show">
        <div className="bar">
          <span>Today · Prairie Line Transport</span>
          <span>Wed 25 Nov</span>
        </div>
        <div className="line late">
          <div className="body">
            <div className="k">New load · from rate con</div>
            <div className="t">
              Northline Logistics · Dallas, TX → Atlanta, GA ·{" "}
              <span className="money">$2,850</span>
            </div>
          </div>
          <button className="act go">Review</button>
        </div>
        <div className="line clear">
          <div className="body">
            <div className="k">Invoice ready</div>
            <div className="t">
              <span className="money">#1042</span> · Bluestem Freight ·{" "}
              <span className="money">$3,120</span>
            </div>
          </div>
          <button className="act">Send</button>
        </div>
        <div className="line risk">
          <div className="body">
            <div className="k">Detention</div>
            <div className="t">
              <span className="money">#1038</span> · waited 3h 40m at Harbor Foods DC 12 ·{" "}
              <span className="money">$125</span>
            </div>
          </div>
          <button className="act">Add charge</button>
        </div>
      </div>

      <div className="stepswrap">
        <div className="steps">
          {STEPS.map(([no, name, text]) => (
            <div key={no}>
              <div className="no">{no}</div>
              <h3>{name}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
