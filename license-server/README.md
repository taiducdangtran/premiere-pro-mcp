# PremierePro-MCP — license server (Cloudflare Worker)

A tiny, **free** license-validation API. Cloudflare Workers free tier: 100k
requests/day, commercial use allowed, no always-on machine, no minimum spend.
You only need this when **selling externally** — internal builds ship with the
gate OFF (inert).

## What it does

The shipped binary (when built with enforcement on) POSTs its key to
`/validate` at startup. You issue/revoke keys via admin endpoints. Keys live in
a single KV namespace.

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /health` | — | liveness |
| `POST /validate` `{key, machineId?}` | — | `{valid, plan?, expiresAt?, reason?}` |
| `POST /admin/issue` `{email, plan?, days?}` | `Bearer ADMIN_TOKEN` | create a key (days omitted/0 = perpetual) |
| `POST /admin/revoke` `{key}` | `Bearer ADMIN_TOKEN` | revoke |
| `GET /admin/list` | `Bearer ADMIN_TOKEN` | list keys |

## One-time deploy

```bash
cd license-server
npm i           # or: bun install   (installs wrangler)
npx wrangler login                          # opens browser, your CF account

# create the KV namespace, then paste the printed id into wrangler.toml
npx wrangler kv namespace create LICENSES

# set the admin secret (used for /admin/* — keep it private)
npx wrangler secret put ADMIN_TOKEN

npx wrangler deploy
# → prints the URL, e.g. https://ppmcp-license.<your-acct>.workers.dev
```

## Manage from the browser (admin panel)

`GET /admin` serves a self-contained web panel —
`https://ppmcp-license.<acct>.workers.dev/admin`. Paste your `ADMIN_TOKEN`
(kept in the tab's sessionStorage only), then list / issue / revoke keys with
buttons. No curl needed. The page is public HTML; nothing happens without the
token, which is sent with each API call.

## Issue a key for a customer (curl alternative)

```bash
curl -s -X POST https://ppmcp-license.<acct>.workers.dev/admin/issue \
  -H "authorization: Bearer $ADMIN_TOKEN" -H "content-type: application/json" \
  -d '{"email":"customer@x.com","plan":"pro","days":365}'
# → { "key": "PPMCP-XXXXX-XXXXX-XXXXX-XXXXX", ... }
```

Give that `key` to the customer. They set it one of:
- `PPMCP_LICENSE_KEY=PPMCP-...` env var, or
- a `license.key` file next to the binary, or `~/.premiere-mcp/license.key`.

## Build the product WITH enforcement

```bash
LICENSE_URL=https://ppmcp-license.<acct>.workers.dev LICENSE_ENFORCE=1 \
  bash scripts/build-binary.sh
```

Without these env vars the gate is inert (the internal default). The client
caches a good validation for 14 days, so customers can work offline; the server
being down does not brick them within that window.

## Revoke

```bash
curl -s -X POST https://ppmcp-license.<acct>.workers.dev/admin/revoke \
  -H "authorization: Bearer $ADMIN_TOKEN" -d '{"key":"PPMCP-..."}'
```

## Local test (no CF account)

The worker logic is unit-tested by mocking KV — see the bun harness in the
commit that added this. `npx wrangler dev` also runs it locally (reads
`ADMIN_TOKEN` from `.dev.vars`).

## Honest limits

This gates **activation**, not a determined cracker — the check runs in the
client binary and can be patched out (same caveat as obfuscation). It stops
casual sharing/piracy, which is the 80/20. True protection = run the logic
server-side (deferred). Cost stays ~$0 on the free tier at normal volume.
