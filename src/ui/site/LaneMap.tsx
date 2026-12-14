"use client";

import { useEffect, useRef } from "react";
import { US_VIEWBOX, US_STATES, CITY } from "./usa";

/**
 * The lane map.
 *
 * Every site in this market leans on a large photograph — Samsara opens on an
 * aerial of a port, Flexport on a ship at sea, Motive on a driver's face. They
 * work because they are a real place, not an illustration of one. TruckMates
 * has no photographer, and a stock truck is worse than nothing, so the real
 * place here is the country itself: Census state geography, Albers equal-area
 * like every map of the lower 48 anyone has ever looked at, with a carrier's
 * own lanes drawn on it.
 *
 * The lanes draw themselves once, in the order a week runs. That is the only
 * motion, and it is the thing the picture is about.
 */

const LANES = [
  ["Dallas", "Atlanta", "live"],
  ["Memphis", "Chicago", ""],
  ["Laredo", "KansasCity", ""],
  ["Fresno", "Denver", ""],
  ["Savannah", "Columbus", ""],
  ["Lakeland", "Charlotte", ""],
] as const;

const LABELS = ["Dallas", "Atlanta", "Chicago", "Denver", "Laredo"] as const;

/** A lane bends, because a road does. The bow is perpendicular to the run. */
function bow(a: readonly [number, number], b: readonly [number, number]) {
  const [ax, ay] = a;
  const [bx, by] = b;
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  return `M${ax} ${ay}Q${mx - (dy / len) * len * 0.13} ${my + (dx / len) * len * 0.13} ${bx} ${by}`;
}

export function LaneMap() {
  const svg = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const el = svg.current;
    if (el === null) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.classList.add("drawn");
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("drawn");
          io.unobserve(entry.target);
        }
      },
      { threshold: 0.2 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <svg className="lanemap" viewBox={US_VIEWBOX} ref={svg} aria-label="Lanes run across the lower 48">
      <g className="land">
        {US_STATES.map((d, i) => (
          <path d={d} key={i} />
        ))}
      </g>

      <g className="lanes">
        {LANES.map(([from, to, kind], i) => (
          <path
            className={kind}
            d={bow(CITY[from]!, CITY[to]!)}
            key={`${from}-${to}`}
            style={{ ["--i" as string]: i }}
          />
        ))}
      </g>

      <g className="pins">
        {LANES.flatMap(([from, to]) => [from, to]).map((name) => (
          <circle cx={CITY[name]![0]} cy={CITY[name]![1]} r={4.5} key={name} />
        ))}
      </g>

      <g className="names">
        {LABELS.map((name) => (
          <text x={CITY[name]![0] + 12} y={CITY[name]![1] + 4} key={name}>
            {name}
          </text>
        ))}
      </g>
    </svg>
  );
}
