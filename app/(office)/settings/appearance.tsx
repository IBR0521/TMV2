'use client';

import { useSyncExternalStore } from 'react';
import {
  APPEARANCE_CHOICES,
  Field,
  FormGrid,
  Panel,
  PanelHeader,
  Select,
  readAppearance,
  saveAppearance,
  subscribeAppearance,
  type Appearance,
} from '@/ui';

/**
 * Light, dark or the computer's choice. Kept in this browser, so it applies
 * at once and needs no save button; each person and each device picks its own.
 */
export function AppearanceSetting() {
  const appearance = useSyncExternalStore(subscribeAppearance, readAppearance, () => 'system' as const);

  return (
    <Panel label="Appearance">
      <PanelHeader title="Appearance" />
      <FormGrid columns={2}>
        <Field label="Colours" hint="Applies to this browser. Match my computer turns light or dark with it.">
          <Select
            name="appearance"
            value={appearance}
            onChange={(event) => saveAppearance(event.target.value as Appearance)}
          >
            {APPEARANCE_CHOICES.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </Select>
        </Field>
      </FormGrid>
    </Panel>
  );
}
