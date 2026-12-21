"use client";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import {
  AmountRow, AppShell, Board, BoardRow, Button, Cell, CellGroup, CellLabel, ChecklistRow, Columns, DateRange, DriverCaption, DriverCard,
  DriverKeyValue, DriverScreen, IconNavigate, InsetNote, ListRow, LoadBlock, MainColumn, PageHeader, Panel, PanelHeader, SideColumn,
  StatusChip, Timeline, UnassignedLoad,
} from "../index";
import { TodayPreview } from "../previews/TodayPreview";
import { Phone, Screen } from "../site/frames";
import script from "../../../scripts/video/script.json";
import "../site/site.css";
import "./video.css";

/**
 * The 45-second explainer (docs/video/explainer-45s.md).
 *
 * Every picture is the app's own kit, the same parts the approved screens and
 * the public site are made of; only the motion is new. Nothing here runs on a
 * clock of its own: the whole film is a function of one number, t, so
 * scripts/video/render.mjs can stop at any frame, photograph it and move on.
 * Opened in a browser without ?render it simply plays.
 *
 * The scenes are placed by the voice: scripts/video/voice.py measures every
 * line (and every word in it), and the plan below gives each scene the time
 * its line needs, so the pictures land on the words that name them.
 */

/* ---------------------------------------------------------------- timing */

type Word = { w: string; t: number };
type Line = { id: string; seconds: number; words: Word[] };
type Planned = { id: string; start: number; end: number; voice: number; seconds: number; words: Word[] };

export const TOTAL = 45;
const LEAD = 0.55; // a scene shows itself this long before its line starts
const MIN: Record<string, number> = { problem: 6.3, book: 7.2, dispatch: 5.4, deliver: 6.4, invoice: 5.2, pay: 4.9, close: 7.2 };

/** Estimated lines, so the page plays before any voice has been recorded. */
const GUESS: Line[] = [
  { id: "problem", seconds: 6.4, words: [] },
  { id: "book", seconds: 6.0, words: [] },
  { id: "dispatch", seconds: 3.2, words: [] },
  { id: "deliver", seconds: 4.4, words: [] },
  { id: "invoice", seconds: 3.2, words: [] },
  { id: "pay", seconds: 3.0, words: [] },
  { id: "close", seconds: 5.4, words: [] },
];

export function planFrom(lines: Line[]): Planned[] {
  const need = lines.map((l) => Math.max(MIN[l.id] ?? 5, LEAD + l.seconds + 0.7));
  const used = need.reduce((a, b) => a + b, 0);
  const spare = Math.max(TOTAL - used, 0);
  // Spare time goes to the scenes with the most to show, and the end card.
  const share: Record<string, number> = { problem: 0.1, book: 0.15, dispatch: 0.15, deliver: 0.15, invoice: 0.15, pay: 0.1, close: 0.2 };
  let at = 0;
  return lines.map((l, i) => {
    const d = (need[i] ?? 0) + spare * (share[l.id] ?? 0);
    const p = { id: l.id, start: at, end: at + d, voice: at + LEAD, seconds: l.seconds, words: l.words };
    at += d;
    return p;
  });
}

/* ---------------------------------------------------------------- easing */

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ramp = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const out = (x: number) => 1 - Math.pow(1 - clamp(x), 3);
const inOut = (x: number) => {
  const c = clamp(x);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** Rise in: opacity and a short lift, from time a over d seconds. */
function rise(t: number, a: number, d = 0.5, lift = 18): CSSProperties {
  const k = out(ramp(t, a, a + d));
  return { opacity: k, transform: `translateY(${(1 - k) * lift}px)` };
}

/** Scene-local helpers: lt is seconds since the scene started. */
type S = { lt: number; d: number; v: number; word: (w: string, fallback: number) => number };

function sceneOf(p: Planned, t: number): S {
  const v = p.voice - p.start;
  return {
    lt: t - p.start,
    d: p.end - p.start,
    v,
    // When a word is said, in scene time; or the guess, as a share of the line.
    word: (w, fallback) => {
      const hit = p.words.find((x) => x.w.toLowerCase().replace(/[^a-z0-9.]/g, "").startsWith(w.toLowerCase()));
      return v + (hit ? hit.t : fallback * p.seconds);
    },
  };
}

/* ---------------------------------------------------------------- pointer */

/** Finds the innermost element inside root whose whole text is exactly these words. */
function byText(root: HTMLElement, text: string): HTMLElement | null {
  let best: HTMLElement | null = null;
  root.querySelectorAll<HTMLElement>("*").forEach((el) => {
    if (el.closest(".v-pointer")) return;
    if (el.textContent?.trim() === text && (best === null || best.contains(el))) best = el;
  });
  return best;
}

type Stop = { at: number; to: string | [number, number] };

/**
 * A pointer (or a fingertip) that travels between elements named by their
 * text, arriving at each stop's time, and shows a ring at each click. It
 * measures where things are on every frame, so it lands on them wherever the
 * layout put them.
 */
function Pointer({ t, path, clicks, touch, zoom = 1 }: { t: number; path: Stop[]; clicks: number[]; touch?: boolean; zoom?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useRef(new Map<string, [number, number]>());
  useLayoutEffect(() => {
    const el = ref.current;
    const root = el?.parentElement;
    if (!el || !root) return;
    const box = root.getBoundingClientRect();
    const ratio = box.width / root.offsetWidth || 1;
    const spot = (to: Stop["to"]): [number, number] => {
      if (Array.isArray(to)) return to;
      const hit = to.startsWith(".") ? root.querySelector<HTMLElement>(to) : byText(root, to);
      if (!hit) return seen.current.get(to) ?? [root.offsetWidth / 2, root.offsetHeight / 2];
      const r = hit.getBoundingClientRect();
      const at: [number, number] = [(r.left + r.width / 2 - box.left) / ratio, (r.top + r.height / 2 - box.top) / ratio];
      seen.current.set(to, at);
      return at;
    };
    let i = 0;
    while (i < path.length - 1 && t >= (path[i + 1]?.at ?? Infinity)) i++;
    const a = spot(path[i]?.to ?? [0, 0]);
    let x = a[0];
    let y = a[1];
    const next = path[i + 1];
    if (next && t < next.at) {
      const b = spot(next.to);
      const k = inOut(ramp(t, next.at - 0.75, next.at));
      x = mix(a[0], b[0], k);
      y = mix(a[1], b[1], k);
    }
    el.style.transform = `translate(${x}px, ${y}px) scale(${1 / zoom})`;
  });
  const first = path[0]?.at ?? 0;
  const show = ramp(t, first - 0.3, first);
  const last = [...clicks].reverse().find((c) => t >= c);
  const since = last === undefined ? 9 : t - last;
  const ring = since < 0.5 ? since / 0.5 : -1;
  const pressed = since < 0.18;
  return (
    <div className="v-pointer" ref={ref} style={{ opacity: show }} aria-hidden="true">
      {ring >= 0 && <div className="v-ring" style={{ opacity: 1 - ring, transform: `scale(${0.4 + ring * 1.2})` }} />}
      {touch ? (
        <div className="v-touch" style={{ transform: `scale(${pressed ? 0.8 : 1})` }} />
      ) : (
        <svg viewBox="0 0 24 24" style={{ transform: `scale(${pressed ? 0.88 : 1})`, transformOrigin: "0 0" }}>
          <path className="v-arrow-edge" fill="currentColor" d="M1 0.5 L1 19.5 L6.2 14.8 L9.6 22.6 L13.4 21 L10.1 13.4 L17.2 13.4 Z" />
          <path fill="currentColor" d="M2.6 4.2 L2.6 16 L6.6 12.5 L10.4 20.6 L11.4 20.2 L7.7 12 L13.3 12 Z" />
        </svg>
      )}
    </div>
  );
}

/** A camera over a 1280px-wide app screen: zoom z toward the point (cx, cy). */
function Cam({ z, cx, cy, children }: { z: number; cx: number; cy: number; children: ReactNode }) {
  const W = 1280;
  const H = 800;
  const tx = clamp(W / 2 - cx * z, W - W * z, 0);
  const ty = clamp(H / 2 - cy * z, H - H * z, 0);
  return (
    <div className="v-cam" style={{ transform: `translate(${tx}px, ${ty}px) scale(${z})` }}>
      {children}
    </div>
  );
}

/* ---------------------------------------------------------------- the words */

const EYEBROW: Record<string, string> = {
  problem: "The week now",
  book: "01 · Book",
  dispatch: "02 · Dispatch",
  deliver: "03 · Deliver",
  invoice: "04 · Invoice",
  pay: "05 · Pay drivers",
  close: "TruckMates",
};

const RAIL = ["book", "dispatch", "deliver", "invoice", "pay"] as const;
const RAIL_NAME: Record<string, string> = { book: "Book", dispatch: "Dispatch", deliver: "Deliver", invoice: "Invoice", pay: "Pay" };

function Words({ id, s }: { id: string; s: S }) {
  const line = script.scenes.find((x) => x.id === id)!;
  const here = RAIL.indexOf(id as (typeof RAIL)[number]);
  return (
    <>
      <div className="v-text">
        <div style={rise(s.lt, 0.05, 0.5)}>
          <span className="eyebrow">{EYEBROW[id]}</span>
        </div>
        <h2 className="v-head" style={rise(s.lt, 0.12, 0.55, 24)}>
          {line.head}
        </h2>
        <p className="v-lede" style={rise(s.lt, s.v - 0.1, 0.5, 10)}>
          {line.text}
        </p>
      </div>
      {here >= 0 && (
        <div className="v-rail" style={{ opacity: ramp(s.lt, 0.1, 0.5) }}>
          {RAIL.map((r, i) => (
            <span key={r} className={i === here ? "on" : i < here ? "done" : undefined}>
              <b>0{i + 1}</b>
              {RAIL_NAME[r]}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- 1 · four places */

function Problem({ s }: { s: S }) {
  const cues: number[] = [s.word("email", 0.62), s.word("whiteboards", 0.7), s.word("spreadsheets", 0.8), s.word("phone", 0.92)];
  // Before the list is spoken the first card is already there, so the screen is never empty.
  cues.forEach((c, i) => (cues[i] = Math.min(c, s.v + 0.2 + i * 0.9)));
  const gather = inOut(ramp(s.lt, s.d - 0.75, s.d));
  const card = (i: number, x: number, y: number, w: number, r: number, body: ReactNode, cls = "") => {
    const c = cues[i] ?? 0;
    const k = out(ramp(s.lt, c - 0.15, c + 0.35));
    const gx = mix(x, 515 - w / 2, gather);
    const gy = mix(y, 300, gather);
    return (
      <div
        className={`v-card ${cls}`}
        style={{
          left: gx,
          top: gy,
          width: w,
          opacity: k * (1 - gather),
          transform: `translateY(${(1 - k) * 40}px) rotate(${r * (1 - gather)}deg) scale(${mix(1, 0.55, gather)})`,
        }}
      >
        {body}
      </div>
    );
  };
  return (
    <div className="v-stage">
      <div className="v-mess">
        {card(
          0,
          0,
          30,
          560,
          -2.5,
          <>
            <div className="v-card-k">
              <span>Inbox</span>
              <span>3 unread</span>
            </div>
            <div className="v-mail">
              <i />
              <b>Northline Logistics</b>
              <time>2:14 PM</time>
              <span>Rate confirmation NL-883102.pdf</span>
            </div>
            <div className="v-mail">
              <i />
              <b>Bluestem Freight</b>
              <time>1:52 PM</time>
              <span>Where is the POD for load 1036?</span>
            </div>
            <div className="v-mail">
              <i />
              <b>Ridgeway Factoring</b>
              <time>11:08 AM</time>
              <span>Missing BOL on invoice 1032</span>
            </div>
          </>,
        )}
        {card(
          1,
          590,
          0,
          430,
          2.5,
          <>
            <div>WEEK OF NOV 23</div>
            <div>117 LUIS · DAL → ATL</div>
            <div>121 KIM · KC → CHI late?</div>
            <div>
              <span className="x">112 MARCUS · ATL</span> ???
            </div>
            <div>108 JAMAL · HOME</div>
          </>,
          "v-board",
        )}
        {card(
          2,
          30,
          470,
          540,
          1.5,
          <>
            <div className="v-card-k">
              <span>driver-pay-week-47.xlsx</span>
              <span>Sheet 3</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Driver</th>
                  <th>Miles</th>
                  <th>Rate</th>
                  <th>Pay</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Luis Ortega</td>
                  <td>4,180</td>
                  <td>0.62</td>
                  <td>2,591.60</td>
                </tr>
                <tr>
                  <td>Kim Pham</td>
                  <td>3,960</td>
                  <td>0.60</td>
                  <td className="bad">#REF!</td>
                </tr>
                <tr>
                  <td>Marcus Reed</td>
                  <td>?</td>
                  <td>0.62</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </>,
          "v-sheet",
        )}
        {card(
          3,
          620,
          400,
          400,
          -2,
          <>
            <div className="v-card-k">
              <span>Luis Ortega</span>
              <span>Text</span>
            </div>
            <div className="v-texts">
              <div className="v-bubble">pod pic</div>
              <div className="v-photo">IMG_2231.jpg</div>
              <div className="v-bubble me">Page 2 is blurry, can you retake?</div>
              <div className="v-bubble">already left the dock</div>
            </div>
          </>,
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- 2 · book */

const DOC_ROWS: Array<[string, string, boolean]> = [
  ["Broker", "Northline Logistics LLC", true],
  ["Pick up", "Lone Star Packaging, Dallas TX · Nov 24 08:00–10:00", true],
  ["Deliver", "Harbor Foods DC 12, Atlanta GA · Nov 25 14:00", true],
  ["Equip.", "53' dry van · 42,000 lbs", false],
  ["Rate", "USD 2,712.00 all in · 790 mi", true],
  ["Terms", "Net 30 from signed POD", false],
];

function Book({ s }: { s: S }) {
  const drop = Math.min(s.word("drop", 0.35), s.v + 1.6);
  const scanA = drop + 0.5;
  const scanB = scanA + 1.6;
  const scan = ramp(s.lt, scanA, scanB);
  const click = Math.min(s.word("check", 0.9) + 0.15, s.d - 1.0);
  const booked = s.lt >= click;
  const read = (i: number) => out(ramp(s.lt, scanA + 0.3 + i * 0.32, scanA + 0.7 + i * 0.32));
  return (
    <div className="v-stage">
      <div className="v-zoom" style={{ transform: "scale(1.45)" }}>
        <div className="ratecon v-ratecon" style={{ position: "relative" }}>
          <div className="doc" style={rise(s.lt, drop - 0.2, 0.55, -60)}>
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
              {DOC_ROWS.map(([k, v, hit], i) => (
                <FragmentRow key={k} k={k} v={v} hit={hit && scan > (i + 0.6) / DOC_ROWS.length} />
              ))}
            </dl>
            <div className="doc-sign">
              <span>Carrier signature</span>
              <span>Page 1 of 2</span>
            </div>
            {scan > 0 && scan < 1 && <div className="v-scan" style={{ top: `${scan * 100}%` }} />}
          </div>
          <div className="read" style={rise(s.lt, scanA - 0.1, 0.45, 0)}>
            <div className="read-head">
              New load
              <span className="read-time">{booked ? "Booked · #1051" : scan < 1 ? "Reading…" : "Read in 4s"}</span>
            </div>
            <div className="read-row" style={{ opacity: read(0) }}>
              <div className="read-k">Customer</div>
              <div className="read-v">Northline Logistics</div>
            </div>
            <div className="read-row" style={{ opacity: read(1) }}>
              <div className="read-k">Stops</div>
              <div className="read-v">Dallas, TX → Atlanta, GA</div>
            </div>
            <div className="read-row" style={{ opacity: read(2) }}>
              <div className="read-k">Windows</div>
              <div className="read-v mono">Nov 24 08:00 · Nov 25 14:00</div>
            </div>
            <div className="read-row" style={{ opacity: read(3) }}>
              <div className="read-k">Rate</div>
              <div className="read-v">
                <span className="mono">$2,712.00</span> · 790 mi · <span className="mono">$3.43/mi</span>
              </div>
            </div>
            <div className="read-foot" style={{ opacity: read(4) }}>
              <span className={booked ? "read-btn pressed" : "read-btn"}>{booked ? "Booked" : "Book load"}</span>
            </div>
          </div>
          <Pointer t={s.lt} zoom={1.45} path={[{ at: scanB + 0.2, to: [640, 520] }, { at: click, to: ".read-btn" }]} clicks={[click]} />
        </div>
      </div>
    </div>
  );
}

function FragmentRow({ k, v, hit }: { k: string; v: string; hit: boolean }) {
  return (
    <>
      <dt>{k}</dt>
      <dd className={hit ? "hit" : undefined}>{v}</dd>
    </>
  );
}

/* ---------------------------------------------------------------- 3 · dispatch */

const DAYS = [{ label: "Wed 25 · today", today: true }, { label: "Thu 26" }, { label: "Fri 27" }, { label: "Sat 28" }];

function Dispatch({ s }: { s: S }) {
  const click = Math.min(s.word("click", 0.85), s.d - 1.4);
  const assigned = s.lt >= click;
  const gone = out(ramp(s.lt, click + 0.1, click + 0.5));
  const zoom = inOut(ramp(s.lt, 0.5, 1.6));
  return (
    <div className="v-stage">
      <Screen url="truckmates-logistic.com/dispatch" label="The dispatch board">
        <Cam z={mix(1, 1.42, zoom)} cx={mix(640, 700, zoom)} cy={mix(400, 285, zoom)}>
          <AppShell role="owner" active="dispatch" companyName="Prairie Line Transport" todayCount={6}>
            <PageHeader title="Dispatch" subtitle={`6 trucks · ${assigned ? 2 : 3} loads need a driver`}>
              <DateRange label="Nov 25 – Nov 28" />
              <Button variant="primary">New load</Button>
            </PageHeader>
            <Columns gap="md">
              <SideColumn narrow>
                <Panel label="Needs a driver">
                  <PanelHeader title="Needs a driver" count={assigned ? 2 : 3} />
                  {gone < 1 && (
                    <div style={{ opacity: 1 - gone }}>
                      <UnassignedLoad number="#1045" rateCents={198000} route="Memphis, TN → Chicago, IL" meta="Thu 08:00 · 530 mi" primary />
                    </div>
                  )}
                  <UnassignedLoad number="#1047" rateCents={115000} route="Atlanta, GA → Charlotte, NC" meta="Thu 13:00 · 245 mi" primary={gone >= 1} />
                  <UnassignedLoad number="#1048" rateCents={89000} route="Dallas, TX → Houston, TX" meta="Fri 06:00 · 240 mi" />
                </Panel>
              </SideColumn>
              <MainColumn>
                <Panel label="Board">
                  <Board days={DAYS}>
                    <BoardRow days={4} unit="117" driver="Luis Ortega">
                      <LoadBlock kind="load" startDay={1} title="#1041 Dallas → Atlanta" detail="In transit · ETA 14:30" />
                      <LoadBlock kind="load" startDay={2} span={2} title="#1049 Atlanta → Miami" detail="Booked" />
                    </BoardRow>
                    <BoardRow days={4} unit="121" driver="Kim Pham">
                      <LoadBlock kind="late" startDay={1} title="#1043 Kansas City → Chicago" detail="45 min late" />
                      <LoadBlock kind="free" startDay={2} span={2} title="Available · Chicago, IL" />
                    </BoardRow>
                    <BoardRow days={4} unit="112" driver="Marcus Reed">
                      <LoadBlock kind="free" startDay={1} title="Available · Memphis" />
                      {assigned ? (
                        <LoadBlock kind="load" startDay={2} title="#1045 Memphis → Chicago" detail="Dispatched · sent to Marcus" />
                      ) : (
                        <LoadBlock kind="suggested" startDay={2} title="Suggested: #1045" detail="Memphis → Chicago" />
                      )}
                    </BoardRow>
                    <BoardRow days={4} unit="104" driver="Andre Wilson">
                      <LoadBlock kind="free" startDay={1} title="Available · Atlanta" />
                      <LoadBlock kind="suggested" startDay={2} title="Suggested: #1047" detail="Atlanta → Charlotte" />
                    </BoardRow>
                    <BoardRow days={4} unit="108" driver="Jamal Brooks">
                      <LoadBlock kind="home" startDay={1} span={2} title="Home time" />
                      <LoadBlock kind="load" startDay={3} span={2} title="#1050 Nashville → St. Louis" detail="Booked" />
                    </BoardRow>
                    <BoardRow days={4} unit="115" driver="Sergei Ivanov">
                      <LoadBlock kind="load" startDay={1} span={2} title="#1044 Denver → Phoenix" detail="In transit · ETA Thu 11:00" />
                      <LoadBlock kind="free" startDay={3} span={2} title="Available · Phoenix" />
                    </BoardRow>
                  </Board>
                </Panel>
              </MainColumn>
            </Columns>
          </AppShell>
          <Pointer
            t={s.lt}
            zoom={1.42}
            path={[{ at: 1.4, to: [900, 640] }, { at: click, to: "Suggested: #1045" }]}
            clicks={[click]}
          />
        </Cam>
      </Screen>
    </div>
  );
}

/* ---------------------------------------------------------------- 4 · deliver */

function Deliver({ s }: { s: S }) {
  const tap1 = s.v + 0.2;
  const tap2 = Math.min(s.word("photos", 0.3) + 0.25, s.d - 3);
  const online = Math.min(s.word("without", 0.8), s.d - 2);
  const sent = online + 0.5;
  const arrived = s.lt >= tap1;
  const shot = s.lt >= tap2;
  const flash = 1 - ramp(s.lt, tap2, tap2 + 0.35);
  const sync = s.lt >= sent ? undefined : s.lt >= online ? { offline: false, waiting: 3 } : { offline: true, waiting: shot ? 3 : arrived ? 2 : 1 };
  const landed = out(ramp(s.lt, sent, sent + 0.45));
  const items = [
    { time: "Nov 25 · 06:05", text: "Check call: on I-20 near Birmingham, AL" },
    { time: "Nov 24 · 09:06", text: "BOL uploaded by Luis from his phone" },
    { time: "Nov 24 · 09:05", text: "Departed pickup" },
    { time: "Nov 24 · 08:12", text: "Arrived at pickup" },
  ];
  if (landed > 0)
    items.unshift(
      { time: "Nov 25 · 14:52", text: "POD uploaded by Luis from his phone" },
      { time: "Nov 25 · 14:06", text: "Arrived at delivery" },
    );
  return (
    <div className="v-stage">
      <div className="v-pair" style={rise(s.lt, 0.1, 0.5, 30)}>
        <div style={{ position: "relative" }}>
          <Phone label="The driver app at the delivery stop">
            <DriverScreen title="Load #1041" sync={sync} tab="loads">
              <DriverCaption>Stop 2 of 2 · Delivery</DriverCaption>
              <DriverCard label={arrived ? "Arrived 14:06" : "Current stop"}>
                <div className="text-20 font-semibold">Harbor Foods DC 12</div>
                <div className="text-text-secondary mt-1.5 leading-[1.4]">
                  4180 Fulton Industrial Blvd
                  <br />
                  Atlanta, GA 30336
                </div>
                <DriverKeyValue first label="Appointment" value="Today 14:00–16:00" />
                <DriverKeyValue label="Reference" value="NL-883102" />
                {!arrived && (
                  <>
                    <InsetNote>Check in at gate 3. A lumper is usually needed: keep the receipt.</InsetNote>
                    <Button size="field" href="#" className="mt-3.5">
                      <IconNavigate />
                      Navigate
                    </Button>
                  </>
                )}
              </DriverCard>
              <Button variant="primary" size="xl">
                {shot ? "I've left" : arrived ? "Photograph the POD" : "I've arrived"}
              </Button>
              <DriverCard label="Documents" padded={false}>
                <ChecklistRow label="BOL" status="Uploaded" />
                <ChecklistRow label="POD" status={s.lt >= sent ? "Sent to the office" : shot ? "Saved · sends with signal" : "After unloading"} />
                <ChecklistRow label="Lumper receipt" status="If you pay one" />
              </DriverCard>
            </DriverScreen>
            <Pointer
              touch
              t={s.lt}
              path={[{ at: tap1, to: "I've arrived" }, { at: tap2, to: "Photograph the POD" }, { at: tap2 + 1.2, to: [195, 1000] }]}
              clicks={[tap1, tap2]}
            />
          </Phone>
          {flash > 0 && flash < 1 && <div className="v-flash" style={{ opacity: flash * 0.85 }} />}
        </div>
        <div className="v-dark" style={{ width: 600 }}>
          <div className="app-frame text-text font-sans text-14 v-big">
            <Panel label="Load #1041">
              <PanelHeader title="#1041 · Timeline" action={<StatusChip>{s.lt >= sent ? "Delivered" : "In transit"}</StatusChip>} />
              <Timeline items={items} />
            </Panel>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- 5 · invoice */

const PACKET = ["Invoice", "Rate con", "BOL", "POD"];

function Invoice({ s }: { s: S }) {
  const click = Math.min(s.word("invoice", 0.3) + 0.2, s.d - 2.2);
  const sent = s.lt >= click;
  const zoom = 1.32;
  return (
    <div className="v-stage">
      <div className="v-zoom" style={{ transform: `scale(${zoom})` }}>
        <div className="v-dark" style={{ width: 720, ...rise(s.lt, 0.1, 0.5, 30) }}>
          <div className="app-frame text-text font-sans text-14" style={{ position: "relative" }}>
            <Panel label="Invoice">
              <PanelHeader
                title="Invoice #1052 · Northline Logistics"
                action={<StatusChip tone={sent ? "normal" : "idle"}>{sent ? "Sent" : "Draft"}</StatusChip>}
              />
              <ListRow label="Drafted by itself" title="Load #1041 delivered · POD in at 14:52" />
              <CellGroup>
                <Cell>
                  <CellLabel>Charges</CellLabel>
                  <AmountRow label="Linehaul" cents={240000} />
                  <AmountRow label="Fuel surcharge" cents={31200} />
                  <AmountRow label="Total" cents={271200} total />
                </Cell>
                <Cell basis="sm">
                  <CellLabel>Packet · one PDF</CellLabel>
                  {PACKET.map((p, i) => {
                    const k = out(ramp(s.lt, 0.7 + i * 0.28, 1.0 + i * 0.28));
                    return (
                      <div key={p} className="flex justify-between py-1" style={{ opacity: k }}>
                        <span>{p}</span>
                        <span className="text-link">Attached</span>
                      </div>
                    );
                  })}
                </Cell>
              </CellGroup>
              <div className="flex justify-end items-center gap-2 px-5 py-4 border-t border-border">
                {sent ? (
                  <span className="text-text-secondary" style={rise(s.lt, click, 0.35, 6)}>
                    Sent to Northline with the packet · due Dec 25
                  </span>
                ) : (
                  <>
                    <Button size="sm">Download packet</Button>
                    <Button size="sm" variant="primary">
                      Send to Northline
                    </Button>
                  </>
                )}
              </div>
            </Panel>
            <Pointer t={s.lt} zoom={zoom} path={[{ at: 1.6, to: [380, 470] }, { at: click, to: "Send to Northline" }]} clicks={[click]} />
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- 6 · pay */

const PAY: Array<[string, number]> = [
  ["Mileage pay · $0.62/mi", 259160],
  ["Detention · #1038", 12500],
  ["Lumper, reimbursed", 9000],
];
const DEDUCT: Array<[string, number]> = [
  ["Fuel advance", -15000],
  ["Escrow", -3000],
];

function Pay({ s }: { s: S }) {
  const click = Math.min(s.word("check", 0.85) + 0.15, s.d - 1.0);
  const approved = s.lt >= click;
  const row = (i: number) => ({ opacity: out(ramp(s.lt, 0.5 + i * 0.22, 0.8 + i * 0.22)) });
  const zoom = 1.42;
  return (
    <div className="v-stage">
      <div className="v-zoom" style={{ transform: `scale(${zoom})` }}>
        <div className="v-dark" style={{ width: 600, ...rise(s.lt, 0.1, 0.5, 30) }}>
          <div className="app-frame text-text font-sans text-14" style={{ position: "relative" }}>
            <Panel label="Settlement">
              <PanelHeader
                title="Luis Ortega · week to Nov 25"
                action={<StatusChip tone={approved ? "normal" : "idle"}>{approved ? "Approved" : "Draft"}</StatusChip>}
              />
              <CellGroup>
                <Cell>
                  <CellLabel>6 loads · 4,180 mi</CellLabel>
                  {PAY.map(([l, c], i) => (
                    <div key={l} style={row(i)}>
                      <AmountRow label={l} cents={c} />
                    </div>
                  ))}
                  <div style={row(3)}>
                    <CellLabel>Deductions</CellLabel>
                  </div>
                  {DEDUCT.map(([l, c], i) => (
                    <div key={l} style={row(4 + i)}>
                      <AmountRow label={l} cents={c} />
                    </div>
                  ))}
                  <div style={row(6)}>
                    <AmountRow label="Net pay" cents={262660} total />
                  </div>
                </Cell>
              </CellGroup>
              <div className="flex justify-end gap-2 px-5 py-4 border-t border-border">
                <Button size="sm">Statement PDF</Button>
                {!approved && (
                  <Button size="sm" variant="primary">
                    Approve
                  </Button>
                )}
              </div>
            </Panel>
            <Pointer t={s.lt} zoom={zoom} path={[{ at: 1.7, to: [300, 200] }, { at: click, to: "Approve" }]} clicks={[click]} />
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- 7 · close */

function Close({ s }: { s: S }) {
  const card = Math.min(s.word("built", 0.55) - 0.35, s.d - 2.6);
  const k = inOut(ramp(s.lt, card, card + 0.6));
  return (
    <>
      <div style={{ opacity: 1 - k }}>
        <div className="v-stage" style={rise(s.lt, 0.1, 0.6, 30)}>
          <Screen url="truckmates-logistic.com/today" label="The Today screen">
            <TodayPreview />
          </Screen>
        </div>
      </div>
      {k > 0 && (
        <div className="v-end" style={{ opacity: k }}>
          <div style={rise(s.lt, card + 0.2, 0.6, 20)}>
            <span className="mark">
              <span className="mark-glyph">T</span>
              TruckMates
            </span>
          </div>
          <div className="v-end-line" style={rise(s.lt, card + 0.45, 0.6, 16)}>
            The whole job, in one place.
          </div>
          <div className="v-end-sub" style={rise(s.lt, card + 0.65, 0.6, 12)}>
            Built for US carriers with 5 to 50 trucks.
          </div>
          <div className="v-end-url" style={rise(s.lt, card + 0.9, 0.6, 8)}>
            truckmates-logistic.com
          </div>
        </div>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- the film */

const SCENES: Record<string, (p: { s: S }) => ReactNode> = {
  problem: Problem,
  book: Book,
  dispatch: Dispatch,
  deliver: Deliver,
  invoice: Invoice,
  pay: Pay,
  close: Close,
};

const FADE = 0.35;

function Frame({ t, plan }: { t: number; plan: Planned[] }) {
  return (
    <div className="tm v-root">
      {plan.map((p, i) => {
        if (t < p.start - 0.001 || t > p.end + 0.2) return null;
        const s = sceneOf(p, t);
        const inK = i === 0 ? 1 : out(ramp(t, p.start + 0.12, p.start + 0.12 + FADE));
        const last = i === plan.length - 1;
        const outK = last ? 1 : 1 - ramp(t, p.end, p.end + 0.2);
        const Scene = SCENES[p.id];
        if (!Scene) return null;
        return (
          <div key={p.id} className="v-scene" style={{ opacity: Math.min(inK, outK), zIndex: i }}>
            <Words id={p.id} s={s} />
            <Scene s={s} />
          </div>
        );
      })}
    </div>
  );
}

declare global {
  interface Window {
    __seek?: (t: number) => Promise<void>;
    __plan?: Planned[];
    __ready?: boolean;
  }
}

export function Explainer() {
  const [plan, setPlan] = useState<Planned[] | null>(null);
  const [t, setT] = useState(0);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const lines = q.get("timing");
    const p = planFrom(lines ? (JSON.parse(lines) as Line[]) : GUESS);
    const start = Number(q.get("t") ?? 0);
    window.__plan = p;
    let raf = 0;
    // Plain viewing plays in real time and loops; ?render waits to be told; ?still holds one frame.
    const tick = (t0: number) => (now: number) => {
      setT(((now - t0) / 1000) % (TOTAL + 1));
      raf = requestAnimationFrame(tick(t0));
    };
    raf = requestAnimationFrame((now) => {
      setPlan(p);
      setT(start);
      if (q.has("render")) {
        window.__seek = (x: number) =>
          new Promise<void>((done) => {
            flushSync(() => setT(x));
            requestAnimationFrame(() => requestAnimationFrame(() => done()));
          });
        void document.fonts.ready.then(() => {
          window.__ready = true;
        });
        return;
      }
      if (q.has("still")) return;
      raf = requestAnimationFrame(tick(now - start * 1000));
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  if (!plan) return <div className="tm v-root" />;
  return <Frame t={t} plan={plan} />;
}
