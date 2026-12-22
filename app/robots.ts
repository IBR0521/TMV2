import type { MetadataRoute } from 'next';
import { appUrl } from '@/env';

/**
 * What search engines may read: the public site. The app itself sends a
 * stranger to sign in, so there is nothing for them in it; these are the
 * paths that answer something other than that sign-in page.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/auth/', '/d/', '/design-preview'] },
    sitemap: `${appUrl()}/sitemap.xml`,
  };
}
