"use client";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import {
  AmountRow, AppShell, Board, BoardRow, Breadcrumb, Button, Cell, CellGroup, ChecklistRow, Columns, DateRange, DriverCaption, DriverCard,
  DriverKeyValue, DriverScreen, Field, FormGrid, IconNavigate, Input, LoadBlock, MainColumn, PageHeader, Panel, PanelHeader, SideColumn,
  StatusChip, Timeline, UnassignedLoad,
} from "../index";
import { TodayPreview } from "../previews/TodayPreview";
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
  const after = clicks.length ? Math.max(...clicks) : Infinity;
  const show = ramp(t, first - 0.3, first) * (1 - ramp(t, after + 0.7, after + 1.1));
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

/* ---------------------------------------------------------------- the frame of every scene */

/*
  The look comes from docs/video/market-study.md: a flat field of TruckMates
  blue, the app in its light theme filling a plain browser window, one bold
  white line of words, and details shown by dimming the rest and bringing one
  thing forward. Nothing tilted, no labels in capitals, no texture.
*/

const vars = (v: Record<string, string | number>) => v as CSSProperties;

function Words({ id, s, hide = 0 }: { id: string; s: S; hide?: number }) {
  const line = script.scenes.find((x) => x.id === id)!;
  return (
    <div className="v-words" style={{ opacity: 1 - hide }}>
      <h2 className="v-head" style={rise(s.lt, 0.12, 0.5, 20)}>
        {line.head}
      </h2>
      <p className="v-sub" style={rise(s.lt, s.v - 0.1, 0.5, 10)}>
        {line.text}
      </p>
    </div>
  );
}

/** A plain browser window with the app inside, laid out at 1280px and scaled to the window. */
function Window({ url, s, half, children, over, at = 0.05 }: { url: string; s: S; half?: boolean; children: ReactNode; over?: ReactNode; at?: number }) {
  const width = half ? 1180 : 1680;
  const canvas = half ? 1000 : 1280;
  return (
    <div className={half ? "v-win half" : "v-win"} style={rise(s.lt, at, 0.6, 60)}>
      <div className="v-win-bar" aria-hidden="true">
        <div className="v-win-dots">
          <i />
          <i />
          <i />
        </div>
        <div className="v-win-url">{url}</div>
      </div>
      <div className="v-win-view">
        <div className="screen-canvas" style={vars({ "--s": width / canvas, "--canvas-w": `${canvas}px`, "--canvas-h": "900px" })}>
          {children}
        </div>
        {over}
      </div>
    </div>
  );
}

/** Dim the window and bring one thing forward. k is 0 (hidden) to 1 (fully forward). */
function Lift({ k, width, children }: { k: number; width: number; children: ReactNode }) {
  if (k <= 0) return null;
  return (
    <>
      <div className="v-scrim" style={{ opacity: k }} />
      <div className="v-lift" style={{ width, opacity: k, transform: `translate(-50%, -50%) scale(${mix(0.94, 1.3, out(k))})` }}>
        {children}
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- 1 · four places */

const PLACES: Array<[string, string, number]> = [
  ["email", "Rate cons in email.", 0.62],
  ["whiteboards", "Loads on a whiteboard.", 0.7],
  ["spreadsheets", "Pay in a spreadsheet.", 0.8],
  ["phone", "PODs in a driver's texts.", 0.92],
];

function Problem({ s }: { s: S }) {
  const leave = inOut(ramp(s.lt, s.d - 0.6, s.d));
  return (
    <>
      <div className="v-shade" />
      <Words id="problem" s={s} hide={leave} />
      <div className="v-places">
        {PLACES.map(([w, text, f], i) => {
          const at = Math.min(s.word(w, f), s.v + 0.5 + i * 0.9) - 0.1;
          return (
            <div key={w} style={{ ...rise(s.lt, at, 0.45, 26), opacity: out(ramp(s.lt, at, at + 0.45)) * (1 - leave) }}>
              {text}
            </div>
          );
        })}
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- 2 · book */

const FIELDS: Array<[string, string, boolean?]> = [
  ["Customer", "Northline Logistics"],
  ["Broker reference", "NL-883102"],
  ["Pickup", "Lone Star Packaging, Dallas, TX"],
  ["Pickup window", "Nov 24, 08:00–10:00"],
  ["Delivery", "Harbor Foods DC 12, Atlanta, GA"],
  ["Delivery window", "Nov 25, 14:00"],
  ["Rate", "$2,712.00 all in"],
  ["Miles", "790", true],
];

function Book({ s }: { s: S }) {
  const drop = Math.min(s.word("drop", 0.35), s.v + 1.6);
  const fill0 = drop + 0.5;
  const click = Math.min(s.word("check", 0.9) + 0.15, s.d - 1.0);
  const booked = s.lt >= click;
  const filled = (i: number) => s.lt >= fill0 + i * 0.28;
  return (
    <>
      <div className="v-field" />
      <Words id="book" s={s} />
      <Window url="truckmates-logistic.com/loads/new" s={s}>
        <AppShell role="owner" active="loads" companyName="Prairie Line Transport" todayCount={6}>
          <Breadcrumb items={[{ label: "Loads", href: "#" }, { label: "New load" }]} />
          <PageHeader
            title="New load"
            status={booked ? <StatusChip>Booked · #1051</StatusChip> : undefined}
            subtitle={s.lt >= drop ? "From the rate con · NL-883102.pdf" : "Type it in, or drop in the rate con"}
          >
            <Button variant="primary">{booked ? "Dispatch" : "Book load"}</Button>
          </PageHeader>
          <Columns gap="md">
            <MainColumn>
              <Panel label="Load">
                <PanelHeader title="Load" />
                <FormGrid>
                  {FIELDS.map(([label, value, unsure], i) => (
                    <Field key={label} label={label} uncertain={unsure && filled(i) && !booked}>
                      <Input readOnly value={filled(i) ? value : ""} placeholder=" " />
                    </Field>
                  ))}
                </FormGrid>
              </Panel>
            </MainColumn>
            <SideColumn>
              <Panel label="Rate con">
                <PanelHeader title="Rate con" />
                <div className="px-5 py-4" style={{ opacity: out(ramp(s.lt, drop - 0.1, drop + 0.4)) }}>
                  <div className="v-doc">
                    <div className="v-doc-head">
                      <b>Northline Logistics</b>
                      <span>Rate confirmation · REF NL-883102</span>
                    </div>
                    {["Lone Star Packaging, Dallas TX", "Nov 24 08:00–10:00", "Harbor Foods DC 12, Atlanta GA", "Nov 25 14:00", "USD 2,712.00 all in · 790 mi", "Net 30 from signed POD"].map((l, i) => (
                      <div key={l} className={filled(i + 2) ? "v-doc-row read" : "v-doc-row"}>
                        {l}
                      </div>
                    ))}
                  </div>
                </div>
              </Panel>
            </SideColumn>
          </Columns>
          <Pointer t={s.lt} path={[{ at: fill0 + 2.6, to: [900, 700] }, { at: click, to: "Book load" }]} clicks={[click]} />
        </AppShell>
      </Window>
    </>
  );
}

/* ---------------------------------------------------------------- 3 · dispatch */

const DAYS = [{ label: "Wed 25 · today", today: true }, { label: "Thu 26" }, { label: "Fri 27" }, { label: "Sat 28" }];

function Dispatch({ s }: { s: S }) {
  const click = Math.min(s.word("click", 0.85), s.d - 1.4);
  const assigned = s.lt >= click;
  const gone = out(ramp(s.lt, click + 0.1, click + 0.5));
  return (
    <>
      <div className="v-field" />
      <Words id="dispatch" s={s} />
      <Window url="truckmates-logistic.com/dispatch" s={s}>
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
        <Pointer t={s.lt} path={[{ at: 1.2, to: [1000, 620] }, { at: click, to: "Suggested: #1045" }]} clicks={[click]} />
      </Window>
    </>
  );
}

/* ---------------------------------------------------------------- 4 · deliver */

function Deliver({ s }: { s: S }) {
  const tap1 = Math.max(s.v + 0.2, 1.5);
  const tap2 = Math.min(s.word("photos", 0.3) + 0.25, s.d - 3);
  const online = Math.min(s.word("without", 0.8), s.d - 2);
  const sent = online + 0.5;
  const arrived = s.lt >= tap1;
  const shot = s.lt >= tap2;
  const flash = 1 - ramp(s.lt, tap2, tap2 + 0.35);
  const sync = s.lt >= sent ? undefined : s.lt >= online ? { offline: false, waiting: 3 } : { offline: true, waiting: shot ? 3 : arrived ? 2 : 1 };
  const landed = s.lt >= sent;
  const items = [
    { time: "Nov 25 · 06:05", text: "Check call: on I-20 near Birmingham, AL" },
    { time: "Nov 24 · 09:06", text: "BOL uploaded by Luis from his phone" },
    { time: "Nov 24 · 09:05", text: "Departed pickup" },
    { time: "Nov 24 · 08:12", text: "Arrived at pickup" },
  ];
  if (landed)
    items.unshift(
      { time: "Nov 25 · 14:52", text: "POD uploaded by Luis from his phone" },
      { time: "Nov 25 · 14:06", text: "Arrived at delivery" },
    );
  return (
    <>
      <div className="v-shade" />
      <Words id="deliver" s={s} />
      <Window url="truckmates-logistic.com/loads/1041" s={s} half at={0.85}>
        <AppShell role="owner" active="loads" companyName="Prairie Line Transport" todayCount={6}>
          <Breadcrumb items={[{ label: "Loads", href: "#" }, { label: "#1041" }]} />
          <PageHeader
            title="#1041 · Dallas, TX → Atlanta, GA"
            status={<StatusChip>{landed ? "Delivered" : "In transit"}</StatusChip>}
            subtitle="Northline Logistics · Luis Ortega · Unit 117"
          />
          <Columns gap="md">
            <MainColumn>
              <Panel label="Timeline">
                <PanelHeader title="Timeline" />
                <Timeline items={items} />
              </Panel>
            </MainColumn>
          </Columns>
        </AppShell>
      </Window>
      <div className="v-phone" style={rise(s.lt, 0.95, 0.6, 80)}>
        <div className="v-phone-view">
          <div className="screen-canvas" style={vars({ "--s": 0.98, "--canvas-w": "390px", "--canvas-h": "844px" })}>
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
                  <Button size="field" href="#" className="mt-3.5">
                    <IconNavigate />
                    Navigate
                  </Button>
                )}
              </DriverCard>
              <Button variant="primary" size="xl">
                {shot ? "I've left" : arrived ? "Photograph the POD" : "I've arrived"}
              </Button>
              <DriverCard label="Documents" padded={false}>
                <ChecklistRow label="BOL" status="Uploaded" />
                <ChecklistRow label="POD" status={landed ? "Sent to the office" : shot ? "Saved · sends with signal" : "After unloading"} />
                <ChecklistRow label="Lumper receipt" status="If you pay one" />
              </DriverCard>
            </DriverScreen>
            <Pointer
              touch
              t={s.lt}
              path={[{ at: tap1, to: "I've arrived" }, { at: tap2, to: "Photograph the POD" }, { at: tap2 + 1.2, to: [195, 1000] }]}
              clicks={[tap1, tap2]}
            />
          </div>
          {flash > 0 && flash < 1 && <div className="v-flash" style={{ opacity: flash * 0.85 }} />}
        </div>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- 5 · invoice */

const PACKET = ["Invoice #1052", "Rate con NL-883102", "BOL", "POD, signed"];

function PacketPanel() {
  return (
    <Panel label="Packet">
      <PanelHeader title="Packet · one PDF" />
      {PACKET.map((p) => (
        <div key={p} className="flex justify-between px-5 py-3 border-b border-border last:border-b-0">
          <span>{p}</span>
          <span className="text-link">Attached</span>
        </div>
      ))}
    </Panel>
  );
}

function Invoice({ s }: { s: S }) {
  const click = Math.min(s.word("paid", 0.75), s.d - 1.6);
  const sent = s.lt >= click;
  const lift = ramp(s.lt, 0.5, 0.85) * (1 - ramp(s.lt, click - 0.75, click - 0.4));
  return (
    <>
      <div className="v-field" />
      <Words id="invoice" s={s} />
      <Window url="truckmates-logistic.com/billing/1052" s={s} over={<Lift k={lift} width={520}><PacketPanel /></Lift>}>
        <AppShell role="owner" active="billing" companyName="Prairie Line Transport" todayCount={6}>
          <Breadcrumb items={[{ label: "Billing", href: "#" }, { label: "Invoice #1052" }]} />
          <PageHeader
            title="Invoice #1052 · Northline Logistics"
            status={<StatusChip tone={sent ? "normal" : "idle"}>{sent ? "Sent" : "Draft"}</StatusChip>}
            subtitle={sent ? "Sent to Northline with the packet · due Dec 25" : "Drafted when the POD came in · load #1041"}
          >
            <Button>Download packet</Button>
            {!sent && <Button variant="primary">Send to Northline</Button>}
          </PageHeader>
          <Columns gap="md">
            <MainColumn>
              <Panel label="Charges">
                <PanelHeader title="Charges" />
                <CellGroup>
                  <Cell>
                    <AmountRow label="Linehaul · Dallas, TX → Atlanta, GA" cents={240000} />
                    <AmountRow label="Fuel surcharge" cents={31200} />
                    <AmountRow label="Total due" cents={271200} total />
                  </Cell>
                </CellGroup>
              </Panel>
            </MainColumn>
            <SideColumn>
              <PacketPanel />
            </SideColumn>
          </Columns>
          <Pointer t={s.lt} path={[{ at: 2.0, to: [700, 560] }, { at: click, to: "Send to Northline" }]} clicks={[click]} />
        </AppShell>
      </Window>
    </>
  );
}

/* ---------------------------------------------------------------- 6 · pay */

const PAY: Array<[string, number]> = [
  ["Mileage pay · 4,180 mi at $0.62", 259160],
  ["Detention · #1038", 12500],
  ["Lumper, reimbursed", 9000],
  ["Fuel advance", -15000],
  ["Escrow", -3000],
];

function Pay({ s }: { s: S }) {
  const click = Math.min(s.word("check", 0.85) + 0.15, s.d - 1.0);
  const approved = s.lt >= click;
  return (
    <>
      <div className="v-field" />
      <Words id="pay" s={s} />
      <Window url="truckmates-logistic.com/pay/luis-ortega" s={s}>
        <AppShell role="owner" active="pay" companyName="Prairie Line Transport" todayCount={6}>
          <Breadcrumb items={[{ label: "Driver pay", href: "#" }, { label: "Luis Ortega" }]} />
          <PageHeader
            title="Luis Ortega · week to Nov 25"
            status={<StatusChip tone={approved ? "normal" : "idle"}>{approved ? "Approved" : "Draft"}</StatusChip>}
            subtitle="6 loads · company driver · paid per mile"
          >
            <Button>Statement PDF</Button>
            {!approved && <Button variant="primary">Approve</Button>}
          </PageHeader>
          <Columns gap="md">
            <MainColumn>
              <Panel label="Settlement">
                <PanelHeader title="This week" />
                <CellGroup>
                  <Cell>
                    {PAY.map(([l, c], i) => (
                      <div key={l} style={{ opacity: out(ramp(s.lt, 0.5 + i * 0.2, 0.8 + i * 0.2)) }}>
                        <AmountRow label={l} cents={c} />
                      </div>
                    ))}
                    <div style={{ opacity: out(ramp(s.lt, 1.6, 1.9)) }}>
                      <AmountRow label="Net pay" cents={262660} total />
                    </div>
                  </Cell>
                </CellGroup>
              </Panel>
            </MainColumn>
          </Columns>
          <Pointer t={s.lt} path={[{ at: 1.8, to: [700, 560] }, { at: click, to: "Approve" }]} clicks={[click]} />
        </AppShell>
      </Window>
    </>
  );
}

/* ---------------------------------------------------------------- 7 · close */

function Close({ s }: { s: S }) {
  const card = Math.min(s.word("built", 0.55) - 0.4, s.d - 2.6);
  const k = inOut(ramp(s.lt, card, card + 0.5));
  return (
    <>
      <div className="v-field" />
      <div style={{ opacity: 1 - k }}>
        <Words id="close" s={s} />
        <Window url="truckmates-logistic.com/today" s={s}>
          <TodayPreview />
        </Window>
      </div>
      {k > 0 && (
        <div className="v-end">
          <div className="v-mark" style={rise(s.lt, card + 0.1, 0.6, 20)}>
            <span className="v-mark-t">T</span>
            TruckMates
          </div>
          <div className="v-end-line" style={rise(s.lt, card + 0.35, 0.6, 16)}>
            The whole job, in one place.
          </div>
          <div className="v-end-sub" style={rise(s.lt, card + 0.5, 0.6, 12)}>
            Built for US carriers with 5 to 50 trucks.
          </div>
          <div className="v-end-cta" style={rise(s.lt, card + 0.75, 0.6, 8)}>
            <span className="v-end-btn">Start free</span>
            <span>truckmates-logistic.com</span>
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
    // The app's screens are shown in its light theme, as competitors show theirs.
    document.documentElement.dataset.theme = "light";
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
