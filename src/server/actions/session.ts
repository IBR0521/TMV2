'use server';

import { z } from 'zod';
import { sessionAction } from '../action';
import { createDbClient } from '../db/client';

/**
 * Signing out.
 *
 * A session action rather than a role-checked one: it needs somebody signed
 * in and nothing else — no company, no role. Ending the Supabase session
 * clears the cookies the browser holds, and nothing else in TruckMates knows
 * about sessions, so there is nothing else to tidy up.
 *
 * It does not redirect. A server action that throws Next's redirect inside
 * the wrapper's try/catch would be reported as a failure; the button sends
 * the browser to the sign-in page itself.
 */
export const signOut = sessionAction(z.object({}), async () => {
  const db = await createDbClient();
  await db.auth.signOut();

  return { signedOut: true };
});
