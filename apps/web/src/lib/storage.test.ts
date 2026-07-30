/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  readStoredValue,
  removeStoredValue,
  writeStoredValue,
} from './storage.js';

// E5-T12 / E9-T4 (finding M4). The three cases below are the ones the
// assignment's README question asks about directly -- storage full,
// corrupted, or cleared mid-conversation -- and each must degrade visibly
// rather than crash. Every test uses a unique key so a failed-write fallback
// entry from one case cannot satisfy another.
//
// Note the spy target: jsdom implements `localStorage` as a Proxy whose `set`
// trap writes string keys into the store, so `vi.spyOn(window.localStorage,
// 'setItem')` is silently swallowed as a stored entry named "setItem" and the
// real method still runs. Spying on `Storage.prototype` is what actually
// intercepts the call.
describe('storage wrapper', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('reads back what it wrote in the normal case', () => {
    writeStoredValue('happy-path', 'value');

    expect(readStoredValue('happy-path')).toBe('value');
    expect(window.localStorage.getItem('happy-path')).toBe('value');
  });

  it('returns null for a key that was never written', () => {
    expect(readStoredValue('never-written')).toBeNull();
  });

  // Case (a): storage is full.
  it('survives a QuotaExceededError on write and still reads the value back', () => {
    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new DOMException('exceeded', 'QuotaExceededError');
      });

    expect(() => {
      writeStoredValue('quota-key', 'session-abc');
    }).not.toThrow();

    expect(setItem).toHaveBeenCalled();
    // The real store rejected it, so the in-process mirror is the only copy
    // -- but the value is still readable, which is what keeps a session id
    // stable across the two getOrCreateSessionId() calls in one page load.
    expect(readStoredValue('quota-key')).toBe('session-abc');
  });

  // Case (a), harsher variant: storage denied entirely, as in Safari private
  // mode, where even getItem throws. This is the one that used to crash the
  // shell on boot.
  it('survives storage being unavailable for both read and write', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });

    expect(() => {
      writeStoredValue('denied-key', 'theme-dark');
    }).not.toThrow();
    expect(() => readStoredValue('denied-key')).not.toThrow();
    expect(readStoredValue('denied-key')).toBe('theme-dark');
    expect(readStoredValue('denied-and-absent')).toBeNull();
  });

  // Case (b): the stored value is corrupted. The wrapper's own contract is to
  // hand the raw string back without interpreting it -- validation belongs to
  // each caller, which is the only layer that knows the expected shape. A
  // corrupted session id is therefore returned as-is and simply scopes the
  // client to a session with no conversations, rather than crashing.
  it('returns a corrupted stored value verbatim instead of throwing', () => {
    window.localStorage.setItem('corrupt-key', '{{{');

    expect(readStoredValue('corrupt-key')).toBe('{{{');
  });

  // Case (c): the user clears site data mid-conversation. A durably-written
  // value is gone immediately -- the fallback map holds only *failed* writes,
  // so it does not resurrect something the user explicitly deleted.
  it('reports a cleared key as absent instead of resurrecting it from memory', () => {
    writeStoredValue('cleared-key', 'session-xyz');
    expect(readStoredValue('cleared-key')).toBe('session-xyz');

    // Simulates the user wiping site data in devtools/browser settings,
    // bypassing the wrapper entirely.
    window.localStorage.clear();

    expect(() => readStoredValue('cleared-key')).not.toThrow();
    expect(readStoredValue('cleared-key')).toBeNull();
  });

  it('drops a stale fallback entry once a durable write succeeds', () => {
    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementationOnce(() => {
        throw new DOMException('exceeded', 'QuotaExceededError');
      });

    writeStoredValue('recovering-key', 'from-memory');
    expect(readStoredValue('recovering-key')).toBe('from-memory');

    // Storage recovers (quota freed up); the next write goes through and the
    // in-memory stand-in must not linger and shadow it.
    setItem.mockRestore();
    writeStoredValue('recovering-key', 'durable');
    expect(window.localStorage.getItem('recovering-key')).toBe('durable');

    window.localStorage.clear();
    expect(readStoredValue('recovering-key')).toBeNull();
  });

  it('clears both the real store and the fallback on an explicit remove', () => {
    writeStoredValue('remove-key', 'value');
    removeStoredValue('remove-key');

    expect(readStoredValue('remove-key')).toBeNull();
    expect(window.localStorage.getItem('remove-key')).toBeNull();
  });

  it('does not throw when removing while storage is denied', () => {
    // Storage denied outright, which is the only realistic way removeItem
    // throws -- so getItem is unavailable too, and the value reads as absent.
    // (If removeItem alone failed while reads still worked, the value would
    // legitimately still be there; the wrapper cannot delete what the browser
    // refuses to delete, and it does not pretend otherwise.)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });

    expect(() => {
      removeStoredValue('remove-denied');
    }).not.toThrow();
    expect(readStoredValue('remove-denied')).toBeNull();
  });
});
