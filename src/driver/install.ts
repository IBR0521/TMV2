'use client';

import { useEffect, useState } from 'react';

/**
 * The browser's own offer to install the app.
 *
 * Chromium fires beforeinstallprompt when it thinks a site is installable,
 * and the offer can only be shown once, from a tap. Safari fires nothing at
 * all — on an iPhone it is Share, then Add to Home Screen, by hand — which is
 * why the screen explains both and shows the button only when there is one.
 */
type InstallEvent = Event & { prompt: () => Promise<void> };

export function useInstallOffer(): { offer: (() => void) | null } {
  const [event, setEvent] = useState<InstallEvent | null>(null);

  useEffect(() => {
    const caught = (fired: Event) => {
      // Keep it: the browser will not fire it again, and the driver may not
      // be looking at this screen when it does.
      fired.preventDefault();
      setEvent(fired as InstallEvent);
    };

    const installed = () => setEvent(null);

    window.addEventListener('beforeinstallprompt', caught);
    window.addEventListener('appinstalled', installed);

    return () => {
      window.removeEventListener('beforeinstallprompt', caught);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);

  if (event === null) return { offer: null };

  return {
    offer: () => {
      void event.prompt().finally(() => setEvent(null));
    },
  };
}
