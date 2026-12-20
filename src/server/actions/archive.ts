'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { action } from '../action';
import * as archive from '@/server/services/archive';
import * as customers from '@/server/services/customers';
import * as fleet from '@/server/services/fleet';

const OFFICE = ['owner', 'dispatcher', 'accounting'] as const;
const OWNER = ['owner'] as const;

const subject = z.object({ kind: z.enum(archive.ARCHIVABLE), id: z.uuid() });

function refreshLists(kind: archive.Archivable): void {
  revalidatePath(kind === 'customer' ? '/customers' : '/fleet', 'layout');
  revalidatePath('/dispatch');
}

export const archiveRecord = action(subject, OFFICE, async (ctx, input) => {
  if (input.kind === 'driver') await fleet.archiveDriver(ctx, input.id);
  else if (input.kind === 'truck') await fleet.archiveTruck(ctx, input.id);
  else if (input.kind === 'trailer') await fleet.archiveTrailer(ctx, input.id);
  else await customers.archiveCustomer(ctx, input.id);
  refreshLists(input.kind);
  return { archived: true };
});

export const restoreRecord = action(subject, OFFICE, async (ctx, input) => {
  await archive.restore(ctx, input.kind, input.id);
  refreshLists(input.kind);
  return { restored: true };
});

export const deleteRecord = action(subject, OWNER, async (ctx, input) => {
  await archive.deleteUnused(ctx, input.kind, input.id);
  refreshLists(input.kind);
  return { deleted: true };
});
