import type { ReactNode } from 'react';

export interface AppShellProps {
  topBar: ReactNode;
  conversationRail: ReactNode;
  chatRail: ReactNode;
  productStage: ReactNode;
}

/**
 * Structural layout only -- three-region split on desktop
 * (conversation rail / chat rail / product stage, product stage gets the
 * most room since it's the point of a shopping copilot), collapsing to a
 * single stacked column on mobile. `conversationRail` is desktop-only here
 * (`hidden lg:block`) -- the mobile equivalent is a Sheet-based drawer
 * composed into `topBar`'s own slot by the caller, not by this component,
 * so `AppShell` never needs to know the rail's content twice.
 *
 * Desktop is a fixed-viewport shell: the page itself never scrolls, and each
 * of the three columns fills the available height and scrolls its own
 * overflow. This replaced a `sticky` + `h-[calc(100vh-8rem)]` approach whose
 * magic 8rem had to track the top bar's height by hand, left both rails
 * shorter than the viewport, and still let the whole page scroll underneath
 * -- so a long product grid pushed the composer out of view. `min-h-0` is on
 * every flex/grid descendant because a flex child's default `min-height:auto`
 * refuses to shrink below its content, which silently defeats the internal
 * scroll and grows the column instead.
 *
 * Mobile deliberately keeps normal page scrolling (`min-h-screen`, no
 * overflow clamp): stacking three full-height regions in one column and
 * asking each to scroll independently is worse on a phone than simply
 * scrolling the document.
 */
export function AppShell({
  topBar,
  conversationRail,
  chatRail,
  productStage,
}: AppShellProps) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground lg:h-screen lg:min-h-0 lg:overflow-hidden">
      {topBar}

      <main className="grid w-full flex-1 gap-4 px-4 py-4 sm:px-6 lg:grid-cols-[300px_460px_minmax(0,1fr)] lg:gap-6 lg:overflow-hidden lg:px-8 lg:py-6 lg:min-h-0">
        {/* min-w-0 on every grid item: fixed/auto grid tracks don't shrink
            below their content's min-content width by default -- without
            this, a child wide enough (e.g. a button row that doesn't wrap)
            blows the track past its nominal size and bleeds into the
            neighboring column instead of being clipped/wrapped inside it. */}
        <aside className="hidden min-w-0 lg:block lg:h-full lg:min-h-0">
          {conversationRail}
        </aside>

        <section className="flex min-h-[50vh] min-w-0 flex-col gap-4 lg:h-full lg:min-h-0">
          {chatRail}
        </section>

        <section className="flex min-h-[60vh] min-w-0 flex-col gap-4 lg:h-full lg:min-h-0 lg:overflow-y-auto">
          {productStage}
        </section>
      </main>
    </div>
  );
}
