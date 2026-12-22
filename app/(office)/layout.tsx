import { redirect } from 'next/navigation';
import { Notice, TextLink } from '@/ui';
import { isOfficeRole } from '@/domain/roles';
import { trialLabel } from '@/domain/trial';
import { pausedWords } from '@/domain/worker-status';
import { OfficeShell } from '@/client/office-shell';
import { wherever } from '@/server/guard';
import { getContext } from '@/server/context';
import { accessFor } from '@/server/services/access';
import { getCompany } from '@/server/services/companies';
import { getEntitlements } from '@/server/services/entitlements';
import { countOpen } from '@/server/services/suggestions';
import { getWorkerStatus } from '@/server/services/worker-status';
import { OfficeLive } from './_live/office-live';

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

  const [company, entitlements, openCount, access, worker] = await Promise.all([
    getCompany(ctx),
    getEntitlements(ctx),
    countOpen(ctx),
    accessFor(ctx),
    getWorkerStatus(ctx),
  ]);

  const planLabel =
    access.state === 'locked'
      ? 'Read-only'
      : entitlements.status === 'trialing'
        ? trialLabel(entitlements.trialEndsAt, new Date(), entitlements.plan === 'founding')
        : entitlements.plan;

  return (
    <OfficeShell
      role={ctx.role}
      companyName={company.name}
      todayCount={openCount}
      planLabel={planLabel}
    >
      <OfficeLive companyId={ctx.companyId} />
      {/* Above every screen, because it is true on every screen. One line,
          with the way out of it, and nothing else. */}
      {access.banner === null ? null : (
        <Notice tone={access.banner.tone} label={access.banner.label}>
          {access.banner.words} <TextLink href="/settings/plan">Settings → Plan</TextLink>
        </Notice>
      )}
      {/* The worker is down: nothing automatic is happening, on any screen.
          Said once, here, rather than discovered a document at a time. */}
      {worker.paused ? (
        <Notice tone="warning" label="Automatic steps are paused">
          {pausedWords(worker)}
        </Notice>
      ) : null}
      {children}
    </OfficeShell>
  );
}
