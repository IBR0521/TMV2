import { describe, expect, it } from 'vitest';
import { authFailure, authWords } from '@/domain/auth-failure';

/**
 * Which of the two things went wrong.
 *
 * This exists because the login screen said "that email and password do not
 * match an account" twice in one day when the truth was that it had never
 * managed to ask anybody: once on a phone with one port forwarded, once on a
 * deployment with no database configured. Hours went into looking for a wrong
 * password that was never wrong.
 */
describe('a refusal', () => {
  it('is what a 400 from the auth service means', () => {
    expect(authFailure({ name: 'AuthApiError', status: 400, message: 'Invalid login credentials' }))
      .toBe('refused');
  });

  it('says the same thing whether the email exists or not', () => {
    const wrongPassword = authWords(authFailure({ status: 400, message: 'Invalid login credentials' }));
    const noSuchUser = authWords(authFailure({ status: 400, message: 'Invalid login credentials' }));

    expect(wrongPassword).toBe(noSuchUser);
    // Nothing in the sentence hints at which it was. A login box that tells
    // you an email is registered is a tool for finding out who banks here.
    expect(wrongPassword).not.toMatch(/exist|found|registered|unknown/i);
  });
});

describe('never having asked', () => {
  it('knows a dropped connection', () => {
    expect(authFailure({ name: 'AuthRetryableFetchError', status: 0 })).toBe('unreachable');
  });

  it('knows the browser refusing to fetch at all', () => {
    expect(authFailure(new TypeError('Failed to fetch'))).toBe('unreachable');
  });

  /** The deployment with no Supabase settings — the one that caught us. */
  it('knows a client that was built with no address', () => {
    expect(authFailure(new Error('supabaseUrl is required.'))).toBe('unreachable');
  });

  it('knows the service having a bad day', () => {
    expect(authFailure({ status: 503, message: 'upstream' })).toBe('unreachable');
  });

  it('tells the person it is not their fault', () => {
    const said = authWords('unreachable');

    expect(said).toMatch(/could not be reached/i);
    expect(said).toMatch(/nothing is wrong with your details/i);
  });
});

describe('anything else', () => {
  it('is treated as a refusal, because guessing wrongly the other way is worse', () => {
    // Claiming the service is down when somebody simply mistyped would send
    // them off to check their internet instead of their password.
    expect(authFailure(null)).toBe('refused');
    expect(authFailure('something')).toBe('refused');
    expect(authFailure({ status: 422, message: 'weird' })).toBe('refused');
  });
});
