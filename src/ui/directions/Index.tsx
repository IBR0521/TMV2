import Link from "next/link";
import "./index-page.css";

/**
 * The six doors, so the owner can get between them without typing URLs.
 *
 * Deliberately plain: it is a contact sheet, not a seventh design. Every
 * direction shows the same screen and the same homepage, with the same words
 * in them, so what differs between them is only the design.
 */

const WORLDS = [
  {
    key: "sheet",
    name: "Sheet",
    line: "A working document, not an application.",
    body:
      "No cards anywhere. Hairline rules, a strict grid, and type doing the hierarchy. The only colour on the whole screen is the amber that means somebody is late. Neutral near-black instead of blue-black — the blue tint is the strongest single tell of a 2020s template.",
    best: "Calmest to read all day. Hardest to get wrong later.",
    risk: "Can feel austere if you want the product to look lively.",
  },
  {
    key: "board",
    name: "Board",
    line: "The dispatch board as an object.",
    body:
      "Status is a coloured spine down the left of every row, not a pill you stop and read. Unit numbers set like the stencils on a cab door. Warm charcoal, three colours that each mean exactly one thing: amber late, green clear, red money at risk. A grey row means nothing is wrong.",
    best: "Fastest to scan. Looks like the trade it serves.",
    risk: "More colour is more rope. It stays good only if the rules hold.",
  },
  {
    key: "paper",
    name: "Paper",
    line: "The paperwork freight already runs on.",
    body:
      "Warm paper, true ink, ruled like a freight bill, figures in tabular mono. One red, used as sparingly as a stamp. This one breaks a rule in CLAUDE.md on purpose — dark mode is meant to be the default — because the quickest way to find out whether the dark blue matters is to look at the opposite.",
    best: "Nothing else in this market looks like it.",
    risk: "Light. Breaks your own stated default. Reject it on purpose, not by accident.",
  },
] as const;

export function DirectionsIndex() {
  return (
    <div className="dx">
      <header>
        <h1>Three directions</h1>
        <p>
          Each one is the same Today screen and the same homepage, with the same content, so what
          you are comparing is the design and nothing else. Nothing here touches the live product:
          these are preview pages, the approved screens and their visual baselines are untouched.
        </p>
      </header>

      <div className="grid">
        {WORLDS.map((w) => (
          <section key={w.key} className="w">
            <h2>{w.name}</h2>
            <p className="line">{w.line}</p>
            <p className="body">{w.body}</p>
            <dl>
              <dt>Strength</dt>
              <dd>{w.best}</dd>
              <dt>Risk</dt>
              <dd>{w.risk}</dd>
            </dl>
            <div className="doors">
              <Link href={`/design-preview/${w.key}-today`}>The app →</Link>
              <Link href={`/design-preview/${w.key}-site`}>The website →</Link>
            </div>
          </section>
        ))}
      </div>

      <footer>
        <p>
          For comparison, the look as it stands today:{" "}
          <Link href="/design-preview/today">the approved Today screen</Link>.
        </p>
      </footer>
    </div>
  );
}
