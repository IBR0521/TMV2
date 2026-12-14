import { EmptyState, Panel } from '@/ui';

/**
 * Shown the moment a link in the office is clicked, while the server builds
 * the page. Without it the old page sat there unchanged until the new one
 * arrived, which on a cold start is several seconds of looking frozen. Next
 * fetches this ahead of time for every link on screen, so it appears at
 * once.
 */
export default function Loading() {
  return (
    <Panel label="Loading">
      <EmptyState title="Loading" />
    </Panel>
  );
}
