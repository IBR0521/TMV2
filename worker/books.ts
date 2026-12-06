import type { Ctx } from '../src/server/context';
import { serviceDb } from './db';

/**
 * A ctx for one company, so the worker can read the figures through the same
 * services the screens use.
 *
 * The Monday digest has to quote exactly what the Reports screen shows — an
 * owner who finds the email and the screen disagreeing about last week's
 * profit believes neither — and the way to guarantee that is to call the same
 * function, not to write the arithmetic a second time.
 *
 * It carries the service-role client, so nothing it is passed to may rely on
 * RLS for isolation. The services it is used with filter every query by
 * ctx.companyId themselves (src/server/services/loads.ts, reports.ts,
 * billing.ts), which is what makes this safe; a service that does not is not
 * safe to call from here, and tests/rls is what proves which is which.
 *
 * Only for reading. Anything the worker changes goes through the actions in
 * worker/actions, which name the company on every statement.
 */
export function booksFor(companyId: string): Ctx {
  return {
    userId: '00000000-0000-0000-0000-000000000000',
    authId: '00000000-0000-0000-0000-000000000000',
    email: 'worker@truckmates',
    name: 'The worker',
    db: serviceDb(),
    companyId,
    role: 'owner',
    driverId: null,
  };
}
