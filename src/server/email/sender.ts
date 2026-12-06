/**
 * The seam between TruckMates and whatever sends email.
 *
 * The same shape as the document reader in worker/ai: everything that uses it
 * is written against this type and never against Resend, so an invoice can be
 * built, addressed and "sent" on a laptop with no account — and the one place
 * that would spend money is one file.
 *
 * Which sender ran is written onto the invoice, so a carrier can never
 * mistake a stand-in for a bill that actually left the building.
 */
export type Attachment = { filename: string; bytes: Uint8Array };

export type Letter = {
  to: string;
  subject: string;
  /** Plain text. An invoice email is read by accounts payable, not admired. */
  body: string;
  attachments: Attachment[];
};

export type Sent =
  | { ok: true; by: string; id: string | null }
  | { ok: false; because: string };

export type Sender = {
  /** Goes onto the record, so "sent" can always be traced to what sent it. */
  readonly name: string;
  send(letter: Letter): Promise<Sent>;
};
