import { randomBytes } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminDb, createCarrier, type Carrier, type Db } from '../support/supabase';

/**
 * A driver opens their own pay statement, and no other file.
 *
 * Found by the owner on the live site, 22 December 2026: "Open statement" in
 * the driver app said the statement could not be opened, because reading the
 * documents bucket was for the office only. The statement is signed through
 * the driver's own client, exactly as statementUrl() does it.
 */
const admin: Db = adminDb();

let carrier: Carrier;
let other: Carrier;
let week = 0;

async function statementFor(
  on: Carrier,
  driverId: string,
  status: 'draft' | 'approved' | 'paid',
): Promise<string> {
  const path = `${on.companyId}/statements/ST-${randomBytes(4).toString('hex')}.pdf`;
  const uploaded = await admin.storage
    .from('documents')
    .upload(path, Buffer.from('%PDF-1.4 statement'), { contentType: 'application/pdf' });
  if (uploaded.error) throw new Error(`upload: ${uploaded.error.message}`);

  // A week of its own each time: one settlement per driver per week.
  week += 1;
  const start = new Date(Date.UTC(2025, 0, 6 + week * 7));
  const end = new Date(start.getTime() + 6 * 86_400_000);
  const { error } = await admin.from('settlements').insert({
    company_id: on.companyId,
    settlement_number: `ST-T${randomBytes(3).toString('hex')}`,
    driver_id: driverId,
    period_start: start.toISOString().slice(0, 10),
    period_end: end.toISOString().slice(0, 10),
    status,
    statement_path: path,
  });
  if (error) throw new Error(`settlement: ${error.message}`);
  return path;
}

async function canOpen(db: Db, path: string): Promise<boolean> {
  const signed = await db.storage.from('documents').createSignedUrl(path, 60);
  return signed.error === null && signed.data !== null;
}

beforeAll(async () => {
  [carrier, other] = await Promise.all([createCarrier(admin, 'Stmtmine'), createCarrier(admin, 'Stmtother')]);
}, 120_000);

describe('a driver and their pay statement', () => {
  it('opens their own approved and paid statements', async () => {
    const me = carrier.people.driver.db;
    expect(await canOpen(me, await statementFor(carrier, carrier.fleet.driverId, 'approved'))).toBe(true);
    expect(await canOpen(me, await statementFor(carrier, carrier.fleet.driverId, 'paid'))).toBe(true);
  });

  it('does not open a draft, a colleague’s, or another carrier’s', async () => {
    const me = carrier.people.driver.db;
    expect(await canOpen(me, await statementFor(carrier, carrier.fleet.driverId, 'draft'))).toBe(false);
    expect(await canOpen(me, await statementFor(carrier, carrier.fleet.colleagueDriverId, 'approved'))).toBe(false);
    expect(await canOpen(me, await statementFor(other, other.fleet.driverId, 'approved'))).toBe(false);
  });

  it('still opens nothing else in the bucket', async () => {
    const path = `${carrier.companyId}/loads/${randomBytes(4).toString('hex')}.pdf`;
    await admin.storage.from('documents').upload(path, Buffer.from('%PDF-1.4 rate con'), { contentType: 'application/pdf' });
    expect(await canOpen(carrier.people.driver.db, path)).toBe(false);
    // The office still opens everything of its own.
    expect(await canOpen(carrier.people.owner.db, path)).toBe(true);
  });
});
