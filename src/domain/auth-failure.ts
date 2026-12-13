/**
 * Telling "your password is wrong" apart from "we could not ask".
 *
 * Pure: no database, no network, no clock.
 *
 * A sign-in screen must never say whether an email exists — that turns the
 * login box into a tool for finding out who banks here. So every genuine
 * refusal gets the same sentence, deliberately.
 *
 * But that sentence was also being shown when nothing had been asked at all.
 * It cost an afternoon twice in one day: once on a phone where only one port
 * was forwarded, and once on a deployment with no database configured. Both
 * times the screen said the password was wrong. Both times it was right.
 *
 * A transport failure reveals nothing about any account — it happens
 * identically whether the email exists or not — so saying so plainly gives
 * nothing away and saves somebody an afternoon.
 */
export type AuthFailure = 'refused' | 'unreachable';

type Shape = {
  name?: unknown;
  status?: unknown;
  code?: unknown;
  message?: unknown;
};

/**
 * Supabase answers a refusal with a 400 and a reason. A transport failure
 * arrives as a retryable fetch error, a status of 0, or — when the client was
 * built with no address at all — a plain TypeError from fetch itself.
 */
export function authFailure(error: unknown): AuthFailure {
  if (error === null || typeof error !== 'object') return 'refused';

  const { name, status, code, message } = error as Shape;

  if (name === 'AuthRetryableFetchError' || name === 'TypeError') return 'unreachable';
  if (code === 'ENOTFOUND' || code === 'ECONNREFUSED') return 'unreachable';
  if (status === 0 || status === undefined) return 'unreachable';
  if (typeof status === 'number' && status >= 500) return 'unreachable';

  if (typeof message === 'string') {
    const said = message.toLowerCase();
    if (
      said.includes('failed to fetch')
      || said.includes('networkerror')
      || said.includes('load failed')
      || said.includes('supabaseurl is required')
      || said.includes('supabasekey is required')
    ) {
      return 'unreachable';
    }
  }

  return 'refused';
}

/**
 * What a person reads. The refusal is the same sentence for a wrong password
 * and an email nobody has, on purpose.
 */
export function authWords(failure: AuthFailure): string {
  return failure === 'unreachable'
    ? 'TruckMates could not be reached. Nothing is wrong with your details — try again in a moment.'
    : 'That email and password do not match an account.';
}
