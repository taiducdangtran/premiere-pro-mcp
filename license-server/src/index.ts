// PremierePro-MCP license server — Cloudflare Worker.
// Free tier (100k req/day, commercial OK), no always-on machine.
//
// Endpoints:
//   GET  /health                         → { ok: true }
//   POST /validate   { key, machineId? }  → { valid, plan?, expiresAt?, reason? }   (public)
//   POST /admin/issue  (Bearer ADMIN_TOKEN) { email, plan?, days? } → { key, ... }
//   POST /admin/revoke (Bearer ADMIN_TOKEN) { key }                 → { ok, revoked }
//   GET  /admin/list   (Bearer ADMIN_TOKEN)                          → { keys: [...] }
//
// Storage: a single KV namespace (binding LICENSES), key = license string,
// value = JSON License. ADMIN_TOKEN is a Wrangler secret. See README.md.

import { ADMIN_HTML } from "./admin-ui.js";

interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  list(opts?: { limit?: number; cursor?: string }): Promise<{
    keys: { name: string }[];
    list_complete: boolean;
    cursor?: string;
  }>;
}

export interface Env {
  LICENSES: KV;
  ADMIN_TOKEN: string;
}

interface License {
  email: string;
  plan: string;
  issuedAt: string;
  expiresAt: string | null; // null = perpetual
  revoked: boolean;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

// PPMCP-XXXXX-XXXXX-XXXXX-XXXXX  (Crockford base32, unambiguous, 20 chars)
function randomKey(): string {
  const A = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const b = new Uint8Array(20);
  crypto.getRandomValues(b);
  let s = "PPMCP-";
  for (let i = 0; i < b.length; i++) {
    s += A[b[i] % 32];
    if (i % 5 === 4 && i < b.length - 1) s += "-";
  }
  return s;
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    return (await req.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function isAdmin(req: Request, env: Env): boolean {
  const auth = req.headers.get("authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  return Boolean(env.ADMIN_TOKEN) && token === env.ADMIN_TOKEN;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url);

    if (pathname === "/health") return json({ ok: true, service: "ppmcp-license" });

    // Admin web panel (static HTML; the API calls it makes carry ADMIN_TOKEN).
    if ((pathname === "/admin" || pathname === "/admin/") && req.method === "GET") {
      return new Response(ADMIN_HTML, {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      });
    }

    // ---- public: validate a key -------------------------------------------
    if (pathname === "/validate" && req.method === "POST") {
      const body = await readBody(req);
      const key = typeof body.key === "string" ? body.key : "";
      if (!key) return json({ valid: false, reason: "missing key" }, 400);

      const raw = await env.LICENSES.get(key);
      if (!raw) return json({ valid: false, reason: "unknown key" });

      const lic = JSON.parse(raw) as License;
      if (lic.revoked) return json({ valid: false, reason: "revoked" });
      if (lic.expiresAt && new Date(lic.expiresAt).getTime() < Date.now()) {
        return json({ valid: false, reason: "expired", expiresAt: lic.expiresAt });
      }
      return json({ valid: true, plan: lic.plan, email: lic.email, expiresAt: lic.expiresAt });
    }

    // ---- admin: issue / revoke / list -------------------------------------
    if (pathname.startsWith("/admin/")) {
      if (!isAdmin(req, env)) return json({ error: "unauthorized" }, 401);

      if (pathname === "/admin/issue" && req.method === "POST") {
        const body = await readBody(req);
        const email = typeof body.email === "string" ? body.email : "";
        if (!email) return json({ error: "email required" }, 400);
        const plan = typeof body.plan === "string" ? body.plan : "standard";
        const days = typeof body.days === "number" ? body.days : 0; // 0 = perpetual
        const now = Date.now();
        const lic: License = {
          email,
          plan,
          issuedAt: new Date(now).toISOString(),
          expiresAt: days > 0 ? new Date(now + days * 86400000).toISOString() : null,
          revoked: false,
        };
        const key = randomKey();
        await env.LICENSES.put(key, JSON.stringify(lic));
        return json({ key, ...lic });
      }

      if (pathname === "/admin/revoke" && req.method === "POST") {
        const body = await readBody(req);
        const key = typeof body.key === "string" ? body.key : "";
        const raw = key ? await env.LICENSES.get(key) : null;
        if (!raw) return json({ error: "unknown key" }, 404);
        const lic = JSON.parse(raw) as License;
        lic.revoked = true;
        await env.LICENSES.put(key, JSON.stringify(lic));
        return json({ ok: true, key, revoked: true });
      }

      if (pathname === "/admin/list" && req.method === "GET") {
        const names: string[] = [];
        let cursor: string | undefined;
        do {
          const page = await env.LICENSES.list({ limit: 1000, cursor });
          names.push(...page.keys.map((k) => k.name));
          cursor = page.list_complete ? undefined : page.cursor;
        } while (cursor);
        const keys = await Promise.all(
          names.map(async (name) => {
            const raw = await env.LICENSES.get(name);
            const lic = raw ? (JSON.parse(raw) as License) : ({} as Partial<License>);
            return { key: name, ...lic };
          }),
        );
        return json({ count: keys.length, keys });
      }
    }

    return json({ error: "not found" }, 404);
  },
};
