import { PDFDocument, StandardFonts, grayscale } from 'pdf-lib';

/**
 * The packet: the invoice, and everything that proves it.
 *
 * docs/spec/flows.md, flow 3: "the packet PDF is built: invoice, rate con,
 * BOL, POD." A broker or a factor wants one file, in that order, and a
 * carrier who has to assemble it by hand does it at ten at night.
 *
 * This part is the drawing and the stitching, and takes bytes rather than a
 * database: the invoice as data, the documents as the PDFs they already are.
 * Fetching and storing is the caller's job, because the office does it with
 * the signed-in user's session and the worker does it with the service key.
 *
 * pdf-lib, not the hand-written writer in src/domain/pdf.ts. That one embeds
 * photographs, which is all a phone needs; this one lays out text and copies
 * pages out of somebody else's PDF, and writing a PDF parser by hand is not
 * something to defend.
 */
export type PacketInvoice = {
  invoiceNumber: string;
  issuedOn: string;
  dueOn: string;
  carrierName: string;
  carrierAddress: string | null;
  carrierMcNumber: string | null;
  billTo: string;
  lines: { description: string; amountCents: number }[];
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  /** Load numbers the invoice covers, for the broker's own filing. */
  loadNumbers: string[];
  notes: string | null;
};

export type Attachment = { label: string; bytes: Uint8Array };

const PAGE = { width: 612, height: 792 };
const MARGIN = 54;

/**
 * Money, as an invoice prints it: always two decimals, unlike the screens,
 * where a round figure reads better. A bill showing "$2,712" looks like a
 * draft, and a broker's accounts payable will key in exactly what they see.
 */
export function dollars(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const whole = Math.floor(Math.abs(cents) / 100).toLocaleString('en-US');
  const rest = String(Math.abs(cents) % 100).padStart(2, '0');

  return sign + '$' + whole + '.' + rest;
}

/** The invoice itself, as one page. */
async function invoicePage(invoice: PacketInvoice): Promise<PDFDocument> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([PAGE.width, PAGE.height]);

  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  // Greys, because an invoice is printed and faxed and photocopied. Colour on
  // a bill survives none of that and helps nobody read it.
  const ink = grayscale(0.07);
  const quiet = grayscale(0.45);
  const hairline = grayscale(0.86);

  let y = PAGE.height - MARGIN;

  const write = (
    text: string,
    options: { size?: number; font?: typeof regular; colour?: typeof ink; x?: number } = {},
  ) => {
    page.drawText(text, {
      x: options.x ?? MARGIN,
      y,
      size: options.size ?? 10,
      font: options.font ?? regular,
      color: options.colour ?? ink,
    });
  };

  /** Right-aligned, for money. */
  const writeRight = (text: string, options: { size?: number; font?: typeof regular } = {}) => {
    const font = options.font ?? regular;
    const size = options.size ?? 10;
    page.drawText(text, {
      x: PAGE.width - MARGIN - font.widthOfTextAtSize(text, size),
      y,
      size,
      font,
      color: ink,
    });
  };

  write(invoice.carrierName, { size: 18, font: bold });
  y -= 16;

  for (const line of [invoice.carrierAddress, invoice.carrierMcNumber === null ? null : `MC ${invoice.carrierMcNumber}`]) {
    if (line === null) continue;
    write(line, { size: 9, colour: quiet });
    y -= 12;
  }

  y -= 14;
  write(`Invoice ${invoice.invoiceNumber}`, { size: 14, font: bold });
  writeRight(dollars(invoice.totalCents), { size: 14, font: bold });
  y -= 18;

  write(`Issued ${invoice.issuedOn}   Due ${invoice.dueOn}`, { size: 9, colour: quiet });
  y -= 24;

  write('Bill to', { size: 9, colour: quiet });
  y -= 13;
  write(invoice.billTo, { size: 11, font: bold });
  y -= 13;

  if (invoice.loadNumbers.length > 0) {
    write(
      `${invoice.loadNumbers.length === 1 ? 'Load' : 'Loads'} ${invoice.loadNumbers.join(', ')}`,
      { size: 9, colour: quiet },
    );
    y -= 13;
  }

  y -= 14;
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: PAGE.width - MARGIN, y },
    thickness: 0.75,
    color: hairline,
  });
  y -= 18;

  for (const line of invoice.lines) {
    write(line.description, { size: 10 });
    writeRight(dollars(line.amountCents));
    y -= 16;
  }

  y -= 6;
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: PAGE.width - MARGIN, y },
    thickness: 0.75,
    color: hairline,
  });
  y -= 18;

  if (invoice.taxCents !== 0) {
    write('Subtotal', { size: 10, colour: quiet });
    writeRight(dollars(invoice.subtotalCents));
    y -= 15;
    write('Tax', { size: 10, colour: quiet });
    writeRight(dollars(invoice.taxCents));
    y -= 15;
  }

  write('Total due', { size: 12, font: bold });
  writeRight(dollars(invoice.totalCents), { size: 12, font: bold });
  y -= 24;

  if (invoice.notes !== null && invoice.notes.trim() !== '') {
    write(invoice.notes.slice(0, 400), { size: 9, colour: quiet });
  }

  return pdf;
}

/** What the first bytes say a file is. A name or a stored mime can be wrong. */
function shapeOf(bytes: Uint8Array): 'pdf' | 'jpeg' | 'png' | null {
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'pdf';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  return null;
}

/**
 * A photograph on a letter page of its own, as large as fits.
 *
 * The driver's phone sends PDFs, but a POD the broker emailed or the office
 * photographed is as often a JPEG, and leaving it out of the packet is
 * leaving out the one page the broker pays against.
 */
async function photoPage(packet: PDFDocument, bytes: Uint8Array, shape: 'jpeg' | 'png'): Promise<void> {
  const image = shape === 'jpeg' ? await packet.embedJpg(bytes) : await packet.embedPng(bytes);
  const room = { width: PAGE.width - MARGIN * 2, height: PAGE.height - MARGIN * 2 };
  const scale = Math.min(room.width / image.width, room.height / image.height, 1);
  const width = image.width * scale;
  const height = image.height * scale;

  const page = packet.addPage([PAGE.width, PAGE.height]);
  page.drawImage(image, {
    x: (PAGE.width - width) / 2,
    y: (PAGE.height - height) / 2,
    width,
    height,
  });
}

export type PacketResult = {
  bytes: Uint8Array;
  /** What went in, in order, for the office to see what the broker will get. */
  contents: string[];
  /** Attachments that could not be read and were left out. */
  unreadable: string[];
};

/**
 * The invoice, then the paperwork behind it.
 *
 * A document that cannot be opened is left out and named, rather than
 * stopping the packet: a broker would rather have the invoice and three of
 * four documents than nothing at all, and somebody can chase the fourth.
 */
export async function buildPacket(
  invoice: PacketInvoice,
  attachments: readonly Attachment[],
): Promise<PacketResult> {
  const packet = await PDFDocument.create();

  const front = await invoicePage(invoice);
  const [page] = await packet.copyPages(front, [0]);
  packet.addPage(page);

  const contents = [`Invoice ${invoice.invoiceNumber}`];
  const unreadable: string[] = [];

  for (const attachment of attachments) {
    try {
      const shape = shapeOf(attachment.bytes);
      if (shape === 'jpeg' || shape === 'png') {
        await photoPage(packet, attachment.bytes, shape);
      } else {
        const source = await PDFDocument.load(attachment.bytes, { ignoreEncryption: true });
        const pages = await packet.copyPages(source, source.getPageIndices());
        for (const copied of pages) packet.addPage(copied);
      }
      contents.push(attachment.label);
    } catch {
      unreadable.push(attachment.label);
    }
  }

  packet.setTitle(`Invoice ${invoice.invoiceNumber}`);
  packet.setProducer('TruckMates');

  return { bytes: await packet.save(), contents, unreadable };
}
