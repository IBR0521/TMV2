import Link from 'next/link';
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
import { PageHead, PriceTable, Prose, Row, Rows } from '@/ui/site/pieces';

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
 * whatever they look like they can pay. Every figure is computed from
 * src/domain/pricing — the landing page, this page, the trial banner and
 * Settings → Plan all read the same constants.
 */
const SIZES = [5, 8, 10, 15, 20, 30, 50];

export default function PricingPage() {
  const rows = SIZES.map((trucks) => [
    String(trucks),
    money(monthlyFor(trucks)),
    money(perTruckCents(trucks)),
    money(yearlyFor(trucks)),
  ]);

  return (
    <>
      <PageHead tag="The price" title="One price, published, per truck.">
        {money(MONTHLY_CENTS)} a month covers {INCLUDED_TRUCKS} trucks and as many people as you
        like — owner, dispatchers, accounting and every driver. Each truck after that is{' '}
        {money(EXTRA_TRUCK_CENTS)}. Pay yearly and {MONTHS_FREE_ON_ANNUAL} months are free.
      </PageHead>

      <Prose>
        <div className="actions">
          <Link className="btn btn-primary" href="/signup">
            Start free
          </Link>
          <Link className="btn btn-secondary" href="/#how">
            How it works
          </Link>
          <span className="fine">{TRIAL_DAYS} days free · No card · Nothing to cancel</span>
        </div>

        <div className="price-panel">
          <PriceTable
            caption="What a fleet costs"
            head={['Trucks', 'A month', 'A truck, a month', 'A year, paid yearly']}
            rows={rows}
          />
        </div>

        <Rows title="Included, at every size">
          <Row label="People">
            Unlimited users. Office roles see their own screens; drivers get the phone app.
          </Row>
          <Row label="The whole spine">
            Loads, dispatch board, the driver app, documents, invoicing, factoring submissions,
            payments, settlements, costs, fuel, IFTA, maintenance and reports.
          </Row>
          <Row label="Document reading">
            About {AI_READS_PER_TRUCK} documents a truck a month read automatically — rate
            confirmations, bills of lading, receipts. Past that, type it in; nothing stops working.
          </Row>
          <Row label="Storage">
            Every rate con, BOL, POD and receipt kept and attached to its load, and sent with the
            invoice as one packet.
          </Row>
          <Row label="Email">Invoices and packets sent from your own carrier name.</Row>
          <Row label="Your data">
            Spreadsheet import on the way in, CSV and QuickBooks files on the way out. It stays
            yours.
          </Row>
        </Rows>

        <Rows title="The questions people ask">
          <Row label="Which trucks count">
            Active ones. Park a truck for the winter, set it inactive, and it stops counting that
            month.
          </Row>
          <Row label="The trial">
            {TRIAL_DAYS} days, no card, and no limit on trucks while it runs — importing a fleet on
            day one should not stop halfway. At the end you pick a plan; nothing is charged by
            surprise.
          </Row>
          <Row label="If you stop paying">
            Your data stays readable and exportable. You are never locked out of your own invoices.
          </Row>
          <Row label="Who takes the money">
            Paddle, as merchant of record. They handle US sales tax; we never see a card number.
          </Row>
          <Row label="A fleet over 50">
            It will work, and the price keeps falling per truck. But the dispatch board and the
            week&rsquo;s pay are built around a fleet one person can hold in their head, and past
            fifty that stops being true.
          </Row>
        </Rows>
      </Prose>
    </>
  );
}
