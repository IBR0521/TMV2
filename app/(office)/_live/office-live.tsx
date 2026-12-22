'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { liveDb } from '@/server/db/browser';

/**
 * Keeps every office screen up to date with the phones.
 *
 * Found by the owner on the live site, 22 December 2026: a driver tapped
 * Arrived and the office saw nothing until somebody reloaded. Nobody running
 * dispatch keeps pressing reload to find out whether a truck got there.
 *
 * Every change worth showing writes an events row in the same transaction
 * (arrived, departed, paperwork in, dispatched, delivered), so this follows
 * that one table over Supabase Realtime and re-reads the screen when a row
 * arrives. RLS applies to the subscription: another carrier's rows are never
 * sent here.
 *
 * A burst (a driver's queued taps arriving together after a dead zone) is one
 * re-read, not ten. A hidden tab re-reads once when it is looked at again,
 * not every time something happens behind it. Re-reading keeps what somebody
 * is typing: router.refresh() re-renders the server parts and leaves client
 * state alone.
 *
 * When the live connection is down (a laptop waking from sleep, a dropped
 * network) the screen falls back to re-reading every half minute, and when
 * the connection comes back it re-reads once, for whatever it missed.
 */
const SETTLE_MS = 1_500;
const FALLBACK_MS = 30_000;

export function OfficeLive({ companyId }: { companyId: string }) {
  const router = useRouter();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let fallback: ReturnType<typeof setInterval> | null = null;
    let missed = false;
    let wasLive = false;
    let everLive = false;
    let gone = false;

    const reread = () => {
      timer = null;
      if (document.visibilityState === 'visible') router.refresh();
      else missed = true;
    };

    const soon = () => {
      if (timer === null) timer = setTimeout(reread, SETTLE_MS);
    };

    const shown = () => {
      if (document.visibilityState === 'visible' && missed) {
        missed = false;
        router.refresh();
      }
    };

    let db: Awaited<ReturnType<typeof liveDb>> | null = null;
    let channel: RealtimeChannel | null = null;

    // A name of its own each time. React mounts this twice in development,
    // and Realtime refuses a second join under a name it is still closing;
    // the same would happen after a reconnect.
    const open = (live: Awaited<ReturnType<typeof liveDb>>): RealtimeChannel =>
      live
      .channel(`office-events:${companyId}:${crypto.randomUUID()}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'events', filter: `company_id=eq.${companyId}` },
        soon,
      )
      .subscribe((status) => {
        if (gone) return;
        if (status === 'SUBSCRIBED') {
          if (fallback !== null) clearInterval(fallback);
          fallback = null;
          // Back after a gap: whatever happened meanwhile was not heard.
          if (everLive && !wasLive) soon();
          wasLive = true;
          everLive = true;
        } else {
          wasLive = false;
          fallback ??= setInterval(soon, FALLBACK_MS);
        }
      });

    void liveDb().then((live) => {
      if (gone) return;
      db = live;
      channel = open(live);
    });

    document.addEventListener('visibilitychange', shown);

    return () => {
      gone = true;
      if (timer !== null) clearTimeout(timer);
      if (fallback !== null) clearInterval(fallback);
      document.removeEventListener('visibilitychange', shown);
      if (db !== null && channel !== null) void db.removeChannel(channel);
    };
  }, [companyId, router]);

  return null;
}
