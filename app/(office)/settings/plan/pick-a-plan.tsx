'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { initializePaddle, type Paddle } from '@paddle/paddle-js';
import { Button, Field, FormActions, Notice, Select } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { startCheckout } from '@/server/actions/checkout';

/**
 * Paying, at last.
 *
 * Paddle's overlay does the actual work: the card, the address, US sales tax
 * and the receipt. Nothing here touches a card number, and nothing here
 * decides that a carrier has paid — the overlay closing means the carrier
 * finished, not that the money arrived. The plan changes when Paddle tells
 * the webhook so, which is usually a second or two later, so the screen
 * refreshes and shows whatever is actually on record.
 *
 * The period is a Select because the kit has no segmented control and
 * CLAUDE.md rule 7 says not to invent one in a page.
 */
export function PickAPlan({
  token,
  environment,
  trialing,
}: {
  token: string;
  environment: 'sandbox' | 'production';
  trialing: boolean;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [period, setPeriod] = useState<'monthly' | 'yearly'>('monthly');
  const [error, setError] = useState<string | null>(null);
  const paddle = useRef<Paddle | null>(null);

  useEffect(() => {
    if (token === '') return;

    let live = true;
    void initializePaddle({
      environment,
      token,
      // The overlay tells us when it is done; the webhook tells us what
      // happened. This only decides when to look again.
      eventCallback(event) {
        if (event.name === 'checkout.completed') router.refresh();
      },
    }).then((instance) => {
      if (live) paddle.current = instance ?? null;
    });

    return () => {
      live = false;
    };
  }, [token, environment, router]);

  if (token === '') {
    return (
      <Notice tone="warning" label="Not switched on">
        Paying is not switched on in this environment yet. Nothing is charged and nothing stops
        working.
      </Notice>
    );
  }

  const open = () => {
    setError(null);

    startTransition(async () => {
      const result = await startCheckout({ period });

      if (!result.ok) {
        setError(result.error);
        return;
      }

      const overlay = paddle.current;
      if (overlay === null) {
        setError('The checkout is still loading. Try again in a moment.');
        return;
      }

      overlay.Checkout.open({
        items: result.data.items,
        // Set on the server, never read from this page: it is what lets the
        // webhook work out whose subscription it is being told about.
        customData: { company_id: result.data.companyId },
        customer:
          result.data.paddleCustomerId === null
            ? { email: result.data.email }
            : { id: result.data.paddleCustomerId },
        settings: { displayMode: 'overlay', theme: 'dark' },
      });
    });
  };

  return (
    <>
      {error === null ? null : (
        <Notice tone="warning" label="Not opened">
          {error}
        </Notice>
      )}

      <div className="px-5 py-5 flex flex-wrap items-end justify-between gap-4">
        <Field label="Billing period">
          <Select
            value={period}
            aria-label="Billing period"
            onChange={(event) => setPeriod(event.target.value === 'yearly' ? 'yearly' : 'monthly')}
          >
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly — two months free</option>
          </Select>
        </Field>

        <FormActions>
          <Button variant="primary" onClick={open} disabled={!ready || pending}>
            {pending ? 'Opening…' : trialing ? 'Pick a plan' : 'Start a plan'}
          </Button>
        </FormActions>
      </div>
    </>
  );
}
