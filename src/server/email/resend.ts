import { Resend } from 'resend';
import type { Sender, Sent } from './sender';

/**
 * Sending an invoice for real.
 *
 * Resend is the only email service TruckMates uses (CLAUDE.md rule 5). The
 * key is read from the environment by this file and nowhere else, and this
 * file is unreachable until there is one.
 *
 * The address it comes from is the carrier's own, on a domain they have
 * verified with Resend — a bill that arrives from a stranger's domain goes in
 * a broker's spam folder, and nobody finds out for thirty days.
 */
export function resendSender(): Sender {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;

  const client = new Resend(key);

  return {
    name: 'resend',
    send: async (letter): Promise<Sent> => {
      if (from === undefined || from.trim() === '') {
        return { ok: false, because: 'No sending address is set up for this carrier.' };
      }

      try {
        const result = await client.emails.send({
          from,
          to: letter.to,
          subject: letter.subject,
          text: letter.body,
          attachments: letter.attachments.map((attachment) => ({
            filename: attachment.filename,
            content: Buffer.from(attachment.bytes),
          })),
        });

        if (result.error) {
          // Said to the office. Resend's own wording is for the log.
          console.warn(`email: ${result.error.message}`);
          return { ok: false, because: 'That could not be sent. Try again shortly.' };
        }

        return { ok: true, by: 'resend', id: result.data?.id ?? null };
      } catch (problem) {
        console.warn(`email: ${String(problem)}`);
        return { ok: false, because: 'The email service could not be reached.' };
      }
    },
  };
}
