import { redirect } from 'next/navigation';
import { Notice, TextLink } from '@/ui';
import { isOfficeRole } from '@/domain/roles';
import { trialLabel } from '@/domain/trial';
import { OfficeShell } from '@/client/office-shell';
import { wherever } from '@/server/guard';
import { getContext } from '@/server/context';
import { accessFor } from '@/server/services/access';
import { getCompany } from '@/server/services/companies';
import { getEntitlements } from '@/server/services/entitlements';
import { countOpen } from '@/server/services/suggestions';

/**
 * The office shell. Everything inside reads the session cookie, so none of it
 * is prerendered. The frame itself is the kit's AppShell; this only supplies
 * the facts it needs.
 */
export default async function OfficeLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getContext();
  if (!ctx) redirect(await wherever());

  // A driver gets the same frame with their own four sections. None of the
  // office's plan and inbox figures: those are the carrier's business.
  if (!isOfficeRole(ctx.role)) {
    const company = await getCompany(ctx);
    return (
      <OfficeShell role="driver" companyName={company.name} todayCount={0}>
        {children}
      </OfficeShell>
    );
  }

  const [company, entitlements, openCount, access] = await Promise.all([
    getCompany(ctx),
    getEntitlements(ctx),
    countOpen(ctx),
    accessFor(ctx),
  ]);

  const planLabel =
    access.state === 'locked'
      ? 'Read-only'
      : entitlements.status === 'trialing'
        ? trialLabel(entitlements.trialEndsAt, new Date())
        : entitlements.plan;

  return (
    <OfficeShell
      role={ctx.role}
      companyName={company.name}
      todayCount={openCount}
      planLabel={planLabel}
    >
      {/* Above every screen, because it is true on every screen. One line,
          with the way out of it, and nothing else. */}
      {access.banner === null ? null : (
        <Notice tone={access.banner.tone} label={access.banner.label}>
          {access.banner.words} <TextLink href="/settings/plan">Settings → Plan</TextLink>
        </Notice>
      )}
      {children}
    </OfficeShell>
  );
}
