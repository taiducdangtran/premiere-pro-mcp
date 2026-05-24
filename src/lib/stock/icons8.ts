// Icons8 adapter — https://icons8.com/api/
// Supports icons + 3D illustrations as "photo" assets. Requires ICONS8_API_KEY.
// Attribution required: "Icon by Icons8" with link to https://icons8.com when used.
//
// PNG CDN URL is public and keyless: https://img.icons8.com/{platform}/{size}/{commonName}.png
// API key is only needed for search (finding icon commonName by query).

import {
  StockProvider,
  StockResult,
  SearchOptions,
  StockApiError,
  StockType,
} from "./types.js";
import { requireEnv } from "./env.js";

const SEARCH_BASE = "https://api.icons8.com/api/iconsets/v5/search";
const CDN_BASE = "https://img.icons8.com";

// Default download size in px. 256 = good quality for Premiere overlays/infographics.
const DEFAULT_SIZE = 256;

// Style groups mapped to short labels for query filtering.
// "3d-fluency" = 3D illustrations (the plan requirement); "ios" = flat minimal;
// "fluent" = Microsoft Fluent; "color" = colorful flat.
const STYLE_PLATFORMS: Record<string, string> = {
  "3d": "3d-fluency",
  "3d-fluency": "3d-fluency",
  ios: "ios",
  fluent: "fluent",
  color: "color",
  material: "material",
  windows: "windows10",
};

interface Icons8Icon {
  id: string | number;
  name: string;
  commonName: string;
  category?: string;
  subcategory?: string;
  platform: string; // e.g. "ios11", "fluent", "3d-fluency"
  seoDescription?: string;
  isFree?: boolean;
  premium?: boolean;
}

interface Icons8SearchResponse {
  success?: boolean;
  icons?: Icons8Icon[];
  data?: Icons8Icon[];
}

function cdnUrl(platform: string, commonName: string, size: number): string {
  if (platform === "3d-fluency") {
    // 3D illustrations: no hex color, different URL structure.
    return `${CDN_BASE}/3d-fluency/${size}/${commonName}.png`;
  }
  // Flat icons default to black (#000000). Caller can request `color` platform for colorful variants.
  return `${CDN_BASE}/${platform}/${size}/000000/${commonName}.png`;
}

function previewUrl(platform: string, commonName: string): string {
  return cdnUrl(platform, commonName, 64);
}

function iconToResult(icon: Icons8Icon, size: number): StockResult {
  const title = icon.name || icon.commonName || `Icons8 icon ${icon.id}`;
  const platform = icon.platform || "fluent";
  return {
    id: `${platform}/${icon.commonName}`,
    source: "icons8",
    type: "photo",
    title,
    download_url: cdnUrl(platform, icon.commonName, size),
    preview_url: previewUrl(platform, icon.commonName),
    license:
      "Icons8 Free License — attribution required: 'Icon by Icons8' (https://icons8.com)",
    ext: "png",
    author: "Icons8",
    page_url: `https://icons8.com/icons/set/${encodeURIComponent(icon.commonName)}`,
  };
}

export const icons8: StockProvider = {
  source: "icons8",
  supports: ["photo"],

  async search(opts: SearchOptions): Promise<StockResult[]> {
    if (opts.type !== "photo") {
      throw new StockApiError(
        "icons8",
        null,
        `Type "${opts.type}" not supported — Icons8 provides icons and illustrations as "photo" assets.`,
      );
    }

    const token = requireEnv("ICONS8_API_KEY", "icons8");
    const limit = Math.min(opts.limit ?? 20, 100);
    const offset = ((opts.page ?? 1) - 1) * limit;

    // Parse optional style prefix from query: "3d home" → style=3d-fluency, term="home"
    let term = opts.query;
    let platformFilter: string | null = null;

    const styleMatch = term.match(/^(3d(?:-fluency)?|ios|fluent|color|material|windows)\s+(.+)/i);
    if (styleMatch) {
      const styleKey = styleMatch[1].toLowerCase();
      platformFilter = STYLE_PLATFORMS[styleKey] ?? null;
      term = styleMatch[2].trim();
    }

    const url = new URL(SEARCH_BASE);
    url.searchParams.set("term", term);
    url.searchParams.set("amount", String(limit));
    url.searchParams.set("offset", String(offset));
    url.searchParams.set("token", token);
    // Request only free icons.
    url.searchParams.set("premium", "0");

    const res = await fetch(url.toString(), {
      headers: { Accept: "application/json" },
    });

    if (!res.ok) {
      throw new StockApiError(
        "icons8",
        res.status,
        `Icons8 search failed: ${res.status} ${res.statusText}`,
      );
    }

    const json = (await res.json()) as Icons8SearchResponse;
    const icons: Icons8Icon[] = json.icons ?? json.data ?? [];

    // Filter by platform style if specified.
    const filtered = platformFilter
      ? icons.filter((i) => i.platform === platformFilter)
      : icons;

    // Prefer 3D illustrations if query contains "3D" hint.
    const sorted =
      !platformFilter && /3d|illustration/i.test(opts.query)
        ? [
            ...filtered.filter((i) => i.platform === "3d-fluency"),
            ...filtered.filter((i) => i.platform !== "3d-fluency"),
          ]
        : filtered;

    return sorted.map((icon) => iconToResult(icon, DEFAULT_SIZE));
  },

  async resolveDownloadUrl(id: string, _type: StockType): Promise<string> {
    // id = "{platform}/{commonName}" — CDN URL is stateless, no second API call needed.
    const slash = id.indexOf("/");
    if (slash < 0) {
      throw new StockApiError("icons8", null, `Invalid Icons8 id: "${id}" — expected "platform/commonName"`);
    }
    const platform = id.slice(0, slash);
    const commonName = id.slice(slash + 1);
    return cdnUrl(platform, commonName, DEFAULT_SIZE);
  },
};
