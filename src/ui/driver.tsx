import type { ReactNode } from "react";
import { cn } from "./cn";
import { StatusChip } from "./data";
import { IconCamera, IconLoads, IconPay, IconUser } from "./icons";
import { UiLink } from "./link";

/**
 * Driver app pieces. Built for one thumb, a glance at a dock, and no signal.
 * Text is 15px; touch targets are at least 44px; the main action is Button size="xl" variant="primary".
 */
export function DriverScreen({ title, sync, children, actions, tab }: {
  title: string;
  /** Pending outbox items; when offline or > 0 the badge shows. */
  sync?: { offline: boolean; waiting: number };
  /**
   * The thing to do on this screen, pinned above the tabs where a thumb is.
   *
   * A driver reads a screen holding a phone in one hand, often in the rain,
   * and the one action that matters must not be somewhere they have to go
   * looking for. Before this, Send sat under however many pages had been
   * photographed, so four pages put it off the bottom of the screen.
   */
  actions?: ReactNode;
  tab: "loads" | "capture" | "pay" | "me";
  children: ReactNode;
}) {
  return (
    // h-dvh and not min-h-dvh: the screen is a frame, not a document. The
    // middle scrolls; the title, the action and the tabs stay where the
    // driver last saw them. The tab bar used to scroll away too.
    <div className="mx-auto w-full max-w-[430px] h-dvh box-border bg-bg text-text font-sans text-15 flex flex-col">
      <div className="flex justify-between items-center px-5 pt-5 pb-3">
        <div className="text-16 font-semibold">{title}</div>
        {sync && (sync.offline || sync.waiting > 0) ? (
          <StatusChip tone="warning" dot>
            {sync.offline ? "Offline" : "Syncing"}
            {sync.waiting > 0 ? ` · ${sync.waiting} waiting` : ""}
          </StatusChip>
        ) : null}
      </div>
      {/* min-h-0, or a flex child refuses to shrink and nothing scrolls. */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-1 pb-4 flex flex-col gap-4">
        {children}
      </div>
      {actions ? (
        <div className="px-5 pt-3 pb-1 border-t border-border bg-bg flex flex-col gap-2">
          {actions}
        </div>
      ) : null}
      <DriverTabBar active={tab} />
    </div>
  );
}

export function DriverCaption({ children }: { children: ReactNode }) {
  return <div className="text-13 text-text-muted">{children}</div>;
}

export function DriverCard({ children, label, padded = true }: { children: ReactNode; label?: string; padded?: boolean }) {
  return (
    <section aria-label={label} className={cn("border border-border rounded-xl bg-surface", padded && "p-4.5")}>
      {children}
    </section>
  );
}

export function DriverKeyValue({ label, value, first }: { label: string; value: ReactNode; first?: boolean }) {
  return (
    <div className={cn("flex justify-between text-14", first ? "mt-4 pt-3.5 border-t border-border" : "mt-2.5")}>
      <span className="text-text-muted">{label}</span>
      <span className="font-medium">{value}</span>
    </div>
  );
}

/** Office instructions shown inside a driver card. */
export function InsetNote({ children }: { children: ReactNode }) {
  return <div className="mt-3.5 p-3 rounded-lg bg-surface-raised text-14 leading-[1.45] text-text-secondary">{children}</div>;
}

/**
 * Checklist rows (BOL, POD, lumper receipt) inside a DriverCard with padded={false}.
 * `action` is for a row that can be acted on — a page of a capture that was taken badly
 * and needs dropping. Without it the row renders exactly as it always has.
 */
export function ChecklistRow({ label, status, action }: { label: ReactNode; status?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex justify-between items-center gap-3 px-4 py-3.5 border-b border-border last:border-b-0">
      <span className="min-w-0">{label}</span>
      {status === undefined ? null : <span className="text-13 text-text-muted">{status}</span>}
      {action}
    </div>
  );
}

const TABS = [
  { key: "loads", label: "Loads", href: "/d", icon: IconLoads },
  { key: "capture", label: "Capture", href: "/d/capture", icon: IconCamera },
  { key: "pay", label: "Pay", href: "/d/pay", icon: IconPay },
  { key: "me", label: "Me", href: "/d/me", icon: IconUser },
] as const;

export function DriverTabBar({ active }: { active: "loads" | "capture" | "pay" | "me" }) {
  return (
    <nav aria-label="Driver" className="flex border-t border-border bg-surface px-2 pt-2 pb-5">
      {TABS.map((t) => {
        const Icon = t.icon;
        const isActive = t.key === active;
        return (
          <UiLink
            key={t.key}
            href={t.href}
            aria-current={isActive ? "page" : undefined}
            className={cn("flex-1 flex flex-col items-center gap-1 py-1.5 text-11", isActive ? "text-link" : "text-text-muted")}
          >
            <Icon size={22} />
            {t.label}
          </UiLink>
        );
      })}
    </nav>
  );
}
