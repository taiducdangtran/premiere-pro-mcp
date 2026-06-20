# MCP License CMS (Cloudflare Worker) — Premiere + After Effects

A tiny, **free** license-validation API **and** admin CMS for BOTH products
(Premiere Pro MCP + After Effects MCP) in one place. Cloudflare free tier:
Workers 100k req/day, D1 5 GB / 5M reads/day, commercial use allowed, no
always-on machine. You only need this when **selling externally** — internal
builds ship with the gate OFF (inert).

## What it does

The shipped binary (when built with enforcement on) POSTs its key to `/validate`
at startup, sending a `product` tag (`premiere` or `ae`). The Worker looks the
key up in **D1**, checks revoked/expired/product, and records the calling device
(one row per key+machine) so you can spot key-sharing. You issue/revoke/list/
search keys from the web CMS at `/admin`.

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /health` | — | liveness |
| `POST /validate` `{key, machineId?, product?}` | — | `{valid, plan?, product?, expiresAt?, reason?}` |
| `GET /admin` | — (HTML) | the CMS web panel (account login) |
| `POST /admin/login` `{user, pass}` | — | returns a 7-day session token (HMAC-signed) |
| `GET /admin/stats` | Bearer | dashboard counts (per product, expiring, devices) |
| `GET /admin/list?product=&q=&status=` | Bearer | filtered licenses |
| `GET /admin/customers?q=` | Bearer | licenses grouped by email |
| `GET /admin/devices?key=` | Bearer | devices seen for a key |
| `POST /admin/issue` `{email, product, plan?, days?, note?}` | Bearer | create a key |
| `POST /admin/revoke` `{key}` / `POST /admin/unrevoke` `{key}` | Bearer | revoke / restore |
| `POST /admin/set-expiry` `{key, expiresAt\|days}` | Bearer | edit expiry — ISO date / `null`=∞, or `days` from now |
| `POST /admin/update` `{key, email?, product?, plan?, note?, expiresAt?\|days?}` | Bearer | edit any subset of a key's fields |
| `POST /admin/migrate` | Bearer | one-time copy of legacy KV keys → D1 |

`product` is one of `premiere`, `ae`, or `all` (a key that unlocks both).
A `validate` call with **no** `product` field (old Premiere clients) is treated
as a wildcard so existing installs keep working.

## One-time deploy

```bash
cd license-server
npm i                                       # installs wrangler
npx wrangler login                          # opens browser, your CF account

# 1) create the D1 database, paste the printed database_id into wrangler.toml
npx wrangler d1 create ppmcp-license-db

# 2) create the tables (remote = production D1)
npx wrangler d1 execute ppmcp-license-db --remote --file schema.sql

# 3) secrets. ADMIN_USER / ADMIN_PASS are the ONLY admin credential — you log in
#    with them at "/" and the server hands back a 7-day session token. They also
#    derive the key that signs those sessions, so keep ADMIN_PASS strong.
npx wrangler secret put ADMIN_USER      # e.g. admin
npx wrangler secret put ADMIN_PASS      # your password (typed privately)

# 4) deploy  (add CLOUDFLARE_ACCOUNT_ID=<id> if you have >1 account)
npx wrangler deploy
# → prints the URL, e.g. https://license.<your-acct>.workers.dev
```

## Migrating from the old KV-only server

The previous version stored keys in a KV namespace. The new Worker keeps that KV
bound (see `wrangler.toml`) only to copy those keys into D1 once:

```bash
# $TOKEN from POST /admin/login (see "Manage from the browser" below)
curl -s -X POST https://license.<acct>.workers.dev/admin/migrate \
  -H "authorization: Bearer $TOKEN"
# → { ok:true, migrated:N, skipped:M, total:T }   (idempotent; product defaults to 'premiere')
```

After you confirm the keys show up in `/admin`, **delete the `[[kv_namespaces]]`
block from `wrangler.toml` and redeploy** (D1 is now the source of truth).

## Manage from the browser (CMS)

`GET /` serves a self-contained 3-tab panel (also at `/admin` for back-compat) —
`https://license.<acct>.workers.dev/`:

- **Dashboard** — active/expired/revoked per product, expiring-in-7-days, device count.
- **Licenses** — issue keys (pick product), filter by product/status, search email,
  revoke/restore. Shows device count per key.
- **Customers** — every email and the keys they hold across both products.

Log in with your **account** (`ADMIN_USER` / `ADMIN_PASS`). Login returns a 7-day
HMAC session token kept in the tab's sessionStorage; every API call sends it as
`Authorization: Bearer`. There is **no raw admin token** — scripts/curl get a
session token the same way, by POSTing to `/admin/login`:

```bash
TOKEN=$(curl -s -X POST https://license.<acct>.workers.dev/admin/login \
  -H "content-type: application/json" \
  -d '{"user":"admin","pass":"YOUR_PASS"}' | jq -r .token)
# then use:  -H "authorization: Bearer $TOKEN"
```

## Issue a key (curl alternative)

```bash
# $TOKEN from POST /admin/login (see "Manage from the browser" above)
curl -s -X POST https://license.<acct>.workers.dev/admin/issue \
  -H "authorization: Bearer $TOKEN" -H "content-type: application/json" \
  -d '{"email":"customer@x.com","product":"ae","plan":"pro","days":365}'
# → { "key":"AEMCP-XXXXX-XXXXX-XXXXX-XXXXX", "product":"ae", ... }
```

Key prefixes are product-readable: `PPMCP-` (premiere), `AEMCP-` (ae), `XMCP-` (all).
Give the `key` to the customer. They set it one of:
- Premiere: `PPMCP_LICENSE_KEY=...` env, `license.key` beside the binary, or `~/.premiere-mcp/license.key`.
- After Effects: `AEMCP_LICENSE_KEY=...` env, `license.key` beside the binary, or `~/.ae-mcp/license.key`.

## Build the products WITH enforcement

```bash
# Premiere
LICENSE_URL=https://license.<acct>.workers.dev LICENSE_ENFORCE=1 \
  bash scripts/build-binary.sh
# After Effects (in the after-effects-mcp repo) — same URL, same CMS
LICENSE_URL=https://license.<acct>.workers.dev LICENSE_ENFORCE=1 \
  bash scripts/build-binary.sh
```

Without these env vars the gate is inert (the internal default). The client caches
a good validation for 14 days, so customers work offline and a server outage does
not brick them within that window.

## Local test (no CF account, no production touch)

```bash
# create tables in the LOCAL simulated D1, then run the worker locally
npx wrangler d1 execute ppmcp-license-db --local --file schema.sql
npx wrangler dev            # reads ADMIN_USER/ADMIN_PASS from .dev.vars
# in another shell: curl http://127.0.0.1:8787/health , POST /admin/issue, etc.
```

## Honest limits

This gates **activation**, not a determined cracker — the check runs in the client
binary and can be patched out (same caveat as obfuscation). It stops casual
sharing/piracy, which is the 80/20; the `devices` table surfaces a key showing up
on many machines. True protection = run the logic server-side (deferred). Cost
stays ~$0 on the free tier at normal volume.
