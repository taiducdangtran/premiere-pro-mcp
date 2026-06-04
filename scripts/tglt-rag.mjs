#!/usr/bin/env node
/**
 * B1-7 (v1.2.75): local RAG for the TGLT video-editing knowledge base.
 *
 * SCOPE / DEPENDENCY NOTES (deliberate — see docs/plans/BACKLOG.md B1-7):
 *   - This is META tooling that LIVES INSIDE premiere-pro-mcp (scripts/), so it does not
 *     touch the external `tglt-video-editing` skill dir (scope rule respected). The skill
 *     can shell out to it: `node scripts/tglt-rag.mjs search "..." --index <path>`.
 *   - ZERO runtime dependencies. The lexical half (BM25 keyword + section-aware chunking
 *     + expandToWindows) works out of the box on plain Node — no model, no install.
 *   - The SEMANTIC half (Xenova/all-MiniLM-L6-v2, 384-dim, per the original spec) is an
 *     OPTIONAL upgrade: it activates only if `@huggingface/transformers` is installed
 *     (dynamic import in try/catch). Without it, search runs lexical-only and says so.
 *     This keeps the MCP server's clean 2-dependency footprint intact unless you opt in.
 *   - The corpus (73 TGLT projects) is EXTERNAL (e.g. /Volumes/Hi) — pass its dir to
 *     `index`. Nothing is bundled.
 *
 * Commands:
 *   node scripts/tglt-rag.mjs index  <corpusDir> [--out index.json] [--max-words 280] [--min-words 40] [--embed]
 *   node scripts/tglt-rag.mjs search <query>     [--index index.json] [--k 5] [--radius 1] [--threshold 0.3] [--alpha-s 0.5]
 *
 * index.json schema:
 *   { meta:{builtAt,corpusDir,maxWords,minWords,embedded,dim?}, N, df:{term:docCount},
 *     avgdl, chunks:[{ id, file, ordinal, heading, text, len, tf:{term:count}, vec?:[..] }] }
 */

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, extname } from "node:path";

// ---- tokenizer: lowercase, Unicode-letter/number runs (Vietnamese-safe) ----
const TOKEN_RE = /[\p{L}\p{N}]+/gu;
function tokenize(text) {
  const out = [];
  const m = String(text).toLowerCase().match(TOKEN_RE);
  if (m) for (const t of m) if (t.length >= 2) out.push(t);
  return out;
}
function termFreq(tokens) {
  const tf = Object.create(null);
  for (const t of tokens) tf[t] = (tf[t] || 0) + 1;
  return tf;
}

// ---- section-aware chunker: split on markdown headings + blank-line paragraphs,
//      accumulate paragraphs up to ~maxWords, never emit a chunk below minWords
//      (merge tiny tail into the previous chunk). Heading text is pinned to the chunk. ----
function chunkFile(text, maxWords, minWords) {
  const lines = text.split(/\r?\n/);
  const blocks = [];
  let buf = [];
  let heading = "";
  const flush = () => { if (buf.length) { blocks.push({ heading, text: buf.join("\n").trim() }); buf = []; } };
  for (const line of lines) {
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { flush(); heading = h[2].trim(); continue; }
    if (line.trim() === "") { if (buf.length) buf.push(""); continue; }
    buf.push(line);
  }
  flush();

  const chunks = [];
  let acc = [];
  let accWords = 0;
  let accHeading = "";
  const emit = () => {
    if (!acc.length) return;
    const t = acc.join("\n\n").trim();
    chunks.push({ heading: accHeading, text: t });
    acc = []; accWords = 0; accHeading = "";
  };
  for (const b of blocks) {
    const w = b.text.split(/\s+/).filter(Boolean).length;
    if (!acc.length) accHeading = b.heading;
    acc.push((b.heading && b.heading !== accHeading ? `## ${b.heading}\n` : "") + b.text);
    accWords += w;
    if (accWords >= maxWords) emit();
  }
  emit();
  // Merge any sub-minWords tail into the previous chunk.
  if (chunks.length >= 2) {
    const last = chunks[chunks.length - 1];
    if (last.text.split(/\s+/).filter(Boolean).length < minWords) {
      const prev = chunks[chunks.length - 2];
      prev.text += "\n\n" + last.text;
      chunks.pop();
    }
  }
  return chunks;
}

function walk(dir, exts) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith(".") || name === "node_modules") continue;
    const p = join(dir, name);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) out.push(...walk(p, exts));
    else if (exts.includes(extname(name).toLowerCase())) out.push(p);
  }
  return out;
}

// ---- optional embedding backend (only if @huggingface/transformers is present) ----
async function tryLoadEmbedder() {
  try {
    const mod = await import("@huggingface/transformers");
    const pipe = await mod.pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");
    return async (text) => {
      const o = await pipe(text, { pooling: "mean", normalize: true });
      return Array.from(o.data);
    };
  } catch {
    return null;
  }
}

async function cmdIndex(args) {
  const corpusDir = args._[0];
  if (!corpusDir || !existsSync(corpusDir)) {
    console.error(`index: corpus dir not found: ${corpusDir || "(none given)"}`);
    process.exit(1);
  }
  const maxWords = Number(args["max-words"] || 280);
  const minWords = Number(args["min-words"] || 40);
  const out = args.out || "tglt-rag-index.json";
  const wantEmbed = args.embed === true;

  const files = walk(corpusDir, [".md", ".txt"]);
  const chunks = [];
  for (const f of files) {
    let text = "";
    try { text = readFileSync(f, "utf8"); } catch { continue; }
    const rel = relative(corpusDir, f);
    const fileChunks = chunkFile(text, maxWords, minWords);
    fileChunks.forEach((c, ordinal) => {
      const tokens = tokenize(c.heading + " " + c.text);
      chunks.push({
        id: `${rel}#${ordinal}`,
        file: rel,
        ordinal,
        heading: c.heading,
        text: c.text,
        len: tokens.length,
        tf: termFreq(tokens),
      });
    });
  }

  // document frequency for BM25
  const df = Object.create(null);
  for (const c of chunks) for (const term of Object.keys(c.tf)) df[term] = (df[term] || 0) + 1;
  const N = chunks.length;
  const avgdl = N ? chunks.reduce((s, c) => s + c.len, 0) / N : 0;

  let embedded = false, dim = 0;
  if (wantEmbed) {
    const embed = await tryLoadEmbedder();
    if (embed) {
      for (const c of chunks) {
        c.vec = await embed(`${c.heading}\n${c.text}`.slice(0, 4000));
        if (!dim) dim = c.vec.length;
      }
      embedded = true;
      console.error(`embedded ${chunks.length} chunks (${dim}-dim, Xenova/all-MiniLM-L6-v2)`);
    } else {
      console.error("--embed requested but @huggingface/transformers not installed → lexical-only index. `npm i @huggingface/transformers` to enable semantic.");
    }
  }

  const index = {
    meta: { builtAt: new Date().toISOString(), corpusDir, maxWords, minWords, embedded, dim },
    N, avgdl, df, chunks,
  };
  writeFileSync(out, JSON.stringify(index));
  console.log(`indexed ${files.length} files → ${N} chunks (${embedded ? `${dim}-dim semantic + ` : ""}BM25 lexical) → ${out}`);
}

// ---- BM25 scoring ----
function bm25Scores(index, qTerms, k1 = 1.5, b = 0.75) {
  const { df, N, avgdl, chunks } = index;
  const idf = Object.create(null);
  for (const t of qTerms) {
    const n = df[t] || 0;
    idf[t] = Math.log(1 + (N - n + 0.5) / (n + 0.5));
  }
  return chunks.map((c) => {
    let s = 0;
    for (const t of qTerms) {
      const f = c.tf[t] || 0;
      if (!f) continue;
      s += idf[t] * (f * (k1 + 1)) / (f + k1 * (1 - b + b * (c.len / (avgdl || 1))));
    }
    return s;
  });
}

function cosine(a, b) {
  let dot = 0, ma = 0, mb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; ma += a[i] * a[i]; mb += b[i] * b[i]; }
  return (ma && mb) ? dot / (Math.sqrt(ma) * Math.sqrt(mb)) : 0;
}

// normalize an array to 0..1 by its max (keeps relative ranking, makes alpha-mix meaningful)
function normMax(arr) {
  const mx = arr.reduce((m, v) => Math.max(m, v), 0);
  return mx > 0 ? arr.map((v) => v / mx) : arr.map(() => 0);
}

async function cmdSearch(args) {
  const query = args._.join(" ");
  if (!query) { console.error("search: missing query"); process.exit(1); }
  const indexPath = args.index || "tglt-rag-index.json";
  if (!existsSync(indexPath)) { console.error(`search: index not found: ${indexPath} (run \`index\` first)`); process.exit(1); }
  const index = JSON.parse(readFileSync(indexPath, "utf8"));
  const k = Number(args.k || 5);
  const radius = Number(args.radius ?? 1);
  const threshold = Number(args.threshold ?? 0.3);
  const alphaS = Number(args["alpha-s"] ?? (index.meta.embedded ? 0.5 : 0));
  const alphaK = 1 - alphaS;

  const qTerms = tokenize(query);
  const kwRaw = bm25Scores(index, qTerms);
  const kw = normMax(kwRaw);

  let sem = index.chunks.map(() => 0);
  let semActive = false;
  if (alphaS > 0 && index.meta.embedded) {
    const embed = await tryLoadEmbedder();
    if (embed) {
      const qv = await embed(query);
      sem = normMax(index.chunks.map((c) => (c.vec ? cosine(qv, c.vec) : 0)));
      semActive = true;
    }
  }

  // hybrid score + co-occurrence bonus (chunk strong in BOTH halves gets +0.05)
  const scored = index.chunks.map((c, i) => {
    let score = kw[i] * alphaK + sem[i] * alphaS;
    if (semActive && kw[i] > 0.2 && sem[i] > 0.2) score += 0.05;
    return { i, id: c.id, file: c.file, ordinal: c.ordinal, heading: c.heading, score, kw: kw[i], sem: sem[i] };
  });

  // expandToWindows: pull ±radius neighbors (same file) of every above-threshold hit,
  // taking the best score seen for each chunk; then filter by threshold.
  const byId = new Map(index.chunks.map((c, i) => [c.id, i]));
  const windowScore = new Map();
  for (const s of scored) {
    if (s.score < threshold) continue;
    for (let d = -radius; d <= radius; d++) {
      const nbId = `${s.file}#${s.ordinal + d}`;
      if (!byId.has(nbId)) continue;
      const decay = d === 0 ? 1 : 0.6; // neighbors carry a discounted score
      const v = s.score * decay;
      if (!windowScore.has(nbId) || windowScore.get(nbId) < v) windowScore.set(nbId, v);
    }
  }

  const results = [...windowScore.entries()]
    .map(([id, score]) => {
      const c = index.chunks[byId.get(id)];
      return { id, file: c.file, heading: c.heading, score: Math.round(score * 1000) / 1000, text: c.text };
    })
    .filter((r) => r.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);

  console.log(JSON.stringify({
    query,
    retrieval: { semantic: semActive, alphaS, alphaK, radius, threshold, lexicalOnlyReason: semActive ? null : (alphaS > 0 ? "@huggingface/transformers not installed or index not embedded" : "alpha-s=0") },
    count: results.length,
    results,
  }, null, 2));
}

// ---- arg parse (minimal) ----
function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

const [, , cmd, ...rest] = process.argv;
const args = parseArgs(rest);
if (cmd === "index") await cmdIndex(args);
else if (cmd === "search") await cmdSearch(args);
else {
  console.error(`tglt-rag — local RAG for TGLT knowledge base (zero-dep lexical; optional semantic)

Usage:
  node scripts/tglt-rag.mjs index  <corpusDir> [--out index.json] [--max-words 280] [--min-words 40] [--embed]
  node scripts/tglt-rag.mjs search "<query>"   [--index index.json] [--k 5] [--radius 1] [--threshold 0.3] [--alpha-s 0.5]

Semantic (--embed / --alpha-s>0) needs:  npm i @huggingface/transformers   (otherwise lexical BM25 only)`);
  process.exit(cmd ? 1 : 0);
}
