'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ListRow, Notice, Select } from '@/ui';
import type { AutomationMode } from '@/domain/automation';
import { setRuleMode } from '@/server/actions/automation';
import type { RuleSetting } from '@/server/services/automation';

/**
 * Each rule with its choice beside it. A change saves at once, like the
 * appearance setting: there is one thing to decide per row and nothing to
 * submit together.
 */
export function RuleModes({ rules, canChange }: { rules: RuleSetting[]; canChange: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);

  function change(ruleKey: string, mode: AutomationMode) {
    setProblem(null);
    startTransition(async () => {
      const result = await setRuleMode({ ruleKey, mode });
      if (!result.ok) setProblem(result.error);
      router.refresh();
    });
  }

  return (
    <>
      {problem === null ? null : (
        <Notice tone="warning" label="Not saved">
          {problem}
        </Notice>
      )}
      {rules.map((rule) => (
        <ListRow
          key={rule.key}
          label={rule.label}
          title={<span className="font-normal text-text-secondary">{rule.description}</span>}
          action={
            <Select
              aria-label={rule.label}
              value={rule.mode}
              disabled={!canChange || pending}
              onChange={(event) => change(rule.key, event.target.value as AutomationMode)}
            >
              {rule.choices.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </Select>
          }
        />
      ))}
    </>
  );
}
