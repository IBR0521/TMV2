'use server';

import { z } from 'zod';
import { action } from '../action';
import { checkoutPlan } from '../services/checkout';

/**
 * Opening a Paddle checkout.
 *
 * The owner's job alone: a dispatcher who can book a load has no business
 * putting a card on the company. Accounting does not get it either — reading
 * the invoices is theirs, agreeing to pay for the software is not.
 *
 * It returns what the overlay needs and charges nothing. The money only moves
 * once the carrier has gone through Paddle's own checkout, and the plan only
 * changes once Paddle has told the webhook so.
 */
export const startCheckout = action(
  z.object({ period: z.enum(['monthly', 'yearly']) }),
  ['owner'],
  async (ctx, input) => checkoutPlan(ctx, input.period),
);
