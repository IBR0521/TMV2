import { notFound } from 'next/navigation';
import {
  Breadcrumb,
  Columns,
  EmptyState,
  ListRow,
  MainColumn,
  Notice,
  PageHeader,
  Panel,
  PanelHeader,
  SideColumn,
  SplitRow,
  StatusChip,
} from '@/ui';
import { nextStop, stopAction, stopCaption } from '@/domain/driver';
import { PHOTO_KINDS, photoKindLabel, type PhotoKind } from '@/domain/photo';
import type { Ctx } from '@/server/context';
import { asDriver } from '@/server/services/driver';
import { myLoadsNow, papersOn } from '@/server/services/driver-web';
import { DriverStops } from '../../_driver/stops';
import { StopButton } from '../../_driver/stop-button';
import { SendPaper } from '../../_driver/send-paper';
import { clockWords, firstAppointment, laneWords, statusWords } from '../../_driver/words';

const PAPER_KINDS = PHOTO_KINDS.map((kind) => ({ value: kind, label: photoKindLabel(kind) }));

/**
 * One load, for the driver it is dispatched to: the stops, the next step, and
 * the papers — sent ones and a way to send more. A load that is not theirs is
 * "not found", exactly as it would be for a stranger.
 */
export async function DriverLoad({ ctx, loadId, now }: { ctx: Ctx; loadId: string; now: Date }) {
  if (ctx.driverId === null) notFound();

  const driver = asDriver(ctx);
  const { loads } = await myLoadsNow(driver);
  const load = loads.find((entry) => entry.id === loadId);
  if (load === undefined) notFound();

  const papers = (await papersOn(driver, [load.id])).get(load.id) ?? [];
  const stop = nextStop(load);
  const step = stopAction(stop);
  // What a driver is most likely holding: a POD once they are at a delivery
  // or done, a BOL before.
  const likely: PhotoKind =
    stop === null || stop.type === 'delivery' ? 'pod' : 'bol';

  return (
    <>
      <Breadcrumb items={[{ label: 'Loads', href: '/loads' }, { label: `#${load.loadNumber}` }]} />

      <PageHeader
        title={`Load #${load.loadNumber}`}
        subtitle={laneWords(load)}
        status={<StatusChip>{statusWords(load)}</StatusChip>}
      >
        {stop === null || step.kind === 'none' ? null : (
          <StopButton
            loadId={load.id}
            stopId={stop.id}
            kind={step.kind === 'arrive' ? 'arrived' : 'departed'}
            label={step.label}
          />
        )}
      </PageHeader>

      {load.retakes.map((retake) => (
        <Notice key={retake.documentId} tone="warning" label="Send it again">
          The office cannot use the {retake.kind.toUpperCase()} you sent: {retake.words}
        </Notice>
      ))}

      <Columns>
        <MainColumn>
          <Panel label="Stops">
            <PanelHeader title="Stops" count={load.stops.length} />
            {load.stops.length === 0 ? (
              <EmptyState title="No stops on this load yet" />
            ) : (
              <DriverStops load={load} now={now} />
            )}
          </Panel>

          <Panel label="Papers">
            <PanelHeader title="Papers" count={papers.length} />
            {papers.map((paper) => (
              <ListRow
                key={paper.id}
                label={paper.label}
                title={
                  paper.waiting
                    ? `Sent ${clockWords(paper.sentAt, stop?.timezone ?? 'UTC')} · the office is taking it in`
                    : paper.retake === null
                      ? `Sent ${clockWords(paper.sentAt, stop?.timezone ?? 'UTC')}`
                      : `Needs sending again: ${paper.retake}`
                }
              />
            ))}
            <SendPaper
              target={{ subject: 'load', loadId: load.id, stopId: stop?.id ?? null }}
              kinds={PAPER_KINDS}
              first={likely}
              companyId={ctx.companyId}
            />
          </Panel>
        </MainColumn>

        <SideColumn>
          <Panel label="The load">
            <PanelHeader title="The load" />
            <SplitRow title="Where it is" subtitle={stopCaption(load, stop)} value={statusWords(load)} />
            <SplitRow title="First appointment" value={firstAppointment(load, now)} />
            <SplitRow
              title="Papers sent"
              subtitle={papers.some((paper) => paper.kind === 'pod') ? 'POD is in' : 'No POD yet'}
              value={String(papers.length)}
              tone={load.status === 'delivered' && !papers.some((paper) => paper.kind === 'pod') ? 'warning' : 'default'}
            />
          </Panel>
        </SideColumn>
      </Columns>
    </>
  );
}
