import { notFound } from 'next/navigation';
import { Breadcrumb, Button, EmptyState, Notice, PageHeader, Panel, PanelHeader, TextLink } from '@/ui';
import { requireRole } from '@/server/guard';
import { getCompany } from '@/server/services/companies';
import { listCustomers } from '@/server/services/customers';
import { listFacilities } from '@/server/services/facilities';
import { formFromReading, getRateCon } from '@/server/services/rate-con';
import { getWorkerStatus } from '@/server/services/worker-status';
import { plainRefusal } from '@/domain/rate-con';
import { RateConDrop } from './rate-con-drop';
import { ReadingPoll } from './reading-poll';
import { ReviewDraft } from './review-draft';
import { TypeItIn } from './type-it-in';
import { WhatItRead } from './what-it-read';

export const metadata = { title: 'New load' };

/**
 * New load (docs/spec/screens.md, row 3): "Drop a rate con for an AI draft, or
 * type it in."
 *
 * One screen, both halves. With no document it offers the drop zone and the
 * form; with ?document= it is the review step for what was read off that rate
 * con — which is the same screen because it is the same thing being made, and
 * a dispatcher who abandons the draft types the load in without going anywhere.
 */
export default async function NewLoadPage({
  searchParams,
}: {
  searchParams: Promise<{ document?: string; typed?: string }>;
}) {
  const ctx = await requireRole('loads', ['owner', 'dispatcher']);
  const { document: documentId, typed } = await searchParams;

  const [company, customers, facilities, worker] = await Promise.all([
    getCompany(ctx),
    listCustomers(ctx),
    listFacilities(ctx),
    getWorkerStatus(ctx),
  ]);
  const forForm = customers.map((customer) => ({ id: customer.id, name: customer.name }));
  const places = facilities.map((facility) => ({ id: facility.id, name: facility.name }));

  const view = documentId === undefined ? null : await getRateCon(ctx, documentId);
  if (documentId !== undefined && view === null) notFound();

  const crumbs = [{ label: 'Loads', href: '/loads' }, { label: 'New load' }];

  /*
   * Nobody is reading it. A document still waiting to be picked up after
   * 45 seconds means the reader (the worker) is not running; one being read
   * for over three minutes means it is stuck. Either way the screen used to
   * say "Reading it now" for ever. Now it says what is wrong and offers the
   * form, and Check again looks once more without throwing away anything
   * typed into the form below by refreshing on its own.
   */
  // "Type it in instead" while it is being read: nobody has to wait on the reader.
  // And with the worker known to be paused there is nothing to wait for at all.
  const waiting = view !== null && (view.status === 'uploaded' || view.status === 'extracting');
  const stalled =
    (view !== null && typed === '1') ||
    (waiting && worker.paused) ||
    (view !== null &&
    ((view.status === 'uploaded' && view.waitingSeconds > 45) ||
      (view.status === 'extracting' && view.waitingSeconds > 180)));

  // Still being read. The poll refreshes this page when the worker is done.
  if (view !== null && !stalled && (view.status === 'uploaded' || view.status === 'extracting')) {
    return (
      <>
        <Breadcrumb items={crumbs} />
        <PageHeader title="New load" subtitle="Reading the rate con" />

        <Panel label="Reading the rate con">
          <EmptyState
            title="Reading it now"
            hint="This takes a few seconds. Everything it finds is yours to check before anything is saved."
            action={<Button href={`/loads/new?document=${view.documentId}&typed=1`}>Type it in instead</Button>}
          />
        </Panel>

        <ReadingPoll documentId={view.documentId} />
      </>
    );
  }

  // A refused reading still found things: they go into the form, so only what
  // the document did not have is left to type.
  const fromReading =
    view?.refused == null || view.loadId !== null ? null : await formFromReading(ctx, view.refused);

  // Already a load: there is nothing left to confirm.
  if (view !== null && view.loadId !== null) {
    return (
      <>
        <Breadcrumb items={crumbs} />
        <PageHeader title="New load" />

        <Panel label="Already saved">
          <EmptyState
            title="That rate con is already a load"
            hint="It was confirmed, so there is nothing left to check here."
            action={
              <Button variant="primary" href={`/loads/${view.loadId}`}>
                Open the load
              </Button>
            }
          />
        </Panel>
      </>
    );
  }

  if (view !== null && view.draft !== null) {
    return (
      <>
        <Breadcrumb items={crumbs} />
        <PageHeader
          title="New load"
          subtitle="What the rate con says. Check it, fix what is marked, then save."
        />

        <ReviewDraft view={view} companyTimezone={company.timezone} />
      </>
    );
  }

  return (
    <>
      <Breadcrumb items={crumbs} />

      <PageHeader
        title="New load"
        subtitle="Type it in, every stop at once, or drop a rate con below and check what it reads."
      />

      {view === null ? null : typed === '1' && view.refused === null && view.draft === null ? (
        <Notice tone="info" label="Typing it in">
          The rate con goes on the load once it is saved. Or{' '}
          <TextLink href={`/loads/new?document=${view.documentId}`}>see what it read</TextLink>.
        </Notice>
      ) : stalled ? (
        <Notice tone="warning" label="Not read yet">
          {view.status === 'uploaded'
            ? 'Nothing has started reading this document: the reader is not running right now. '
            : worker.paused
              ? 'Reading this document stopped: the reader is not running right now. '
              : 'Reading this document is taking far longer than it should. '}
          Type the load in below, or{' '}
          <TextLink href={`/loads/new?document=${view.documentId}`}>check again</TextLink>.
        </Notice>
      ) : (
        <Notice tone="warning" label={view.refused === null ? 'Not read' : 'Read, but can’t be booked'}>
          {plainRefusal(view.problem) ?? 'Nothing could be read from that document.'}{' '}
          {view.refused === null
            ? 'Type the load in below; the file goes on the load.'
            : (fromReading?.stops ?? []).length === 0
              ? 'What it did read is below. Type the load in; the file goes on the load.'
              : `The ${(fromReading?.stops ?? []).length} stops it found are filled in below. Add what is missing, then save.`}
        </Notice>
      )}

      {/* Shown, never saved. The checks refused this reading and that stands;
          hiding it as well was the mistake, because it left somebody looking
          at an empty form wondering whether the reading had happened. */}
      {view?.refused == null ? null : (
        <WhatItRead reading={view.refused} withStops={(fromReading?.stops ?? []).length === 0} />
      )}

      <TypeItIn
        key={view?.refused == null ? 'blank' : `read:${view.documentId}`}
        customers={forForm}
        facilities={places}
        companyTimezone={company.timezone}
        prefill={
          view?.refused == null
            ? undefined
            : {
                customerId: view.matchedCustomerId,
                newCustomerName: view.matchedCustomerId === null ? view.refused.brokerName : null,
                brokerRef: view.refused.brokerRef,
                totalMiles: view.refused.totalMiles,
                rate: fromReading?.rate,
                stops: fromReading?.stops,
              }
        }
        fromDocumentId={view?.documentId}
      />

      {view === null ? (
        <Panel label="Or drop a rate con">
          <PanelHeader title="Or drop a rate con" />
          <RateConDrop />
        </Panel>
      ) : null}
    </>
  );
}
