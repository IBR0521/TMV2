import Link from 'next/link';
import { PageHead, Prose } from '@/ui/site/pieces';
import { Clause } from '../clause';
import { LEGAL, legalIsReady } from '../legal';
import { POSITION_DAYS } from '@/domain/retention';
import { dayWords } from '@/domain/time';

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
      <PageHead tag="What we hold, and why" title="Privacy">
        Last updated {dayWords(LEGAL.updatedOn)}.
      </PageHead>

      <Prose>
        {legalIsReady() ? null : (
          <p className="draft">
            <b>Draft.</b> This notice is not finished: the company details and a legal review are
            still to come. It is published here so the wording can be read, not relied on.
          </p>
        )}

        <Clause title="Who is responsible">
          <p>
            {LEGAL.name}, an individual based in {LEGAL.basedIn}, operates TruckMates and is
            responsible for the personal data described here. Write to{' '}
            <a className="tlink" href={`mailto:${LEGAL.privacyEmail}`}>{LEGAL.privacyEmail}</a>{' '}
            about any of it.
          </p>
        </Clause>

        <Clause title="What we hold">
          <p>
            <strong>Your account:</strong> the names, email addresses and roles of the people you
            invite, and the name, address and MC or DOT number of your carrier.
          </p>
          <p>
            <strong>Your drivers:</strong> name, phone, home location, license and medical card
            expiry dates, pay rates, deductions and settlements — what a carrier already keeps to
            run a payroll.
          </p>
          <p>
            <strong>Your work:</strong> loads, stops, customers, documents you upload, invoices,
            payments, costs, fuel purchases and maintenance records.
          </p>
          <p>
            <strong>Where the truck is:</strong> if the driver allows it on their phone, the
            installed Android app records the phone&rsquo;s location while the driver has a load
            under way, as often as every 30 seconds, even when the app is closed. It stops by
            itself when the driver has no load under way, or signs out. Opening the app without a
            load can still record where the phone is at that moment. In a web browser, location is
            recorded while the driver page is open and on screen, with or without a load.
          </p>
          <p>
            The carrier&rsquo;s office uses it to see its trucks on a map and to mark arrivals and
            departures without anybody typing them. Each location is deleted after {POSITION_DAYS}{' '}
            days. The arrival and departure times stay with the load.
          </p>
          <p>
            <strong>Using the service:</strong> sign-in times, the pages an account opened and
            errors the software hit, kept so we can find faults and see who changed what.
          </p>
        </Clause>

        <Clause title="Why we hold it">
          <p>
            To run the service you have asked us to run, to take payment for it, to keep it secure
            and working, and to meet our own legal obligations. We do not sell personal data, we do
            not share it for advertising, and we do not use what you put in to train models.
          </p>
        </Clause>

        <Clause title="Who else sees it">
          <p>
            Only the companies the service runs on, each doing one job:{' '}
            <strong>Supabase</strong> and <strong>Vercel</strong> host the database and the
            application; <strong>Hetzner</strong> runs the background worker and the routing
            server; <strong>Paddle</strong> takes payment and is the merchant of record;{' '}
            <strong>Resend</strong> sends the email, including the invoices you send to brokers;{' '}
            <strong>Anthropic</strong> reads documents you upload so the fields can be filled in;{' '}
            <strong>Sentry</strong> receives error reports so faults can be fixed;{' '}
            <strong>Google</strong> delivers alerts to the Android driver app, through Firebase
            Cloud Messaging; <strong>Cloudflare</strong> forwards the email you send to our support
            address.
          </p>
          <p>
            Addresses are looked up with <strong>Photon</strong>, run by komoot, as you type them,
            and with the <strong>US Census Bureau</strong>. Map pictures come from{' '}
            <strong>OpenFreeMap</strong>, and a DOT number is looked up in the{' '}
            <strong>US Department of Transportation</strong>&rsquo;s public records. They are sent
            the address, the area of the map or the number, not your name or your company&rsquo;s.
            Photon and OpenFreeMap are asked by your browser directly, so they also see its
            internet address.
          </p>
          <p>
            That is the whole list. If it changes, this page changes with it. We may also disclose
            data where the law requires it.
          </p>
        </Clause>

        <Clause title="Documents read automatically">
          <p>
            A rate confirmation, bill of lading or receipt you upload is sent to Anthropic&rsquo;s
            API so the details can be read off it. It is processed to give you an answer and is not
            used to train their models. Nothing is sent unless you upload it, and every reading is
            yours to check before it is saved.
          </p>
        </Clause>

        <Clause title="Where it is kept, and for how long">
          <p>
            Data is held on servers in the United States and Europe. Loads, invoices, settlements
            and documents are kept for as long as your account is open, because they are your
            business records. Close your account and we keep everything for 90 days, in case you
            come back, then delete it.
          </p>
          <p>
            Financial records are voided rather than deleted while the account is open: an invoice
            that was sent has to stay on the record, marked void, or the books stop adding up.
          </p>
        </Clause>

        <Clause title="Your rights">
          <p>
            You can ask for a copy of the personal data we hold about you, ask us to correct it, or
            ask us to delete it. Some of it you can do yourself: invoices, payments, costs, driver
            pay and reports can be downloaded as files at any time, including while an account is
            read-only. For anything else, write to us.
          </p>
          <p>
            Where a driver asks about their own data, we will point them to the carrier that
            employs them, since that is who decided to hold it — and we will help that carrier
            answer.
          </p>
        </Clause>

        <Clause title="Keeping it safe">
          <p>
            Every table is separated by carrier at the database itself, not only in the
            application, so one carrier cannot read another&rsquo;s rows even if the application
            has a bug. Passwords are hashed and never visible to us. Documents are served through
            short-lived links rather than public addresses.
          </p>
          <p>
            If data is lost or exposed we will tell the carriers affected, and say plainly what
            happened.
          </p>
        </Clause>

        <Clause title="Cookies">
          <p>
            The only cookies TruckMates sets are the ones that keep you signed in and keep the
            session secure. There is no advertising, no analytics that follows you to other sites,
            and nothing to accept or decline.
          </p>
        </Clause>

        <Clause title="Changes, and getting in touch">
          <p>
            If this notice changes in a way that matters, we will email account owners. Write to{' '}
            <a className="tlink" href={`mailto:${LEGAL.privacyEmail}`}>{LEGAL.privacyEmail}</a>{' '}
            with anything at all, or read the{' '}
            <Link className="tlink" href="/terms">terms of service</Link>.
          </p>
        </Clause>
      </Prose>
    </>
  );
}
