import { redirect } from 'next/navigation';
import { Button, ListRow, Metric, Panel, PanelHeader, SummaryStrip, TextLink } from '@/ui';
import { isOfficeRole } from '@/domain/roles';
import { INCLUDED_TRUCKS, money, MONTHLY_CENTS, priceWords } from '@/domain/pricing';
import { TRIAL_DAYS } from '@/domain/trial';
import { getContext, getSession } from '@/server/context';

export const metadata = {
  // absolute, because the root template would make this "X · TruckMates".
  title: {
    absolute: 'TruckMates — dispatch, invoicing and driver pay for small carriers',
  },
  description:
    'One place for the whole job: book the load, dispatch it, get the POD, invoice the broker '
    + 'and pay the driver. Built for US carriers with 5 to 50 trucks.',
};

/**
 * The landing page (docs/build-plan.md, phase 8 item 10).
 *
 * It says what the software does, what it costs and what it does not do, and
 * then gets out of the way. No testimonials nobody gave, no logos nobody
 * agreed to, no numbers that cannot be stood behind — a carrier who finds one
 * invented claim stops believing the rest of the page.
 *
 * Signed in already: straight to the app, because the root is a signpost
 * first and a page second.
 */
export default async function LandingPage() {
  const session = await getSession();

  if (session) {
    const ctx = await getContext();
    if (!ctx) redirect('/onboarding');
    redirect(isOfficeRole(ctx.role) ? '/today' : '/d');
  }

  return (
    <>
      <section className="flex flex-col gap-5 max-w-2xl">
        <h1 className="m-0 text-24 font-semibold">
          The whole job, in one place: load to invoice to driver pay.
        </h1>
        <p className="m-0 text-16 text-text-secondary">
          TruckMates is dispatch, billing and settlement software for US carriers with 5 to 50
          trucks. Book the load, send the driver, get the POD off their phone, invoice the broker
          and pay the driver — without a spreadsheet in the middle of it.
        </p>

        <div className="flex flex-wrap items-center gap-4">
          <Button variant="primary" href="/signup">
            Start free
          </Button>
          <TextLink href="/pricing">See the price</TextLink>
        </div>

        <div className="text-13 text-text-muted">
          {TRIAL_DAYS} days, no card. {priceWords()} after that.
        </div>
      </section>

      <SummaryStrip>
        <Metric label="Built for" value="5–50 trucks" sub="Owner, dispatcher, accounting, driver" />
        <Metric
          label="Price"
          value={`${money(MONTHLY_CENTS)} a month`}
          sub={`${INCLUDED_TRUCKS} trucks included, unlimited users`}
        />
        <Metric label="Trial" value={`${TRIAL_DAYS} days`} sub="No card, nothing to cancel" />
        <Metric label="On the phone" value="Works offline" sub="The driver app queues and syncs" />
      </SummaryStrip>

      <Panel label="What it does">
        <PanelHeader title="One run, start to finish" />
        <ListRow
          label="Book"
          title="Drop the rate confirmation in and the load fills itself — broker, stops, dates, rate. Check it and book it."
        />
        <ListRow
          label="Dispatch"
          title="A board of who is where, which truck is free, and who is closest to the pickup. One click sends it to the driver's phone."
        />
        <ListRow
          label="Deliver"
          title="The driver works offline, photographs the POD at the dock, and the load moves on by itself when the paperwork lands."
        />
        <ListRow
          label="Invoice"
          title="The invoice and the packet — rate con, BOL, POD, receipts — are ready the moment the load is delivered. Send it to the broker or the factor."
        />
        <ListRow
          label="Pay"
          title="The week closes itself: per mile, percentage or hourly, with deductions and advances, and a statement the driver can read on their phone."
        />
        <ListRow
          label="Know"
          title="Profit per load, per truck, per driver and per lane. Fuel, IFTA and what the shop costs, counted against the miles that earned it."
        />
      </Panel>

      <Panel label="What it does not do">
        <PanelHeader title="What it does not do" />
        <ListRow
          label="On purpose"
          title="No ELD and no hours of service. Keep the ELD you have; this is the office side of the business."
        />
        <ListRow
          label="On purpose"
          title="No load board. Find the freight where you find it now, then drop the rate confirmation in here."
        />
        <ListRow
          label="On purpose"
          title="No SMS and no phone system. Drivers get the load in the app; the office gets email."
        />
        <ListRow
          label="On purpose"
          title="No accounting package to keep in step. The books come out as a QuickBooks file your bookkeeper imports."
        />
        <ListRow
          label="On purpose"
          title="Nothing is filed for you. An IFTA return is worked out to the cent and left for you to check and file."
        />
      </Panel>

      <Panel label="Start">
        <PanelHeader title="Start" />
        <div className="px-5 py-6 flex flex-wrap items-center justify-between gap-4">
          <p className="m-0 text-14 text-text-secondary max-w-xl">
            Sign up, import your trucks and drivers from the spreadsheet you already have, and book
            your first load the same afternoon. Nothing to install.
          </p>
          <Button variant="primary" href="/signup">
            Start free
          </Button>
        </div>
      </Panel>
    </>
  );
}
