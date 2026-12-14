import type { Metadata, Viewport } from 'next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { AppearanceScript, THEME_COLORS } from '@/ui';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'TruckMates', template: '%s · TruckMates' },
  description: 'Dispatch, billing and driver pay for carriers with 5 to 50 trucks.',
  applicationName: 'TruckMates',
  manifest: '/manifest.webmanifest',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: THEME_COLORS,
  colorScheme: 'dark light',
};

/**
 * Light or dark follows the person's pick in Settings, or their computer if
 * they made none (owner's decision, 14 December 2026). AppearanceScript sets
 * it before the first paint; see src/ui/appearance.tsx.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable}`}
      /**
       * Phones write on this element before React gets to it. A Samsung puts
       * --device-posture and the viewport-segment variables on <html> for
       * foldables, and extensions add their own; React then finds attributes
       * the server never sent and reports a hydration mismatch on every page
       * load. In the driver app that is a red error badge sitting over the
       * screen all day, hiding the mismatches that would matter.
       *
       * It covers this element's attributes only, not its children, so a real
       * mismatch inside the app is still reported.
       */
      suppressHydrationWarning
    >
      <head>
        <AppearanceScript />
      </head>
      <body>{children}</body>
    </html>
  );
}
