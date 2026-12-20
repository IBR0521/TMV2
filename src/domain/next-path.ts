/**
 * Where to send somebody after signing in, signing up or opening an email
 * link: the path they asked for, if it is one of ours, else the fallback.
 *
 * "One of ours" means a path on this site. "//evil.example" and "/\evil.example"
 * both start with a slash and both leave the site in a browser, so they are
 * refused along with anything absolute.
 */
export function safeNext(raw: string | null | undefined, fallback: string): string {
  if (raw === null || raw === undefined) return fallback;
  if (!raw.startsWith('/')) return fallback;
  if (raw.startsWith('//') || raw.includes('\\')) return fallback;
  return raw;
}

/** An invitation link, which sign-up treats as "join", not "start a carrier". */
export function isInvitePath(path: string): boolean {
  return /^\/join\/[^/?#]+$/.test(path);
}
