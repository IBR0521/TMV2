import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { actionMeta, isWrappedAction } from '@/server/action';

/**
 * docs/spec/architecture.md, Data access rules: "A test lists every exported
 * server action and fails if any is not wrapped."
 *
 * An unwrapped export in a "use server" module is a public endpoint with no
 * session, no role check and no input validation. v1 shipped several.
 */
const ACTIONS_DIR = join(process.cwd(), 'src/server/actions');

const files = readdirSync(ACTIONS_DIR).filter((f) => f.endsWith('.ts') && !f.startsWith('_'));

/**
 * The actions that still run when the account is read-only, by name.
 *
 * Kept here and not only in the action files, so marking a write as
 * readsOnly — which would let a trial that ended keep booking loads — has to
 * be done twice and on purpose. "Your data stays readable and exportable" is
 * a promise in the terms; this is the whole list that keeps it.
 */
const READS_ONLY = new Set([
  'exportForQuickbooks',
  'exportReport',
  'exportQuarter',
  'exportPayRun',
  'openStatement',
  'openMyStatement',
  'openDocument',
  'openPacket',
  'rememberedColumns',
  'rateConState',
]);

/**
 * Which allowance each action spends.
 *
 * Here as well as in the action file, for the same reason the readsOnly list
 * is: a ceiling on what one person can ask for is a security control, and a
 * control that can be removed by deleting one option in one file is a control
 * that will be. Taking one off has to be done twice, on purpose.
 *
 * Every action that sends mail, hands out a path into Storage, or chews
 * through a spreadsheet belongs here. The rest do not: a limit on saving a
 * customer protects nothing and refuses a dispatcher having a busy morning.
 */
const LIMITED = new Map<string, string>([
  // Paths into Storage, and the rows that make an uploaded file real.
  ['requestUpload', 'upload'],
  ['attachDocument', 'upload'],
  ['addLoadPaper', 'upload'],
  ['requestRateConUpload', 'upload'],
  // Anything that puts our Resend key to work.
  ['sendInvoice', 'email'],
  ['submitToFactor', 'email'],
  ['inviteMember', 'invite'],
  ['inviteDriverToApp', 'invite'],
  // The two doors that are nearest to being auth, and ours.
  ['acceptInvitation', 'join'],
  ['createCompany', 'company'],
  // One spreadsheet, parsed row by row.
  ['importSheet', 'import'],
]);

describe('every exported server action', () => {
  it('has action files to check', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(`is wrapped in ${file}`, async () => {
      const mod = (await import(join(ACTIONS_DIR, file))) as Record<string, unknown>;
      const exports = Object.entries(mod).filter(([name]) => name !== 'default');

      expect(exports.length, `${file} exports nothing`).toBeGreaterThan(0);

      for (const [name, value] of exports) {
        expect(typeof value, `${file}: ${name} is not a function`).toBe('function');
        expect(isWrappedAction(value), `${file}: ${name} is not wrapped in action()`).toBe(true);

        const meta = actionMeta(value);
        expect(meta, `${file}: ${name} has no action metadata`).not.toBeNull();

        // The company is never an input: it comes from the session.
        expect(meta?.schemaKeys ?? []).not.toContain('company_id');
        expect(meta?.schemaKeys ?? []).not.toContain('companyId');

        // An action that bypasses read-only has to be on the list above.
        if (meta?.readsOnly === true) {
          expect(READS_ONLY.has(name), `${file}: ${name} is marked readsOnly but is not on the list in this test`).toBe(true);
        } else {
          expect(READS_ONLY.has(name), `${file}: ${name} is on the readsOnly list but is not marked readsOnly`).toBe(false);
        }

        // An action that spends money or mail has to carry a ceiling, and
        // one that carries a ceiling has to be on the list above.
        const expected = LIMITED.get(name) ?? null;
        expect(
          meta?.limit ?? null,
          expected === null
            ? `${file}: ${name} is rate limited but is not on the list in this test`
            : `${file}: ${name} is on the rate-limit list but carries no limit`,
        ).toBe(expected);

        // Either a list of roles, or the two onboarding actions that run before
        // the account belongs to a company.
        if (meta?.roles !== 'session') {
          expect(Array.isArray(meta?.roles), `${file}: ${name} has no roles`).toBe(true);
          expect((meta?.roles as readonly string[]).length).toBeGreaterThan(0);
        }
      }
    });
  }
});
