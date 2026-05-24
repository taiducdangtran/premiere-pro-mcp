// Pixabay adapter — https://pixabay.com/api/docs/
// Supports photo, video, music, and SFX. Single API endpoint with `?key=`.

import {
  StockProvider,
  StockResult,
  SearchOptions,
  StockApiError,
  StockType,
} from "./types.js";
import { requireEnv } from "./env.js";

interface PixabayImage {
  id: number;
  largeImageURL: string;
  previewURL: string;
  tags: string;
  user: string;
  imageWidth: number;
  imageHeight: number;
  pageURL: string;
}

interface PixabayVideoSize {
  url: string;
  width: number;
  height: number;
  size: number;
}

interface PixabayVideoHit {
  id: number;
  tags: string;
  duration: number;
  user: string;
  pageURL: string;
  picture_id: string;
  videos: { large?: PixabayVideoSize; medium?: PixabayVideoSize; small?: PixabayVideoSize };
}

interface PixabayAudioHit {
  id: number;
  tags: string;
  user: string;
  pageURL: string;
  duration: number;
  audio: string; // mp3 url
  preview: string;
}

// Pixabay sits behind Cloudflare anti-bot and rejects the default Node fetch
// User-Agent with HTTP 403. Send a browser UA + Accept header so the request
// looks like a normal API client.
const PIXABAY_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  Accept: "application/json",
};

async function pixabayFetch<T>(endpoint: string, params: Record<string, string>): Promise<T> {
  const key = requireEnv("PIXABAY_API_KEY", "pixabay");
  const url = new URL(`https://pixabay.com/api/${endpoint}`);
  url.searchParams.set("key", key);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: PIXABAY_HEADERS });
  if (!res.ok) {
    throw new StockApiError(
      "pixabay",
      res.status,
      `GET ${endpoint} failed: ${res.status} ${res.statusText}`,
    );
  }
  return (await res.json()) as T;
}

function pickBestPixabayVideo(v: PixabayVideoHit): PixabayVideoSize | null {
  return v.videos.large || v.videos.medium || v.videos.small || null;
}

export const pixabay: StockProvider = {
  source: "pixabay",
  supports: ["photo", "video", "music", "sfx"],

  async search(opts: SearchOptions): Promise<StockResult[]> {
    const limit = Math.min(opts.limit ?? 10, 200);
    const page = opts.page ?? 1;
    const params = {
      q: opts.query,
      per_page: String(limit),
      page: String(page),
      safesearch: "true",
    };

    if (opts.type === "photo") {
      const data = await pixabayFetch<{ hits: PixabayImage[] }>("", params);
      return data.hits.map((h) => ({
        id: String(h.id),
        source: "pixabay" as const,
        type: "photo" as const,
        title: h.tags || `Pixabay photo ${h.id}`,
        download_url: h.largeImageURL,
        preview_url: h.previewURL,
        license: "Pixabay Content License (free commercial, no attribution required)",
        width: h.imageWidth,
        height: h.imageHeight,
        ext: "jpg",
        author: h.user,
        page_url: h.pageURL,
      }));
    }

    if (opts.type === "video") {
      const data = await pixabayFetch<{ hits: PixabayVideoHit[] }>("videos/", params);
      const out: StockResult[] = [];
      for (const h of data.hits) {
        const file = pickBestPixabayVideo(h);
        if (!file) continue;
        out.push({
          id: String(h.id),
          source: "pixabay",
          type: "video",
          title: h.tags || `Pixabay video ${h.id}`,
          download_url: file.url,
          preview_url: `https://i.vimeocdn.com/video/${h.picture_id}_295x166.jpg`,
          license: "Pixabay Content License (free commercial, no attribution required)",
          width: file.width,
          height: file.height,
          duration_seconds: h.duration,
          ext: "mp4",
          author: h.user,
          page_url: h.pageURL,
        });
      }
      return out;
    }

    if (opts.type === "music" || opts.type === "sfx") {
      // Pixabay audio endpoint — same params, returns mp3 url.
      // Note: Pixabay separates music vs sfx via the search query, not the API.
      // We add a hint to the query to bias results.
      const enrichedQuery =
        opts.type === "sfx"
          ? `${opts.query} sound effect`
          : `${opts.query} music`;
      const data = await pixabayFetch<{ hits: PixabayAudioHit[] }>("audio/", {
        ...params,
        q: enrichedQuery,
      });
      return data.hits.map((h) => ({
        id: String(h.id),
        source: "pixabay" as const,
        type: opts.type,
        title: h.tags || `Pixabay audio ${h.id}`,
        download_url: h.audio,
        preview_url: h.preview,
        license: "Pixabay Content License (free commercial, no attribution required)",
        duration_seconds: h.duration,
        ext: "mp3",
        author: h.user,
        page_url: h.pageURL,
      }));
    }

    throw new StockApiError("pixabay", null, `Type "${opts.type}" not supported`);
  },

  async resolveDownloadUrl(id: string, type: StockType): Promise<string> {
    // Pixabay download URLs are stable — re-fetch via id-filtered search.
    const params = { id, per_page: "3" };
    if (type === "photo") {
      const data = await pixabayFetch<{ hits: PixabayImage[] }>("", params);
      if (data.hits.length === 0) {
        throw new StockApiError("pixabay", null, `Photo ${id} not found`);
      }
      return data.hits[0].largeImageURL;
    }
    if (type === "video") {
      const data = await pixabayFetch<{ hits: PixabayVideoHit[] }>("videos/", params);
      if (data.hits.length === 0) {
        throw new StockApiError("pixabay", null, `Video ${id} not found`);
      }
      const file = pickBestPixabayVideo(data.hits[0]);
      if (!file) throw new StockApiError("pixabay", null, `Video ${id} has no usable size`);
      return file.url;
    }
    if (type === "music" || type === "sfx") {
      const data = await pixabayFetch<{ hits: PixabayAudioHit[] }>("audio/", params);
      if (data.hits.length === 0) {
        throw new StockApiError("pixabay", null, `Audio ${id} not found`);
      }
      return data.hits[0].audio;
    }
    throw new StockApiError("pixabay", null, `Type "${type}" not supported`);
  },
};
