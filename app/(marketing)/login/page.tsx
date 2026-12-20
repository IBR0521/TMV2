import { safeNext } from '@/domain/next-path';
import { LoginForm, type LinkOutcome } from './login-form';

export const metadata = { title: 'Sign in' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; link?: string }>;
}) {
  const { next, link } = await searchParams;
  const outcome: LinkOutcome = link === 'confirmed' || link === 'expired' ? link : null;

  return <LoginForm next={safeNext(next, '/today')} link={outcome} />;
}
