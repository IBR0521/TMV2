import {
  Button,
  Columns,
  EmptyState,
  ListRow,
  MainColumn,
  Metric,
  PageHeader,
  Panel,
  PanelHeader,
  SideColumn,
  StatusChip,
  SummaryStrip,
} from '@/ui';
import { currentLoad, nextStop, stopAction, stopCaption, upcoming } from '@/domain/driver';
import type { Ctx } from '@/server/context';
import { getCompany } from '@/server/services/companies';
import { asDriver, myPaperwork } from '@/server/services/driver';
import { myLoadsNow, papersOn } from '@/server/services/driver-web';
import { DriverStops } from '../_driver/stops';
import { StopButton } from '../_driver/stop-button';
import { NotLinkedHere } from '../_driver/not-linked';
import { lastDeparture, needsYou } from '../_driver/needs-you';
import { firstAppointment, laneWords, statusWords } from '../_driver/words';

/**
 * Today, for a driver on the website (owner's decision, 15 December 2026).
 *
 * The phone app's first screen laid out as the website: the load they are on
 * with its one next step, what comes after it, and what is waiting on them.
 * No money and no other driver's work, the same as the app.
 */
export async function DriverToday({ ctx, now }: { ctx: Ctx; now: Date }) {
  const company = await getCompany(ctx);
  const subtitle = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: company.timezone,
  }).format(now);

  if (ctx.driverId === null) {
    return (
      <>
        <PageHeader title="Today" subtitle={subtitle} />
        <NotLinkedHere companyName={company.name} />
      </>
    );
  }

  const driver = asDriver(ctx);
  const [{ loads, waiting }, paperwork] = await Promise.all([
    myLoadsNow(driver),
    myPaperwork(driver, now.toISOString().slice(0, 10)),
  ]);
  const papers = await papersOn(driver, loads.map((load) => load.id));

  const current = currentLoad(loads);
  const next = upcoming(loads);
  const stop = current === null ? null : nextStop(current);
  const step = stopAction(stop);
  const waitingOnYou = needsYou({ loads, papers, paperwork, now });
  const weekAgo = now.getTime() - 7 * 86_400_000;
  const deliveredThisWeek = loads.filter((load) => {
    const left = lastDeparture(load);
    return load.status === 'delivered' && left !== null && Date.parse(left) >= weekAgo;
  }).length;

  return (
    <>
      <PageHeader title="Today" subtitle={subtitle} />

      <SummaryStrip>
        <Metric
          label="Loads ahead"
          value={String(next.length + (current === null ? 0 : 1))}
          sub={current === null ? 'Nothing dispatched to you' : `Now: #${current.loadNumber}`}
        />
        <Metric label="Delivered this week" value={String(deliveredThisWeek)} />
        <Metric
          label="Waiting on you"
          value={String(waitingOnYou.length)}
          sub={waitingOnYou.length === 0 ? 'Nothing' : 'See the list'}
          tone={waitingOnYou.length === 0 ? 'muted' : 'warning'}
        />
        <Metric
          label="With the office"
          value={String(waiting)}
          sub={waiting === 0 ? 'All taken in' : 'Arriving in a moment'}
        />
      </SummaryStrip>

      <Columns>
        <MainColumn>
          {current === null ? (
            <Panel label="Your load">
              <PanelHeader title="Your load" />
              <EmptyState
                title="No load right now"
                hint="When the office dispatches a load to you, it shows here with its stops."
              />
            </Panel>
          ) : (
            <Panel label="Your load">
              <PanelHeader
                title={`Load #${current.loadNumber}`}
                action={{ label: 'Open the load', href: `/loads/${current.id}` }}
              />
              <ListRow
                label={stopCaption(current, stop)}
                title={laneWords(current)}
                action={<StatusChip>{statusWords(current)}</StatusChip>}
              />
              <DriverStops load={current} now={now} />
              {stop === null || step.kind === 'none' ? null : (
                <ListRow
                  label="Next step"
                  title={stop.facilityName ?? 'This stop'}
                  action={
                    <StopButton
                      loadId={current.id}
                      stopId={stop.id}
                      kind={step.kind === 'arrive' ? 'arrived' : 'departed'}
                      label={step.label}
                    />
                  }
                />
              )}
            </Panel>
          )}

          <Panel label="Next loads">
            <PanelHeader title="Next loads" count={next.length} />
            {next.length === 0 ? (
              <EmptyState title="Nothing after this yet" />
            ) : (
              next.map((load) => (
                <ListRow
                  key={load.id}
                  label={`#${load.loadNumber} · ${firstAppointment(load, now)}`}
                  title={laneWords(load)}
                  action={
                    <Button size="sm" href={`/loads/${load.id}`}>
                      Open
                    </Button>
                  }
                />
              ))
            )}
          </Panel>
        </MainColumn>

        <SideColumn>
          <Panel label="Waiting on you">
            <PanelHeader title="Waiting on you" count={waitingOnYou.length} />
            {waitingOnYou.length === 0 ? (
              <EmptyState title="Nothing waiting on you" />
            ) : (
              waitingOnYou.map((item) => (
                <ListRow
                  key={item.key}
                  label={item.title}
                  title={item.detail}
                  action={
                    <Button size="sm" href={item.href}>
                      Open
                    </Button>
                  }
                />
              ))
            )}
          </Panel>
        </SideColumn>
      </Columns>
    </>
  );
}
