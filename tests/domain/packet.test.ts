import { inflateSync } from 'node:zlib';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { pdfFromJpegs, type Page } from '@/domain/pdf';
import { buildPacket, dollars, type PacketInvoice } from '@/server/packet/build';

/**
 * The packet a broker or a factor is sent.
 *
 * The builder is a pure function — invoice in, bytes out — and is tested
 * here with the rest of the arithmetic. It lives under src/server only
 * because it uses pdf-lib, which has no business in the bundle a driver's
 * phone downloads.
 */
function jpeg(width: number, height: number): Uint8Array {
  const sof = [
    0xff, 0xc0, 0x00, 0x11, 0x08,
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    3,
    ...Array.from({ length: 9 }, () => 0x01),
  ];
  return new Uint8Array([0xff, 0xd8, ...sof, 0xff, 0xd9]);
}

/** A document of the kind a driver's phone produces. */
function photographed(pages: number): Uint8Array {
  const page: Page = { bytes: jpeg(1200, 900), size: { width: 1200, height: 900, components: 3 } };
  return pdfFromJpegs(Array.from({ length: pages }, () => page))!;
}

const invoice: PacketInvoice = {
  invoiceNumber: '1041',
  issuedOn: '2026-11-29',
  dueOn: '2026-12-29',
  termsDays: 30,
  carrier: {
    name: 'Steve Transport LLC',
    address: '1400 Poplar Avenue, Memphis, TN 38104',
    phone: '(901) 555-0142',
    email: 'billing@stevetransport.test',
    mcNumber: '998877',
    dotNumber: '3311224',
  },
  billTo: {
    name: 'Northline Logistics',
    address: 'PO Box 1290, Dallas, TX 75201',
    mcNumber: '883102',
    email: 'ap@northline.test',
  },
  remitTo: { name: 'Steve Transport LLC', address: '1400 Poplar Avenue, Memphis, TN 38104', factored: false },
  loads: [
    {
      loadNumber: '1000',
      customerRef: 'NL-55120',
      driver: 'Dee Baker',
      truck: '104',
      trailer: '53-07',
      loadedMiles: 812,
      stops: [
        { type: 'pickup', name: 'Acme Plastics', address: '2100 Industrial Dr, Memphis, TN', when: 'Nov 24, 2026', reference: 'PU 4471' },
        { type: 'delivery', name: 'Costco Wholesale #1235', address: 'Orlando, FL', when: 'Nov 26, 2026', reference: null },
      ],
    },
  ],
  lines: [
    { description: 'Linehaul', amountCents: 252_000, loadNumber: '1000' },
    { description: 'Fuel surcharge', amountCents: 19_200, loadNumber: '1000' },
  ],
  subtotalCents: 271_200,
  taxCents: 0,
  taxName: null,
  totalCents: 271_200,
  notes: 'Thank you.',
};

/**
 * Every word on every page, for asking what the invoice says.
 *
 * pdf-lib deflates its content streams and writes Helvetica text as hex
 * strings in WinAnsi, which for these characters is latin1.
 */
async function wordsOf(bytes: Uint8Array): Promise<string> {
  const raw = Buffer.from(bytes);
  const words: string[] = [];
  let at = 0;
  for (;;) {
    const start = raw.indexOf('stream', at);
    if (start === -1) break;
    const body = start + (raw[start + 6] === 0x0d ? 8 : 7);
    const end = raw.indexOf('endstream', body);
    if (end === -1) break;
    at = end + 9;
    let content: string;
    try {
      content = inflateSync(raw.subarray(body, end)).toString('latin1');
    } catch {
      continue;
    }
    for (const match of content.matchAll(/<([0-9A-Fa-f]*)> Tj/g)) {
      words.push(Buffer.from(match[1] ?? '', 'hex').toString('latin1'));
    }
  }
  return words.join(' ');
}

describe('the packet', () => {
  it('is the invoice, then the paperwork behind it', async () => {
    const packet = await buildPacket(invoice, [
      { label: 'Rate con', bytes: photographed(1) },
      { label: 'POD', bytes: photographed(2) },
    ]);

    const read = await PDFDocument.load(packet.bytes);

    // One invoice page, one rate con page, two POD pages.
    expect(read.getPageCount()).toBe(4);
    expect(packet.contents).toEqual(['Invoice 1041', 'Rate con', 'POD']);
    expect(packet.unreadable).toEqual([]);
  });

  it('says what it is, so a broker’s filing has a name for it', async () => {
    const packet = await buildPacket(invoice, []);
    const read = await PDFDocument.load(packet.bytes);

    expect(read.getTitle()).toBe('Invoice 1041');
    expect(new TextDecoder('latin1').decode(packet.bytes.slice(0, 5))).toBe('%PDF-');
  });

  it('is the invoice alone when there is nothing to attach', async () => {
    const packet = await buildPacket(invoice, []);
    const read = await PDFDocument.load(packet.bytes);

    expect(read.getPageCount()).toBe(1);
    expect(packet.contents).toEqual(['Invoice 1041']);
  });

  // What a broker's accounts payable matches before paying: whose it is,
  // their own load number, where it went and when, and where the money goes.
  it('reads like a freight bill', async () => {
    const packet = await buildPacket(invoice, [{ label: 'POD', bytes: photographed(1) }]);
    const words = await wordsOf(packet.bytes);

    for (const expected of [
      'INVOICE',
      'MC 998877 · USDOT 3311224',
      '(901) 555-0142 · billing@stevetransport.test',
      'PO Box 1290, Dallas, TX 75201',
      'NL-55120',
      'Dee Baker',
      '104 / 53-07',
      'Acme Plastics',
      'PU 4471',
      'Costco Wholesale #1235',
      'Net 30',
      'Dec 29, 2026',
      'Attached: POD.',
      'Page 1 of 1',
    ]) {
      expect(words).toContain(expected);
    }
  });

  it('names the factor to pay when the invoice was assigned to one', async () => {
    const packet = await buildPacket(
      { ...invoice, remitTo: { name: 'RTS Financial', address: null, factored: true } },
      [],
    );
    const words = await wordsOf(packet.bytes);

    expect(words).toContain('RTS Financial');
    expect(words).toContain('This invoice is assigned to them. Pay them only.');
  });

  // A fourteen-stop store run: nothing cut off, every page numbered.
  it('runs onto more pages rather than off the bottom of one', async () => {
    const stops = Array.from({ length: 22 }, (_, index) => ({
      type: 'delivery' as const,
      name: `Store #${index + 1}`,
      address: 'Orlando, FL',
      when: 'Nov 26, 2026',
      reference: null,
    }));
    const packet = await buildPacket(
      { ...invoice, loads: [{ ...invoice.loads[0]!, stops }] },
      [],
    );
    const read = await PDFDocument.load(packet.bytes);
    const words = await wordsOf(packet.bytes);

    expect(read.getPageCount()).toBe(2);
    expect(words).toContain('Store #22');
    expect(words).toContain('Page 2 of 2');
    expect(words).toContain('Invoice 1041 · continued');
  });

  // The broker's emailed POD, or the office's own photo of it: a JPEG, not
  // the PDF a driver's phone makes. It used to be left out as unreadable.
  it('puts a bare photograph in on a page of its own', async () => {
    const packet = await buildPacket(invoice, [
      { label: 'Rate con', bytes: photographed(1) },
      { label: 'POD', bytes: jpeg(1200, 1600) },
    ]);

    const read = await PDFDocument.load(packet.bytes);

    expect(read.getPageCount()).toBe(3);
    expect(packet.contents).toEqual(['Invoice 1041', 'Rate con', 'POD']);
    expect(packet.unreadable).toEqual([]);

    // Fitted inside the letter page, not running off it.
    const pod = read.getPage(2);
    expect(pod.getWidth()).toBe(612);
    expect(pod.getHeight()).toBe(792);
  });

  /**
   * A broker would rather have the invoice and three of four documents than
   * nothing at all, and somebody can chase the fourth.
   */
  it('leaves out what it cannot read, and names it', async () => {
    const packet = await buildPacket(invoice, [
      { label: 'Rate con', bytes: photographed(1) },
      { label: 'BOL', bytes: new TextEncoder().encode('this is not a PDF') },
    ]);

    const read = await PDFDocument.load(packet.bytes);

    expect(read.getPageCount()).toBe(2);
    expect(packet.contents).toEqual(['Invoice 1041', 'Rate con']);
    expect(packet.unreadable).toEqual(['BOL']);
  });

  // An invoice showing "$2,712" looks like a draft, and a broker's accounts
  // payable keys in exactly what they see.
  it('prints the money with both decimals', () => {
    expect(dollars(271_200)).toBe('$2,712.00');
    expect(dollars(1_234_567)).toBe('$12,345.67');
    expect(dollars(5)).toBe('$0.05');
    expect(dollars(0)).toBe('$0.00');
    expect(dollars(-15_000)).toBe('-$150.00');
  });
});
