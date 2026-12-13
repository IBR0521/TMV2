import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A real key pointed at a laptop must not spend anything.
 *
 * Every end-to-end run uploads rate confirmations. With ANTHROPIC_API_KEY
 * sitting in .env.local, each of those was a real call on a real card — and
 * it had been happening here: twelve reads against a local database, about a
 * dollar, none of them for a draft any person ever looked at. The bill
 * arrives weeks later with nothing to say which afternoon caused it.
 *
 * The stand-in exists so a laptop can exercise the whole pipe for nothing.
 */
const LOCAL = 'http://127.0.0.1:54321';
const LIVE = 'https://mvrzivcypwtfjgsketnd.supabase.co';

async function readerWith(env: Record<string, string | undefined>): Promise<string> {
  vi.resetModules();
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const { documentReader } = await import('../../worker/ai/index');
  return documentReader().name;
}

describe('a reader that costs money', () => {
  const before = { ...process.env };

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    process.env = { ...before };
    vi.restoreAllMocks();
  });

  it('does not read for real against a database on this machine', async () => {
    expect(
      await readerWith({
        ANTHROPIC_API_KEY: 'sk-ant-not-a-real-key',
        NEXT_PUBLIC_SUPABASE_URL: LOCAL,
        READ_FOR_REAL: undefined,
      }),
    ).toBe('stand-in');
  });

  it('reads for real against a database that is not', async () => {
    expect(
      await readerWith({
        ANTHROPIC_API_KEY: 'sk-ant-not-a-real-key',
        NEXT_PUBLIC_SUPABASE_URL: LIVE,
        READ_FOR_REAL: undefined,
      }),
    ).not.toBe('stand-in');
  });

  it('still stands in when there is no key at all', async () => {
    expect(
      await readerWith({
        ANTHROPIC_API_KEY: undefined,
        NEXT_PUBLIC_SUPABASE_URL: LIVE,
        READ_FOR_REAL: undefined,
      }),
    ).toBe('stand-in');
  });

  it('lets somebody mean it, deliberately and in one place', async () => {
    expect(
      await readerWith({
        ANTHROPIC_API_KEY: 'sk-ant-not-a-real-key',
        NEXT_PUBLIC_SUPABASE_URL: LOCAL,
        READ_FOR_REAL: '1',
      }),
    ).not.toBe('stand-in');
  });
});
