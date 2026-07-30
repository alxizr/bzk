import type { ReactNode } from 'react';

import { Badge } from '@bzk/ui';

import { ThemeToggle } from './theme-toggle.js';

export interface TopBarProps {
  sessionId: string;
  resolvedTheme: string;
  /**
   * Mobile-only conversations drawer trigger (a self-contained Sheet +
   * trigger button, built by whoever composes AppShell -- TopBar doesn't
   * need to know what's inside it, only where it goes: visible on mobile,
   * hidden once the desktop conversation rail is visible).
   */
  mobileNavSlot?: ReactNode;
  /** Extra actions rendered before the theme toggle, e.g. a shortlist trigger. */
  actions?: ReactNode;
}

/**
 * Extracted from the app's previous single-column header. Presentational
 * only -- takes sessionId/resolvedTheme as plain props, exposes slots for
 * anything that needs app-level state (conversations drawer, shortlist
 * drawer) instead of importing/knowing about them directly.
 */
export function TopBar({
  sessionId,
  resolvedTheme,
  mobileNavSlot,
  actions,
}: TopBarProps) {
  return (
    <header className="border-b border-border/80 bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="flex w-full flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
        <div className="space-y-1">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              BZK Shopping Copilot
            </h1>
            <p className="text-sm text-muted-foreground sm:text-base">
              Your AI shopping copilot for the DummyJSON catalog.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {mobileNavSlot}
          <Badge variant="secondary" className="rounded-full px-3 py-1">
            Session {sessionId.slice(0, 8)}
          </Badge>
          <Badge
            variant="outline"
            className="rounded-full px-3 py-1 capitalize"
          >
            {resolvedTheme}
          </Badge>
          {actions}
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
