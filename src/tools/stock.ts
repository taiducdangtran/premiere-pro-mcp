// stock_search + stock_download MCP tools — V1 covering Pexels + Freesound.
// stock_search does outbound HTTP only. stock_download additionally queries
// the Premiere bridge to discover the active project folder so downloads land
// next to the project for easy management (TGLT v1.2.61 convention).

import { mkdirSync, createWriteStream } from "node:fs";
import { join, dirname } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { BridgeOptions, CommandResult, sendCommand } from "../bridge/file-bridge.js";
import { buildToolScript } from "../bridge/script-builder.js";
import { pexels } from "../lib/stock/pexels.js";
import { pixabay } from "../lib/stock/pixabay.js";
import { freesound } from "../lib/stock/freesound.js";
import { unsplash } from "../lib/stock/unsplash.js";
import { iconify } from "../lib/stock/iconify.js";
import { mixkit } from "../lib/stock/mixkit.js";
import { getOutputDir } from "../lib/stock/env.js";
import {
  StockProvider,
  StockResult,
  StockSource,
  StockType,
  StockApiError,
} from "../lib/stock/types.js";

const PROVIDERS: Record<StockSource, StockProvider> = {
  pexels,
  pixabay,
  freesound,
  unsplash,
  iconify,
  mixkit,
};

/**
 * Default routing: which provider to try first for each asset type.
 *
 * v1.2.63: Pixabay re-added to auto routing for sfx/music only (Freesound primary).
 * Pixabay now routes requests through a curl subprocess instead of Node fetch —
 * macOS curl (LibreSSL) has a different TLS fingerprint than Node, which avoids
 * Cloudflare's bot challenge. curl-impersonate (Chrome fingerprint) is preferred
 * when installed: brew install curl-impersonate
 *
 * Pixabay stays OUT of auto-route for photo/video (Pexels/Unsplash are cleaner
 * for product shots). Set source="pixabay" explicitly to query it for photos/video.
 *
 * Pexels covers video + photo. Freesound covers sfx + music (has a music tag).
 * Iconify is explicitly-selected only (source="iconify" + type="photo").
 */
const AUTO_ROUTE: Record<StockType, StockSource[]> = {
  video: ["pexels"],
  // Photo: Pexels first (more product/commercial style, license clean), Unsplash
  // second (more lifestyle/artistic). Set aggregate=true to query both.
  photo: ["pexels", "unsplash"],
  // sfx/music: Freesound first, then Mixkit (keyless, CEP-safe) before Pixabay (dead in CEP).
  sfx: ["freesound", "mixkit", "pixabay"],
  music: ["freesound", "mixkit", "pixabay"],
};

function ok(data: unknown): CommandResult {
  return { success: true, data };
}

function fail(error: string, extras?: Record<string, unknown>): CommandResult {
  return { success: false, error, ...(extras ?? {}) };
}

async function safeSearch(
  provider: StockProvider,
  query: string,
  type: StockType,
  limit: number,
  page: number,
): Promise<{ results: StockResult[]; error?: string }> {
  try {
    const results = await provider.search({ query, type, limit, page });
    return { results };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { results: [], error: msg };
  }
}

function safeFilename(input: string, fallback: string): string {
  const base = input
    .replace(/[^a-zA-Z0-9-_\. ]+/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 100);
  return base || fallback;
}

/**
 * Query the Premiere bridge for the active project file path. Returns the
 * directory portion (caller appends `_STOCK/<source>/<type>/`). Returns null
 * if no project open, bridge timeout, or any error — caller falls back to the
 * env-configured global output dir.
 */
async function getActiveProjectDir(
  bridgeOptions: BridgeOptions,
): Promise<string | null> {
  const script = buildToolScript(`
    var p = (app.project && app.project.path) ? app.project.path : null;
    return __result({ projectPath: p });
  `);
  try {
    const result = await sendCommand(script, { ...bridgeOptions, timeoutMs: 4000 });
    if (result.success && result.data && typeof result.data === "object") {
      const projectPath = (result.data as { projectPath?: string }).projectPath;
      if (projectPath && typeof projectPath === "string" && projectPath.length > 0) {
        return dirname(projectPath);
      }
    }
  } catch {
    // Bridge unavailable / Premiere not running — silent fallback to global dir.
  }
  return null;
}

async function downloadToFile(url: string, destPath: string): Promise<number> {
  const res = await fetch(url);
  if (!res.ok || !res.body) {
    throw new Error(`Download HTTP ${res.status} ${res.statusText} for ${url}`);
  }
  mkdirSync(dirname(destPath), { recursive: true });
  const fileStream = createWriteStream(destPath);
  // Node's fetch returns a web ReadableStream; convert and pipe.
  await pipeline(Readable.fromWeb(res.body as never), fileStream);
  // Return bytes (rough) — caller can stat for exact.
  const lengthHeader = res.headers.get("content-length");
  return lengthHeader ? Number(lengthHeader) : 0;
}

export function getStockTools(bridgeOptions: BridgeOptions) {
  return {
    stock_search: {
      description:
        "Search free stock libraries (Pexels, Unsplash, Iconify, Freesound, Mixkit) for video, photo, icon, music, or SFX. " +
        "Returns up to `limit` results. Use `source=auto` (default) — video → Pexels; photo → Pexels then Unsplash (set `aggregate=true` to query both for variety); sfx/music → Freesound then Mixkit. " +
        "Mixkit (source='mixkit') is FREE + keyless (no API token) for SFX + music via an HTML scrape that works inside Premiere's CEP sandbox (unlike Pixabay); Mixkit Free License (use in projects OK, no standalone redistribution). Mixkit video is NOT exposed (full-res is account-gated; Pexels covers free HD/4K video). " +
        "For icons use `source='iconify'` with `type='photo'` — 200k+ open-source icons (Material Symbols, Lucide, Tabler, Phosphor, Solar, mdi, …), FREE, no API key. Returned `id` is `prefix:name` (e.g. 'lucide:search'); download_url is a transparent PNG (rasterized from the Iconify SVG via wsrv.nl) that imports into Premiere with no dialog. " +
        "Returns array of `{ id, source, type, title, download_url, preview_url, license, width, height, duration_seconds, author, page_url }` — caller picks one and passes `id` + `source` + `type` to `stock_download`. " +
        "Requires API tokens in <repo>/.env (PEXELS_API_KEY, UNSPLASH_ACCESS_KEY, FREESOUND_API_KEY). Iconify needs no key. " +
        "Limitations: " +
        "(1) Pixabay uses a curl subprocess and is BLOCKED inside Premiere's CEP sandbox (spawned-process network reset, exit 56) — effectively unavailable here; Pexels/Unsplash/Freesound cover its use cases. " +
        "(2) Pixabay not in auto-route for photo/video (use source='pixabay' explicitly); in auto-route as sfx/music fallback. " +
        "(3) Freesound returns HQ MP3 preview URL (free, ~256kbps); original-format WAV/FLAC needs OAuth2 (planned V2). " +
        "(4) Envato not yet supported (requires subscription). " +
        "(5) Unsplash is photos-only (no video/audio). " +
        "(6) Iconify is icon source only (type='photo'); icons render at their native color (currentColor→black) — recolor in Premiere (Lumetri/Tint) if needed.",
      parameters: {
        type: "object" as const,
        properties: {
          query: {
            type: "string",
            description: "Search keywords (English usually works best across all 3 providers).",
          },
          type: {
            type: "string",
            enum: ["video", "photo", "music", "sfx"],
            description: "Asset type. Affects which providers are queried and what's returned.",
          },
          source: {
            type: "string",
            enum: ["auto", "pexels", "pixabay", "freesound", "unsplash", "iconify", "mixkit"],
            description:
              "Provider to query. 'auto' (default) tries best-match provider for the type, then fallback. " +
              "Set explicit (e.g. 'iconify', 'mixkit') to bypass router. Iconify requires type='photo'; Mixkit supports sfx/music.",
          },
          limit: {
            type: "number",
            description: "Max results per provider (default 10, max 80 for Pexels/Freesound, 200 for Pixabay).",
          },
          page: {
            type: "number",
            description: "Page index for pagination (default 1).",
          },
          aggregate: {
            type: "boolean",
            description:
              "If true with source=auto, query ALL supporting providers and merge results (useful for variety). Default false (stop after first success).",
          },
        },
        required: ["query", "type"],
      },
      handler: async (args: Record<string, unknown>): Promise<CommandResult> => {
        const query = String(args.query ?? "").trim();
        const type = args.type as StockType;
        const source = (args.source as StockSource | "auto" | undefined) ?? "auto";
        const limit = typeof args.limit === "number" ? args.limit : 10;
        const page = typeof args.page === "number" ? args.page : 1;
        const aggregate = !!args.aggregate;

        if (!query) return fail("query is required");
        if (!["video", "photo", "music", "sfx"].includes(type)) {
          return fail(`Unsupported type: ${type}`);
        }

        // Determine provider chain.
        let chain: StockSource[];
        if (source === "auto") {
          chain = AUTO_ROUTE[type];
        } else {
          if (!(source in PROVIDERS)) return fail(`Unknown source: ${source}`);
          chain = [source];
        }

        // Filter chain to providers that actually support this type.
        chain = chain.filter((src) => PROVIDERS[src].supports.includes(type));
        if (chain.length === 0) {
          return fail(`No provider supports type "${type}"`);
        }

        const errors: Record<string, string> = {};
        const allResults: StockResult[] = [];

        for (const src of chain) {
          const { results, error } = await safeSearch(
            PROVIDERS[src],
            query,
            type,
            limit,
            page,
          );
          if (error) errors[src] = error;
          if (results.length > 0) {
            allResults.push(...results);
            if (!aggregate) break;
          }
        }

        if (allResults.length === 0) {
          return fail(
            `No results from any provider. ${Object.keys(errors).length > 0 ? "Errors: " + JSON.stringify(errors) : ""}`,
            { providersAttempted: chain, errors },
          );
        }

        return ok({
          results: allResults,
          count: allResults.length,
          providersAttempted: chain,
          providersWithErrors: Object.keys(errors),
          errors: Object.keys(errors).length > 0 ? errors : undefined,
        });
      },
    },

    stock_download: {
      description:
        "Download a stock asset by ID (from `stock_search` results) to local disk. " +
        "DEFAULT (v1.2.61): saves into `<active-project-dir>/_STOCK/<source>/<type>/` — i.e. next to the currently open Premiere project for easy management. " +
        "Falls back (in order): explicit `output_dir` param > STOCK_OUTPUT_DIR env > /Volumes/Hi/SOURCE/_STOCK_API > ~/Documents/premiere-stock-api. " +
        "Returns `{ path, sizeBytes, source, ext, savedInto }` — `savedInto` is one of `project|env|tglt-default|home-fallback`. " +
        "Pass `path` to `import_media` for Premiere ingest.",
      parameters: {
        type: "object" as const,
        properties: {
          id: {
            type: "string",
            description: "Asset ID from a previous stock_search result.",
          },
          source: {
            type: "string",
            enum: ["pexels", "pixabay", "freesound", "unsplash", "iconify", "mixkit"],
            description: "Provider that returned the asset (must match stock_search result.source).",
          },
          type: {
            type: "string",
            enum: ["video", "photo", "music", "sfx"],
            description: "Asset type (must match stock_search result.type).",
          },
          download_url: {
            type: "string",
            description:
              "Optional: direct URL from stock_search result.download_url. " +
              "If provided, skips the resolve-by-id round trip (faster). Omit to re-resolve.",
          },
          output_filename: {
            type: "string",
            description:
              "Optional custom filename (without extension). Default: '<source>_<id>'. Extension auto-appended.",
          },
          output_dir: {
            type: "string",
            description:
              "Optional override of output directory. Default: STOCK_OUTPUT_DIR env or /Volumes/Hi/SOURCE/_STOCK_API/<source>/<type>/",
          },
        },
        required: ["id", "source", "type"],
      },
      handler: async (args: Record<string, unknown>): Promise<CommandResult> => {
        const id = String(args.id ?? "").trim();
        const source = args.source as StockSource;
        const type = args.type as StockType;
        const downloadUrlHint = args.download_url as string | undefined;
        const outputFilename = args.output_filename as string | undefined;
        const outputDirOverride = args.output_dir as string | undefined;

        if (!id) return fail("id is required");
        if (!(source in PROVIDERS)) return fail(`Unknown source: ${source}`);

        const provider = PROVIDERS[source];

        // Resolve final URL.
        let url: string;
        try {
          url =
            downloadUrlHint && downloadUrlHint.startsWith("http")
              ? downloadUrlHint
              : await provider.resolveDownloadUrl(id, type);
        } catch (e) {
          const msg = e instanceof StockApiError ? e.message : String(e);
          return fail(`Failed to resolve download URL: ${msg}`);
        }

        // Pick extension from URL (or default by type).
        const urlExtMatch = url.match(/\.([a-zA-Z0-9]{2,4})(?:\?|$)/);
        const extFromUrl = urlExtMatch ? urlExtMatch[1].toLowerCase() : null;
        const fallbackExt: Record<StockType, string> = {
          video: "mp4",
          photo: "jpg",
          music: "mp3",
          sfx: "mp3",
        };
        const ext = extFromUrl || fallbackExt[type];

        // Resolve base directory. Priority:
        //   1. Explicit output_dir param (user override).
        //   2. Active Premiere project dir (default v1.2.61 — TGLT "save next to project" rule).
        //   3. STOCK_OUTPUT_DIR env var.
        //   4. /Volumes/Hi/SOURCE/_STOCK_API/ (TGLT shared cache).
        //   5. ~/Documents/premiere-stock-api/ (final fallback).
        let baseDir: string;
        let savedInto: string;
        if (outputDirOverride) {
          baseDir = outputDirOverride;
          savedInto = "override";
        } else {
          const projectDir = await getActiveProjectDir(bridgeOptions);
          if (projectDir) {
            baseDir = join(projectDir, "_STOCK", source, type);
            savedInto = "project";
          } else {
            baseDir = join(getOutputDir(), source, type);
            // getOutputDir() picks STOCK_OUTPUT_DIR env > /Volumes/Hi default > $HOME.
            savedInto = process.env.STOCK_OUTPUT_DIR
              ? "env"
              : baseDir.startsWith("/Volumes/Hi/")
                ? "tglt-default"
                : "home-fallback";
          }
        }
        const filenameBase = safeFilename(
          outputFilename || `${source}_${id}`,
          `${source}_${id}`,
        );
        const destPath = join(baseDir, `${filenameBase}.${ext}`);

        // Download.
        let sizeBytes: number;
        try {
          sizeBytes = await downloadToFile(url, destPath);
        } catch (e) {
          return fail(`Download failed: ${e instanceof Error ? e.message : String(e)}`);
        }

        return ok({
          path: destPath,
          sizeBytes,
          source,
          type,
          ext,
          id,
          savedInto,
          hint:
            savedInto === "project"
              ? "Saved next to active Premiere project. Pass `path` to mcp__premiere-pro__import_media to ingest."
              : savedInto === "override"
                ? "Saved to caller-provided output_dir. Pass `path` to import_media to ingest."
                : `Saved to ${savedInto} fallback (no active project detected). Pass \`path\` to import_media to ingest.`,
        });
      },
    },
  };
}
