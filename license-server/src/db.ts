// D1 data layer for the multi-product license CMS.
// All SQL lives here; index.ts only routes + auth. SQLite via Cloudflare D1.

export type Product = "premiere" | "ae" | "all";
export const PRODUCTS: Product[] = ["premiere", "ae", "all"];

// Minimal D1 surface we use (avoids pulling @cloudflare/workers-types).
export interface D1Result<T = Record<string, unknown>> {
  results: T[];
}
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(col?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<unknown>;
}
export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(stmts: D1PreparedStatement[]): Promise<unknown>;
}

// Legacy KV (kept only for the one-time migration).
export interface KV {
  get(key: string): Promise<string | null>;
  list(opts?: { limit?: number; cursor?: string }): Promise<{
    keys: { name: string }[];
    list_complete: boolean;
    cursor?: string;
  }>;
}

export interface LicenseRow {
  key: string;
  product: Product;
  email: string;
  plan: string;
  issued_at: string;
  expires_at: string | null;
  revoked: number;
  note: string | null;
}

const KEY_PREFIX: Record<Product, string> = {
  premiere: "PPMCP",
  ae: "AEMCP",
  all: "XMCP",
};

// <PREFIX>-XXXXX-XXXXX-XXXXX-XXXXX  (Crockford base32, unambiguous).
export function randomKey(product: Product): string {
  const A = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const b = new Uint8Array(20);
  crypto.getRandomValues(b);
  let s = `${KEY_PREFIX[product] ?? "XMCP"}-`;
  for (let i = 0; i < b.length; i++) {
    s += A[b[i] % 32];
    if (i % 5 === 4 && i < b.length - 1) s += "-";
  }
  return s;
}

export function nowISO(): string {
  return new Date().toISOString();
}

// ---- issue / revoke ---------------------------------------------------------

export async function issue(
  db: D1Database,
  args: { email: string; product: Product; plan?: string; days?: number; note?: string },
): Promise<LicenseRow> {
  const now = Date.now();
  const plan = args.plan || "standard";
  const days = Number.isFinite(args.days) ? Number(args.days) : 0;
  const row: LicenseRow = {
    key: randomKey(args.product),
    product: args.product,
    email: args.email,
    plan,
    issued_at: new Date(now).toISOString(),
    expires_at: days > 0 ? new Date(now + days * 86400000).toISOString() : null,
    revoked: 0,
    note: args.note ?? null,
  };
  await db
    .prepare(
      `INSERT INTO licenses (key, product, email, plan, issued_at, expires_at, revoked, note)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    )
    .bind(row.key, row.product, row.email, row.plan, row.issued_at, row.expires_at, row.note)
    .run();
  return row;
}

export async function setRevoked(
  db: D1Database,
  key: string,
  revoked: boolean,
): Promise<LicenseRow | null> {
  const found = await getLicense(db, key);
  if (!found) return null;
  await db.prepare(`UPDATE licenses SET revoked = ? WHERE key = ?`).bind(revoked ? 1 : 0, key).run();
  return { ...found, revoked: revoked ? 1 : 0 };
}

// Set the absolute expiry (ISO8601 UTC string) or NULL for perpetual (∞).
export async function setExpiry(
  db: D1Database,
  key: string,
  expiresAt: string | null,
): Promise<LicenseRow | null> {
  const found = await getLicense(db, key);
  if (!found) return null;
  await db.prepare(`UPDATE licenses SET expires_at = ? WHERE key = ?`).bind(expiresAt, key).run();
  return { ...found, expires_at: expiresAt };
}

// Patch any subset of mutable license fields. `key` (primary id) and
// `issued_at` are never editable; `revoked` has its own set/unset path.
export async function updateLicense(
  db: D1Database,
  key: string,
  fields: { email?: string; product?: Product; plan?: string; note?: string | null; expiresAt?: string | null },
): Promise<LicenseRow | null> {
  const found = await getLicense(db, key);
  if (!found) return null;
  const sets: string[] = [];
  const binds: unknown[] = [];
  if (fields.email !== undefined) { sets.push("email = ?"); binds.push(fields.email); }
  if (fields.product !== undefined) { sets.push("product = ?"); binds.push(fields.product); }
  if (fields.plan !== undefined) { sets.push("plan = ?"); binds.push(fields.plan); }
  if (fields.note !== undefined) { sets.push("note = ?"); binds.push(fields.note); }
  if (fields.expiresAt !== undefined) { sets.push("expires_at = ?"); binds.push(fields.expiresAt); }
  if (!sets.length) return found;
  binds.push(key);
  await db.prepare(`UPDATE licenses SET ${sets.join(", ")} WHERE key = ?`).bind(...binds).run();
  return (await getLicense(db, key)) ?? found;
}

export async function getLicense(db: D1Database, key: string): Promise<LicenseRow | null> {
  return db.prepare(`SELECT * FROM licenses WHERE key = ?`).bind(key).first<LicenseRow>();
}

// ---- validate (public) + device upsert -------------------------------------

export interface ValidateResult {
  valid: boolean;
  reason?: string;
  product?: Product;
  plan?: string;
  email?: string;
  expiresAt?: string | null;
}

export async function validate(
  db: D1Database,
  args: { key: string; machineId?: string; product?: string; ip?: string },
): Promise<ValidateResult> {
  const lic = await getLicense(db, args.key);
  if (!lic) return { valid: false, reason: "unknown key" };

  let result: ValidateResult;
  if (lic.revoked) {
    result = { valid: false, reason: "revoked", product: lic.product };
  } else if (lic.expires_at && new Date(lic.expires_at).getTime() < Date.now()) {
    result = { valid: false, reason: "expired", product: lic.product, expiresAt: lic.expires_at };
  } else if (
    // Product gate: only enforced when the client states a product (old
    // Premiere clients send none → treated as wildcard for back-compat).
    args.product &&
    lic.product !== "all" &&
    lic.product !== args.product
  ) {
    result = { valid: false, reason: "product_mismatch", product: lic.product };
  } else {
    result = {
      valid: true,
      product: lic.product,
      plan: lic.plan,
      email: lic.email,
      expiresAt: lic.expires_at,
    };
  }

  // Record the device (bounded: one row per key+machine). Skip if no machineId
  // so unknown/anonymous probes don't create noise rows.
  if (args.machineId) {
    const ts = nowISO();
    await db
      .prepare(
        `INSERT INTO devices (key, machine_id, product, first_seen, last_seen, hits, last_ip, last_result)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)
         ON CONFLICT(key, machine_id) DO UPDATE SET
           last_seen = excluded.last_seen,
           hits = hits + 1,
           last_ip = excluded.last_ip,
           last_result = excluded.last_result`,
      )
      .bind(args.key, args.machineId, lic.product, ts, ts, args.ip ?? null, result.reason ?? "valid")
      .run();
  }

  return result;
}

// ---- admin reads ------------------------------------------------------------

export interface ListFilters {
  product?: string; // 'premiere' | 'ae' | 'all'
  q?: string; // email substring
  status?: string; // 'active' | 'expired' | 'revoked' | 'all'
}

export async function listLicenses(db: D1Database, f: ListFilters): Promise<unknown[]> {
  const now = nowISO();
  const where: string[] = [];
  const binds: unknown[] = [];

  if (f.product && PRODUCTS.includes(f.product as Product)) {
    where.push(`l.product = ?`);
    binds.push(f.product);
  }
  if (f.q) {
    where.push(`l.email LIKE ?`);
    binds.push(`%${f.q}%`);
  }
  if (f.status === "revoked") {
    where.push(`l.revoked = 1`);
  } else if (f.status === "active") {
    where.push(`l.revoked = 0 AND (l.expires_at IS NULL OR l.expires_at > ?)`);
    binds.push(now);
  } else if (f.status === "expired") {
    where.push(`l.revoked = 0 AND l.expires_at IS NOT NULL AND l.expires_at <= ?`);
    binds.push(now);
  }

  const sql =
    `SELECT l.*, (SELECT COUNT(*) FROM devices d WHERE d.key = l.key) AS devices
     FROM licenses l` +
    (where.length ? ` WHERE ${where.join(" AND ")}` : ``) +
    ` ORDER BY l.issued_at DESC LIMIT 2000`;

  const res = await db.prepare(sql).bind(...binds).all();
  return res.results;
}

export async function customers(db: D1Database, q?: string): Promise<unknown[]> {
  const now = nowISO();
  const where = q ? ` WHERE email LIKE ?` : ``;
  const binds: unknown[] = q ? [`%${q}%`] : [];
  const sql =
    `SELECT email,
       COUNT(*) AS licenses,
       SUM(CASE WHEN revoked = 0 AND (expires_at IS NULL OR expires_at > ?) THEN 1 ELSE 0 END) AS active,
       SUM(CASE WHEN revoked = 1 THEN 1 ELSE 0 END) AS revoked,
       GROUP_CONCAT(DISTINCT product) AS products
     FROM licenses` +
    where +
    ` GROUP BY email ORDER BY email LIMIT 2000`;
  // `now` bind comes first (the SUM CASE), then the optional LIKE bind.
  const res = await db.prepare(sql).bind(now, ...binds).all();
  return res.results;
}

export async function devicesForKey(db: D1Database, key: string): Promise<unknown[]> {
  const res = await db
    .prepare(`SELECT * FROM devices WHERE key = ? ORDER BY last_seen DESC LIMIT 1000`)
    .bind(key)
    .all();
  return res.results;
}

export interface Stats {
  byProduct: Record<string, { active: number; expired: number; revoked: number; total: number }>;
  expiringSoon: number; // active, expires within 7 days
  devices: number;
  totalLicenses: number;
}

export async function stats(db: D1Database): Promise<Stats> {
  const now = nowISO();
  const soon = new Date(Date.now() + 7 * 86400000).toISOString();

  const perProduct = await db
    .prepare(
      `SELECT product,
         SUM(CASE WHEN revoked = 0 AND (expires_at IS NULL OR expires_at > ?1) THEN 1 ELSE 0 END) AS active,
         SUM(CASE WHEN revoked = 0 AND expires_at IS NOT NULL AND expires_at <= ?1 THEN 1 ELSE 0 END) AS expired,
         SUM(CASE WHEN revoked = 1 THEN 1 ELSE 0 END) AS revoked,
         COUNT(*) AS total
       FROM licenses GROUP BY product`,
    )
    .bind(now)
    .all<{ product: string; active: number; expired: number; revoked: number; total: number }>();

  const byProduct: Stats["byProduct"] = {};
  let totalLicenses = 0;
  for (const r of perProduct.results) {
    byProduct[r.product] = {
      active: r.active,
      expired: r.expired,
      revoked: r.revoked,
      total: r.total,
    };
    totalLicenses += r.total;
  }

  const exp = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM licenses
       WHERE revoked = 0 AND expires_at IS NOT NULL AND expires_at > ? AND expires_at <= ?`,
    )
    .bind(now, soon)
    .first<{ n: number }>();

  const dev = await db.prepare(`SELECT COUNT(*) AS n FROM devices`).first<{ n: number }>();

  return {
    byProduct,
    expiringSoon: exp?.n ?? 0,
    devices: dev?.n ?? 0,
    totalLicenses,
  };
}

// ---- one-time migration: KV → D1 -------------------------------------------

export async function migrateFromKV(
  db: D1Database,
  kv: KV | undefined,
): Promise<{ migrated: number; skipped: number; total: number }> {
  if (!kv) return { migrated: 0, skipped: 0, total: 0 };
  const names: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await kv.list({ limit: 1000, cursor });
    names.push(...page.keys.map((k) => k.name));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);

  let migrated = 0;
  let skipped = 0;
  for (const key of names) {
    const raw = await kv.get(key);
    if (!raw) {
      skipped++;
      continue;
    }
    let lic: { email?: string; plan?: string; issuedAt?: string; expiresAt?: string | null; revoked?: boolean };
    try {
      lic = JSON.parse(raw);
    } catch {
      skipped++;
      continue;
    }
    // INSERT OR IGNORE so re-running the migration is safe (keeps D1 edits).
    const r = await db
      .prepare(
        `INSERT OR IGNORE INTO licenses (key, product, email, plan, issued_at, expires_at, revoked, note)
         VALUES (?, 'premiere', ?, ?, ?, ?, ?, NULL)`,
      )
      .bind(
        key,
        lic.email ?? "",
        lic.plan ?? "standard",
        lic.issuedAt ?? nowISO(),
        lic.expiresAt ?? null,
        lic.revoked ? 1 : 0,
      )
      .run();
    // D1 run() returns { meta: { changes } } on real D1; treat any non-throw as progress.
    const changes = (r as { meta?: { changes?: number } })?.meta?.changes ?? 1;
    if (changes > 0) migrated++;
    else skipped++;
  }
  return { migrated, skipped, total: names.length };
}
