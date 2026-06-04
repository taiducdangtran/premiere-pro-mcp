// Common types for stock-fetch providers (Pexels / Pixabay / Freesound / Unsplash / Iconify).
// V1 — premiere-pro-mcp v1.2.60. v1.2.62: Unsplash added. v1.2.63: Icons8 added.
// v1.2.69: Icons8 (paid search) replaced by Iconify (free, keyless; PNG via wsrv.nl).

export type StockType = "video" | "photo" | "music" | "sfx";
export type StockSource = "pexels" | "pixabay" | "freesound" | "unsplash" | "iconify" | "mixkit";

export interface StockResult {
  /** Source-specific ID for `stock_download` to fetch the full asset. */
  id: string;
  /** Which provider returned this result. */
  source: StockSource;
  /** Asset category. */
  type: StockType;
  /** Human-readable title (for SFX/music) or alt-text (for photos/videos). */
  title: string;
  /** Direct URL to the highest-quality download. May require download-step auth. */
  download_url: string;
  /** Preview thumbnail or audio sample URL — for showing user before download. */
  preview_url?: string;
  /** License label (e.g. "Pexels License", "CC0", "Pixabay License"). */
  license: string;
  /** Width × height for photos/videos. */
  width?: number;
  height?: number;
  /** Duration in seconds for video/audio. */
  duration_seconds?: number;
  /** File extension when known (mp4, mp3, wav, jpg, png). */
  ext?: string;
  /** Creator/author attribution (where the provider provides it). */
  author?: string;
  /** Direct link to the asset's page on the provider site (attribution + verify). */
  page_url?: string;
}

export interface SearchOptions {
  query: string;
  type: StockType;
  limit?: number; // default 10, max 80 (provider caps differ)
  page?: number; // default 1
}

/** All adapters expose this shape. */
export interface StockProvider {
  source: StockSource;
  /** Which asset types this provider supports. Used by router. */
  supports: StockType[];
  /** Search returns up to `limit` results. Throws on auth/network error. */
  search(opts: SearchOptions): Promise<StockResult[]>;
  /** Get full asset URL by ID. Some providers require a second API call to resolve download URL. */
  resolveDownloadUrl(id: string, type: StockType): Promise<string>;
}

export class StockApiError extends Error {
  constructor(
    public source: StockSource,
    public statusCode: number | null,
    message: string,
  ) {
    super(`[${source}] ${message}`);
    this.name = "StockApiError";
  }
}
