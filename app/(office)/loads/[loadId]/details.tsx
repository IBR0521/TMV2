'use client';

import { useState } from 'react';
import { Button, Cell, CellGroup, CellLabel, Panel, PanelHeader } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import { LoadForm, type LoadDraft } from '../load-form';

/**
 * What the load is: read first, changed on Edit, the way Money works.
 *
 * It used to be the whole form, open all the time, so the load page read as
 * a form somebody was halfway through rather than as a record. And because a
 * form is only for people who may change it, accounting saw no details at
 * all. Now everyone who can open the load can read them; Edit is only there
 * for the people who may use it.
 */
export function LoadDetails({
  load,
  customerName,
  customers,
  canEdit,
}: {
  load: LoadDraft;
  customerName: string | null;
  customers: { id: string; name: string }[];
  canEdit: boolean;
}) {
  const ready = useHydrated();
  const [editing, setEditing] = useState(false);

  const miles = (n: number | null): string => (n === null ? '' : n.toLocaleString('en-US'));
  const notSet = <span className="text-text-muted">Not set</span>;

  return (
    <Panel label="Details">
      <PanelHeader
        title="Details"
        action={
          !canEdit || editing ? null : (
            <Button size="sm" onClick={() => setEditing(true)} disabled={!ready}>
              Edit
            </Button>
          )
        }
      />

      {editing ? (
        // Keyed on the saved values: the form seeds its boxes once and then
        // owns them, so a load changed elsewhere (a reading filling in the
        // broker and the miles) must give it fresh ones.
        <LoadForm
          key={[load.customerId, load.brokerRef, load.totalMiles, load.emptyMiles, load.notes].join('|')}
          inPlace
          load={load}
          customers={customers}
          onDone={() => setEditing(false)}
        />
      ) : (
        <CellGroup>
          <Cell>
            <CellLabel>Customer</CellLabel>
            <div>{customerName ?? notSet}</div>
          </Cell>
          <Cell>
            <CellLabel>Broker reference</CellLabel>
            <div>{load.brokerRef ?? notSet}</div>
          </Cell>
          <Cell>
            <CellLabel>Miles</CellLabel>
            <div>
              {load.totalMiles === null ? notSet : `${miles(load.totalMiles)} loaded`}
              {load.emptyMiles === null ? null : ` · ${miles(load.emptyMiles)} empty`}
            </div>
          </Cell>
          <Cell>
            <CellLabel>Notes</CellLabel>
            <div className="whitespace-pre-line">{load.notes ?? notSet}</div>
          </Cell>
        </CellGroup>
      )}
    </Panel>
  );
}
