import { Notice, Panel, PanelHeader, TextLink } from '@/ui';
import { Clause } from '../clause';
import { LEGAL, legalIsReady } from '../legal';

export const metadata = {
  title: 'Privacy',
  description: 'What TruckMates holds, why, who else sees it, and how to get it back or deleted.',
};

/**
 * The privacy notice (docs/build-plan.md, phase 8 item 10).
 *
 * It names every company that touches a carrier's data, because "trusted
 * third parties" tells a reader nothing. The list has to be kept true: if a
 * service is added, it is added here in the same change.
 *
 * A draft until the legal review; app/(site)/legal.ts holds what is missing.
 */
export default function PrivacyPage() {
  return (
    <>
      <section className="flex flex-col gap-3 max-w-2xl">
        <h1 className="m-0 text-24 font-semibold">Privacy</h1>
        <p className="m-0 text-14 text-text-muted">Last updated {LEGAL.updatedOn}.</p>
      </section>

      {legalIsReady() ? null : (
        <Notice tone="warning" label="Draft">
          This notice is not finished: the company details and a legal review are still to come. It
          is published here so the wording can be read, not relied on.
        </Notice>
      )}

      <Panel label="Privacy notice">
        <PanelHeader title="What we hold, and why" />

        <Clause title="Who is responsible">
          <p className="m-0">
            {LEGAL.name}, registered at {LEGAL.address}, operates TruckMates and is responsible for
            the personal data described here. Write to {LEGAL.privacyEmail} about any of it.
          </p>
        </Clause>

        <Clause title="What we hold">
          <p className="m-0">
            <strong>Your account:</strong> the names, email addresses and roles of the people you
            invite, and the name, address and MC or DOT number of your carrier.
          </p>
          <p className="m-0">
            <strong>Your drivers:</strong> name, phone, home location, licence and medical card
            expiry dates, pay rates, deductions and settlements — what a carrier already keeps to
            run a payroll.
          </p>
          <p className="m-0">
            <strong>Your work:</strong> loads, stops, customers, documents you upload, invoices,
            payments, costs, fuel purchases and maintenance records.
          </p>
          <p className="m-0">
            <strong>The driver app:</strong> when a driver marks a stop arrived or departed, the
            phone records where it happened, so an arrival time can be trusted. It is recorded at
            those moments only. TruckMates does not follow a truck down the road, and there is no
            continuous tracking in it.
          </p>
          <p className="m-0">
            <strong>Using the service:</strong> sign-in times, the pages an account opened and
            errors the software hit, kept so we can find faults and see who changed what.
          </p>
        </Clause>

        <Clause title="Why we hold it">
          <p className="m-0">
            To run the service you have asked us to run, to take payment for it, to keep it secure
            and working, and to meet our own legal obligations. We do not sell personal data, we do
            not share it for advertising, and we do not use what you put in to train models.
          </p>
        </Clause>

        <Clause title="Who else sees it">
          <p className="m-0">
            Only the companies the service runs on, each doing one job:{' '}
            <strong>Supabase</strong> and <strong>Vercel</strong> host the database and the
            application; <strong>Hetzner</strong> runs the background worker and the routing
            server; <strong>Paddle</strong> takes payment and is the merchant of record;{' '}
            <strong>Resend</strong> sends the email, including the invoices you send to brokers;{' '}
            <strong>Anthropic</strong> reads documents you upload so the fields can be filled in;{' '}
            <strong>Sentry</strong> receives error reports so faults can be fixed.
          </p>
          <p className="m-0">
            That is the whole list. If it changes, this page changes with it. We may also disclose
            data where the law requires it.
          </p>
        </Clause>

        <Clause title="Documents read automatically">
          <p className="m-0">
            A rate confirmation, bill of lading or receipt you upload is sent to Anthropic&rsquo;s
            API so the details can be read off it. It is processed to give you an answer and is not
            used to train their models. Nothing is sent unless you upload it, and every reading is
            yours to check before it is saved.
          </p>
        </Clause>

        <Clause title="Where it is kept, and for how long">
          <p className="m-0">
            Data is held on servers in the United States and Europe. Loads, invoices, settlements
            and documents are kept for as long as your account is open, because they are your
            business records. Close your account and we keep everything for 90 days, in case you
            come back, then delete it.
          </p>
          <p className="m-0">
            Financial records are voided rather than deleted while the account is open: an invoice
            that was sent has to stay on the record, marked void, or the books stop adding up.
          </p>
        </Clause>

        <Clause title="Your rights">
          <p className="m-0">
            You can ask for a copy of the personal data we hold about you, ask us to correct it, or
            ask us to delete it. Most of it you can do yourself: everything in TruckMates can be
            exported from Settings at any time, including while an account is read-only.
          </p>
          <p className="m-0">
            Where a driver asks about their own data, we will point them to the carrier that
            employs them, since that is who decided to hold it — and we will help that carrier
            answer.
          </p>
        </Clause>

        <Clause title="Keeping it safe">
          <p className="m-0">
            Every table is separated by carrier at the database itself, not only in the
            application, so one carrier cannot read another&rsquo;s rows even if the application
            has a bug. Passwords are hashed and never visible to us. Documents are served through
            short-lived links rather than public addresses.
          </p>
          <p className="m-0">
            If data is lost or exposed we will tell the carriers affected, and say plainly what
            happened.
          </p>
        </Clause>

        <Clause title="Cookies">
          <p className="m-0">
            The only cookies TruckMates sets are the ones that keep you signed in and keep the
            session secure. There is no advertising, no analytics that follows you to other sites,
            and nothing to accept or decline.
          </p>
        </Clause>

        <Clause title="Changes, and getting in touch">
          <p className="m-0">
            If this notice changes in a way that matters, we will email account owners. Write to{' '}
            {LEGAL.privacyEmail} with anything at all, or read the{' '}
            <TextLink href="/terms">terms of service</TextLink>.
          </p>
        </Clause>
      </Panel>
    </>
  );
}
