import { PDFDocument, StandardFonts, grayscale, type PDFImage, type PDFPage } from 'pdf-lib';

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
export type PacketStop = {
  type: 'pickup' | 'delivery';
  name: string;
  address: string | null;
  /** The day it happened, or the appointment when it has not, in words. */
  when: string | null;
  /** The PU or delivery number the shipper gave. */
  reference: string | null;
};

export type PacketLoad = {
  loadNumber: string;
  /** The customer's own load or order number, off their rate con. */
  customerRef: string | null;
  driver: string | null;
  truck: string | null;
  trailer: string | null;
  loadedMiles: number | null;
  stops: PacketStop[];
};

/**
 * A freight invoice, as a broker's accounts payable reads one.
 *
 * They match it against the rate con and the BOL before they pay: whose it
 * is (name, MC, USDOT), their own load number, where it went and when, what
 * each charge is, where the money goes. Everything on it comes from the
 * records; nothing is typed onto the invoice itself.
 */
export type PacketInvoice = {
  invoiceNumber: string;
  issuedOn: string;
  dueOn: string;
  /** Days, or null when nobody has said. 0 is due on receipt. */
  termsDays: number | null;
  carrier: {
    name: string;
    address: string | null;
    phone: string | null;
    email: string | null;
    mcNumber: string | null;
    dotNumber: string | null;
  };
  billTo: {
    name: string;
    address: string | null;
    mcNumber: string | null;
    email: string | null;
  };
  /** Who is paid: the carrier, or the factor the invoice was assigned to. */
  remitTo: { name: string; address: string | null; factored: boolean };
  loads: PacketLoad[];
  lines: { description: string; amountCents: number; loadNumber: string | null }[];
  subtotalCents: number;
  taxCents: number;
  taxName: string | null;
  totalCents: number;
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

/** "Dec 21, 2026", from a plain date. Written out: 12/01 reads two ways. */
export function longDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined) return isoDate;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

/** "Net 30", as the terms are written on every freight bill. */
export function termsWords(days: number | null): string | null {
  if (days === null) return null;
  return days === 0 ? 'Due on receipt' : `Net ${days}`;
}

/**
 * The invoice pages, drawn straight into the packet.
 *
 * As many pages as it takes: a fourteen-stop store run does not fit on one,
 * and a stop cut off at the bottom of a page is a stop the broker cannot
 * match. Every page carries the carrier, the invoice number and "page n of
 * m", because packets get printed and pulled apart.
 */
async function drawInvoice(
  packet: PDFDocument,
  invoice: PacketInvoice,
  attached: readonly string[],
): Promise<void> {
  const regular = await packet.embedFont(StandardFonts.Helvetica);
  const bold = await packet.embedFont(StandardFonts.HelveticaBold);
  type Font = typeof regular;

  // Greys, because an invoice is printed and faxed and photocopied. Colour on
  // a bill survives none of that and helps nobody read it.
  const ink = grayscale(0.07);
  const quiet = grayscale(0.42);
  const hairline = grayscale(0.82);
  const band = grayscale(0.95);

  const left = MARGIN;
  const right = PAGE.width - MARGIN;
  const width = right - left;
  const FOOTER = 30;

  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;

  /** Cut to fit a column, with an ellipsis, rather than run into the next. */
  const fit = (text: string, font: Font, size: number, room: number): string => {
    if (font.widthOfTextAtSize(text, size) <= room) return text;
    let cut = text;
    while (cut.length > 1 && font.widthOfTextAtSize(`${cut}…`, size) > room) cut = cut.slice(0, -1);
    return `${cut.trimEnd()}…`;
  };

  const text = (
    value: string,
    x: number,
    options: { size?: number; font?: Font; colour?: typeof ink; room?: number; align?: 'left' | 'right' } = {},
  ) => {
    const size = options.size ?? 9;
    const font = options.font ?? regular;
    const shown = options.room === undefined ? value : fit(value, font, size, options.room);
    const at = options.align === 'right' ? x - font.widthOfTextAtSize(shown, size) : x;
    page.drawText(shown, { x: at, y, size, font, color: options.colour ?? ink });
  };

  const rule = (thickness = 0.6) => {
    page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness, color: hairline });
  };

  const label = (value: string, x: number, align: 'left' | 'right' = 'left') =>
    text(value.toUpperCase(), x, { size: 7, font: bold, colour: quiet, align });

  const newPage = () => {
    page = packet.addPage([PAGE.width, PAGE.height]);
    pages.push(page);
    y = PAGE.height - MARGIN;
    if (pages.length > 1) {
      text(invoice.carrier.name, left, { size: 10, font: bold, room: width / 2 });
      text(`Invoice ${invoice.invoiceNumber} · continued`, right, { size: 9, colour: quiet, align: 'right' });
      y -= 10;
      rule();
      y -= 20;
    }
  };

  /** Room for `height` more, or a new page. */
  const need = (height: number) => {
    if (y - height < MARGIN + FOOTER) newPage();
  };

  newPage();

  // --- Who it is from, and what it is --------------------------------------
  const top = y;
  text(invoice.carrier.name, left, { size: 16, font: bold, room: width * 0.58 });
  y -= 15;
  const fromLines = [
    invoice.carrier.address,
    [invoice.carrier.phone, invoice.carrier.email].filter((part) => part !== null).join(' · ') || null,
    [
      invoice.carrier.mcNumber === null ? null : `MC ${invoice.carrier.mcNumber}`,
      invoice.carrier.dotNumber === null ? null : `USDOT ${invoice.carrier.dotNumber}`,
    ]
      .filter((part) => part !== null)
      .join(' · ') || null,
  ];
  for (const line of fromLines) {
    if (line === null) continue;
    text(line, left, { size: 9, colour: quiet, room: width * 0.58 });
    y -= 12;
  }
  const afterFrom = y;

  y = top;
  text('INVOICE', right, { size: 20, font: bold, align: 'right' });
  y -= 22;
  const terms = termsWords(invoice.termsDays);
  const facts: [string, string][] = [
    ['Invoice #', invoice.invoiceNumber],
    ['Invoice date', longDate(invoice.issuedOn)],
    ...(terms === null ? [] : ([['Terms', terms]] as [string, string][])),
    ['Due date', longDate(invoice.dueOn)],
  ];
  for (const [name, value] of facts) {
    text(name, right - 92, { size: 9, colour: quiet, align: 'right' });
    text(value, right, { size: 9, font: bold, align: 'right' });
    y -= 12;
  }

  y = Math.min(y, afterFrom) - 10;
  rule(0.9);
  y -= 18;

  // --- Bill to, remit to -----------------------------------------------------
  const half = width / 2;
  const block = (title: string, x: number, lines: (string | null)[], name: string) => {
    let at = y;
    const was = y;
    y = at;
    label(title, x);
    y -= 13;
    text(name, x, { size: 10, font: bold, room: half - 16 });
    y -= 12;
    for (const line of lines) {
      if (line === null) continue;
      text(line, x, { size: 9, colour: quiet, room: half - 16 });
      y -= 11;
    }
    at = y;
    y = was;
    return at;
  };

  const billEnd = block(
    'Bill to',
    left,
    [
      invoice.billTo.address,
      invoice.billTo.mcNumber === null ? null : `MC ${invoice.billTo.mcNumber}`,
      invoice.billTo.email,
    ],
    invoice.billTo.name,
  );
  const remitEnd = block(
    'Remit to',
    left + half,
    invoice.remitTo.factored
      ? [invoice.remitTo.address, 'This invoice is assigned to them. Pay them only.']
      : [invoice.remitTo.address],
    invoice.remitTo.name,
  );
  y = Math.min(billEnd, remitEnd) - 14;

  // --- Each load: references, equipment, stops --------------------------------
  const STOP_COLUMNS = { n: left, type: left + 18, place: left + 74, when: left + 340, ref: left + 432 };

  for (const load of invoice.loads) {
    need(70);

    page.drawRectangle({ x: left, y: y - 30, width, height: 40, color: band });
    y -= 2;
    const refs: [string, string][] = [
      ['Load #', load.loadNumber],
      ['Your load / PO #', load.customerRef ?? '—'],
      ['Driver', load.driver ?? '—'],
      ['Truck / trailer', [load.truck, load.trailer].filter((part) => part !== null).join(' / ') || '—'],
      ['Loaded miles', load.loadedMiles === null ? '—' : load.loadedMiles.toLocaleString('en-US')],
    ];
    const cell = width / refs.length;
    refs.forEach(([name], index) => label(name, left + 8 + cell * index));
    y -= 13;
    refs.forEach(([, value], index) =>
      text(value, left + 8 + cell * index, { size: 9, font: bold, room: cell - 12 }),
    );
    y -= 30;

    need(30);
    label('#', STOP_COLUMNS.n);
    label('Stop', STOP_COLUMNS.type);
    label('Shipper / consignee', STOP_COLUMNS.place);
    label('Date', STOP_COLUMNS.when);
    label('Ref', STOP_COLUMNS.ref);
    y -= 6;
    rule();
    y -= 12;

    load.stops.forEach((stop, index) => {
      need(stop.address === null ? 16 : 27);
      text(String(index + 1), STOP_COLUMNS.n, { colour: quiet });
      text(stop.type === 'pickup' ? 'Pickup' : 'Delivery', STOP_COLUMNS.type);
      text(stop.name, STOP_COLUMNS.place, { font: bold, room: STOP_COLUMNS.when - STOP_COLUMNS.place - 10 });
      text(stop.when ?? '—', STOP_COLUMNS.when, { room: STOP_COLUMNS.ref - STOP_COLUMNS.when - 8 });
      text(stop.reference ?? '', STOP_COLUMNS.ref, { room: right - STOP_COLUMNS.ref });
      if (stop.address !== null) {
        y -= 11;
        text(stop.address, STOP_COLUMNS.place, {
          size: 8,
          colour: quiet,
          room: STOP_COLUMNS.when - STOP_COLUMNS.place - 10,
        });
      }
      y -= 16;
    });

    y -= 8;
  }

  // --- Charges ---------------------------------------------------------------
  const several = invoice.loads.length > 1;
  // The charges and the total stay together: a total at the top of a page,
  // away from the lines it adds up, is the one figure nobody can check.
  need(Math.min(40 + invoice.lines.length * 15 + 70, PAGE.height - MARGIN * 2 - FOOTER - 40));
  label('Description', left);
  label('Amount', right, 'right');
  y -= 6;
  rule();
  y -= 13;

  for (const line of invoice.lines) {
    need(16);
    const words = several && line.loadNumber !== null ? `${line.description} · load #${line.loadNumber}` : line.description;
    text(words, left, { size: 9.5, room: width - 110 });
    text(dollars(line.amountCents), right, { size: 9.5, align: 'right' });
    y -= 15;
  }

  need(70);
  y -= 2;
  rule();
  y -= 15;
  const sums: [string, number][] = invoice.taxCents === 0
    ? []
    : [
        ['Subtotal', invoice.subtotalCents],
        [invoice.taxName ?? 'Tax', invoice.taxCents],
      ];
  for (const [name, cents] of sums) {
    text(name, right - 110, { size: 9.5, colour: quiet, align: 'right' });
    text(dollars(cents), right, { size: 9.5, align: 'right' });
    y -= 14;
  }
  page.drawRectangle({ x: right - 230, y: y - 7, width: 230, height: 22, color: band });
  text('Total due', right - 220, { size: 11, font: bold });
  text(dollars(invoice.totalCents), right - 8, { size: 12, font: bold, align: 'right' });
  y -= 32;

  // --- How to pay, what is behind it ------------------------------------------
  need(60);
  text(
    `Please pay ${dollars(invoice.totalCents)} by ${longDate(invoice.dueOn)} and put invoice ${invoice.invoiceNumber} on the payment.`,
    left,
    { size: 9, room: width },
  );
  y -= 13;
  const contact = [invoice.carrier.phone, invoice.carrier.email].filter((part) => part !== null);
  if (contact.length > 0) {
    text(`Questions about this invoice: ${contact.join(' or ')}.`, left, { size: 9, colour: quiet, room: width });
    y -= 13;
  }
  if (attached.length > 0) {
    text(`Attached: ${attached.join(', ')}.`, left, { size: 9, colour: quiet, room: width });
    y -= 13;
  }

  if (invoice.notes !== null && invoice.notes.trim() !== '') {
    need(30);
    y -= 6;
    label('Notes', left);
    y -= 12;
    text(invoice.notes.trim().slice(0, 400), left, { size: 9, room: width });
  }

  // --- The foot of every page, now that the count is known --------------------
  pages.forEach((each, index) => {
    page = each;
    y = MARGIN - 6;
    text(`${invoice.carrier.name} · Invoice ${invoice.invoiceNumber}`, left, {
      size: 7.5,
      colour: quiet,
      room: width - 80,
    });
    text(`Page ${index + 1} of ${pages.length}`, right, { size: 7.5, colour: quiet, align: 'right' });
  });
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
function photoPage(packet: PDFDocument, image: PDFImage): void {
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

  // Opened first, so the invoice can say what is behind it and only what
  // really is: a document that cannot be opened is left out and named.
  const ready: { label: string; source: PDFDocument | PDFImage }[] = [];
  const unreadable: string[] = [];

  for (const attachment of attachments) {
    try {
      const shape = shapeOf(attachment.bytes);
      const source =
        shape === 'jpeg'
          ? await packet.embedJpg(attachment.bytes)
          : shape === 'png'
            ? await packet.embedPng(attachment.bytes)
            : await PDFDocument.load(attachment.bytes, { ignoreEncryption: true });
      ready.push({ label: attachment.label, source });
    } catch {
      unreadable.push(attachment.label);
    }
  }

  await drawInvoice(
    packet,
    invoice,
    ready.map((entry) => entry.label),
  );

  for (const entry of ready) {
    if (entry.source instanceof PDFDocument) {
      const pages = await packet.copyPages(entry.source, entry.source.getPageIndices());
      for (const copied of pages) packet.addPage(copied);
    } else {
      photoPage(packet, entry.source);
    }
  }

  packet.setTitle(`Invoice ${invoice.invoiceNumber}`);
  packet.setProducer('TruckMates');

  return {
    bytes: await packet.save(),
    contents: [`Invoice ${invoice.invoiceNumber}`, ...ready.map((entry) => entry.label)],
    unreadable,
  };
}
