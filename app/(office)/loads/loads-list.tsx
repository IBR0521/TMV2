'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Amount,
  type Column,
  DataTable,
  EmptyState,
  Field,
  FormGrid,
  Panel,
  PanelHeader,
  Select,
  type Sort,
  StatusChip,
  TextLink,
} from '@/ui';
import { loadStatusLabel } from '@/domain/load';
import { apptWords } from '@/domain/time';
import type { LoadRow } from '@/server/services/loads';

/**
 * The loads list: sorting lives here, the markup is the kit's. Views and
 * filters are links on the page, so a view can be shared and the back button
 * works; only sorting needs state.
 *
 * One line per row (docs/platform-ui-plan.md, part 2): ten loads used to fill
 * the screen because lanes and names wrapped.
 */
export type LoadListRow = LoadRow & {
  /** Where it is in the whole job, in a few words (src/domain/journey.ts). */
  stage: { text: string; warning: boolean } | null;
};

type Option = { id: string; name: string };

/** Cities, the way a lane is written on a load board; the dock's name if the address does not say. */
function lane(load: LoadRow): string {
  if (load.from === null && load.to === null) return 'No stops yet';
  return `${load.fromCity ?? load.from ?? '—'} → ${load.toCity ?? load.to ?? '—'}`;
}

/**
 * The appointment in the dock's own clock, saying whose clock when it is not
 * the office's. This used to be formatted with no zone named, which meant
 * whichever zone the server was set to — UTC in production — so a 08:00
 * appointment in Memphis read as 14:00 in the Pickup column.
 */
function pickupWords(load: LoadRow, officeZone: string): string {
  if (load.firstPickupAt === null) return '—';
  return apptWords(load.firstPickupAt, load.firstPickupZone ?? officeZone, officeZone, 'date');
}

/**
 * Before delivery the chip is the trip; after it, the money: whether it was
 * invoiced, paid, and the driver paid, in orange with the reason when late.
 */
function status(load: LoadListRow) {
  if (load.status === 'cancelled') return <StatusChip tone="warning">Cancelled</StatusChip>;
  if (load.status !== 'delivered' || load.stage === null) {
    return (
      <StatusChip tone={load.status === 'draft' ? 'idle' : 'normal'}>{loadStatusLabel(load.status)}</StatusChip>
    );
  }
  return <StatusChip tone={load.stage.warning ? 'warning' : 'idle'}>{load.stage.text}</StatusChip>;
}

function nextStopWords(load: LoadRow, officeZone: string) {
  const stop = load.nextStop;
  if (stop === null) return '—';
  const at = stop.apptStart === null ? null : apptWords(stop.apptStart, stop.zone, officeZone, 'date');
  return (
    <span className="inline-flex items-center gap-2">
      {[stop.name ?? 'Unnamed stop', at].filter(Boolean).join(' · ')}
      {stop.late ? <StatusChip tone="warning">Late</StatusChip> : null}
    </span>
  );
}

/**
 * On the road is for watching trucks: where each is heading and who is
 * driving. Customer and profit are a click away on the load.
 */
const columnsFor = (officeZone: string, onTheRoad: boolean, here: string): Column<LoadListRow>[] =>
  allColumns(officeZone, onTheRoad, here).filter(
    (column) => !onTheRoad || (column.key !== 'customer' && column.key !== 'profit'),
  );

/** The list as it is, with one load opened beside it. */
const opening = (here: string, id: string): string => `${here}${here.includes('?') ? '&' : '?'}load=${id}`;

const allColumns = (officeZone: string, onTheRoad: boolean, here: string): Column<LoadListRow>[] => [
  {
    key: 'number',
    header: 'Load',
    nowrap: true,
    // Opens beside the list, so nobody loses their place; the panel has the
    // button to the full page.
    render: (load) => (
      <TextLink href={opening(here, load.id)} scroll={false}>
        #{load.loadNumber}
      </TextLink>
    ),
  },
  { key: 'status', header: 'Status', nowrap: true, render: status },
  { key: 'lane', header: 'Lane', truncate: true, render: lane },
  { key: 'customer', header: 'Customer', sortable: true, nowrap: true, render: (load) => load.customerName ?? '—' },
  onTheRoad
    ? { key: 'next', header: 'Heading to', nowrap: true, render: (load) => nextStopWords(load, officeZone) }
    : { key: 'pickup', header: 'Pickup', sortable: true, nowrap: true, render: (load) => pickupWords(load, officeZone) },
  {
    key: 'driver',
    header: 'Driver',
    nowrap: true,
    render: (load) =>
      load.driverName === null ? (
        <span className="text-text-muted">Unassigned</span>
      ) : (
        `${load.truckUnit ?? '—'} · ${load.driverName}`
      ),
  },
  {
    key: 'rate',
    header: 'Rate',
    align: 'right',
    sortable: true,
    nowrap: true,
    render: (load) => <Amount cents={load.rateCents} decimals={false} />,
  },
  {
    key: 'profit',
    header: 'Est. profit',
    align: 'right',
    sortable: true,
    nowrap: true,
    render: (load) => <Amount cents={load.estimate.profitCents} decimals={false} />,
  },
];

/** Driver, customer and pickup date. Each change is a new URL. */
function Filters({
  view,
  driver,
  customer,
  when,
  drivers,
  customers,
  whens,
}: {
  view: string;
  driver: string;
  customer: string;
  when: string;
  drivers: Option[];
  customers: Option[];
  whens: Option[];
}) {
  const router = useRouter();

  function go(change: Partial<Record<'driver' | 'customer' | 'when', string>>) {
    const next = { driver, customer, when, ...change };
    const search = new URLSearchParams();
    if (view !== 'all') search.set('view', view);
    for (const [key, value] of Object.entries(next)) if (value !== '') search.set(key, value);
    const text = search.toString();
    router.push(text === '' ? '/loads' : `/loads?${text}`);
  }

  return (
    <FormGrid columns={3}>
      <Field label="Driver">
        <Select name="driver" value={driver} onChange={(event) => go({ driver: event.target.value })}>
          <option value="">Every driver</option>
          {drivers.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Customer">
        <Select name="customer" value={customer} onChange={(event) => go({ customer: event.target.value })}>
          <option value="">Every customer</option>
          {customers.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Pickup">
        <Select name="when" value={when} onChange={(event) => go({ when: event.target.value })}>
          {whens.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </Select>
      </Field>
    </FormGrid>
  );
}

export function LoadsList({
  rows,
  title,
  onTheRoad,
  timezone,
  filters,
  here,
}: {
  rows: LoadListRow[];
  /** This list's own address, views and filters included. */
  here: string;
  title: string;
  /** On the road shows where each truck is heading instead of the pickup. */
  onTheRoad: boolean;
  /** The carrier's own zone, so a dock in another one can be marked as such. */
  timezone: string;
  filters: Parameters<typeof Filters>[0];
}) {
  const [sort, setSort] = useState<Sort>({ key: 'pickup', direction: 'asc' });
  const columns = useMemo(() => columnsFor(timezone, onTheRoad, here), [timezone, onTheRoad, here]);

  const sorted = useMemo(() => {
    const factor = sort.direction === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      switch (sort.key) {
        case 'customer':
          return (a.customerName ?? '').localeCompare(b.customerName ?? '') * factor;
        case 'rate':
          return (a.rateCents - b.rateCents) * factor;
        case 'profit':
          return (a.estimate.profitCents - b.estimate.profitCents) * factor;
        default:
          return (a.firstPickupAt ?? '').localeCompare(b.firstPickupAt ?? '') * factor;
      }
    });
  }, [rows, sort]);

  function onSort(key: string) {
    setSort((current) =>
      current.key === key
        ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: key === 'customer' || key === 'pickup' ? 'asc' : 'desc' },
    );
  }

  return (
    <Panel label="Loads">
      <PanelHeader title={title} count={rows.length} />
      <Filters {...filters} />
      {rows.length === 0 ? (
        <EmptyState title="No loads match" hint="Change a filter above, or pick another view." />
      ) : (
        <DataTable columns={columns} rows={sorted} rowKey={(load) => load.id} sort={sort} onSort={onSort} />
      )}
    </Panel>
  );
}
