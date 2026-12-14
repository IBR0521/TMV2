import type { ReactNode } from "react";
import "./site.css";

/**
 * The small parts the inner site pages are built from.
 *
 * They live here rather than in the pages for the same reason the kit exists:
 * so that a heading on the pricing page and a heading on the terms page are
 * the same heading. They are not the app's kit — the site has its own
 * language — and nothing in the app may import them.
 */

/** The band every inner page opens with: an eyebrow, a title, a sentence. */
export function PageHead({
  tag,
  title,
  children,
}: {
  tag: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="band">
      <div className="wrap pagehead">
        <div className="tag">{tag}</div>
        <h1 className="display">{title}</h1>
        {children === undefined ? null : <p className="say">{children}</p>}
      </div>
    </div>
  );
}

/** A band of running text, set at a width that can actually be read. */
export function Prose({ children }: { children: ReactNode }) {
  return (
    <div className="band">
      <div className="wrap prose">{children}</div>
    </div>
  );
}

/** A ruled list of label-and-answer, the site's version of a panel of rows. */
export function Rows({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rows">
      <h2 className="rowstitle">{title}</h2>
      {children}
    </div>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rowsrow">
      <div className="k">{label}</div>
      <div className="v">{children}</div>
    </div>
  );
}

/**
 * What a fleet costs, worked out. A carrier compares software by the per-truck
 * number, so it is a column rather than a footnote, and every figure comes
 * from src/domain/pricing rather than being typed.
 */
export function PriceTable({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: readonly string[];
  rows: readonly (readonly string[])[];
}) {
  return (
    <table className="pricetable">
      <caption>{caption}</caption>
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={h} scope="col" className={i === 0 ? "" : "num"}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row[0]}>
            {row.map((cell, i) =>
              i === 0 ? (
                <th key={cell} scope="row">
                  {cell}
                </th>
              ) : (
                <td key={`${row[0]}-${i}`} className="num">
                  {cell}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
