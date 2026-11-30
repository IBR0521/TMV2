import { Button, TextLink, UiLink, Wordmark } from '@/ui';

/**
 * The public site: landing, pricing, terms, privacy.
 *
 * Its own layout rather than the narrow one the sign-in pages use, because a
 * page somebody reads before they trust you needs room. Same calm style as
 * the app (docs/build-plan.md, phase 8 item 10): the kit's components, the
 * kit's tokens, no decoration the app would not use.
 */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-border">
        <div className="mx-auto w-full max-w-5xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <UiLink href="/" aria-label="TruckMates">
            <Wordmark />
          </UiLink>

          <nav className="flex items-center gap-5">
            <TextLink href="/pricing">Pricing</TextLink>
            <TextLink href="/login">Sign in</TextLink>
            <Button variant="primary" href="/signup">
              Start free
            </Button>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-5 py-12 flex flex-col gap-10 flex-1">
        {children}
      </main>

      <footer className="border-t border-border mt-6">
        <div className="mx-auto w-full max-w-5xl px-5 py-6 flex flex-wrap items-center justify-between gap-4 text-13 text-text-muted">
          <div>TruckMates — dispatch, invoicing and driver pay for small US carriers.</div>
          <nav className="flex items-center gap-5">
            <TextLink href="/pricing">Pricing</TextLink>
            <TextLink href="/terms">Terms</TextLink>
            <TextLink href="/privacy">Privacy</TextLink>
          </nav>
        </div>
      </footer>
    </div>
  );
}
