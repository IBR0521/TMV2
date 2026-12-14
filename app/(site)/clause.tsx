import type { ReactNode } from 'react';

/**
 * One numbered clause of a legal document: a heading and its paragraphs.
 *
 * Here rather than in the kit because nothing in the app reads like this —
 * the kit is for screens, and a page of prose is not a screen. It carries no
 * styling of its own: the look comes from the site's stylesheet, in one
 * place, the same as every other part of the public pages.
 */
export function Clause({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="clause">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
