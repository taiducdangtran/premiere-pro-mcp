// Mixkit adapter — https://mixkit.co (free SFX + music, no API key).
//
// Mixkit has no public API, but every category page is SERVER-RENDERED HTML with the
// asset metadata inline (no Cloudflare challenge, no JS-SPA), so a plain Node `fetch`
// + regex scrape works — and crucially it does NOT need a spawned curl, so it is
// CEP-safe (unlike Pixabay, which died in the CEP sandbox; see pixabay.ts).
//
// Verified live 2026-06-04:
//   • SEARCH is by URL PATH segment (Mixkit's SEO tag pages), NOT `?q=`. The `?q=` param
//     is client-side JS — the server returns the DEFAULT list regardless (?q=swoosh,
//     ?q=rain, ?q=dog returned identical items). `/free-sound-effects/<slug>/` filters
//     relevantly; an unknown slug returns 0 items (clean empty, not the default list).
//   • Item markup: <div data-controller="audio-player"
//        data-audio-player-preview-url-value="<asset>.mp3"
//        data-audio-player-item-id-value="<id>"> … <h2 class="item-grid-card__title">Title</h2>
//   • Asset URLs are deterministic + freely downloadable from Node (HTTP 206):
//        sfx   → https://assets.mixkit.co/active_storage/sfx/<id>/<id>-preview.mp3
//        music → https://assets.mixkit.co/music/<id>/<id>.mp3
//
// VIDEO is intentionally NOT supported: the full-res (1080) asset URL is account-gated
// (HTTP 403 from any keyless fetch — referer/UA don't help), only the 360p preview is
// open, and Pexels already covers free HD/4K video. So Mixkit = sfx + music here.
//
// License: Mixkit Free License (https://mixkit.co/license/) — free in personal &
// commercial projects; standalone redistribution of the asset is not allowed (fine
// for fetch-into-edit). We surface the license label + page_url for attribution.

import {
  StockProvider,
  StockResult,
  SearchOptions,
  StockApiError,
  StockType,
} from "./types.js";

const SITE = "https://mixkit.co";
const ASSETS = "https://assets.mixkit.co";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const SEARCH_PATH: Record<string, string> = {
  sfx: "/free-sound-effects/",
  music: "/free-stock-music/",
};

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();
}

function assetUrl(id: string, type: StockType): string {
  if (type === "sfx") return `${ASSETS}/active_storage/sfx/${id}/${id}-preview.mp3`;
  if (type === "music") return `${ASSETS}/music/${id}/${id}.mp3`;
  throw new StockApiError("mixkit", null, `Unsupported type "${type}" (sfx/music only)`);
}

/** Mixkit filters by URL PATH segment (its SEO tag pages), so a query is slugified. */
function slugify(q: string): string {
  return q.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Split the page into per-item card chunks so id↔title↔url never cross-pair. */
function splitCards(html: string): string[] {
  const parts = html.split('class="item-grid__item"');
  parts.shift(); // drop the header chunk before the first card
  return parts;
}

function titleOf(card: string, fallback: string): string {
  const m = card.match(/item-grid-card__title["'][^>]*>\s*([^<]+?)\s*</);
  return m ? decodeEntities(m[1]) : fallback;
}

function parseAudio(html: string, type: "sfx" | "music"): StockResult[] {
  const out: StockResult[] = [];
  for (const card of splitCards(html)) {
    const idM = card.match(/data-audio-player-item-id-value="(\d+)"/);
    if (!idM) continue;
    const id = idM[1];
    const urlM = card.match(/data-audio-player-preview-url-value="([^"]+)"/);
    const url = urlM ? urlM[1] : assetUrl(id, type);
    out.push({
      id,
      source: "mixkit",
      type,
      title: titleOf(card, `Mixkit ${type} ${id}`),
      download_url: url,
      preview_url: url,
      license: "Mixkit Free License",
      ext: "mp3",
      author: "Mixkit",
      page_url: `${SITE}${SEARCH_PATH[type]}`,
    });
  }
  return out;
}

async function fetchHtml(type: StockType, query: string): Promise<string> {
  const slug = slugify(query);
  if (!slug) {
    throw new StockApiError("mixkit", null, "query is empty after slugify");
  }
  const url = `${SITE}${SEARCH_PATH[type]}${slug}/`;
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" } });
  if (!res.ok) {
    throw new StockApiError(
      "mixkit",
      res.status,
      `GET ${url} failed: ${res.status} ${res.statusText}`,
    );
  }
  return res.text();
}

export const mixkit: StockProvider = {
  source: "mixkit",
  supports: ["sfx", "music"],

  async search(opts: SearchOptions): Promise<StockResult[]> {
    if (opts.type !== "sfx" && opts.type !== "music") {
      throw new StockApiError(
        "mixkit",
        null,
        `Type "${opts.type}" not supported (Mixkit adapter is sfx / music only — use Pexels for video)`,
      );
    }
    const limit = Math.min(opts.limit ?? 10, 80);
    const html = await fetchHtml(opts.type, opts.query);
    return parseAudio(html, opts.type).slice(0, limit);
  },

  // Mixkit asset URLs are deterministic from the id — no second request needed.
  async resolveDownloadUrl(id: string, type: StockType): Promise<string> {
    return assetUrl(id, type);
  },
};
