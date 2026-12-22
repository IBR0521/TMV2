'use client';

import {
  Button,
  DriverCaption,
  DriverCard,
  DriverKeyValue,
  DriverScreen,
  IconNavigate,
  InsetNote,
  Notice,
} from '@/ui';
import {
  appointmentWords,
  currentLoad,
  delivered,
  navigationHref,
  nextStop,
  stopAction,
  stopCaption,
  upcoming,
  type DriverLoad,
} from '@/domain/driver';
import { useDriver } from '@/driver/use-driver';
import { useHydrated } from '@/client/use-hydrated';

/**
 * What the driver is doing now, and what is after it.
 *
 * docs/spec/screens.md rows D1 and D2 are one screen, which is what the
 * approved mockup shows: the current stop in full, with the one button that
 * matters, and the next loads underneath. Making the stop a separate page
 * would mean a driver in a standalone app on an iPhone — where there is no
 * browser chrome and so no back button — with no way back to their list.
 *
 * One page also means the whole app is in the service worker's cache after one
 * visit, so it opens at a dock with no signal.
 */
export function LoadsScreen({
  initial,
  now,
  companyId,
}: {
  initial: DriverLoad[];
  now: string;
  companyId: string;
}) {
  const driver = useDriver(initial, companyId);
  const ready = useHydrated();

  const load = currentLoad(driver.loads);
  const stop = load === null ? null : nextStop(load);
  const action = stopAction(stop);
  const rest = upcoming(driver.loads);
  // Just delivered: still here for the paperwork (src/domain/driver.ts).

  // The clock comes from the server for the first paint and from the phone
  // afterwards, so "Today" is right either way without a hydration mismatch.
  const asOf = ready ? new Date() : new Date(now);

  // Just delivered: still here for the paperwork (src/domain/driver.ts).
  const done = delivered(driver.loads, asOf);
  const retakes = [...(load === null ? [] : [load]), ...done].flatMap((one) => one.retakes ?? []);

  return (
    <DriverScreen
      title={load === null ? 'TruckMates' : `Load #${load.loadNumber}`}
      sync={driver.sync}
      tab="loads"
    >
      {driver.canStore ? null : (
        <Notice tone="warning" label="Not saved">
          This browser will not keep anything on the phone, so taps need signal to be recorded.
          Private browsing is the usual reason.
        </Notice>
      )}

      {retakes.map((retake) => (
        <Notice key={retake.documentId} tone="warning" label="Take it again">
          {retake.words}
        </Notice>
      ))}

      {load === null && done.length > 0 ? null : load === null || stop === null ? (
        <DriverCard label={load === null ? 'No loads' : 'Load finished'}>
          <div className="font-medium">
            {load === null ? 'Nothing assigned to you' : `Load #${load.loadNumber} is finished`}
          </div>
          <DriverCaption>
            {load === null
              ? 'When dispatch puts you on a load it shows up here, with or without signal.'
              : 'Every stop on it has been done. The office takes it from here.'}
          </DriverCaption>
        </DriverCard>
      ) : (
        <>
          <DriverCaption>{stopCaption(load, stop)}</DriverCaption>

          <DriverCard label="Current stop">
            <div className="text-20 font-semibold">
              {stop.facilityName ?? 'No name on this stop'}
            </div>
            {stop.address === null ? null : (
              <div className="text-text-secondary mt-1.5">{stop.address}</div>
            )}

            <DriverKeyValue first label="Appointment" value={appointmentWords(stop, asOf)} />
            {stop.reference === null ? null : (
              <DriverKeyValue label="Reference" value={stop.reference} />
            )}
            {stop.arrivedAt === null ? null : (
              <DriverKeyValue label="You arrived" value={clockWords(stop.arrivedAt, stop.timezone)} />
            )}

            {stop.notes === null ? null : <InsetNote>{stop.notes}</InsetNote>}

            {navigationHref(stop) === null ? null : (
              <Button size="field" href={navigationHref(stop) as string} className="mt-3.5">
                <IconNavigate />
                Navigate
              </Button>
            )}
          </DriverCard>

          {action.kind === 'none' ? null : (
            <Button
              variant="primary"
              size="xl"
              disabled={!ready || driver.working}
              onClick={() => void driver.record(action.kind === 'arrive' ? 'arrived' : 'departed', load.id, stop.id)}
            >
              {action.label}
            </Button>
          )}
        </>
      )}

      {done.length === 0 ? null : (
        <>
          <DriverCaption>{done.length === 1 ? 'Delivered' : `Delivered · ${done.length}`}</DriverCaption>
          {done.map((other) => (
            <DriverCard key={other.id} label={`Delivered load ${other.loadNumber}`}>
              <div className="font-medium">Load #{other.loadNumber} is delivered</div>
              <DriverCaption>
                {other.podIn === true
                  ? 'The POD is in. Send anything else that goes with it, like the BOL or a lumper receipt.'
                  : 'Send the signed POD and the BOL so the office can bill it.'}
              </DriverCaption>
              <Button size="field" href={`/d/capture?load=${other.id}`} className="mt-3.5">
                Send paperwork
              </Button>
            </DriverCard>
          ))}
        </>
      )}

      {rest.length === 0 ? null : (
        <>
          <DriverCaption>{rest.length === 1 ? 'After this' : `After this · ${rest.length}`}</DriverCaption>
          {rest.map((other) => {
            const first = nextStop(other);
            return (
              <DriverCard key={other.id} label={`Load ${other.loadNumber}`}>
                <div className="font-medium">Load #{other.loadNumber}</div>
                <DriverCaption>
                  {first === null
                    ? 'No stops on it yet'
                    : `${first.facilityName ?? 'Next stop'} · ${appointmentWords(first, asOf)}`}
                </DriverCaption>
              </DriverCard>
            );
          })}
        </>
      )}
    </DriverScreen>
  );
}

/** A stamp the driver made, in the time at the dock they made it. */
function clockWords(instant: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(instant));
}
