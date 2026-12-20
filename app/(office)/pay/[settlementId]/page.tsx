import { notFound } from 'next/navigation';
import {
  Amount,
  AmountRow,
  Breadcrumb,
  Cell,
  CellGroup,
  CellLabel,
  Columns,
  MainColumn,
  Notice,
  PageHeader,
  Panel,
  PanelHeader,
  SideColumn,
  SplitRow,
  StatusChip,
} from '@/ui';
import { payBasisLabel, type PayBasis } from '@/domain/pay';
import { driverOnPage, requireSection } from '@/server/guard';
import { DriverSettlement } from '../driver-pay';
import { canApprove, getSettlement } from '@/server/services/settlements';
import { RemoveLine, SettlementActions } from './settlement-actions';

export const metadata = { title: 'Settlement' };

const KIND_WORDS: Record<string, string> = {
  earning: 'Earning',
  deduction: 'Deduction',
  reimbursement: 'Reimbursement',
  advance: 'Advance',
  adjustment: 'Adjustment',
};

const STATUS_WORDS: Record<string, string> = {
  draft: 'Draft',
  approved: 'Approved',
  paid: 'Paid',
  void: 'Void',
};

/**
 * One driver's week (docs/spec/screens.md, row 11).
 *
 * It reads down like the statement the driver will be sent, because it is the
 * same figures: a driver who cannot check their own pay stops trusting the
 * carrier. The lines are signed, so anybody can add the column up and get the
 * net at the bottom.
 */
export default async function SettlementPage({
  params,
}: {
  params: Promise<{ settlementId: string }>;
}) {
  const driver = await driverOnPage();
  if (driver !== null) {
    return <DriverSettlement ctx={driver} settlementId={(await params).settlementId} />;
  }

  const ctx = await requireSection('pay');
  const { settlementId } = await params;

  const [detail, mayApprove] = await Promise.all([
    getSettlement(ctx, settlementId),
    canApprove(ctx),
  ]);

  if (detail === null) notFound();

  const { settlement, lines, held } = detail;

  return (
    <>
      <Breadcrumb
        items={[{ label: 'Driver pay', href: '/pay' }, { label: settlement.settlementNumber }]}
      />

      <PageHeader
        title={settlement.driverName}
        subtitle={`${settlement.settlementNumber} · ${settlement.periodLabel}${
          settlement.basis === null ? '' : ` · ${payBasisLabel(settlement.basis as PayBasis)}`
        }`}
        status={
          settlement.exceptions.length > 0 && settlement.status === 'draft' ? (
            <StatusChip tone="warning" dot>
              Needs a look
            </StatusChip>
          ) : (
            <StatusChip tone={settlement.status === 'draft' ? 'idle' : 'normal'}>
              {STATUS_WORDS[settlement.status] ?? settlement.status}
            </StatusChip>
          )
        }
      />

      {settlement.exceptions
        .filter((problem) => problem.kind !== 'no_pod')
        .map((problem) => (
          <Notice key={`${problem.kind}-${problem.loadId ?? 'all'}`} tone="warning" label="Look at this">
            {problem.words}
          </Notice>
        ))}

      {settlement.voidReason === null ? null : (
        <Notice tone="warning" label="Void">
          {settlement.voidReason}
        </Notice>
      )}

      {settlement.status !== 'approved' ? null : (
        <Notice label="Approved">
          This settlement is locked. A correction goes on next week as an adjustment line.
        </Notice>
      )}

      {settlement.paidAt === null ? null : (
        <Notice label="Paid">
          Marked paid{settlement.paidReference === null ? '' : ` · ${settlement.paidReference}`}.
          The transfer itself happens at the bank, outside TruckMates.
        </Notice>
      )}

      <Columns>
        <MainColumn>
          <Panel label="Lines">
            <PanelHeader title="Lines" count={lines.length} />

            {lines.map((line) => (
              <SplitRow
                key={line.id}
                title={line.description}
                subtitle={
                  line.loadNumber === null
                    ? KIND_WORDS[line.kind] ?? line.kind
                    : `${KIND_WORDS[line.kind] ?? line.kind} · load #${line.loadNumber}`
                }
                value={<Amount cents={line.amountCents} />}
                valueSub={
                  line.source === 'manual' && settlement.status === 'draft' ? (
                    <RemoveLine settlementId={settlement.id} lineId={line.id} />
                  ) : undefined
                }
              />
            ))}

            <CellGroup>
              <Cell>
                <CellLabel>What it comes to</CellLabel>
                <AmountRow label="Earned" cents={settlement.grossCents} />
                <AmountRow label="Taken off" cents={settlement.deductionsCents} />
                {settlement.carriedInCents === 0 ? null : (
                  <AmountRow label="Brought forward" cents={settlement.carriedInCents} />
                )}
                <AmountRow label="Net pay" cents={settlement.netCents} total />
              </Cell>
              {settlement.carriedOutCents === 0 ? null : (
                <Cell>
                  <CellLabel>Carried to next week</CellLabel>
                  <AmountRow label="Still short" cents={settlement.carriedOutCents} total />
                </Cell>
              )}
            </CellGroup>

            <SettlementActions
              settlementId={settlement.id}
              status={settlement.status}
              canApprove={mayApprove}
              hourly={settlement.basis === 'hourly'}
              hoursWorked={settlement.hoursWorked}
              held={held}
              exceptions={settlement.exceptions.length}
              hasStatement={settlement.hasStatement}
            />
          </Panel>
        </MainColumn>

        <SideColumn>
          <Panel label="The week">
            <PanelHeader title="The week" />
            <SplitRow title="Period" subtitle="As the carrier counts it" value={settlement.periodLabel} />
            <SplitRow
              title="Loads paid"
              subtitle="Earnings on this settlement"
              value={String(lines.filter((line) => line.kind === 'earning' && line.loadId !== null).length)}
            />
            <SplitRow
              title="Held back"
              subtitle={held.length === 0 ? 'Nothing waiting on paperwork' : 'Waiting on a POD'}
              value={String(held.length)}
            />
          </Panel>
        </SideColumn>
      </Columns>
    </>
  );
}
