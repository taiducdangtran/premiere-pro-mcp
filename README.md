<div align="center">

# Premiere Pro MCP Server

**Give AI full control over Adobe Premiere Pro.**

**479 tools** across 40 modules — the most comprehensive MCP server for video editing, including ~140 ergonomic wrappers for Premiere Pro effects. See [docs/MAP.md](docs/MAP.md) for the full module → tool breakdown.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-18%2B-green.svg)](https://nodejs.org)
[![MCP](https://img.shields.io/badge/MCP-1.27-purple.svg)](https://modelcontextprotocol.io)
[![npm](https://img.shields.io/npm/v/premiere-pro-mcp.svg)](https://www.npmjs.com/package/premiere-pro-mcp)
[![Fly.io](https://img.shields.io/badge/Fly.io-deployed-7C3AED.svg)](https://premiere-pro-mcp.fly.dev)
[![Premiere Pro](https://img.shields.io/badge/Premiere%20Pro-2020--2025%2B-9999FF.svg)](https://www.adobe.com/products/premiere.html)

</div>

---

## What is this?

An [MCP (Model Context Protocol)](https://modelcontextprotocol.io) server that lets AI assistants like **Claude**, **Windsurf**, **Cursor**, or any MCP-compatible client directly control Adobe Premiere Pro — importing media, editing timelines, applying effects, managing keyframes, exporting, and more.

```
"Add the B-roll clips to V2, apply a cross dissolve between each, color correct them to match the A-roll, and export a 1080p ProRes."
```

The AI handles the entire workflow through **479 tools** that cover nearly every ExtendScript and QE DOM API available in Premiere Pro 25.4 and 26.2 — including ~140 individual `apply_*` / `set_*` effect wrappers (Lumetri, Ultra Key, Lens Distortion, Cell Pattern, VR Plane to Sphere, Brush Strokes, ASC CDL, …) so the AI can configure effects with named parameters instead of opaque matchNames — plus an experimental **UXP runtime** (`execute_uxp` + transcript export + working audio-effect apply) for modern `premierepro` API surfaces that ExtendScript/QE lost or zombied on Premiere 26.x.

---

## Quick Start

### 1. Install

**Option A — npm (recommended):**

```bash
npm install -g premiere-pro-mcp
```

**Option B — Clone from source (one command, recommended):**

```bash
git clone https://github.com/taiducdangtran/premiere-pro-mcp.git
cd premiere-pro-mcp
npm run setup
```

`npm run setup` installs dependencies, builds, **and** installs the CEP plugin in one
step, then prints the remaining manual Premiere steps — it covers section 2 below, so
continue from step 3. Use `npm run setup -- --copy` to copy the
plugin instead of symlinking it (for production / non-developer machines).

<details>
<summary>Prefer to run the steps individually?</summary>

```bash
npm install
npm run build
```

</details>

### 2. Install the CEP plugin

> Already done if you ran `npm run setup` above — skip to step 3.

**If installed via npm:**

```bash
premiere-pro-mcp --install-cep
```

**If cloned from source:**

```bash
npm run install-cep
```

This symlinks the plugin into Premiere Pro's extensions folder and enables debug mode.

<details>
<summary>Manual installation (macOS)</summary>

```bash
mkdir -p ~/Library/Application\ Support/Adobe/CEP/extensions
ln -s "$(pwd)/cep-plugin" ~/Library/Application\ Support/Adobe/CEP/extensions/MCPBridgeCEP

# Enable unsigned extensions (CSXS 9–14)
for v in 9 10 11 12 13 14; do
  defaults write com.adobe.CSXS.$v PlayerDebugMode 1
done
```

</details>

<details>
<summary>Manual installation (Windows)</summary>

1. Copy the `cep-plugin` folder to `%APPDATA%\Adobe\CEP\extensions\MCPBridgeCEP`
2. Open Registry Editor and set these DWORD values to `1`:
   - `HKEY_CURRENT_USER\Software\Adobe\CSXS.12\PlayerDebugMode`
   - (repeat for CSXS.9 through CSXS.14)

</details>

### 3. Configure your MCP client

<details>
<summary><strong>Claude Desktop</strong></summary>

Edit `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "premiere-pro": {
      "command": "node",
      "args": ["/absolute/path/to/premiere-pro-mcp/dist/index.js"],
      "env": {
        "PREMIERE_TEMP_DIR": "/tmp/premiere-mcp-bridge"
      }
    }
  }
}
```

</details>

<details>
<summary><strong>Windsurf / Cascade</strong></summary>

Add to your MCP server configuration:

```json
{
  "premiere-pro": {
    "command": "node",
    "args": ["/absolute/path/to/premiere-pro-mcp/dist/index.js"],
    "env": {
      "PREMIERE_TEMP_DIR": "/tmp/premiere-mcp-bridge"
    }
  }
}
```

</details>

<details>
<summary><strong>Cursor</strong></summary>

Add to `.cursor/mcp.json` in your project or global config:

```json
{
  "mcpServers": {
    "premiere-pro": {
      "command": "node",
      "args": ["/absolute/path/to/premiere-pro-mcp/dist/index.js"],
      "env": {
        "PREMIERE_TEMP_DIR": "/tmp/premiere-mcp-bridge"
      }
    }
  }
}
```

</details>

<details>
<summary><strong>OpenAI ChatGPT (Developer mode connector)</strong></summary>

ChatGPT reaches MCP servers from OpenAI's cloud, so it needs a **public HTTPS URL** — it cannot connect to `http://localhost`. Because the file bridge requires the server to run on the **same machine as Premiere Pro**, the setup is: run the HTTP transport locally and publish it through a tunnel. One command does the whole thing (build → start `dist/http-server.js` → open tunnel → print the connector URL + token):

```bash
npm run start:chatgpt
```

It needs a tunnel tool installed first:

```bash
brew install cloudflared      # recommended — no account needed
# or
brew install ngrok && ngrok config add-authtoken <your-token>
```

Then in **ChatGPT → Settings → Connectors** (enable **Developer mode**; requires a paid plan) add a custom connector:

- **Connection:** Server URL → the `https://…/mcp` URL the script prints
- **Authentication:** **API Key / Access token** (not OAuth) → paste the token; scheme **Bearer**

> If your ChatGPT build only offers *OAuth* or *No authentication* (no API-key option), run the server without a token via `NO_AUTH=1 npm run start:chatgpt` and pick **No authentication**. Only do this on an ephemeral tunnel — anyone with the URL could then run code on your machine.

All 479 tools become available — identical to the Claude Desktop setup. Keep the terminal open and start **Window > Extensions > MCP Bridge** in Premiere.

> Prefer not to use the ChatGPT UI? The same endpoint works with the OpenAI Agents SDK / Responses API (`mcp` tool type) pointed at the tunnel URL — or, if your client runs on this machine, at `http://localhost:3000/mcp` directly (or your chosen `PORT`).

</details>

### 4. Start the bridge in Premiere Pro

1. Open (or restart) Premiere Pro
2. Go to **Window > Extensions > MCP Bridge**
3. Set the **Temp Directory** to match your MCP client config (e.g., `/tmp/premiere-mcp-bridge`)
4. Click **Start Bridge** — you should see a green "Running" status
5. Ask your AI assistant: *"What's my current Premiere Pro project?"*

---

## Architecture

**Local (stdio):**
```
┌───────────────┐   stdio (MCP)   ┌──────────────┐   File-based IPC   ┌──────────────┐
│  AI Client    │ ◄──────────────► │  MCP Server  │ ◄────────────────► │  CEP Plugin  │
│  (Claude,     │                  │  (Node.js /  │   .jsx commands    │  (runs inside │
│   Windsurf,   │                  │   TypeScript) │   .json responses  │   Premiere)   │
│   Cursor)     │                  └──────────────┘                    └──────┬────────┘
└───────────────┘                                                             │ evalScript()
                                                                              ▼
                                                                       ┌──────────────┐
                                                                       │  Premiere Pro │
                                                                       │  ExtendScript │
                                                                       │  + QE DOM     │
                                                                       └──────────────┘
```

**Remote (HTTP/SSE — Fly.io):**
```
┌───────────────┐  HTTP+SSE (MCP)  ┌─────────────────────┐   File-based IPC   ┌──────────────┐
│  AI Client    │ ◄───────────────► │  MCP Server         │ ◄────────────────► │  CEP Plugin  │
│  (any MCP     │                   │  premiere-pro-mcp   │   .jsx / .json     │  (Premiere)  │
│   client)     │                   │  .fly.dev           │   shared volume    └──────────────┘
└───────────────┘                   └─────────────────────┘
```

1. AI client invokes an MCP tool (e.g., `add_to_timeline`)
2. MCP server generates ES3-compatible ExtendScript with helper functions prepended
3. Script is written to a `.jsx` command file in a shared temp directory
4. CEP plugin polls for command files, executes via `CSInterface.evalScript()`
5. Result JSON is written to a response file and returned to the AI

The file-based IPC bridge is simple, reliable, and works across macOS and Windows without network sockets.

→ Đọc [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) cho chi tiết về file-bridge protocol, ExtendScript helpers, cách thêm tool mới, và DOM/QE API trade-offs.

---

## Tools (479)

> **Full module → tool breakdown** lives in [docs/MAP.md](docs/MAP.md). Summary below.

| Category | Count | Where |
|---|---|---|
| **Effects (apply_* / set_* wrappers)** | 140 | `src/tools/effects-*.ts` (8 themed sub-modules — see [MAP §1](docs/MAP.md#1-premiere-pro-mcp--module--tool-map)) |
| **Track targeting** | 34 | `track-targeting.ts` — target/source patch/sync lock |
| **Advanced edit (QE DOM)** | 30 | `advanced.ts` — ripple/roll/slide/slip/speed/freeze/extract |
| **Utility (batch ops, queue, search)** | 29 | `utility.ts` |
| **Project management** | 27 | `project.ts` — CRUD, import, build orchestrators |
| **Sequence management** | 20 | `sequence.ts` |
| **Export / encoding** | 18 | `export.ts` — AME, file encode, batch |
| **Media / proxy / relink** | 17 | `media.ts` |
| **Timeline editing** | 16 | `timeline.ts` |
| **Inspection** | 10 | `inspection.ts` — `inspect_dom_object`, `get_full_*` |
| **Discovery** | 10 | `discovery.ts` |
| **Playback / source monitor / playhead** | 25 | `playback.ts` + `source-monitor.ts` + `playhead.ts` |
| **Captions / metadata / text / markers** | 31 | `captions.ts` + `metadata.ts` + `text.ts` + `markers.ts` |
| **Transitions / audio / keyframes** | 24 | `transitions.ts` + `audio.ts` + `keyframes.ts` |
| **Selection / clipboard / scripting** | 20 | `selection.ts` + `clipboard.ts` + `scripting.ts` |
| **Tracks / workspace / health / generators / stock** | 14 | `tracks.ts` + `workspace.ts` + `health.ts` + `generators.ts` + `stock.ts` |

Run `get_project_info` to get started — the AI will discover what it needs. For ergonomic effect wrappers (Lumetri, Ultra Key, VR, Brush Strokes, ASC CDL, …) see [docs/MAP.md §1](docs/MAP.md#1-premiere-pro-mcp--module--tool-map).

> **Note:** Per-tool description tables used to live here but kept going stale every release. They now live in [docs/MAP.md](docs/MAP.md) — the single source of truth for "what tools exist + where." Update MAP when adding a tool; this README only carries the category summary.

---

## MCP Resources

The server exposes two LLM context resources:

| Resource URI | Description |
|-------------|-------------|
| `config://premiere-instructions` | Best practices: workflow order, timeline rules, effect tips, error handling |
| `config://extendscript-reference` | Complete ExtendScript API reference for writing custom scripts |

These are automatically available to MCP clients that support resources, giving the AI deep context about how to drive Premiere Pro effectively.

---

## Remote Deployment (Fly.io)

The server includes an HTTP/SSE transport (`src/http-server.ts`) for remote access via [mcp-remote](https://github.com/geelen/mcp-remote) or any MCP client that supports Streamable HTTP.

A live instance is running at **https://premiere-pro-mcp.fly.dev**.

### Connect via mcp-remote

```json
{
  "mcpServers": {
    "premiere-pro": {
      "command": "npx",
      "args": ["mcp-remote", "https://premiere-pro-mcp.fly.dev/mcp"]
    }
  }
}
```

### Self-host on Fly.io

```bash
# Clone and deploy your own instance
git clone https://github.com/taiducdangtran/premiere-pro-mcp.git
cd premiere-pro-mcp
fly apps create your-app-name
fly deploy --remote-only

# Optional: add bearer token auth
fly secrets set MCP_AUTH_TOKEN=your-secret-token
```

Then connect with:
```json
{
  "mcpServers": {
    "premiere-pro": {
      "command": "npx",
      "args": ["mcp-remote", "https://your-app-name.fly.dev/mcp",
               "--header", "Authorization: Bearer your-secret-token"]
    }
  }
}
```

> **Note:** The file bridge still requires the CEP plugin to share the same `PREMIERE_TEMP_DIR`. For cloud deployments this means running a sync agent or using `fly proxy` / WireGuard to reach your local machine.

---

## Environment Variables

| Variable | Description | Default |
|----------|-------------|--------|
| `PREMIERE_TEMP_DIR` | Shared temp directory for MCP ↔ CEP communication | OS temp dir + `/premiere-mcp-bridge` |
| `PREMIERE_TIMEOUT_MS` | Command timeout in milliseconds | `30000` |
| `PORT` | HTTP port (HTTP/SSE transport only) | `3000` |
| `MCP_AUTH_TOKEN` | Bearer token for HTTP transport auth (optional) | unset |

---

## Project Structure

```
premiere-pro-mcp/
├── src/                         # MCP server — 40 modules, 479 tools (see docs/MAP.md)
│   ├── index.ts                 # stdio transport entry
│   ├── http-server.ts           # HTTP/SSE transport entry (Fly.io / remote)
│   ├── server.ts                # registers all 479 tools + 2 resources
│   ├── bridge/                  # file-based IPC (.jsx ↔ .json) — CEP + UXP
│   ├── tools/                   # 38 tool modules — full breakdown in docs/MAP.md
│   └── resources/               # extendscript-reference.ts for LLM context
├── cep-plugin/                  # CEP panel running inside Premiere Pro
├── uxp-executor/                # UXP panel — modern premierepro runtime (execute_uxp)
├── chat-plugin/                 # standalone chat client
├── landing/                     # landing page (Next.js)
├── dist/                        # compiled JS output
├── tests/                       # vitest suite (306 pass, 2 pre-existing fails)
├── scripts/                     # CEP installer, packaging
├── docs/                        # working documents
│   ├── ARCHITECTURE.md          # IPC protocol, ExtendScript helpers, add-tool guide
│   ├── MAP.md                   # module → tool / cross-repo / skill / catalog
│   ├── plans/                   # BACKLOG + DONE + archive
│   ├── bugs/                    # OPEN + BLOCKED + RESOLVED
│   └── research/                # RESEARCH.md
├── Dockerfile + fly.toml        # Fly.io deployment
├── README.md + CHANGELOG.md + CONTRIBUTING.md + LICENSE
```

For the deep folder tree with every file's role, see [docs/ARCHITECTURE.md §3](docs/ARCHITECTURE.md#3-c%E1%BA%A5u-tr%C3%BAc-th%C6%B0-m%E1%BB%A5c).

---

## Technical Details

### Why CEP instead of UXP?

CEP (Common Extensibility Platform) provides full ExtendScript access in Premiere Pro, including the undocumented **QE DOM** — which is the only way to apply effects by name, perform ripple deletes, and do advanced trim operations. UXP in Premiere Pro is still maturing and lacks equivalent API coverage. CEP works across **Premiere Pro 2020–2025+**.

### ExtendScript Compatibility

All generated scripts use **ES3 syntax** (`var`, manual `for` loops, no arrow functions, no `let`/`const`) since ExtendScript is based on ECMAScript 3. The `buildToolScript()` function prepends a library of helper functions to every script.

### Security

- Scripts are validated before execution — blocks `eval()`, `new Function()`, `System.callSystem()`
- 500KB script size limit
- `send_raw_script` bypasses validation for advanced users (with explicit opt-in)
- Temp directory created with restricted permissions (mode 700)

### QE DOM

Many tools use the undocumented QE DOM (enabled via `app.enableQE()`). These tools are marked with "Uses QE DOM" in their descriptions. The QE DOM provides capabilities unavailable through the standard ExtendScript API:

- Apply effects and transitions by name
- Ripple delete, roll/slide/slip edits
- Set clip speed and reverse
- Frame blending and time interpolation
- Remove all effects from a clip

---

## Troubleshooting

<details>
<summary><strong>CEP plugin doesn't appear in Premiere Pro</strong></summary>

1. Verify debug mode: `defaults read com.adobe.CSXS.12 PlayerDebugMode` should return `1`
2. Check the plugin exists: `ls ~/Library/Application\ Support/Adobe/CEP/extensions/MCPBridgeCEP`
3. Completely restart Premiere Pro (not just close/reopen the project)
4. Check the CSXS version matches your Premiere Pro version

</details>

<details>
<summary><strong>Commands timeout or hang</strong></summary>

1. Verify the CEP panel shows "Running" with a green dot
2. Ensure temp directories match between MCP client config and CEP panel
3. Check if Premiere Pro is busy (rendering, modal dialog open)
4. Increase timeout: set `PREMIERE_TIMEOUT_MS` to `60000` or higher
5. Try `ping` tool to test basic connectivity

</details>

<details>
<summary><strong>AI client can't see tools</strong></summary>

1. Restart the AI client after editing config
2. Verify the path to `dist/index.js` is absolute and correct
3. Run `node dist/index.js` in a terminal to check for startup errors
4. Ensure `npm run build` completed without errors

</details>

<details>
<summary><strong>QE DOM tools fail</strong></summary>

1. QE tools require an active sequence — open one first
2. Some QE operations are index-based and can fail if clips have been reordered
3. Re-query the sequence structure after QE operations

</details>

---

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

---

## License

[MIT](LICENSE) — free for personal and commercial use.
