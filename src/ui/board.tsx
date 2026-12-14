import type { CSSProperties, ReactNode } from "react";
import { cn } from "./cn";
import { Button } from "./button";
import { Amount } from "./data";
import { UiLink } from "./link";

/**
 * Dispatch board: trucks × days. Blocks span whole day columns.
 * Wrap the board in a Panel; it scrolls sideways on narrow screens.
 */
function gridStyle(days: number): CSSProperties {
  return { gridTemplateColumns: `190px repeat(${days}, minmax(0, 1fr))` };
}

export function Board({ days, children }: { days: Array<{ label: string; today?: boolean }>; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      {/* Wide enough that a week's day columns still hold a city name. */}
      <div style={{ minWidth: Math.max(760, 190 + days.length * 92) }}>
        <div className="grid border-b border-border text-12 text-text-muted" style={gridStyle(days.length)}>
          <div className="px-4.5 py-3">Truck</div>
          {days.map((d) => (
            <div key={d.label} className={cn("p-3 border-l border-border", d.today && "text-text font-medium")}>
              {d.label}
            </div>
          ))}
        </div>
        {children}
      </div>
    </div>
  );
}

/** One truck's row. Pass the same `days` count as the Board. */
export function BoardRow({
  days,
  unit,
  driver,
  children,
}: {
  days: number;
  unit: string;
  driver: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-x-2 items-center py-2.5 pr-3 border-b border-border last:border-b-0" style={gridStyle(days)}>
      <div className="pl-4.5">
        <div className="font-medium">{unit}</div>
        <div className="text-12 text-text-muted">{driver}</div>
      </div>
      {children}
    </div>
  );
}

/**
 * A block on the board.
 * load: booked or moving · late: running late (warning) · free: truck available
 * suggested: v2's suggested assignment (click to assign) · home: home time
 */
export function LoadBlock({
  kind,
  startDay,
  span = 1,
  title,
  detail,
  href,
}: {
  kind: "load" | "late" | "free" | "suggested" | "home";
  /** Where clicking the block goes: the load, opened beside the board. */
  href?: string;
  /** 1-based day column where the block starts. */
  startDay: number;
  span?: number;
  title: ReactNode;
  detail?: ReactNode;
}) {
  const styles = {
    load: "bg-load-fill border border-load-border",
    late: "bg-warning-fill border border-warning",
    free: "border border-dashed border-border-control text-text-muted",
    suggested: "border border-dashed border-primary",
    home: "bg-neutral-fill border border-border-input text-text-secondary",
  } as const;
  const titleCls = kind === "suggested" ? "font-medium text-link" : kind === "free" || kind === "home" ? "" : "font-medium";
  const detailCls = kind === "late" ? "text-warning" : "text-text-secondary";
  const cls = cn("rounded-sm px-2.5 py-1.75 text-12 min-w-0", styles[kind]);
  const placed = { gridColumn: `${startDay + 1} / span ${span}` };
  const inner = (
    <>
      <div className={cn(titleCls, href && "truncate")}>{title}</div>
      {detail ? <div className={cn(detailCls, href && "truncate")}>{detail}</div> : null}
    </>
  );
  if (href) {
    return (
      <UiLink href={href} scroll={false} className={cn(cls, "block hover:border-primary focus-visible:outline-2 focus-visible:outline-link")} style={placed}>
        {inner}
      </UiLink>
    );
  }
  return (
    <div className={cls} style={placed}>
      {inner}
    </div>
  );
}

/** A load waiting for a driver, in the left panel of the dispatch board. */
export function UnassignedLoad({
  number,
  rateCents,
  route,
  meta,
  primary,
  onAssign,
}: {
  number: string;
  rateCents: number;
  route: string;
  meta: string;
  /** Only the first one gets the primary button. */
  primary?: boolean;
  onAssign?: () => void;
}) {
  return (
    <div className="px-4.5 py-3.5 border-b border-border last:border-b-0">
      <div className="flex justify-between">
        <span className="font-medium">{number}</span>
        <Amount cents={rateCents} decimals={false} className="text-13" />
      </div>
      <div className="text-text-secondary mt-1">{route}</div>
      <div className="flex justify-between items-center mt-2.5">
        <span className="text-12 text-text-muted">{meta}</span>
        <Button size="xs" variant={primary ? "primary" : "secondary"} onClick={onAssign}>
          Assign
        </Button>
      </div>
    </div>
  );
}

/**
 * Date range control: ‹ Nov 25 – Nov 28 ›. Give it the two addresses and the
 * arrows go there; without them they are drawn and do nothing.
 */
export function DateRange({ label, previousHref, nextHref }: { label: string; previousHref?: string; nextHref?: string }) {
  const arrow = "h-9 w-9 bg-surface border-0 text-text-secondary";
  return (
    <div className="flex items-center border border-border-input rounded-md overflow-hidden">
      {previousHref ? (
        <UiLink href={previousHref} aria-label="Previous days" className={cn(arrow, "flex items-center justify-center")}>‹</UiLink>
      ) : (
        <button type="button" aria-label="Previous days" className={arrow}>‹</button>
      )}
      <div className="px-3 text-13 border-x border-border-input leading-9 whitespace-nowrap">{label}</div>
      {nextHref ? (
        <UiLink href={nextHref} aria-label="Next days" className={cn(arrow, "flex items-center justify-center")}>›</UiLink>
      ) : (
        <button type="button" aria-label="Next days" className={arrow}>›</button>
      )}
    </div>
  );
}
