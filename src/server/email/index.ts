import { resendSender } from './resend';
import type { Sender } from './sender';
import { standInSender } from './stand-in';

/**
 * Which sender this process has.
 *
 * A key in the environment means the real one. No key means the stand-in,
 * which sends nothing and says so on every invoice it touches.
 */
let sender: Sender | undefined;

export function emailSender(): Sender {
  if (sender === undefined) {
    const hasKey = (process.env.RESEND_API_KEY ?? '').trim() !== '';
    sender = hasKey ? resendSender() : standInSender();
  }
  return sender;
}

export type { Attachment, Letter, Sender, Sent } from './sender';
