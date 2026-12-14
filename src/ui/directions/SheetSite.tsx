"use client";

import { useEffect, useRef } from "react";
import "./sheet.css";
import "./sheet-site.css";

/**
 * SHEET — the website, with the motion and the colour.
 *
 * The motion is driven here rather than by CSS scroll timelines, because
 * those are still uneven across browsers and this has to behave the same for
 * everyone who looks at it. It is three small jobs:
 *
 *   1. Reveal each block once, as it arrives. Once — a page that re-animates
 *      when you scroll back up is a page that is pleased with itself.
 *   2. Draw the amber line down the route as you move through it.
 *   3. Light the step you have reached.
 *
 * All of it checks prefers-reduced-motion first, and the CSS turns itself off
 * under the same query, so nothing depends on this file running.
 */

const STEPS = [
  ["01", "Book", "Drop the rate confirmation in and the load fills itself — broker, stops, dates, rate. Check it and book it."],
  ["02", "Dispatch", "A board of who is where, which truck is free, and who is closest to the pickup. One click sends it to the driver's phone."],
  ["03", "Deliver", "The driver works offline, photographs the POD at the dock, and the load moves on by itself when the paperwork lands."],
  ["04", "Invoice", "The invoice and the packet — rate con, BOL, POD, receipts — are ready the moment the load is delivered. Send it to the broker or the factor."],
  ["05", "Pay", "The week closes itself: per mile, percentage or hourly, with deductions and advances, and a statement the driver can read on their phone."],
  ["06", "Know", "Profit per load, per truck, per driver and per lane. Fuel, IFTA and what the shop costs, counted against the miles that earned it."],
] as const;

export function SheetSite() {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (el === null) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.querySelectorAll(".rise").forEach((n) => n.classList.add("in"));
      return;
    }

    const seen = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("in");
          seen.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.1 },
    );
    el.querySelectorAll(".rise").forEach((n) => seen.observe(n));

    const spine = el.querySelector<HTMLElement>(".spine");
    const fill = el.querySelector<HTMLElement>(".spine i");
    const stops = Array.from(el.querySelectorAll<HTMLElement>(".stop"));

    let frame = 0;
    const onScroll = () => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (spine !== null && fill !== null) {
          const box = spine.getBoundingClientRect();
          // How far the reading line (55% down the window) has travelled
          // through the route, clamped to the route itself.
          const mark = window.innerHeight * 0.55;
          const p = (mark - box.top) / box.height;
          fill.style.setProperty("--p", String(Math.min(1, Math.max(0, p))));
        }
        for (const stop of stops) {
          const box = stop.getBoundingClientRect();
          stop.classList.toggle("on", box.top < window.innerHeight * 0.62);
        }
      });
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);

    return () => {
      seen.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className="w-sheet site" ref={root}>
      {/* The reveal starts hidden, so without this a page whose script never
          runs would be a page with holes in it. The content is the point; the
          motion is not. */}
      <noscript>
        <style>{".w-sheet .rise{opacity:1;transform:none}"}</style>
      </noscript>

      <div className="top">
        <div className="mark">TruckMates</div>
        <nav>
          <a href="#">Pricing</a>
          <a href="#">Sign in</a>
          <button className="start">Start free</button>
        </nav>
      </div>

      <div className="lede">
        <div className="eyebrow">
          <span>Dispatch · Billing · Settlement</span>
          <i />
        </div>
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

        {/* The first colour on the page, and every bit of it means what it
            means inside the product. */}
        <div className="manifest">
          <div>
            <div className="k">In transit</div>
            <div className="v">7</div>
          </div>
          <div className="amber">
            <div className="k">Running late</div>
            <div className="v">1</div>
          </div>
          <div className="green">
            <div className="k">Delivered this week</div>
            <div className="v">23</div>
          </div>
          <div>
            <div className="k">Ready to bill</div>
            <div className="v">$18,450</div>
          </div>
        </div>
      </div>

      {/* The product, not a description of it. The rows arrive in order
          because that is how a morning fills up. */}
      <div className="proof">
        <div className="chrome">
          <span>Today · Prairie Line Transport</span>
          <span>Wed 25 Nov</span>
        </div>
        <div className="pline a rise">
          <div className="body">
            <div className="k">New load · from rate con</div>
            <div className="t">
              Northline Logistics · Dallas, TX → Atlanta, GA · <span className="m">$2,850.00</span>
            </div>
          </div>
          <button className="go">Review</button>
        </div>
        <div className="pline g rise" style={{ ["--i" as string]: 1 }}>
          <div className="body">
            <div className="k">Invoice ready</div>
            <div className="t">
              <span className="m">#1042</span> · Bluestem Freight ·{" "}
              <span className="m">$3,120.00</span>
            </div>
          </div>
          <button className="go">Send</button>
        </div>
        <div className="pline r rise" style={{ ["--i" as string]: 2 }}>
          <div className="body">
            <div className="k">Detention</div>
            <div className="t">
              <span className="m">#1038</span> · waited 3h 40m at Harbor Foods DC 12 ·{" "}
              <span className="m">$125.00</span>
            </div>
          </div>
          <button className="go">Add charge</button>
        </div>
      </div>

      <div className="route">
        <div className="routehead rise">One run, start to finish</div>
        <div className="spine">
          <i />
        </div>
        {STEPS.map(([no, name, text]) => (
          <div className="stop" key={no}>
            <div className="no">{no}</div>
            <h3>{name}</h3>
            <p>{text}</p>
          </div>
        ))}
      </div>

      <div className="price">
        <div className="rise">
          <div className="k">Built for</div>
          <div className="v">5—50</div>
          <div className="s">trucks. Owner, dispatcher, accounting, driver.</div>
        </div>
        <div className="rise" style={{ ["--i" as string]: 1 }}>
          <div className="k">Price</div>
          <div className="v">$99</div>
          <div className="s">a month. 5 trucks included, then $12 a truck. Unlimited users.</div>
        </div>
        <div className="rise" style={{ ["--i" as string]: 2 }}>
          <div className="k">Trial</div>
          <div className="v">14</div>
          <div className="s">days. No card, nothing to cancel.</div>
        </div>
      </div>

      <div className="close">
        <h2>Run the week from one screen.</h2>
        <div>
          <button className="start">Start free</button>
          <span className="terms">14 DAYS · NO CARD · NOTHING TO CANCEL</span>
        </div>
      </div>
    </div>
  );
}
