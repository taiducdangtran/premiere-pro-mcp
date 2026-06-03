#!/usr/bin/env bash
set -euo pipefail

# ─────────────────────────────────────────────────────────────────────────────
# start-chatgpt-connector.sh
#
# Publish the existing premiere-pro-mcp HTTP transport (src/http-server.ts) as a
# public MCP connector that ChatGPT (Settings → Connectors → Developer mode) can
# register. Reuses ALL 465 tools — no separate chat plugin, no duplicate code.
#
# Why a tunnel: ChatGPT connects to MCP servers from OpenAI's cloud, so it needs
# a PUBLIC https URL — it cannot reach http://localhost. The file bridge requires
# the server to run on the SAME machine as Premiere Pro, so we run the HTTP
# server locally and expose it through a tunnel (cloudflared or ngrok).
#
# Usage:
#   npm run start:chatgpt
#   PORT=3001 npm run start:chatgpt              # custom port
#   MCP_AUTH_TOKEN=mysecret npm run start:chatgpt # reuse a fixed token
# ─────────────────────────────────────────────────────────────────────────────

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# Snapshot inline (command-line) env BEFORE sourcing the file, so an explicit
# `PORT=… MCP_AUTH_TOKEN=… npm run start:chatgpt` override wins over the file value.
_CLI_PORT="${PORT:-}";        _CLI_TOKEN="${MCP_AUTH_TOKEN:-}"
_CLI_DOMAIN="${NGROK_DOMAIN:-}"; _CLI_NOAUTH="${NO_AUTH:-}"

# Load saved config (token, fixed domain, port) if present — gitignored secret file.
# Create it once to get a STABLE URL + token so ChatGPT only needs configuring once:
#   MCP_AUTH_TOKEN=<fixed>      → reuse the same bearer token every run
#   NGROK_DOMAIN=<x>.ngrok-free.dev → reserved ngrok domain (free, 1 per account)
CONFIG_FILE="$ROOT/.chatgpt-connector.env"
if [ -f "$CONFIG_FILE" ]; then
  set -a; . "$CONFIG_FILE"; set +a
  echo "→ Loaded config from .chatgpt-connector.env"
fi

# Precedence: inline override > file value > built-in default.
PORT="${_CLI_PORT:-${PORT:-3000}}"
TOKEN="${_CLI_TOKEN:-${MCP_AUTH_TOKEN:-}}"
NGROK_DOMAIN="${_CLI_DOMAIN:-${NGROK_DOMAIN:-}}"
NO_AUTH="${_CLI_NOAUTH:-${NO_AUTH:-}}"

# 1. Build if the compiled server is missing (only possible from a source checkout).
if [ ! -f dist/http-server.js ]; then
  if [ -f tsconfig.json ] && [ -d src ]; then
    echo "→ dist/http-server.js not found — running 'npm run build'..."
    npm run build
  else
    echo "✗ dist/http-server.js is missing and there are no sources to build from."
    echo "  Run this from a source checkout of premiere-pro-mcp, not an installed package."
    exit 1
  fi
fi

# 2. Auth token. Set NO_AUTH=1 to run with no token — then pick "No authentication"
#    ("Không xác thực") in ChatGPT. Only acceptable because the tunnel URL is random
#    and ephemeral; anyone who gets the URL can run code on this machine.
if [ "$NO_AUTH" = "1" ]; then
  TOKEN=""
elif [ -z "$TOKEN" ]; then
  TOKEN="$(node -e 'console.log(require("crypto").randomBytes(24).toString("hex"))')"
fi

# 3. Pick a tunnel tool. A fixed NGROK_DOMAIN forces ngrok (stable URL). Otherwise
#    cloudflared is preferred (no account, but URL changes every run).
TUNNEL=""
if [ -n "$NGROK_DOMAIN" ]; then
  command -v ngrok >/dev/null 2>&1 || { echo "✗ NGROK_DOMAIN is set but ngrok is not installed (brew install ngrok)"; exit 1; }
  TUNNEL="ngrok"
elif command -v cloudflared >/dev/null 2>&1; then
  TUNNEL="cloudflared"
elif command -v ngrok >/dev/null 2>&1; then
  TUNNEL="ngrok"
else
  cat <<'EOF'
✗ No tunnel tool found. Install one:

    brew install cloudflared      # recommended — no account
    brew install ngrok            # then: ngrok config add-authtoken <token>

(If your MCP *client* runs on this same machine you don't need a tunnel —
 point it directly at http://localhost:PORT/mcp instead.)
EOF
  exit 1
fi

# 4. Clean up child processes + temp log on exit (runs exactly once).
PIDS=()
TLOG="$(mktemp)"   # per-run tunnel log — unique, so concurrent runs never collide
cleanup() {
  trap - EXIT INT TERM                 # disarm so cleanup can't run twice
  rm -f "$TLOG" 2>/dev/null || true
  if [ "${#PIDS[@]}" -gt 0 ]; then
    for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null || true; done
  fi
}
trap cleanup EXIT INT TERM

# 5. Start the MCP HTTP server and verify it is actually listening.
echo "→ Starting MCP HTTP server on :$PORT ..."
MCP_AUTH_TOKEN="$TOKEN" PORT="$PORT" node dist/http-server.js &
SERVER_PID="$!"
PIDS+=("$SERVER_PID")

SERVER_UP=""
for _ in $(seq 1 15); do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "✗ MCP server exited on startup — is port $PORT already in use?"
    echo "  Stop the other process, or set PORT=<free port> and retry."
    exit 1
  fi
  if curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then
    SERVER_UP=1; break
  fi
  sleep 1
done
if [ -z "$SERVER_UP" ]; then
  echo "✗ MCP server did not become healthy on :$PORT within 15s."
  exit 1
fi
echo "→ Server healthy on :$PORT ✓"

# 6. Start the tunnel and capture the public URL from THIS process's own log
#    (never the shared ngrok :4040 API, which may belong to a different tunnel).
PUBLIC_URL=""
if [ "$TUNNEL" = "cloudflared" ]; then
  echo "→ Starting cloudflared tunnel ..."
  cloudflared tunnel --url "http://localhost:$PORT" >"$TLOG" 2>&1 &
  PIDS+=("$!")
  for _ in $(seq 1 30); do
    PUBLIC_URL="$(grep -oE 'https://[a-zA-Z0-9.-]+\.trycloudflare\.com' "$TLOG" | head -1 || true)"
    [ -n "$PUBLIC_URL" ] && break
    sleep 1
  done
else
  if [ -n "$NGROK_DOMAIN" ]; then
    echo "→ Starting ngrok tunnel on fixed domain $NGROK_DOMAIN ..."
    ngrok http --url="$NGROK_DOMAIN" "$PORT" --log=stdout >"$TLOG" 2>&1 &
  else
    echo "→ Starting ngrok tunnel ..."
    ngrok http "$PORT" --log=stdout >"$TLOG" 2>&1 &
  fi
  PIDS+=("$!")
  for _ in $(seq 1 30); do
    # ngrok logfmt: ... msg="started tunnel" ... url=https://<domain>
    PUBLIC_URL="$(grep -oE 'url=https://[a-zA-Z0-9.-]+' "$TLOG" | sed 's/^url=//' | tail -1 || true)"
    [ -n "$PUBLIC_URL" ] && break
    sleep 1
  done
fi

if [ -z "$PUBLIC_URL" ]; then
  echo "✗ Could not obtain a public tunnel URL. Last tunnel log lines:"
  tail -8 "$TLOG" 2>/dev/null | sed 's/^/    /' || true
  echo "  (ngrok: ensure 'ngrok config add-authtoken <token>' was run.)"
  exit 1
fi

# 7. Print connector instructions.
echo
echo "────────────────────────────────────────────────────────────────────"
echo "✅ premiere-pro-mcp is live for ChatGPT"
echo
echo "   Connection : Server URL (\"URL máy chủ\")"
echo "   MCP endpoint : $PUBLIC_URL/mcp"
if [ -n "$TOKEN" ]; then
  cat <<EOF

In ChatGPT → Settings → Connectors → Developer mode → Add custom connector:
   • Connection / Kết nối     : Server URL  (paste the endpoint above)
   • Authentication / Xác thực: API Key / Access token   (NOT OAuth)
        Token  :  $TOKEN
        Scheme :  Bearer   (if asked)
EOF
else
  cat <<EOF

Running WITHOUT auth (NO_AUTH=1).
In ChatGPT → Settings → Connectors → Developer mode → Add custom connector:
   • Connection / Kết nối     : Server URL  (paste the endpoint above)
   • Authentication / Xác thực: No authentication ("Không xác thực")
EOF
fi
cat <<EOF

⚠  Keep this terminal open (closing it stops the server + tunnel).
⚠  Open Premiere Pro and start Window > Extensions > MCP Bridge first.
────────────────────────────────────────────────────────────────────

EOF

# 8. Watch both children; if either dies, tear everything down (don't leave a
#    live public tunnel pointing at a dead server).
while :; do
  for p in "${PIDS[@]}"; do
    if ! kill -0 "$p" 2>/dev/null; then
      echo "✗ A child process (pid $p) exited — shutting down."
      exit 1
    fi
  done
  sleep 2
done
