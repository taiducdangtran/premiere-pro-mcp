// Registers this MCP server binary with a desktop MCP client by merging an
// entry into the client's JSON config. Runs inside the compiled binary's
// embedded runtime, so the target machine needs neither Node nor Python.
//
// Invoked by `premiere-pro-mcp --install [--client claude|cursor|windsurf]`.
// See docs/plans/distribution-packaging.md.

import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  copyFileSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";

export type McpClient = "claude" | "cursor" | "windsurf";

const SERVER_KEY = "premiere-pro";

/** Resolve the client config file path for the current OS. */
export function clientConfigPath(client: McpClient): string {
  // Test/override hook.
  const override = process.env.PPMCP_CLIENT_CONFIG;
  if (override) return override;

  const home = homedir();
  const isWin = process.platform === "win32";
  const appData = process.env.APPDATA || join(home, "AppData", "Roaming");

  switch (client) {
    case "claude":
      return isWin
        ? join(appData, "Claude", "claude_desktop_config.json")
        : join(
            home,
            "Library",
            "Application Support",
            "Claude",
            "claude_desktop_config.json",
          );
    case "cursor":
      return join(home, ".cursor", "mcp.json");
    case "windsurf":
      return join(home, ".codeium", "windsurf", "mcp_config.json");
  }
}

export interface RegisterResult {
  configPath: string;
  created: boolean;
  backupPath?: string;
}

/**
 * Merge `{ mcpServers: { "premiere-pro": { command: binPath } } }` into the
 * client config without disturbing other servers. Backs up any existing file.
 */
export function registerMcpClient(
  client: McpClient,
  binPath: string,
): RegisterResult {
  const configPath = clientConfigPath(client);
  const dir = dirname(configPath);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

  let config: Record<string, unknown> = {};
  let created = true;
  let backupPath: string | undefined;

  if (existsSync(configPath)) {
    created = false;
    backupPath = `${configPath}.bak`;
    copyFileSync(configPath, backupPath);
    try {
      const raw = readFileSync(configPath, "utf8").trim();
      config = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    } catch {
      throw new Error(
        `Existing config at ${configPath} is not valid JSON. A backup was ` +
          `written to ${backupPath}. Fix or remove it, then re-run --install.`,
      );
    }
  }

  const servers =
    (config.mcpServers as Record<string, unknown> | undefined) ?? {};
  servers[SERVER_KEY] = { command: binPath };
  config.mcpServers = servers;

  writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");
  return { configPath, created, backupPath };
}
