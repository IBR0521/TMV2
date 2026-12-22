'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAnonKey, supabaseUrl } from '@/env';
import type { Database } from './database.types';

/**
 * The browser's own client, for signing in and for Realtime. It holds the same
 * session as the server client, so RLS applies to it in exactly the same way:
 * a subscriber is only sent rows its policies allow.
 */
let client: SupabaseClient<Database> | undefined;

export function browserDb(): SupabaseClient<Database> {
  client ??= createBrowserClient<Database>(supabaseUrl(), supabaseAnonKey());
  return client;
}

/**
 * The browser client, signed in for Realtime.
 *
 * A Realtime join goes out the moment it is asked for, and the client loads
 * its session from the cookie lazily, so a channel opened on page load joined
 * as nobody: RLS then refused every row, and the live screens never heard a
 * thing (found 22 December 2026; Today's suggestions had been doing this since
 * they were built). Loading the session first and handing its token to
 * Realtime makes the join as the person. Later token refreshes are passed on
 * by the client itself.
 */
export async function liveDb(): Promise<SupabaseClient<Database>> {
  const db = browserDb();
  const { data } = await db.auth.getSession();
  const token = data.session?.access_token;
  if (token !== undefined) await db.realtime.setAuth(token);
  return db;
}
