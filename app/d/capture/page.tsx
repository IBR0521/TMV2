import { DriverCaption, DriverCard, DriverScreen } from '@/ui';

export const metadata = { title: 'Capture' };

/**
 * D3, Capture. The camera, several pages joined into one PDF and the resumable
 * upload are phase 4b; the tab exists now because the tab bar links to it and
 * a driver who taps it should be told, not shown a missing page.
 */
export default function CapturePage() {
  return (
    <DriverScreen title="Paperwork" tab="capture">
      <DriverCard label="Not ready yet">
        <div className="font-medium">Photos are not switched on yet</div>
        <DriverCaption>
          Send your BOL and POD to the office the way you do now. When this is ready you will be
          able to photograph them here, with no signal, and they will go up on their own.
        </DriverCaption>
      </DriverCard>
    </DriverScreen>
  );
}
