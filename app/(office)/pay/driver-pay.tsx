import { notFound } from 'next/navigation';
import {
  Amount,
  AmountRow,
  Breadcrumb,
  Button,
  Cell,
  CellGroup,
  CellLabel,
  Columns,
  EmptyState,
  ListRow,
  MainColumn,
  PageHeader,
  Panel,
  PanelHeader,
  SideColumn,
  SplitRow,
  StatusChip,
} from '@/ui';
import { dayWords } from '@/domain/time';
import type { Ctx } from '@/server/context';
import { getCompany } from '@/server/services/companies';
import { asDriver } from '@/server/services/driver';
import { myPay } from '@/server/services/driver-pay';
import { NotLinkedHere } from '../_driver/not-linked';
import { OpenStatement, QuestionLine } from './driver-pay-actions';

/**
 * Pay, for a driver on the website: their approved and paid settlements, the
 * lines on each, the statement, and "question this" on a line — what the app's
 * My pay screen does (D4), as website pages. RLS shows them their own pay and
 * nothing else; a draft the office is still working on is invisible.
 */
export async function DriverPayList({ ctx }: { ctx: Ctx }) {
  if (ctx.driverId === null) {
    const company = await getCompany(ctx);
    return (
      <>
        <PageHeader title="Pay" />
        <NotLinkedHere companyName={company.name} />
      </>
    );
  }

  const settlements = await myPay(asDriver(ctx));

  return (
    <>
      <PageHeader title="Pay" subtitle="Your settlements, newest first" />

      <Panel label="Settlements">
        <PanelHeader title="Settlements" count={settlements.length} />
        {settlements.length === 0 ? (
          <EmptyState
            title="No pay statements yet"
            hint="When the office approves a week, the statement appears here with every load on it."
          />
        ) : (
          settlements.map((settlement) => (
            <SplitRow
              key={settlement.id}
              title={settlement.periodLabel}
              subtitle={`${settlement.settlementNumber} · ${settlement.status === 'paid' ? 'Paid' : 'Approved'}`}
              value={<Amount cents={settlement.netCents} />}
              valueSub={
                <Button size="sm" href={`/pay/${settlement.id}`}>
                  Open
                </Button>
              }
            />
          ))
        )}
      </Panel>
    </>
  );
}

export async function DriverSettlement({ ctx, settlementId }: { ctx: Ctx; settlementId: string }) {
  if (ctx.driverId === null) notFound();

  const settlement = (await myPay(asDriver(ctx))).find((entry) => entry.id === settlementId);
  if (settlement === undefined) notFound();

  return (
    <>
      <Breadcrumb items={[{ label: 'Pay', href: '/pay' }, { label: settlement.settlementNumber }]} />

      <PageHeader
        title={settlement.periodLabel}
        subtitle={settlement.settlementNumber}
        status={
          <StatusChip tone={settlement.status === 'paid' ? 'normal' : 'idle'}>
            {settlement.status === 'paid' ? 'Paid' : 'Approved'}
          </StatusChip>
        }
      >
        {settlement.hasStatement ? <OpenStatement settlementId={settlement.id} /> : null}
      </PageHeader>

      <Columns>
        <MainColumn>
          <Panel label="Lines">
            <PanelHeader title="Lines" count={settlement.lines.length} />
            {settlement.lines.map((line) => (
              <ListRow
                key={line.id}
                label={line.loadNumber === null ? line.description : `${line.description} · load #${line.loadNumber}`}
                title={<Amount cents={line.amountCents} />}
                action={<QuestionLine lineId={line.id} asked={line.questioned} />}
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
          </Panel>
        </MainColumn>

        <SideColumn>
          <Panel label="The week">
            <PanelHeader title="The week" />
            <SplitRow title="Period" value={settlement.periodLabel} />
            <SplitRow
              title="Paid"
              subtitle="The transfer happens at the bank, outside TruckMates"
              value={settlement.paidAt === null ? 'Not yet' : dayWords(settlement.paidAt.slice(0, 10))}
            />
          </Panel>
        </SideColumn>
      </Columns>
    </>
  );
}
