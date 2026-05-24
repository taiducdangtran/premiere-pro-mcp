// Unsplash adapter — https://unsplash.com/documentation
// Free official REST API. Auth via `Authorization: Client-ID <access-key>` header.
// Rate limit: 50 req/h demo, 5000 req/h production (after app approval).
// Photos only (no video/audio).

import {
  StockProvider,
  StockResult,
  SearchOptions,
  StockApiError,
  StockType,
} from "./types.js";
import { requireEnv } from "./env.js";

const BASE = "https://api.unsplash.com";

interface UnsplashPhoto {
  id: string;
  width: number;
  height: number;
  description: string | null;
  alt_description: string | null;
  urls: {
    raw: string; // base url + customizable transformations
    full: string; // ~2-5MB high-res JPEG
    regular: string; // ~1080px wide
    small: string; // ~400px wide
    thumb: string; // ~200px wide
  };
  user: {
    name: string;
    username: string;
    links: { html: string };
  };
  links: {
    html: string; // photo page on unsplash.com
    download: string; // direct full-res download URL
    download_location: string; // API endpoint to "register" a download (ToS compliance)
  };
}

async function unsplashFetch<T>(path: string, key: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { Authorization: `Client-ID ${key}` },
  });
  if (!res.ok) {
    throw new StockApiError(
      "unsplash",
      res.status,
      `GET ${path} failed: ${res.status} ${res.statusText}`,
    );
  }
  return (await res.json()) as T;
}

function photoToResult(p: UnsplashPhoto): StockResult {
  const title =
    p.description ||
    p.alt_description ||
    `Unsplash photo ${p.id} by ${p.user.name}`;
  return {
    id: p.id,
    source: "unsplash",
    type: "photo",
    title,
    download_url: p.urls.full,
    preview_url: p.urls.small,
    license: "Unsplash License (free commercial, attribution suggested not required)",
    width: p.width,
    height: p.height,
    ext: "jpg",
    author: p.user.name,
    page_url: p.links.html,
  };
}

export const unsplash: StockProvider = {
  source: "unsplash",
  supports: ["photo"],

  async search(opts: SearchOptions): Promise<StockResult[]> {
    if (opts.type !== "photo") {
      throw new StockApiError(
        "unsplash",
        null,
        `Type "${opts.type}" not supported (Unsplash is photos-only)`,
      );
    }
    const key = requireEnv("UNSPLASH_ACCESS_KEY", "unsplash");
    const limit = Math.min(opts.limit ?? 10, 30); // Unsplash caps per_page at 30
    const page = opts.page ?? 1;
    const q = encodeURIComponent(opts.query);
    const data = await unsplashFetch<{ results: UnsplashPhoto[] }>(
      `/search/photos?query=${q}&per_page=${limit}&page=${page}`,
      key,
    );
    return data.results.map(photoToResult);
  },

  async resolveDownloadUrl(id: string, type: StockType): Promise<string> {
    if (type !== "photo") {
      throw new StockApiError("unsplash", null, `Type "${type}" not supported`);
    }
    const key = requireEnv("UNSPLASH_ACCESS_KEY", "unsplash");
    const p = await unsplashFetch<UnsplashPhoto>(`/photos/${id}`, key);
    return p.urls.full;
    // Note: Unsplash ToS recommends GET-pinging p.links.download_location after
    // download to register the use (for attribution stats). Skipped in V1 — adds
    // a 2nd round-trip; OK for personal-scale TGLT use. Add if scaling production.
  },
};
