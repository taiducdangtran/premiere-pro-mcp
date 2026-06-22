// Multi-product license CMS — Cloudflare Worker (Premiere MCP + After Effects MCP).
// Free tier (D1: 5 GB, 5M reads/day; Workers: 100k req/day), no always-on machine.
//
// Public:
//   GET  /health
//   POST /validate  { key, machineId?, product? } → { valid, plan?, product?, expiresAt?, reason? }
//
// Admin (Bearer session token from POST /admin/login):
//   GET  /admin                                   → CMS web panel (HTML)
//   GET  /admin/stats                             → dashboard counts
//   GET  /admin/list?product=&q=&status=          → licenses (filtered)
//   GET  /admin/customers?q=                      → licenses grouped by email
//   GET  /admin/devices?key=                      → devices seen for a key
//   POST /admin/issue   { email, product, plan?, days?, note? } → { ...license }
//   POST /admin/revoke  { key }                   → { ok }
//   POST /admin/unrevoke{ key }                   → { ok }
//   POST /admin/set-expiry { key, expiresAt|days } → { ok, key, expiresAt }
//        expiresAt: ISO8601/date string, or null/"" = ∞ (perpetual)
//        days: number → expiry = now + days (days<=0 → ∞); takes priority over expiresAt
//   POST /admin/update  { key, email?, product?, plan?, note?, expiresAt?|days? } → { ok, license }
//        patches any subset of mutable fields (key/issued_at immutable)
//   POST /admin/migrate                           → copy legacy KV keys into D1 (product=premiere)
//
// Storage: D1 (binding DB). Legacy KV (binding LICENSES) kept only for /admin/migrate.

import { ADMIN_HTML } from "./admin-ui.js";
import { buildSkillsPage } from "./skills-ui.js";
import * as db from "./db.js";
import type { D1Database, KV, Product } from "./db.js";
import { signSession, verifySession, timingSafeEqual } from "./auth.js";

const SESSION_TTL_MS = 7 * 86400000; // 7 days

export interface Env {
  DB: D1Database;
  LICENSES?: KV; // legacy KV, optional — only for migration
  ADMIN_USER?: string; // CMS login account — the ONLY admin credential
  ADMIN_PASS?: string;
}

// Session-signing key, derived from the account secrets (no separate ADMIN_TOKEN).
// Only someone who knows ADMIN_PASS can forge a token — and they could just log
// in anyway, so this is no weaker than the login itself. Changing the password
// invalidates all outstanding sessions, which is the desired behaviour.
function sessionSecret(env: Env): string {
  return `${env.ADMIN_USER || ""}:${env.ADMIN_PASS || ""}`;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    return (await req.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

// Admin auth = a valid login session only (from POST /admin/login). The session
// token rides in the Authorization: Bearer header. With no account configured
// (ADMIN_USER/ADMIN_PASS unset) no token can verify → admin is locked (fail-closed).
async function isAdmin(req: Request, env: Env): Promise<boolean> {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token || !env.ADMIN_USER || !env.ADMIN_PASS) return false;
  return (await verifySession(sessionSecret(env), token)) !== null;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const { pathname } = url;

    if (pathname === "/health") {
      return json({ ok: true, service: "license", store: "d1" });
    }

    if (pathname === "/skills" && req.method === "GET") {
      return new Response(buildSkillsPage(), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=3600" },
      });
    }

    // Admin web panel (static HTML; it logs in for a session token, then its
    // fetches carry that token as Authorization: Bearer).
    // Served at root "/" now; "/admin" kept as a back-compat alias. The panel's
    // own fetches use absolute /admin/* paths, so its location doesn't matter.
    if ((pathname === "/" || pathname === "/admin" || pathname === "/admin/") && req.method === "GET") {
      return new Response(ADMIN_HTML, {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      });
    }

    // ---- public: validate a key -------------------------------------------
    if (pathname === "/validate" && req.method === "POST") {
      const body = await readBody(req);
      const key = str(body.key);
      if (!key) return json({ valid: false, reason: "missing key" }, 400);
      const res = await db.validate(env.DB, {
        key,
        machineId: str(body.machineId) || undefined,
        product: str(body.product) || undefined,
        ip: req.headers.get("cf-connecting-ip") || undefined,
      });
      return json(res);
    }

    // ---- admin login (account → session token), no auth gate --------------
    if (pathname === "/admin/login" && req.method === "POST") {
      const body = await readBody(req);
      const user = str(body.user);
      const pass = str(body.pass);
      if (!env.ADMIN_USER || !env.ADMIN_PASS) {
        return json({ error: "account not configured (set ADMIN_USER/ADMIN_PASS)" }, 503);
      }
      const ok =
        timingSafeEqual(user, env.ADMIN_USER) && timingSafeEqual(pass, env.ADMIN_PASS);
      if (!ok) return json({ error: "sai tài khoản hoặc mật khẩu" }, 401);
      const token = await signSession(sessionSecret(env), user, SESSION_TTL_MS);
      return json({ ok: true, token, user, expiresInMs: SESSION_TTL_MS });
    }

    // ---- admin (valid login session required) -----------------------------
    if (pathname.startsWith("/admin/")) {
      if (!(await isAdmin(req, env))) return json({ error: "unauthorized" }, 401);

      if (pathname === "/admin/stats" && req.method === "GET") {
        return json(await db.stats(env.DB));
      }

      if (pathname === "/admin/list" && req.method === "GET") {
        const rows = await db.listLicenses(env.DB, {
          product: url.searchParams.get("product") || undefined,
          q: url.searchParams.get("q") || undefined,
          status: url.searchParams.get("status") || undefined,
        });
        return json({ count: rows.length, keys: rows });
      }

      if (pathname === "/admin/customers" && req.method === "GET") {
        const rows = await db.customers(env.DB, url.searchParams.get("q") || undefined);
        return json({ count: rows.length, customers: rows });
      }

      if (pathname === "/admin/devices" && req.method === "GET") {
        const key = url.searchParams.get("key") || "";
        if (!key) return json({ error: "key required" }, 400);
        const rows = await db.devicesForKey(env.DB, key);
        return json({ count: rows.length, devices: rows });
      }

      if (pathname === "/admin/issue" && req.method === "POST") {
        const body = await readBody(req);
        const email = str(body.email);
        if (!email) return json({ error: "email required" }, 400);
        const product = str(body.product) as Product;
        if (!db.PRODUCTS.includes(product)) {
          return json({ error: `product must be one of ${db.PRODUCTS.join(", ")}` }, 400);
        }
        const lic = await db.issue(env.DB, {
          email,
          product,
          plan: str(body.plan) || undefined,
          days: typeof body.days === "number" ? body.days : 0,
          note: str(body.note) || undefined,
        });
        return json(lic);
      }

      if (pathname === "/admin/revoke" && req.method === "POST") {
        const body = await readBody(req);
        const out = await db.setRevoked(env.DB, str(body.key), true);
        return out ? json({ ok: true, key: out.key, revoked: true }) : json({ error: "unknown key" }, 404);
      }

      if (pathname === "/admin/unrevoke" && req.method === "POST") {
        const body = await readBody(req);
        const out = await db.setRevoked(env.DB, str(body.key), false);
        return out ? json({ ok: true, key: out.key, revoked: false }) : json({ error: "unknown key" }, 404);
      }

      if (pathname === "/admin/set-expiry" && req.method === "POST") {
        const body = await readBody(req);
        const key = str(body.key);
        if (!key) return json({ error: "key required" }, 400);
        // Resolve the new expiry from several convenient inputs:
        //   days (number) → relative to now (days<=0 means ∞)
        //   expiresAt: null/"" → ∞; otherwise a parseable ISO/date string
        let expiresAt: string | null;
        if (typeof body.days === "number") {
          expiresAt = body.days > 0 ? new Date(Date.now() + body.days * 86400000).toISOString() : null;
        } else if (body.expiresAt === null || str(body.expiresAt) === "") {
          expiresAt = null;
        } else {
          const t = Date.parse(str(body.expiresAt));
          if (Number.isNaN(t)) return json({ error: "invalid expiresAt (need ISO date or null)" }, 400);
          expiresAt = new Date(t).toISOString();
        }
        const out = await db.setExpiry(env.DB, key, expiresAt);
        return out ? json({ ok: true, key: out.key, expiresAt }) : json({ error: "unknown key" }, 404);
      }

      if (pathname === "/admin/update" && req.method === "POST") {
        const body = await readBody(req);
        const key = str(body.key);
        if (!key) return json({ error: "key required" }, 400);
        const fields: {
          email?: string; product?: Product; plan?: string;
          note?: string | null; expiresAt?: string | null;
        } = {};
        if (body.email !== undefined) {
          const email = str(body.email).trim();
          if (!email) return json({ error: "email cannot be empty" }, 400);
          fields.email = email;
        }
        if (body.product !== undefined) {
          const p = str(body.product) as Product;
          if (!db.PRODUCTS.includes(p)) {
            return json({ error: `product must be one of ${db.PRODUCTS.join(", ")}` }, 400);
          }
          fields.product = p;
        }
        if (body.plan !== undefined) fields.plan = str(body.plan).trim() || "standard";
        if (body.note !== undefined) fields.note = str(body.note).trim() || null;
        // Expiry: same resolution as /admin/set-expiry (days wins over expiresAt).
        if (typeof body.days === "number") {
          fields.expiresAt = body.days > 0 ? new Date(Date.now() + body.days * 86400000).toISOString() : null;
        } else if (body.expiresAt !== undefined) {
          if (body.expiresAt === null || str(body.expiresAt) === "") {
            fields.expiresAt = null;
          } else {
            const t = Date.parse(str(body.expiresAt));
            if (Number.isNaN(t)) return json({ error: "invalid expiresAt (need ISO date or null)" }, 400);
            fields.expiresAt = new Date(t).toISOString();
          }
        }
        const out = await db.updateLicense(env.DB, key, fields);
        return out ? json({ ok: true, license: out }) : json({ error: "unknown key" }, 404);
      }

      if (pathname === "/admin/migrate" && req.method === "POST") {
        const r = await db.migrateFromKV(env.DB, env.LICENSES);
        return json({ ok: true, ...r });
      }
    }

    return json({ error: "not found" }, 404);
  },
};
