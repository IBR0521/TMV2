import type { ReactNode } from 'react';
import { Cell, CellGroup, CellLabel, DataTable, Panel, PanelHeader } from '@/ui';
import type { DraftStop, RateConDraft } from '@/domain/rate-con';

/**
 * What the model read from a document the checks refused.
 *
 * Deliberately not a form. The checks said this reading cannot become a load,
 * and that still stands — a Save button here would undo the point of having
 * them. But the reading is real work, it was paid for, and it is usually
 * right about the parts it found. Showing it turns "the AI failed" into "the
 * AI read your document and it is not a rate confirmation", which are very
 * different sentences to read at the end of a long day.
 *
 * It is also how somebody types the load in without going back to the paper.
 */
function where(stop: DraftStop): string {
  const place = [stop.city, stop.state].filter(Boolean).join(', ');
  const parts = [stop.address, place, stop.zip].filter(Boolean);
  return parts.length === 0 ? '—' : parts.join(' · ');
}

function when(stop: DraftStop): string {
  if (stop.apptStart === null) return '—';
  const start = stop.apptStart.replace('T', ' ');
  return stop.apptEnd === null ? start : `${start} – ${stop.apptEnd.slice(11)}`;
}

export function WhatItRead({
  reading,
  footer,
}: {
  reading: RateConDraft;
  footer?: ReactNode;
}) {
  const stops = reading.stops ?? [];

  return (
    <Panel label="What was read">
      <PanelHeader title="What was read" count={stops.length} />

      {reading.brokerName === null && reading.brokerRef === null ? null : (
        <CellGroup>
          {reading.brokerName === null ? null : (
            <Cell>
              <CellLabel>Broker</CellLabel>
              {reading.brokerName}
            </Cell>
          )}
          {reading.brokerRef === null ? null : (
            <Cell>
              <CellLabel>Their reference</CellLabel>
              {reading.brokerRef}
            </Cell>
          )}
        </CellGroup>
      )}

      {stops.length === 0 ? null : (
        <DataTable
          columns={[
            { key: 'type', header: 'Stop', render: (stop: DraftStop) => stop.type },
            { key: 'name', header: 'Name', render: (stop: DraftStop) => stop.name ?? '—' },
            { key: 'where', header: 'Where', render: where },
            { key: 'when', header: 'Appointment', render: when },
          ]}
          rows={stops}
          rowKey={(stop: DraftStop) => `${stop.type}:${stop.name ?? ''}:${stop.zip ?? ''}`}
        />
      )}

      {/* Only the load page passes this. On /loads/new there is no load yet
          for stops to go on, so the panel there stays what it was: something
          to read from while typing. */}
      {footer}
    </Panel>
  );
}
