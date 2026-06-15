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
  readdirSync,
  cpSync,
  rmSync,
  lstatSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";

export type McpClient =
  | "claude"
  | "claude-code"
  | "cursor"
  | "windsurf"
  | "antigravity";

const SERVER_KEY = "premiere-pro";

/**
 * Resolve EVERY config file we should register this server into for the given
 * client on the current OS. Usually one path — but Claude Desktop on Windows
 * ships in two flavours whose config lives in different places:
 *
 *   - Classic standalone installer →  %APPDATA%\Claude\claude_desktop_config.json
 *   - Microsoft Store (MSIX) build  →  %APPDATA% is virtualised into the package
 *       sandbox, so the live config the app actually reads is
 *       %LOCALAPPDATA%\Packages\Claude_<publisherId>\LocalCache\Roaming\Claude\
 *       claude_desktop_config.json
 *
 * Writing only to the classic path (the old behaviour) silently no-ops for Store
 * users: the app reads from its sandbox and never sees the server, so it shows
 * "No MCP servers configured" even though install reported success. We discover
 * the Store package by globbing Claude* under Packages rather than hardcoding
 * the publisher hash, which can differ between builds/regions/machines.
 */
export function clientConfigPaths(client: McpClient): string[] {
  // Test/override hook — force a single explicit target.
  const override = process.env.PPMCP_CLIENT_CONFIG;
  if (override) return [override];

  const home = homedir();
  const isWin = process.platform === "win32";

  switch (client) {
    case "claude":
      if (!isWin) {
        return [
          join(
            home,
            "Library",
            "Application Support",
            "Claude",
            "claude_desktop_config.json",
          ),
        ];
      }
      return claudeWindowsConfigTargets(home);
    case "claude-code":
      // Claude Code (CLI + IDE extension) keeps user-scoped MCP servers in a
      // top-level `mcpServers` object inside ~/.claude.json — NOT the Desktop
      // config. Same file on every OS.
      return [join(home, ".claude.json")];
    case "cursor":
      return [join(home, ".cursor", "mcp.json")];
    case "windsurf":
      return [join(home, ".codeium", "windsurf", "mcp_config.json")];
    case "antigravity":
      return antigravityConfigTargets(home);
  }
}

/**
 * Google's Antigravity IDE stores its MCP config under ~/.gemini. WHERE exactly
 * differs by platform:
 *   - macOS/Linux: ~/.gemini/antigravity/mcp_config.json — a symlink whose real
 *       target is ~/.gemini/config/mcp_config.json. writeFileSync follows it and
 *       lands on the file the IDE panel reads. (Verified June 2026.)
 *   - Windows: no symlinks. The IDE reads the real ~/.gemini\config dir AND the
 *       per-IDE state dir ~/.gemini\antigravity-ide. (Tester-confirmed June 2026 —
 *       writing only the macOS `antigravity` path silently no-ops on Windows.)
 * We write to every applicable target so the server appears regardless of build.
 */
function antigravityConfigTargets(home: string): string[] {
  const gem = join(home, ".gemini");
  if (process.platform === "win32") {
    const targets = [
      join(gem, "config", "mcp_config.json"),
      join(gem, "antigravity-ide", "mcp_config.json"),
    ];
    // Some builds also use a plain `antigravity` dir — write it when present.
    if (existsSync(join(gem, "antigravity"))) {
      targets.push(join(gem, "antigravity", "mcp_config.json"));
    }
    return targets;
  }
  return [join(gem, "antigravity", "mcp_config.json")];
}

/** True if Claude Code's user config exists (i.e. the CLI/IDE has run here). */
export function hasClaudeCode(): boolean {
  return existsSync(join(homedir(), ".claude.json"));
}

/** True if Google's Antigravity IDE has a config dir here (~/.gemini). */
export function hasAntigravity(): boolean {
  return existsSync(join(homedir(), ".gemini"));
}

/** Windows-only: every Claude Desktop config we should write to. */
function claudeWindowsConfigTargets(home: string): string[] {
  const appData = process.env.APPDATA || join(home, "AppData", "Roaming");
  const localAppData =
    process.env.LOCALAPPDATA || join(home, "AppData", "Local");
  const classic = join(appData, "Claude", "claude_desktop_config.json");

  // Microsoft Store build: find any installed Claude package sandbox.
  const storeTargets: string[] = [];
  const packagesDir = join(localAppData, "Packages");
  if (existsSync(packagesDir)) {
    let entries: string[] = [];
    try {
      entries = readdirSync(packagesDir);
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      // e.g. "Claude_pzs8sxrjxfjjc" — match the family-name prefix, not the
      // volatile publisher hash after the underscore.
      if (!entry.startsWith("Claude")) continue;
      storeTargets.push(
        join(
          packagesDir,
          entry,
          "LocalCache",
          "Roaming",
          "Claude",
          "claude_desktop_config.json",
        ),
      );
    }
  }

  if (storeTargets.length === 0) {
    // Classic-only (or app not yet installed): preserve original behaviour.
    return [classic];
  }
  // Store build present. Also keep the classic path when that app is installed
  // too, so a user with both flavours is covered — but don't litter an unused
  // config into %APPDATA%\Claude when only the Store build exists.
  const targets = [...storeTargets];
  if (existsSync(dirname(classic))) targets.push(classic);
  return targets;
}

/** Back-compat single-path resolver (first resolved target). */
export function clientConfigPath(client: McpClient): string {
  return clientConfigPaths(client)[0];
}

export interface RegisterResult {
  configPath: string;
  created: boolean;
  backupPath?: string;
}

/** The `mcpServers` value to write, in the shape each client expects. */
function serverEntry(client: McpClient, binPath: string): Record<string, unknown> {
  // Claude Code validates entries against a stdio/sse/http schema, so it wants
  // an explicit type + args. Desktop/cursor/windsurf accept the bare command.
  if (client === "claude-code") {
    return { type: "stdio", command: binPath, args: [] };
  }
  return { command: binPath };
}

/** Merge the server entry into one config file, backing up any existing one. */
function registerOne(
  configPath: string,
  entry: Record<string, unknown>,
): RegisterResult {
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
  servers[SERVER_KEY] = entry;
  config.mcpServers = servers;

  writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");
  return { configPath, created, backupPath };
}

/**
 * Merge `{ mcpServers: { "premiere-pro": … } }` into EVERY resolved client
 * config without disturbing other servers (or sibling keys like `preferences`
 * / Claude Code's `projects`). Backs up each existing file. Returns one result
 * per config written.
 */
export function registerMcpClient(
  client: McpClient,
  binPath: string,
): RegisterResult[] {
  const entry = serverEntry(client, binPath);
  return clientConfigPaths(client).map((p) => registerOne(p, entry));
}

export interface SkillInstallResult {
  installed: string[];
  skillsDir: string;
  sourceDir: string;
}

/**
 * Copy the video-editing skills bundled beside the binary (`<assetRoot>/skills/`)
 * into the user's Claude skills dir (`~/.claude/skills/<name>/`), so they're ready
 * to use right after install. Only real skill folders (a dir containing SKILL.md)
 * are copied — loose docs and symlinks are skipped. Each bundled skill is replaced
 * on every install (so updates land); any OTHER skills already in the dir are left
 * untouched. No-op when the build shipped no `skills/` folder.
 */
export function installSkills(assetRoot: string): SkillInstallResult {
  const sourceDir = join(assetRoot, "skills");
  const skillsDir = join(homedir(), ".claude", "skills");
  const installed: string[] = [];
  if (!existsSync(sourceDir)) return { installed, skillsDir, sourceDir };

  let entries: string[] = [];
  try {
    entries = readdirSync(sourceDir);
  } catch {
    return { installed, skillsDir, sourceDir };
  }

  if (!existsSync(skillsDir)) mkdirSync(skillsDir, { recursive: true });

  for (const name of entries) {
    const src = join(sourceDir, name);
    let st;
    try {
      st = lstatSync(src);
    } catch {
      continue;
    }
    // Real directories only — lstat means a symlink reports isDirectory()=false,
    // so a stray self-referential symlink can never be followed/copied.
    if (!st.isDirectory()) continue;
    if (!existsSync(join(src, "SKILL.md"))) continue;

    const dest = join(skillsDir, name);
    try {
      // rm -rf on the dest first: if it's an old copy it's replaced cleanly; if
      // it's a symlink (e.g. a dev checkout) only the link is removed, never its
      // target. Then copy the bundled skill in.
      rmSync(dest, { recursive: true, force: true });
      cpSync(src, dest, { recursive: true });
      installed.push(name);
    } catch {
      /* best-effort per skill — one bad skill must not abort install */
    }
  }
  return { installed, skillsDir, sourceDir };
}
