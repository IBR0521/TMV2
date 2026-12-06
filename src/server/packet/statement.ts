import { PDFDocument, StandardFonts, grayscale } from 'pdf-lib';
import { dollars } from './build';

/**
 * The pay statement a driver gets.
 *
 * docs/build-plan.md, phase 6 step 7. Same tooling as the invoice packet and
 * the same greys, for the same reason: a statement is printed, photographed
 * and kept in a folder in a truck.
 *
 * It is the screen, on paper. The lines are signed and in the order they were
 * worked out, so a driver can add the column up and get the net at the
 * bottom — which is the whole point. A statement somebody cannot check is a
 * statement they have to trust, and drivers have been given plenty of reasons
 * not to.
 *
 * Takes data and returns bytes: no database, so the office can build one with
 * the signed-in session and the worker could with the service key.
 */
export type StatementLine = {
  description: string;
  /** Signed, as it is stored: earnings positive, deductions negative. */
  amountCents: number;
  /** The load it paid for, where there is one. */
  loadNumber: string | null;
};

export type Statement = {
  settlementNumber: string;
  carrierName: string;
  carrierAddress: string | null;
  driverName: string;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  lines: readonly StatementLine[];
  grossCents: number;
  deductionsCents: number;
  /** Brought forward from a week that ended short. Never positive. */
  carriedInCents: number;
  netCents: number;
  /** Still short after this week. Never positive. */
  carriedOutCents: number;
  /** When it was approved, as the day it was approved. */
  approvedOn: string | null;
};

const PAGE = { width: 612, height: 792 };
const MARGIN = 54;

export async function buildStatement(statement: Statement): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  let page = pdf.addPage([PAGE.width, PAGE.height]);

  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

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

  const rule = () => {
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: PAGE.width - MARGIN, y },
      thickness: 0.75,
      color: hairline,
    });
  };

  // A long week runs onto a second sheet rather than off the bottom of the
  // first, which is what a driver would notice last and mind most.
  const room = (needed: number) => {
    if (y - needed > MARGIN + 90) return;

    page = pdf.addPage([PAGE.width, PAGE.height]);
    y = PAGE.height - MARGIN;
    write(`${statement.driverName} · ${statement.periodLabel} (continued)`, {
      size: 9,
      colour: quiet,
    });
    y -= 20;
  };

  write(statement.carrierName, { size: 18, font: bold });
  y -= 16;

  if (statement.carrierAddress !== null) {
    write(statement.carrierAddress, { size: 9, colour: quiet });
    y -= 12;
  }

  y -= 14;
  write('Pay statement', { size: 14, font: bold });
  writeRight(dollars(statement.netCents), { size: 14, font: bold });
  y -= 18;

  write(
    `${statement.settlementNumber}   ${statement.periodLabel}`
      + (statement.approvedOn === null ? '' : `   Approved ${statement.approvedOn}`),
    { size: 9, colour: quiet },
  );
  y -= 24;

  write('Driver', { size: 9, colour: quiet });
  y -= 13;
  write(statement.driverName, { size: 11, font: bold });
  y -= 13;
  write(`Week of ${statement.periodStart} to ${statement.periodEnd}`, { size: 9, colour: quiet });
  y -= 18;

  rule();
  y -= 18;

  for (const line of statement.lines) {
    room(16);

    write(line.description, { size: 10 });
    writeRight(dollars(line.amountCents));
    y -= 14;

    if (line.loadNumber !== null) {
      write(`Load #${line.loadNumber}`, { size: 8, colour: quiet, x: MARGIN + 10 });
      y -= 12;
    } else {
      y -= 2;
    }
  }

  room(110);
  y -= 6;
  rule();
  y -= 18;

  write('Earned', { size: 10, colour: quiet });
  writeRight(dollars(statement.grossCents));
  y -= 15;

  write('Taken off', { size: 10, colour: quiet });
  writeRight(dollars(-statement.deductionsCents));
  y -= 15;

  if (statement.carriedInCents !== 0) {
    write('Brought forward', { size: 10, colour: quiet });
    writeRight(dollars(statement.carriedInCents));
    y -= 15;
  }

  y -= 4;
  write('Net pay', { size: 12, font: bold });
  writeRight(dollars(statement.netCents), { size: 12, font: bold });
  y -= 22;

  if (statement.carriedOutCents !== 0) {
    write('Carried to next week', { size: 10, font: bold });
    writeRight(dollars(statement.carriedOutCents), { size: 10, font: bold });
    y -= 18;
  }

  write(
    'Anything on this statement can be questioned in the TruckMates app, on the line itself.',
    { size: 8, colour: quiet },
  );

  return pdf.save();
}
