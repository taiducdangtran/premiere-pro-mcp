// Iconify adapter — https://iconify.design (api.iconify.design)
// FREE, NO API KEY, 200k+ open-source icons (Material Symbols, Lucide, Tabler,
// Phosphor, Solar, mdi, …). Replaces the paid Icons8 adapter (v1.2.69).
//
// Two-stage, both keyless Node fetch (CEP-safe — unlike Pixabay's spawned curl,
// which the Premiere sandbox blocks):
//   1. SEARCH  → https://api.iconify.design/search?query=&limit=&start=
//                returns ["prefix:name", …] + per-collection license/author.
//   2. DOWNLOAD → Iconify only serves SVG, and Premiere 26.2.2 pops a modal on
//                SVG import (the 26.x bridge can't dismiss it → hang). So we
//                rasterize the SVG to a transparent PNG via wsrv.nl (free,
//                keyless Cloudflare image CDN, plain Node fetch) — PNG imports
//                into Premiere headlessly with no dialog.
//
// Optional tint: append ?color=%23RRGGBB onto the Iconify SVG URL before it goes
// to wsrv.nl. Default leaves the icon at its native color (currentColor → black);
// recolor in Premiere (Lumetri/Tint) if needed.

import {
  StockProvider,
  StockResult,
  SearchOptions,
  StockApiError,
  StockType,
} from "./types.js";

const SEARCH_URL = "https://api.iconify.design/search";

// Default raster size in px. 512 = crisp for 4K overlays/infographics.
const DEFAULT_SIZE = 512;
const PREVIEW_SIZE = 96;

interface IconifyCollectionMeta {
  name?: string;
  author?: { name?: string; url?: string };
  license?: { title?: string; spdx?: string; url?: string };
}

interface IconifySearchResponse {
  icons?: string[]; // ["prefix:name", …]
  total?: number;
  collections?: Record<string, IconifyCollectionMeta>;
}

// Build a wsrv.nl URL that rasterizes an Iconify SVG to a transparent PNG.
// wsrv takes ?url=<host/path, scheme-less, URL-encoded>&w=&h=&output=png.
function pngUrl(prefix: string, name: string, size: number): string {
  // Iconify SVG (scheme-less so wsrv fetches it). encodeURIComponent so a nested
  // ?color=… and the "/" separators survive as the single `url` param value.
  const svg = `api.iconify.design/${prefix}/${name}.svg`;
  return `https://wsrv.nl/?url=${encodeURIComponent(svg)}&w=${size}&h=${size}&fit=contain&output=png`;
}

function splitId(id: string): { prefix: string; name: string } {
  const colon = id.indexOf(":");
  if (colon < 0) {
    throw new StockApiError("iconify", null, `Invalid Iconify id "${id}" — expected "prefix:name" (e.g. "lucide:search").`);
  }
  return { prefix: id.slice(0, colon), name: id.slice(colon + 1) };
}

export const iconify: StockProvider = {
  source: "iconify",
  supports: ["photo"],

  async search(opts: SearchOptions): Promise<StockResult[]> {
    if (opts.type !== "photo") {
      throw new StockApiError(
        "iconify",
        null,
        `Type "${opts.type}" not supported — Iconify provides icons/illustrations as "photo" assets.`,
      );
    }

    const limit = Math.min(opts.limit ?? 20, 100);
    const start = Math.max(0, ((opts.page ?? 1) - 1) * limit);

    const url = new URL(SEARCH_URL);
    url.searchParams.set("query", opts.query);
    url.searchParams.set("limit", String(limit));
    if (start > 0) url.searchParams.set("start", String(start));

    const res = await fetch(url.toString(), { headers: { Accept: "application/json" } });
    if (!res.ok) {
      throw new StockApiError("iconify", res.status, `Iconify search failed: ${res.status} ${res.statusText}`);
    }

    const json = (await res.json()) as IconifySearchResponse;
    const icons = json.icons ?? [];
    const collections = json.collections ?? {};

    return icons.map((full): StockResult => {
      const { prefix, name } = splitId(full);
      const coll = collections[prefix] ?? {};
      const setName = coll.name ?? prefix;
      const licenseTitle = coll.license?.title ?? coll.license?.spdx ?? "open source";
      return {
        id: full, // "prefix:name" — pass back to stock_download
        source: "iconify",
        type: "photo",
        title: name.replace(/-/g, " "),
        download_url: pngUrl(prefix, name, DEFAULT_SIZE),
        preview_url: pngUrl(prefix, name, PREVIEW_SIZE),
        license: `${setName} — ${licenseTitle} (free, open source)`,
        width: DEFAULT_SIZE,
        height: DEFAULT_SIZE,
        ext: "png",
        author: coll.author?.name ?? setName,
        page_url: `https://icon-sets.iconify.design/${prefix}/${name}/`,
      };
    });
  },

  async resolveDownloadUrl(id: string, _type: StockType): Promise<string> {
    // id = "prefix:name" — wsrv PNG URL is stateless, no second API call needed.
    const { prefix, name } = splitId(id);
    return pngUrl(prefix, name, DEFAULT_SIZE);
  },
};
