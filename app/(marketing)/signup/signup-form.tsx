'use client';

import { useState } from 'react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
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
import { authFailure } from '@/domain/auth-failure';
import { isInvitePath } from '@/domain/next-path';
import { browserDb } from '@/server/db/browser';
import { freeOffer } from '@/domain/trial';

/**
 * Step one of signup: the account. Step two (the carrier itself) is
 * /onboarding, which calls the one database function allowed to create a
 * company for the signed-in account.
 *
 * Or, when the person came from an invitation link (next is /join/…), the
 * account is all there is: they go back to the invitation and accept it, and
 * never see carrier setup. Sign-up used to drop that link, which sent an
 * invited driver into setting up a carrier of their own.
 */
export function SignupForm({ next }: { next: string | null }) {
  const joining = next !== null && isInvitePath(next);
  const router = useRouter();
  const ready = useHydrated();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checkEmail, setCheckEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const signInHref = (next === null ? '/login' : `/login?next=${encodeURIComponent(next)}`) as Route;

  async function signUp(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const { data, error: authError } = await browserDb().auth.signUp({
      email,
      password,
      options: {
        data: { name },
        // The confirmation email comes back here, signed in, to where they
        // were going: the invitation, or carrier setup.
        emailRedirectTo: `${window.location.origin}/auth/confirm?next=${encodeURIComponent(next ?? '/onboarding')}`,
      },
    });

    if (authError) {
      setBusy(false);
      setError(
        authFailure(authError) === 'unreachable'
          ? 'TruckMates could not be reached. Nothing is wrong with your details — try again in a moment.'
          : authError.message.toLowerCase().includes('already')
            ? 'That email already has an account. Sign in instead.'
            : 'That account could not be created. Check the email and password.',
      );
      return;
    }

    if (!data.session) {
      setBusy(false);
      setCheckEmail(true);
      return;
    }

    router.replace((next ?? '/onboarding') as Route);
    router.refresh();
  }

  if (checkEmail) {
    return (
      <Panel>
        <PanelHeader title="Check your email" />
        <EmptyState
          title={`If ${email} is new here, a confirmation link is on its way`}
          /*
           * Carefully worded, because the screen genuinely does not know.
           * Supabase will not say whether an address already has an account —
           * a signup form that answers that is a tool for finding out who
           * banks somewhere — so an address that is already registered gets
           * this same screen and no email at all.
           *
           * Saying "we sent you a link" was therefore a lie half the time,
           * and it left somebody waiting for a message that was never coming.
           * This says what to do in both cases without revealing which.
           */
          hint={
            (joining
              ? 'Open it to finish creating your account; it brings you back to the invitation. '
              : 'Open it to finish creating your account, then set up your carrier. ')
            + 'If this address already has an account, nothing was sent — sign in instead.'
          }
          action={
            <FormActions>
              <TextLink href="/forgot-password">Forgot your password?</TextLink>
              <TextLink href={signInHref}>Sign in</TextLink>
            </FormActions>
          }
        />
      </Panel>
    );
  }

  return (
    <form method="post" onSubmit={signUp} className="flex flex-col gap-4">
      {/* This page starts a new carrier. Somebody whose company already uses
          TruckMates joins through their invitation instead; signing up here
          walked a driver into company setup on 15 December 2026. */}
      {joining ? (
        <Notice label="Joining a carrier">
          Use the email address the invitation was sent to. Once your account exists you go
          straight back to the invitation to accept it.
        </Notice>
      ) : (
        <Notice label="Joining a carrier">
          Driver or office staff at a company that already uses TruckMates? Don&rsquo;t sign up here.
          Ask them to invite you, then open the link in that email.
        </Notice>
      )}
      <Panel>
        <PanelHeader title="Create your account" />
        <FormGrid columns={1}>
          <Field label="Your name">
            <Input
              autoComplete="name"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field label="Email" error={error ?? undefined}>
            <Input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
          <Field label="Password" hint={`At least 8 characters. ${freeOffer()}, no card.`}>
            <Input
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
        </FormGrid>
        <FormActions>
          <TextLink href={signInHref}>Sign in instead</TextLink>
          <Button type="submit" variant="primary" disabled={busy || !ready}>
            {busy ? 'Creating' : 'Create account'}
          </Button>
        </FormActions>
      </Panel>
    </form>
  );
}
