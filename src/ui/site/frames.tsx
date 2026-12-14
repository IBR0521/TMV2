"use client";
import { useEffect, useRef, type ReactNode } from "react";
import "./site.css";

/**
 * Real app screens, framed, as the site's pictures.
 *
 * Every TMS site measured for design/SITE.md leads with its own product. The
 * approved previews in src/ui/previews are the product, built from the kit,
 * so they are shown as they are rather than redrawn: when the app changes,
 * the site changes with it, and nothing on the page is a mock-up of a screen
 * that does not exist.
 *
 * The screen is laid out at its real width and scaled to fit the frame. The
 * frame's height comes from aspect-ratio, so the page does not jump when the
 * scale is measured; until then a sensible default is used.
 *
 * `inert` and role="img": it is a picture. Its buttons and links must not be
 * tabbed into or read out as if they worked.
 */
function useFit(width: number) {
  const view = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = view.current;
    if (el === null) return;
    const set = () => el.style.setProperty("--s", String(el.clientWidth / width));
    set();
    const watch = new ResizeObserver(set);
    watch.observe(el);
    return () => watch.disconnect();
  }, [width]);
  return view;
}

/**
 * `zoom` lays the screen out narrower (1040px) so that, shown at half the
 * page's width beside some text, it is still big enough to read.
 */
export function Screen({
  url,
  label,
  zoom,
  children,
}: {
  url: string;
  label: string;
  zoom?: boolean;
  children: ReactNode;
}) {
  const view = useFit(zoom ? 1040 : 1280);
  return (
    <div className={zoom ? "screen zoom" : "screen"}>
      <div className="screen-bar" aria-hidden="true">
        <div className="screen-dots">
          <i />
          <i />
          <i />
        </div>
        <div className="screen-url">{url}</div>
      </div>
      <div className="screen-view" ref={view} role="img" aria-label={label}>
        <div className="screen-canvas app-frame" inert>
          {children}
        </div>
      </div>
    </div>
  );
}

export function Phone({ label, children }: { label: string; children: ReactNode }) {
  const view = useFit(390);
  return (
    <div className="phone">
      <div className="screen-view" ref={view} role="img" aria-label={label}>
        <div className="screen-canvas app-frame" inert>
          {children}
        </div>
      </div>
    </div>
  );
}
