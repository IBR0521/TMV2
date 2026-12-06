import type { Sender, Sent } from './sender';

/**
 * A sender for a laptop with no Resend account.
 *
 * It does not send anything. What it does is answer in the shape a real send
 * has, so the whole path — build the packet, address it, record that it went,
 * start the due-date clock — can be built and used before anyone signs up for
 * anything.
 *
 * It writes "stand-in" onto the invoice, and every screen that shows a sent
 * invoice says in words when that is what sent it. An invoice a carrier
 * believes was sent, and was not, is the worst bug this phase could have.
 */
export function standInSender(): Sender {
  return {
    name: 'stand-in',
    send: (letter): Promise<Sent> => {
      console.log(
        `email: nothing was sent. "${letter.subject}" to ${letter.to}`
          + ` with ${letter.attachments.length} attachment(s).`,
      );

      return Promise.resolve({ ok: true, by: 'stand-in', id: null });
    },
  };
}
