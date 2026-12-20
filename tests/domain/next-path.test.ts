import { describe, expect, it } from 'vitest';
import { isInvitePath, safeNext } from '@/domain/next-path';

describe('safeNext', () => {
  it('keeps a path on this site', () => {
    expect(safeNext('/join/abc', '/today')).toBe('/join/abc');
    expect(safeNext('/loads/1?tab=money', '/today')).toBe('/loads/1?tab=money');
  });

  it('refuses anything that leaves the site', () => {
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'evil', '']) {
      expect(safeNext(bad, '/today')).toBe('/today');
    }
  });

  it('falls back when nothing was asked for', () => {
    expect(safeNext(null, '/today')).toBe('/today');
    expect(safeNext(undefined, '/onboarding')).toBe('/onboarding');
  });
});

describe('isInvitePath', () => {
  it('knows an invitation link', () => {
    expect(isInvitePath('/join/0123456789abcdef0123456789abcdef')).toBe(true);
  });

  it('is not fooled by anything else', () => {
    expect(isInvitePath('/join')).toBe(false);
    expect(isInvitePath('/join/abc/more')).toBe(false);
    expect(isInvitePath('/today')).toBe(false);
  });
});
