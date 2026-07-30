# Frontend redesign spec — shared source of truth

Written 2026-07-26, before any implementation, specifically so parallel agents build against
one shared spec instead of five inconsistent visions. **Every task below must follow this file,
not improvise its own direction.** If a task needs to deviate, it says so in its own report,
it does not just silently do something else.

## Why this exists

The current UI is a generic two-pane chat app: sidebar + message thread, with product results
buried as small inline card grids inside assistant chat bubbles. For a _shopping_ copilot, that
is backwards — browsing results should feel like shopping, not like reading a chat transcript.
User's own words: "the current implementation is shit and far from being something that is
relevant for the task itself."

**Decision (confirmed with user):** rebuild layout, components, and visual language from
scratch. Keep the stack (React 19, Vite, Tailwind v4, `@bzk/ui`). Structure AND visual design
both change.

## 1. Visual direction

Move off the default shadcn neutral-gray palette (`packages/ui`'s current tokens are all
`oklch(x 0 0)` — zero chroma, i.e. literally gray) to a warm, considered retail palette, while
keeping every existing **token name** so `@bzk/ui`'s components (`Button`, `Card`, `Badge`,
etc.) pick up the new look automatically with zero component-level changes.

Edit `apps/web/src/styles/globals.css` (the only place these tokens are defined) with new
`oklch()` values for `--primary`, `--accent`, `--background`, etc. Concrete direction:

- **Primary**: a warm, confident color with real chroma — think deep amber/terracotta
  (`oklch(0.62 0.19 45)` light mode primary is a reasonable anchor) rather than near-black.
  This is the color of primary CTAs ("Send", "New conversation") and active states.
- **Accent**: a cooler complementary tone for secondary emphasis (e.g. a muted teal/sage,
  `oklch(0.7 0.1 190)`) — used sparingly for badges like "Product results" or category chips,
  not primary actions.
- **Background/card**: keep near-white/near-black for light/dark (retail UIs read as clean, not
  colorful backgrounds), but warm the neutral slightly (`oklch(0.985 0.005 80)` instead of pure
  `oklch(1 0 0)`) so it doesn't read as sterile gray.
- **Destructive**: keep roughly as-is (red for errors/delete) — no reason to change a color
  users already associate with danger.
- Preserve full dark-mode parity: every token above needs both a `:root` and a `.dark` value,
  following the exact pattern already in `globals.css` (search for `.dark {`).
- Typography: keep Inter (already loaded, no reason to swap a working sans-serif for a take-home).
  Introduce one added scale step if needed for the product-stage hero/empty-state headline
  (e.g. a `text-3xl font-semibold tracking-tight` treatment), nothing more elaborate.

**Do not** touch `packages/ui`'s component files themselves (`button.tsx`, `card.tsx`, etc.) —
they consume the tokens by name already; changing token _values_ is enough. Adding a **new**
`@bzk/ui` component (e.g. `Tooltip`, `Switch`) is fine if a task genuinely needs one — copy the
shadcn pattern already used by the existing components (same import style, same `cn()` helper,
same file layout under `packages/ui/src/components/ui/`).

## 2. Layout architecture

Replace the current single-column-with-sidebar-sheet layout with a persistent **three-region
split** on desktop, collapsing to a single-column stack with a bottom sheet or tab switch on
mobile (reuse the existing `Sheet` pattern already in the codebase for the conversations list on
mobile — do not invent a new mobile paradigm).

```
┌─────────────────────────────────────────────────────────────┐
│  TopBar (session badge, theme toggle, conversations trigger) │
├───────────────┬───────────────────────┬─────────────────────┤
│  ConversationRail │      ChatRail       │    ProductStage     │
│  (collapsible,    │  (message list +   │  (product groups     │
│   existing list   │   composer,        │   from the latest    │
│   logic, restyled)│   restyled)        │   assistant widget,   │
│                   │                    │   OR an empty-state/  │
│                   │                    │   starter-prompt view │
│                   │                    │   when there's        │
│                   │                    │   nothing to show)    │
└───────────────┴───────────────────────┴─────────────────────┘
```

- **Desktop** (`lg:` and up): all three regions visible, `ConversationRail` narrow (~280px),
  `ChatRail` medium (~420px), `ProductStage` takes remaining space (this is the star of the
  layout — give it the most room).
- **Mobile**: `ConversationRail` becomes the existing `Sheet`-based drawer (unchanged pattern).
  `ChatRail` and `ProductStage` stack vertically — chat on top (compact, scrollable), product
  stage below it, OR a simple tab/segmented control to switch between "Chat" and "Results" if
  stacking both full-height doesn't work on small screens. Whichever an implementing agent finds
  cleaner is fine — this is presentation detail, not a hard requirement.
- **Empty state** (no active conversation, or a conversation with no widget yet): `ProductStage`
  shows a hero + starter prompts (see §3.5), not a blank panel.

## 3. Component contracts

New files under `apps/web/src/components/` (create this directory — it doesn't exist yet,
everything currently lives inline in `App.tsx`). Each is a **presentational component**: it
takes data and callbacks as props, and does **not** call `apps/web/src/lib/api.ts` directly or
know about session/conversation-loading mechanics. All data-fetching and state orchestration
stays in `App.tsx` (or a hook extracted from it) — these components render what they're given.
This separation is exactly what makes them buildable in parallel without touching `App.tsx`.

### 3.1 `AppShell` (`components/app-shell.tsx`)

Structural layout only. Props: three render-prop or `children` slots (`conversationRail`,
`chatRail`, `productStage`), a `topBar` slot. Owns the responsive grid/flex layout described in
§2. Does not know what's inside each slot.

### 3.2 `ProductStage` (`components/product-stage.tsx`)

Renders the product side. Props: `groups: ProductWidgetGroup[]` (from `@bzk/contracts`, the
same type the widget already uses — see `apps/web/src/App.tsx`'s current `ProductResultsWidget`
for the existing, soon-to-be-replaced rendering of this exact data), `isStreamingWidget:
boolean` (for a loading state while a tool call is in flight), and an `emptyState` slot/props
for when there's nothing to show yet (delegate to `StarterPrompts`, §3.5, when there's no
active conversation or no widget on the latest assistant message).

### 3.3 `ProductCardV2` (`components/product-card.tsx`)

Replaces the current `ProductCardView` (still in `App.tsx`). Bigger image area, price and
rating more visually prominent, brand as a small badge, a shortlist toggle affordance (heart/pin
icon button — wire to `onToggleShortlist(product)` prop, no internal state). Keep the existing
image-error fallback behavior (current component falls back to a title-only tile on image load
error — preserve that, do not regress it).

### 3.4 `ShortlistDrawer` (`components/shortlist-drawer.tsx`) + `use-shortlist.ts` hook

A lightweight "save for later" affordance — not a cart, no checkout (this catalog has no
purchase flow, do not invent one). `useShortlist()` hook: local state (array of `ProductCard`,
persisted to `localStorage` under its own key, following the existing raw-`localStorage` pattern
already used elsewhere in this codebase — do **not** wait for E9-T4's `storage.ts` wrapper,
that's unrelated, unstarted work; just match the current direct-`localStorage` style so this
doesn't block on it) returning `{ items, toggle(product), isShortlisted(id) }`. `ShortlistDrawer`
is a `Sheet`-based panel (reuse the existing `Sheet` component) listing shortlisted items with a
remove action. Trigger button lives in the `TopBar`.

### 3.5 `StarterPrompts` (`components/starter-prompts.tsx`)

Shown in `ProductStage` when there's no widget to display yet. Props: `categorySlugs: string[]`
(the real, grounded DummyJSON category list — the server already fetches this for prompt
grounding, see `packages/ai/src/orchestration/product-copilot.ts`'s `categorySlugs` and
`apps/api/src/modules/ai/ai.service.ts`'s call site; a NEW small endpoint or reuse of that same
category-list fetch is needed to get it to the client — check whether one already exists before
adding one, and if adding one, keep it to a single `GET /api/products/categories`-style route
proxying `ProductCatalogClient`'s existing `getCategoryList`, do not duplicate DummyJSON-calling
logic client-side) and `onPromptSelect(prompt: string)`. Renders a headline + a handful of
clickable chips built from real categories (e.g. "Show me {category}" for 4-6 sampled
categories) plus 1-2 hand-written generic prompts ("Something under $50", "Surprise me").
Clicking a chip calls `onPromptSelect`, which the integration step wires to populate-and-submit
the composer.

## 4. What stays, what's replaced

- **Stays as-is**: all data/state logic in `App.tsx` (session bootstrap, conversation
  CRUD, `sendChat`/streaming wiring, `FailedSend` retry logic from E3-T6, the archive/rename
  dialogs). None of that changes — this redesign is presentational and structural, not a
  rewrite of the working conversational engine.
- **Replaced**: `App.tsx`'s current inline JSX for the header, the single-column card layout,
  `ProductResultsWidget`/`ProductCardView`/`ConversationSidebar`'s _rendering_ (their data needs
  are the same, their markup is not) — these get replaced by composing the new components above
  inside `AppShell`.
- **Integration is NOT parallelized**: one person (the coordinator) wires the new components
  into `App.tsx` after they exist, since every new component's consumer is the same file.
  Building the components themselves, in isolation, against this spec, is what parallelizes.

## 5. Non-goals (do not do these — keep scope tight for a take-home)

- No checkout/cart/payment flow. No user accounts. No product detail page/route (the existing
  single-item chat flow already handles "tell me about product X").
  - No new state-management library (Redux/Zustand/etc.) — React state + the existing hooks
    pattern is enough for this app's size; introducing one here would be exactly the
    over-engineering this whole audit has been flagging elsewhere.
- No animation library — Tailwind transitions/CSS only, if any.
- No new routing library — this is (and stays) a single-page app with conversation switching
  via state, not URLs.
