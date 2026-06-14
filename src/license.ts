// Optional license gate. Validates a key against the Cloudflare Worker license
// server (see license-server/). Designed to be INERT for internal distribution:
// with no key present and enforcement OFF (the default build), it returns
// immediately with zero network overhead. Enforcement is switched on at build
// time for paid/external distribution.
//
// Build-time config (injected by scripts/build-binary.sh via `bun --define`):
//   __LICENSE_URL__      base URL of the deployed Worker (e.g. https://ppmcp-license.<acct>.workers.dev)
//   __LICENSE_ENFORCE__  "1" = refuse to start without a valid license; else warn-only
//
// Runtime key sources (first hit wins):
//   $PPMCP_LICENSE_KEY  ·  <ASSET_ROOT>/license.key  ·  ~/.premiere-mcp/license.key
//
// See docs/plans/distribution-packaging.md and license-server/README.md.

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { homedir, hostname, platform, arch } from "node:os";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { ASSET_ROOT } from "./runtime-paths.js";

declare const __LICENSE_URL__: string | undefined;
declare const __LICENSE_ENFORCE__: string | undefined;
// Secret used to HMAC-sign the local activation cache so it can't be hand-edited
// to forge a fresh `validatedAt`. Baked at build time by scripts/build-binary.sh
// (`bun --define`); a determined reverse-engineer can still recover it from the
// binary, but it stops the trivial JSON edit, which is the common bypass.
declare const __LICENSE_CACHE_SECRET__: string | undefined;

// Activate-once model (like a WordPress license key): once a key validates, the
// server is NOT contacted again on every startup. We only re-check silently at
// most once per REVALIDATE_MS (so a revoked key eventually stops working), and
// tolerate the server being unreachable for up to GRACE_MS after that.
const REVALIDATE_MS = 30 * 24 * 60 * 60 * 1000; // 30d: within this, startup never phones home
const GRACE_MS = 90 * 24 * 60 * 60 * 1000; // 90d offline tolerance after the last good check
const TIMEOUT_MS = 4000;

const CACHE_DIR = join(homedir(), ".premiere-mcp");
const CACHE_FILE = join(CACHE_DIR, "license-cache.json");

function enforce(): boolean {
  return typeof __LICENSE_ENFORCE__ !== "undefined" && __LICENSE_ENFORCE__ === "1";
}

function serverUrl(): string {
  const baked = typeof __LICENSE_URL__ !== "undefined" ? __LICENSE_URL__ : "";
  return (baked || process.env.PPMCP_LICENSE_URL || "").replace(/\/$/, "");
}

function cacheSecret(): string {
  const baked = typeof __LICENSE_CACHE_SECRET__ !== "undefined" ? __LICENSE_CACHE_SECRET__ : "";
  // Fallback keeps internal/dev builds working; distribution builds bake a real
  // secret. (Enforcement is OFF for internal builds, so cache integrity is moot.)
  return baked || "ppmcp-cache-secret-dev-default";
}

function readKeyFile(p: string): string | null {
  try {
    if (existsSync(p)) {
      const v = readFileSync(p, "utf8").trim();
      return v || null;
    }
  } catch {
    /* ignore */
  }
  return null;
}

function licenseKey(): string | null {
  return (
    (process.env.PPMCP_LICENSE_KEY || "").trim() ||
    readKeyFile(join(ASSET_ROOT, "license.key")) ||
    readKeyFile(join(CACHE_DIR, "license.key"))
  );
}

function machineId(): string {
  return createHash("sha256")
    .update(`${hostname()}|${platform()}|${arch()}`)
    .digest("hex")
    .slice(0, 16);
}

// The cache is signed over (key, validatedAt, machineId): editing any field by
// hand invalidates the HMAC, and a cache copied from another machine fails the
// machineId check. A rejected cache simply forces a fresh online validation
// (the safe fallback) rather than granting indefinite offline use.
function signCache(key: string, validatedAt: number, mid: string): string {
  return createHmac("sha256", cacheSecret()).update(`${key}|${validatedAt}|${mid}`).digest("hex");
}

function readCache(): { key: string; validatedAt: number } | null {
  try {
    if (!existsSync(CACHE_FILE)) return null;
    const raw = JSON.parse(readFileSync(CACHE_FILE, "utf8")) as {
      key?: unknown;
      validatedAt?: unknown;
      machineId?: unknown;
      sig?: unknown;
    };
    if (
      typeof raw.key !== "string" ||
      typeof raw.validatedAt !== "number" ||
      typeof raw.machineId !== "string" ||
      typeof raw.sig !== "string"
    ) {
      return null; // legacy/unsigned/garbage cache → force re-validation
    }
    const mid = machineId();
    if (raw.machineId !== mid) return null; // bound to this machine
    const expected = signCache(raw.key, raw.validatedAt, mid);
    const a = Buffer.from(raw.sig, "hex");
    const b = Buffer.from(expected, "hex");
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null; // tampered
    return { key: raw.key, validatedAt: raw.validatedAt };
  } catch {
    return null;
  }
}

function writeCache(key: string): void {
  try {
    if (!existsSync(CACHE_DIR)) mkdirSync(CACHE_DIR, { recursive: true, mode: 0o700 });
    const mid = machineId();
    const validatedAt = Date.now();
    const sig = signCache(key, validatedAt, mid);
    writeFileSync(CACHE_FILE, JSON.stringify({ key, validatedAt, machineId: mid, sig }), { mode: 0o600 });
  } catch {
    /* cache is best-effort */
  }
}

function fail(msg: string): never {
  console.error(`[premiere-pro-mcp] License error: ${msg}`);
  console.error("[premiere-pro-mcp] Set PPMCP_LICENSE_KEY or place a license.key file. Contact the vendor for a key.");
  process.exit(1);
}

function warn(msg: string): void {
  console.error(`[premiere-pro-mcp] License warning: ${msg}`);
}

/**
 * Validate the license. No-ops instantly when not enforcing and no key is set
 * (the internal-build path). Call once at startup before serving.
 */
export async function checkLicense(): Promise<void> {
  const on = enforce();
  const key = licenseKey();

  // Internal build, no key → zero overhead, proceed.
  if (!on && !key) return;

  const url = serverUrl();
  if (!url) {
    if (on) fail("no license server configured in this build");
    return; // warn-only build with no server → proceed
  }
  if (!key) {
    if (on) fail("no license key — activate once with: premiere-pro-mcp --activate <KEY>");
    warn("no license key found (running unlicensed)");
    return;
  }

  // Activate-once: a key already validated recently boots WITHOUT any network.
  const cache = readCache();
  const activated = !!cache && cache.key === key;
  if (activated && Date.now() - cache.validatedAt < REVALIDATE_MS) return;

  // First run for this key, or the periodic silent re-check → validate online.
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    const res = await fetch(`${url}/validate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key, machineId: machineId(), product: "premiere" }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(t));

    const data = (await res.json().catch(() => ({}))) as { valid?: boolean; reason?: string; plan?: string };
    if (data.valid) {
      writeCache(key);
      return;
    }
    // Server gave a definitive negative (revoked / expired / product mismatch).
    if (on) fail(`license ${data.reason || "invalid"}`);
    warn(`license ${data.reason || "invalid"} (running unlicensed)`);
  } catch {
    // Server unreachable → keep trusting a prior activation within the grace window.
    if (activated && Date.now() - cache!.validatedAt < GRACE_MS) return;
    if (on) fail("cannot reach the license server and no recent activation — run --activate while online");
    // warn-only: tolerate offline
  }
}

/**
 * One-time activation: save a customer key to ~/.premiere-mcp/license.key and
 * validate it once against the server. Invoked by `premiere-pro-mcp --activate <KEY>`.
 * The key is written FIRST (so it persists even if the server is briefly down),
 * then validated; a good check seeds the 14-day offline cache. Exits the process.
 */
export async function activateLicense(rawKey: string): Promise<never> {
  const key = (rawKey || "").trim();
  if (!key) {
    console.error("Usage: premiere-pro-mcp --activate <LICENSE-KEY>");
    process.exit(1);
  }
  const url = serverUrl();
  if (!url) {
    console.error("[premiere-pro-mcp] This build has no license server configured — activation not applicable.");
    process.exit(1);
  }

  const keyPath = join(CACHE_DIR, "license.key");
  try {
    if (!existsSync(CACHE_DIR)) mkdirSync(CACHE_DIR, { recursive: true, mode: 0o700 });
    writeFileSync(keyPath, key + "\n", { mode: 0o600 });
    console.error(`[premiere-pro-mcp] Saved key to ${keyPath}`);
  } catch (e) {
    console.error(`[premiere-pro-mcp] Could not write ${keyPath}: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }

  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    const res = await fetch(`${url}/validate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key, machineId: machineId(), product: "premiere" }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(t));
    const data = (await res.json().catch(() => ({}))) as {
      valid?: boolean; reason?: string; plan?: string; email?: string; expiresAt?: string | null;
    };
    if (data.valid) {
      writeCache(key);
      const exp = data.expiresAt ? `expires ${data.expiresAt}` : "perpetual";
      console.error(`[premiere-pro-mcp] ✓ License activated — plan=${data.plan || "?"}, ${exp}.`);
      console.error("[premiere-pro-mcp] Restart Premiere + the MCP client to use it.");
      process.exit(0);
    }
    console.error(`[premiere-pro-mcp] ✗ Key NOT valid: ${data.reason || "unknown"}. (Saved anyway; fix it in the license CMS.)`);
    process.exit(1);
  } catch {
    console.error("[premiere-pro-mcp] Could not reach the license server. Key saved; it will be validated next time the server is reachable.");
    process.exit(1);
  }
}
