import { describe, expect, it } from 'vitest';
import {
  MOST_AGE_MS,
  parseSignatureHeader,
  signPaddleBody,
  verifyPaddleSignature,
} from '@/domain/paddle-signature';

const SECRET = 'pdl_ntfset_01jq_a_test_secret_not_a_real_one';
const BODY = '{"event_id":"evt_01","event_type":"subscription.created"}';
const NOW = new Date('2026-12-14T06:00:00Z');

describe('reading the header', () => {
  it('pulls out the two parts that matter', () => {
    expect(parseSignatureHeader('ts=1671552777;h1=abc123')).toEqual({
      ts: '1671552777',
      h1: 'abc123',
    });
  });

  it('copes with spacing and parts it does not know', () => {
    expect(parseSignatureHeader('ts=1671552777; h1=abc123; h2=deadbeef')).toEqual({
      ts: '1671552777',
      h1: 'abc123',
    });
  });

  it('refuses anything that is not that', () => {
    expect(parseSignatureHeader(null)).toBeNull();
    expect(parseSignatureHeader('')).toBeNull();
    expect(parseSignatureHeader('h1=abc123')).toBeNull();
    expect(parseSignatureHeader('ts=1671552777')).toBeNull();
    // A timestamp that is not a number, and a signature that is not hex.
    expect(parseSignatureHeader('ts=yesterday;h1=abc123')).toBeNull();
    expect(parseSignatureHeader('ts=1671552777;h1=zzzz')).toBeNull();
  });
});

describe('a post that really is from Paddle', () => {
  it('passes', () => {
    const header = signPaddleBody(BODY, SECRET, NOW);
    expect(verifyPaddleSignature(BODY, header, SECRET, NOW)).toEqual({ ok: true });
  });

  it('still passes a few hours later, because Paddle retries', () => {
    const header = signPaddleBody(BODY, SECRET, NOW);
    const later = new Date(NOW.getTime() + 4 * 60 * 60 * 1000);
    expect(verifyPaddleSignature(BODY, header, SECRET, later)).toEqual({ ok: true });
  });
});

describe('a post that is not', () => {
  it('refuses a body that has been changed by one character', () => {
    // The whole point. Somebody who can reach the endpoint must not be able to
    // edit the carrier's plan on the way through.
    const header = signPaddleBody(BODY, SECRET, NOW);
    const tampered = BODY.replace('subscription.created', 'subscription.updated');
    expect(verifyPaddleSignature(tampered, header, SECRET, NOW)).toEqual({
      ok: false,
      why: 'mismatch',
    });
  });

  it('refuses a signature made with another secret', () => {
    const header = signPaddleBody(BODY, 'a different secret entirely', NOW);
    expect(verifyPaddleSignature(BODY, header, SECRET, NOW)).toEqual({
      ok: false,
      why: 'mismatch',
    });
  });

  it('refuses a replay from last week', () => {
    const header = signPaddleBody(BODY, SECRET, NOW);
    const late = new Date(NOW.getTime() + MOST_AGE_MS + 1000);
    expect(verifyPaddleSignature(BODY, header, SECRET, late)).toEqual({
      ok: false,
      why: 'stale',
    });
  });

  it('refuses one signed in the future', () => {
    const header = signPaddleBody(BODY, SECRET, new Date(NOW.getTime() + MOST_AGE_MS + 1000));
    expect(verifyPaddleSignature(BODY, header, SECRET, NOW)).toEqual({
      ok: false,
      why: 'stale',
    });
  });

  it('refuses a malformed header without throwing', () => {
    expect(verifyPaddleSignature(BODY, 'nonsense', SECRET, NOW)).toEqual({
      ok: false,
      why: 'malformed',
    });
    expect(verifyPaddleSignature(BODY, null, SECRET, NOW)).toEqual({
      ok: false,
      why: 'malformed',
    });
  });

  it('refuses a signature of the wrong length without throwing', () => {
    // timingSafeEqual throws on a length mismatch, and a thrown error here is
    // a 500 that has Paddle retry a post we have already refused.
    const short = signPaddleBody(BODY, SECRET, NOW).replace(/h1=.*$/, 'h1=ab');
    expect(verifyPaddleSignature(BODY, short, SECRET, NOW)).toEqual({
      ok: false,
      why: 'mismatch',
    });
  });

  it('refuses everything when no secret is configured', () => {
    // Fail shut. An endpoint with no secret must not accept posts.
    const header = signPaddleBody(BODY, SECRET, NOW);
    expect(verifyPaddleSignature(BODY, header, '', NOW)).toEqual({
      ok: false,
      why: 'no secret',
    });
    expect(verifyPaddleSignature(BODY, header, '   ', NOW)).toEqual({
      ok: false,
      why: 'no secret',
    });
  });
});
