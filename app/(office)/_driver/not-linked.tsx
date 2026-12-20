import { EmptyState, Panel } from '@/ui';

/**
 * A driver login with no driver behind it, on the website. The same words as
 * the app's screen (app/d/not-linked.tsx): it should not happen any more, and
 * if it does it says what to do rather than showing an empty page.
 */
export function NotLinkedHere({ companyName }: { companyName: string }) {
  return (
    <Panel label="Not set up yet">
      <EmptyState
        title="Not set up yet"
        hint={`Your account is not linked to a driver at ${companyName} yet, so there are no loads to show. Ask your office to open Fleet, find you under Drivers, and send you the invite from there.`}
      />
    </Panel>
  );
}
