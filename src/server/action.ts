import * as Sentry from '@sentry/nextjs';
import { z } from 'zod';
import { type RateBucket, limitWords } from '@/domain/limits';
import { type Role, roleLabel } from '@/domain/roles';
import { requireContext, requireSession } from './context';
import type { Ctx, Session } from './context';
import { ActionError, NoCompanyError, NotSignedInError } from './errors';
import { accessFor } from './services/access';
import { takeToken } from './services/limits';

/**
 * The only way a server action reaches the outside world.
 *
 * docs/spec/architecture.md, Data access rules:
 *   export const createLoad = action(schema, ['owner','dispatcher'], handler)
 *
 * The wrapper parses the input, builds ctx from the session, checks the role
 * and turns anything thrown into a plain result. An input schema may never
 * carry a company_id: that comes from the session, never from the browser.
 * tests/actions proves every exported action is wrapped.
 */

export { ActionError };

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

export type ActionMeta = {
  roles: readonly Role[] | 'session';
  schemaKeys: readonly string[];
  /** True for the few actions that still run when the account is read-only. */
  readsOnly: boolean;
  /** Which allowance this action spends, for the ones that cost us money. */
  limit: RateBucket | null;
};

/**
 * What an action does when the trial has ended or a payment has failed.
 *
 * The default is to refuse: an action exists to change something, and a
 * read-only account may not. The exception is the handful that only read —
 * exports above all. "Your data stays readable and exportable" is a promise
 * in the terms, and an export that refuses because the card expired makes a
 * liar of it.
 */
/**
 * `limit` names the allowance an action spends. It belongs here and not in the
 * services for the same reason readsOnly does: declared next to the action, it
 * is one line a reviewer can see, and an action added later cannot forget a
 * rule it never had to write. tests/actions/wrapped.test.ts holds the list of
 * which actions carry which, so adding a way to spend money without a ceiling
 * fails a test rather than a bill.
 */
export type ActionOptions = { readsOnly?: boolean; limit?: RateBucket };

const ACTION_BRAND = Symbol.for('truckmates.action');

export type WrappedAction<I, T> = ((input: I) => Promise<ActionResult<T>>) & {
  [ACTION_BRAND]: ActionMeta;
};

export function isWrappedAction(value: unknown): value is WrappedAction<unknown, unknown> {
  return typeof value === 'function' && ACTION_BRAND in (value as object);
}

export function actionMeta(value: unknown): ActionMeta | null {
  return isWrappedAction(value) ? value[ACTION_BRAND] : null;
}

const FORBIDDEN_INPUT_KEYS = ['company_id', 'companyId'];

function schemaKeys(schema: z.ZodType): readonly string[] {
  const def = schema as unknown as { shape?: Record<string, unknown> };
  return def.shape ? Object.keys(def.shape) : [];
}

function assertNoTenantKey(keys: readonly string[]): void {
  const offending = keys.filter((key) => FORBIDDEN_INPUT_KEYS.includes(key));
  if (offending.length > 0) {
    // Thrown when the module is loaded, so this can never ship.
    throw new Error(
      `A server action input schema may not contain ${offending.join(', ')}: ` +
        'the company comes from the session (CLAUDE.md, rule 1).',
    );
  }
}

/** The message a person sees. Anything unexpected is logged, not shown. */
function present(error: unknown): ActionResult<never> {
  if (error instanceof NotSignedInError) {
    return { ok: false, error: 'Sign in to continue.' };
  }
  if (error instanceof NoCompanyError) {
    return { ok: false, error: 'This account does not belong to a company yet.' };
  }
  if (error instanceof ActionError) {
    return { ok: false, error: error.message };
  }

  Sentry.captureException(error);
  console.error('[action]', error);
  return { ok: false, error: 'Something went wrong. Nothing was saved.' };
}

function fieldErrorsOf(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.') || '_';
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

/**
 * An action for someone working inside a company: ctx carries companyId and
 * role, and the role must be in allowedRoles.
 */
export function action<S extends z.ZodType, T>(
  schema: S,
  allowedRoles: readonly Role[],
  handler: (ctx: Ctx, input: z.output<S>) => Promise<T>,
  options: ActionOptions = {},
): WrappedAction<z.input<S>, T> {
  const keys = schemaKeys(schema);
  assertNoTenantKey(keys);
  const readsOnly = options.readsOnly === true;
  const limit = options.limit ?? null;

  const run = async (input: z.input<S>): Promise<ActionResult<T>> => {
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: 'Check the highlighted fields.',
        fieldErrors: fieldErrorsOf(parsed.error),
      };
    }

    try {
      const ctx = await requireContext();

      // "driver" in a role list means somebody who drives, not somebody whose
      // only job is driving. At five to ten trucks the owner is often in one
      // of them, and asking about their own pay statement is a thing a person
      // with a driver row may do whatever else they are. The database agrees:
      // auth_driver_ids() counts any membership carrying a driver_id.
      const drives = ctx.driverId !== null && allowedRoles.includes('driver');

      if (!allowedRoles.includes(ctx.role) && !drives) {
        return { ok: false, error: `${roleLabel(ctx.role)} cannot do this.` };
      }

      // The ceiling, outside everything else it could spend. Uploads, email
      // and imports all cost somebody something, and the cheapest place to
      // refuse is before the work starts.
      if (limit !== null) {
        const verdict = await takeToken(ctx.db, limit);
        if (!verdict.allowed) {
          return { ok: false, error: limitWords(limit, verdict.retryAfter) };
        }
      }

      // Read-only, because the trial ended or a payment failed. Checked here
      // rather than in each service, so a write added later cannot forget it.
      //
      // The office stops; the driver app does not. A carrier whose trial runs
      // out on a Wednesday still has trucks on the road, and a driver who
      // cannot mark a stop or send a POD is being punished for somebody
      // else's billing. The office can make no new work while it is read-only,
      // so what the drivers have drains and then there is nothing left to do.
      if (!readsOnly && ctx.role !== 'driver') {
        const access = await accessFor(ctx);
        if (!access.canWrite) {
          return { ok: false, error: `${access.banner?.words ?? 'This account is read-only.'}` };
        }
      }

      return { ok: true, data: await handler(ctx, parsed.data as z.output<S>) };
    } catch (error) {
      return present(error);
    }
  };

  return Object.defineProperty(run, ACTION_BRAND, {
    value: { roles: allowedRoles, schemaKeys: keys, readsOnly, limit } satisfies ActionMeta,
    enumerable: false,
  }) as WrappedAction<z.input<S>, T>;
}

/**
 * The two onboarding actions only: creating a company at signup and accepting
 * an invitation. At that moment the account is signed in but belongs to no
 * company, so there is no role to check. Both call a database function that
 * acts for auth.uid() and takes no company_id.
 */
export function sessionAction<S extends z.ZodType, T>(
  schema: S,
  handler: (session: Session, input: z.output<S>) => Promise<T>,
  options: ActionOptions = {},
): WrappedAction<z.input<S>, T> {
  const keys = schemaKeys(schema);
  assertNoTenantKey(keys);
  const limit = options.limit ?? null;

  const run = async (input: z.input<S>): Promise<ActionResult<T>> => {
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: 'Check the highlighted fields.',
        fieldErrors: fieldErrorsOf(parsed.error),
      };
    }

    try {
      const session = await requireSession();

      // These two are the nearest thing this codebase has to an auth endpoint
      // it owns: creating a carrier and accepting an invitation. Sign-in and
      // sign-up go to Supabase Auth without passing through here at all, so
      // their limits are its own, per IP — docs/owner-checklist.md records
      // what to set and what that still leaves open.
      if (limit !== null) {
        const verdict = await takeToken(session.db, limit);
        if (!verdict.allowed) {
          return { ok: false, error: limitWords(limit, verdict.retryAfter) };
        }
      }

      return { ok: true, data: await handler(session, parsed.data as z.output<S>) };
    } catch (error) {
      return present(error);
    }
  };

  return Object.defineProperty(run, ACTION_BRAND, {
    value: { roles: 'session', schemaKeys: keys, readsOnly: false, limit } satisfies ActionMeta,
    enumerable: false,
  }) as WrappedAction<z.input<S>, T>;
}
