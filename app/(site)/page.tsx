import { redirect } from 'next/navigation';
import { getContext, getSession } from '@/server/context';
import { HomeSections } from '@/ui/site/sections';

export const metadata = {
  // absolute, because the root template would make this "X · TruckMates".
  title: {
    absolute: 'TruckMates — dispatch, invoicing and driver pay for small carriers',
  },
  description:
    'One place for the whole job: book the load, dispatch it, get the POD, invoice the broker '
    + 'and pay the driver. Built for US carriers with 5 to 50 trucks.',
};

/**
 * The landing page (docs/build-plan.md, phase 8 item 10).
 *
 * It says what the software does, what it costs and what it does not do, and
 * then gets out of the way. No testimonials nobody gave, no logos nobody
 * agreed to, no numbers that cannot be stood behind — a carrier who finds one
 * invented claim stops believing the rest of the page.
 *
 * The page itself is in src/ui/site, because it needs client-side motion and
 * this file has to stay a server component to do the redirect below.
 *
 * Signed in already: straight to the app, because the root is a signpost
 * first and a page second.
 */
export default async function LandingPage() {
  const session = await getSession();

  if (session) {
    const ctx = await getContext();
    if (!ctx) redirect('/onboarding');
    // Everybody, drivers included, lands on the website's Today. The installed
    // driver app opens its own screens at /d and never comes through here.
    redirect('/today');
  }

  return <HomeSections />;
}
