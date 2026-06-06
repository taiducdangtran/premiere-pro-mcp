import { BridgeOptions } from "../bridge/file-bridge.js";
import { sendCommand } from "../bridge/file-bridge.js";
import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { ensureSidecar, runJob } from "../bridge/sidecar-bridge.js";
import { getAdvancedTools } from "./advanced.js";

/**
 * Sidecar tools — Layer 2 of the Hybrid Plugin (WS-2). These resolve a clip's
 * SOURCE media on the CEP bridge, send the heavy compute to the local Python
 * sidecar (sidecar/), then write the RESULT back onto the timeline using
 * already-verified tools (ripple_delete_range). The sidecar never touches the
 * timeline itself. See docs/plans/ROADMAP.md §WS-2 and sidecar/README.md.
 */
export function getSidecarTools(bridgeOptions: BridgeOptions) {
  return {
    remove_silence_local: {
      description:
        "Auto rough-cut: detect silences in a clip's audio with the local engine sidecar (ffmpeg silencedetect, computed OUTSIDE Premiere — Premiere's API can't read the waveform) and ripple-delete them from the timeline. " +
        "Flow: resolves the clip's SOURCE media file + its timeline mapping (start / source in-out) on the CEP bridge → POSTs the file to the sidecar → gets silence segments in source-file seconds → maps them onto the timeline (speed-aware via the clip's source/timeline duration ratio) → ripple-deletes each range LATEST-FIRST via the verified `ripple_delete_range` primitive (keeps tracks in sync). " +
        "SAFE BY DEFAULT: `dry_run` is TRUE unless you pass `dry_run:false`, so the first call only REPORTS the cut ranges it would make — inspect them, then re-run with dry_run:false to apply. " +
        "SCOPE/GOTCHAS (Sprint 1): operates per single clip (resolve one clip_id) on the ACTIVE sequence; `track_type:'both'` (default) razors ALL targeted tracks at each cut boundary, which is what you want for linked A/V talking-head footage but WILL cut other clips that span those timeline ranges — verify on a SANDBOX. `noise_db` is an ffmpeg dBFS threshold on decoded PCM, NOT Premiere's meter dB (empirical knob). Requires the sidecar set up once (cd sidecar && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt) and ffmpeg (brew install ffmpeg). The MCP server spawns and kills the sidecar automatically.",
      parameters: {
        type: "object" as const,
        properties: {
          clip_id: {
            type: "string",
            description: "Node ID of the timeline clip whose audio to scan for silence. Must be on the ACTIVE sequence.",
          },
          dry_run: {
            type: "boolean",
            description: "If true (DEFAULT), only compute + return the cut ranges WITHOUT modifying the timeline. Pass false to actually ripple-delete.",
          },
          track_type: {
            type: "string",
            enum: ["both", "video", "audio"],
            description: "Which track types ripple_delete_range should cut (default 'both' to keep linked V+A in sync).",
          },
          noise_db: {
            type: "number",
            description: "silencedetect threshold in dBFS (default -30). Lower (e.g. -40) = only quieter passages count as silence; higher (-20) = more aggressive.",
          },
          min_silence: {
            type: "number",
            description: "Minimum silence length to consider a cut, in SOURCE-MEDIA seconds (default 0.5). On a speed-changed clip the on-timeline effect scales by the speed ratio.",
          },
          padding: {
            type: "number",
            description: "Seconds of audio to KEEP on each side of a detected silence so speech onsets aren't clipped (default 0.05, source-media seconds).",
          },
          merge_gap: {
            type: "number",
            description: "Merge two silences separated by less than this many seconds (default 0.10, source-media seconds).",
          },
          min_cut: {
            type: "number",
            description: "Drop final cut segments shorter than this, in SOURCE-MEDIA seconds (default 0.20). A timeline floor of ~1 frame is also always applied after mapping.",
          },
        },
        required: ["clip_id"],
      },
      handler: async (args: {
        clip_id: string;
        dry_run?: boolean;
        track_type?: string;
        noise_db?: number;
        min_silence?: number;
        padding?: number;
        merge_gap?: number;
        min_cut?: number;
      }) => {
        if (!args.clip_id) {
          return { success: false, error: "clip_id is required — the node_id of a timeline clip on the ACTIVE sequence (get it from get_full_sequence_info)." };
        }
        const dryRun = args.dry_run !== false; // default TRUE (safe)
        const trackType = args.track_type === "video" || args.track_type === "audio" ? args.track_type : "both";

        // 1) Resolve the clip's source media + timeline mapping on the CEP bridge.
        const resolveScript = buildToolScript(`
          var __fc = __findClipForMutation("${escapeForExtendScript(args.clip_id)}");
          if (!__fc.ok) return __fc.error;
          var r = __fc.result;
          var clip = r.clip;
          var item = clip.projectItem;
          if (!item) return __error("Clip has no projectItem (synthetic/title clip — no source media to scan).");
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
        if (!resolved.success) return resolved;
        const rd = (resolved.data ?? {}) as {
          mediaPath: string; clipName: string; trackType: string; sequenceName: string;
          startSeconds: number; endSeconds: number; inPoint: number; outPoint: number;
          ticksPerFrame?: string;
        };

        const tlDur = rd.endSeconds - rd.startSeconds;
        const srcDur = rd.outPoint - rd.inPoint;
        if (tlDur <= 0 || srcDur <= 0) {
          return { success: false, error: `Clip '${rd.clipName}' has a non-positive duration (timeline ${tlDur}s, source ${srcDur}s) — cannot map silences.` };
        }
        // ratio = source-seconds consumed per timeline-second. =1 at 100% speed,
        // 2 at 200% (2s of source per 1s of timeline), etc. Speed-correct mapping.
        const ratio = srcDur / tlDur;
        const speedChanged = Math.abs(ratio - 1) > 0.02;

        // 2) Ensure the sidecar is up, run the audio_cut job over the clip's used range.
        const ens = await ensureSidecar();
        if (!ens.ok || ens.port === undefined) {
          return { success: false, error: `Engine sidecar unavailable: ${ens.error ?? "unknown"}` };
        }
        let job: Record<string, unknown>;
        try {
          job = await runJob(ens.port, "audio_cut", {
            path: rd.mediaPath,
            noise_db: args.noise_db ?? -30,
            min_silence: args.min_silence ?? 0.5,
            padding: args.padding ?? 0.05,
            merge_gap: args.merge_gap ?? 0.1,
            min_cut: args.min_cut ?? 0.2,
            range_start: rd.inPoint,
            range_end: rd.outPoint,
          });
        } catch (e) {
          return { success: false, error: e instanceof Error ? e.message : String(e) };
        }

        const silences = (job.silences as Array<{ start: number; end: number; duration: number }>) ?? [];

        // 3) Map source-absolute silences → timeline cut ranges.
        const round = (n: number) => Math.round(n * 1000) / 1000;
        // Snap timeline cut boundaries to the SEQUENCE frame grid. Sprint-1 verify bug: without
        // this, ripple_delete_range snaps its razor to the grid (e.g. 224.057s→224.074s) but its
        // PHASE-A straddle check compares the snapped cut against the un-snapped request with only
        // half-frame tolerance → spurious "straddle" abort → 0s removed. Pre-snapping to the same
        // grid the razor uses makes the cut land exactly on the requested boundary.
        const TICKS_PER_SECOND = 254016000000;
        const tpf = parseFloat(rd.ticksPerFrame ?? "0");
        const snapToFrame = (sec: number): number =>
          tpf > 0 && Number.isFinite(sec)
            ? (Math.round((sec * TICKS_PER_SECOND) / tpf) * tpf) / TICKS_PER_SECOND
            : sec;
        const cutRanges: Array<{ start: number; end: number; duration: number; sourceStart: number; sourceEnd: number }> = [];
        let skippedTiny = 0;
        for (const s of silences) {
          const s0 = Math.max(s.start, rd.inPoint);
          const s1 = Math.min(s.end, rd.outPoint);
          if (s1 <= s0) continue;
          const tStart = snapToFrame(rd.startSeconds + (s0 - rd.inPoint) / ratio);
          const tEnd = snapToFrame(rd.startSeconds + (s1 - rd.inPoint) / ratio);
          if (tEnd - tStart < 0.04) { skippedTiny++; continue; } // < ~1 frame; ripple would reject
          cutRanges.push({ start: round(tStart), end: round(tEnd), duration: round(tEnd - tStart), sourceStart: round(s0), sourceEnd: round(s1) });
        }
        // ripple_delete_range requires LATEST-FIRST ordering so earlier timecodes
        // don't shift under us. Sort descending by start.
        cutRanges.sort((a, b) => b.start - a.start);
        const totalCutSeconds = round(cutRanges.reduce((acc, c) => acc + c.duration, 0));

        const base = {
          clip: rd.clipName,
          sequence: rd.sequenceName,
          mediaPath: rd.mediaPath,
          trackType,
          clipTimeline: { start: round(rd.startSeconds), end: round(rd.endSeconds) },
          clipSource: { in: round(rd.inPoint), out: round(rd.outPoint) },
          speedRatio: round(ratio),
          speedChanged,
          sidecar: { port: ens.port, version: ens.version, spawned: ens.spawned, ffmpegCmd: job.ffmpegCmd },
          detectedSilences: silences.length,
          skippedTinyRanges: skippedTiny,
          cutRanges,
          totalCutSeconds,
        };

        if (dryRun) {
          return {
            success: true,
            data: {
              dryRun: true,
              ...base,
              note: `DRY RUN — nothing was modified. ${cutRanges.length} cut range(s) totalling ${totalCutSeconds}s would be ripple-deleted (track_type='${trackType}'). Re-run with dry_run:false to apply.${speedChanged ? " ⚠️ Clip speed ≠ 100% — mapping used the source/timeline duration ratio; verify the cuts on a SANDBOX." : ""}`,
            },
          };
        }

        if (cutRanges.length === 0) {
          return { success: true, data: { dryRun: false, ...base, applied: 0, note: "No silence ranges to cut." } };
        }

        // 4) Apply each cut LATEST-FIRST via the verified ripple_delete_range.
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
          const reallyRemoved = res.success && data.removed === true && !aborted;
          if (reallyRemoved) { actuallyRemovedSeconds += range.duration; appliedCount++; }
          results.push({ range: { start: range.start, end: range.end }, success: res.success, removed: data.removed, aborted: data.aborted, syncIntegrity: data.syncIntegrity, error: res.error });
        }
        actuallyRemovedSeconds = round(actuallyRemovedSeconds);

        return {
          success: true,
          data: {
            dryRun: false,
            ...base,
            applied: appliedCount,
            rangesAttempted: results.length,
            actuallyRemovedSeconds,
            plannedCutSeconds: totalCutSeconds,
            syncIntegrity,
            anyAborted,
            results,
            note: `Removed ${actuallyRemovedSeconds}s across ${appliedCount}/${results.length} range(s) (planned ${totalCutSeconds}s).${anyAborted ? " ⚠️ At least one range aborted (locked track / clip straddle) — inspect results[] and Ctrl+Z if needed." : ""}${!syncIntegrity ? " ⚠️ A downstream move failed read-back (syncIntegrity:false) — tracks may be desynced; undo and retry." : ""}`,
          },
        };
      },
    },
  };
}
