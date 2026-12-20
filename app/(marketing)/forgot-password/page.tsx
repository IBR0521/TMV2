import { ForgotForm } from './forgot-form';

export const metadata = { title: 'Reset your password' };

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ link?: string }>;
}) {
  const { link } = await searchParams;
  return <ForgotForm expired={link === 'expired'} />;
}
