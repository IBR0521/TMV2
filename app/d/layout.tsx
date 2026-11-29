import type { Metadata } from 'next';
import { RegisterServiceWorker } from '@/driver/register-sw';

/**
 * The driver app's own shell.
 *
 * It has its own manifest, because adding this to a Home Screen should open
 * the driver app and not the office — same application, different front door
 * (docs/spec/screens.md, Driver app screens).
 */
export const metadata: Metadata = {
  title: { default: 'Driver', template: '%s · TruckMates' },
  manifest: '/driver.webmanifest',
};

export default function DriverLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <RegisterServiceWorker />
    </>
  );
}
