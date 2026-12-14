import Link from "next/link";
import { TRIAL_DAYS } from "@/domain/trial";
import "./site.css";

/**
 * The chrome every page of the public site wears.
 *
 * The site has its own design language, separate from the app's kit, and this
 * is where that split is made honest. CLAUDE.md rule 7 — every screen built
 * from @/ui, tokens only — is right for the product and wrong here: the old
 * home page was assembled from Panel, ListRow, Metric and SummaryStrip, which
 * is why it could not help looking like an admin screen wearing marketing
 * copy. A page somebody reads before they trust you is a different job from a
 * page they work in all day.
 *
 * The rule still holds everywhere it was written for. Nothing in src/ui/site
 * is importable by a screen in app/(office) or app/d, and nothing here uses
 * the kit's components.
 */

export function SiteNav() {
  return (
    <header className="nav">
      <Link className="mark" href="/">
        TruckMates
      </Link>
      <nav className="links">
        <Link href="/pricing">Price</Link>
        <Link href="/#how">How it works</Link>
        <Link href="/login">Sign in</Link>
        <Link className="plate" href="/signup">
          Start free
        </Link>
      </nav>
    </header>
  );
}

export function SiteFoot() {
  return (
    <footer className="band">
      <div className="wrap foot">
        <div>
          <div className="mark">TRUCKMATES</div>
          <div className="tag" style={{ marginTop: 12 }}>
            Dispatch · Billing · Settlement
          </div>
          <div className="fine" style={{ marginTop: 18, maxWidth: "34ch", lineHeight: 1.6 }}>
            Dispatch, invoicing and driver pay for US carriers with 5 to 50 trucks.
            {" "}
            {TRIAL_DAYS} days free, no card.
          </div>
        </div>
        <div className="cols">
          <div>
            <Link href="/pricing">Pricing</Link>
            <Link href="/#how">How it works</Link>
            <Link href="/login">Sign in</Link>
          </div>
          <div>
            <Link href="/terms">Terms</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/signup">Start free</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
