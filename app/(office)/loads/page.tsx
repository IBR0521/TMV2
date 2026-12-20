import { Button, EmptyState, PageHeader, Panel, PanelHeader, SearchField, Tabs } from '@/ui';
import { daysBetween, journeyInShort, type Journey } from '@/domain/journey';
import { wallClockOf } from '@/domain/time';
import { driverOnPage, requireSection } from '@/server/guard';
import { DriverLoads } from './driver-loads';
import { getCompany } from '@/server/services/companies';
import { journeys } from '@/server/services/journey';
import { listLoads, type LoadRow } from '@/server/services/loads';
import { LoadsList, type LoadListRow } from './loads-list';
import { LoadQuickView } from './quick-view';

export const metadata = { title: 'Loads' };

/**
 * Every load, sorted into the questions people ask of them
 * (docs/platform-ui-plan.md, part 2): which need a driver, what is on the
 * road and where it is heading, what was delivered and not invoiced, what was
 * invoiced and not paid.
 *
 * Views and filters are links, not client state, so a view can be shared and
 * the back button works.
 */
type Row = LoadRow & { journey: Journey | undefined };

const stepDone = (row: Row, key: string) =>
  row.journey?.steps.find((step) => step.key === key)?.state === 'done';

const VIEWS = [
  { key: 'all', label: 'All', matches: () => true },
  {
    key: 'driver',
    label: 'Needs a driver',
    // Booked loads only: a draft is booked first, and Dispatch does not list
    // it either, so the two screens agree on how many need a driver.
    matches: (row: Row) => row.driverId === null && row.status === 'booked',
  },
  {
    key: 'transit',
    label: 'On the road',
    matches: (row: Row) => row.status === 'in_transit' || row.status === 'dispatched',
  },
  {
    key: 'uninvoiced',
    label: 'Not invoiced',
    matches: (row: Row) => row.status === 'delivered' && !stepDone(row, 'invoiced'),
  },
  {
    key: 'unpaid',
    label: 'Waiting on payment',
    matches: (row: Row) => stepDone(row, 'invoiced') && !stepDone(row, 'paid'),
  },
] as const;

const WHEN = [
  { key: '', label: 'Any time' },
  { key: 'today', label: 'Today' },
  { key: 'next7', label: 'Next 7 days' },
  { key: 'last7', label: 'Last 7 days' },
  { key: 'last30', label: 'Last 30 days' },
] as const;

/** Is this pickup day inside the chosen range, counted from today. */
function inRange(pickupDay: string | null, when: string, today: string): boolean {
  if (when === '') return true;
  if (pickupDay === null) return false;
  const offset = daysBetween(today, pickupDay);
  switch (when) {
    case 'today':
      return offset === 0;
    case 'next7':
      return offset >= 0 && offset <= 7;
    case 'last7':
      return offset <= 0 && offset >= -7;
    case 'last30':
      return offset <= 0 && offset >= -30;
    default:
      return true;
  }
}

export default async function LoadsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; driver?: string; customer?: string; when?: string; load?: string }>;
}) {
  const driverHere = await driverOnPage();
  if (driverHere !== null) return <DriverLoads ctx={driverHere} now={new Date()} />;

  const ctx = await requireSection('loads');
  const [loads, company] = await Promise.all([listLoads(ctx), getCompany(ctx)]);
  const progress = await journeys(ctx, loads);

  const params = await searchParams;
  const active = VIEWS.find((v) => v.key === params.view) ?? VIEWS[0];
  const driver = params.driver ?? '';
  const customer = params.customer ?? '';
  const when = WHEN.some((w) => w.key === params.when) ? params.when ?? '' : '';

  const today = (wallClockOf(new Date().toISOString(), company.timezone) ?? '').slice(0, 10);
  const pickupDay = (load: LoadRow) =>
    load.firstPickupAt === null
      ? null
      : wallClockOf(load.firstPickupAt, load.firstPickupZone ?? company.timezone)?.slice(0, 10) ?? null;

  const rows: Row[] = loads.map((load) => ({ ...load, journey: progress.get(load.id) }));
  const filtered = rows.filter(
    (row) =>
      (driver === '' || row.driverId === driver)
      && (customer === '' || row.customerId === customer)
      && inRange(pickupDay(row), when, today),
  );
  const shown = filtered.filter((row) => active.matches(row));

  // Only the drivers and customers that appear on a load are worth offering.
  const drivers = new Map<string, string>();
  const customers = new Map<string, string>();
  for (const load of loads) {
    if (load.driverId !== null && load.driverName !== null) drivers.set(load.driverId, load.driverName);
    if (load.customerId !== null && load.customerName !== null) customers.set(load.customerId, load.customerName);
  }
  const byName = (a: [string, string], b: [string, string]) => a[1].localeCompare(b[1]);

  const query = (view: string) => {
    const search = new URLSearchParams();
    if (view !== 'all') search.set('view', view);
    if (driver !== '') search.set('driver', driver);
    if (customer !== '') search.set('customer', customer);
    if (when !== '') search.set('when', when);
    const text = search.toString();
    return text === '' ? '/loads' : `/loads?${text}`;
  };

  const listRows: LoadListRow[] = shown.map(({ journey, ...row }) => ({
    ...row,
    stage: journey === undefined ? null : journeyInShort(journey),
  }));

  const empty = loads.length === 0;

  return (
    <>
      <PageHeader title="Loads" subtitle={`${loads.length} ${loads.length === 1 ? 'load' : 'loads'}`}>
        <SearchField action="/search" />
        {empty ? null : (
          <Button variant="primary" href="/loads/new">
            New load
          </Button>
        )}
      </PageHeader>

      {empty ? (
        <Panel label="Loads">
          <PanelHeader title="Loads" />
          <EmptyState
            title="No loads yet"
            hint="Type one in, or start from a rate confirmation."
            action={
              <Button variant="primary" href="/loads/new">
                New load
              </Button>
            }
          />
        </Panel>
      ) : (
        <>
          <Tabs
            items={VIEWS.map((v) => ({
              label: v.label,
              href: query(v.key),
              active: v.key === active.key,
              count: filtered.filter((row) => v.matches(row)).length,
            }))}
          />

          <LoadsList
            rows={listRows}
            title={active.label}
            onTheRoad={active.key === 'transit'}
            timezone={company.timezone}
            here={query(active.key)}
            filters={{
              view: active.key,
              driver,
              customer,
              when,
              drivers: [...drivers].sort(byName).map(([id, name]) => ({ id, name })),
              customers: [...customers].sort(byName).map(([id, name]) => ({ id, name })),
              whens: WHEN.map((w) => ({ id: w.key, name: w.label })),
            }}
          />
        </>
      )}

      <LoadQuickView ctx={ctx} loadId={params.load} closeHref={query(active.key)} />
    </>
  );
}
