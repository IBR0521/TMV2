'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, FormActions, FormGrid, Input, Notice, Select } from '@/ui';
import { useHydrated } from '@/client/use-hydrated';
import {
  addSettlementLine,
  approveSettlement,
  includeHeldLoad,
  openStatement,
  rebuildSettlement,
  removeSettlementLine,
  setSettlementHours,
} from '@/server/actions/settlements';

type Held = { loadId: string; loadNumber: string; words: string; wouldPayCents: number };

/**
 * Everything the office does to a draft settlement.
 *
 * The one primary button is Approve, which is the next step for the record on
 * screen. Everything else — a bonus line, the hours, including a load that
 * was held back — is ordinary, because none of them is the thing this screen
 * is for.
 */
export function SettlementActions({
  settlementId,
  status,
  canApprove,
  hourly,
  hoursWorked,
  held,
  exceptions,
  hasStatement,
}: {
  settlementId: string;
  status: 'draft' | 'approved' | 'paid' | 'void';
  canApprove: boolean;
  hourly: boolean;
  hoursWorked: number;
  held: Held[];
  exceptions: number;
  hasStatement: boolean;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  const [kind, setKind] = useState<'earning' | 'deduction' | 'reimbursement' | 'adjustment'>(
    'earning',
  );
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [hours, setHours] = useState(String(hoursWorked));

  const draft = status === 'draft';

  function run(what: () => Promise<void>) {
    setProblem(null);
    setSaid(null);
    startTransition(async () => {
      await what();
      router.refresh();
    });
  }

  return (
    <>
      {problem === null ? null : (
        <Notice tone="warning" label="Not done">
          {problem}
        </Notice>
      )}
      {said === null ? null : <Notice label="Done">{said}</Notice>}

      {!hasStatement ? null : (
        <FormActions>
          <Button
            disabled={pending || !ready}
            onClick={() => {
              // The tab is opened before the await: a browser blocks a window
              // opened after one, and the office gets nothing.
              const tab = window.open('', '_blank');

              startTransition(async () => {
                const result = await openStatement({ settlementId });

                if (!result.ok) {
                  tab?.close();
                  setProblem(result.error);
                  return;
                }

                if (tab === null) window.location.href = result.data.url;
                else tab.location.href = result.data.url;
              });
            }}
          >
            Open the statement
          </Button>
        </FormActions>
      )}

      {!draft ? null : (
        <>
          {held.map((load) => (
            <Notice key={load.loadId} tone="warning" label="Held back">
              {load.words}{' '}
              <Button
                size="sm"
                disabled={pending || !ready}
                onClick={() =>
                  run(async () => {
                    const result = await includeHeldLoad({ settlementId, loadId: load.loadId });
                    if (!result.ok) {
                      setProblem(result.error);
                      return;
                    }
                    setSaid(`Load #${load.loadNumber} is on this settlement.`);
                  })
                }
              >
                Pay it anyway
              </Button>
            </Notice>
          ))}

          {!hourly ? null : (
            <FormGrid columns={3}>
              <Field label="Hours worked" hint="This driver is paid by the hour.">
                <Input
                  value={hours}
                  inputMode="decimal"
                  aria-label="Hours worked"
                  onChange={(event) => setHours(event.target.value)}
                />
              </Field>
              <FormActions>
                <Button
                  disabled={pending || !ready}
                  onClick={() =>
                    run(async () => {
                      const result = await setSettlementHours({ settlementId, hours });
                      if (!result.ok) {
                        setProblem(result.error);
                        return;
                      }
                      setSaid('Hours saved, and the week worked out again.');
                    })
                  }
                >
                  Save hours
                </Button>
              </FormActions>
            </FormGrid>
          )}

          <FormGrid columns={3}>
            <Field label="Add a line" hint="A bonus, or something to take off.">
              <Select
                value={kind}
                aria-label="Line kind"
                onChange={(event) =>
                  setKind(event.target.value as 'earning' | 'deduction' | 'reimbursement' | 'adjustment')
                }
              >
                <option value="earning">Earning</option>
                <option value="reimbursement">Reimbursement</option>
                <option value="deduction">Deduction</option>
                <option value="adjustment">Adjustment</option>
              </Select>
            </Field>

            <Field label="What it is for">
              <Input
                value={description}
                aria-label="What it is for"
                placeholder="e.g. Safety bonus"
                onChange={(event) => setDescription(event.target.value)}
              />
            </Field>

            <Field label="Amount" hint="Dollars. A deduction comes off by itself.">
              <Input
                value={amount}
                inputMode="decimal"
                aria-label="Amount"
                placeholder="0.00"
                onChange={(event) => setAmount(event.target.value)}
              />
            </Field>
          </FormGrid>

          <FormActions>
            <Button
              disabled={pending || !ready}
              onClick={() =>
                run(async () => {
                  const result = await addSettlementLine({
                    settlementId,
                    kind,
                    description,
                    amount,
                  });

                  if (!result.ok) {
                    setProblem(result.error);
                    return;
                  }

                  setDescription('');
                  setAmount('');
                  setSaid('Line added.');
                })
              }
            >
              Add the line
            </Button>

            <Button
              disabled={pending || !ready}
              onClick={() =>
                run(async () => {
                  const result = await rebuildSettlement({ settlementId });
                  if (!result.ok) {
                    setProblem(result.error);
                    return;
                  }
                  setSaid('Worked out again from the loads as they are now.');
                })
              }
            >
              Build it again
            </Button>

            {!canApprove ? null : (
              <Button
                variant="primary"
                disabled={pending || !ready}
                onClick={() =>
                  run(async () => {
                    const result = await approveSettlement({ settlementId });
                    if (!result.ok) {
                      setProblem(result.error);
                      return;
                    }
                    setSaid('Approved. It cannot be changed now.');
                  })
                }
              >
                {exceptions > 0 ? 'Approve anyway' : 'Approve'}
              </Button>
            )}
          </FormActions>
        </>
      )}
    </>
  );
}

/** Taking a hand-added line off again, beside the line itself. */
export function RemoveLine({
  settlementId,
  lineId,
}: {
  settlementId: string;
  lineId: string;
}) {
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      size="sm"
      disabled={pending || !ready}
      onClick={() =>
        startTransition(async () => {
          await removeSettlementLine({ settlementId, lineId });
          router.refresh();
        })
      }
    >
      Remove
    </Button>
  );
}
