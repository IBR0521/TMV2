'use client';

import { useState } from 'react';
import {
  Button,
  EmptyState,
  Field,
  FormActions,
  FormGrid,
  Input,
  Notice,
  Panel,
  PanelHeader,
  TextLink,
} from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { browserDb } from '@/server/db/browser';

export function ForgotForm({ expired }: { expired: boolean }) {
  const ready = useHydrated();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const { error: authError } = await browserDb().auth.resetPasswordForEmail(email, {
      // Through /auth/confirm, which turns the link into a signed-in session
      // whichever browser it is opened in, then on to choosing the password.
      redirectTo: `${window.location.origin}/auth/confirm?next=${encodeURIComponent('/reset-password')}`,
    });

    setBusy(false);
    if (authError) {
      setError('That link could not be sent. Try again in a minute.');
      return;
    }
    setSent(true);
  }

  if (sent) {
    return (
      <Panel>
        <PanelHeader title="Check your email" />
        <EmptyState
          title={`If ${email} has an account, a reset link is on its way`}
          action={<Button href="/login">Back to sign in</Button>}
        />
      </Panel>
    );
  }

  return (
    <form method="post" onSubmit={send} className="flex flex-col gap-4">
      {expired ? (
        <Notice tone="warning" label="That link has expired">
          Reset links work once and only for a while. Ask for a new one below.
        </Notice>
      ) : null}
      <Panel>
        <PanelHeader title="Reset your password" />
        <FormGrid columns={1}>
          <Field label="Email" hint="We will email you a link." error={error ?? undefined}>
            <Input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
        </FormGrid>
        <FormActions>
          <TextLink href="/login">Back to sign in</TextLink>
          <Button type="submit" variant="primary" disabled={busy || !ready}>
            {busy ? 'Sending' : 'Send reset link'}
          </Button>
        </FormActions>
      </Panel>
    </form>
  );
}
