import {
  Amount,
  Button,
  type Column,
  DataTable,
  ListRow,
  Metric,
  Panel,
  PanelHeader,
  SummaryStrip,
  TextLink,
} from '@/ui';
import {
  AI_READS_PER_TRUCK,
  EXTRA_TRUCK_CENTS,
  INCLUDED_TRUCKS,
  money,
  MONTHLY_CENTS,
  MONTHS_FREE_ON_ANNUAL,
  monthlyFor,
  perTruckCents,
  yearlyFor,
} from '@/domain/pricing';
import { TRIAL_DAYS } from '@/domain/trial';

export const metadata = {
  title: 'Pricing',
  description:
    `${money(MONTHLY_CENTS)} a month for ${INCLUDED_TRUCKS} trucks and unlimited users, `
    + `then ${money(EXTRA_TRUCK_CENTS)} a truck. ${TRIAL_DAYS}-day trial, no card.`,
};

/**
 * The published price (docs/spec/spec.md: "self-serve signup running in under
 * an hour with a published price").
 *
 * The whole table is on the page, worked out for real fleet sizes, because a
 * carrier asked to "contact sales" assumes they are about to be charged
 * whatever they look like they can pay.
 */
type Row = { trucks: number; monthly: number; yearly: number; perTruck: number };

const SIZES = [5, 8, 10, 15, 20, 30, 50];

const COLUMNS: Column<Row>[] = [
  { key: 'trucks', header: 'Trucks', render: (row) => String(row.trucks) },
  {
    key: 'monthly',
    header: 'A month',
    align: 'right',
    render: (row) => <Amount cents={row.monthly} decimals={false} />,
  },
  {
    key: 'perTruck',
    header: 'A truck, a month',
    align: 'right',
    render: (row) => <Amount cents={row.perTruck} />,
  },
  {
    key: 'yearly',
    header: 'A year, paid yearly',
    align: 'right',
    render: (row) => <Amount cents={row.yearly} decimals={false} />,
  },
];

export default function PricingPage() {
  const rows: Row[] = SIZES.map((trucks) => ({
    trucks,
    monthly: monthlyFor(trucks),
    yearly: yearlyFor(trucks),
    perTruck: perTruckCents(trucks),
  }));

  return (
    <>
      <section className="flex flex-col gap-5 max-w-2xl">
        <h1 className="m-0 text-24 font-semibold">One price, published, per truck.</h1>
        <p className="m-0 text-16 text-text-secondary">
          {money(MONTHLY_CENTS)} a month covers {INCLUDED_TRUCKS} trucks and as many people as you
          like — owner, dispatchers, accounting and every driver. Each truck after that is{' '}
          {money(EXTRA_TRUCK_CENTS)}. Pay yearly and {MONTHS_FREE_ON_ANNUAL} months are free.
        </p>

        <div className="flex flex-wrap items-center gap-4">
          <Button variant="primary" href="/signup">
            Start free
          </Button>
          <TextLink href="/">What it does</TextLink>
        </div>
      </section>

      <SummaryStrip>
        <Metric
          label="From"
          value={`${money(MONTHLY_CENTS)} a month`}
          sub={`${INCLUDED_TRUCKS} trucks, unlimited users`}
        />
        <Metric
          label="Each truck after that"
          value={`${money(EXTRA_TRUCK_CENTS)} a month`}
          sub="Counted on active trucks only"
        />
        <Metric
          label="Paid yearly"
          value={`${MONTHS_FREE_ON_ANNUAL} months free`}
          sub="Twelve months for ten"
        />
        <Metric label="Trial" value={`${TRIAL_DAYS} days`} sub="No card, nothing to cancel" />
      </SummaryStrip>

      <Panel label="What a fleet costs">
        <PanelHeader title="What a fleet costs" />
        <DataTable columns={COLUMNS} rows={rows} rowKey={(row) => String(row.trucks)} />
      </Panel>

      <Panel label="What is included">
        <PanelHeader title="Included, at every size" />
        <ListRow
          label="People"
          title="Unlimited users. Office roles see their own screens; drivers get the phone app."
        />
        <ListRow
          label="The whole spine"
          title="Loads, dispatch board, the driver app, documents, invoicing, factoring submissions, payments, settlements, costs, fuel, IFTA, maintenance and reports."
        />
        <ListRow
          label="Document reading"
          title={`About ${AI_READS_PER_TRUCK} documents a truck a month read automatically — rate confirmations, bills of lading, receipts. Past that, type it in; nothing stops working.`}
        />
        <ListRow
          label="Storage"
          title="Every rate con, BOL, POD and receipt kept and attached to its load, and sent with the invoice as one packet."
        />
        <ListRow label="Email" title="Invoices and packets sent from your own carrier name." />
        <ListRow
          label="Your data"
          title="Spreadsheet import on the way in, CSV and QuickBooks files on the way out. It stays yours."
        />
      </Panel>

      <Panel label="Questions">
        <PanelHeader title="The questions people ask" />
        <ListRow
          label="Which trucks count"
          title="Active ones. Park a truck for the winter, set it inactive, and it stops counting that month."
        />
        <ListRow
          label="The trial"
          title={`${TRIAL_DAYS} days, no card, and no limit on trucks while it runs — importing a fleet on day one should not stop halfway. At the end you pick a plan; nothing is charged by surprise.`}
        />
        <ListRow
          label="If you stop paying"
          title="Your data stays readable and exportable. You are never locked out of your own invoices."
        />
        <ListRow
          label="Who takes the money"
          title="Paddle, as merchant of record. They handle US sales tax; we never see a card number."
        />
        <ListRow
          label="A fleet over 50"
          title="It will work, and the price keeps falling per truck. But the dispatch board and the week's pay are built around a fleet one person can hold in their head, and past fifty that stops being true."
        />
      </Panel>
    </>
  );
}
