import { describe, expect, it } from 'vitest';
import {
  INVITATION_DAYS,
  invitationExpiresAt,
  invitationLetter,
  invitationProblem,
  isInvitationUsable,
} from '@/domain/invitations';

const now = new Date('2026-11-25T12:00:00Z');

describe('invitations', () => {
  it('expires seven days after it is made', () => {
    expect(INVITATION_DAYS).toBe(7);
    expect(invitationExpiresAt(now).toISOString()).toBe('2026-12-02T12:00:00.000Z');
  });

  it('is usable only while pending and unexpired', () => {
    expect(isInvitationUsable({ status: 'pending', expiresAt: '2026-11-30T12:00:00Z' }, now)).toBe(true);
    expect(isInvitationUsable({ status: 'pending', expiresAt: '2026-11-20T12:00:00Z' }, now)).toBe(false);
    expect(isInvitationUsable({ status: 'accepted', expiresAt: '2026-11-30T12:00:00Z' }, now)).toBe(false);
    expect(isInvitationUsable({ status: 'revoked', expiresAt: '2026-11-30T12:00:00Z' }, now)).toBe(false);
  });

  it('says why it cannot be used', () => {
    expect(invitationProblem({ status: 'pending', expiresAt: '2026-11-30T12:00:00Z' }, now)).toBeNull();
    expect(invitationProblem({ status: 'accepted', expiresAt: '2026-11-30T12:00:00Z' }, now)).toMatch(
      /already been used/,
    );
    expect(invitationProblem({ status: 'revoked', expiresAt: '2026-11-30T12:00:00Z' }, now)).toMatch(
      /withdrawn/,
    );
    expect(invitationProblem({ status: 'pending', expiresAt: '2026-11-01T12:00:00Z' }, now)).toMatch(
      /expired/,
    );
  });
});

describe('the invitation email', () => {
  const base = {
    company: 'Prairie Line Transport',
    email: 'amon@example.com',
    link: 'https://www.truckmates-logistic.com/join/abc',
    expiresAt: new Date('2026-12-29T09:00:00Z'),
  };

  it('tells a driver it is the driver app, where to open it and which address to use', () => {
    const letter = invitationLetter({ ...base, role: 'driver' });
    expect(letter.subject).toBe('Prairie Line Transport added you to the TruckMates driver app');
    expect(letter.body).toContain(base.link);
    expect(letter.body).toContain('on your phone');
    expect(letter.body).toContain('(amon@example.com)');
    expect(letter.body).toContain('until December 29');
  });

  it('names the role for the office', () => {
    const letter = invitationLetter({ ...base, role: 'dispatcher' });
    expect(letter.subject).toBe('Prairie Line Transport invited you to TruckMates');
    expect(letter.body).toContain('as a dispatcher');
    expect(letter.body).toContain(base.link);
  });

  it('reads the expiry in UTC, whatever the server clock', () => {
    const late = invitationLetter({ ...base, role: 'accounting', expiresAt: new Date('2026-12-29T23:30:00Z') });
    expect(late.body).toContain('until December 29');
  });
});
