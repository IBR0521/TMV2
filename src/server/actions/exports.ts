'use server';

import { z } from 'zod';
import { action } from '../action';
import { exportBooks } from '../services/exports';

/**
 * Thin wrapper. The books are the owner's and accounting's — a dispatcher has
 * no business with the ledger.
 */
const BOOKS = ['owner', 'accounting'] as const;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a day.');

export const exportForQuickbooks = action(
  z.object({
    kind: z.enum(['iif', 'invoices', 'payments', 'expenses']),
    from: day,
    to: day,
  }),
  BOOKS,
  async (ctx, input) => exportBooks(ctx, input.kind, input.from, input.to),
  // Reads only: an export must keep working when the account is read-only.
  { readsOnly: true },
);
