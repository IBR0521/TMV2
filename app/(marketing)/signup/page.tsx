import { safeNext } from '@/domain/next-path';
import { SignupForm } from './signup-form';

export const metadata = { title: 'Create your account' };

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const onward = safeNext(next, '');
  return <SignupForm next={onward === '' ? null : onward} />;
}
