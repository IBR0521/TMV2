"use client";

import { useEffect, useRef, useState } from "react";
import { LaneMap } from "./LaneMap";
import "./haul.css";

/**
 * HAUL — the website at full length.
 *
 * Eleven bands, not a hero and a list: nav, hero, a ticker that never stops,
 * the figures, what Friday costs now, the product shown while the reasons
 * scroll past it, what it replaces, the price, the questions everyone asks,
 * the close, the foot.
 *
 * Motion, and why each one is here:
 *   · the lane ticker runs continuously, because freight does
 *   · blocks arrive on a wipe rather than a fade, like a sheet off a press
 *   · the product screen changes as you read past each step, so the thing
 *     being described is the thing on screen
 *   · the amber rule draws itself once, on arrival
 * Nothing else moves. All of it stops under prefers-reduced-motion, and the
 * page reads with no script at all.
 */

const LANES = [
  ["Dallas, TX", "Atlanta, GA", "$2,850"],
  ["Memphis, TN", "Chicago, IL", "$1,940"],
  ["Laredo, TX", "Kansas City, MO", "$3,120"],
  ["Fresno, CA", "Denver, CO", "$2,480"],
  ["Savannah, GA", "Columbus, OH", "$2,015"],
  ["Lakeland, FL", "Charlotte, NC", "$1,260"],
] as const;

const PAINS = [
  [
    "Friday night",
    "The week is closed with a spreadsheet",
    "Rates in one tab, driver miles in another, fuel receipts in a shoebox. Three hours to find out what the week made, and it is wrong by Monday.",
  ],
  [
    "Tuesday, 11am",
    "The broker rings about a POD",
    "It is on a driver's phone, in a text, two hundred messages up. The invoice waits for it, and so does the money.",
  ],
  [
    "Every settlement",
    "The driver disputes the pay",
    "Nobody can show the arithmetic, so the argument is about trust instead of numbers. You pay it to keep the truck.",
  ],
  [
    "Month end",
    "Nobody knows which lane made money",
    "Revenue per load is easy. Revenue per load, minus that driver's pay, minus that truck's fuel, is the number nobody has.",
  ],
] as const;

const SCREENS = [
  {
    name: "Book",
    say: "Drop the rate confirmation in. Broker, stops, dates and rate come off it, checked by arithmetic before you ever see them.",
    chrome: ["Load #1047 · from rate con", "Read in 4s"],
    rows: [
      ["a", "Broker", "Northline Logistics · MC 884210", "Confirm"],
      ["g", "Stops", "Dallas, TX → Atlanta, GA · 2 stops", ""],
      ["g", "Rate", "$2,850.00 · 790 mi · $3.61/mi", ""],
    ],
  },
  {
    name: "Dispatch",
    say: "Who is where, which truck is free, who is closest to the pickup. One click puts it on the driver's phone.",
    chrome: ["Dispatch · 4 trucks", "Wed 25 Nov"],
    rows: [
      ["g", "Unit 112", "Marcus Reed · Memphis, TN · available", "Assign"],
      ["a", "Unit 121", "Kim Pham · Chicago · 45 min late", ""],
      ["g", "Unit 104", "Andre Wilson · Atlanta, GA · available", ""],
    ],
  },
  {
    name: "Deliver",
    say: "The driver works with no signal. The POD is photographed at the dock and the load moves itself on when the paperwork lands.",
    chrome: ["Load #1041 · in transit", "Offline · 2 queued"],
    rows: [
      ["g", "Arrived", "Lone Star Packaging · 08:12", ""],
      ["g", "BOL", "Photographed at the dock · uploading", ""],
      ["a", "Delivery", "Harbor Foods DC 12 · ETA 14:30", "Track"],
    ],
  },
  {
    name: "Invoice",
    say: "The invoice and the whole packet — rate con, BOL, POD, receipts — are ready the moment it is delivered. Broker or factor.",
    chrome: ["Invoice #1042 · draft", "Ready to send"],
    rows: [
      ["g", "Linehaul", "$2,520.00", ""],
      ["g", "Fuel surcharge", "$192.00", ""],
      ["a", "Total", "$2,712.00 · packet 4 pages", "Send"],
    ],
  },
  {
    name: "Pay",
    say: "The week closes itself. Per mile, percentage or hourly, with deductions and advances, and a statement the driver can read.",
    chrome: ["Settlement · week to 25 Nov", "Luis Ortega"],
    rows: [
      ["g", "6 loads", "4,180 mi · $0.62/mi", ""],
      ["r", "Deductions", "−$180.00 · advance, escrow", ""],
      ["a", "Net pay", "$2,411.60", "Approve"],
    ],
  },
  {
    name: "Know",
    say: "Profit per load, per truck, per driver, per lane — with fuel, IFTA and the shop counted against the miles that earned it.",
    chrome: ["Lanes · last 90 days", "Prairie Line"],
    rows: [
      ["g", "Dallas → Atlanta", "14 loads · $1,549 avg profit", ""],
      ["a", "Memphis → Chicago", "9 loads · $412 avg profit", "Look"],
      ["r", "Laredo → KC", "6 loads · −$88 avg profit", ""],
    ],
  },
] as const;

const SWAPS = [
  ["The spreadsheet", "One screen for the week", "Loads, money and miles in the same place, so the week does not have to be rebuilt every Friday to be read."],
  ["The shoebox", "Paperwork that files itself", "The rate con, the BOL, the POD and the fuel receipts attach to the load they belong to, the moment they exist."],
  ["The group chat", "A driver app that works with no signal", "It queues at the dock, in the yard, in the mountains, and syncs when there is a bar. Nothing is retyped."],
] as const;

const QS = [
  ["Do I have to move everything at once?", "No. Bring in your trucks, drivers and customers from a spreadsheet, run one week alongside what you do now, and keep going when you believe it."],
  ["What if the rate confirmation is a photograph?", "It is read the same way. If the arithmetic on it does not add up, it is refused rather than guessed at, and the figures it did read are still there to use."],
  ["Does the driver need to be good with a phone?", "Four buttons: arrived, left, photograph, done. It works offline and it does not ask them to type."],
  ["Who else can see my loads?", "Nobody. Every row in the database is fenced to your company and checked on the way out, not just hidden in the screen."],
] as const;

/**
 * The showcase owns the only state on the page, and it owns it alone.
 *
 * This is not tidiness. The reveal below is applied to the DOM by hand, and
 * React rewrites className from the JSX on every render — so a setState
 * anywhere above these elements silently wipes the class that revealed them,
 * and the page stays blank with nothing in the console. Keeping the state
 * down here means nothing above it ever re-renders.
 */
function Showcase() {
  const [live, setLive] = useState(0);

  useEffect(() => {
    const steps = Array.from(document.querySelectorAll<HTMLElement>(".haul .showcase .step"));
    if (steps.length === 0) return;

    let frame = 0;
    const onScroll = () => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const mark = window.innerHeight * 0.44;
        let which = 0;
        steps.forEach((step, i) => {
          if (step.getBoundingClientRect().top <= mark) which = i;
        });
        setLive(which);
      });
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, []);

  const shown = SCREENS[live] ?? SCREENS[0]!;

  return (
    <div className="showcase">
      <div>
        {SCREENS.map((s, i) => (
          <div className={`step${i === live ? " on" : ""}`} key={s.name}>
            <h3>{s.name}</h3>
            <p>{s.say}</p>
          </div>
        ))}
      </div>

      <div className="rail">
        <div className="screen">
          <div className="chrome">
            <span>{shown.chrome[0]}</span>
            <span>{shown.chrome[1]}</span>
          </div>
          {shown.rows.map(([tone, k, t, go]) => (
            <div className={`row ${tone}`} key={k}>
              <div className="body">
                <div className="k">{k}</div>
                <div className="t">{t}</div>
              </div>
              {go === "" ? null : <button className="go">{go}</button>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Haul() {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (el === null) return;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) el.querySelectorAll(".cut").forEach((n) => n.classList.add("in"));

    if (still) return;

    /*
     * The thing being revealed cannot be the thing being watched.
     *
     * A hidden .cut is clipped to nothing, and IntersectionObserver measures
     * the clipped area — so it reports a ratio of zero forever and the
     * element is never revealed. It hides itself too well to be found. The
     * watched element is therefore the parent, which is never clipped.
     *
     * It reads better this way in any case: a band arrives as a band, its
     * pieces following each other on the stagger, rather than each line
     * tripping its own switch on the way up.
     */
    const groups = new Map<Element, Element[]>();
    for (const cut of el.querySelectorAll(".cut")) {
      const parent = cut.parentElement ?? el;
      const group = groups.get(parent);
      if (group === undefined) groups.set(parent, [cut]);
      else group.push(cut);
    }

    const seen = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          for (const cut of groups.get(entry.target) ?? []) cut.classList.add("in");
          seen.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.06 },
    );
    for (const parent of groups.keys()) seen.observe(parent);

    return () => seen.disconnect();
  }, []);

  return (
    <div className="haul" ref={root}>
      <noscript>
        <style>{".haul .cut{clip-path:none;transform:none}"}</style>
      </noscript>
      <div className="grain" />

      <div className="nav">
        <div className="mark">TruckMates</div>
        <div className="links">
          <a href="#price">Price</a>
          <a href="#how">How it works</a>
          <a href="#in">Sign in</a>
          <button className="plate">Start free</button>
        </div>
      </div>

      {/* ---- hero ---- */}
      <div className="band">
        <div className="wrap hero">
          <div className="tag">
            <span>Dispatch · Billing · Settlement</span>
            <i />
          </div>
          <h1 className="display cut">Every load, all the way to the money.</h1>
          <p className="say cut" style={{ ["--i" as string]: 1 }}>
            TruckMates runs the whole job for US carriers with 5 to 50 trucks. Book the load off
            the rate con, send the driver, get the POD off their phone at the dock, invoice the
            broker and pay the driver — without a spreadsheet in the middle of it.
          </p>
          <div className="acts cut" style={{ ["--i" as string]: 2 }}>
            <button className="plate">Start free</button>
            <button className="plate ghost">See the price</button>
            <span className="fine">14 DAYS · NO CARD · $99/MO FOR 5 TRUCKS</span>
          </div>
        </div>

        <div className="lanes">
          <div className="track">
            {[...LANES, ...LANES].map(([from, to, rate], i) => (
              <span key={`${from}-${i}`}>
                {from} <b>→</b> {to} <b>{rate}</b>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* ---- the figures, on a whole band of colour ---- */}
      <div className="band pine">
        <div className="wrap figs">
          <div className="cut">
            <div className="k">Built for</div>
            <div className="v">5—50</div>
            <div className="s">trucks. Owner, dispatcher, accounting and driver, one price.</div>
          </div>
          <div className="cut" style={{ ["--i" as string]: 1 }}>
            <div className="k">A rate con, read in</div>
            <div className="v">4s</div>
            <div className="s">Broker, stops, dates and rate, checked before you see them.</div>
          </div>
          <div className="cut" style={{ ["--i" as string]: 2 }}>
            <div className="k">Driver app works</div>
            <div className="v">offline</div>
            <div className="s">Queues at the dock and syncs when there is a bar.</div>
          </div>
          <div className="cut" style={{ ["--i" as string]: 3 }}>
            <div className="k">Your data stays</div>
            <div className="v">yours</div>
            <div className="s">Fenced per company in the database, not just hidden on screen.</div>
          </div>
        </div>
      </div>

      {/* ---- where the trucks are ---- */}
      <div className="band deep">
        <div className="wrap sec">
          <div className="sechead">
            <div className="tag">Last 90 days</div>
            <h2 className="display cut">Six lanes, one of them running right now.</h2>
          </div>
          <div className="mapwrap cut">
            <LaneMap />
            <div className="maplegend">
              <div className="on">
                <i />
                Load #1047 · Dallas &rarr; Atlanta · in transit
              </div>
              <div>
                <i />
                Lanes run in the last 90 days
              </div>
              <div>
                <i style={{ background: "transparent" }} />
                Geocoded once and reused — never re-billed
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ---- what the reader does, shown rather than claimed ---- */}
      <div className="band">
        <div className="wrap sec">
          <div className="sechead">
            <div className="tag">The trick</div>
            <h2 className="display cut">A broker sends this. You get a booked load.</h2>
          </div>

          <div className="read">
            <div className="sheet cut">
              <div className="sheethead">
                <div>
                  <div className="who">Northline Logistics</div>
                  <div className="what">Rate confirmation &amp; load tender</div>
                </div>
                <div className="ref">
                  REF GL-20918
                  <br />
                  MC 884210
                  <br />
                  25 NOV 2026
                </div>
              </div>

              <dl>
                <dt>Carrier</dt>
                <dd>Prairie Line Transport · MC 771043</dd>

                <dt>Broker</dt>
                <dd className="lift">
                  Northline Logistics LLC
                  <i>1</i>
                </dd>

                <dt>Pick up</dt>
                <dd className="lift">
                  Lone Star Packaging, Dallas TX 75212 · 26 NOV 08:00&ndash;12:00
                  <i>2</i>
                </dd>

                <dt>Deliver</dt>
                <dd className="lift">
                  Harbor Foods DC 12, Atlanta GA 30336 · 27 NOV 14:00
                  <i>2</i>
                </dd>

                <dt>Equipment</dt>
                <dd>53&apos; dry van · 42,000 lbs · no team</dd>

                <dt>Rate</dt>
                <dd className="lift">
                  USD 2,850.00 all in · 790 mi · detention after 2 hrs
                  <i>3</i>
                </dd>

                <dt>Terms</dt>
                <dd>Net 30 from receipt of signed POD and invoice</dd>
              </dl>

              <div className="sign">
                <span>Carrier signature</span>
                <span>Page 1 of 2</span>
              </div>
            </div>

            <div className="got">
              <span className="tag">Off it, in four seconds</span>

              <div className="line">
                <span className="n">1</span>
                <div>
                  <div className="k">Customer</div>
                  <div className="v">
                    Northline Logistics <span className="m">· MC 884210</span>
                  </div>
                </div>
              </div>

              <div className="line">
                <span className="n">2</span>
                <div>
                  <div className="k">Two stops, with their windows</div>
                  <div className="v">
                    Dallas, TX <span className="m">26 Nov 08:00</span> &rarr; Atlanta, GA{" "}
                    <span className="m">27 Nov 14:00</span>
                  </div>
                </div>
              </div>

              <div className="line">
                <span className="n">3</span>
                <div>
                  <div className="k">Rate, and what it works out at</div>
                  <div className="v">
                    <span className="m">$2,850.00</span> · 790 mi ·{" "}
                    <span className="m">$3.61/mi</span>
                  </div>
                </div>
              </div>

              <p className="checked">
                <b>Checked before you see it.</b> The stops are geocoded, the windows are stored in
                the facility&rsquo;s own time zone, and the rate is divided by the miles. If the
                arithmetic on the page does not add up, it is handed back rather than guessed at.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ---- picture two: one run, end to end ---- */}
      <div className="band">
        <div className="wrap sec">
          <div className="sechead">
            <div className="tag">Load #1047</div>
            <h2 className="display cut">And this is the whole of it, on one line.</h2>
          </div>

          <div className="run cut">
            <div className="runline">
              <div className="leg done">
                <span className="dot" />
                <span className="gap">214 mi</span>
                <div className="when">Thu 08:12 · on time</div>
                <div className="where">Dallas, TX</div>
                <div className="note">Loaded at Lone Star Packaging. BOL photographed at the dock.</div>
              </div>
              <div className="leg done">
                <span className="dot" />
                <span className="gap">398 mi</span>
                <div className="when">Thu 13:40</div>
                <div className="where">Shreveport, LA</div>
                <div className="note">Fuel stop. 118 gal, receipt attached to the load.</div>
              </div>
              <div className="leg now">
                <span className="dot" />
                <span className="gap">178 mi</span>
                <div className="when">Fri 06:05 · rolling</div>
                <div className="where">Birmingham, AL</div>
                <div className="note">Driver took their ten here. Still inside the window.</div>
              </div>
              <div className="leg">
                <span className="dot" />
                <div className="when">Fri 14:00 · booked</div>
                <div className="where">Atlanta, GA</div>
                <div className="note">Harbor Foods DC 12. Invoice and packet go out on the POD.</div>
              </div>
            </div>

            <div className="runfoot">
              <div>
                <div className="k">Paid by the broker</div>
                <div className="v">$2,850</div>
              </div>
              <div>
                <div className="k">Driver, at 62&cent;</div>
                <div className="v">$489.80</div>
              </div>
              <div>
                <div className="k">Fuel, actual</div>
                <div className="v act">$412.30</div>
              </div>
              <div>
                <div className="k">Left on the load</div>
                <div className="v good">$1,947.90</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ---- the problem ---- */}
      <div className="band bone">
        <div className="wrap sec">
          <div className="sechead">
            <div className="tag">The week now</div>
            <h2 className="display cut">You already run all of this. It just runs in four places.</h2>
          </div>
          <div className="pains">
            {PAINS.map(([when, head, body], i) => (
              <div className="pain cut" key={when} style={{ ["--i" as string]: i }}>
                <div className="when">{when}</div>
                <h3>{head}</h3>
                <p>{body}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ---- the product, while the reasons scroll ---- */}
      <div className="band" id="how">
        <div className="wrap sec">
          <div className="sechead">
            <div className="tag">One run</div>
            <h2 className="display cut">Rate con on Monday, driver paid on Friday.</h2>
          </div>

          <Showcase />
        </div>
      </div>

      {/* ---- what it replaces ---- */}
      <div className="band deep">
        <div className="wrap sec">
          <div className="sechead">
            <div className="tag">What goes away</div>
            <h2 className="display cut">Three things you can stop doing.</h2>
          </div>
          <div className="swap">
            {SWAPS.map(([out, head, body], i) => (
              <div className="cut" key={out} style={{ ["--i" as string]: i }}>
                <div className="out">{out}</div>
                <h3>{head}</h3>
                <p>{body}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ---- price ---- */}
      <div className="band bone" id="price">
        <div className="wrap sec">
          <div className="sechead">
            <div className="tag">The price</div>
            <h2 className="display cut">One number, and it does not go up when your team does.</h2>
          </div>
          <div className="price">
            <div className="cut">
              <div className="big">$99</div>
              <div className="per">a month · 5 trucks · then $12 a truck</div>
              <div style={{ marginTop: 34 }}>
                <button className="plate ink">Start free</button>
              </div>
            </div>
            <ul className="cut" style={{ ["--i" as string]: 1 }}>
              <li>
                <span className="n">01</span>
                <span>Unlimited users. Dispatchers and bookkeepers are not billed per seat.</span>
              </li>
              <li>
                <span className="n">02</span>
                <span>The driver app is included, on Android and on the web.</span>
              </li>
              <li>
                <span className="n">03</span>
                <span>Reading rate cons is included, up to your plan&rsquo;s monthly count.</span>
              </li>
              <li>
                <span className="n">04</span>
                <span>14 days free, no card. Nothing to cancel if you walk away.</span>
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* ---- questions ---- */}
      <div className="band">
        <div className="wrap sec">
          <div className="sechead">
            <div className="tag">Asked every time</div>
            <h2 className="display cut">The four questions carriers actually ask.</h2>
          </div>
          <div className="qs">
            {QS.map(([q, a], i) => (
              <div className="q cut" key={q} style={{ ["--i" as string]: i }}>
                <h3>{q}</h3>
                <p>{a}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ---- close ---- */}
      <div className="band amber">
        <div className="wrap close">
          <h2 className="display cut">Run next week from one screen.</h2>
          <div className="acts cut" style={{ ["--i" as string]: 1 }}>
            <button className="plate ink">Start free</button>
            <span className="fine" style={{ color: "#3d1d08" }}>
              14 DAYS · NO CARD · NOTHING TO CANCEL
            </span>
          </div>
        </div>
      </div>

      <div className="band">
        <div className="wrap foot">
          <div>
            <div className="mark" style={{ fontFamily: "var(--mono)", letterSpacing: "0.24em" }}>
              TRUCKMATES
            </div>
            <div className="tag" style={{ marginTop: 12 }}>
              Dispatch · Billing · Settlement
            </div>
          </div>
          <div className="cols">
            <div>
              <a href="#price">Price</a>
              <a href="#how">How it works</a>
              <a href="#in">Sign in</a>
            </div>
            <div>
              <a href="#terms">Terms</a>
              <a href="#privacy">Privacy</a>
              <a href="#contact">Contact</a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
