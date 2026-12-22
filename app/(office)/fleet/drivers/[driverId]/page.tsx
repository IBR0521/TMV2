import { notFound } from 'next/navigation';
import {
  Breadcrumb,
  Columns,
  MainColumn,
  PageHeader,
  Panel,
  PanelHeader,
  SideColumn,
  StatusChip,
} from '@/ui';
import { driverStatusLabel } from '@/domain/fleet';
import { requireSection } from '@/server/guard';
import { getDriver, listCompliance } from '@/server/services/fleet';
import { driverPay } from '@/server/services/settlements';
import { driverAccess } from '@/server/services/team';
import { CompliancePanel, type PaperworkRow } from '../../compliance-panel';
import { DriverForm } from '../driver-form';
import { AppAccess } from './app-access';
import { ArchiveDriver } from './archive';
import { AdvancesPanel, DeductionsPanel, PayPanel } from './pay-panel';

export const metadata = { title: 'Driver' };

/**
 * The driver page (docs/spec/screens.md, row 13): profile and documents.
 *
 * Pay, deductions and advances arrived with phase 6b: this is where a new
 * driver's deal is set up, and the only place it can be. Load history is
 * still the Loads screen, filtered by driver.
 *
 * Detail pattern from design/KIT.md: Breadcrumb, PageHeader with a status
 * chip, then Columns.
 */
export default async function DriverPage({ params }: { params: Promise<{ driverId: string }> }) {
  const ctx = await requireSection('fleet');
  const { driverId } = await params;

  const driver = await getDriver(ctx, driverId);
  if (driver === null) notFound();

  const today = new Date().toISOString().slice(0, 10);
  const [documents, access, pay] = await Promise.all([
    listCompliance(ctx, 'driver', driverId),
    driverAccess(ctx, driverId),
    driverPay(ctx, driverId, today),
  ]);

  const rows: PaperworkRow[] = documents.map((document) => ({
    id: document.id,
    kind: document.kind,
    expiresOn: document.expiresOn,
    label: document.expiry === null || document.expiry.state === 'ok' ? null : document.expiry.label,
    tone: document.expiry !== null && document.expiry.state !== 'ok' ? 'warning' : 'idle',
    note: document.note,
    fileId: document.fileId,
  }));

  return (
    <>
      <Breadcrumb items={[{ label: 'Drivers', href: '/fleet' }, { label: driver.name }]} />

      <PageHeader
        title={driver.name}
        subtitle={driver.homeLocation === null ? undefined : `Home: ${driver.homeLocation}`}
        status={
          driver.paperwork.tone === 'idle' ? (
            <StatusChip tone="idle">{driverStatusLabel(driver.status)}</StatusChip>
          ) : (
            <StatusChip tone="warning" dot>
              {driver.paperwork.label}
            </StatusChip>
          )
        }
      >
        <ArchiveDriver driverId={driver.id} name={driver.name} />
      </PageHeader>

      <Columns>
        <MainColumn>
          <Panel label="Details">
            <PanelHeader title="Details" />
            <DriverForm driver={driver} />
          </Panel>

          <Panel label="Pay">
            <PanelHeader title="Pay" count={pay.profiles.length} />
            <PayPanel
              driverId={driver.id}
              pay={pay}
              today={today}
              canEdit={ctx.role === 'owner'}
            />
          </Panel>

          <Panel label="Deductions">
            <PanelHeader title="Deductions" count={pay.deductions.length} />
            <DeductionsPanel
              driverId={driver.id}
              pay={pay}
              today={today}
              canEdit={ctx.role === 'owner'}
            />
          </Panel>

          <Panel label="Advances">
            <PanelHeader title="Advances" count={pay.advances.length} />
            <AdvancesPanel
              driverId={driver.id}
              pay={pay}
              today={today}
              canEdit={ctx.role === 'owner' || ctx.role === 'accounting'}
            />
          </Panel>
        </MainColumn>

        <SideColumn>
          <Panel label="Driver app">
            <PanelHeader title="Driver app" />
            <AppAccess driverId={driver.id} access={access} />
          </Panel>

          <Panel label="Paperwork">
            <PanelHeader title="Paperwork" count={rows.length} />
            <CompliancePanel subject="driver" subjectId={driver.id} documents={rows} />
          </Panel>
        </SideColumn>
      </Columns>
    </>
  );
}
