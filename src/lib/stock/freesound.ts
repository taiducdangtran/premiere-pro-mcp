// Freesound adapter — https://freesound.org/docs/api/
// Supports SFX (primary) + music (secondary). Token via ?token= query param.
// Note: download endpoint requires OAuth2 user auth. V1 returns the
// "preview" URL (full-length OGG preview, free to use under per-sound license)
// as the download_url. For original-format download, wire OAuth2 in V2.

import {
  StockProvider,
  StockResult,
  SearchOptions,
  StockApiError,
  StockType,
} from "./types.js";
import { requireEnv } from "./env.js";

const BASE = "https://freesound.org/apiv2";

interface FreesoundResult {
  id: number;
  name: string;
  username: string;
  duration: number;
  license: string; // license URL
  type: string; // file extension
  previews: {
    "preview-hq-mp3": string;
    "preview-lq-mp3": string;
    "preview-hq-ogg": string;
    "preview-lq-ogg": string;
  };
  url: string; // page URL on freesound.org
}

async function freesoundFetch<T>(path: string, params: Record<string, string>): Promise<T> {
  const key = requireEnv("FREESOUND_API_KEY", "freesound");
  const url = new URL(`${BASE}${path}`);
  url.searchParams.set("token", key);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url);
  if (!res.ok) {
    throw new StockApiError(
      "freesound",
      res.status,
      `GET ${path} failed: ${res.status} ${res.statusText}`,
    );
  }
  return (await res.json()) as T;
}

export const freesound: StockProvider = {
  source: "freesound",
  supports: ["sfx", "music"],

  async search(opts: SearchOptions): Promise<StockResult[]> {
    if (opts.type !== "sfx" && opts.type !== "music") {
      throw new StockApiError(
        "freesound",
        null,
        `Type "${opts.type}" not supported (only sfx / music)`,
      );
    }
    const limit = Math.min(opts.limit ?? 10, 150);
    const page = opts.page ?? 1;
    const fields = "id,name,username,duration,license,type,previews,url";

    const data = await freesoundFetch<{ results: FreesoundResult[] }>(
      "/search/text/",
      {
        query: opts.query,
        page_size: String(limit),
        page: String(page),
        fields,
      },
    );

    return data.results.map((r) => ({
      id: String(r.id),
      source: "freesound" as const,
      type: opts.type,
      title: r.name,
      // V1: use HQ MP3 preview (256kbps). Full-resolution original requires OAuth2.
      download_url: r.previews["preview-hq-mp3"],
      preview_url: r.previews["preview-lq-mp3"],
      license: r.license, // URL string e.g. "https://creativecommons.org/licenses/by/4.0/"
      duration_seconds: r.duration,
      ext: "mp3",
      author: r.username,
      page_url: r.url,
    }));
  },

  async resolveDownloadUrl(id: string, _type: StockType): Promise<string> {
    const r = await freesoundFetch<FreesoundResult>(`/sounds/${id}/`, {
      fields: "previews",
    });
    return r.previews["preview-hq-mp3"];
  },
};
