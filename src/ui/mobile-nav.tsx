"use client";

import { useEffect, useState } from "react";
import { Button } from "./button";
import { cn } from "./cn";
import { UiLink } from "./link";
import { menuFor, ROLE_LABEL, type NavKey, type Role } from "./navigation";
import { Wordmark } from "./wordmark";

/**
 * The menu on a phone: a bar that stays at the top, and a drawer under it.
 *
 * Below `--breakpoint-shell` the sidebar would be a band ten items tall
 * pushing the page off the screen, so the shell shows this instead. Above it
 * this is not rendered at all and the sidebar does its job.
 *
 * It is the same menu, from the same `menuFor(role)` — a phone must not have
 * a different idea of what a role can reach — and the same badge on Today,
 * because a count nobody can see until they open a drawer is not a count.
 *
 * Rows are 44px of thumb, as the driver app's are: this is used in a cab.
 */
export function MobileNav({
  role,
  active,
  companyName,
  todayCount,
  planLabel,
}: {
  role: Exclude<Role, "driver">;
  active: NavKey;
  companyName: string;
  todayCount?: number;
  planLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const items = menuFor(role);

  // Escape closes it, the way every drawer anybody has used does.
  useEffect(() => {
    if (!open) return;

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="shell:hidden w-full sticky top-0 z-20 bg-surface border-b border-border">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <Wordmark />
        <div className="flex items-center gap-3">
          {todayCount && !open ? (
            <UiLink href="/today" className="text-13 text-link">
              {todayCount} on Today
            </UiLink>
          ) : null}
          <Button
            size="sm"
            aria-expanded={open}
            aria-controls="main-menu-drawer"
            onClick={() => setOpen((shown) => !shown)}
          >
            {open ? "Close" : "Menu"}
          </Button>
        </div>
      </div>

      {open ? (
        <nav
          id="main-menu-drawer"
          aria-label="Main"
          className="border-t border-border px-3 py-3 flex flex-col gap-0.5 max-h-dvh overflow-y-auto text-15"
        >
          {items.map((item) => {
            const isActive = item.key === active;
            const Icon = item.icon;

            return (
              <UiLink
                key={item.key}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                onClick={() => setOpen(false)}
                className={cn(
                  "flex items-center gap-3 px-2.5 py-3 rounded-md",
                  isActive ? "bg-selected text-text font-medium" : "text-text-secondary",
                  item.key === "settings" && "mt-2",
                )}
              >
                <Icon className={isActive ? "text-link" : undefined} />
                <span className="flex-1">{item.label}</span>
                {item.key === "today" && todayCount ? (
                  <span className="text-13 text-link">{todayCount}</span>
                ) : null}
              </UiLink>
            );
          })}

          <div className="mt-3 pt-3 px-2.5 border-t border-border text-13 flex items-center justify-between gap-3">
            <div>
              <div>{companyName}</div>
              <div className="text-text-muted">
                {planLabel ? `${ROLE_LABEL[role]} · ${planLabel}` : ROLE_LABEL[role]}
              </div>
            </div>
            <UiLink href="/settings" onClick={() => setOpen(false)} className="text-link">
              Settings
            </UiLink>
          </div>
        </nav>
      ) : null}
    </div>
  );
}
