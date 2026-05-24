// Minimal .env loader — avoids dotenv dep for a 50-line need.
// Reads <repo>/.env if present and merges into process.env (without overwriting
// existing values, so PEXELS_API_KEY=x in shell wins over the file).

import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

let loaded = false;

function findRepoRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  // src/lib/stock/env.ts → ../../../ = repo root
  return join(here, "..", "..", "..");
}

export function loadEnv(): void {
  if (loaded) return;
  loaded = true;

  const envPath = join(findRepoRoot(), ".env");
  if (!existsSync(envPath)) return;

  try {
    const raw = readFileSync(envPath, "utf8");
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      // Strip wrapping quotes if present.
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (key && !(key in process.env)) {
        process.env[key] = value;
      }
    }
  } catch {
    // Silent fail — .env is optional. Caller will see missing token at use site.
  }
}

export function requireEnv(name: string, provider: string): string {
  loadEnv();
  const v = process.env[name];
  if (!v) {
    throw new Error(
      `Missing ${name} in environment. Set it in <repo>/.env or shell. ` +
        `Provider ${provider} requires this token. See .env.example.`,
    );
  }
  return v;
}

export function getOutputDir(): string {
  loadEnv();
  if (process.env.STOCK_OUTPUT_DIR) return process.env.STOCK_OUTPUT_DIR;
  // TGLT default — fallback to ~/Documents if /Volumes/Hi unmounted.
  const tglt = "/Volumes/Hi/SOURCE/_STOCK_API";
  if (existsSync("/Volumes/Hi")) return tglt;
  const home = process.env.HOME || process.env.USERPROFILE || "/tmp";
  return join(home, "Documents", "premiere-stock-api");
}
