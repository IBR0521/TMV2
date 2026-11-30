'use server';

import { z } from 'zod';
import { action } from '../action';
import { reportCsv, reports } from '../services/reports';

/** The reports are the owner's and accounting's: they are the money. */
const BOOKS = ['owner', 'accounting'] as const;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a day.');

export const exportReport = action(
  z.object({
    from: day,
    to: day,
    view: z.enum(['load', 'truck', 'driver', 'lane']),
  }),
  BOOKS,
  async (ctx, input) => {
    const all = await reports(ctx, input.from, input.to);

    const rows =
      input.view === 'truck'
        ? all.byTruck
        : input.view === 'driver'
          ? all.byDriver
          : input.view === 'lane'
            ? all.byLane
            : all.byLoad;

    const heading =
      input.view === 'truck'
        ? 'Truck'
        : input.view === 'driver'
          ? 'Driver'
          : input.view === 'lane'
            ? 'Lane'
            : 'Load';

    return { csv: reportCsv(rows, heading) };
  },
  // Reads only: an export must keep working when the account is read-only.
  { readsOnly: true },
);
