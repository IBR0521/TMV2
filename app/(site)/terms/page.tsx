import Link from 'next/link';
import { PageHead, Prose } from '@/ui/site/pieces';
import { FOUNDING_MONTHS, FOUNDING_PLACES, TRIAL_DAYS } from '@/domain/trial';
import { Clause } from '../clause';
import { LEGAL, legalIsReady } from '../legal';
import { dayWords } from '@/domain/time';

export const metadata = {
  title: 'Terms of service',
  description: 'The agreement between TruckMates and the carrier using it.',
};

/**
 * Terms of service (docs/build-plan.md, phase 8 item 10).
 *
 * Written in the same plain English as the rest of the product, and written
 * to be kept rather than to be impressive. It is a draft: a lawyer who
 * practises where the company is registered reviews it before launch, and
 * app/(site)/legal.ts holds the details still to be filled in.
 */
export default function TermsPage() {
  return (
    <>
      <PageHead tag="The agreement" title="Terms of service">
        Last updated {dayWords(LEGAL.updatedOn)}.
      </PageHead>

      <Prose>
        {legalIsReady() ? null : (
          <p className="draft">
            <b>Draft.</b> These terms are not finished: the company details and a legal review are
            still to come. They are published here so the wording can be read, not relied on.
          </p>
        )}

        <Clause title="1. Who this is between">
          <p>
            TruckMates is operated by {LEGAL.name}, an individual based in {LEGAL.basedIn}{' '}
            (&ldquo;we&rdquo;, &ldquo;us&rdquo;). These terms are between us and the business that signs up
            (&ldquo;you&rdquo;). By creating an account you accept them on behalf of that business.
          </p>
        </Clause>

        <Clause title="2. What you get">
          <p>
            Access to TruckMates for your business: dispatch, documents, invoicing, driver
            settlements, costs and reports, for as many people as you like, for as long as your
            subscription is paid.
          </p>
          <p>
            We may change how the software works. We will not remove something you depend on
            without telling you first, and we will not move a feature behind a higher price during
            a term you have already paid for.
          </p>
        </Clause>

        <Clause title="3. The free period">
          <p>
            The first {FOUNDING_PLACES} carriers to sign up (&ldquo;founding carriers&rdquo;) get{' '}
            {FOUNDING_MONTHS} months free. Every account after them gets {TRIAL_DAYS} days free. No
            card is needed and nothing is charged when the free period ends. If you do not
            subscribe, your account becomes read-only: you can still see and export everything in
            it.
          </p>
        </Clause>

        <Clause title="4. What it costs">
          <p>
            The price is shown in Settings, under Plan, before you subscribe, and nothing is
            charged until you pick a plan there. Annual plans are billed yearly in advance.
          </p>
          <p>
            Payments are taken by Paddle, who act as merchant of record and handle sales tax. We
            never see or store your card details.
          </p>
          <p>
            We may change prices with at least 30 days&rsquo; notice by email. A change never
            applies to a term you have already paid for.
          </p>
        </Clause>

        <Clause title="5. Stopping">
          <p>
            You can cancel at any time, from Settings. Your subscription runs to the end of the
            period you have paid for and is not renewed. We do not refund part of a period, and we
            do not make you ring anybody to leave.
          </p>
          <p>
            We may suspend an account that is not paid for, or that is being used to break the law
            or to harm other people. Except for unlawful use, we will tell you first and give you a
            chance to put it right.
          </p>
        </Clause>

        <Clause title="6. Your data is yours">
          <p>
            Everything you put into TruckMates — your loads, documents, invoices, drivers and
            settlements — belongs to you. We hold it to run the service for you and for no other
            purpose. We do not sell it, and we do not use it to train anybody&rsquo;s models.
          </p>
          <p>
            You can export it at any time, including while your account is read-only. If you close
            your account we keep it for 90 days in case you come back, then delete it.
          </p>
        </Clause>

        <Clause title="7. What we expect of you">
          <p>
            Keep your sign-in details to yourself and tell us if an account is being used by
            somebody who should not have it. Do not try to break into other carriers&rsquo; data,
            overload the service, or resell access to it. What you put in is yours to be
            responsible for: you have the right to hold it and to send the invoices you send.
          </p>
        </Clause>

        <Clause title="8. What the software does not do">
          <p>
            TruckMates helps you run your office. It is not an ELD, it does not record hours of
            service, and it does not file anything with any authority. Figures it works out — IFTA
            returns, driver pay, profit per load — are for you to check. You remain responsible for
            your own compliance, your own tax filings and what you pay your drivers.
          </p>
        </Clause>

        <Clause title="9. Uptime and support">
          <p>
            We aim to keep the service available and to answer support email on working days. We do
            not promise a particular uptime figure, and we will not pretend to one we have not
            measured. When something is broken we say so.
          </p>
        </Clause>

        <Clause title="10. Liability">
          <p>
            The service is provided as it is. To the extent the law allows, we are not liable for
            indirect or consequential loss, including lost profit or lost business. Where we are
            liable, our total liability in any twelve months is limited to what you paid us in
            those twelve months.
          </p>
          <p>Nothing here limits liability that cannot be limited by law.</p>
        </Clause>

        <Clause title="11. Changes to these terms">
          <p>
            We may update these terms. If a change matters to you we will email you at least 30
            days before it takes effect, and you may cancel before then if you do not accept it.
            The date at the top says when they last changed.
          </p>
        </Clause>

        <Clause title="12. Getting in touch">
          <p>
            Write to{' '}
            <a className="tlink" href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</a>. For anything about your data, see the{' '}
            <Link className="tlink" href="/privacy">privacy notice</Link>.
          </p>
        </Clause>
      </Prose>
    </>
  );
}
