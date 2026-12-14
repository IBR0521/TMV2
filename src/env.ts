/**
 * Every environment variable the web app reads, in one place.
 *
 * These are functions, not constants, so that `next build` never fails on a
 * missing variable in a page that does not use Supabase at all. The message
 * names the variable and points at .env.example.
 */
function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(
      `${name} is not set. Copy .env.example to .env.local and fill it in ` +
        `(pnpm db:start then pnpm db:env writes the local Supabase values for you).`,
    );
  }
  return value;
}

export function supabaseUrl(): string {
  return required('NEXT_PUBLIC_SUPABASE_URL', process.env.NEXT_PUBLIC_SUPABASE_URL);
}

export function supabaseAnonKey(): string {
  return required('NEXT_PUBLIC_SUPABASE_ANON_KEY', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

export function appUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL ?? 'http://127.0.0.1:3000';
}

// ---------------------------------------------------------------------------
// Paddle
// ---------------------------------------------------------------------------

/**
 * The webhook secret, for checking that a post really is from Paddle.
 *
 * Empty rather than thrown when it is missing: the verifier fails shut on an
 * empty secret, and a 403 from an endpoint nobody has configured yet is a
 * better answer than a 500 that makes Paddle retry it for hours.
 */
export function paddleWebhookSecret(): string {
  return process.env.PADDLE_WEBHOOK_SECRET ?? '';
}

/**
 * The client-side token, which is public by design: it only opens a checkout.
 * Nothing is charged by holding it, and Paddle expects it in the browser.
 */
export function paddleClientToken(): string {
  return process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN ?? '';
}

/** sandbox while this is being built; production once it takes real money. */
export function paddleEnvironment(): 'sandbox' | 'production' {
  return process.env.NEXT_PUBLIC_PADDLE_ENVIRONMENT === 'production' ? 'production' : 'sandbox';
}

/**
 * The price ids, four of them.
 *
 * A year is not a month billed twelve times: it is its own price in Paddle,
 * with the two free months already in the figure. So each of the base and the
 * extra truck has a monthly id and a yearly one, and picking the period picks
 * the pair.
 */
export function paddlePrices(period: 'monthly' | 'yearly'): {
  base: string;
  extraTruck: string;
} {
  return period === 'yearly'
    ? {
        base: process.env.NEXT_PUBLIC_PADDLE_PRICE_BASE_YEARLY ?? '',
        extraTruck: process.env.NEXT_PUBLIC_PADDLE_PRICE_TRUCK_YEARLY ?? '',
      }
    : {
        base: process.env.NEXT_PUBLIC_PADDLE_PRICE_BASE_MONTHLY ?? '',
        extraTruck: process.env.NEXT_PUBLIC_PADDLE_PRICE_TRUCK_MONTHLY ?? '',
      };
}
