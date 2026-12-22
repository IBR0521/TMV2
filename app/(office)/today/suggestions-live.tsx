'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { liveDb } from '@/server/db/browser';

/**
 * Keeps Today live. It follows this company's suggestions over Supabase
 * Realtime and re-renders the page when one arrives or is resolved, so a card
 * the worker writes shows up without a refresh.
 *
 * RLS applies to a subscription exactly as it does to a query: another
 * carrier's rows are never sent to this browser.
 */
export function SuggestionsLive({ companyId }: { companyId: string }) {
  const router = useRouter();

  useEffect(() => {
    let gone = false;
    let db: Awaited<ReturnType<typeof liveDb>> | null = null;
    let channel: RealtimeChannel | null = null;

    void liveDb().then((live) => {
      if (gone) return;
      db = live;
      // A name of its own each time: React mounts this twice in development,
      // and Realtime refuses a second join under a name it is still closing.
      channel = live
      .channel(`suggestions:${companyId}:${crypto.randomUUID()}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'suggestions',
          filter: `company_id=eq.${companyId}`,
        },
        () => router.refresh(),
      )
      .subscribe();
    });

    return () => {
      gone = true;
      if (db !== null && channel !== null) void db.removeChannel(channel);
    };
  }, [companyId, router]);

  return null;
}
