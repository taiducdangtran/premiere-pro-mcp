import { BridgeOptions, CommandResult } from "../bridge/file-bridge.js";
import { sendCommand } from "../bridge/file-bridge.js";
import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { ensureSidecar, runJob } from "../bridge/sidecar-bridge.js";
import { getAdvancedTools } from "./advanced.js";

/**
 * Sidecar tools — Layer 2 of the Hybrid Plugin (WS-2). These resolve a clip's
 * SOURCE media on the CEP bridge, send the heavy compute to the local Python
 * sidecar (sidecar/), then write the RESULT back onto the timeline using
 * already-verified tools (ripple_delete_range / import_captions). The sidecar
 * never touches the timeline itself. See docs/plans/ROADMAP.md §WS-2.
 */

const round3 = (n: number): number => Math.round(n * 1000) / 1000;

interface ClipResolve {
  mediaPath: string;
  clipName: string;
  trackType: string;
  sequenceName: string;
  startSeconds: number;
  endSeconds: number;
  inPoint: number;
  outPoint: number;
  ticksPerFrame?: string;
}

type ResolveOutcome =
  | { ok: true; rd: ClipResolve; ratio: number; speedChanged: boolean }
  | { ok: false; result: CommandResult | { success: false; error: string } };

/**
 * Resolve a timeline clip (on the ACTIVE sequence) → its source media path, the
 * timeline mapping (start / source in-out), and the sequence frame grid. Shared
 * by all sidecar tools. Refuses cross-sequence clips (__findClipForMutation).
 */
async function resolveClipForSidecar(bridgeOptions: BridgeOptions, clipId: string): Promise<ResolveOutcome> {
  const resolveScript = buildToolScript(`
    var __fc = __findClipForMutation("${escapeForExtendScript(clipId)}");
    if (!__fc.ok) return __fc.error;
    var r = __fc.result;
    var clip = r.clip;
    var item = clip.projectItem;
    if (!item) return __error("Clip has no projectItem (synthetic/title clip — no source media).");
    var mediaPath = "";
    try { if (typeof item.getMediaPath === "function") mediaPath = item.getMediaPath(); } catch (eM) {}
    if (!mediaPath) return __error("No media path on clip '" + (clip.name || "?") + "' (offline / proxy-only / synthetic).");
    // ticks-per-frame of the SEQUENCE (timeline grid the razor snaps to). Used to pre-snap
    // cut boundaries so ripple_delete_range's straddle check doesn't spuriously abort.
    var __tpf = "";
    try { __tpf = String(app.project.activeSequence.timebase); } catch (eTb) {}
    return __result({
      mediaPath: mediaPath,
      clipName: clip.name,
      trackType: r.trackType,
      sequenceName: r.sequenceName,
      startSeconds: clip.start.seconds,
      endSeconds: clip.end.seconds,
      inPoint: clip.inPoint.seconds,
      outPoint: clip.outPoint.seconds,
      ticksPerFrame: __tpf
    });
  `);
  const resolved = await sendCommand(resolveScript, bridgeOptions);
  if (!resolved.success) return { ok: false, result: resolved };
  const rd = (resolved.data ?? {}) as ClipResolve;
  const tlDur = rd.endSeconds - rd.startSeconds;
  const srcDur = rd.outPoint - rd.inPoint;
  if (tlDur <= 0 || srcDur <= 0) {
    return { ok: false, result: { success: false, error: `Clip '${rd.clipName}' has a non-positive duration (timeline ${tlDur}s, source ${srcDur}s) — cannot map.` } };
  }
  // ratio = source-seconds consumed per timeline-second. =1 at 100% speed, 2 at 200%.
  const ratio = srcDur / tlDur;
  return { ok: true, rd, ratio, speedChanged: Math.abs(ratio - 1) > 0.02 };
}

// Snap a timeline second to the SEQUENCE frame grid (the grid ripple_delete_range's
// razor lands on). Without this the straddle check spuriously aborts (Sprint-1 G4).
function makeSnap(ticksPerFrame?: string): (sec: number) => number {
  const TPS = 254016000000;
  const tpf = parseFloat(ticksPerFrame ?? "0");
  return (sec: number) =>
    tpf > 0 && Number.isFinite(sec) ? (Math.round((sec * TPS) / tpf) * tpf) / TPS : sec;
}

interface SourceRange { start: number; end: number; label?: string }
interface CutRange { start: number; end: number; duration: number; sourceStart: number; sourceEnd: number; label?: string }

// Merge source-time ranges whose gap is <= mergeGap (avoids confetti cuts).
function mergeSourceRanges(ranges: SourceRange[], mergeGap: number): SourceRange[] {
  if (ranges.length === 0) return [];
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const out: SourceRange[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const prev = out[out.length - 1];
    const cur = sorted[i];
    if (cur.start - prev.end <= mergeGap) {
      prev.end = Math.max(prev.end, cur.end);
      if (cur.label) prev.label = prev.label ? `${prev.label}+${cur.label}` : cur.label;
    } else {
      out.push({ ...cur });
    }
  }
  return out;
}

// Map source-absolute ranges → timeline CUT ranges: clamp to the clip's used range,
// speed-map by ratio, snap to the seq frame grid, drop sub-frame, reverse-sort.
function mapSourceRangesToTimeline(
  rd: ClipResolve,
  ratio: number,
  snap: (s: number) => number,
  sourceRanges: SourceRange[],
): { cutRanges: CutRange[]; skippedTiny: number } {
  const cutRanges: CutRange[] = [];
  let skippedTiny = 0;
  for (const s of sourceRanges) {
    const s0 = Math.max(s.start, rd.inPoint);
    const s1 = Math.min(s.end, rd.outPoint);
    if (s1 <= s0) continue;
    const tStart = snap(rd.startSeconds + (s0 - rd.inPoint) / ratio);
    const tEnd = snap(rd.startSeconds + (s1 - rd.inPoint) / ratio);
    if (tEnd - tStart < 0.04) { skippedTiny++; continue; } // < ~1 frame; ripple would reject
    cutRanges.push({ start: round3(tStart), end: round3(tEnd), duration: round3(tEnd - tStart), sourceStart: round3(s0), sourceEnd: round3(s1), label: s.label });
  }
  cutRanges.sort((a, b) => b.start - a.start); // LATEST-FIRST
  return { cutRanges, skippedTiny };
}

interface ApplyResult {
  results: Array<Record<string, unknown>>;
  actuallyRemovedSeconds: number;
  appliedCount: number;
  syncIntegrity: boolean;
  anyAborted: boolean;
}

// Apply each cut LATEST-FIRST via the verified ripple_delete_range primitive.
async function applyTimelineCuts(bridgeOptions: BridgeOptions, cutRanges: CutRange[], trackType: string): Promise<ApplyResult> {
  const ripple = getAdvancedTools(bridgeOptions).ripple_delete_range;
  const results: Array<Record<string, unknown>> = [];
  let syncIntegrity = true;
  let anyAborted = false;
  let actuallyRemovedSeconds = 0;
  let appliedCount = 0;
  for (const range of cutRanges) {
    const res = await ripple.handler({ start_seconds: range.start, end_seconds: range.end, track_type: trackType });
    const data = (res.data ?? {}) as Record<string, unknown>;
    if (data.syncIntegrity === false) syncIntegrity = false;
    const aborted = data.aborted === true; // the REAL abort signal (locked track / straddle)
    if (aborted) anyAborted = true;
    if (res.success && data.removed === true && !aborted) { actuallyRemovedSeconds += range.duration; appliedCount++; }
    results.push({ range: { start: range.start, end: range.end, label: range.label }, success: res.success, removed: data.removed, aborted: data.aborted, syncIntegrity: data.syncIntegrity, error: res.error });
  }
  return { results, actuallyRemovedSeconds: round3(actuallyRemovedSeconds), appliedCount, syncIntegrity, anyAborted };
}

// Default filler set = SAFE disfluencies only (no real-word risk). Discourse markers
// like/you-know/basically must be opted in via filler_words (and are single-token only).
const DEFAULT_FILLERS = ["um", "uh", "uhh", "umm", "uhm", "er", "erm", "ah", "mm", "hmm", "mhm", "mmhmm"];
const normWord = (w: string): string => w.toLowerCase().replace(/[^a-z]/g, "");

export function getSidecarTools(bridgeOptions: BridgeOptions) {
  return {
    remove_silence_local: {
      description:
        "Auto rough-cut: detect silences in a clip's audio with the local engine sidecar (ffmpeg silencedetect, computed OUTSIDE Premiere — Premiere's API can't read the waveform) and ripple-delete them from the timeline. " +
        "Flow: resolves the clip's SOURCE media file + its timeline mapping (start / source in-out) on the CEP bridge → POSTs the file to the sidecar → gets silence segments in source-file seconds → maps them onto the timeline (speed-aware via the clip's source/timeline duration ratio, pre-snapped to the sequence frame grid) → ripple-deletes each range LATEST-FIRST via the verified `ripple_delete_range` primitive (keeps tracks in sync). " +
        "SAFE BY DEFAULT: `dry_run` is TRUE unless you pass `dry_run:false`. " +
        "SCOPE/GOTCHAS: operates per single clip (one clip_id) on the ACTIVE sequence; `track_type:'both'` (default) razors ALL targeted tracks at each cut boundary — good for linked A/V, but cuts other clips spanning those ranges. `noise_db` is an ffmpeg dBFS threshold, NOT Premiere meter dB. Requires the sidecar (cd sidecar && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt) + ffmpeg.",
      parameters: {
        type: "object" as const,
        properties: {
          clip_id: { type: "string", description: "Node ID of the timeline clip whose audio to scan for silence. Must be on the ACTIVE sequence." },
          dry_run: { type: "boolean", description: "If true (DEFAULT), only compute + return the cut ranges WITHOUT modifying the timeline. Pass false to apply." },
          track_type: { type: "string", enum: ["both", "video", "audio"], description: "Which track types ripple_delete_range should cut (default 'both' to keep linked V+A in sync)." },
          noise_db: { type: "number", description: "silencedetect threshold in dBFS (default -30). Lower = stricter; higher = more aggressive." },
          min_silence: { type: "number", description: "Min silence length to cut, in SOURCE-MEDIA seconds (default 0.5)." },
          padding: { type: "number", description: "Audio to KEEP each side of a silence so onsets aren't clipped (default 0.05, source seconds)." },
          merge_gap: { type: "number", description: "Merge silences closer than this (default 0.10, source seconds)." },
          min_cut: { type: "number", description: "Drop final cut segments shorter than this (default 0.20, source seconds). A ~1-frame timeline floor also applies." },
        },
        required: ["clip_id"],
      },
      handler: async (args: { clip_id: string; dry_run?: boolean; track_type?: string; noise_db?: number; min_silence?: number; padding?: number; merge_gap?: number; min_cut?: number }) => {
        if (!args.clip_id) return { success: false, error: "clip_id is required — the node_id of a clip on the ACTIVE sequence (get it from get_full_sequence_info)." };
        const dryRun = args.dry_run !== false;
        const trackType = args.track_type === "video" || args.track_type === "audio" ? args.track_type : "both";

        const resolved = await resolveClipForSidecar(bridgeOptions, args.clip_id);
        if (!resolved.ok) return resolved.result;
        const { rd, ratio, speedChanged } = resolved;

        const ens = await ensureSidecar();
        if (!ens.ok || ens.port === undefined) return { success: false, error: `Engine sidecar unavailable: ${ens.error ?? "unknown"}` };
        let job: Record<string, unknown>;
        try {
          job = await runJob(ens.port, "audio_cut", {
            path: rd.mediaPath, noise_db: args.noise_db ?? -30, min_silence: args.min_silence ?? 0.5,
            padding: args.padding ?? 0.05, merge_gap: args.merge_gap ?? 0.1, min_cut: args.min_cut ?? 0.2,
            range_start: rd.inPoint, range_end: rd.outPoint,
          });
        } catch (e) { return { success: false, error: e instanceof Error ? e.message : String(e) }; }

        const silences = (job.silences as Array<{ start: number; end: number; duration: number }>) ?? [];
        const snap = makeSnap(rd.ticksPerFrame);
        const { cutRanges, skippedTiny } = mapSourceRangesToTimeline(rd, ratio, snap, silences);
        const totalCutSeconds = round3(cutRanges.reduce((acc, c) => acc + c.duration, 0));

        const base = {
          clip: rd.clipName, sequence: rd.sequenceName, mediaPath: rd.mediaPath, trackType,
          clipTimeline: { start: round3(rd.startSeconds), end: round3(rd.endSeconds) },
          clipSource: { in: round3(rd.inPoint), out: round3(rd.outPoint) },
          speedRatio: round3(ratio), speedChanged,
          sidecar: { port: ens.port, version: ens.version, spawned: ens.spawned, ffmpegCmd: job.ffmpegCmd },
          detectedSilences: silences.length, skippedTinyRanges: skippedTiny, cutRanges, totalCutSeconds,
        };

        if (dryRun) {
          return { success: true, data: { dryRun: true, ...base, note: `DRY RUN — nothing modified. ${cutRanges.length} cut range(s) totalling ${totalCutSeconds}s would be ripple-deleted (track_type='${trackType}'). Re-run dry_run:false to apply.${speedChanged ? " ⚠️ Clip speed ≠ 100% — verify on a SANDBOX." : ""}` } };
        }
        if (cutRanges.length === 0) return { success: true, data: { dryRun: false, ...base, applied: 0, note: "No silence ranges to cut." } };

        const ap = await applyTimelineCuts(bridgeOptions, cutRanges, trackType);
        return {
          success: true,
          data: {
            dryRun: false, ...base, applied: ap.appliedCount, rangesAttempted: ap.results.length,
            actuallyRemovedSeconds: ap.actuallyRemovedSeconds, plannedCutSeconds: totalCutSeconds,
            syncIntegrity: ap.syncIntegrity, anyAborted: ap.anyAborted, results: ap.results,
            note: `Removed ${ap.actuallyRemovedSeconds}s across ${ap.appliedCount}/${ap.results.length} range(s) (planned ${totalCutSeconds}s).${ap.anyAborted ? " ⚠️ A range aborted (locked track / straddle) — inspect results[] and Ctrl+Z if needed." : ""}${!ap.syncIntegrity ? " ⚠️ syncIntegrity:false — tracks may be desynced; undo and retry." : ""}`,
          },
        };
      },
    },

    transcribe_local: {
      description:
        "Transcribe a clip's (or a file's) audio to text with WORD-LEVEL timestamps via the local engine sidecar (faster-whisper, no cloud). Unblocks the transcript dead-end on Premiere 26.2.2 (the host transcript API is read-only/zombie) by generating the transcript OURSELVES. Returns an SRT + segments + words (source-media seconds). " +
        "Two modes: pass `clip_id` (resolves the clip's source file; by default transcribes only the clip's used in→out range) OR `media_path` (transcribe any file directly — no Premiere call). Read-only / non-destructive. Write the SRT to `output_srt_path` to then `import_captions` it, or burn it in. " +
        "First run downloads the Whisper model from Hugging Face (tiny ~75MB, base ~140MB). Requires the sidecar venv with faster-whisper (in requirements.txt).",
      parameters: {
        type: "object" as const,
        properties: {
          clip_id: { type: "string", description: "Node ID of a timeline clip on the ACTIVE sequence. Either this or media_path is required." },
          media_path: { type: "string", description: "Absolute path to a media file to transcribe directly (no Premiere call). Used if clip_id is omitted." },
          model: { type: "string", description: "Whisper model: tiny|base|small|medium|large-v3 (append .en for English-only, e.g. base.en). Default 'base'." },
          language: { type: "string", description: "Force a language code (e.g. 'en', 'vi'). Omit to autodetect." },
          output_srt_path: { type: "string", description: "Absolute path to write the SRT to (e.g. /tmp/clip.srt). If omitted, the SRT is returned inline only." },
          whole_clip_source: { type: "boolean", description: "clip_id mode only: if true, transcribe the WHOLE source file instead of just the clip's used in→out range. Default false." },
          word_timestamps: { type: "boolean", description: "Include per-word timestamps (default true). Needed for cut_filler_words_local." },
        },
      },
      handler: async (args: { clip_id?: string; media_path?: string; model?: string; language?: string; output_srt_path?: string; whole_clip_source?: boolean; word_timestamps?: boolean }) => {
        if (!args.clip_id && !args.media_path) return { success: false, error: "Provide clip_id (a timeline clip) or media_path (a file)." };

        let path = args.media_path ?? "";
        let rangeStart: number | null = null;
        let rangeEnd: number | null = null;
        let clipInfo: Record<string, unknown> | null = null;
        if (args.clip_id) {
          const resolved = await resolveClipForSidecar(bridgeOptions, args.clip_id);
          if (!resolved.ok) return resolved.result;
          path = resolved.rd.mediaPath;
          clipInfo = { clip: resolved.rd.clipName, sequence: resolved.rd.sequenceName };
          if (!args.whole_clip_source) { rangeStart = resolved.rd.inPoint; rangeEnd = resolved.rd.outPoint; }
        }

        const ens = await ensureSidecar();
        if (!ens.ok || ens.port === undefined) return { success: false, error: `Engine sidecar unavailable: ${ens.error ?? "unknown"}` };
        let job: Record<string, unknown>;
        try {
          job = await runJob(ens.port, "transcribe", {
            path, model: args.model ?? "base", language: args.language ?? null,
            word_timestamps: args.word_timestamps !== false,
            range_start: rangeStart, range_end: rangeEnd,
          }, { timeoutMs: 600000 }); // transcription can take minutes
        } catch (e) { return { success: false, error: e instanceof Error ? e.message : String(e) }; }

        const segments = (job.segments as Array<unknown>) ?? [];
        const words = (job.words as Array<unknown>) ?? [];
        const srt = (job.srt as string) ?? "";

        let srtPath: string | undefined;
        if (args.output_srt_path) {
          try {
            const { writeFileSync } = await import("node:fs");
            writeFileSync(args.output_srt_path, srt, "utf-8");
            srtPath = args.output_srt_path;
          } catch (e) { return { success: false, error: `Transcribed OK but failed to write SRT to ${args.output_srt_path}: ${e instanceof Error ? e.message : String(e)}` }; }
        }

        return {
          success: true,
          data: {
            ...(clipInfo ?? {}), mediaPath: path,
            language: job.language, languageProbability: job.languageProbability, duration: job.duration, model: job.model,
            segmentCount: segments.length, wordCount: words.length,
            range: rangeStart !== null ? { start: round3(rangeStart), end: round3(rangeEnd ?? 0) } : null,
            srtPath, srt, segments, words,
            note: `Transcribed ${segments.length} segment(s) / ${words.length} word(s) [${job.language}] with model '${job.model}'. Timestamps are SOURCE-MEDIA seconds.${srtPath ? ` SRT written to ${srtPath} — import_captions it or burn it in.` : " Pass output_srt_path to write an .srt file."}`,
          },
        };
      },
    },

    cut_filler_words_local: {
      description:
        "Cut filler words ('um', 'uh', 'er', …) from a clip: transcribes its audio with WORD-LEVEL timestamps via the sidecar (faster-whisper), matches filler tokens, maps them onto the timeline (speed-aware + frame-snapped) and ripple-deletes each LATEST-FIRST via the verified `ripple_delete_range` (keeps V/A in sync). " +
        "SAFE BY DEFAULT: `dry_run` is TRUE — first call reports the matched words + cut ranges; re-run dry_run:false to apply. The DEFAULT filler set is conservative (um/uh/er/ah/mm/hmm and variants only — NO real-word risk). Add discourse markers (like, basically, you-know) via `filler_words` at your own risk; only SINGLE-TOKEN words are matched (multi-word phrases not yet supported). Operates per single clip on the ACTIVE sequence. Requires the sidecar venv with faster-whisper.",
      parameters: {
        type: "object" as const,
        properties: {
          clip_id: { type: "string", description: "Node ID of the timeline clip on the ACTIVE sequence." },
          dry_run: { type: "boolean", description: "If true (DEFAULT), only report matched words + cut ranges. Pass false to ripple-delete." },
          filler_words: { type: "array", description: "Override the filler set (single tokens, case/punct-insensitive). Default: um/uh/uhh/umm/uhm/er/erm/ah/mm/hmm/mhm/mmhmm." },
          track_type: { type: "string", enum: ["both", "video", "audio"], description: "Track types to cut (default 'both' to keep linked V+A in sync)." },
          model: { type: "string", description: "Whisper model (default 'base'; use 'small'/'medium' for better word boundaries)." },
          language: { type: "string", description: "Force a language code (e.g. 'en'). Omit to autodetect." },
          padding: { type: "number", description: "Seconds to extend each side of a filler word before cutting (default 0.02, source seconds)." },
          merge_gap: { type: "number", description: "Merge filler cuts closer than this (default 0.12, source seconds)." },
        },
        required: ["clip_id"],
      },
      handler: async (args: { clip_id: string; dry_run?: boolean; filler_words?: string[]; track_type?: string; model?: string; language?: string; padding?: number; merge_gap?: number }) => {
        if (!args.clip_id) return { success: false, error: "clip_id is required — a clip on the ACTIVE sequence." };
        const dryRun = args.dry_run !== false;
        const trackType = args.track_type === "video" || args.track_type === "audio" ? args.track_type : "both";
        const padding = args.padding ?? 0.02;
        const mergeGap = args.merge_gap ?? 0.12;
        const fillerSet = new Set((args.filler_words && args.filler_words.length ? args.filler_words : DEFAULT_FILLERS).map(normWord).filter(Boolean));

        const resolved = await resolveClipForSidecar(bridgeOptions, args.clip_id);
        if (!resolved.ok) return resolved.result;
        const { rd, ratio, speedChanged } = resolved;

        const ens = await ensureSidecar();
        if (!ens.ok || ens.port === undefined) return { success: false, error: `Engine sidecar unavailable: ${ens.error ?? "unknown"}` };
        let job: Record<string, unknown>;
        try {
          job = await runJob(ens.port, "transcribe", {
            path: rd.mediaPath, model: args.model ?? "base", language: args.language ?? null,
            word_timestamps: true, range_start: rd.inPoint, range_end: rd.outPoint,
          }, { timeoutMs: 600000 });
        } catch (e) { return { success: false, error: e instanceof Error ? e.message : String(e) }; }

        const words = (job.words as Array<{ start: number; end: number; word: string }>) ?? [];
        const matched = words.filter((w) => fillerSet.has(normWord(w.word)));
        const rawRanges: SourceRange[] = matched.map((w) => ({ start: w.start - padding, end: w.end + padding, label: w.word.trim() }));
        const mergedRanges = mergeSourceRanges(rawRanges, mergeGap);
        const snap = makeSnap(rd.ticksPerFrame);
        const { cutRanges, skippedTiny } = mapSourceRangesToTimeline(rd, ratio, snap, mergedRanges);
        const totalCutSeconds = round3(cutRanges.reduce((acc, c) => acc + c.duration, 0));

        const base = {
          clip: rd.clipName, sequence: rd.sequenceName, mediaPath: rd.mediaPath, trackType,
          language: job.language, model: job.model,
          speedRatio: round3(ratio), speedChanged,
          sidecar: { port: ens.port, version: ens.version, spawned: ens.spawned },
          fillerSet: Array.from(fillerSet),
          matchedWords: matched.map((w) => ({ word: w.word.trim(), sourceStart: round3(w.start), sourceEnd: round3(w.end) })),
          wordsTranscribed: words.length, fillersMatched: matched.length, skippedTinyRanges: skippedTiny,
          cutRanges, totalCutSeconds,
        };

        if (dryRun) {
          return { success: true, data: { dryRun: true, ...base, note: `DRY RUN — nothing modified. Matched ${matched.length} filler(s) of ${words.length} words → ${cutRanges.length} cut range(s) totalling ${totalCutSeconds}s (track_type='${trackType}'). Re-run dry_run:false to apply.${speedChanged ? " ⚠️ Clip speed ≠ 100%." : ""}` } };
        }
        if (cutRanges.length === 0) return { success: true, data: { dryRun: false, ...base, applied: 0, note: `No filler words matched (of ${words.length} transcribed).` } };

        const ap = await applyTimelineCuts(bridgeOptions, cutRanges, trackType);
        return {
          success: true,
          data: {
            dryRun: false, ...base, applied: ap.appliedCount, rangesAttempted: ap.results.length,
            actuallyRemovedSeconds: ap.actuallyRemovedSeconds, plannedCutSeconds: totalCutSeconds,
            syncIntegrity: ap.syncIntegrity, anyAborted: ap.anyAborted, results: ap.results,
            note: `Removed ${ap.actuallyRemovedSeconds}s of fillers across ${ap.appliedCount}/${ap.results.length} range(s).${ap.anyAborted ? " ⚠️ A range aborted — inspect results[] and Ctrl+Z if needed." : ""}${!ap.syncIntegrity ? " ⚠️ syncIntegrity:false — undo and retry." : ""}`,
          },
        };
      },
    },

    // ---- WS-5 (v1.2.98): headless render — concat clips + bg music (no Premiere) ----
    headless_concat_music: {
      description:
        "Headless render (WS-5, Hybrid layer 4 — does NOT open Premiere): stitch a list of video clips end-to-end into ONE file and optionally lay a background-music track over the whole thing. Each clip is normalised to a common WxH/fps (letterboxed) so mixed sources concat cleanly; the music is looped to the video's length. Output is re-encoded H.264 + AAC. Runs in the Python engine sidecar (ffmpeg). " +
        "Clip audio is dropped — the audio track is the bg music (montage/ads use case). For mass/templated delivery where opening Premiere is wasteful. Read-only w.r.t. the project (writes only the output file).",
      parameters: {
        type: "object" as const,
        properties: {
          clip_paths: { type: "array", description: "Absolute paths of the video clips to concat, in order.", items: { type: "string" } },
          output_path: { type: "string", description: "Absolute path for the rendered output (e.g. /tmp/montage.mp4)." },
          music_path: { type: "string", description: "Optional absolute path to a background-music audio file (looped to the video length)." },
          width: { type: "number", description: "Output width (default 1920)." },
          height: { type: "number", description: "Output height (default 1080)." },
          fps: { type: "number", description: "Output frame rate (default 30)." },
          music_volume: { type: "number", description: "Music volume multiplier (default 1.0)." },
          silent_audio: { type: "boolean", description: "When there's NO music, still attach a silent stereo audio track so the output always has audio (some downstream concats/platforms reject audio-less video). Default false. Ignored if music_path is given." },
        },
        required: ["clip_paths", "output_path"],
      },
      handler: async (args: { clip_paths: string[]; output_path: string; music_path?: string; width?: number; height?: number; fps?: number; music_volume?: number; silent_audio?: boolean }) => {
        if (!args.clip_paths || args.clip_paths.length === 0) return { success: false, error: "clip_paths is required (a non-empty array of absolute video paths)." };
        if (!args.output_path) return { success: false, error: "output_path is required." };
        const ens = await ensureSidecar();
        if (!ens.ok || ens.port === undefined) return { success: false, error: `Engine sidecar unavailable: ${ens.error ?? "unknown"}` };
        let job: Record<string, unknown>;
        try {
          job = await runJob(ens.port, "concat", {
            clip_paths: args.clip_paths,
            output_path: args.output_path,
            music_path: args.music_path ?? null,
            width: args.width ?? 1920,
            height: args.height ?? 1080,
            fps: args.fps ?? 30,
            music_volume: args.music_volume ?? 1.0,
            silent_audio: args.silent_audio === true,
          }, { timeoutMs: 600000 });
        } catch (e) { return { success: false, error: e instanceof Error ? e.message : String(e) }; }
        return {
          success: true,
          data: {
            outputPath: job.outputPath, clipCount: job.clipCount, durationSeconds: job.duration,
            hasMusic: job.hasMusic, audioTrack: job.audioTrack, outputBytes: job.outputBytes,
            sidecar: { port: ens.port, version: ens.version, spawned: ens.spawned },
            note: `Rendered ${job.clipCount} clip(s) → ${job.outputPath} (${job.duration}s, audio: ${job.audioTrack}). Headless — Premiere not opened.`,
          },
        };
      },
    },

    headless_normalize_loudness: {
      description:
        "Headless (WS-5, does NOT open Premiere): normalize a media file's loudness to a target (EBU R128) with ffmpeg `loudnorm`, writing a new file. Video is stream-copied; only audio is processed. Defaults -14 LUFS / -1 dBTP / 11 LU LRA (common web/YouTube spec). Single-pass (fast, approximate) + a measure pass that reports the OUTPUT's actual integrated loudness (`measuredLufs`) so you can confirm it landed. Honest-fails if the input has no audio stream. Runs in the Python engine sidecar (ffmpeg). For delivery prep / batch loudness compliance.",
      parameters: {
        type: "object" as const,
        properties: {
          input_path: { type: "string", description: "Absolute path to the media file to normalize (must have an audio stream)." },
          output_path: { type: "string", description: "Absolute path for the normalized output (e.g. /tmp/normalized.mp4)." },
          target_lufs: { type: "number", description: "Target integrated loudness in LUFS (default -14; -16 for some podcasts, -23 for EBU broadcast)." },
          target_tp: { type: "number", description: "Target true-peak ceiling in dBTP (default -1.0)." },
          target_lra: { type: "number", description: "Target loudness range in LU (default 11)." },
          measure: { type: "boolean", description: "Measure the output's actual LUFS after (default true). Set false to skip the verification pass." },
        },
        required: ["input_path", "output_path"],
      },
      handler: async (args: { input_path: string; output_path: string; target_lufs?: number; target_tp?: number; target_lra?: number; measure?: boolean }) => {
        if (!args.input_path) return { success: false, error: "input_path is required." };
        if (!args.output_path) return { success: false, error: "output_path is required." };
        const ens = await ensureSidecar();
        if (!ens.ok || ens.port === undefined) return { success: false, error: `Engine sidecar unavailable: ${ens.error ?? "unknown"}` };
        let job: Record<string, unknown>;
        try {
          job = await runJob(ens.port, "loudnorm", {
            input_path: args.input_path,
            output_path: args.output_path,
            target_lufs: args.target_lufs ?? -14.0,
            target_tp: args.target_tp ?? -1.0,
            target_lra: args.target_lra ?? 11.0,
            measure: args.measure !== false,
          }, { timeoutMs: 600000 });
        } catch (e) { return { success: false, error: e instanceof Error ? e.message : String(e) }; }
        return {
          success: true,
          data: {
            outputPath: job.outputPath, targetLufs: job.targetLufs, measuredLufs: job.measuredLufs,
            outputBytes: job.outputBytes,
            sidecar: { port: ens.port, version: ens.version, spawned: ens.spawned },
            note: `Normalized → ${job.outputPath} (target ${job.targetLufs} LUFS${job.measuredLufs != null ? `, measured ${job.measuredLufs} LUFS` : ""}). Headless — Premiere not opened.`,
          },
        };
      },
    },

    // ---- WS-5 (v1.2.100): headless batch subtitle burn-in (no Premiere, no libass) ----
    batch_autosub_export: {
      description:
        "Headless (WS-5, Hybrid layer 4 — does NOT open Premiere): for each input clip, auto-transcribe it (faster-whisper, local) — OR use a supplied .srt — and BURN the subtitles into a new video, in batch. Outputs go to `output_dir` named `<stem><suffix>.mp4`. " +
        "Burn-in renders each line to a transparent PNG (Vietnamese-capable system font) which ffmpeg `overlay`-composites onto the video, time-gated per cue — it works even though this ffmpeg lacks libass/drawtext. Output is re-encoded H.264 + AAC (original audio kept). " +
        "Per clip you can skip transcription by passing a parallel `srt_paths[i]`. Clips with no detectable speech (and no SRT) are reported as skipped, not failed. For mass/templated subtitled delivery (short ads/social clips) where opening Premiere per clip is wasteful. Read-only w.r.t. the project (writes only output files + .srt). First transcription downloads the Whisper model (tiny ~75MB / base ~140MB).",
      parameters: {
        type: "object" as const,
        properties: {
          clip_paths: { type: "array", description: "Absolute paths of the input video clips to subtitle, in order.", items: { type: "string" } },
          output_dir: { type: "string", description: "Absolute directory for the burned outputs (created if missing). Each output is named <stem><suffix>.mp4." },
          srt_paths: { type: "array", description: "Optional absolute .srt paths, PARALLEL to clip_paths (index-matched). When set for a clip, that SRT is burned and transcription is skipped. Use '' / null for clips that should be auto-transcribed.", items: { type: "string" } },
          transcribe: { type: "boolean", description: "Auto-transcribe clips that have no supplied SRT (default true). If false, such clips are skipped." },
          language: { type: "string", description: "Force a transcription language code (e.g. 'vi', 'en'). Omit to autodetect per clip." },
          model: { type: "string", description: "Whisper model for transcription: tiny|base|small|medium|large-v3 (default 'base')." },
          font_size: { type: "number", description: "Subtitle font size in px (default ~5% of each video's height)." },
          font_path: { type: "string", description: "Absolute path to a .ttf/.ttc font (default a Vietnamese-capable macOS system font, Arial)." },
          position: { type: "string", enum: ["bottom", "top"], description: "Vertical placement of the subtitle (default 'bottom')." },
          box: { type: "boolean", description: "Draw a semi-transparent rounded box behind the text for readability (default true)." },
          output_suffix: { type: "string", description: "Suffix appended to each output stem before .mp4 (default '_sub')." },
          keep_srt: { type: "boolean", description: "Keep the auto-generated .srt files in output_dir (default true)." },
        },
        required: ["clip_paths", "output_dir"],
      },
      handler: async (args: { clip_paths: string[]; output_dir: string; srt_paths?: string[]; transcribe?: boolean; language?: string; model?: string; font_size?: number; font_path?: string; position?: string; box?: boolean; output_suffix?: string; keep_srt?: boolean }) => {
        if (!args.clip_paths || args.clip_paths.length === 0) return { success: false, error: "clip_paths is required (a non-empty array of absolute video paths)." };
        if (!args.output_dir) return { success: false, error: "output_dir is required." };
        const path = await import("node:path");
        const fs = await import("node:fs");
        try { fs.mkdirSync(args.output_dir, { recursive: true }); } catch (e) { return { success: false, error: `cannot create output_dir: ${e instanceof Error ? e.message : String(e)}` }; }

        const ens = await ensureSidecar();
        if (!ens.ok || ens.port === undefined) return { success: false, error: `Engine sidecar unavailable: ${ens.error ?? "unknown"}` };

        const suffix = args.output_suffix ?? "_sub";
        const doTranscribe = args.transcribe !== false;
        const results: Array<Record<string, unknown>> = [];
        let succeeded = 0, failed = 0, skipped = 0;

        const usedOutputs = new Set<string>();
        for (let idx = 0; idx < args.clip_paths.length; idx++) {
          const clip = args.clip_paths[idx];
          const stem = path.basename(clip, path.extname(clip));
          // Iterate by index (not indexOf, which returns the FIRST match → duplicate
          // clip paths read the wrong index-matched srt). Disambiguate same-basename
          // outputs so they don't overwrite each other.
          let outputPath = path.join(args.output_dir, `${stem}${suffix}.mp4`);
          if (usedOutputs.has(outputPath)) outputPath = path.join(args.output_dir, `${stem}${suffix}_${idx + 1}.mp4`);
          usedOutputs.add(outputPath);
          const suppliedSrt = args.srt_paths && args.srt_paths[idx] ? String(args.srt_paths[idx]) : "";

          if (!fs.existsSync(clip)) { results.push({ input: clip, status: "failed", error: "input file not found" }); failed++; continue; }

          let srtPath = suppliedSrt;
          let transcribed = false;
          let segmentCount: number | undefined;
          let detectedLanguage: unknown;

          if (!srtPath) {
            if (!doTranscribe) { results.push({ input: clip, status: "skipped", reason: "no SRT supplied and transcribe:false" }); skipped++; continue; }
            // Auto-transcribe → write SRT next to the output.
            let tjob: Record<string, unknown>;
            try {
              tjob = await runJob(ens.port, "transcribe", {
                path: clip, model: args.model ?? "base", language: args.language ?? null, word_timestamps: false,
              }, { timeoutMs: 600000 });
            } catch (e) { results.push({ input: clip, status: "failed", stage: "transcribe", error: e instanceof Error ? e.message : String(e) }); failed++; continue; }
            const segs = (tjob.segments as Array<unknown>) ?? [];
            detectedLanguage = tjob.language;
            segmentCount = segs.length;
            transcribed = true;
            if (segs.length === 0) { results.push({ input: clip, status: "skipped", reason: "no speech detected (0 segments)", language: tjob.language }); skipped++; continue; }
            srtPath = path.join(args.output_dir, `${stem}.srt`);
            try { fs.writeFileSync(srtPath, (tjob.srt as string) ?? "", "utf-8"); }
            catch (e) { results.push({ input: clip, status: "failed", stage: "write-srt", error: e instanceof Error ? e.message : String(e) }); failed++; continue; }
          }

          // Burn.
          let bjob: Record<string, unknown>;
          try {
            bjob = await runJob(ens.port, "subtitle_burn", {
              input_path: clip, output_path: outputPath, srt_path: srtPath,
              font_size: args.font_size ?? null, font_path: args.font_path ?? null,
              position: args.position === "top" ? "top" : "bottom", box: args.box !== false,
            }, { timeoutMs: 600000 });
          } catch (e) { results.push({ input: clip, status: "failed", stage: "burn", srtPath, transcribed, error: e instanceof Error ? e.message : String(e) }); failed++; continue; }

          if (transcribed && args.keep_srt === false) { try { fs.unlinkSync(srtPath); } catch { /* ignore */ } srtPath = ""; }

          results.push({
            input: clip, status: "ok", output: bjob.outputPath, transcribed,
            srtPath: srtPath || undefined, language: detectedLanguage,
            segmentCount: (bjob.segmentCount as number) ?? segmentCount, burnedCount: bjob.burnedCount,
            duration: bjob.duration, outputBytes: bjob.outputBytes, fontUsed: bjob.fontUsed,
            warnings: (bjob.warnings as unknown[])?.length ? bjob.warnings : undefined,
          });
          succeeded++;
        }

        // PARTIAL-SUCCESS: the batch always returns success:true so per-clip
        // outcomes (ok/skipped/failed) survive in results[] — a per-clip failure
        // (e.g. one missing file) must NOT swallow the whole response (incl. clips
        // that already burned to disk). Genuine TOOL-level failures (bad args /
        // sidecar down) returned success:false+error earlier. `failed`/`allSucceeded`
        // + the note carry the per-clip verdict; the caller inspects results[].
        return {
          success: true,
          data: {
            processed: args.clip_paths.length, succeeded, skipped, failed,
            allSucceeded: failed === 0,
            outputDir: args.output_dir, results,
            sidecar: { port: ens.port, version: ens.version, spawned: ens.spawned },
            note: `Subtitled ${succeeded}/${args.clip_paths.length} clip(s) → ${args.output_dir}${skipped ? `, ${skipped} skipped (no speech / no SRT)` : ""}${failed ? `, ${failed} FAILED — see results[]` : ""}. Headless — Premiere not opened.`,
          },
        };
      },
    },
  };
}
