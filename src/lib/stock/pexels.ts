// Pexels adapter — https://www.pexels.com/api/documentation/
// Supports video + photo. Authorization header carries the API key.

import {
  StockProvider,
  StockResult,
  SearchOptions,
  StockApiError,
  StockType,
} from "./types.js";
import { requireEnv } from "./env.js";

const BASE = "https://api.pexels.com";

interface PexelsPhoto {
  id: number;
  width: number;
  height: number;
  url: string;
  photographer: string;
  alt: string;
  src: { original: string; large2x: string; medium: string };
}

interface PexelsVideoFile {
  link: string;
  quality: string;
  width: number;
  height: number;
  file_type: string;
}

interface PexelsVideo {
  id: number;
  width: number;
  height: number;
  duration: number;
  url: string;
  user: { name: string };
  video_files: PexelsVideoFile[];
  image: string; // thumbnail
}

async function pexelsFetch<T>(path: string, key: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { Authorization: key },
  });
  if (!res.ok) {
    throw new StockApiError(
      "pexels",
      res.status,
      `GET ${path} failed: ${res.status} ${res.statusText}`,
    );
  }
  return (await res.json()) as T;
}

function pickBestVideoFile(files: PexelsVideoFile[]): PexelsVideoFile {
  // Prefer hd (1920×1080) MP4 if present, else highest resolution mp4, else first.
  const mp4 = files.filter((f) => /mp4/i.test(f.file_type));
  if (mp4.length === 0) return files[0];
  const hd = mp4.find((f) => f.width === 1920 && f.height === 1080);
  if (hd) return hd;
  return mp4.reduce((best, cur) => (cur.width > best.width ? cur : best), mp4[0]);
}

export const pexels: StockProvider = {
  source: "pexels",
  supports: ["video", "photo"],

  async search(opts: SearchOptions): Promise<StockResult[]> {
    const key = requireEnv("PEXELS_API_KEY", "pexels");
    const limit = Math.min(opts.limit ?? 10, 80);
    const page = opts.page ?? 1;
    const q = encodeURIComponent(opts.query);

    if (opts.type === "photo") {
      const data = await pexelsFetch<{ photos: PexelsPhoto[] }>(
        `/v1/search?query=${q}&per_page=${limit}&page=${page}`,
        key,
      );
      return data.photos.map((p) => ({
        id: String(p.id),
        source: "pexels",
        type: "photo" as const,
        title: p.alt || `Pexels photo ${p.id}`,
        download_url: p.src.original,
        preview_url: p.src.medium,
        license: "Pexels License (free commercial, no attribution required)",
        width: p.width,
        height: p.height,
        ext: "jpg",
        author: p.photographer,
        page_url: p.url,
      }));
    }

    if (opts.type === "video") {
      const data = await pexelsFetch<{ videos: PexelsVideo[] }>(
        `/videos/search?query=${q}&per_page=${limit}&page=${page}`,
        key,
      );
      return data.videos.map((v) => {
        const file = pickBestVideoFile(v.video_files);
        return {
          id: String(v.id),
          source: "pexels" as const,
          type: "video" as const,
          title: `Pexels video ${v.id} by ${v.user.name}`,
          download_url: file.link,
          preview_url: v.image,
          license: "Pexels License (free commercial, no attribution required)",
          width: file.width,
          height: file.height,
          duration_seconds: v.duration,
          ext: "mp4",
          author: v.user.name,
          page_url: v.url,
        };
      });
    }

    throw new StockApiError("pexels", null, `Type "${opts.type}" not supported`);
  },

  async resolveDownloadUrl(id: string, type: StockType): Promise<string> {
    // Pexels download URLs are stable, returned in search. Re-fetch by id to be safe.
    const key = requireEnv("PEXELS_API_KEY", "pexels");
    if (type === "photo") {
      const p = await pexelsFetch<PexelsPhoto>(`/v1/photos/${id}`, key);
      return p.src.original;
    }
    if (type === "video") {
      const v = await pexelsFetch<PexelsVideo>(`/videos/videos/${id}`, key);
      return pickBestVideoFile(v.video_files).link;
    }
    throw new StockApiError("pexels", null, `Type "${type}" not supported`);
  },
};
