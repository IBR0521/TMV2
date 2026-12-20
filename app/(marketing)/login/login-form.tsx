'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Route } from 'next';
import { Button, Field, FormActions, FormGrid, Input, Notice, Panel, PanelHeader, TextLink } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { authFailure, authWords } from '@/domain/auth-failure';
import { isInvitePath } from '@/domain/next-path';
import { browserDb } from '@/server/db/browser';

/** What an email link that could not sign somebody in left behind. */
export type LinkOutcome = 'confirmed' | 'expired' | null;

export function LoginForm({ next, link }: { next: string; link: LinkOutcome }) {
  const joining = isInvitePath(next);
  const router = useRouter();
  const ready = useHydrated();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const { error: authError } = await browserDb().auth.signInWithPassword({ email, password });
    if (authError) {
      setBusy(false);
      // "Wrong password" and "we never managed to ask" are different things,
      // and saying the first when the second happened has cost an afternoon
      // twice. Which of the two it was gives nothing away about any account.
      setError(authWords(authFailure(authError)));
      return;
    }

    router.replace(next as Route);
    router.refresh();
  }

  return (
    <form method="post" onSubmit={signIn} className="flex flex-col gap-4">
      {link === 'confirmed' ? (
        <Notice label="Email confirmed">
          Your account is ready. Sign in to carry on{joining ? ' to the invitation' : ''}.
        </Notice>
      ) : link === 'expired' ? (
        <Notice tone="warning" label="That link has expired">
          Email links work once and only for a while. Sign in if your account is already
          confirmed; if not, create it again and use the newest email.
        </Notice>
      ) : null}
      <Panel>
        <PanelHeader title="Sign in" />
        <FormGrid columns={1}>
          <Field label="Email" error={error ?? undefined}>
            <Input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
          <Field label="Password">
            <Input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
        </FormGrid>
        <FormActions>
          {joining ? (
            <TextLink href={`/signup?next=${encodeURIComponent(next)}` as Route}>
              No account yet? Create one
            </TextLink>
          ) : (
            <TextLink href="/forgot-password">Forgot your password?</TextLink>
          )}
          <Button type="submit" variant="primary" disabled={busy || !ready}>
            {busy ? 'Signing in' : 'Sign in'}
          </Button>
        </FormActions>
      </Panel>
    </form>
  );
}
