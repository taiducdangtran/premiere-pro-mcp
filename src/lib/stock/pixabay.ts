// Pixabay adapter — https://pixabay.com/api/docs/
// Supports photo, video, music, and SFX. Single API endpoint with `?key=`.
//
// Cloudflare bypass: Pixabay sits behind CF bot management that rejects Node fetch
// (TLS fingerprint mismatch). We route through a curl subprocess instead:
//   1. curl-impersonate-chrome — perfect Chrome TLS+H2 fingerprint (preferred)
//   2. System curl — LibreSSL TLS fingerprint (passes most CF configs)
// Install: brew install curl-impersonate   (one-time; falls back to system curl)

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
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

// Resolve which curl binary to use: prefer curl-impersonate (Chrome TLS fingerprint),
// fall back to system curl (LibreSSL — different but not blocked by most CF configs).
function resolveCurlBin(): string {
  for (const candidate of [
    "/opt/homebrew/bin/curl-impersonate-chrome",
    "/usr/local/bin/curl-impersonate-chrome",
    "curl-impersonate-chrome",
  ]) {
    try {
      if (candidate.startsWith("/") ? existsSync(candidate) : true) {
        execFileSync(candidate, ["--version"], { timeout: 2000, stdio: "ignore" });
        return candidate;
      }
    } catch {
      // Not available — try next.
    }
  }
  return "curl"; // system curl fallback
}

let _curlBin: string | null = null;
function getCurlBin(): string {
  if (!_curlBin) _curlBin = resolveCurlBin();
  return _curlBin;
}

const CURL_HEADERS = [
  "-H", "User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "-H", "Accept: application/json,*/*;q=0.9",
  "-H", "Accept-Language: en-US,en;q=0.9",
  "-H", "Referer: https://pixabay.com/",
  "-H", "sec-fetch-dest: empty",
  "-H", "sec-fetch-mode: cors",
  "-H", "sec-fetch-site: same-site",
];

function pixabayFetchSync<T>(endpoint: string, params: Record<string, string>): T {
  const key = requireEnv("PIXABAY_API_KEY", "pixabay");
  const url = new URL(`https://pixabay.com/api/${endpoint}`);
  url.searchParams.set("key", key);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  const curlBin = getCurlBin();
  let stdout: string;
  try {
    stdout = execFileSync(
      curlBin,
      ["-s", "--fail", "--http2", "--compressed", ...CURL_HEADERS, url.toString()],
      { encoding: "utf8", timeout: 20000 },
    );
  } catch (err: unknown) {
    const status = (err as { status?: number }).status;
    throw new StockApiError(
      "pixabay",
      status ?? null,
      `curl ${curlBin} failed for ${endpoint}: exit ${status}. ` +
        `Install curl-impersonate for reliable CF bypass: brew install curl-impersonate`,
    );
  }

  try {
    return JSON.parse(stdout) as T;
  } catch {
    throw new StockApiError("pixabay", null, `Pixabay response was not JSON — CF challenge likely returned HTML. Install curl-impersonate: brew install curl-impersonate`);
  }
}

// Async wrapper — pixabayFetchSync is synchronous (execFileSync) but the provider
// interface is async, so we wrap in a resolved promise.
async function pixabayFetch<T>(endpoint: string, params: Record<string, string>): Promise<T> {
  return pixabayFetchSync<T>(endpoint, params);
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
