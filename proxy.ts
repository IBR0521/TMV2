import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { needsAccount } from '@/nav';

/**
 * Next.js 16 calls this a proxy; it is the old middleware.
 *
 * It keeps the Supabase session fresh on every request and keeps signed-out
 * visitors out of the office app. The session cookie is the only thing it
 * touches; every authorisation decision is still made by RLS and by the action
 * wrapper's role check.
 */
export default async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(toSet) {
        for (const { name, value } of toSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  /*
   * getClaims, not getUser.
   *
   * getUser asks the Auth server whether the token is good, over the network,
   * on every single request this matcher covers — which is nearly all of them.
   * The project signs its tokens with ES256, so the signature can be checked
   * here with WebCrypto instead, against a public key fetched once per instance
   * and cached. A warm instance makes no network call at all.
   *
   * What this gives up: a token stays valid until it expires, so revoking at
   * the Auth server (an admin sign-out, a password reset) is not felt until
   * then. Removing somebody from the company still bites immediately, because
   * getSession in src/server/context.ts still reads their users row. And this
   * is a routing gate, not an authorisation decision: RLS and the action
   * wrapper's role check are what actually guard the data.
   */
  const { data: verified } = await supabase.auth.getClaims();
  const user = verified?.claims ?? null;

  const { pathname } = request.nextUrl;

  if (!user && needsAccount(pathname)) {
    const login = request.nextUrl.clone();
    login.pathname = '/login';
    login.search = `?next=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(login);
  }

  if (user && (pathname === '/login' || pathname === '/signup')) {
    // Where they were going, when that is one of ours: the driver app asks
    // for /d, and must not be handed the website's Today instead.
    const next = request.nextUrl.searchParams.get('next');
    const onward = request.nextUrl.clone();
    onward.pathname = next !== null && next.startsWith('/') && !next.startsWith('//') ? next : '/today';
    onward.search = '';
    return NextResponse.redirect(onward);
  }

  return response;
}

export const config = {
  /*
   * Not /privacy or /terms (nor robots.txt, the sitemap or the link-preview
   * picture): they need no session and keep nobody
   * out, and running this first sent every visit to the server in Sydney
   * instead of serving them ready-made from the nearest edge. The home page
   * stays covered: it sends a signed-in visitor straight to the app, and
   * needs a fresh session to know.
   */
  matcher: [
    '/((?!_next/static|_next/image|icon.svg|manifest.webmanifest|favicon.ico|robots.txt|sitemap.xml|og.png|privacy|terms).*)',
  ],
};
