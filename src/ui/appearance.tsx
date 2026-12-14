/**
 * Light or dark. The person picks Dark, Light or Match my computer in
 * Settings; with no pick the screen follows their computer (the owner's
 * decision, 14 December 2026, replacing "dark only").
 *
 * The pick lives in this browser (localStorage), not on the server, so the
 * marketing pages stay static and nothing waits on a cookie read. To avoid a
 * flash of the wrong colours, AppearanceScript runs in <head> before the body
 * paints and sets <html data-theme>, which src/ui/theme.css keys the light
 * tokens on. It also follows the computer when it switches at sunset.
 */

export type Appearance = 'system' | 'light' | 'dark';

export const APPEARANCE_CHOICES: { value: Appearance; label: string }[] = [
  { value: 'system', label: 'Match my computer' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const KEY = 'tm-appearance';

/** The browser bar colour, one per scheme, from design/tokens.json "bg". */
export const THEME_COLORS = [
  { media: '(prefers-color-scheme: light)', color: '#eef1f5' },
  { media: '(prefers-color-scheme: dark)', color: '#05080f' },
];

/**
 * Self-contained on purpose: it is turned into a string and inlined in
 * <head>, so it can use nothing from outside its own body.
 */
function apply(key: string) {
  try {
    const root = document.documentElement;
    const light = window.matchMedia('(prefers-color-scheme: light)');
    const set = () => {
      const pick = window.localStorage.getItem(key);
      root.dataset.theme = pick === 'light' || pick === 'dark' ? pick : light.matches ? 'light' : 'dark';
    };
    set();
    light.addEventListener('change', set);
    // Another tab changed the pick.
    window.addEventListener('storage', set);
  } catch {
    // No storage (private mode, blocked): the page stays dark.
  }
}

const SCRIPT = `(${apply.toString()})(${JSON.stringify(KEY)})`;

/** Render once, inside <head> of the root layout. */
export function AppearanceScript() {
  return <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />;
}

export function readAppearance(): Appearance {
  try {
    const pick = window.localStorage.getItem(KEY);
    return pick === 'light' || pick === 'dark' ? pick : 'system';
  } catch {
    return 'system';
  }
}

export function saveAppearance(appearance: Appearance) {
  try {
    if (appearance === 'system') window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, appearance);
  } catch {
    // Nothing to save to; still switch this page.
  }
  const light = window.matchMedia('(prefers-color-scheme: light)').matches;
  document.documentElement.dataset.theme = appearance === 'system' ? (light ? 'light' : 'dark') : appearance;
  window.dispatchEvent(new Event(KEY));
}

/** For useSyncExternalStore: tells a screen the pick changed, here or in another tab. */
export function subscribeAppearance(onChange: () => void) {
  window.addEventListener(KEY, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(KEY, onChange);
    window.removeEventListener('storage', onChange);
  };
}
