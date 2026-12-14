import {
  defaultModeFor,
  isAutomationMode,
  modeChoices,
  settableRules,
  shownMode,
  type AutomationMode,
} from '@/domain/automation';
import { ActionError } from '../errors';
import type { Ctx } from '../context';
import { fail } from '../db/errors';

/**
 * Per-company rule modes, and the phase 1 way to put something through the
 * automation pipe.
 *
 * A company only has an automation_settings row once it changes a rule; absent
 * means the rule's own default from src/domain/automation.ts.
 */
export async function modeFor(ctx: Ctx, ruleKey: string): Promise<AutomationMode> {
  const { data, error } = await ctx.db
    .from('automation_settings')
    .select('mode')
    .eq('company_id', ctx.companyId)
    .eq('rule_key', ruleKey)
    .maybeSingle();

  if (error) fail(error, 'The automation settings could not be read.');
  if (!data || !isAutomationMode(data.mode)) return defaultModeFor(ruleKey);
  return data.mode;
}

/**
 * Inserting a ping fires the trigger that writes an events row and queues the
 * worker job in the same transaction. Phase 1 only: phase 3 replaces it with
 * real load events.
 */
export async function sendTestPing(ctx: Ctx, note: string): Promise<string> {
  const { data, error } = await ctx.db
    .from('automation_test_pings')
    .insert({ company_id: ctx.companyId, note, created_by: ctx.userId })
    .select('id')
    .single();

  if (error) fail(error, 'That test event could not be recorded.');
  return data.id;
}

export type RuleSetting = {
  key: string;
  label: string;
  description: string;
  mode: AutomationMode;
  choices: { value: AutomationMode; label: string }[];
};

/** Every rule a carrier can set, with what it is set to now (its default until changed). */
export async function listRuleSettings(ctx: Ctx): Promise<RuleSetting[]> {
  const { data, error } = await ctx.db
    .from('automation_settings')
    .select('rule_key, mode')
    .eq('company_id', ctx.companyId);

  if (error) fail(error, 'The automation settings could not be read.');
  const stored = new Map(data.map((row) => [row.rule_key, row.mode] as const));

  return settableRules().map((rule) => {
    const raw = stored.get(rule.key);
    const mode = raw !== undefined && isAutomationMode(raw) ? raw : rule.defaultMode;
    return {
      key: rule.key,
      label: rule.label,
      description: rule.description,
      mode: shownMode(rule.key, mode),
      choices: modeChoices(rule.key),
    };
  });
}

/** One rule's mode, for this company. The worker reads it before every event. */
export async function setRuleMode(ctx: Ctx, ruleKey: string, mode: AutomationMode): Promise<void> {
  if (!settableRules().some((rule) => rule.key === ruleKey)) {
    throw new ActionError('There is no such rule.');
  }
  if (!modeChoices(ruleKey).some((choice) => choice.value === mode)) {
    throw new ActionError('That rule cannot be set that way.');
  }

  const { error } = await ctx.db.from('automation_settings').upsert(
    {
      company_id: ctx.companyId,
      rule_key: ruleKey,
      mode,
      updated_by: ctx.userId,
    },
    { onConflict: 'company_id,rule_key' },
  );

  if (error) fail(error, 'That setting could not be saved.');
}
