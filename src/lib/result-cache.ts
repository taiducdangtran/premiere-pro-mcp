/**
 * B2-3 (v1.2.75): tiny in-memory result cache for expensive READ-ONLY tool calls.
 *
 * SAFETY MODEL (this cache is opt-in and deliberately conservative — see BACKLOG B2-3
 * which flagged premature caching as a stale-data risk):
 *   1. Opt-in only — a tool caches ONLY when the caller passes `use_cache: true`.
 *      Default behavior is unchanged (no cache touched).
 *   2. Fingerprint-keyed — the caller folds a sequence STRUCTURAL fingerprint
 *      (`__getSequenceFingerprint`) into the key, so any add/move/trim/rename/ripple
 *      invalidates the entry automatically (different fingerprint ⇒ cache miss).
 *   3. TTL-bounded — every entry expires; even if a change somehow doesn't alter the
 *      fingerprint (it shouldn't), staleness is capped at the TTL (default 30s).
 *   4. Read-only — never used to cache mutating operations.
 *
 * The store lives for the MCP server process lifetime (in-memory Map, no persistence).
 * That matches MCP's stateless-per-call semantics: a server restart = a clean cache.
 */

interface CacheEntry {
  value: unknown;
  expiresAt: number;
  storedAt: number;
}

const store = new Map<string, CacheEntry>();

/** Default TTL when a caller doesn't specify one. */
export const DEFAULT_TTL_MS = 30_000;

/**
 * Look up a cached value. Returns `undefined` on miss OR expiry (and evicts on expiry).
 * `nowMs` is injectable for tests; defaults to Date.now().
 */
export function cacheGet(key: string, nowMs: number = Date.now()): unknown | undefined {
  const entry = store.get(key);
  if (!entry) return undefined;
  if (nowMs > entry.expiresAt) {
    store.delete(key);
    return undefined;
  }
  return entry.value;
}

/**
 * Store a value with a TTL (ms). A non-positive TTL is a no-op (caching disabled for
 * that call). `nowMs` is injectable for tests.
 */
export function cacheSet(key: string, value: unknown, ttlMs: number = DEFAULT_TTL_MS, nowMs: number = Date.now()): void {
  if (!(ttlMs > 0)) return;
  store.set(key, { value, expiresAt: nowMs + ttlMs, storedAt: nowMs });
}

/** Drop a single key (e.g. after a known mutation). */
export function cacheInvalidate(key: string): boolean {
  return store.delete(key);
}

/** Clear the entire cache. */
export function cacheClear(): void {
  store.clear();
}

/** Evict all expired entries; returns the number removed. */
export function cachePrune(nowMs: number = Date.now()): number {
  let removed = 0;
  for (const [k, e] of store) {
    if (nowMs > e.expiresAt) {
      store.delete(k);
      removed++;
    }
  }
  return removed;
}

/** Diagnostics: current live (non-expired) entry count + total slots. */
export function cacheStats(nowMs: number = Date.now()): { size: number; live: number } {
  let live = 0;
  for (const e of store.values()) if (nowMs <= e.expiresAt) live++;
  return { size: store.size, live };
}
