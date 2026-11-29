import { DriverCaption, DriverCard, DriverScreen } from '@/ui';

export const metadata = { title: 'My pay' };

/**
 * D4, My pay. Settlements are phase 6, so there is nothing to show and the
 * screen says that rather than an empty list that looks like zero pay.
 */
export default function PayPage() {
  return (
    <DriverScreen title="My pay" tab="pay">
      <DriverCard label="Not ready yet">
        <div className="font-medium">Pay statements are not here yet</div>
        <DriverCaption>
          When the office starts settling pay in TruckMates, every statement will be on this
          screen with the loads it covers.
        </DriverCaption>
      </DriverCard>
    </DriverScreen>
  );
}
