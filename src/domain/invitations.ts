/**
 * Whether an invitation can still be used. The token itself is made by the
 * server (randomness is not pure); this only judges an invitation's state.
 *
 * Pure: no database, no network, no clock.
 */
export const INVITATION_DAYS = 7;

export type InvitationState = {
  status: 'pending' | 'accepted' | 'revoked';
  expiresAt: Date | string;
};

export function invitationExpiresAt(createdAt: Date, days: number = INVITATION_DAYS): Date {
  return new Date(createdAt.getTime() + days * 24 * 60 * 60 * 1000);
}

export function isInvitationUsable(invitation: InvitationState, now: Date): boolean {
  if (invitation.status !== 'pending') return false;
  const expires =
    typeof invitation.expiresAt === 'string' ? new Date(invitation.expiresAt) : invitation.expiresAt;
  if (Number.isNaN(expires.getTime())) return false;
  return expires.getTime() > now.getTime();
}

/** Why an invitation cannot be used, in words a person can act on. */
export function invitationProblem(invitation: InvitationState, now: Date): string | null {
  if (invitation.status === 'accepted') return 'This invitation has already been used.';
  if (invitation.status === 'revoked') return 'This invitation was withdrawn.';
  if (!isInvitationUsable(invitation, now)) return 'This invitation has expired.';
  return null;
}

/**
 * The email that carries an invitation.
 *
 * Until December 2026 an invitation was only a link on a screen, for the
 * office to copy into a text message. A carrier setting up did not know that,
 * typed their drivers in, and waited for them to turn up in the app. Now the
 * link also arrives by email; the copy button stays, because a dispatcher
 * still reaches a driver by text more often than not.
 *
 * Plain text, like the invoice email: it is read on a phone in a truck cab.
 */
export type InvitationLetterInput = {
  company: string;
  role: 'dispatcher' | 'accounting' | 'driver';
  email: string;
  link: string;
  expiresAt: Date;
};

const ROLE_WORDS: Record<InvitationLetterInput['role'], string> = {
  dispatcher: 'a dispatcher',
  accounting: 'accounting',
  driver: 'a driver',
};

export function invitationLetter(input: InvitationLetterInput): { subject: string; body: string } {
  const until = input.expiresAt.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });

  if (input.role === 'driver') {
    return {
      subject: `${input.company} added you to the TruckMates driver app`,
      body: [
        `${input.company} dispatches with TruckMates. Open this link on your phone to see your loads, send paperwork and mark stops:`,
        '',
        input.link,
        '',
        `Sign up with this email address (${input.email}). The link works until ${until}.`,
        '',
        'If you were not expecting this, you can ignore it.',
      ].join('\n'),
    };
  }

  return {
    subject: `${input.company} invited you to TruckMates`,
    body: [
      `${input.company} invited you to TruckMates as ${ROLE_WORDS[input.role]}. Open this link to join:`,
      '',
      input.link,
      '',
      `Sign up with this email address (${input.email}). The link works until ${until}.`,
      '',
      'If you were not expecting this, you can ignore it.',
    ].join('\n'),
  };
}
