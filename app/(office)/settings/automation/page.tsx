import { Breadcrumb, PageHeader, Panel, PanelHeader } from '@/ui';
import { requireSection } from '@/server/guard';
import { listRuleSettings } from '@/server/services/automation';
import { RuleModes } from './rule-modes';

export const metadata = { title: 'Automation' };

/**
 * What TruckMates does by itself (CLAUDE.md rule 4): each rule set to do the
 * step, suggest it on Today, or off. The worker reads the setting before
 * every event, so a change applies to the next thing that happens.
 *
 * Everyone in the office can read it; only the owner changes it.
 */
export default async function AutomationPage() {
  const ctx = await requireSection('settings');
  const rules = await listRuleSettings(ctx);
  const canChange = ctx.role === 'owner';

  return (
    <>
      <Breadcrumb items={[{ label: 'Settings', href: '/settings' }, { label: 'Automation' }]} />
      <PageHeader
        title="Automation"
        subtitle={
          canChange
            ? 'What TruckMates does by itself. A change applies to the next thing that happens.'
            : 'What TruckMates does by itself. Only the owner changes these.'
        }
      />

      <Panel label="Rules">
        <PanelHeader title="Rules" count={rules.length} />
        <RuleModes rules={rules} canChange={canChange} />
      </Panel>
    </>
  );
}
