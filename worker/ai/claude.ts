import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { EXPENSE_CATEGORIES } from '../../src/domain/expense-kinds';
import { CHARGE_KINDS, parseMoneyToCents } from '../../src/domain/load';
import { PHOTO_KINDS, type PhotoKind } from '../../src/domain/photo';
import { type DraftCharge, type DraftStop, type RateConDraft, wholeDayWindow } from '../../src/domain/rate-con';
import {
  isPdf,
  type Look,
  type Reader,
  type Reading,
  type ReceiptReading,
  type Source,
} from './reader';

/**
 * Asking Claude what a rate confirmation says.
 *
 * The model transcribes; this file converts and nothing else. Every figure is
 * asked for as the document printed it — "$2,520.00", not 252000 — and turned
 * into integer cents by the same parser the manual form uses. A model that
 * multiplies by a hundred for us is a model we have to trust with arithmetic,
 * and CLAUDE.md rule 2 is that money is integer cents, decided in one place.
 *
 * What comes back is still only a claim. src/domain/rate-con.ts checks it.
 */

// ---------------------------------------------------------------------------
// What we ask for
// ---------------------------------------------------------------------------
const Stop = z.object({
  type: z.enum(['pickup', 'delivery']).describe('Pickup or delivery.'),
  name: z.string().nullable().describe('The facility or company name at this stop.'),
  address: z.string().nullable().describe('Street address only, no city or state.'),
  city: z.string().nullable(),
  state: z.string().nullable().describe('Two-letter US state code, like TX.'),
  zip: z.string().nullable(),
  apptStart: z
    .string()
    .nullable()
    .describe(
      'The appointment, or the start of the window, as YYYY-MM-DDTHH:MM in the '
      + "local time at this stop. Never convert to another zone. If the year is "
      + 'not printed, use the one that puts the date nearest the document date. '
      + 'If a date is printed with no time, return the date alone as YYYY-MM-DD: '
      + 'never drop a date because it has no time. Null only when no date at all '
      + 'is printed for this stop.',
    ),
  apptEnd: z
    .string()
    .nullable()
    .describe(
      'The end of the window, same format, or null. A "deliver by" or "no later '
      + 'than" date with no start goes here, as YYYY-MM-DD if it has no time.',
    ),
  reference: z
    .string()
    .nullable()
    .describe('The PO, pickup or delivery number for this stop, as printed.'),
});

const Charge = z.object({
  kind: z.enum(CHARGE_KINDS).describe('Which kind of line this is.'),
  description: z.string().nullable().describe('The wording on the document, if it adds anything.'),
  amount: z
    .string()
    .describe('The amount exactly as printed, including the currency symbol if there is one.'),
});

const Reading = z.object({
  brokerName: z.string().nullable().describe('The broker or shipper paying for this load.'),
  brokerMcNumber: z.string().nullable().describe('Their MC number, digits only.'),
  brokerRef: z
    .string()
    .nullable()
    .describe('The load, order or pro number the broker will put on their paperwork.'),
  totalRate: z
    .string()
    .nullable()
    .describe('The total the document says the load pays, as printed. Null if it is not stated.'),
  charges: z
    .array(Charge)
    .describe('The lines the total is made of, if they are broken out. Empty if not.'),
  stops: z.array(Stop).describe('Every stop, in the order printed.'),
  totalMiles: z
    .number()
    .nullable()
    .describe('Total miles if the document states them. Do not estimate.'),
  uncertain: z
    .array(z.string())
    .describe(
      'The fields you are not sure of, by path: "brokerRef", "stops.1.apptStart", '
      + '"charges.0.amount". Anything handwritten, cut off, ambiguous or guessed '
      + 'belongs here. This is read by a person who will check them, so a long '
      + 'list costs nothing and a missing one costs money.',
    ),
});

const SYSTEM =
  'You read freight paperwork for a small US trucking carrier and return what '
  + 'is on the page. You are not a dispatcher: you do not decide anything, you do '
  + 'not fill gaps from what is usual in the industry, and you never calculate a '
  + 'figure the document does not print. A field the document does not state is '
  + 'null. A field you are reading through a crease, a fax line or handwriting '
  + 'goes in "uncertain" as well as being filled in. Everything you return is '
  + 'checked by arithmetic and then by a person, so a flagged guess is useful '
  + 'and a confident invention is not.';

const INSTRUCTION =
  'This is a rate confirmation. Return what it says.\n\n'
  + 'Watch for the things that are easy to get wrong on these:\n'
  + '- The broker is who pays us. The shipper and the consignee are stops, not the broker.\n'
  + '- A rate con often prints a total and the lines it is made of. Take both as printed; '
  + 'do not make them agree.\n'
  + '- Times belong to the dock they are at. A pickup in Memphis at 08:00 is 08:00 in Memphis.\n'
  + '- Multi-stop loads are not always printed in the order they are driven.\n'
  + '- Delivery dates are often printed once for the whole load, in the header or beside '
  + '"Delivery date", "Deliver by" or "ETA", rather than at each stop. Such a date belongs '
  + 'to every delivery it covers: put it on each of them, and list those stops in uncertain.\n'
  + '- "TONU", "layover", "detention" and "lumper" are kinds of charge; anything else that is '
  + 'not linehaul or a fuel surcharge is "other" with the wording in the description.';

// ---------------------------------------------------------------------------
// What it costs
// ---------------------------------------------------------------------------
// Millionths of a dollar per million tokens, from the published price list on
// 2026-11-27. A price change means this table is wrong and ai_usage starts
// drifting from the bill, so it is here, in one place, and nowhere else.
const PRICES: Record<string, { input: number; output: number }> = {
  'claude-haiku-5-5': { input: 100_000, output: 500_000 },
  'claude-sonnet-5-5': { input: 2_000_000, output: 10_000_000 },
};

function costMicros(model: string, inputTokens: number, outputTokens: number): number {
  const price = PRICES[model];
  if (price === undefined) return 0;
  return Math.round(
    (inputTokens * price.input) / 1_000_000 + (outputTokens * price.output) / 1_000_000,
  );
}

// ---------------------------------------------------------------------------
// Turning a reading into a draft
// ---------------------------------------------------------------------------
type Raw = z.infer<typeof Reading>;

/**
 * Convert the money and keep the rest. A figure that is not money is not
 * silently dropped: the field is left empty and named in uncertain, so the
 * review screen asks about it instead of the load quietly being worth less
 * than the document says.
 */
function toDraft(raw: Raw): RateConDraft {
  const uncertain = new Set(raw.uncertain);

  const totalRateCents = raw.totalRate === null ? null : parseMoneyToCents(raw.totalRate);
  if (raw.totalRate !== null && totalRateCents === null) uncertain.add('totalRateCents');

  const charges: DraftCharge[] = [];
  for (const [index, charge] of raw.charges.entries()) {
    const amountCents = parseMoneyToCents(charge.amount);
    if (amountCents === null) {
      uncertain.add(`charges.${index}.amountCents`);
      continue;
    }
    charges.push({ kind: charge.kind, description: charge.description, amountCents });
  }

  const stops: DraftStop[] = raw.stops.map((stop) => ({
    type: stop.type,
    name: stop.name,
    address: stop.address,
    city: stop.city,
    state: stop.state === null ? null : stop.state.toUpperCase(),
    zip: stop.zip,
    // A date with no time is the whole of that day, not nothing.
    ...wholeDayWindow(stop.apptStart, stop.apptEnd),
    reference: stop.reference,
  }));

  return {
    brokerName: raw.brokerName,
    brokerMcNumber: raw.brokerMcNumber,
    brokerRef: raw.brokerRef,
    totalRateCents,
    charges,
    stops,
    totalMiles: raw.totalMiles === null ? null : Math.round(raw.totalMiles),
    uncertain: [...uncertain],
  };
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------
function body(source: Source): Anthropic.ContentBlockParam[] {
  const data = source.bytes.toString('base64');

  const file: Anthropic.ContentBlockParam = isPdf(source)
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
    : {
        type: 'image',
        source: {
          type: 'base64',
          media_type: source.mime as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
          data,
        },
      };

  return [file, { type: 'text', text: INSTRUCTION }];
}

/** Said to the office. The API's own wording is for the log, not for a carrier. */
function because(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) {
    return 'Reading documents is not switched on for this carrier yet.';
  }
  if (error instanceof Anthropic.RateLimitError) {
    return 'The reader is busy. The load can be typed in, or try again shortly.';
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return 'The reader could not be reached.';
  }
  if (error instanceof Anthropic.APIError) {
    return 'The reader could not read that document.';
  }
  return 'Something went wrong reading that document.';
}

export function claudeReader(): Reader {
  // Constructed once: the key is read from the environment by the SDK, so
  // nothing in TruckMates ever holds it in a variable.
  const client = new Anthropic();

  return {
    name: 'claude',
    read: async (source, model): Promise<Reading> => {
      try {
        const response = await client.messages.parse({
          model,
          max_tokens: 16_000,
          system: SYSTEM,
          messages: [{ role: 'user', content: body(source) }],
          output_config: {
            format: zodOutputFormat(Reading),
            // The retry exists because the first reading failed arithmetic, so
            // it is given more room to work rather than the same amount twice.
            effort: model === 'claude-haiku-5-5' ? 'medium' : 'high',
          },
        });

        const spent = costMicros(
          model,
          response.usage.input_tokens,
          response.usage.output_tokens,
        );

        if (response.stop_reason === 'refusal') {
          return {
            ok: false,
            because: 'The reader declined to read that document.',
            raw: response.stop_details,
            model,
            costMicros: spent,
          };
        }
        if (response.stop_reason === 'max_tokens') {
          return {
            ok: false,
            because: 'That document is longer than the reader can take in one go.',
            raw: null,
            model,
            costMicros: spent,
          };
        }
        if (response.parsed_output === null) {
          return {
            ok: false,
            because: 'The reader did not answer in a shape we could use.',
            raw: response.content,
            model,
            costMicros: spent,
          };
        }

        return {
          ok: true,
          draft: toDraft(response.parsed_output),
          raw: response.parsed_output,
          model,
          costMicros: spent,
        };
      } catch (error: unknown) {
        // Nothing was returned, so nothing was billed for us to record.
        return { ok: false, because: because(error), raw: null, model, costMicros: 0 };
      }
    },

    look: async (source, model, expected: PhotoKind): Promise<Look> => {
      try {
        const response = await client.messages.parse({
          model,
          max_tokens: 4_000,
          system: LOOKING,
          messages: [
            {
              role: 'user',
              content: [body(source)[0]!, { type: 'text', text: photoInstruction(expected) }],
            },
          ],
          output_config: {
            format: zodOutputFormat(Verdict),
            // Judging a photograph is looking, not reasoning. The cheapest
            // setting is the right one, and this runs on every page a driver
            // sends.
            effort: 'low',
          },
        });

        const spent = costMicros(
          model,
          response.usage.input_tokens,
          response.usage.output_tokens,
        );

        if (response.stop_reason === 'refusal') {
          return {
            ok: false,
            because: 'The reader declined to look at that photograph.',
            raw: response.stop_details,
            model,
            costMicros: spent,
          };
        }
        if (response.parsed_output === null) {
          return {
            ok: false,
            because: 'The reader did not answer in a shape we could use.',
            raw: response.content,
            model,
            costMicros: spent,
          };
        }

        return {
          ok: true,
          verdict: response.parsed_output,
          raw: response.parsed_output,
          model,
          costMicros: spent,
        };
      } catch (error: unknown) {
        return { ok: false, because: because(error), raw: null, model, costMicros: 0 };
      }
    },

    readReceipt: async (source, model): Promise<ReceiptReading> => {
      try {
        const response = await client.messages.parse({
          model,
          max_tokens: 4_000,
          system: TILL_ROLL,
          messages: [
            {
              role: 'user',
              content: [
                body(source)[0]!,
                {
                  type: 'text',
                  text:
                    'Read this receipt. Give the figures exactly as printed, and '
                    + 'leave anything you cannot make out empty rather than '
                    + 'guessing at it.',
                },
              ],
            },
          ],
          output_config: {
            format: zodOutputFormat(Receipt),
            // Reading printed figures off a photograph is looking, not
            // reasoning, and this runs on every receipt a driver sends.
            effort: 'low',
          },
        });

        const spent = costMicros(
          model,
          response.usage.input_tokens,
          response.usage.output_tokens,
        );

        if (response.stop_reason === 'refusal' || response.parsed_output === null) {
          return {
            ok: false,
            because: 'The reader could not read that receipt.',
            raw: response.stop_details ?? response.content,
            model,
            costMicros: spent,
          };
        }

        const raw = response.parsed_output;
        const problems = [...raw.problems];

        const amountCents = raw.total === null ? null : parseMoneyToCents(raw.total);
        if (raw.total !== null && amountCents === null) {
          problems.push('The total printed on it is not an amount we could read.');
        }

        return {
          ok: true,
          draft: {
            boughtOn: raw.boughtOn,
            vendor: raw.vendor,
            amountCents,
            gallons: raw.gallons,
            state: raw.state === null ? null : raw.state.toUpperCase(),
            category: raw.category,
            problems,
          },
          raw,
          model,
          costMicros: spent,
        };
      } catch (error: unknown) {
        return { ok: false, because: because(error), raw: null, model, costMicros: 0 };
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Reading a receipt
// ---------------------------------------------------------------------------
const Receipt = z.object({
  boughtOn: z
    .string()
    .nullable()
    .describe('The day printed on it, as YYYY-MM-DD. Empty if none can be made out.'),
  vendor: z.string().nullable().describe('Who was paid, as printed at the top.'),
  total: z
    .string()
    .nullable()
    .describe('The total actually paid, as printed: "429.00". Not the subtotal, not the tax.'),
  gallons: z
    .number()
    .nullable()
    .describe('Fuel only: gallons pumped, to three decimals if printed that way.'),
  state: z
    .string()
    .nullable()
    .describe(
      'Fuel only: the two-letter state it was pumped in, from the address on '
      + 'the receipt. This decides a tax return, so leave it empty rather than '
      + 'guessing from the chain.',
    ),
  category: z
    .enum([...EXPENSE_CATEGORIES])
    .nullable()
    .describe('What the cost is for, if it is obvious. Empty if it is not.'),
  problems: z
    .array(z.string())
    .describe('Anything on it you could not make out, in plain words. Empty if none.'),
});

const TILL_ROLL =
  'You are reading a receipt a truck driver photographed at a pump or a '
  + 'counter. It is thermal paper: creased, sometimes faded, often at an '
  + 'angle. Read what is printed and nothing else. Every figure you give is '
  + 'going onto a tax return and into somebody\'s pay, so an empty field is '
  + 'always better than a guess.';

// ---------------------------------------------------------------------------
// Looking at a photograph
// ---------------------------------------------------------------------------
const Verdict = z.object({
  kind: z
    .enum([...PHOTO_KINDS, 'something_else'])
    .describe(
      'What this document is. "something_else" if it is not freight paperwork '
      + 'at all, or if you cannot tell.',
    ),
  readable: z
    .boolean()
    .describe(
      'Whether the writing on it can actually be made out — the names, the '
      + 'numbers and any signature. A photo that is blurred, too dark, cut off '
      + 'or at an angle that hides half the page is not readable. Judge the '
      + 'writing, not the paper: a creased, stamped, grubby document that can '
      + 'still be read is readable.',
    ),
  signed: z
    .boolean()
    .nullable()
    .describe(
      'For a proof of delivery only: whether anybody has signed or stamped it '
      + 'as received. Null for anything else.',
    ),
  problems: z
    .array(z.string())
    .describe(
      'What is wrong with the photograph, in one short sentence each, said to '
      + 'the driver who took it: "The bottom of the page is cut off." Empty '
      + 'when there is nothing wrong.',
    ),
});

const LOOKING =
  'You are checking a photograph a truck driver has just taken of freight '
  + 'paperwork, before they drive away. The only thing that matters is whether '
  + 'the office will be able to use it: a photograph that can be read is good '
  + 'enough, however crumpled or badly lit the paper is. Say a photograph is '
  + 'unreadable only when you genuinely cannot make out the writing on it, '
  + 'because every time you do, somebody walks back across a yard.';

export function photoInstruction(expected: string): string {
  return (
    `The driver says this is a ${expected}. Look at it and answer honestly: `
    + 'what it is, whether the writing can be made out, whether a proof of '
    + 'delivery has been signed, and what is wrong with the photograph if '
    + 'anything is.'
  );
}
