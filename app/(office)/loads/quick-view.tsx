import {
  AmountRow,
  Button,
  SidePanel,
  SidePanelSection,
  StatusChip,
  StepTrack,
  StopItem,
} from '@/ui';
import { chargeKindLabel, loadStatusLabel } from '@/domain/load';
import { appointmentLabel, shortDay } from '@/domain/time';
import { stopWarning } from '@/domain/deadline';
import { journeyInShort } from '@/domain/journey';
import type { Ctx } from '@/server/context';
import { getLoad, type StopRow } from '@/server/services/loads';
import { journeys } from '@/server/services/journey';

/**
 * A load opened beside the list or the board it was clicked on
 * (docs/platform-ui-plan.md, part 4): enough to answer "where is it, who has
 * it, what is it worth" without leaving the page. Anything more is the full
 * load page, one button away.
 *
 * Read only. Changing a load happens on its page, where the whole record is.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function when(iso: string | null, timezone: string): string {
  if (iso === null) return 'No appointment';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: timezone,
  }).format(new Date(iso));
}

function stopState(stop: StopRow, stops: StopRow[]): 'done' | 'current' | 'upcoming' {
  if (stop.departedAt !== null) return 'done';
  if (stop.arrivedAt !== null) return 'current';
  return stops.find((other) => other.departedAt === null)?.id === stop.id ? 'current' : 'upcoming';
}

export async function LoadQuickView({
  ctx,
  loadId,
  closeHref,
}: {
  ctx: Ctx;
  loadId: string | undefined;
  closeHref: string;
}) {
  if (loadId === undefined || !UUID.test(loadId)) return null;

  const detail = await getLoad(ctx, loadId);
  if (detail === null) return null;
  const { load, stops, charges } = detail;

  const progress = await journeys(ctx, [{ id: load.id, status: load.status, createdAt: load.createdAt }]);
  const journey = progress.get(load.id);
  const stage = journey === undefined ? null : journeyInShort(journey);

  const billed = charges.filter((charge) => charge.billCustomer);

  return (
    <SidePanel
      label={`Load #${load.loadNumber}`}
      title={
        <>
          <span>#{load.loadNumber}</span>
          {/* As in the list: the trip until delivery, then the money stage,
              so an orange chip always says what is wrong. */}
          {load.status === 'delivered' && stage !== null ? (
            <StatusChip tone={stage.warning ? 'warning' : 'idle'}>{stage.text}</StatusChip>
          ) : (
            <StatusChip tone={load.status === 'cancelled' ? 'warning' : load.status === 'draft' ? 'idle' : 'normal'}>
              {loadStatusLabel(load.status)}
            </StatusChip>
          )}
        </>
      }
      subtitle={[load.customerName, load.brokerRef === null ? null : `Ref ${load.brokerRef}`]
        .filter((part): part is string => part !== null)
        .join(' · ')}
      closeHref={closeHref}
      footer={
        <Button variant="primary" href={`/loads/${load.id}`}>
          Open load
        </Button>
      }
    >
      {journey === undefined || journey.cancelled ? null : (
        <SidePanelSection title="Where it is">
          <StepTrack
            label={`Progress of load #${load.loadNumber}`}
            steps={journey.steps.map((step) => ({
              label: step.label,
              state: step.state,
              detail: step.state === 'done' ? (step.on === null ? null : shortDay(step.on)) : step.note,
            }))}
          />
        </SidePanelSection>
      )}

      <SidePanelSection title="Who has it">
        <div className="px-5 pt-1.5 pb-4">
          {load.driverName === null
            ? 'Nobody yet'
            : [load.driverName, load.truckUnit === null ? null : `Unit ${load.truckUnit}`]
                .filter((part): part is string => part !== null)
                .join(' · ')}
        </div>
      </SidePanelSection>

      <SidePanelSection title={`Stops ${stops.length}`}>
        {stops.length === 0 ? (
          <div className="px-5 pt-1.5 pb-4 text-text-secondary">No stops yet</div>
        ) : (
          stops.map((stop, index) => {
            const warning = stopWarning(load.outlook, stop, stop.timezone);
            return (
              <StopItem
                key={stop.id}
                number={index + 1}
                state={stopState(stop, stops)}
                label={`${stop.type === 'pickup' ? 'Pickup' : 'Delivery'} · ${appointmentLabel(stop.apptStart, stop.apptEnd, stop.timezone)}`}
                title={stop.facilityName ?? 'No facility'}
                detail={
                  warning === null ? (
                    (stop.city ?? undefined)
                  ) : (
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <StatusChip tone="warning">{warning}</StatusChip>
                      {stop.city}
                    </span>
                  )
                }
              />
            );
          })
        )}
      </SidePanelSection>

      <SidePanelSection title="Money">
        <div className="px-5 pt-1.5 pb-4 flex flex-col gap-2 text-13">
          {billed.map((charge) => (
            <AmountRow key={charge.id} label={charge.description ?? chargeKindLabel(charge.kind)} cents={charge.amountCents} />
          ))}
          <AmountRow label="Rate" cents={load.rateCents} total />
          {load.estimate.profitCents === null ? null : (
            <AmountRow label="Est. profit" cents={load.estimate.profitCents} />
          )}
        </div>
      </SidePanelSection>
    </SidePanel>
  );
}
