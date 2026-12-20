import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { safeNext } from '@/domain/next-path';
import { createDbClient } from '@/server/db/client';

/**
 * Where every email link lands: confirming a new account, and resetting a
 * password. It turns the link into a signed-in session and sends the person
 * on to where they were going.
 *
 * Before this existed, nothing did that. A confirmation link went to the home
 * page, the code in it was never used, and the person stood there signed out
 * with no idea whether it had worked; an invited driver lost the invitation
 * on the way. Found on the live site, 20 December 2026.
 *
 * Two kinds of link arrive here:
 *  - ?code=… is what Supabase sends by default. It can only be used in the
 *    browser that asked for it, because that browser holds the other half.
 *    Somebody who signs up on a laptop and opens the email on a phone has a
 *    good link that cannot be used there. By then the email is already
 *    confirmed (Supabase confirms before it hands out the code), so they are
 *    sent to sign in, told so, with their destination kept.
 *  - ?token_hash=…&type=… works in any browser, if the email template is set
 *    to send it.
 */
const TYPES: readonly EmailOtpType[] = ['signup', 'invite', 'magiclink', 'recovery', 'email_change', 'email'];

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const next = safeNext(params.get('next'), '/today');
  const recovering = next === '/reset-password' || params.get('type') === 'recovery';

  const db = await createDbClient();
  let signedIn = false;

  // Supabase puts its own refusal in the query when the link was used or ran out.
  const refused = params.get('error_code') ?? params.get('error');

  if (refused === null) {
    const code = params.get('code');
    const tokenHash = params.get('token_hash');
    const type = params.get('type');

    if (code !== null) {
      const { error } = await db.auth.exchangeCodeForSession(code);
      signedIn = error === null;
    } else if (tokenHash !== null && type !== null && (TYPES as readonly string[]).includes(type)) {
      const { error } = await db.auth.verifyOtp({ token_hash: tokenHash, type: type as EmailOtpType });
      signedIn = error === null;
    }
  }

  // redirect() rather than a hand-built response: it carries the session
  // cookies that exchanging the link just wrote, which is the whole point.
  if (signedIn) redirect(next);

  if (recovering) redirect('/forgot-password?link=expired');

  // A code is only handed out once the address is confirmed, so its failing
  // means "wrong browser", not "not confirmed". Anything else is a link that
  // was already used or ran out.
  const link = refused === null && params.get('code') !== null ? 'confirmed' : 'expired';
  const onward = new URLSearchParams({ link });
  if (next !== '/today') onward.set('next', next);
  redirect(`/login?${onward.toString()}`);
}
