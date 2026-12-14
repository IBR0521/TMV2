"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "./button";

/**
 * SidePanel: a record opened beside a list or board, so nobody loses their
 * place to look at one load. Approved by the owner, 14 December 2026.
 *
 * It is a page state, not a pop-up: the screen opens it with a link that adds
 * the record to the address (?load=…), and Close or Escape goes to
 * `closeHref`. Back, reload and a pasted link all behave.
 *
 * Over the right of the screen on a computer, the whole screen on a phone.
 * Hairline border, no shadow and no dimming: the list stays readable and
 * clickable behind it. The full page is always one button away, in `footer`.
 */
export function SidePanel({
  label,
  title,
  subtitle,
  closeHref,
  children,
  footer,
}: {
  /** What a screen reader calls it: "Load #1042". */
  label: string;
  title: ReactNode;
  subtitle?: ReactNode;
  closeHref: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);

  // Keyboard and screen reader users land on what they opened.
  useEffect(() => {
    heading.current?.focus();
  }, [label]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") router.push(closeHref, { scroll: false });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeHref, router]);

  return (
    <aside
      aria-label={label}
      className="fixed inset-y-0 right-0 z-30 w-full shell:w-[28rem] flex flex-col bg-surface border-l border-border"
    >
      <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-border">
        <div className="min-w-0">
          <h2 ref={heading} tabIndex={-1} className="m-0 text-18 font-semibold outline-none flex items-center gap-2.5 flex-wrap">
            {title}
          </h2>
          {subtitle ? <div className="text-13 text-text-secondary mt-1">{subtitle}</div> : null}
        </div>
        <Button size="sm" onClick={() => router.push(closeHref, { scroll: false })}>
          Close
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto">{children}</div>
      {footer ? <div className="px-5 py-4 border-t border-border flex gap-2 justify-end">{footer}</div> : null}
    </aside>
  );
}

/** A titled part of a SidePanel, split from the next by a hairline. */
export function SidePanelSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="border-b border-border last:border-b-0">
      <h3 className="m-0 px-5 pt-4 text-12 font-normal text-text-muted">{title}</h3>
      {children}
    </section>
  );
}
