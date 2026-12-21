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
  carrierName: 'Steve Transport LLC',
  carrierAddress: '1400 Poplar Avenue, Memphis, TN 38104',
  carrierMcNumber: '998877',
  billTo: 'Northline Logistics',
  lines: [
    { description: 'Linehaul', amountCents: 252_000 },
    { description: 'Fuel surcharge', amountCents: 19_200 },
  ],
  subtotalCents: 271_200,
  taxCents: 0,
  totalCents: 271_200,
  loadNumbers: ['1000'],
  notes: 'Thank you.',
};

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
