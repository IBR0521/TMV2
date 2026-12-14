import Link from "next/link";
import { TRIAL_DAYS } from "@/domain/trial";
import "./site.css";

/**
 * The nav and footer every public page wears. design/SITE.md has the rules.
 *
 * The site has its own small language, separate from the app's kit: a page
 * somebody reads before they trust you is a different job from a page they
 * work in all day. Nothing in src/ui/site is imported by app/(office) or app/d.
 */

export function Mark() {
  return (
    <Link className="mark" href="/" aria-label="TruckMates home">
      <span className="mark-glyph" aria-hidden="true">
        {/* Two stops and the road between them: the load, which is the product. */}
        <svg viewBox="0 0 16 16" fill="none">
          <circle cx="3.5" cy="12.5" r="2" fill="white" />
          <circle cx="12.5" cy="3.5" r="2" fill="white" />
          <path d="M3.5 10.5V8a2 2 0 0 1 2-2h5a2 2 0 0 0 2-2v0" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </span>
      TruckMates
    </Link>
  );
}

export function SiteNav() {
  return (
    <header className="nav">
      <div className="wrap nav-in">
        <Mark />
        <nav className="nav-links" aria-label="Main">
          <Link className="hide-sm" href="/#how">
            How it works
          </Link>
          <Link className="hide-xs" href="/pricing">
            Pricing
          </Link>
          <Link href="/login">Sign in</Link>
          <Link className="btn btn-primary btn-sm" href="/signup">
            Start free
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFoot() {
  return (
    <footer className="foot">
      <div className="wrap">
        <div className="foot-in">
          <div className="foot-about">
            <Mark />
            <p>
              Dispatch, invoicing and driver pay for US carriers with 5 to 50 trucks.{" "}
              {TRIAL_DAYS} days free, no card.
            </p>
          </div>
          <div className="foot-cols">
            <div className="foot-col">
              <h4>Product</h4>
              <Link href="/#how">How it works</Link>
              <Link href="/pricing">Pricing</Link>
              <Link href="/signup">Start free</Link>
              <Link href="/login">Sign in</Link>
            </div>
            <div className="foot-col">
              <h4>Company</h4>
              <Link href="/terms">Terms</Link>
              <Link href="/privacy">Privacy</Link>
            </div>
          </div>
        </div>
        <div className="foot-base">TruckMates · Built for small US carriers.</div>
      </div>
    </footer>
  );
}
