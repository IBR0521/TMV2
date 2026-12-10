import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const requireContext = vi.fn();
const requireSession = vi.fn();
const accessFor = vi.fn();
const takeToken = vi.fn();

vi.mock('@/server/context', () => ({
  requireContext: () => requireContext(),
  requireSession: () => requireSession(),
}));

// The wrapper asks whether the account may still write; what it asks is
// tested in tests/domain/access.test.ts.
vi.mock('@/server/services/access', () => ({
  accessFor: () => accessFor(),
}));

// And whether they have asked for too much too fast. The counting itself is
// in the database and tested against it in tests/rls/rate-limits.test.ts;
// what is tested here is that the wrapper stops when told to.
vi.mock('@/server/services/limits', () => ({
  takeToken: (db: unknown, bucket: string) => takeToken(db, bucket),
}));

const PLENTY = { allowed: true, remaining: 99, retryAfter: 0 };
const NONE_LEFT = { allowed: false, remaining: 0, retryAfter: 240 };

const CAN_WRITE = { state: 'active', canWrite: true, daysLeft: 0, banner: null };
const READ_ONLY = {
  state: 'locked',
  canWrite: false,
  daysLeft: 0,
  banner: { tone: 'warning', label: 'Trial ended', words: 'Your trial has ended, so TruckMates is read-only.' },
};

const { action, sessionAction, ActionError, isWrappedAction } = await import('@/server/action');

const ctx = {
  userId: 'u1',
  authId: 'a1',
  email: 'owner@alpha.test',
  name: 'Ann',
  companyId: 'c1',
  role: 'dispatcher' as const,
  driverId: null,
  db: {} as never,
};

beforeEach(() => {
  requireContext.mockReset();
  requireSession.mockReset();
  accessFor.mockReset();
  takeToken.mockReset();
  requireContext.mockResolvedValue(ctx);
  requireSession.mockResolvedValue(ctx);
  accessFor.mockResolvedValue(CAN_WRITE);
  takeToken.mockResolvedValue(PLENTY);
});

describe('action()', () => {
  it('refuses to build an action whose input carries a company id', () => {
    expect(() => action(z.object({ company_id: z.uuid() }), ['owner'], async () => null)).toThrow(
      /may not contain company_id/,
    );
    expect(() => action(z.object({ companyId: z.uuid() }), ['owner'], async () => null)).toThrow(
      /may not contain companyId/,
    );
    expect(() =>
      sessionAction(z.object({ companyId: z.uuid() }), async () => null),
    ).toThrow(/companyId/);
  });

  it('marks what it builds as wrapped', () => {
    expect(isWrappedAction(action(z.object({}), ['owner'], async () => null))).toBe(true);
    expect(isWrappedAction(async () => null)).toBe(false);
  });

  it('turns a bad input into field errors instead of an exception', async () => {
    const run = action(z.object({ note: z.string().min(3) }), ['dispatcher'], async () => 'ok');

    const result = await run({ note: 'x' });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Check the highlighted fields.');
      expect(result.fieldErrors?.note).toBeDefined();
    }
  });

  it('checks the role before the handler runs', async () => {
    const handler = vi.fn(async () => 'ran');
    const run = action(z.object({}), ['owner'], handler);

    const result = await run({});

    expect(result).toEqual({ ok: false, error: 'Dispatcher cannot do this.' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('passes the context, never the input, as the source of the company', async () => {
    const run = action(z.object({ note: z.string() }), ['dispatcher'], async (c, input) => ({
      companyId: c.companyId,
      note: input.note,
    }));

    const result = await run({ note: 'hello' });

    expect(result).toEqual({ ok: true, data: { companyId: 'c1', note: 'hello' } });
  });

  it('shows a readable problem and hides an unexpected one', async () => {
    const readable = action(z.object({}), ['dispatcher'], async () => {
      throw new ActionError('That invitation is no longer open.');
    });
    expect(await readable({})).toEqual({ ok: false, error: 'That invitation is no longer open.' });

    const unexpected = action(z.object({}), ['dispatcher'], async () => {
      throw new Error('column "secret" does not exist');
    });
    expect(await unexpected({})).toEqual({
      ok: false,
      error: 'Something went wrong. Nothing was saved.',
    });
  });

  it('refuses when nobody is signed in', async () => {
    const { NotSignedInError } = await import('@/server/errors');
    requireContext.mockRejectedValue(new NotSignedInError());

    const run = action(z.object({}), ['dispatcher'], async () => 'ok');
    expect(await run({})).toEqual({ ok: false, error: 'Sign in to continue.' });
  });
});

describe('sessionAction()', () => {
  it('runs without a company or a role', async () => {
    const run = sessionAction(z.object({ token: z.string() }), async (session, input) => ({
      email: session.email,
      token: input.token,
    }));

    expect(await run({ token: 'abc' })).toEqual({
      ok: true,
      data: { email: 'owner@alpha.test', token: 'abc' },
    });
  });
});

describe('a read-only account', () => {
  it('refuses a write, in the banner own words', async () => {
    accessFor.mockResolvedValue(READ_ONLY);

    const write = action(z.object({}), ['dispatcher'], async () => 'saved');

    expect(await write({})).toEqual({
      ok: false,
      error: 'Your trial has ended, so TruckMates is read-only.',
    });
  });

  it('lets an action that only reads carry on, because exporting never stops', async () => {
    accessFor.mockResolvedValue(READ_ONLY);

    const read = action(z.object({}), ['dispatcher'], async () => 'a file', {
      readsOnly: true,
    });

    expect(await read({})).toEqual({ ok: true, data: 'a file' });
  });

  it('does not ask about the plan at all for an action that only reads', async () => {
    const read = action(z.object({}), ['dispatcher'], async () => 'a file', {
      readsOnly: true,
    });

    await read({});
    expect(accessFor).not.toHaveBeenCalled();
  });

  it('lets a driver carry on, because the trucks are still on the road', async () => {
    accessFor.mockResolvedValue(READ_ONLY);
    requireContext.mockResolvedValue({ ...ctx, role: 'driver' });

    const write = action(z.object({}), ['driver'], async () => 'sent');

    expect(await write({})).toEqual({ ok: true, data: 'sent' });
    expect(accessFor).not.toHaveBeenCalled();
  });

  it('checks the role before the plan: a dispatcher is told the right thing', async () => {
    accessFor.mockResolvedValue(READ_ONLY);

    const ownersOnly = action(z.object({}), ['owner'], async () => 'saved');

    expect(await ownersOnly({})).toEqual({ ok: false, error: 'Dispatcher cannot do this.' });
  });
});

describe('a ceiling on what one person can ask for', () => {
  it('asks nothing of the limiter for an action that carries no limit', async () => {
    const plain = action(z.object({}), ['dispatcher'], async () => 'saved');

    expect(await plain({})).toEqual({ ok: true, data: 'saved' });
    expect(takeToken).not.toHaveBeenCalled();
  });

  it('spends one, from the named bucket, with the session own client', async () => {
    const upload = action(z.object({}), ['dispatcher'], async () => 'a path', {
      limit: 'upload',
    });

    expect(await upload({})).toEqual({ ok: true, data: 'a path' });
    expect(takeToken).toHaveBeenCalledWith(ctx.db, 'upload');
  });

  it('refuses in words a person can act on, and does not run the handler', async () => {
    takeToken.mockResolvedValue(NONE_LEFT);
    const handler = vi.fn(async () => 'a path');

    const upload = action(z.object({}), ['dispatcher'], handler, { limit: 'upload' });

    expect(await upload({})).toEqual({
      ok: false,
      error: 'That is a lot of files at once. Try again in 4 minutes.',
    });
    expect(handler).not.toHaveBeenCalled();
  });

  /**
   * The point of the order: hammering an action costs one cheap write, not a
   * plan lookup and a handler, and the ceiling is the outermost gate on
   * anything that spends.
   */
  it('counts before it asks about the plan', async () => {
    takeToken.mockResolvedValue(NONE_LEFT);
    accessFor.mockResolvedValue(READ_ONLY);

    const send = action(z.object({}), ['dispatcher'], async () => 'sent', { limit: 'email' });

    expect(await send({})).toEqual({
      ok: false,
      error: 'That is a lot of email at once. Try again in 4 minutes.',
    });
    expect(accessFor).not.toHaveBeenCalled();
  });

  it('checks the role first, so the wrong person is told that and not to wait', async () => {
    takeToken.mockResolvedValue(NONE_LEFT);

    const ownersOnly = action(z.object({}), ['owner'], async () => 'sent', { limit: 'email' });

    expect(await ownersOnly({})).toEqual({ ok: false, error: 'Dispatcher cannot do this.' });
    expect(takeToken).not.toHaveBeenCalled();
  });

  /** The two pre-company doors: creating a carrier and accepting an invite. */
  it('holds for a session action too', async () => {
    takeToken.mockResolvedValue(NONE_LEFT);
    const handler = vi.fn(async () => ({ companyId: 'c9' }));

    const join = sessionAction(z.object({ token: z.string() }), handler, { limit: 'join' });

    expect(await join({ token: 'a'.repeat(40) })).toEqual({
      ok: false,
      error: 'That is too many tries. Try again in 4 minutes.',
    });
    expect(handler).not.toHaveBeenCalled();
    expect(takeToken).toHaveBeenCalledWith(ctx.db, 'join');
  });
});
