import type { Metadata, Viewport } from 'next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { AppearanceScript, THEME_COLORS } from '@/ui';
import { appUrl } from '@/env';
import './globals.css';

const SHARED_TITLE = 'TruckMates — dispatch, invoicing and driver pay for small carriers';
const SHARED_WORDS =
  'Book the load off the rate con, dispatch it, get the POD from the driver\u2019s phone, invoice '
  + 'the broker and pay the driver. Built for US carriers with 5 to 50 trucks.';

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: { default: 'TruckMates', template: '%s · TruckMates' },
  description: 'Dispatch, billing and driver pay for carriers with 5 to 50 trucks.',
  applicationName: 'TruckMates',
  manifest: '/manifest.webmanifest',
  /*
   * What a link to the site shows when it is pasted into a Facebook group, a
   * text or an email: the headline and the Today screen, the same picture the
   * home page opens with (public/og.png, 1200 x 630, taken from the live page).
   */
  openGraph: {
    type: 'website',
    siteName: 'TruckMates',
    title: SHARED_TITLE,
    description: SHARED_WORDS,
    images: [{ url: '/og.png', width: 1200, height: 630, alt: 'TruckMates: the Today screen under the headline “The whole job, in one place.”' }],
  },
  twitter: { card: 'summary_large_image', title: SHARED_TITLE, description: SHARED_WORDS, images: ['/og.png'] },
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
