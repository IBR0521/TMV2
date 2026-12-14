import { typeVars } from '@/ui/site/fonts';
import { SiteFoot, SiteNav } from '@/ui/site/Chrome';

/**
 * The public site: landing, pricing, terms, privacy.
 *
 * Full bleed on purpose. The old layout put every page inside a max-w-5xl
 * column, which is right for a form and wrong for a page whose rhythm comes
 * from whole bands of colour running edge to edge. Each page sets its own
 * measure now, with the `wrap` container.
 */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${typeVars} tm`}>
      <div className="grain" />
      <SiteNav />
      <main>{children}</main>
      <SiteFoot />
    </div>
  );
}
