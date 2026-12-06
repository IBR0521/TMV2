import type { ReactNode } from 'react';

/**
 * One numbered clause of a legal document: a heading and its paragraphs.
 *
 * Here rather than in the kit because nothing in the app reads like this —
 * the kit is for screens, and a page of prose is not a screen. It composes
 * token classes and nothing else, so the look still comes from one place.
 */
export function Clause({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="px-5 py-4 border-b border-border last:border-b-0 flex flex-col gap-2">
      <h2 className="m-0 text-15 font-semibold">{title}</h2>
      <div className="flex flex-col gap-2 text-14 text-text-secondary max-w-2xl">{children}</div>
    </div>
  );
}
