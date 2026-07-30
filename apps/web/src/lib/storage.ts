/**
 * The single point of `localStorage` access for the web client (E9-T4,
 * finding M4). Nothing else under `apps/web/src` should touch
 * `window.localStorage` directly, outside of test setup.
 *
 * Raw `localStorage` throws in more situations than it looks. Safari's
 * private mode denies access outright -- `getItem` itself throws, not just
 * writes -- and any `setItem` can throw `QuotaExceededError` once the
 * origin's storage is full. Both used to be unhandled crashes on boot,
 * because the session id is read during React state initialization
 * (`App.tsx`'s `useState(() => getOrCreateSessionId())`), so a throw there
 * took down the whole shell rather than degrading one feature.
 *
 * A write that the browser *rejects* is kept in an in-process fallback map.
 * That matters for more than "don't crash": `getOrCreateSessionId()` runs
 * twice per page load (initial render, then again in `bootstrap()`), so if a
 * failed write silently left nothing behind, the second call would mint a
 * *different* session id and file the turn under a session the conversation
 * list cannot see. The fallback keeps the id stable for the lifetime of the
 * page; it deliberately does not survive a reload.
 *
 * The fallback holds *only* values whose durable write failed -- it is not a
 * shadow copy of everything. A successful write clears any stale fallback
 * entry for that key. This is deliberate: if the user clears site data
 * mid-conversation, that value is gone immediately rather than being
 * resurrected from memory, which both respects an explicit user action and
 * keeps test isolation honest (`localStorage.clear()` really does clear).
 * The user-visible consequence of that choice is documented in README,
 * "Conversation and state".
 *
 * This wrapper handles availability, not value validity. Deciding whether a
 * stored string is *meaningful* stays with each caller, which is the only
 * layer that knows the expected shape: `isTheme()` in `theme-provider.tsx`,
 * `JSON.parse` in `use-shortlist.ts`, and checking a stored conversation id
 * against the list the API actually returned in `App.tsx`'s `bootstrap()`.
 */

const failedWriteFallback = new Map<string, string>();

export function readStoredValue(key: string): string | null {
  try {
    const stored = window.localStorage.getItem(key);

    if (stored !== null) {
      return stored;
    }
  } catch {
    // Access denied outright (Safari private mode). Fall through to the
    // fallback rather than propagating -- callers treat a missing value as
    // "not set yet", which is the correct degradation here.
  }

  return failedWriteFallback.get(key) ?? null;
}

export function writeStoredValue(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
    // The durable write landed, so any earlier in-memory stand-in for this
    // key is now stale.
    failedWriteFallback.delete(key);
  } catch {
    // Quota exceeded, or storage unavailable. Hold the value in-process so
    // it stays readable for the rest of this page's lifetime.
    failedWriteFallback.set(key, value);
  }
}

export function removeStoredValue(key: string): void {
  failedWriteFallback.delete(key);

  try {
    window.localStorage.removeItem(key);
  } catch {
    // Storage unavailable -- the fallback is already cleared, so the value
    // is gone either way.
  }
}
