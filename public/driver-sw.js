/**
 * The driver app's service worker: it opens with no signal.
 *
 * Deliberately small. It caches the shell — the HTML of the driver screens and
 * the static files they need — and nothing else. The data lives in IndexedDB
 * where the app can reason about it, so there is no stale API response for a
 * driver to mistake for the truth.
 *
 * Three rules:
 *   * Navigations are network first. A phone with signal always gets fresh
 *     screens; a phone without gets the last ones it saw.
 *   * Static files are cache first. They never change under a given URL,
 *     because Next.js puts a hash in the name.
 *   * Anything else — api/driver/sync above all — never touches the cache. A
 *     cached sync would be a lie about what the office knows.
 */
const CACHE = 'truckmates-driver-v1';

/** The screens a driver can be standing in front of when the signal goes. */
const SHELL = ['/d', '/d/capture', '/d/pay', '/d/me'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // One at a time and forgiving: a single screen that cannot be fetched
      // must not stop the rest of the app being available offline.
      await Promise.all(
        SHELL.map(async (path) => {
          try {
            await cache.add(new Request(path, { cache: 'reload' }));
          } catch {
            /* that screen will be cached the first time it is opened */
          }
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

function isStatic(url) {
  return url.pathname.startsWith('/_next/static/') || url.pathname === '/icon.svg';
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never the data, and never the dev server's own plumbing.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/_next/webpack-hmr')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(request);
          const cache = await caches.open(CACHE);
          cache.put(request, fresh.clone());
          return fresh;
        } catch {
          const cached = await caches.match(request, { ignoreSearch: true });
          if (cached) return cached;

          // A screen this phone has never opened, with no signal to open it
          // with. The driver app is one page deep, so the list of loads is the
          // honest place to land.
          const fallback = await caches.match('/d', { ignoreSearch: true });
          if (fallback) return fallback;

          return new Response('You are offline, and this screen has not been opened before.', {
            status: 503,
            headers: { 'content-type': 'text/plain' },
          });
        }
      })(),
    );
    return;
  }

  if (isStatic(url)) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) return cached;

        const fresh = await fetch(request);
        if (fresh.ok) {
          const cache = await caches.open(CACHE);
          cache.put(request, fresh.clone());
        }
        return fresh;
      })(),
    );
    return;
  }

  // Everything else: try the network, fall back to anything we happen to have.
  event.respondWith(
    (async () => {
      try {
        return await fetch(request);
      } catch {
        const cached = await caches.match(request);
        if (cached) return cached;
        throw new Error('offline');
      }
    })(),
  );
});

/**
 * A notification arriving while the app is closed.
 *
 * The payload is what worker/push.ts sent: a title, a line of body, where to
 * go, and a tag. The tag is what makes a broker moving an appointment three
 * times leave one notification on the phone rather than three.
 */
self.addEventListener('push', (event) => {
  if (!event.data) return;

  let notice;
  try {
    notice = event.data.json();
  } catch {
    return;
  }

  event.waitUntil(
    self.registration.showNotification(notice.title ?? 'TruckMates', {
      body: notice.body ?? '',
      tag: notice.tag ?? 'truckmates',
      // Replaces the earlier one silently rather than buzzing twice for the
      // same thing.
      renotify: false,
      icon: '/icon.svg',
      badge: '/icon.svg',
      data: { href: notice.href ?? '/d' },
    }),
  );
});

/**
 * Tapping it.
 *
 * An app already open is brought forward and sent to the right screen rather
 * than opened a second time — a driver with two copies of their load list is
 * a driver who will tap the wrong one.
 */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const href = event.notification.data?.href ?? '/d';

  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });

      for (const client of open) {
        if (new URL(client.url).pathname.startsWith('/d')) {
          await client.focus();
          if ('navigate' in client) await client.navigate(href);
          return;
        }
      }

      await self.clients.openWindow(href);
    })(),
  );
});
