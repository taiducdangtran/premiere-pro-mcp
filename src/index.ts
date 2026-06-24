#!/usr/bin/env node

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";
import { createDashboard } from "./dashboard.js";
import { cleanupTempDir, getTempDir } from "./bridge/file-bridge.js";
import { ASSET_ROOT } from "./runtime-paths.js";
import { registerMcpClient, installSkills, cleanStaleUxpPanels, type McpClient } from "./install-client.js";
import { checkLicense, activateLicense } from "./license.js";
import { execSync } from "child_process";
import path from "path";

// Bundled assets (scripts/, cep-plugin/) live under ASSET_ROOT, which is the
// package root in dev/npm and the directory beside the executable when running
// as a bun --compile binary. See src/runtime-paths.ts.
const projectRoot = ASSET_ROOT;

// Handle CLI flags
const args = process.argv.slice(2);

if (args.includes("--help") || args.includes("-h")) {
  console.log(`
premiere-pro-mcp — MCP server for Adobe Premiere Pro (465 tools)

Usage:
  premiere-pro-mcp              Start the MCP server (stdio transport)
  premiere-pro-mcp --install       Install CEP plugin + register with MCP client(s)
                                   (Claude Desktop + Claude Code + Antigravity auto-detected)
  premiere-pro-mcp --install --client cursor   (claude | claude-code | cursor | windsurf | antigravity)
  premiere-pro-mcp --install-cep   Install only the CEP plugin into Premiere Pro
  premiere-pro-mcp --activate KEY  Save + validate a license key (one time)
  premiere-pro-mcp --help          Show this help message
  premiere-pro-mcp --version       Show version

Environment variables:
  PREMIERE_TEMP_DIR     Shared temp directory (default: OS temp + /premiere-mcp-bridge)
  PREMIERE_TIMEOUT_MS   Command timeout in ms (default: 30000)

More info: https://github.com/taiducdangtran/premiere-pro-mcp
`);
  process.exit(0);
}

if (args.includes("--version") || args.includes("-v")) {
  const pkg = await import("../package.json", { with: { type: "json" } }).catch(
    () => ({ default: { version: "unknown" } })
  );
  console.log(pkg.default.version);
  process.exit(0);
}

if (args.includes("--activate")) {
  const ai = args.indexOf("--activate");
  await activateLicense(args[ai + 1] || ""); // writes the key, validates, then exits
}

if (args.includes("--install-cep")) {
  const scriptPath = path.join(projectRoot, "scripts", "install-cep.sh");
  console.log("Installing CEP plugin...\n");
  try {
    execSync(`bash "${scriptPath}"`, { stdio: "inherit", cwd: projectRoot });
  } catch {
    console.error("CEP installation failed. Try running manually:");
    console.error(`  bash "${scriptPath}"`);
    process.exit(1);
  }
  process.exit(0);
}

if (args.includes("--install")) {
  // Step 1 — install the CEP bridge plugin (copies it into Premiere's
  // extensions dir and enables PlayerDebugMode for unsigned internal use).
  // --skip-cep re-registers the client only, leaving an existing CEP install
  // (e.g. a dev symlink) untouched.
  if (!args.includes("--skip-cep")) {
    const cepScript = path.join(projectRoot, "scripts", "install-cep.sh");
    console.log("→ Installing CEP bridge plugin...\n");
    try {
      execSync(`bash "${cepScript}" --copy`, { stdio: "inherit", cwd: projectRoot });
    } catch {
      console.error(`CEP install failed. Run manually: bash "${cepScript}" --copy`);
    }
  }

  // Step 2 — register this binary with the chosen MCP client(s).
  const ci = args.indexOf("--client");
  const explicit = ci >= 0 ? (args[ci + 1] as McpClient) : undefined;
  if (
    explicit &&
    !["claude", "claude-code", "cursor", "windsurf", "antigravity"].includes(explicit)
  ) {
    console.error(
      `Unknown --client "${explicit}". Use: claude | claude-code | cursor | windsurf | antigravity.`,
    );
    process.exit(1);
  }

  // No --client given → register every agentic client this product targets,
  // UNCONDITIONALLY, so a fresh machine works no matter the install ORDER.
  // Gating on "the client's config already exists" silently skipped testers who
  // installed before first-launching the client — Claude Code (~/.claude.json)
  // and Claude Code running inside Google's Antigravity IDE (~/.gemini), both
  // hit on Windows June 2026. registerOne only MERGES an mcpServers entry (and
  // creates the file if absent); if a client isn't actually installed nothing
  // reads its config, so writing it is harmless. --client targets just one.
  const clients: McpClient[] = explicit
    ? [explicit]
    : (["claude", "claude-code", "antigravity"] as McpClient[]);

  const registrationFailed: string[] = [];
  for (const client of clients) {
    console.log(`\n→ Registering with ${client}...`);
    try {
      const results = registerMcpClient(client, process.execPath);
      for (const r of results) {
        console.log(`  ${r.created ? "Created" : "Updated"} ${r.configPath}`);
        if (r.backupPath) console.log(`  Backup of previous config: ${r.backupPath}`);
      }
    } catch (e) {
      // A single client's bad/locked config must NOT abort the whole install —
      // doing process.exit(1) here silently skipped Step 3 (skills) AND every
      // client after this one. This bit Windows hardest: Antigravity writes 2–3
      // mcp_config.json files there (vs a single symlink on macOS) and
      // ~/.claude.json can be mid-rewrite, so the odds one file is malformed or
      // locked are much higher. Log it, keep going, surface it at the end.
      registrationFailed.push(client);
      console.error(`  Skipped ${client}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // Step 3 — install the bundled video-editing skills into ~/.claude/skills so
  // they're ready in Claude Code immediately. Best-effort: never fail install.
  let skillsInstalled = 0;
  try {
    const { installed, targets } = installSkills(projectRoot);
    skillsInstalled = installed.length;
    if (installed.length) {
      console.log(`\n→ Installed ${installed.length} video-editing skills → ${targets.join(", ")}`);
    }
  } catch (e) {
    console.error(`  Skill install skipped: ${e instanceof Error ? e.message : String(e)}`);
  }

  // Step 4 — remove stale UXP panel version folders so Premiere shows only the
  // newest (leftover ..._<ver> dirs appear as duplicate panels). Best-effort.
  try {
    const removed = cleanStaleUxpPanels();
    if (removed.length) {
      console.log(`\n→ Removed ${removed.length} stale UXP panel version(s): ${removed.join(", ")}`);
    }
  } catch {
    /* best-effort */
  }

  console.log(`
✓ Install complete.

Next steps:
  1. Restart Premiere Pro → Window > Extensions > MCP Bridge → Start Bridge.
  2. FULLY QUIT and reopen ${clients.join(" + ")} — don't just close the window;
     quit from the system tray / menu so it reloads its config (the app rewrites
     config on exit, so a half-closed app can clobber what was just installed).
     The server appears as "premiere-pro".${skillsInstalled ? `
  3. ${skillsInstalled} video-editing skills are installed — in Claude Code type
     /tglt-video-editing to start.` : ""}${registrationFailed.length ? `

⚠ Could not register: ${registrationFailed.join(", ")} (config missing/locked/invalid
   JSON). Skills + the other clients were still installed. Fix or delete that
   client's config, then re-run:  premiere-pro-mcp --install --skip-cep` : ""}
`);
  process.exit(0);
}

async function main() {
  const bridgeOptions = {
    tempDir: process.env.PREMIERE_TEMP_DIR,
    timeoutMs: process.env.PREMIERE_TIMEOUT_MS
      ? parseInt(process.env.PREMIERE_TIMEOUT_MS, 10)
      : undefined,
  };

  const tempDir = getTempDir(bridgeOptions);
  console.error(`[premiere-pro-mcp] Starting MCP server...`);
  console.error(`[premiere-pro-mcp] Temp directory: ${tempDir}`);

  // Optional license gate — inert for internal builds (no key + enforcement off
  // → returns instantly, no network). See src/license.ts.
  await checkLicense();

  // Clean up any stale files from previous sessions
  cleanupTempDir(bridgeOptions);

  // Start AI Monitor dashboard
  const dashboard = createDashboard();
  const dashPort = process.env.PREMIERE_DASHBOARD_PORT
    ? parseInt(process.env.PREMIERE_DASHBOARD_PORT, 10)
    : 3333;
  try {
    await dashboard.start(dashPort);
    console.error(`[premiere-pro-mcp] AI Monitor: http://localhost:${dashPort}`);
  } catch {
    console.error(`[premiere-pro-mcp] Dashboard unavailable (port ${dashPort} in use — set PREMIERE_DASHBOARD_PORT to change)`);
  }

  const server = createServer(bridgeOptions, dashboard);
  const transport = new StdioServerTransport();

  // Exit when the MCP client disconnects (closes our stdin) instead of lingering
  // as an orphan. Orphaned servers hold the dashboard port + bridge files, so a
  // freshly-spawned instance collides and the client's connection times out.
  // (Hung-duplicate-process bug, Windows, 2026.) Guarded so we exit once.
  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    process.exit(0);
  };
  transport.onclose = shutdown;
  process.stdin.on("end", shutdown);
  process.stdin.on("close", shutdown);
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  await server.connect(transport);
  console.error(`[premiere-pro-mcp] Server connected and ready`);
}

main().catch((err) => {
  console.error("[premiere-pro-mcp] Fatal error:", err);
  process.exit(1);
});
