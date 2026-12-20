import { Button, EmptyState, ListRow, PageHeader, Panel, PanelHeader } from '@/ui';
import type { Ctx } from '@/server/context';
import { getCompany } from '@/server/services/companies';
import { asDriver } from '@/server/services/driver';
import { myLoadsNow, newestFirst } from '@/server/services/driver-web';
import { NotLinkedHere } from '../_driver/not-linked';
import { firstAppointment, laneWords, statusWords } from '../_driver/words';

/**
 * Loads, for a driver on the website: their own loads and nobody else's,
 * the ones ahead first and then what they have delivered. No customer, no rate.
 */
export async function DriverLoads({ ctx, now }: { ctx: Ctx; now: Date }) {
  if (ctx.driverId === null) {
    const company = await getCompany(ctx);
    return (
      <>
        <PageHeader title="Loads" />
        <NotLinkedHere companyName={company.name} />
      </>
    );
  }

  const { loads } = await myLoadsNow(asDriver(ctx));
  const ahead = newestFirst(loads.filter((load) => load.status !== 'delivered')).reverse();
  const delivered = newestFirst(loads.filter((load) => load.status === 'delivered'));

  const row = (load: (typeof loads)[number]) => (
    <ListRow
      key={load.id}
      label={`#${load.loadNumber} · ${statusWords(load)} · ${firstAppointment(load, now)}`}
      title={laneWords(load)}
      action={
        <Button size="sm" href={`/loads/${load.id}`}>
          Open
        </Button>
      }
    />
  );

  return (
    <>
      <PageHeader title="Loads" subtitle="The loads dispatched to you" />

      <Panel label="Ahead">
        <PanelHeader title="On the road and ahead" count={ahead.length} />
        {ahead.length === 0 ? (
          <EmptyState title="Nothing dispatched to you" hint="A load the office gives you shows here." />
        ) : (
          ahead.map(row)
        )}
      </Panel>

      <Panel label="Delivered">
        <PanelHeader title="Delivered" count={delivered.length} />
        {delivered.length === 0 ? <EmptyState title="Nothing delivered yet" /> : delivered.map(row)}
      </Panel>
    </>
  );
}
