import { notFound } from 'next/navigation';
import { Breadcrumb, Button, EmptyState, Notice, PageHeader, Panel, PanelHeader, TextLink } from '@/ui';
import { requireRole } from '@/server/guard';
import { getCompany } from '@/server/services/companies';
import { listCustomers } from '@/server/services/customers';
import { getRateCon } from '@/server/services/rate-con';
import { plainRefusal } from '@/domain/rate-con';
import { LoadForm } from '../load-form';
import { RateConDrop } from './rate-con-drop';
import { ReadingPoll } from './reading-poll';
import { ReviewDraft } from './review-draft';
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
  searchParams: Promise<{ document?: string }>;
}) {
  const ctx = await requireRole('loads', ['owner', 'dispatcher']);
  const { document: documentId } = await searchParams;

  const [company, customers] = await Promise.all([getCompany(ctx), listCustomers(ctx)]);
  const forForm = customers.map((customer) => ({ id: customer.id, name: customer.name }));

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
  const stalled =
    view !== null &&
    ((view.status === 'uploaded' && view.waitingSeconds > 45) ||
      (view.status === 'extracting' && view.waitingSeconds > 180));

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
          />
        </Panel>

        <ReadingPoll documentId={view.documentId} />
      </>
    );
  }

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
        subtitle="Stops and charges are added on the load itself, once it exists."
      />

      {view === null ? null : stalled ? (
        <Notice tone="warning" label="Not read yet">
          {view.status === 'uploaded'
            ? 'Nothing has started reading this document: the reader is not running right now. '
            : 'Reading this document is taking far longer than it should. '}
          Type the load in below, or{' '}
          <TextLink href={`/loads/new?document=${view.documentId}`}>check again</TextLink>.
        </Notice>
      ) : (
        <Notice tone="warning" label={view.refused === null ? 'Not read' : 'Read, but can’t be booked'}>
          {plainRefusal(view.problem) ?? 'Nothing could be read from that document.'}{' '}
          {view.refused === null
            ? 'Type the load in below; the file goes on the load.'
            : (view.refused.stops ?? []).length === 0
              ? 'What it did read is below. Type the load in; the file goes on the load.'
              : `Create the load below, and on its page the ${(view.refused.stops ?? []).length} stops it found go on in one click.`}
        </Notice>
      )}

      {/* Shown, never saved. The checks refused this reading and that stands;
          hiding it as well was the mistake, because it left somebody looking
          at an empty form wondering whether the reading had happened. */}
      {view?.refused == null ? null : <WhatItRead reading={view.refused} />}

      <Panel label="Drop a rate con">
        <PanelHeader title="Drop a rate con" />
        <RateConDrop />
      </Panel>

      <Panel label="Load">
        <PanelHeader title="Details" />
        {/* Keyed, so the reading arriving actually reaches the fields.
            This screen polls while the document is being read, which means
            the form mounts first with nothing in it — and useState takes its
            initial value once, at mount. Without the key the prefill lands
            on a component that has already decided its fields are empty, and
            nothing visible happens. */}
        <LoadForm
          key={view?.refused == null ? 'blank' : `read:${view.documentId}`}
          customers={forForm}
          prefill={
            view?.refused == null
              ? undefined
              : {
                  customerId: view.matchedCustomerId,
                  brokerRef: view.refused.brokerRef,
                  totalMiles: view.refused.totalMiles,
                }
          }
          fromDocumentId={view?.documentId}
        />
      </Panel>
    </>
  );
}
