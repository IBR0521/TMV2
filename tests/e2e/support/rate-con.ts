/**
 * A rate confirmation as a one-page PDF, built here rather than committed as a
 * binary. What the document says is then visible in the test that uses it,
 * which is the whole point: these tests are about whether what is printed
 * survives the trip to a load.
 *
 * Every carrier's rate con looks different; this is laid out like the ones that
 * come off a broker's TMS, because that is what the office actually receives.
 */
export type RateConSpec = {
  /** Which of the stand-in reader's three answers this document asks for. */
  standIn: 'clean' | 'question' | 'mismatch';
  broker: string;
  mcNumber: string;
  reference: string;
  lines: Array<{ label: string; amount: string }>;
  total: string;
  miles: number;
};

export const CLEAN: RateConSpec = {
  standIn: 'clean',
  broker: 'NORTHLINE LOGISTICS LLC',
  mcNumber: '883102',
  reference: 'NL-774120',
  lines: [
    { label: 'Linehaul', amount: '$2,520.00' },
    { label: 'Fuel surcharge', amount: '$192.00' },
  ],
  total: '$2,712.00',
  miles: 390,
};

/** The lines come to $2,220 and the total says $2,400: one of them is misread. */
export const DOES_NOT_ADD_UP: RateConSpec = {
  standIn: 'mismatch',
  broker: 'GULF LANE TRANSPORT SERVICES',
  mcNumber: '420881',
  reference: 'GL-20918',
  lines: [
    { label: 'Linehaul', amount: '$1,980.00' },
    { label: 'Fuel surcharge', amount: '$240.00' },
  ],
  total: '$2,400.00',
  miles: 612,
};

function page(lines: string[]): Buffer {
  const text = [
    'BT /F1 10 Tf 40 752 Td 14 TL',
    ...lines.map((line) => `(${line.replace(/[\\()]/g, (c) => `\\${c}`)}) Tj T*`),
    'ET',
  ].join('\n');

  const stream = Buffer.from(text, 'latin1');
  const objects = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] '
        + '/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    ),
    Buffer.concat([
      Buffer.from(`<< /Length ${stream.byteLength} >>\nstream\n`),
      stream,
      Buffer.from('\nendstream'),
    ]),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
  ];

  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n')];
  const offsets: number[] = [];
  let at = parts[0]!.byteLength;

  for (const [index, object] of objects.entries()) {
    const body = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`),
      object,
      Buffer.from('\nendobj\n'),
    ]);
    offsets.push(at);
    at += body.byteLength;
    parts.push(body);
  }

  const table = [
    `xref\n0 ${objects.length + 1}\n`,
    '0000000000 65535 f \n',
    ...offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`),
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`,
  ].join('');

  return Buffer.concat([...parts, Buffer.from(table)]);
}

export function rateConPdf(spec: RateConSpec): {
  name: string;
  mimeType: string;
  buffer: Buffer;
} {
  const money = (label: string, amount: string): string =>
    `${label.padEnd(38, ' ')}${amount}`;

  return {
    name: 'rate-con.pdf',
    mimeType: 'application/pdf',
    buffer: page([
      `${spec.broker}          RATE CONFIRMATION`,
      `MC ${spec.mcNumber}      Load ${spec.reference}`,
      '',
      'CARRIER: Steve Transport LLC',
      '',
      'PICKUP   Memphis Rail Yard',
      '         2345 Channel Avenue, Memphis, TN 38113',
      '         12/01/2026  08:00 - 10:00     PO 44182',
      '',
      'DELIVERY Atlanta Crossdock',
      '         1890 Fulton Industrial Blvd, Atlanta, GA 30336',
      '         12/02/2026  13:00 - 15:00',
      '',
      ...spec.lines.map((line) => money(line.label, line.amount)),
      money('TOTAL', spec.total),
      '',
      `Miles: ${spec.miles}`,
      '',
      // Tells the stand-in reader which answer this document is asking for.
      // A real rate con carries no such line and is read for real.
      `TM-STANDIN:${spec.standIn}`,
    ]),
  };
}
