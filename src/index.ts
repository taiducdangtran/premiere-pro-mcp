#!/usr/bin/env node

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";
import { createDashboard } from "./dashboard.js";
import { cleanupTempDir, getTempDir } from "./bridge/file-bridge.js";
import { ASSET_ROOT } from "./runtime-paths.js";
import { registerMcpClient, type McpClient } from "./install-client.js";
import { checkLicense } from "./license.js";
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
  premiere-pro-mcp --install       Install CEP plugin + register with MCP client
  premiere-pro-mcp --install --client cursor   (claude | cursor | windsurf)
  premiere-pro-mcp --install-cep   Install only the CEP plugin into Premiere Pro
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

  // Step 2 — register this binary with the chosen MCP client.
  const ci = args.indexOf("--client");
  const client = (ci >= 0 ? args[ci + 1] : "claude") as McpClient;
  if (!["claude", "cursor", "windsurf"].includes(client)) {
    console.error(`Unknown --client "${client}". Use: claude | cursor | windsurf.`);
    process.exit(1);
  }
  console.log(`\n→ Registering with ${client}...`);
  try {
    const r = registerMcpClient(client, process.execPath);
    console.log(`  ${r.created ? "Created" : "Updated"} ${r.configPath}`);
    if (r.backupPath) console.log(`  Backup of previous config: ${r.backupPath}`);
  } catch (e) {
    console.error(`  ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }

  console.log(`
✓ Install complete.

Next steps:
  1. Restart Premiere Pro → Window > Extensions > MCP Bridge → Start Bridge.
  2. Restart ${client}. The server appears as "premiere-pro".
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

  await server.connect(transport);
  console.error(`[premiere-pro-mcp] Server connected and ready`);
}

main().catch((err) => {
  console.error("[premiere-pro-mcp] Fatal error:", err);
  process.exit(1);
});
