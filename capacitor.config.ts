import type { CapacitorConfig } from '@capacitor/cli';

/**
 * The driver app as a real Android app.
 *
 * Why this exists: a web page may only read its position while it is visible
 * on screen — the specification says so, and no browser allows otherwise. A
 * driver's phone spends the day in a cradle with the screen off, which means
 * the web version cannot know where the truck is, cannot notice it arriving at
 * a dock, and cannot save anybody from typing that in. Wrapping the same app
 * in a native shell moves location to Android's own service, which keeps
 * running.
 *
 * It is a wrapper, not a rewrite. The screens, the offline store, the outbox
 * and the sync are the ones already in app/d — this loads them and hands them
 * capabilities a browser will not give. A driver who never installs it keeps
 * using the web version, unchanged.
 *
 * `server.url` rather than bundled files, because the driver app is served by
 * Next.js and that is where its session lives. The service worker still
 * installs inside the shell, so what worked offline before works offline here.
 */
const serverUrl = process.env.CAP_SERVER_URL ?? 'http://localhost:3000/d';

const config: CapacitorConfig = {
  appId: 'com.truckmates.driver',
  appName: 'TruckMates Driver',

  /**
   * Only reached when the app cannot load the real thing: a plain page that
   * says so. The app itself comes from server.url.
   */
  webDir: 'native/fallback',

  server: {
    url: serverUrl,
    /**
     * http://localhost is how the phone reaches a laptop over `adb reverse`
     * while this is being tried out. Chromium treats localhost as a secure
     * origin, so the service worker still registers. A real deployment sets
     * CAP_SERVER_URL to the https address and this does nothing.
     */
    cleartext: serverUrl.startsWith('http://'),
  },

  android: {
    /** The driver app is portrait, like its manifest says. */
    backgroundColor: '#05080f',
  },
};

export default config;
