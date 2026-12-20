'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { signOut } from '@/server/actions/session';

/** Signing out, on the screen where somebody looks for their account. */
export function SignOut({ then = '/login' }: { then?: '/login' | '/login?next=%2Fd' } = {}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      disabled={pending || !ready}
      onClick={() =>
        startTransition(async () => {
          await signOut({});
          router.replace(then);
          router.refresh();
        })
      }
    >
      {pending ? 'Signing out' : 'Sign out'}
    </Button>
  );
}
