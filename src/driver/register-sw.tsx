'use client';

import { useEffect } from 'react';

/**
 * Turns the driver app into something that opens with no signal.
 *
 * Registered from the driver screens only, with a scope of /d, so the office
 * app is never served out of a cache — a dispatcher looking at a stale board
 * would be worse than no cache at all.
 *
 * A browser that refuses is not an error worth showing anybody: the app still
 * works, it simply needs signal to open. That is the case on a desktop browser
 * with service workers switched off, and on the first load of a phone where
 * the user has not accepted the install yet.
 */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    navigator.serviceWorker.register('/driver-sw.js', { scope: '/d' }).catch(() => {
      /* no offline shell on this browser; the app still runs */
    });
  }, []);

  return null;
}
