import { typeVars } from '@/ui/site/fonts';
import { SiteFoot, SiteNav } from '@/ui/site/Chrome';

/**
 * The public site: landing, pricing, terms, privacy. design/SITE.md has the
 * rules. Full bleed: each section sets its own measure with `wrap`.
 */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${typeVars} tm`}>
      <SiteNav />
      <main>{children}</main>
      <SiteFoot />
    </div>
  );
}
