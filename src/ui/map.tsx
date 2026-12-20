"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Map as MapLibreMap, Marker } from "maplibre-gl";
import { cn } from "./cn";

/**
 * A map: where a dock is, or where the trucks are.
 *
 * MapLibre GL drawing OpenFreeMap's tiles — free, no key, OpenStreetMap data
 * (owner's choice, 15 December 2026). The style follows the screen: the dark
 * basemap under the dark theme, a pale one under the light theme, switched
 * when the person switches.
 *
 * Two uses, one component:
 *  - `points`: labelled dots, each optionally a link (trucks on Dispatch).
 *    The view fits them all.
 *  - `pin` + `onPin`: one pin the person can drag, or place by clicking when
 *    there is none yet (a facility the geocoder missed). Clicking an existing
 *    pin's map does not move it — a stray click on a dock that was right must
 *    not quietly make it wrong; dragging is deliberate.
 *
 * Everything on top of the tiles is ordinary DOM in token classes, so the
 * markers read like the rest of the kit.
 */
export type MapPoint = {
  id: string;
  lat: number;
  lng: number;
  /** "117 · Marcus Reed". Short: it sits on the map. */
  label: string;
  /** Shown on hover: "seen 4 minutes ago · L-1042 to Dallas". */
  detail?: string;
  /** Old news: drawn quieter so the trucks seen recently stand out. */
  muted?: boolean;
  href?: string;
};

export type LatLng = { lat: number; lng: number };

const STYLE = {
  dark: "https://tiles.openfreemap.org/styles/dark",
  light: "https://tiles.openfreemap.org/styles/positron",
} as const;

/** The lower 48, for a map with nothing on it yet. */
const US_VIEW = { center: [-98.5, 39.5] as [number, number], zoom: 3.2 };

type MapLibre = typeof import("maplibre-gl");

/**
 * MapLibre, loaded only in the browser and only when a map is on screen.
 * Version 5 ships as a single script with its worker inside it, so nothing
 * needs serving beside it; bundled, its exports can arrive under `default`.
 */
async function maplibre(): Promise<MapLibre> {
  const loaded = (await import("maplibre-gl")) as MapLibre & { default?: MapLibre };
  return loaded.default ?? loaded;
}

function theme(): "dark" | "light" {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function pointElement(point: MapPoint, open: (href: string) => void): HTMLElement {
  const element = document.createElement(point.href === undefined ? "div" : "a");
  element.className = cn(
    "flex items-center gap-1.5 rounded-chip border border-border bg-surface px-2 py-0.5 text-12 whitespace-nowrap",
    point.muted ? "text-text-muted" : "text-text",
    point.href !== undefined && "cursor-pointer hover:border-primary",
  );
  if (point.detail !== undefined) element.title = point.detail;

  if (point.href !== undefined) {
    const href = point.href;
    (element as HTMLAnchorElement).href = href;
    element.addEventListener("click", (event) => {
      event.preventDefault();
      open(href);
    });
  }

  const dot = document.createElement("span");
  dot.className = cn("size-2 shrink-0 rounded-full", point.muted ? "bg-text-muted" : "bg-primary");
  const text = document.createElement("span");
  text.textContent = point.label;
  element.append(dot, text);
  return element;
}

function pinElement(): HTMLElement {
  const element = document.createElement("div");
  element.className = "size-5 rounded-full border-2 border-surface bg-primary cursor-grab";
  element.setAttribute("aria-label", "Pin");
  return element;
}

export function MapView({
  label,
  points = [],
  pin = null,
  onPin,
  size = "md",
}: {
  /** What the map shows, for screen readers: "Where the trucks are". */
  label: string;
  points?: MapPoint[];
  pin?: LatLng | null;
  onPin?: (place: LatLng) => void;
  size?: "md" | "lg";
}) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const pinMarker = useRef<Marker | null>(null);
  const [ready, setReady] = useState(false);
  const [broken, setBroken] = useState(false);

  // The latest callbacks, so the map is built once and not on every render.
  const onPinRef = useRef(onPin);
  const pinRef = useRef(pin);
  const routerRef = useRef(router);
  useLayoutEffect(() => {
    onPinRef.current = onPin;
    pinRef.current = pin;
    routerRef.current = router;
  });

  useEffect(() => {
    let cancelled = false;
    let observer: MutationObserver | null = null;

    void maplibre()
      .then(({ Map }) => {
        if (cancelled || box.current === null) return;

        const start = pinRef.current;
        const instance = new Map({
          container: box.current,
          style: STYLE[theme()],
          center: start === null ? US_VIEW.center : [start.lng, start.lat],
          zoom: start === null ? US_VIEW.zoom : 15,
          attributionControl: { compact: true },
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
        });

        instance.on("click", (event) => {
          // Only an empty map takes a click; an existing pin moves by dragging.
          if (onPinRef.current === undefined || pinRef.current !== null) return;
          onPinRef.current({ lat: event.lngLat.lat, lng: event.lngLat.lng });
        });

        instance.on("load", () => setReady(true));
        // A tile that fails to arrive is not worth a red screen, but it is
        // worth a line in the console for whoever is looking.
        instance.on("error", (event) => console.warn("Map:", event.error?.message ?? "unknown error"));
        map.current = instance;

        // The person switching light and dark in Settings, or their computer
        // switching at sunset.
        let current = theme();
        observer = new MutationObserver(() => {
          const next = theme();
          if (next === current) return;
          current = next;
          instance.setStyle(STYLE[next]);
        });
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      })
      .catch(() => {
        if (!cancelled) setBroken(true);
      });

    return () => {
      cancelled = true;
      observer?.disconnect();
      map.current?.remove();
      map.current = null;
    };
  }, []);

  // The labelled dots, redrawn when what they say changes.
  const pointsKey = JSON.stringify(points);
  useEffect(() => {
    const instance = map.current;
    if (!ready || instance === null) return;

    let alive = true;
    void maplibre().then(({ Marker: MarkerClass, LngLatBounds }) => {
      if (!alive) return;
      for (const marker of markers.current) marker.remove();
      markers.current = points.map((point) =>
        new MarkerClass({
          element: pointElement(point, (href) => routerRef.current.push(href as never)),
          anchor: "left",
          offset: [-4, 0],
        })
          .setLngLat([point.lng, point.lat])
          .addTo(instance),
      );

      if (points.length === 1) {
        const only = points[0] as MapPoint;
        instance.jumpTo({ center: [only.lng, only.lat], zoom: 9 });
      } else if (points.length > 1) {
        const bounds = new LngLatBounds();
        for (const point of points) bounds.extend([point.lng, point.lat]);
        // More room on the right: each label runs to the right of its dot.
        instance.fitBounds(bounds, {
          padding: { top: 48, bottom: 48, left: 48, right: 200 },
          maxZoom: 11,
          animate: false,
        });
      }
    });

    return () => {
      alive = false;
    };
    // pointsKey stands for points: same content, same markers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, pointsKey]);

  // The one draggable pin.
  useEffect(() => {
    const instance = map.current;
    if (!ready || instance === null) return;

    if (pin === null) {
      pinMarker.current?.remove();
      pinMarker.current = null;
      return;
    }

    if (pinMarker.current !== null) {
      pinMarker.current.setLngLat([pin.lng, pin.lat]);
      return;
    }

    let alive = true;
    void maplibre().then(({ Marker: MarkerClass }) => {
      if (!alive) return;
      const marker = new MarkerClass({ element: pinElement(), draggable: onPinRef.current !== undefined })
        .setLngLat([pin.lng, pin.lat])
        .addTo(instance);
      marker.on("dragend", () => {
        const at = marker.getLngLat();
        onPinRef.current?.({ lat: at.lat, lng: at.lng });
      });
      pinMarker.current = marker;
      instance.jumpTo({ center: [pin.lng, pin.lat], zoom: Math.max(instance.getZoom(), 15) });
    });

    return () => {
      alive = false;
    };
  }, [ready, pin]);

  return (
    <div
      role="region"
      aria-label={label}
      data-map-ready={ready ? "true" : undefined}
      className={cn(
        "relative w-full overflow-hidden rounded-md border border-border bg-surface-raised",
        size === "lg" ? "h-[70vh] min-h-96" : "h-72",
      )}
    >
      {/* Sized by height, not by inset: MapLibre's own stylesheet makes its
          container position: relative, which would undo an absolute fill. */}
      <div ref={box} className="h-full w-full" />
      {broken ? (
        <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-13 text-text-muted">
          The map could not be drawn on this computer.
        </div>
      ) : null}
    </div>
  );
}
