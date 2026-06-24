import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// B5-C (v1.2.74): stabilization QC. ffmpeg locate — same candidate ladder as export.ts.
function findFfmpegBin(): string | null {
  const candidates = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/opt/local/bin/ffmpeg"];
  for (const c of candidates) { if (existsSync(c)) return c; }
  return null;
}

interface MotionStats {
  frames: number;
  meanMotion: number;
  p95Motion: number;
  maxMotion: number;
  jitter: number; // stddev of the per-frame motion series — the shake signature
}

// Measure inter-frame motion energy of a media file over a range, using STOCK ffmpeg
// (this host's build lacks libvidstab → no vidstabdetect; verified 2026-06-04). We use
// `tblend=all_mode=difference,signalstats` and read the per-frame YAVG (mean luma of the
// difference frame) via `metadata=print`. Higher YAVG = more change between consecutive
// frames. This is a luminance frame-difference PROXY — it captures camera shake AND
// subject motion AND exposure flicker — so it is most rigorous as a RELATIVE before/after
// delta on the same content (subject motion is constant across the two, so the reduction
// is attributable to stabilization). Downscaling to ~320px speeds the pass and damps noise.
function analyzeMotion(opts: {
  ffmpegBin: string;
  sourcePath: string;
  startSeconds?: number;
  durationSeconds?: number;
  scaleWidth: number;
}): { ok: true; stats: MotionStats } | { ok: false; error: string } {
  if (!existsSync(opts.sourcePath)) {
    return { ok: false, error: `Source media not found on disk: ${opts.sourcePath}` };
  }
  const tag = `${process.pid}_${Date.now()}_${Math.round(opts.startSeconds ?? 0)}`;
  const logPath = join(tmpdir(), `pp_motionqc_${tag}.log`);
  const vf = `scale=${opts.scaleWidth}:-2,tblend=all_mode=difference,signalstats,metadata=print:file=${logPath}`;
  const args: string[] = ["-hide_banner", "-loglevel", "error"];
  if (opts.startSeconds && opts.startSeconds > 0) args.push("-ss", String(opts.startSeconds));
  if (opts.durationSeconds && opts.durationSeconds > 0) args.push("-t", String(opts.durationSeconds));
  args.push("-i", opts.sourcePath, "-an", "-vf", vf, "-f", "null", "-");
  try {
    execFileSync(opts.ffmpegBin, args, { stdio: "pipe", timeout: 120000 });
  } catch (e) {
    const stderr = (e as { stderr?: Buffer }).stderr?.toString() ?? "";
    try { if (existsSync(logPath)) unlinkSync(logPath); } catch { /* ignore */ }
    return { ok: false, error: `ffmpeg failed: ${e instanceof Error ? e.message : String(e)}. stderr: ${stderr.slice(-400)}` };
  }
  let txt = "";
  try { txt = readFileSync(logPath, "utf8"); } catch (e) {
    return { ok: false, error: `Could not read ffmpeg metadata log: ${e instanceof Error ? e.message : String(e)}` };
  } finally {
    try { if (existsSync(logPath)) unlinkSync(logPath); } catch { /* ignore */ }
  }
  const ys: number[] = [];
  const re = /lavfi\.signalstats\.YAVG=([0-9.]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(txt)) !== null) ys.push(parseFloat(m[1]));
  if (ys.length === 0) {
    return { ok: false, error: "No motion samples parsed — clip too short (<2 frames) or ffmpeg filter chain unsupported." };
  }
  const n = ys.length;
  const mean = ys.reduce((a, b) => a + b, 0) / n;
  const max = ys.reduce((a, b) => Math.max(a, b), 0);
  const sorted = [...ys].sort((a, b) => a - b);
  const p95 = sorted[Math.min(n - 1, Math.floor(n * 0.95))];
  const variance = ys.reduce((a, b) => a + (b - mean) * (b - mean), 0) / n;
  const jitter = Math.sqrt(variance);
  return {
    ok: true,
    stats: {
      frames: n,
      meanMotion: Math.round(mean * 1000) / 1000,
      p95Motion: Math.round(p95 * 1000) / 1000,
      maxMotion: Math.round(max * 1000) / 1000,
      jitter: Math.round(jitter * 1000) / 1000,
    },
  };
}

// Heuristic band for a single clip's mean motion energy (scale=320 frame-difference YAVG).
// These thresholds are approximate — the reliable signal is the before/after delta in
// compare mode. Documented as such in the tool description and output.
function motionBand(mean: number): { band: string; recommendation: string } {
  if (mean < 0.5) return { band: "stable", recommendation: "Minimal inter-frame motion. Stabilization likely unnecessary; if applied, use low smoothness (≤20) to avoid needless crop." };
  if (mean < 1.5) return { band: "mild", recommendation: "Mild motion. Warp Stabilizer at smoothness ~20–40 should hold with minimal crop. Consider stabilize_clip method 'Smoothness'." };
  if (mean < 3.0) return { band: "moderate", recommendation: "Moderate motion/handheld. Smoothness ~40–60; expect noticeable crop. Verify result with a compare-mode QC pass against the stabilized export." };
  return { band: "shaky", recommendation: "High motion/shaky. Smoothness 50–80 likely needed; expect heavy crop (10–20%). If crop is unacceptable, consider stabilize_with_freeze_fallback or reshoot. Always QC the result in compare mode." };
}

export function getEffectsKeyStabilizeLumetriTools(bridgeOptions: BridgeOptions) {
  return {
    stabilize_clip: {
      description: "Apply the Warp Stabilizer effect to a clip for video stabilization. Uses QE DOM.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip to stabilize",
          },
          smoothness: {
            type: "number",
            description: "Stabilization smoothness percentage (default: 50). Higher = smoother but more cropping.",
          },
          method: {
            type: "string",
            enum: ["Subspace Warp", "Position", "Position, Scale, Rotation"],
            description: "Stabilization method (default: 'Subspace Warp')",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; smoothness?: number; method?: string }) => {
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found: ${escapeForExtendScript(args.node_id)}");
          
          var qeTrack = result.trackType === "video"
            ? qeSeq.getVideoTrackAt(result.trackIndex)
            : null;
          if (!qeTrack) return __error("Warp Stabilizer can only be applied to video clips");
          
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");
          
          // Find and apply Warp Stabilizer
          var warpEff = qe.project.getVideoEffectByName("Warp Stabilizer");
          if (!warpEff || !warpEff.name) return __error("Warp Stabilizer effect not found");
          qeClip.addVideoEffect(warpEff);
          
          // Set properties if specified
          var clip = result.clip;
          var changes = { stabilized: true };
          ${args.smoothness !== undefined || args.method !== undefined ? `
          // Bug #97 (v1.2.22 + v1.2.23 pin): sweep #18 confirmed methodSignature
          // "string" works on Premiere 25.4 — int-enum fallback removed. The
          // setValue chain is kept because individual property writes can still
          // need the time-based variants for some clip states.
          var clipStartTicks = clip.start && clip.start.ticks ? clip.start.ticks : "0";
          var failures = [];

          function tryProp(prop, value, label) {
            var errs = [];
            try { prop.setValue(value, true); return null; } catch(e1) { errs.push("setValue(v,true): " + e1.toString()); }
            try { prop.setValue(value); return null; } catch(e2) { errs.push("setValue(v): " + e2.toString()); }
            try { prop.setValueAtKey(clipStartTicks, value, true); return null; } catch(e3) { errs.push("setValueAtKey: " + e3.toString()); }
            try { prop.setValueAtTime(clipStartTicks, value); return null; } catch(e4) { errs.push("setValueAtTime: " + e4.toString()); }
            return { label: label, errors: errs };
          }

          for (var i = 0; i < clip.components.numItems; i++) {
            var comp = clip.components[i];
            if (comp.displayName === "Warp Stabilizer") {
              for (var p = 0; p < comp.properties.numItems; p++) {
                var prop = comp.properties[p];
                ${args.smoothness !== undefined ? `
                if (prop.displayName === "Smoothness") {
                  var fSmooth = tryProp(prop, ${args.smoothness}, "Smoothness");
                  if (fSmooth) failures.push(fSmooth);
                  else changes.smoothness = ${args.smoothness};
                }` : ""}
                ${args.method !== undefined ? `
                if (prop.displayName === "Method") {
                  var methodStr = "${escapeForExtendScript(args.method)}";
                  var fMethod = tryProp(prop, methodStr, "Method");
                  if (fMethod) failures.push(fMethod);
                  else changes.method = methodStr;
                }` : ""}
              }
              break;
            }
          }
          if (failures.length > 0) changes.failures = failures;
          ` : ""}

          return __result({ clipName: clip.name, info: "Warp Stabilizer applied. Analysis will begin automatically.", changes: changes });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    configure_warp_stabilizer: {
      description:
        "Configure Warp Stabilizer parameters on a clip. The effect must already be applied (use stabilize_clip first). " +
        "All parameters are optional — only specified ones are changed. " +
        "Returns AnalysisStatusCounter so callers can poll background analysis progress.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the clip with Warp Stabilizer applied" },
          result: {
            type: "string",
            enum: ["Smooth Motion", "No Motion"],
            description: "Stabilization goal. 'Smooth Motion' (default) preserves general camera movement; 'No Motion' attempts to fully lock the shot.",
          },
          smoothness: {
            type: "number",
            description: "Smoothness percentage 0-100 (only effective when result='Smooth Motion'). Higher = smoother but more cropping.",
          },
          method: {
            type: "string",
            enum: ["Position", "Position, Scale, Rotation", "Perspective", "Subspace Warp"],
            description: "Tracking method. 'Subspace Warp' (default) is most powerful; fall back to simpler methods if it produces artifacts.",
          },
          framing: {
            type: "string",
            enum: ["Stabilize Only", "Stabilize, Crop", "Stabilize, Crop, Auto-scale", "Stabilize, Synthesize Edges"],
            description: "How to handle borders after stabilization. 'Stabilize, Crop, Auto-scale' (default) zooms in to hide borders.",
          },
          crop_smooth_balance: {
            type: "number",
            description: "Crop Less <-> Smooth More slider, 0-100. Higher = more aggressive smoothing at the cost of more cropping.",
          },
          maximum_scale: {
            type: "number",
            description: "Maximum auto-scale percentage (used when framing has Auto-scale).",
          },
          additional_scale: {
            type: "number",
            description: "Additional manual scale percentage on top of stabilization.",
          },
          rolling_shutter_ripple: {
            type: "number",
            description: "Rolling shutter compensation 0-100. Use for footage from CMOS cameras with strong rolling shutter.",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        result?: string;
        smoothness?: number;
        method?: string;
        framing?: string;
        crop_smooth_balance?: number;
        maximum_scale?: number;
        additional_scale?: number;
        rolling_shutter_ripple?: number;
      }) => {
        const resultMap: Record<string, number> = {
          "Smooth Motion": 0,
          "No Motion": 1,
        };
        const methodMap: Record<string, number> = {
          "Position": 1,
          "Position, Scale, Rotation": 2,
          "Perspective": 4,
          "Subspace Warp": 3,
        };
        const framingMap: Record<string, number> = {
          "Stabilize Only": 0,
          "Stabilize, Crop": 1,
          "Stabilize, Crop, Auto-scale": 2,
          "Stabilize, Synthesize Edges": 3,
        };

        const setLines: string[] = [];
        if (args.result !== undefined) {
          const v = resultMap[args.result];
          if (v === undefined) throw new Error(`Invalid result: ${args.result}`);
          setLines.push(`if (prop.displayName === "Result") { prop.setValue(${v}, true); changes.result = "${escapeForExtendScript(args.result)}"; }`);
        }
        if (args.smoothness !== undefined) {
          setLines.push(`if (prop.displayName === "Smoothness") { prop.setValue(${args.smoothness}, true); changes.smoothness = ${args.smoothness}; }`);
        }
        if (args.method !== undefined) {
          const v = methodMap[args.method];
          if (v === undefined) throw new Error(`Invalid method: ${args.method}`);
          setLines.push(`if (prop.displayName === "Method") { prop.setValue(${v}, true); changes.method = "${escapeForExtendScript(args.method)}"; }`);
        }
        if (args.framing !== undefined) {
          const v = framingMap[args.framing];
          if (v === undefined) throw new Error(`Invalid framing: ${args.framing}`);
          setLines.push(`if (prop.displayName === "Framing") { prop.setValue(${v}, true); changes.framing = "${escapeForExtendScript(args.framing)}"; }`);
        }
        if (args.crop_smooth_balance !== undefined) {
          setLines.push(`if (prop.displayName === "Crop Less <-> Smooth More") { prop.setValue(${args.crop_smooth_balance}, true); changes.crop_smooth_balance = ${args.crop_smooth_balance}; }`);
        }
        if (args.maximum_scale !== undefined) {
          setLines.push(`if (prop.displayName === "Maximum Scale") { prop.setValue(${args.maximum_scale}, true); changes.maximum_scale = ${args.maximum_scale}; }`);
        }
        if (args.additional_scale !== undefined) {
          setLines.push(`if (prop.displayName === "Additional Scale") { prop.setValue(${args.additional_scale}, true); changes.additional_scale = ${args.additional_scale}; }`);
        }
        if (args.rolling_shutter_ripple !== undefined) {
          setLines.push(`if (prop.displayName === "Rolling Shutter Ripple") { prop.setValue(${args.rolling_shutter_ripple}, true); changes.rolling_shutter_ripple = ${args.rolling_shutter_ripple}; }`);
        }

        const script = buildToolScript(`
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          var clip = result.clip;

          var warp = null;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Warp Stabilizer") {
              warp = clip.components[i];
              break;
            }
          }
          if (!warp) return __error("Warp Stabilizer not applied. Call stabilize_clip first.");

          var changes = {};
          var analysisStatus = -1;
          for (var p = 0; p < warp.properties.numItems; p++) {
            var prop = warp.properties[p];
            ${setLines.join("\n            ")}
            if (prop.displayName === "AnalysisStatusCounter") {
              analysisStatus = prop.getValue();
            }
          }

          return __result({
            clipName: clip.name,
            changes: changes,
            analysisStatusCounter: analysisStatus,
            note: "AnalysisStatusCounter increments while background analysis runs. Poll this tool to check progress."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    stabilize_with_freeze_fallback: {
      description:
        "Editor-feedback wrapper (P1 #6 from docs/plans/archive/editor-feedback-2026-05.md): HUY DƯƠNG's handheld b-roll workflow — stabilize OR freeze the clip in one call. Plan recommends option (c) user-override (no auto residual-motion measurement; Premiere exposes no API for that). So this wrapper is a binary switch: `force_freeze=false` (default) applies Warp Stabilizer with smooth-motion defaults; `force_freeze=true` skips Warp and attempts the freeze branch with optional Ken Burns. " +
        "Stabilize branch: applies Warp Stabilizer via QE (idempotent — reuses existing), sets Smoothness / Result / Framing / Method, returns AnalysisStatusCounter so caller can poll background analysis. " +
        "Freeze branch (force_freeze=true): on Premiere 26.2.2 the DOM-level `seq.exportFramePNG`/`exportFrameJPEG` APIs are removed (bug #100 honest-fail), so the wrapper does NOT chain to `freeze_frame`. Instead it attempts clip speed→0 via the proven QE `qeClip.setSpeed(spd,'1',false,false,false)` signature ladder (shared with set_clip_speed_qe; the old boolean-2nd-arg form threw 'Illegal Parameter type'), then VERIFIES the speed actually dropped. On Premiere 26.2.2 `setSpeed(0)` is a silent no-op (verified 2026-06-04), so the branch honest-fails (`mode:'freeze_pending'`, returning speedBefore/After + speedAttempts) and points to the real freeze paths — UI 'Add Frame Hold', or extract_frame_from_source → import → overwrite. It never falsely reports 'frozen'. When the freeze path succeeds and `ken_burns=true`, also applies Transform + 2 keyframes Scale Width/Height (`ken_burns_scale_from` → `ken_burns_scale_to`) across the clip duration for the classic Ken Burns drift. " +
        "Per-clip; video-only.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the handheld b-roll clip" },
          force_freeze: {
            type: "boolean",
            description: "Override: false (default) = apply Warp Stabilizer; true = skip Warp and attempt freeze + optional Ken Burns. Per plan option (c) — the editor decides visually, no auto measurement.",
          },
          warp_smoothness: {
            type: "number",
            description: "Warp Stabilizer Smoothness 0-100 (default 50). Higher = smoother but more cropping. Only when force_freeze=false.",
          },
          warp_method: {
            type: "string",
            enum: ["Position", "Position, Scale, Rotation", "Perspective", "Subspace Warp"],
            description: "Warp tracking method (default 'Subspace Warp', most powerful). Only when force_freeze=false.",
          },
          warp_result: {
            type: "string",
            enum: ["Smooth Motion", "No Motion"],
            description: "Warp goal (default 'Smooth Motion'). Only when force_freeze=false.",
          },
          warp_framing: {
            type: "string",
            enum: ["Stabilize Only", "Stabilize, Crop", "Stabilize, Crop, Auto-scale", "Stabilize, Synthesize Edges"],
            description: "Warp framing handling (default 'Stabilize, Crop, Auto-scale'). Only when force_freeze=false.",
          },
          ken_burns: {
            type: "boolean",
            description: "When force_freeze=true, also apply Transform Scale Width/Height keyframed across the clip for Ken Burns drift (default true).",
          },
          ken_burns_scale_from: { type: "number", description: "Ken Burns start scale percent (default 100). Only when force_freeze=true + ken_burns=true." },
          ken_burns_scale_to: { type: "number", description: "Ken Burns end scale percent (default 110). Only when force_freeze=true + ken_burns=true." },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        force_freeze?: boolean;
        warp_smoothness?: number;
        warp_method?: string;
        warp_result?: string;
        warp_framing?: string;
        ken_burns?: boolean;
        ken_burns_scale_from?: number;
        ken_burns_scale_to?: number;
      }) => {
        const forceFreeze = args.force_freeze === true;
        const warpSmoothness = args.warp_smoothness ?? 50;
        const warpMethod = args.warp_method ?? "Subspace Warp";
        const warpResult = args.warp_result ?? "Smooth Motion";
        const warpFraming = args.warp_framing ?? "Stabilize, Crop, Auto-scale";
        const kenBurns = args.ken_burns !== false;
        const kbFrom = args.ken_burns_scale_from ?? 100;
        const kbTo = args.ken_burns_scale_to ?? 110;

        // Keep this map IDENTICAL to configure_warp_stabilizer.methodMap so the same
        // user-facing method selects the same Premiere Method enum across both tools.
        // (Canonical/most-robust path is the string-based setValue used by stabilize_clip, Bug #97.)
        const methodEnum: Record<string, number> = { "Position": 1, "Position, Scale, Rotation": 2, "Perspective": 4, "Subspace Warp": 3 };
        const resultEnum: Record<string, number> = { "Smooth Motion": 0, "No Motion": 1 };
        const framingEnum: Record<string, number> = { "Stabilize Only": 0, "Stabilize, Crop": 1, "Stabilize, Crop, Auto-scale": 2, "Stabilize, Synthesize Edges": 3 };

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Stabilize/freeze is video-only");
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var forceFreeze = ${forceFreeze};

          if (!forceFreeze) {
            // --- Stabilize branch: apply Warp Stabilizer + configure params ---
            var warp = null;
            for (var i = 0; i < clip.components.numItems; i++) {
              if (clip.components[i].displayName === "Warp Stabilizer") { warp = clip.components[i]; break; }
            }
            var reused = warp !== null;
            if (!warp) {
              var warpEff = qe.project.getVideoEffectByName("Warp Stabilizer");
              if (!warpEff || !warpEff.name) return __error("Warp Stabilizer effect not available in this build");
              qeClip.addVideoEffect(warpEff);
              for (var j = 0; j < clip.components.numItems; j++) {
                if (clip.components[j].displayName === "Warp Stabilizer") { warp = clip.components[j]; break; }
              }
              if (!warp) return __error("Warp Stabilizer applied but component not visible on read-back");
            }

            var changes = {};
            var analysisStatus = null;
            for (var p = 0; p < warp.properties.numItems; p++) {
              var prop = warp.properties[p];
              var n = prop.displayName;
              try {
                if (n === "Result") { prop.setValue(${resultEnum[warpResult]}, true); changes.result = "${warpResult}"; }
                else if (n === "Smoothness") { prop.setValue(${warpSmoothness}, true); changes.smoothness = ${warpSmoothness}; }
                else if (n === "Method") { prop.setValue(${methodEnum[warpMethod]}, true); changes.method = "${warpMethod}"; }
                else if (n === "Framing") { prop.setValue(${framingEnum[warpFraming]}, true); changes.framing = "${warpFraming}"; }
                else if (n === "AnalysisStatusCounter") { analysisStatus = prop.getValue(); }
              } catch(eW) { changes[n] = "setValue threw: " + eW.toString(); }
            }
            return __result({
              mode: "stabilized",
              reused: reused,
              clipName: clip.name,
              warpChanges: changes,
              analysisStatusCounter: analysisStatus,
              note: "Warp analysis runs in background. Poll list_clip_effects to see Banner property reach 'Stabilization is complete'."
            });
          }

          // --- Freeze branch: attempt QE setSpeed->0, VERIFY it actually froze, honest-fail if not ---
          // Polish (v1.2.68): the old path called qeClip.setSpeed(0.001, false, false, false),
          // whose boolean 2nd arg throws "Illegal Parameter type" on 26.2.2. Fixed to the proven
          // string-"1" signature ladder (shared with set_clip_speed_qe) so the call no longer
          // errors. BUT a live probe (2026-06-04, 26.2.2) showed setSpeed(0) is a SILENT NO-OP
          // there — speed stays 1.0 — and nonzero values shift source in/out erratically without
          // holding a frame. So we VERIFY the speed actually dropped and refuse to claim "frozen"
          // when it didn't (zero false-success — same discipline as #149).
          var speedSet = false;
          var speedMethod = null;
          var speedError = null;
          var speedAttempts = [];
          var speedBefore = null, speedAfter = null;
          try { if (typeof clip.getSpeed === "function") speedBefore = clip.getSpeed(); } catch(eSB) {}
          function __trySetSpeed(spd) {
            var sigs = [
              { args: [spd, "1", false, false, false], label: "setSpeed(" + spd + ",'1',false,false,false)" },
              { args: [spd, "1", false, false], label: "setSpeed(" + spd + ",'1',false,false)" },
              { args: [spd, "1", false], label: "setSpeed(" + spd + ",'1',false)" },
              { args: [spd, "1"], label: "setSpeed(" + spd + ",'1')" },
              { args: [spd], label: "setSpeed(" + spd + ")" }
            ];
            for (var s = 0; s < sigs.length; s++) {
              var attempt = { signature: sigs[s].label, thrown: false };
              try {
                var a = sigs[s].args;
                if (a.length === 5) qeClip.setSpeed(a[0], a[1], a[2], a[3], a[4]);
                else if (a.length === 4) qeClip.setSpeed(a[0], a[1], a[2], a[3]);
                else if (a.length === 3) qeClip.setSpeed(a[0], a[1], a[2]);
                else if (a.length === 2) qeClip.setSpeed(a[0], a[1]);
                else qeClip.setSpeed(a[0]);
                attempt.ok = true; speedAttempts.push(attempt);
                return sigs[s].label;
              } catch(eS) {
                attempt.thrown = true; attempt.error = eS.toString();
                speedAttempts.push(attempt);
              }
            }
            return null;
          }
          if (qeClip && typeof qeClip.setSpeed === "function") {
            speedMethod = __trySetSpeed(0);
            if (!speedMethod) speedMethod = __trySetSpeed(0.01);
            if (!speedMethod) speedError = "qeClip.setSpeed rejected every signature/value variant (see speedAttempts)";
          } else {
            speedError = "qeClip.setSpeed is not a function on this build";
          }
          try { if (typeof clip.getSpeed === "function") speedAfter = clip.getSpeed(); } catch(eSA) {}
          // VERIFY the speed dropped toward 0. On 26.2.2 it won't (no-op) -> honest-fail below.
          var speedDropped = (speedBefore !== null && speedAfter !== null && speedBefore > 0)
            ? (speedAfter < speedBefore * 0.5) : false;
          speedSet = (speedMethod !== null) && speedDropped;

          if (!speedSet) {
            return __result({
              mode: "freeze_pending",
              available: false,
              clipName: clip.name,
              speedMethodTried: speedMethod,
              speedBefore: speedBefore,
              speedAfter: speedAfter,
              speedAttempts: speedAttempts,
              error: speedError || ("QE setSpeed did not produce a static frame: on Premiere 26.2.2 setSpeed(0) is a silent no-op (speed stayed at " + speedAfter + "); nonzero values shift source in/out without holding a frame."),
              workaround: "Real freeze on 26.2.2: (1) UI — right-click the clip > Add Frame Hold (or Frame Hold Options). (2) Programmatic — extract_frame_from_source on this clip, import the PNG, then overwrite it across the clip's range for a true held frame. Legacy freeze_frame/exportFramePNG is removed (bug #100). NOTE: the stabilize branch (force_freeze=false, default) works normally."
            });
          }

          // Ken Burns optional.
          var kenBurnsApplied = false;
          var kenBurnsKeys = [];
          if (${kenBurns}) {
            // Find or add Transform.
            var transform = null;
            for (var ti = 0; ti < clip.components.numItems; ti++) {
              if (clip.components[ti].displayName === "Transform" || clip.components[ti].matchName === "AE.ADBE Geometry") { transform = clip.components[ti]; break; }
            }
            if (!transform) {
              var tEff = qe.project.getVideoEffectByName("Transform");
              if (tEff && tEff.name) {
                qeClip.addVideoEffect(tEff);
                for (var tj = 0; tj < clip.components.numItems; tj++) {
                  if (clip.components[tj].displayName === "Transform") { transform = clip.components[tj]; break; }
                }
              }
            }
            if (transform) {
              var sw = null, sh = null, uniform = null;
              for (var tp = 0; tp < transform.properties.numItems; tp++) {
                var tn = transform.properties[tp].displayName;
                if (tn === "Scale Width") sw = transform.properties[tp];
                else if (tn === "Scale Height") sh = transform.properties[tp];
                else if (tn === "Uniform Scale") uniform = transform.properties[tp];
              }
              try { if (uniform) uniform.setValue(true, true); } catch(eU) {}
              if (sw && sh) {
                // Derive clip duration via Track DOM start/end.
                var clipStartSec = 0, clipEndSec = 5;
                try {
                  if (clip.start && typeof clip.start.seconds !== "undefined") clipStartSec = clip.start.seconds;
                  if (clip.end && typeof clip.end.seconds !== "undefined") clipEndSec = clip.end.seconds;
                } catch(eD) {}
                var dur = Math.max(0.1, clipEndSec - clipStartSec);
                function __addK(prop, tSec, value) {
                  try { if (!prop.isTimeVarying()) prop.setTimeVarying(true); } catch(eTV) {}
                  var t = new Time();
                  t.ticks = __secondsToTicks(tSec).toString();
                  prop.addKey(t);
                  prop.setValueAtKey(t, value, true);
                }
                __addK(sw, 0, ${kbFrom});
                __addK(sh, 0, ${kbFrom});
                __addK(sw, dur, ${kbTo});
                __addK(sh, dur, ${kbTo});
                kenBurnsApplied = true;
                kenBurnsKeys = [{ time: 0, scale: ${kbFrom} }, { time: dur, scale: ${kbTo} }];
              }
            }
          }

          return __result({
            mode: "frozen",
            available: true,
            clipName: clip.name,
            speedSet: speedSet,
            speedMethod: speedMethod,
            speedAttempts: speedAttempts,
            kenBurnsApplied: kenBurnsApplied,
            kenBurnsKeyframes: kenBurnsKeys,
            note: "Speed set to ~0 via QE setSpeed (true 0 first, epsilon fallback for builds that reject exactly 0). Ken Burns drifts scale across the clip duration."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_stabilization_qc: {
      description:
        "Stabilization QC / motion analysis — measure how shaky a clip's SOURCE media is, and (compare mode) verify a stabilization pass actually reduced motion. " +
        "Reads the raw source file with ffmpeg; does NOT include timeline Warp Stabilizer / Lumetri / transforms (those aren't in the source). " +
        "Mode A (clip_id): analyze the clip's used source range (inPoint→outPoint). Mode B (project_item_id): analyze from start. Mode C (media_path): analyze a file directly (no host call). " +
        "Set `compare_path` to a second file (e.g. a stabilized export) → reports motion-reduction % and a pass/partial/negligible verdict — this delta is the reliable QC signal. " +
        "METRIC CAVEAT: this is a luminance frame-difference proxy (tblend difference + signalstats YAVG), NOT optical-flow motion vectors — the installed ffmpeg lacks libvidstab/vidstabdetect. It captures camera shake AND subject motion AND exposure flicker, so single-clip bands are heuristic; the before/after delta on the same content is rigorous. " +
        "Requires ffmpeg (`/opt/homebrew/bin/ffmpeg` → `/usr/local/bin/ffmpeg`). Pairs with stabilize_clip / configure_warp_stabilizer / stabilize_with_freeze_fallback.",
      parameters: {
        type: "object" as const,
        properties: {
          clip_id: { type: "string", description: "Timeline clip nodeId (Mode A). Analyzes the clip's used source range (inPoint→outPoint)." },
          project_item_id: { type: "string", description: "Project item nodeId or name (Mode B). Analyzes source from start_seconds for max_analyze_seconds." },
          media_path: { type: "string", description: "Absolute path to a media file (Mode C). No Premiere call — analyze the file directly." },
          compare_path: { type: "string", description: "Optional second media file (e.g. the stabilized export). When set, reports before/after motion-reduction % + verdict. This delta is the most reliable QC signal." },
          start_seconds: { type: "number", description: "Start offset into the source (seconds). Default: clip.inPoint for Mode A, else 0." },
          duration_seconds: { type: "number", description: "Length to analyze (seconds). Default: clip range for Mode A, else max_analyze_seconds. Capped at max_analyze_seconds." },
          max_analyze_seconds: { type: "number", description: "Hard cap on analyzed length to keep the pass fast (default 15). Long clips are truncated to this." },
          scale_width: { type: "number", description: "Downscale width for analysis (default 320). Lower = faster, less sensitive. Both files use the same scale in compare mode." },
        },
        required: [],
      },
      handler: async (args: {
        clip_id?: string;
        project_item_id?: string;
        media_path?: string;
        compare_path?: string;
        start_seconds?: number;
        duration_seconds?: number;
        max_analyze_seconds?: number;
        scale_width?: number;
      }) => {
        const ffmpegBin = findFfmpegBin();
        if (!ffmpegBin) {
          return { success: false, error: "ffmpeg not found at /opt/homebrew/bin/ffmpeg or /usr/local/bin/ffmpeg. Install: brew install ffmpeg" };
        }
        if (!args.clip_id && !args.project_item_id && !args.media_path) {
          return { success: false, error: "apply_stabilization_qc: provide clip_id (Mode A), project_item_id (Mode B), or media_path (Mode C)." };
        }

        const maxAnalyze = args.max_analyze_seconds && args.max_analyze_seconds > 0 ? args.max_analyze_seconds : 15;
        const scaleWidth = args.scale_width && args.scale_width >= 64 ? Math.round(args.scale_width) : 320;

        // Resolve the primary source path + range.
        let sourcePath = args.media_path ?? "";
        let startSeconds = args.start_seconds ?? 0;
        let durationSeconds = args.duration_seconds ?? maxAnalyze;
        let itemName = args.media_path ? args.media_path.split("/").pop() ?? "(file)" : "";
        let resolvedRange: unknown = null;

        if (!args.media_path) {
          const resolveScript = buildToolScript(`
            var item = null;
            var rangeStart = null, rangeDur = null;
            ${args.clip_id ? `
            var fc = __findClip("${escapeForExtendScript(args.clip_id)}");
            if (!fc) return __error("Clip not found in active sequence: ${escapeForExtendScript(args.clip_id)}");
            var clip = fc.clip;
            item = clip.projectItem;
            if (!item) return __error("Clip has no projectItem (synthetic/title clip — no source media to analyze).");
            if (clip.mediaType && String(clip.mediaType).toLowerCase().indexOf("audio") >= 0) return __error("Clip is audio — motion QC is video-only.");
            var inPt = clip.inPoint.seconds;
            var outPt = clip.outPoint.seconds;
            rangeStart = inPt;
            rangeDur = (outPt > inPt) ? (outPt - inPt) : null;
            ` : `
            item = __findProjectItem("${escapeForExtendScript(args.project_item_id ?? "")}");
            if (!item) return __error("Project item not found: ${escapeForExtendScript(args.project_item_id ?? "")}");
            `}
            var mediaPath = "";
            try { if (typeof item.getMediaPath === "function") mediaPath = item.getMediaPath(); } catch(eM) {}
            if (!mediaPath) return __error("No media path on item: " + (item.name || "unknown") + " (offline / proxy-only / synthetic?).");
            return __result({ sourcePath: mediaPath, itemName: item.name, rangeStart: rangeStart, rangeDur: rangeDur });
          `);
          const resolved = await sendCommand(resolveScript, bridgeOptions);
          if (!resolved.success) return resolved;
          const rd = (resolved as { data: { sourcePath: string; itemName: string; rangeStart: number | null; rangeDur: number | null } }).data;
          sourcePath = rd.sourcePath;
          itemName = rd.itemName;
          resolvedRange = { rangeStart: rd.rangeStart, rangeDur: rd.rangeDur };
          // Default the analyzed window to the clip's used range (Mode A) when caller didn't override.
          if (args.start_seconds === undefined && typeof rd.rangeStart === "number") startSeconds = rd.rangeStart;
          if (args.duration_seconds === undefined && typeof rd.rangeDur === "number" && rd.rangeDur > 0) durationSeconds = rd.rangeDur;
        }

        // Enforce the analyze cap.
        const truncated = durationSeconds > maxAnalyze;
        if (truncated) durationSeconds = maxAnalyze;

        const primary = analyzeMotion({ ffmpegBin, sourcePath, startSeconds, durationSeconds, scaleWidth });
        if (!primary.ok) return { success: false, error: primary.error };

        const band = motionBand(primary.stats.meanMotion);
        const out: Record<string, unknown> = {
          tool: "apply_stabilization_qc",
          mode: args.clip_id ? "clip" : args.project_item_id ? "project_item" : "media_path",
          sourcePath,
          itemName,
          analyzedRange: { startSeconds: Math.round(startSeconds * 1000) / 1000, durationSeconds: Math.round(durationSeconds * 1000) / 1000, truncatedToCap: truncated, capSeconds: maxAnalyze },
          scaleWidth,
          motion: primary.stats,
          band: band.band,
          recommendation: band.recommendation,
          metricNote: "meanMotion/p95/max/jitter are scale-normalized luminance frame-difference (YAVG) — a motion-energy PROXY, not optical-flow vectors (libvidstab absent). jitter (stddev) is the shake signature: high jitter relative to mean ≈ shake; high mean + low jitter ≈ smooth sustained pan. For a rigorous verdict use compare_path.",
        };
        if (resolvedRange) out.clipSourceRange = resolvedRange;

        // Compare mode: analyze the second file over the same window + scale and report the delta.
        if (args.compare_path) {
          const compare = analyzeMotion({ ffmpegBin, sourcePath: args.compare_path, startSeconds, durationSeconds, scaleWidth });
          if (!compare.ok) {
            out.compareError = compare.error;
          } else {
            const before = primary.stats.meanMotion;
            const after = compare.stats.meanMotion;
            const reductionPct = before > 0 ? Math.round((1 - after / before) * 1000) / 10 : 0;
            let verdict: string;
            if (reductionPct >= 40) verdict = "effective";
            else if (reductionPct >= 10) verdict = "partial";
            else if (reductionPct > -10) verdict = "negligible";
            else verdict = "worse"; // stabilized file shows MORE motion energy than original
            out.compare = {
              comparePath: args.compare_path,
              compareMotion: compare.stats,
              motionReductionPct: reductionPct,
              verdict,
              note: "motionReductionPct = (1 − after.mean/before.mean)×100, measured on the same window+scale. 'worse' (negative) usually means mismatched files/ranges or added jitter from over-cranked smoothing.",
            };
          }
        }

        return { success: true, data: out };
      },
    },

    apply_ultra_key: {
      description:
        "Apply Ultra Key (chroma key) effect to a clip with optional key color and quality preset. " +
        "Use set_ultra_key_settings afterwards for fine-tuning matte generation, cleanup, spill suppression, and color correction.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          key_color: {
            type: "array",
            items: { type: "number" },
            description: "Key color as [R, G, B] with each component 0-255 (default: [0, 255, 0] green screen). Optionally a 4th element for alpha 0-255.",
          },
          setting: {
            type: "string",
            enum: ["Default", "Relaxed", "Aggressive"],
            description: "Quality preset. 'Default' balances speed/quality; 'Aggressive' keys harder but may chew into subject; 'Relaxed' preserves detail but lets more spill through.",
          },
          output: {
            type: "string",
            enum: ["Composite", "Alpha Channel", "Color Channel"],
            description: "Output mode. 'Composite' (default) shows the keyed result; 'Alpha Channel' shows the matte for inspection.",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        key_color?: number[];
        setting?: string;
        output?: string;
      }) => {
        const settingMap: Record<string, number> = { "Default": 0, "Relaxed": 1, "Aggressive": 2 };
        const outputMap: Record<string, number> = { "Composite": 0, "Alpha Channel": 1, "Color Channel": 2 };

        const kc = args.key_color ?? [0, 255, 0];
        if (kc.length < 3 || kc.length > 4) throw new Error("key_color must be [R,G,B] or [R,G,B,A]");
        const r = kc[0], g = kc[1], b = kc[2], a = kc.length === 4 ? kc[3] : 255;

        const settingVal = args.setting !== undefined ? settingMap[args.setting] : undefined;
        if (args.setting !== undefined && settingVal === undefined) throw new Error(`Invalid setting: ${args.setting}`);
        const outputVal = args.output !== undefined ? outputMap[args.output] : undefined;
        if (args.output !== undefined && outputVal === undefined) throw new Error(`Invalid output: ${args.output}`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Ultra Key requires a video clip");

          var qeTrack = qeSeq.getVideoTrackAt(result.trackIndex);
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          // Skip if already applied
          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Ultra Key") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Ultra Key");
            if (!eff || !eff.name) return __error("Ultra Key effect not found");
            qeClip.addVideoEffect(eff);
          }

          // Configure
          var ultra = null;
          for (var j = 0; j < clip.components.numItems; j++) {
            if (clip.components[j].displayName === "Ultra Key") { ultra = clip.components[j]; break; }
          }
          if (!ultra) return __error("Ultra Key not found after apply");

          var changes = { applied: !already };
          for (var p = 0; p < ultra.properties.numItems; p++) {
            var prop = ultra.properties[p];
            if (prop.displayName === "Key Color") {
              prop.setColorValue(${r}, ${g}, ${b}, ${a});
              changes.key_color = [${r}, ${g}, ${b}, ${a}];
            }
            ${settingVal !== undefined ? `if (prop.displayName === "Setting") { prop.setValue(${settingVal}, true); changes.setting = "${escapeForExtendScript(args.setting!)}"; }` : ""}
            ${outputVal !== undefined ? `if (prop.displayName === "Output") { prop.setValue(${outputVal}, true); changes.output = "${escapeForExtendScript(args.output!)}"; }` : ""}
          }

          return __result({ clipName: clip.name, changes: changes });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_ultra_key_settings: {
      description:
        "Fine-tune Ultra Key matte generation, matte cleanup, spill suppression, and color correction parameters on a clip (effect must already be applied). " +
        "All parameters are optional; only specified ones are changed. " +
        "Note: Premiere 25.4 does NOT expose programmatic toggles for the section enable checkboxes (Matte Generation, Matte Cleanup, etc.) — those are UI-only. " +
        "However, individual numeric parameters take effect regardless of the visual section toggle.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the clip with Ultra Key applied" },

          transparency: { type: "number", description: "Matte transparency 0-100 (default 45)" },
          highlight: { type: "number", description: "Matte highlight 0-100 (default 10)" },
          shadow: { type: "number", description: "Matte shadow 0-100 (default 50)" },
          tolerance: { type: "number", description: "Matte tolerance 0-100 (default 50)" },
          pedestal: { type: "number", description: "Matte pedestal 0-100 (default 10)" },

          choke: { type: "number", description: "Matte choke 0-100" },
          soften: { type: "number", description: "Matte soften 0-100" },
          contrast: { type: "number", description: "Matte contrast 0-100" },
          mid_point: { type: "number", description: "Matte mid point 0-100 (default 50)" },

          desaturate: { type: "number", description: "Spill desaturate 0-100 (default 25)" },
          range: { type: "number", description: "Spill range 0-100 (default 50)" },
          spill: { type: "number", description: "Spill 0-100 (default 50)" },
          luma: { type: "number", description: "Spill luma 0-100 (default 50)" },

          saturation: { type: "number", description: "Saturation 0-200 (default 100)" },
          hue: { type: "number", description: "Hue -180 to 180 (default 0)" },
          luminance: { type: "number", description: "Luminance 0-200 (default 100)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        transparency?: number; highlight?: number; shadow?: number; tolerance?: number; pedestal?: number;
        choke?: number; soften?: number; contrast?: number; mid_point?: number;
        desaturate?: number; range?: number; spill?: number; luma?: number;
        saturation?: number; hue?: number; luminance?: number;
      }) => {
        const numProps: Array<[string, number | undefined, string]> = [
          ["Transparency", args.transparency, "transparency"],
          ["Highlight", args.highlight, "highlight"],
          ["Shadow", args.shadow, "shadow"],
          ["Tolerance", args.tolerance, "tolerance"],
          ["Pedestal", args.pedestal, "pedestal"],
          ["Choke", args.choke, "choke"],
          ["Soften", args.soften, "soften"],
          ["Contrast", args.contrast, "contrast"],
          ["Mid Point", args.mid_point, "mid_point"],
          ["Desaturate", args.desaturate, "desaturate"],
          ["Range", args.range, "range"],
          ["Spill", args.spill, "spill"],
          ["Luma", args.luma, "luma"],
          ["Saturation", args.saturation, "saturation"],
          ["Hue", args.hue, "hue"],
          ["Luminance", args.luminance, "luminance"],
        ];

        const numLines = numProps
          .filter(([, v]) => v !== undefined)
          .map(([name, v, key]) => `if (prop.displayName === "${name}") { prop.setValue(${v}, true); changes.${key} = ${v}; }`);

        const script = buildToolScript(`
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          var clip = result.clip;

          var ultra = null;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Ultra Key") { ultra = clip.components[i]; break; }
          }
          if (!ultra) return __error("Ultra Key not applied. Call apply_ultra_key first.");

          var changes = {};
          for (var p = 0; p < ultra.properties.numItems; p++) {
            var prop = ultra.properties[p];
            ${numLines.join("\n            ")}
          }

          return __result({ clipName: clip.name, changes: changes });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_crop_mask: {
      description:
        "Apply (or update) the Crop effect as a rectangular mask workaround. Premiere 25.4 ExtendScript has no real mask API (no addMask/addBezierMask), " +
        "so rectangular mask = Crop effect with L/T/R/B percentages. " +
        "All percentages are 0-100 (% of frame width/height to crop in from each edge). " +
        "Edge Feather softens the rectangular boundary; Zoom enabled scales the cropped area back to full frame.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          left: { type: "number", description: "Crop from left edge, 0-100% (default 0)" },
          top: { type: "number", description: "Crop from top edge, 0-100% (default 0)" },
          right: { type: "number", description: "Crop from right edge, 0-100% (default 0)" },
          bottom: { type: "number", description: "Crop from bottom edge, 0-100% (default 0)" },
          zoom: { type: "boolean", description: "Zoom cropped area back to full frame (default false)" },
          edge_feather: { type: "number", description: "Soften crop edges 0-100 (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        left?: number;
        top?: number;
        right?: number;
        bottom?: number;
        zoom?: boolean;
        edge_feather?: number;
      }) => {
        const setLines: string[] = [];
        if (args.left !== undefined) setLines.push(`if (crop.properties[0] && crop.properties[0].displayName === "Left") { crop.properties[0].setValue(${args.left}, true); changes.left = ${args.left}; }`);
        if (args.top !== undefined) setLines.push(`if (crop.properties[1] && crop.properties[1].displayName === "Top") { crop.properties[1].setValue(${args.top}, true); changes.top = ${args.top}; }`);
        if (args.right !== undefined) setLines.push(`if (crop.properties[2] && crop.properties[2].displayName === "Right") { crop.properties[2].setValue(${args.right}, true); changes.right = ${args.right}; }`);
        if (args.bottom !== undefined) setLines.push(`if (crop.properties[3] && crop.properties[3].displayName === "Bottom") { crop.properties[3].setValue(${args.bottom}, true); changes.bottom = ${args.bottom}; }`);
        if (args.zoom !== undefined) setLines.push(`if (crop.properties[4] && crop.properties[4].displayName === "Zoom") { crop.properties[4].setValue(${args.zoom}, true); changes.zoom = ${args.zoom}; }`);
        if (args.edge_feather !== undefined) setLines.push(`if (crop.properties[5] && crop.properties[5].displayName === "Edge Feather") { crop.properties[5].setValue(${args.edge_feather}, true); changes.edge_feather = ${args.edge_feather}; }`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Crop requires a video clip");

          var qeTrack = qeSeq.getVideoTrackAt(result.trackIndex);
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Crop") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Crop");
            if (!eff || !eff.name) return __error("Crop effect not found");
            qeClip.addVideoEffect(eff);
          }

          var crop = null;
          for (var j = 0; j < clip.components.numItems; j++) {
            if (clip.components[j].displayName === "Crop") { crop = clip.components[j]; break; }
          }
          if (!crop) return __error("Crop not found after apply");

          var changes = { applied: !already };
          ${setLines.join("\n          ")}

          return __result({ clipName: clip.name, changes: changes });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_track_matte_key: {
      description:
        "Apply Track Matte Key effect to a video clip and point its Matte property at another video track. " +
        "Lets you constrain a clip's visibility to a shape/text/gradient defined on another track — the canonical workaround for non-rectangular mattes on Premiere 25.4+ (where addMask/bezier API is gone, see BLOCKED.md §\"Mask API gone\"). Companion to `apply_crop_mask` (rectangular) and `apply_edge_feather`. " +
        "Effect matchName: AE.ADBE Legacy Key Track Matte. Three properties: Matte (track number, 1-based UI), Composite Using (0=Alpha, 1=Luma), and a reverse boolean. The matte track must have content at the same timeline range as the target clip — usually placed directly above. Reapplying on a clip that already has Track Matte Key updates the same component (no duplicate).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the target video clip (matte applied here)" },
          matte_video_track: {
            type: "number",
            description: "1-based video track NUMBER as shown in Premiere UI (Video 1 = 1, Video 2 = 2, ...). Maps directly to the Matte property dropdown. If omitted, Matte stays at its current value (None = 4294967295 when first applied).",
          },
          composite_using: {
            type: "string",
            enum: ["alpha", "luma"],
            description: "How to interpret the matte source: 'alpha' (default) reads matte's alpha channel; 'luma' reads matte's luminance.",
          },
          reverse: { type: "boolean", description: "Invert the matte (default false)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        matte_video_track?: number;
        composite_using?: "alpha" | "luma";
        reverse?: boolean;
      }) => {
        const setLines: string[] = [];
        if (args.matte_video_track !== undefined) {
          // Property 0 ("Matte:") accepts the 1-based UI track number. 4294967295 = None sentinel.
          setLines.push(
            `if (tm.properties[0]) { tm.properties[0].setValue(${args.matte_video_track}, true); changes.matte_video_track = ${args.matte_video_track}; }`
          );
        }
        if (args.composite_using !== undefined) {
          const cuVal = args.composite_using === "luma" ? 1 : 0;
          setLines.push(
            `if (tm.properties[1]) { tm.properties[1].setValue(${cuVal}, true); changes.composite_using = "${args.composite_using}"; }`
          );
        }
        if (args.reverse !== undefined) {
          setLines.push(
            `if (tm.properties[2]) { tm.properties[2].setValue(${args.reverse ? "true" : "false"}, true); changes.reverse = ${args.reverse}; }`
          );
        }

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Track Matte Key requires a video clip");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Track Matte Key") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Track Matte Key");
            if (!eff || !eff.name) return __error("Track Matte Key effect not found via QE");
            qeClip.addVideoEffect(eff);
          }

          var tm = null;
          for (var j = 0; j < clip.components.numItems; j++) {
            if (clip.components[j].displayName === "Track Matte Key") { tm = clip.components[j]; break; }
          }
          if (!tm) return __error("Track Matte Key component not found after apply");

          // Sanity: validate matte_video_track is within current sequence track range when provided.
          ${args.matte_video_track !== undefined ? `
          var seq = app.project.activeSequence;
          var numTracks = seq.videoTracks.numTracks;
          if (${args.matte_video_track} < 1 || ${args.matte_video_track} > numTracks) {
            return __error("matte_video_track " + ${args.matte_video_track} + " out of range (sequence has " + numTracks + " video tracks; valid 1.." + numTracks + ")");
          }
          ` : ""}

          var changes = { applied: !already };
          ${setLines.join("\n          ")}

          // Read-back current state of the 3 properties for caller verification.
          var current = {
            matte: tm.properties[0] ? tm.properties[0].getValue() : null,
            compositeUsing: tm.properties[1] ? tm.properties[1].getValue() : null,
            reverse: tm.properties[2] ? tm.properties[2].getValue() : null
          };

          return __result({
            clipName: clip.name,
            trackIndex: result.trackIndex,
            changes: changes,
            current: current,
            note: "Matte property uses 1-based UI track numbering (Video 1=1, Video 2=2, ...). Sentinel 4294967295 = None. Composite Using: 0=Alpha, 1=Luma."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_lumetri_creative: {
      description:
        "Set Lumetri Color → Creative section parameters (Faded Film, Sharpen, Vibrance, Saturation, Tint Balance). " +
        "Effect must already be applied (use color_correct or apply_effect 'Lumetri Color' first). " +
        "Lumetri has duplicated property names across sections (e.g., 3 'Saturation' props), so this tool addresses Creative section by fixed indices verified in Premiere 25.4.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the clip with Lumetri Color applied" },
          faded_film: { type: "number", description: "Faded Film 0-100 (idx 40)" },
          sharpen: { type: "number", description: "Sharpen -100 to 100 (idx 41)" },
          vibrance: { type: "number", description: "Vibrance -100 to 100 (idx 42)" },
          saturation: { type: "number", description: "Saturation 0-200 (idx 43)" },
          tint_balance: { type: "number", description: "Tint Balance -100 to 100 (idx 45)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        faded_film?: number;
        sharpen?: number;
        vibrance?: number;
        saturation?: number;
        tint_balance?: number;
      }) => {
        const setLines: string[] = [];
        const push = (idx: number, name: string, key: keyof typeof args) => {
          const v = args[key];
          if (v !== undefined) {
            setLines.push(`if (lumetri.properties[${idx}] && lumetri.properties[${idx}].displayName === "${name}") { lumetri.properties[${idx}].setValue(${v}, true); changes.${key} = ${v}; }`);
          }
        };
        push(40, "Faded Film", "faded_film");
        push(41, "Sharpen", "sharpen");
        push(42, "Vibrance", "vibrance");
        push(43, "Saturation", "saturation");
        push(45, "Tint Balance", "tint_balance");

        const script = buildToolScript(`
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          var clip = result.clip;

          var lumetri = null;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Lumetri Color") { lumetri = clip.components[i]; break; }
          }
          if (!lumetri) return __error("Lumetri Color not applied");

          var changes = {};
          ${setLines.join("\n          ")}

          return __result({ clipName: clip.name, changes: changes });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_lumetri_hsl_secondary: {
      description:
        "Set Lumetri Color → HSL Secondary section refinement parameters (Denoise, Blur, Temperature, Tint, Contrast, Sharpen, Saturation). " +
        "Use this for selective color correction after isolating a hue range in HSL Secondary. " +
        "Effect must already be applied. Color picker (Set/Add/Remove key colors) is not exposed here — use the UI for keying setup, then this tool for the refinement adjustments.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the clip with Lumetri Color applied" },
          denoise: { type: "number", description: "Denoise the keyed selection 0-100 (idx 95)" },
          blur: { type: "number", description: "Blur the keyed selection 0-100 (idx 96)" },
          temperature: { type: "number", description: "Temperature adjustment for the keyed range -100 to 100 (idx 101)" },
          tint: { type: "number", description: "Tint adjustment -100 to 100 (idx 102)" },
          contrast: { type: "number", description: "Contrast adjustment -100 to 100 (idx 103)" },
          sharpen: { type: "number", description: "Sharpen the keyed selection -100 to 100 (idx 104)" },
          saturation: { type: "number", description: "Saturation 0-200 (idx 105)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        denoise?: number;
        blur?: number;
        temperature?: number;
        tint?: number;
        contrast?: number;
        sharpen?: number;
        saturation?: number;
      }) => {
        const setLines: string[] = [];
        const push = (idx: number, name: string, key: keyof typeof args) => {
          const v = args[key];
          if (v !== undefined) {
            setLines.push(`if (lumetri.properties[${idx}] && lumetri.properties[${idx}].displayName === "${name}") { lumetri.properties[${idx}].setValue(${v}, true); changes.${key} = ${v}; }`);
          }
        };
        push(95, "Denoise", "denoise");
        push(96, "Blur", "blur");
        push(101, "Temperature", "temperature");
        push(102, "Tint", "tint");
        push(103, "Contrast", "contrast");
        push(104, "Sharpen", "sharpen");
        push(105, "Saturation", "saturation");

        const script = buildToolScript(`
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          var clip = result.clip;

          var lumetri = null;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Lumetri Color") { lumetri = clip.components[i]; break; }
          }
          if (!lumetri) return __error("Lumetri Color not applied");

          var changes = {};
          ${setLines.join("\n          ")}

          return __result({ clipName: clip.name, changes: changes });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_lumetri_vignette: {
      description:
        "Set Lumetri Color → Vignette section parameters (Amount, Midpoint, Roundness, Feather). " +
        "Effect must already be applied. Negative Amount = darker corners (most common); positive = brighter corners.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the clip with Lumetri Color applied" },
          amount: { type: "number", description: "Vignette amount, typically -5 to 5 (Premiere clamps automatically). Negative = darker corners. Idx 110." },
          midpoint: { type: "number", description: "Midpoint 0-100 (default 50). Idx 111." },
          roundness: { type: "number", description: "Roundness -100 to 100 (default 0). Idx 112." },
          feather: { type: "number", description: "Feather 0-100 (default 50). Idx 113." },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        amount?: number;
        midpoint?: number;
        roundness?: number;
        feather?: number;
      }) => {
        const setLines: string[] = [];
        const push = (idx: number, name: string, key: keyof typeof args) => {
          const v = args[key];
          if (v !== undefined) {
            setLines.push(`if (lumetri.properties[${idx}] && lumetri.properties[${idx}].displayName === "${name}") { lumetri.properties[${idx}].setValue(${v}, true); changes.${key} = ${v}; }`);
          }
        };
        push(110, "Amount", "amount");
        push(111, "Midpoint", "midpoint");
        push(112, "Roundness", "roundness");
        push(113, "Feather", "feather");

        const script = buildToolScript(`
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          var clip = result.clip;

          var lumetri = null;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Lumetri Color") { lumetri = clip.components[i]; break; }
          }
          if (!lumetri) return __error("Lumetri Color not applied");

          var changes = {};
          ${setLines.join("\n          ")}

          return __result({ clipName: clip.name, changes: changes });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_mc_look: {
      description:
        "Editor-feedback wrapper (v1.2.43, extended v1.2.63 B4-1): the MC color + skin pipeline TGLT editors run on every Style B (presenter) video. Single atomic ExtendScript: applies Lumetri Color to the adjustment layer if not already present, writes the Creative-section preset for the chosen `intensity` (subtle / normal / strong) plus a slight warm `Tint Balance` when `preserve_warmth`, then loops over `mc_clip_ids` and inlines the Camera Blur skin-smoothing chain. " +
        "v1.2.63 additions: `add_detail_pass` (default true) chains Unsharp Mask with high threshold after Camera Blur to recover detail on eyes/lips/hair without sharpening smooth skin; `add_vignette` (default false) writes a subtle Lumetri Vignette on the adjustment layer. Re-apply guard: if Camera Blur already exists on a MC clip, mutates the Percent Blur value instead of stacking a duplicate. " +
        "Limitations: does NOT set the HSL Secondary key range (hue/sat/lum picker) — Adobe exposes no DOM API for the color picker, so editors still pick the skin hue range manually in the Lumetri UI before running this tool. The Lumetri Creative + Tint Balance values land on the adjustment layer; skin smoothing lands on the MC clips themselves (per-clip Camera Blur + optional Unsharp Mask).",
      parameters: {
        type: "object" as const,
        properties: {
          adjustment_layer_id: {
            type: "string",
            description: "Node ID of the adjustment layer that overlays the MC scenes. Lumetri Creative + warmth tint write here.",
          },
          mc_clip_ids: {
            type: "array",
            items: { type: "string" },
            description: "Node IDs of the clips containing the MC's face (Camera Blur skin smoothing is applied to each). Omit/empty = grading only, no per-clip skin smoothing.",
          },
          intensity: {
            type: "string",
            enum: ["subtle", "normal", "strong"],
            description: "Look strength preset (default 'normal'). Maps to fixed Faded Film / Vibrance / Saturation values verified against TGLT Style B output.",
          },
          preserve_warmth: {
            type: "boolean",
            description: "If true (default), pushes a small negative Tint Balance to keep the skin warm. Set false for cool/clinical looks.",
          },
          skin_smoothing_intensity: {
            type: "number",
            description: "Camera Blur Percent Blur for the skin smoothing pass (0-100, default 20). Mirrors the apply_skin_tone_smoothing default — keep low to retain detail.",
          },
          add_detail_pass: {
            type: "boolean",
            description: "If true (default), chains Unsharp Mask (Amount=70, Radius=1.5, Threshold=20) after Camera Blur on each MC clip to recover micro-detail on eyes/lips/hair. High threshold prevents sharpening smooth skin areas. Set false to skip.",
          },
          add_vignette: {
            type: "boolean",
            description: "If true, writes a subtle Lumetri Vignette (Amount=-1.0, Midpoint=50) on the adjustment layer to focus attention on the MC. Default false.",
          },
        },
        required: ["adjustment_layer_id"],
      },
      handler: async (args: {
        adjustment_layer_id: string;
        mc_clip_ids?: string[];
        intensity?: "subtle" | "normal" | "strong";
        preserve_warmth?: boolean;
        skin_smoothing_intensity?: number;
        add_detail_pass?: boolean;
        add_vignette?: boolean;
      }) => {
        const intensity = args.intensity ?? "normal";
        const preserveWarmth = args.preserve_warmth !== false;
        const smoothingIntensity = args.skin_smoothing_intensity ?? 20;
        const addDetailPass = args.add_detail_pass !== false;
        const addVignette = args.add_vignette === true;
        const mcClipIds = args.mc_clip_ids ?? [];

        // Look preset table — derived from the editor-feedback plan (P0 #1).
        const preset = {
          subtle: { faded_film: 10, vibrance: 10, saturation: 105 },
          normal: { faded_film: 20, vibrance: 20, saturation: 110 },
          strong: { faded_film: 35, vibrance: 30, saturation: 115 },
        }[intensity];
        const tintBalance = preserveWarmth ? -10 : 0;

        const mcIdsLiteral = JSON.stringify(mcClipIds);
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");

          // Step 1 — find the adjustment layer clip + ensure Lumetri Color is applied.
          var adjResult = __findClip("${escapeForExtendScript(args.adjustment_layer_id)}");
          if (!adjResult) return __error("Adjustment layer clip not found");
          if (adjResult.trackType !== "video") return __error("adjustment_layer_id must be a video clip");
          var adjClip = adjResult.clip;
          var qeAdj = __getQEClip(adjResult);
          if (!qeAdj) return __error("QE clip not found for adjustment layer");

          var lumetri = null;
          for (var i = 0; i < adjClip.components.numItems; i++) {
            if (adjClip.components[i].displayName === "Lumetri Color") { lumetri = adjClip.components[i]; break; }
          }
          if (!lumetri) {
            var lumetriEff = qe.project.getVideoEffectByName("Lumetri Color");
            if (!lumetriEff || !lumetriEff.name) return __error("Lumetri Color effect not available in this build");
            qeAdj.addVideoEffect(lumetriEff);
            for (var j = 0; j < adjClip.components.numItems; j++) {
              if (adjClip.components[j].displayName === "Lumetri Color") { lumetri = adjClip.components[j]; break; }
            }
            if (!lumetri) return __error("Lumetri Color applied but component not visible on read-back");
          }

          // Step 2 — Lumetri Creative section (indices verified by set_lumetri_creative).
          var lumetriChanges = {};
          function setLumetri(idx, expected, value, key) {
            if (lumetri.properties[idx] && lumetri.properties[idx].displayName === expected) {
              try { lumetri.properties[idx].setValue(value, true); lumetriChanges[key] = value; }
              catch(eSv) { lumetriChanges[key] = "setValue threw: " + eSv.toString(); }
            } else {
              lumetriChanges[key] = "displayName mismatch at idx " + idx;
            }
          }
          setLumetri(40, "Faded Film", ${preset.faded_film}, "faded_film");
          setLumetri(42, "Vibrance",   ${preset.vibrance},   "vibrance");
          setLumetri(43, "Saturation", ${preset.saturation}, "saturation");
          if (${tintBalance} !== 0) setLumetri(45, "Tint Balance", ${tintBalance}, "tint_balance");

          // Step 2b — optional Vignette on adjustment layer (B4-1 add_vignette).
          if (${addVignette}) {
            setLumetri(110, "Amount",   -1.0, "vignette_amount");
            setLumetri(111, "Midpoint", 50,   "vignette_midpoint");
          }

          // Step 3 — per-MC-clip skin smoothing (inline Camera Blur, mirrors apply_skin_tone_smoothing).
          var mcIds = ${mcIdsLiteral};
          var smoothing = ${smoothingIntensity};
          var mcResults = [];
          for (var mi = 0; mi < mcIds.length; mi++) {
            var mid = mcIds[mi];
            var mr = __findClip(mid);
            if (!mr) { mcResults.push({ nodeId: mid, smoothed: false, error: "clip not found" }); continue; }
            if (mr.trackType !== "video") { mcResults.push({ nodeId: mid, smoothed: false, error: "not a video clip" }); continue; }
            var qeMC = __getQEClip(mr);
            if (!qeMC) { mcResults.push({ nodeId: mid, smoothed: false, error: "QE clip not found" }); continue; }
            var mcClip = mr.clip;

            var hadCamBlur = false;
            for (var ck = 0; ck < mcClip.components.numItems; ck++) {
              if (mcClip.components[ck].displayName === "Camera Blur") { hadCamBlur = true; break; }
            }
            if (!hadCamBlur) {
              var camEff = qe.project.getVideoEffectByName("Camera Blur");
              if (!camEff || !camEff.name) { mcResults.push({ nodeId: mid, smoothed: false, error: "Camera Blur effect not available" }); continue; }
              qeMC.addVideoEffect(camEff);
            }
            var blurSet = false;
            for (var cj = 0; cj < mcClip.components.numItems; cj++) {
              var comp = mcClip.components[cj];
              if (comp.displayName !== "Camera Blur") continue;
              for (var pp = 0; pp < comp.properties.numItems; pp++) {
                if (comp.properties[pp].displayName === "Percent Blur") {
                  try { comp.properties[pp].setValue(smoothing, true); blurSet = true; }
                  catch(eBP) {}
                  break;
                }
              }
              break;
            }
            // Step 3b — optional Unsharp Mask detail pass (B4-1 add_detail_pass).
            // High threshold (~20) prevents sharpening flat skin; recovers eyes/lips/hair.
            var detailApplied = false;
            if (${addDetailPass}) {
              var hadUnsharp = false;
              for (var uk = 0; uk < mcClip.components.numItems; uk++) {
                if (mcClip.components[uk].displayName === "Unsharp Mask") { hadUnsharp = true; break; }
              }
              if (!hadUnsharp) {
                var unsharpEff = qe.project.getVideoEffectByName("Unsharp Mask");
                if (unsharpEff && unsharpEff.name) qeMC.addVideoEffect(unsharpEff);
              }
              for (var uj = 0; uj < mcClip.components.numItems; uj++) {
                var uc = mcClip.components[uj];
                if (uc.displayName !== "Unsharp Mask") continue;
                for (var up = 0; up < uc.properties.numItems; up++) {
                  var uprop = uc.properties[up];
                  if (uprop.displayName === "Amount")    { try { uprop.setValue(70,  true); } catch(e){} }
                  if (uprop.displayName === "Radius")    { try { uprop.setValue(1.5, true); } catch(e){} }
                  if (uprop.displayName === "Threshold") { try { uprop.setValue(20,  true); detailApplied = true; } catch(e){} }
                }
                break;
              }
            }

            mcResults.push({ nodeId: mid, clipName: mcClip.name, smoothed: blurSet, addedCameraBlur: !hadCamBlur, percentBlur: smoothing, detailPass: detailApplied });
          }

          // ES3 ExtendScript has no Array.prototype.filter — count smoothed clips manually.
          var __sc = 0;
          for (var sc = 0; sc < mcResults.length; sc++) {
            if (mcResults[sc].smoothed) __sc++;
          }

          return __result({
            applied: true,
            adjustmentLayer: { nodeId: adjResult.clip.nodeId, clipName: adjClip.name },
            intensity: "${intensity}",
            preserveWarmth: ${preserveWarmth},
            addDetailPass: ${addDetailPass},
            addVignette: ${addVignette},
            lumetriChanges: lumetriChanges,
            mcClipsSmoothed: __sc,
            mcClipsAttempted: mcIds.length,
            mcResults: mcResults
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

  };
}
