import { describe, it, expect, beforeEach } from "vitest";
import {
  cacheGet,
  cacheSet,
  cacheInvalidate,
  cacheClear,
  cachePrune,
  cacheStats,
  DEFAULT_TTL_MS,
} from "../../src/lib/result-cache.js";

// B2-3 (v1.2.75): result-cache safety-model tests. The cache underpins the opt-in
// get_full_sequence_info use_cache path; these lock in TTL + invalidation behavior so the
// stale-data risk flagged in BACKLOG stays bounded.
describe("result-cache (B2-3)", () => {
  beforeEach(() => cacheClear());

  it("returns undefined on miss, stored value on hit", () => {
    expect(cacheGet("k")).toBeUndefined();
    cacheSet("k", { a: 1 }, 1000, 0);
    expect(cacheGet("k", 500)).toEqual({ a: 1 });
  });

  it("expires after TTL and evicts on expired get", () => {
    cacheSet("k", 42, 1000, 0);
    expect(cacheGet("k", 999)).toBe(42); // before expiry
    expect(cacheGet("k", 1001)).toBeUndefined(); // after expiry → miss
    // entry was evicted on the expired read
    expect(cacheStats(1001).size).toBe(0);
  });

  it("treats a non-positive TTL as a no-op (caching disabled)", () => {
    cacheSet("k", 1, 0, 0);
    cacheSet("k2", 1, -5, 0);
    expect(cacheGet("k", 0)).toBeUndefined();
    expect(cacheGet("k2", 0)).toBeUndefined();
  });

  it("invalidate drops a single key", () => {
    cacheSet("a", 1, 1000, 0);
    cacheSet("b", 2, 1000, 0);
    expect(cacheInvalidate("a")).toBe(true);
    expect(cacheGet("a", 0)).toBeUndefined();
    expect(cacheGet("b", 0)).toBe(2);
  });

  it("prune removes only expired entries", () => {
    cacheSet("fresh", 1, 1000, 0);
    cacheSet("stale", 2, 100, 0);
    const removed = cachePrune(500); // stale expired at 100, fresh expires at 1000
    expect(removed).toBe(1);
    expect(cacheGet("fresh", 500)).toBe(1);
    expect(cacheGet("stale", 500)).toBeUndefined();
  });

  it("fingerprint-keyed entries: a different fingerprint is a clean miss", () => {
    // Mirrors get_full_sequence_info key shape: tool:seqId:fingerprint:args
    const keyA = "full_seq_info:SEQ1:abc123:{}";
    const keyB = "full_seq_info:SEQ1:def456:{}"; // timeline changed → new fingerprint
    cacheSet(keyA, { clips: 5 }, DEFAULT_TTL_MS, 0);
    expect(cacheGet(keyA, 1000)).toEqual({ clips: 5 });
    expect(cacheGet(keyB, 1000)).toBeUndefined(); // structural change → not served stale
  });

  it("DEFAULT_TTL_MS is a sane bound (30s)", () => {
    expect(DEFAULT_TTL_MS).toBe(30_000);
  });
});
