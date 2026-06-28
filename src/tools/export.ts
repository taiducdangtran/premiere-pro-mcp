import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";
import { readFileSync, readdirSync, unlinkSync, existsSync, mkdirSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { tmpdir, homedir } from "node:os";
import { execFileSync } from "node:child_process";
import { ASSET_ROOT } from "../runtime-paths.js";

// Score an AME preset for H.264 1080p suitability. Pass the filename + optional
// parent folder name so the UUID folder (e.g. "4E49434B_48323634" = NICK_H264)
// can contribute to the codec check. Higher score = better match.
//
// Known AME UUID folder → codec mappings (ASCII hex of the codec label):
//   4E49434B_48323634 = NICK_H264 (H.264/AVC)
//   4E49434B_48455641 = NICK_HEVA (HEVC/H.265)
//   4E49434B_41565831 = NICK_AVX1 (AVC Intra 100)
//   58444341_4D584658 = XDCA_MXFX (Sony XAVC/AVC-LongG — NOT plain H.264)
function _scoreH264Preset(filename: string, folderName = ""): number {
  const n = filename.toLowerCase();
  const f = folderName.toLowerCase();
  let score = 0;

  // --- Codec signals ---
  // Explicit H.264 in filename
  if (n.includes("h.264") || n.includes("h264") || n.includes("mp4")) score += 10;
  // Known UUID for plain H.264 presets (NICK_H264)
  if (f === "4e49434b_48323634") score += 12;

  // --- Resolution signals ---
  if (n.includes("1080p") || n.includes("1080 p") || n.includes("1080 hd") ||
      n.includes("1920") || n.includes("hdtv 1080") || n.includes("hd 1080") ||
      n.includes("full hd") || (n.includes("1080") && n.includes("hd"))) score += 10;

  // --- Quality bonus ---
  if (n.includes("high quality") || n.includes("high bitrate") || n.includes("hq")) score += 8;
  else if (n.includes("high")) score += 4;

  // --- Social/platform penalty ---
  if (n.includes("youtube") || n.includes("vimeo") || n.includes("facebook") ||
      n.includes("twitter") || n.includes("instagram") || n.includes("mobile device")) score -= 5;

  // --- Wrong codec / format penalty ---
  // AVC-LongG, AVC Intra, XAVC = Sony professional intra formats, NOT plain H.264
  if (n.includes("longg") || n.includes("long g") || n.includes("intra") ||
      n.includes("xavc") || f.includes("58444341")) score -= 20;
  // HEVC/AV1/ProRes/DNxHR
  if (n.includes("hevc") || n.includes("h.265") || n.includes("av1") ||
      n.includes("prores") || n.includes("dnxhr") || n.includes("dnxhd")) score -= 15;
  // Known HEVC/XDCAM UUID folders
  if (f === "4e49434b_48455641" || f.startsWith("58444341")) score -= 20;
  // Wrong resolution
  if (n.includes("4k") || n.includes("2160") || n.includes("uhd")) score -= 20;
  if (n.includes("720") || n.includes("480") || n.includes("576")) score -= 10;
  if (n.includes("vr") || n.includes("360")) score -= 15;
  if (n.includes("hdr") || n.includes("hlg") || n.includes("pq")) score -= 5;

  return score;
}

// Probe the host machine for an AME H.264 1080p preset file (.epr).
// Priority: (1) bundled preset shipped with MCP, (2) AME system presets,
// (3) AME user preset folder. Returns { path, name } or null.
function findH264PresetPath(): { path: string; name: string } | null {
  // 1. Bundled preset (shipped with MCP package)
  const bundled = join(ASSET_ROOT, "presets", "H264_1080p.epr");
  if (existsSync(bundled)) return { path: bundled, name: "H264_1080p.epr (bundled)" };

  const year = new Date().getFullYear();
  const searchRoots: string[] = [];

  if (process.platform === "darwin") {
    for (let y = year + 1; y >= 2022; y--) {
      const base = `/Applications/Adobe Media Encoder ${y}`;
      searchRoots.push(
        // AME 2026+: app bundle named "Adobe Media Encoder <year>.app"
        `${base}/Adobe Media Encoder ${y}.app/Contents/MediaIO/systempresets`,
        // AME 2025 and earlier: app bundle named "Adobe Media Encoder.app"
        `${base}/Adobe Media Encoder.app/Contents/MediaIO/systempresets`,
        join(homedir(), "Library", "Application Support", "Adobe", `Adobe Media Encoder ${y}.0`, "Presets"),
        join(homedir(), "Documents", "Adobe", `Adobe Media Encoder ${y}.0`, "Presets"),
      );
    }
  } else if (process.platform === "win32") {
    const pf = process.env["PROGRAMFILES"] ?? "C:\\Program Files";
    for (let y = year + 1; y >= 2022; y--) {
      searchRoots.push(
        join(pf, "Adobe", `Adobe Media Encoder ${y}`, "MediaIO", "systempresets"),
        join(homedir(), "Documents", "Adobe", `Adobe Media Encoder ${y}.0`, "Presets"),
      );
    }
  }

  type Candidate = { path: string; score: number };
  const candidates: Candidate[] = [];

  for (const root of searchRoots) {
    if (!existsSync(root)) continue;
    let level1: string[];
    try { level1 = readdirSync(root); } catch { continue; }

    for (const entry of level1) {
      const entryPath = join(root, entry);
      if (entry.endsWith(".epr")) {
        // Top-level .epr (user presets folder)
        candidates.push({ path: entryPath, score: _scoreH264Preset(entry) });
      } else {
        // One level deeper: <UUID>/<preset>.epr (AME system presets layout)
        let level2: string[];
        try { level2 = readdirSync(entryPath); } catch { continue; }
        for (const file of level2) {
          if (!file.endsWith(".epr")) continue;
          // Pass UUID folder name — some encode the codec (e.g. NICK_H264 → h264)
          candidates.push({ path: join(entryPath, file), score: _scoreH264Preset(file, entry) });
        }
      }
    }
    // Stop at the first AME installation that has any candidates
    if (candidates.length > 0) break;
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  return { path: best.path, name: basename(best.path) };
}

type MasterFormat = "prores_422hq" | "prores_4444" | "h264_4k";

// Score an AME preset for master/4K export suitability, depending on requested format.
// Known UUID folders:
//   3F3F3F3F_4D6F6F56 = QuickTime/MOV container  ← preferred for ProRes
//   4D584620_504D5846 = MXF_PMXF (MXF container) ← ProRes-in-MXF, less common
//   4E49434B_48323634 = NICK_H264                 ← H.264
function _scoreMasterPreset(filename: string, folderName: string, format: MasterFormat): number {
  const n = filename.toLowerCase();
  const f = folderName.toLowerCase();
  let score = 0;

  if (format === "prores_422hq") {
    if (n === "apple prores 422 hq.epr") score += 40;         // exact match
    else if (n.includes("prores 422 hq")) score += 30;
    else if (n.includes("prores 422") && !n.includes("lt") && !n.includes("proxy")) score += 15;
    if (f === "3f3f3f3f_4d6f6f56") score += 5;               // QuickTime > MXF
    if (f === "4d584620_504d5846") score -= 3;                // MXF — deprioritise
    if (n.includes("hlg") || n.includes("pq") || n.includes("hdr")) score -= 20;
    if (n.includes("alpha")) score -= 10;
    if (n.includes("4444") || n.includes("lt") || n.includes("proxy")) score -= 30;

  } else if (format === "prores_4444") {
    if (n === "apple prores 4444.epr") score += 40;
    else if (n.includes("prores 4444") && !n.includes("xq") && !n.includes("alpha")) score += 30;
    else if (n.includes("prores 4444")) score += 15;
    if (f === "3f3f3f3f_4d6f6f56") score += 5;
    if (n.includes("xq")) score -= 5;                         // standard 4444 preferred
    if (n.includes("hlg") || n.includes("pq") || n.includes("hdr")) score -= 20;
    if (n.includes("alpha")) score -= 10;
    if (n.includes("422")) score -= 30;

  } else { // h264_4k
    if (n === "high quality 2160 4k.epr") score += 40;
    else if ((n.includes("2160") || n.includes("4k")) && n.includes("high")) score += 25;
    else if (n.includes("2160 4k") || n.includes("4k uhd")) score += 20;
    else if (n.includes("2160") || n.includes("4k")) score += 10;
    if (f === "4e49434b_48323634") score += 5;                // NICK_H264 folder
    if (n.includes("youtube") || n.includes("vimeo") || n.includes("facebook") ||
        n.includes("adobe stock") || n.includes("mobile")) score -= 10;
    if (n.includes("8k") || n.includes("7680")) score -= 20;
    if (n.includes("hevc") || n.includes("h.265") || n.includes("prores")) score -= 30;
  }

  return score;
}

// Probe the host for an AME master/4K preset. Returns { path, name } or null.
function findMasterPresetPath(format: MasterFormat): { path: string; name: string } | null {
  // 1. Bundled preset
  const bundledNames: Record<MasterFormat, string> = {
    prores_422hq: "ProRes_422HQ.epr",
    prores_4444: "ProRes_4444.epr",
    h264_4k: "H264_4K.epr",
  };
  const bundled = join(ASSET_ROOT, "presets", bundledNames[format]);
  if (existsSync(bundled)) return { path: bundled, name: bundledNames[format] + " (bundled)" };

  // 2. AME installation (same 2-level search as findH264PresetPath)
  const year = new Date().getFullYear();
  const searchRoots: string[] = [];

  if (process.platform === "darwin") {
    for (let y = year + 1; y >= 2022; y--) {
      const base = `/Applications/Adobe Media Encoder ${y}`;
      searchRoots.push(
        `${base}/Adobe Media Encoder ${y}.app/Contents/MediaIO/systempresets`,
        `${base}/Adobe Media Encoder.app/Contents/MediaIO/systempresets`,
        join(homedir(), "Library", "Application Support", "Adobe", `Adobe Media Encoder ${y}.0`, "Presets"),
      );
    }
  } else if (process.platform === "win32") {
    const pf = process.env["PROGRAMFILES"] ?? "C:\\Program Files";
    for (let y = year + 1; y >= 2022; y--) {
      searchRoots.push(join(pf, "Adobe", `Adobe Media Encoder ${y}`, "MediaIO", "systempresets"));
    }
  }

  type Candidate = { path: string; score: number };
  const candidates: Candidate[] = [];

  for (const root of searchRoots) {
    if (!existsSync(root)) continue;
    let level1: string[];
    try { level1 = readdirSync(root); } catch { continue; }
    for (const entry of level1) {
      const entryPath = join(root, entry);
      if (entry.endsWith(".epr")) {
        candidates.push({ path: entryPath, score: _scoreMasterPreset(entry, "", format) });
      } else {
        let level2: string[];
        try { level2 = readdirSync(entryPath); } catch { continue; }
        for (const file of level2) {
          if (!file.endsWith(".epr")) continue;
          candidates.push({ path: join(entryPath, file), score: _scoreMasterPreset(file, entry, format) });
        }
      }
    }
    if (candidates.length > 0) break;
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  return { path: best.path, name: basename(best.path) };
}

function findFfmpeg(): string | null {
  const candidates = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/opt/local/bin/ffmpeg"];
  for (const c of candidates) { if (existsSync(c)) return c; }
  return null;
}

type FfmpegResult =
  | { success: true; outputPath: string }
  | { success: false; error: string };

// Sony XAVC and other cameras embed timecode in a data stream (not format.start_time).
// Premiere Pro's clip.inPoint.seconds returns the timecode-relative value (e.g. 1437s for
// a clip whose first frame has TC 00:23:57:40). ffmpeg seeks from byte-0 of the file
// (file-relative, not TC-relative). We must subtract the embedded TC offset before seeking.
function getTcOffsetSeconds(sourcePath: string, ffmpegBin: string): number {
  const ffprobeBin = ffmpegBin.replace(/ffmpeg$/, "ffprobe");
  if (!existsSync(ffprobeBin)) return 0;
  let probe: { streams?: Array<{ codec_type?: string; r_frame_rate?: string; tags?: { timecode?: string } }>; format?: { tags?: { timecode?: string } } };
  try {
    const out = execFileSync(ffprobeBin, [
      "-v", "quiet", "-print_format", "json",
      "-show_format", "-show_streams", sourcePath,
    ], { stdio: "pipe", timeout: 8000 });
    probe = JSON.parse(out.toString()) as typeof probe;
  } catch { return 0; }

  // Find timecode string (any stream or format tags)
  let tcStr: string | undefined;
  let fpsStr = "25";
  for (const s of probe.streams ?? []) {
    if (s.codec_type === "video") fpsStr = s.r_frame_rate ?? fpsStr;
    if (!tcStr) tcStr = s.tags?.timecode;
  }
  if (!tcStr) tcStr = probe.format?.tags?.timecode;
  if (!tcStr) return 0;

  // Parse fps "60000/1001" or "25"
  let fps = 25;
  try {
    if (fpsStr.includes("/")) { const [a, b] = fpsStr.split("/"); fps = Number(a) / Number(b); }
    else fps = Number(fpsStr);
  } catch { fps = 25; }

  // Parse "HH:MM:SS:FF" or "HH:MM:SS;FF" (drop-frame uses semicolon)
  const m = /^(\d+):(\d+):(\d+)[:;](\d+)$/.exec(tcStr.trim());
  if (!m) return 0;
  const [, hh, mm, ss, ff] = m.map(Number);
  const offset = hh * 3600 + mm * 60 + ss + ff / fps;
  return offset > 0 ? offset : 0;
}

function runFfmpegFrame(opts: {
  sourcePath: string;
  sourceTime: number;
  outputPath: string;
  maxWidth: number;
  format: "jpg" | "png";
  // true when sourceTime came from Premiere's clip.inPoint.seconds (TC-relative).
  // false when sourceTime is a raw file position the caller computed directly.
  premiereTime?: boolean;
}): FfmpegResult {
  const ffmpegBin = findFfmpeg();
  if (!ffmpegBin) {
    return { success: false, error: "ffmpeg not found at /opt/homebrew/bin/ffmpeg or /usr/local/bin/ffmpeg. Install: brew install ffmpeg" };
  }
  if (!existsSync(opts.sourcePath)) {
    return { success: false, error: `Source media not found on disk: ${opts.sourcePath}` };
  }
  const outDir = dirname(opts.outputPath);
  if (!existsSync(outDir)) {
    try { mkdirSync(outDir, { recursive: true }); }
    catch (e) { return { success: false, error: `Cannot create output dir ${outDir}: ${e instanceof Error ? e.message : String(e)}` }; }
  }
  // Premiere's clip.inPoint.seconds is timecode-relative (e.g. 1437s for a Sony XAVC clip
  // whose first frame has TC 00:23:57:40). ffmpeg seeks from byte-0 of the file.
  // Subtract the embedded TC offset so the seek lands at the correct file position.
  // Skip correction when the caller already provides a file-relative position.
  const tcOffset = (opts.premiereTime !== false) ? getTcOffsetSeconds(opts.sourcePath, ffmpegBin) : 0;
  const seekTime = Math.max(0, opts.sourceTime - tcOffset);
  const ffArgs: string[] = ["-ss", String(seekTime), "-i", opts.sourcePath, "-frames:v", "1", "-update", "1"];
  if (opts.maxWidth > 0) ffArgs.push("-vf", `scale='min(${opts.maxWidth},iw)':-2`);
  if (opts.format === "jpg") ffArgs.push("-q:v", "4");
  ffArgs.push("-y", opts.outputPath);
  try {
    execFileSync(ffmpegBin, ffArgs, { stdio: "pipe", timeout: 30000 });
  } catch (e) {
    const stderr = (e as { stderr?: Buffer }).stderr?.toString() ?? "";
    return { success: false, error: `ffmpeg failed: ${e instanceof Error ? e.message : String(e)}. stderr: ${stderr.slice(-400)}` };
  }
  if (!existsSync(opts.outputPath)) {
    return { success: false, error: `ffmpeg ran but no output at: ${opts.outputPath} (sourceTime=${opts.sourceTime.toFixed(3)}s tcOffset=${tcOffset.toFixed(3)}s seekTime=${seekTime.toFixed(3)}s)` };
  }
  return { success: true, outputPath: opts.outputPath };
}

export function getExportTools(bridgeOptions: BridgeOptions) {
  return {
    export_h264_1080p: {
      description:
        "Export the active sequence (or a specified one) to H.264 1080p MP4 — no preset path needed. " +
        "OUTPUT PATH RESOLUTION (in priority order): " +
        "(1) Absolute path → used as-is. " +
        "(2) Filename only (e.g. 'final.mp4') → placed in <project_dir>/Exports/final.mp4. " +
        "(3) Omitted → auto-generates <project_dir>/Exports/<sequence_name>_<YYYY-MM-DD>.mp4. " +
        "The Exports/ folder is created automatically next to the .prproj file. " +
        "Automatically discovers the best installed AME H.264 1080p preset by probing the local AME installation. " +
        "Queues the job in Adobe Media Encoder and returns immediately without blocking. " +
        "Supports partial range export via start_seconds / end_seconds (sets sequence work-area, then restores). " +
        "Returns output_path and preset_path in the response so the caller knows exactly what was queued.",
      parameters: {
        type: "object" as const,
        properties: {
          output_path: {
            type: "string",
            description:
              "Output file path. " +
              "Absolute path: used as-is. " +
              "Filename only (e.g. 'final.mp4'): placed in <project_dir>/Exports/. " +
              "Omit: auto-generates <sequence_name>_<date>.mp4 in <project_dir>/Exports/.",
          },
          sequence_id: {
            type: "string",
            description: "UUID or name of the sequence to export. Defaults to the active sequence.",
          },
          start_seconds: {
            type: "number",
            description: "Export from this time (seconds). Omit to start from the beginning.",
          },
          end_seconds: {
            type: "number",
            description: "Export up to this time (seconds). Omit to export to the end.",
          },
          bitrate_mbps: {
            type: "number",
            description: "Target video bitrate in Mbps (advisory, default 16). Used for preset selection only.",
          },
          audio_bitrate_kbps: {
            type: "number",
            description: "Target audio bitrate in kbps (advisory, default 320).",
          },
        },
        required: [],
      },
      handler: async (args: {
        output_path?: string;
        sequence_id?: string;
        start_seconds?: number;
        end_seconds?: number;
        bitrate_mbps?: number;
        audio_bitrate_kbps?: number;
      }) => {
        // --- Node.js: find preset ---
        const preset = findH264PresetPath();
        if (!preset) {
          return {
            success: false,
            error:
              "export_h264_1080p: no H.264 1080p preset found. " +
              "Ensure Adobe Media Encoder is installed (/Applications/Adobe Media Encoder <year>/), " +
              "or place a H264_1080p.epr file in the MCP package's presets/ directory. " +
              "Alternatively use export_sequence with an explicit preset_path.",
          };
        }

        // --- Node.js: resolve output path ---
        // (1) Absolute → as-is. (2) Filename only → Exports/<file>. (3) Omitted → Exports/<seq>_<date>.mp4
        let resolvedOutputPath = args.output_path ?? "";
        const needsProjectFolder = !resolvedOutputPath || !isAbsolute(resolvedOutputPath);

        if (needsProjectFolder) {
          const infoScript = buildToolScript(`
            if (!app.project) return __error("No open project");
            var seqName = app.project.activeSequence ? app.project.activeSequence.name : "export";
            return __result({ projectPath: app.project.path, sequenceName: seqName });
          `);
          const info = await sendCommand(infoScript, bridgeOptions);
          if (!info.success) {
            return { success: false, error: `export_h264_1080p: cannot resolve project path — ${info.error}` };
          }
          const { projectPath, sequenceName } = (info as { data: { projectPath: string; sequenceName: string } }).data;
          const projectDir = dirname(projectPath);
          const exportsDir = join(projectDir, "Exports");
          try { mkdirSync(exportsDir, { recursive: true }); } catch {}

          if (resolvedOutputPath) {
            // Filename or relative path → put in Exports/
            resolvedOutputPath = join(exportsDir, basename(resolvedOutputPath));
          } else {
            // Auto-generate: <sequence_name>_<YYYY-MM-DD>.mp4
            const safeName = (sequenceName || "export").replace(/[^a-zA-Z0-9._-]/g, "_");
            const dateStr = new Date().toISOString().slice(0, 10);
            resolvedOutputPath = join(exportsDir, `${safeName}_${dateStr}.mp4`);
          }
        }

        // Ensure .mp4 extension
        if (!resolvedOutputPath.endsWith(".mp4")) resolvedOutputPath += ".mp4";

        // Validate output directory exists
        const outputDir = dirname(resolvedOutputPath);
        if (!existsSync(outputDir)) {
          return {
            success: false,
            error: `export_h264_1080p: output directory does not exist: ${outputDir}. Create it first.`,
          };
        }

        const presetPathEscaped = escapeForExtendScript(preset.path);
        const outputPathEscaped = escapeForExtendScript(resolvedOutputPath);
        const seqIdArg = args.sequence_id ? escapeForExtendScript(args.sequence_id) : "";
        const useRange = args.start_seconds !== undefined || args.end_seconds !== undefined;

        const script = buildToolScript(`
          // --- Resolve sequence ---
          var seq = null;
          var seqId = "${seqIdArg}";
          if (seqId) {
            seq = __findSequence(seqId);
            if (!seq) return __error("Sequence not found: " + seqId);
          } else {
            seq = app.project.activeSequence;
            if (!seq) return __error("No active sequence. Set one active or pass sequence_id.");
          }

          var encoder = app.encoder;
          if (!encoder) return __error("Adobe Media Encoder not available in this Premiere build.");

          // --- Compute duration ---
          var totalDurSeconds = 0;
          try { totalDurSeconds = parseFloat(seq.end.ticks) / TICKS_PER_SECOND; } catch(eDur) {}

          // --- Handle work-area range ---
          var workAreaType = 0; // 0 = ENCODE_ENTIRE
          var prevIn = null, prevOut = null;
          ${useRange ? `
          var startSec = ${args.start_seconds ?? 0};
          var endSec   = ${args.end_seconds ?? "totalDurSeconds"};
          // Clamp to sequence bounds
          if (startSec < 0) startSec = 0;
          if (endSec > totalDurSeconds && totalDurSeconds > 0) endSec = totalDurSeconds;
          // Save current in/out
          try { prevIn  = seq.getInPoint();  } catch(eGI) {}
          try { prevOut = seq.getOutPoint(); } catch(eGO) {}
          // Set new work area
          try { seq.setInPoint(startSec);  } catch(eSI) {}
          try { seq.setOutPoint(endSec); } catch(eSO) {}
          workAreaType = 1; // ENCODE_WORKAREA
          ` : ""}

          // --- Queue in AME ---
          var outputPath = "${outputPathEscaped}";
          var presetPath = "${presetPathEscaped}";

          // Verify preset exists before calling AME
          try {
            var pf = new File(presetPath);
            if (!pf.exists) {
              ${useRange ? `try { if (prevIn !== null) seq.setInPoint(parseFloat(prevIn)); } catch(eRI) {}
              try { if (prevOut !== null) seq.setOutPoint(parseFloat(prevOut)); } catch(eRO) {}` : ""}
              return __error("H.264 preset file not found on disk: " + presetPath);
            }
          } catch(ePF) {
            return __error("Could not verify preset path: " + presetPath + " — " + ePF.toString());
          }

          encoder.launchEncoder();
          $.sleep(800); // CVP-validated: AME needs ~800ms boot time before accepting queue items

          try {
            encoder.encodeSequence(
              seq,
              outputPath,
              presetPath,
              workAreaType,
              1  // removeOnCompletion
            );
          } catch(eEnc) {
            ${useRange ? `try { if (prevIn !== null) seq.setInPoint(parseFloat(prevIn)); } catch(eRI2) {}
            try { if (prevOut !== null) seq.setOutPoint(parseFloat(prevOut)); } catch(eRO2) {}` : ""}
            return __error("encoder.encodeSequence failed: " + eEnc.toString());
          }

          // --- Restore in/out points ---
          ${useRange ? `
          try { if (prevIn !== null) seq.setInPoint(parseFloat(prevIn)); } catch(eRI3) {}
          try { if (prevOut !== null) seq.setOutPoint(parseFloat(prevOut)); } catch(eRO3) {}
          ` : ""}

          var exportDur = workAreaType === 1
            ? (${args.end_seconds ?? "totalDurSeconds"} - ${args.start_seconds ?? 0})
            : totalDurSeconds;

          return __result({
            queued: true,
            output_path: outputPath,
            format: "H.264",
            resolution: "1920x1080",
            estimated_duration_seconds: exportDur,
            sequence: seq.name,
            preset_path: presetPath,
            preset_name: "${escapeForExtendScript(preset.name)}",
            range: workAreaType === 1
              ? { start_seconds: ${args.start_seconds ?? 0}, end_seconds: ${args.end_seconds ?? "totalDurSeconds"} }
              : "entire sequence",
            note: "AME job queued. Check Adobe Media Encoder for render progress."
          });
        `);
        return sendCommand(script, { ...bridgeOptions, timeoutMs: 30000 });
      },
    },

    export_master: {
      description:
        "Export the active (or specified) sequence at maximum quality using Apple ProRes or H.264 4K — " +
        "intended for the final approved master after preview is signed off. " +
        "DEFAULT format is prores_422hq (Apple ProRes 422 HQ, industry-standard mastering codec, " +
        "matches sequence native resolution). " +
        "Output is a .mov file for ProRes formats, .mp4 for h264_4k. " +
        "OUTPUT PATH RESOLUTION (same as export_h264_1080p): " +
        "(1) Absolute path → used as-is. " +
        "(2) Filename only → placed in <project_dir>/Exports/. " +
        "(3) Omitted → auto-generates <project_dir>/Exports/<sequence_name>_master_<YYYY-MM-DD>.<ext>. " +
        "FILE SIZE WARNING: ProRes 422 HQ at 4K 25fps ≈ 47 GB/hour; ProRes 4444 ≈ 94 GB/hour. " +
        "Queues the job in Adobe Media Encoder and returns immediately without blocking. " +
        "Supports partial range export via start_seconds / end_seconds.",
      parameters: {
        type: "object" as const,
        properties: {
          format: {
            type: "string",
            enum: ["prores_422hq", "prores_4444", "h264_4k"],
            description:
              "Export format. " +
              "prores_422hq (default): Apple ProRes 422 HQ — industry standard, sequence-native resolution, .mov. " +
              "prores_4444: Apple ProRes 4444 — highest quality, preserves alpha, larger files, .mov. " +
              "h264_4k: H.264 at 3840×2160 UHD, 'High Quality 2160 4K' preset, .mp4.",
          },
          output_path: {
            type: "string",
            description:
              "Output file path. " +
              "Absolute path: used as-is (extension auto-set to .mov/.mp4 if missing). " +
              "Filename only: placed in <project_dir>/Exports/. " +
              "Omit: auto-generates <sequence_name>_master_<date>.<ext> in <project_dir>/Exports/.",
          },
          sequence_id: {
            type: "string",
            description: "UUID or name of the sequence to export. Defaults to the active sequence.",
          },
          start_seconds: {
            type: "number",
            description: "Export from this time (seconds). Omit to start from the beginning.",
          },
          end_seconds: {
            type: "number",
            description: "Export up to this time (seconds). Omit to export to the end.",
          },
        },
        required: [],
      },
      handler: async (args: {
        format?: MasterFormat;
        output_path?: string;
        sequence_id?: string;
        start_seconds?: number;
        end_seconds?: number;
      }) => {
        const fmt: MasterFormat = args.format ?? "prores_422hq";
        const ext = fmt === "h264_4k" ? ".mp4" : ".mov";

        // --- Find preset ---
        const preset = findMasterPresetPath(fmt);
        if (!preset) {
          return {
            success: false,
            error:
              `export_master: no ${fmt} preset found. ` +
              "Ensure Adobe Media Encoder is installed in /Applications/Adobe Media Encoder <year>/. " +
              "Alternatively use export_sequence with an explicit preset_path.",
          };
        }

        // --- Resolve output path ---
        let resolvedOutputPath = args.output_path ?? "";
        const needsProjectFolder = !resolvedOutputPath || !isAbsolute(resolvedOutputPath);

        if (needsProjectFolder) {
          const infoScript = buildToolScript(`
            if (!app.project) return __error("No open project");
            var seqName = app.project.activeSequence ? app.project.activeSequence.name : "export";
            return __result({ projectPath: app.project.path, sequenceName: seqName });
          `);
          const info = await sendCommand(infoScript, bridgeOptions);
          if (!info.success) {
            return { success: false, error: `export_master: cannot resolve project path — ${info.error}` };
          }
          const { projectPath, sequenceName } = (info as { data: { projectPath: string; sequenceName: string } }).data;
          const projectDir = dirname(projectPath);
          const exportsDir = join(projectDir, "Exports");
          try { mkdirSync(exportsDir, { recursive: true }); } catch {}

          if (resolvedOutputPath) {
            resolvedOutputPath = join(exportsDir, basename(resolvedOutputPath));
          } else {
            const safeName = (sequenceName || "export").replace(/[^a-zA-Z0-9._-]/g, "_");
            const dateStr = new Date().toISOString().slice(0, 10);
            resolvedOutputPath = join(exportsDir, `${safeName}_master_${dateStr}${ext}`);
          }
        }

        // Ensure correct extension
        const wrongExt = ext === ".mp4" ? ".mov" : ".mp4";
        if (resolvedOutputPath.endsWith(wrongExt)) {
          resolvedOutputPath = resolvedOutputPath.slice(0, -wrongExt.length) + ext;
        } else if (!resolvedOutputPath.endsWith(ext)) {
          resolvedOutputPath += ext;
        }

        const outputDir = dirname(resolvedOutputPath);
        if (!existsSync(outputDir)) {
          return {
            success: false,
            error: `export_master: output directory does not exist: ${outputDir}. Create it first.`,
          };
        }

        const presetPathEscaped = escapeForExtendScript(preset.path);
        const outputPathEscaped = escapeForExtendScript(resolvedOutputPath);

        const script = buildToolScript(`
          var TICKS = 254016000000;
          var seq = null;
          ${args.sequence_id
            ? `var seqId = "${escapeForExtendScript(args.sequence_id)}";
          for (var i = 0; i < app.project.sequences.numSequences; i++) {
            var s = app.project.sequences[i];
            if (s.sequenceID === seqId || s.name === seqId) { seq = s; break; }
          }
          if (!seq) return __error("export_master: sequence not found: " + seqId);`
            : `seq = app.project.activeSequence;
          if (!seq) return __error("export_master: no active sequence");`}

          var totalTicks = 0;
          try { totalTicks = parseFloat(seq.end.ticks); } catch(eEnd) {
            try { totalTicks = parseFloat(seq.end); } catch(eEnd2) { totalTicks = 0; }
          }
          var totalDurSeconds = totalTicks / TICKS;

          var workAreaType = 0; // ENCODE_ENTIRE
          var origInPoint = seq.getInPoint();
          var origOutPoint = seq.getOutPoint();
          ${(args.start_seconds !== undefined || args.end_seconds !== undefined)
            ? `var startTicks = ${args.start_seconds !== undefined ? args.start_seconds + " * TICKS" : "0"};
          var endTicks = ${args.end_seconds !== undefined ? args.end_seconds + " * TICKS" : "totalTicks"};
          seq.setInPoint(startTicks / TICKS);
          seq.setOutPoint(endTicks / TICKS);
          workAreaType = 1; // ENCODE_WORKAREA`
            : ""}

          var presetPath = "${presetPathEscaped}";
          var outputPath = "${outputPathEscaped}";

          try {
            app.encoder.launchEncoder();
            $.sleep(800);
            app.encoder.encodeSequence(seq, outputPath, presetPath, workAreaType, 0);
          } finally {
            ${(args.start_seconds !== undefined || args.end_seconds !== undefined)
              ? `seq.setInPoint(origInPoint);
            seq.setOutPoint(origOutPoint);`
              : "// no work-area change to restore"}
          }

          var exportDur = workAreaType === 1
            ? (${args.end_seconds ?? "totalDurSeconds"} - ${args.start_seconds ?? 0})
            : totalDurSeconds;

          return __result({
            queued: true,
            output_path: outputPath,
            format: "${fmt}",
            codec: "${fmt === "h264_4k" ? "H.264" : fmt === "prores_4444" ? "Apple ProRes 4444" : "Apple ProRes 422 HQ"}",
            container: "${ext.slice(1).toUpperCase()}",
            estimated_duration_seconds: exportDur,
            sequence: seq.name,
            preset_path: presetPath,
            preset_name: "${escapeForExtendScript(preset.name)}",
            range: workAreaType === 1
              ? { start_seconds: ${args.start_seconds ?? 0}, end_seconds: ${args.end_seconds ?? "totalDurSeconds"} }
              : "entire sequence",
            note: "AME master job queued. Check Adobe Media Encoder for render progress."
          });
        `);
        return sendCommand(script, { ...bridgeOptions, timeoutMs: 30000 });
      },
    },

    export_sequence: {
      description: "Export the active sequence using Adobe Media Encoder",
      parameters: {
        type: "object" as const,
        properties: {
          output_path: {
            type: "string",
            description: "Full output file path (e.g., '/Users/me/exports/video.mp4')",
          },
          preset_path: {
            type: "string",
            description: "Absolute path to an AME preset file (.epr). REQUIRED — v1.2.27 dropped the hardcoded macOS-only default fallback (#120). On macOS: /Applications/Adobe Media Encoder <year>/MediaIO/systempresets/<id>/<preset>.epr. On Windows: %PROGRAMFILES%\\Adobe\\Adobe Media Encoder <year>\\MediaIO\\systempresets\\<id>\\<preset>.epr.",
          },
          work_area_only: {
            type: "boolean",
            description: "Export only the work area (default: false, exports entire sequence)",
          },
        },
        required: ["output_path", "preset_path"],
      },
      handler: async (args: { output_path: string; preset_path?: string; work_area_only?: boolean }) => {
        if (typeof args.output_path === "string" && args.output_path.length > 0) {
          const outputDir = dirname(args.output_path);
          if (!existsSync(outputDir)) {
            return {
              success: false,
              error: `export_sequence: output directory does not exist: ${outputDir}. Create the directory before calling, or pass a valid path.`,
            };
          }
        }
        // Bug #120 fix (v1.2.27): require preset_path. The previous fallback
        // hardcoded /Applications/Adobe Media Encoder 2025/.../HDTV 1080p 29.97
        // High Quality.epr — macOS-only + AME-2025-only, broken silently on
        // Windows + AME 2026+. Drop the dead fallback; force explicit preset.
        if (!args.preset_path) {
          return {
            success: false,
            error: "export_sequence: preset_path is required. Pass an absolute path to an .epr file (e.g., /Applications/Adobe Media Encoder <year>/MediaIO/systempresets/<id>/<preset>.epr on macOS, or %PROGRAMFILES%\\Adobe\\Adobe Media Encoder <year>\\MediaIO\\systempresets\\<id>\\<preset>.epr on Windows). The previous hardcoded macOS-only default was removed in v1.2.27.",
          };
        }
        if (!existsSync(args.preset_path)) {
          return {
            success: false,
            error: `export_sequence: preset_path does not exist: ${args.preset_path}`,
          };
        }
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var outputPath = "${escapeForExtendScript(args.output_path)}";
          var presetPath = "${escapeForExtendScript(args.preset_path)}";

          var exportResult = seq.exportAsMediaDirect(
            outputPath,
            presetPath,
            ${args.work_area_only ? "app.encoder.ENCODE_WORKAREA" : "app.encoder.ENCODE_ENTIRE"}
          );

          return __result({
            queued: true,
            outputPath: outputPath,
            _note: "AME queue accepted the job; render completion is async. Check the file on disk or use get_render_queue_status to confirm finished output."
          });
        `);
        return sendCommand(script, { ...bridgeOptions, timeoutMs: 120000 }); // 2 min timeout for exports
      },
    },

    export_frame: {
      description: "Export the current frame as an image file",
      parameters: {
        type: "object" as const,
        properties: {
          output_path: {
            type: "string",
            description: "Full output file path (e.g., '/Users/me/frame.png'). Extension determines format.",
          },
          time_seconds: {
            type: "number",
            description: "Time position in seconds to export. Uses current playhead if omitted.",
          },
        },
        required: ["output_path"],
      },
      handler: async (args: { output_path: string; time_seconds?: number }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          ${args.time_seconds !== undefined
            ? `seq.setPlayerPosition(__secondsToTicks(${args.time_seconds}).toString());`
            : ""
          }

          var outputPath = "${escapeForExtendScript(args.output_path)}";

          // 25.4 (Bug #57): seq.exportFramePNG removed; try seq.exportFrameJPEG / DOM clip
          // export, fall back to graceful failure with workaround note.
          if (typeof seq.exportFramePNG === "function") {
            try {
              var phStr = seq.getPlayerPosition();
              var phTicks = (phStr && phStr.ticks) ? phStr.ticks : String(phStr);
              seq.exportFramePNG(phTicks, outputPath);
              return __result({ exported: true, outputPath: outputPath, method: "exportFramePNG" });
            } catch(e1) {}
          }
          if (typeof seq.exportFrameJPEG === "function") {
            try {
              var phStr2 = seq.getPlayerPosition();
              var phTicks2 = (phStr2 && phStr2.ticks) ? phStr2.ticks : String(phStr2);
              seq.exportFrameJPEG(phTicks2, outputPath);
              return __result({ exported: true, outputPath: outputPath, method: "exportFrameJPEG" });
            } catch(e2) {}
          }
          return __result({
            exported: false,
            available: false,
            outputPath: outputPath,
            note: "seq.exportFramePNG/exportFrameJPEG removed since Premiere 25.4, absent on 26.2.2. Use capture_frame tool (returns inline image via ffmpeg) or File > Export > Frame in UI."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    export_as_fcp_xml: {
      description: "Export the active sequence as a Final Cut Pro XML file",
      parameters: {
        type: "object" as const,
        properties: {
          output_path: {
            type: "string",
            description: "Full output file path (e.g., '/Users/me/export.xml')",
          },
        },
        required: ["output_path"],
      },
      handler: async (args: { output_path: string }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          
          seq.exportAsFinalCutProXML("${escapeForExtendScript(args.output_path)}");
          return __result({ exported: true, outputPath: "${escapeForExtendScript(args.output_path)}", format: "FCP XML" });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    export_aaf: {
      description: "Export the active sequence as an AAF file (for Pro Tools, etc.)",
      parameters: {
        type: "object" as const,
        properties: {
          output_path: {
            type: "string",
            description: "Full output file path (e.g., '/Users/me/export.aaf')",
          },
          mix_down_video: {
            type: "boolean",
            description: "Mix down video to single track (default: true)",
          },
          explode_to_mono: {
            type: "boolean",
            description: "Explode multichannel audio to mono (default: false)",
          },
          sample_rate: {
            type: "number",
            description: "Audio sample rate (default: 48000)",
          },
          bits_per_sample: {
            type: "number",
            description: "Audio bit depth (default: 16)",
          },
        },
        required: ["output_path"],
      },
      handler: async (args: {
        output_path: string;
        mix_down_video?: boolean;
        explode_to_mono?: boolean;
        sample_rate?: number;
        bits_per_sample?: number;
      }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          if (typeof seq.exportAsAAF !== "function") {
            return __result({
              exported: false,
              available: false,
              note: "seq.exportAsAAF removed in Premiere 25.4 (Bug #57). Workaround: File > Export > AAF in UI."
            });
          }
          try {
            seq.exportAsAAF(
              "${escapeForExtendScript(args.output_path)}",
              ${args.mix_down_video !== false ? 1 : 0},
              ${args.explode_to_mono ? 1 : 0},
              ${args.sample_rate ?? 48000},
              ${args.bits_per_sample ?? 16}
            );
            return __result({ exported: true, outputPath: "${escapeForExtendScript(args.output_path)}", format: "AAF" });
          } catch(e) {
            return __error("Failed to export AAF: " + e.toString());
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    add_to_render_queue: {
      description: "Add the active sequence to the Adobe Media Encoder render queue",
      parameters: {
        type: "object" as const,
        properties: {
          output_path: {
            type: "string",
            description: "Full output file path",
          },
          preset_path: {
            type: "string",
            description: "Path to an AME preset file (.epr)",
          },
        },
        required: ["output_path"],
      },
      handler: async (args: { output_path: string; preset_path?: string }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var encoder = app.encoder;
          if (!encoder) return __error("Adobe Media Encoder not available");

          // Bug #62: encodeSequence in 25.4 requires a real preset path — passing
          // ENCODE_MATCH_SEQUENCE (undefined) yields "Illegal Parameter type". Make
          // preset_path effectively required and pre-validate.
          ${args.preset_path
            ? `var presetPath = "${escapeForExtendScript(args.preset_path)}";
               try {
                 var pf = new File(presetPath);
                 if (!pf.exists) return __error("Encoder preset not found at: " + presetPath);
               } catch(ePresetFile) {
                 return __error("Could not verify preset path: " + presetPath);
               }`
            : `return __error("preset_path is required in Premiere 25.4 — ENCODE_MATCH_SEQUENCE fallback no longer works. Provide an explicit .epr preset file.");`
          }

          encoder.launchEncoder();
          // CVP-validated pattern: AME first-boot needs ~800ms before it
          // accepts queue jobs; without this an encodeSequence call right
          // after launchEncoder can silently drop the job.
          $.sleep(800);
          var outputPath = "${escapeForExtendScript(args.output_path)}";
          encoder.encodeSequence(
            seq,
            outputPath,
            presetPath,
            0, // workAreaType
            1  // removeOnCompletion
          );

          return __result({ queued: true, outputPath: outputPath });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_render_queue_status: {
      description: "Get the current status of the Adobe Media Encoder render queue",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var encoder = app.encoder;
          if (!encoder) return __error("Adobe Media Encoder not available");
          
          return __result({
            isRunning: encoder.isRunning ? encoder.isRunning() : "unknown",
            info: "Check Adobe Media Encoder application for detailed queue status"
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    create_subclip: {
      description: "Create a subclip from a project item with in/out points",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the source project item",
          },
          name: {
            type: "string",
            description: "Name for the subclip",
          },
          in_seconds: {
            type: "number",
            description: "In-point in seconds",
          },
          out_seconds: {
            type: "number",
            description: "Out-point in seconds",
          },
        },
        required: ["item_id", "name", "in_seconds", "out_seconds"],
      },
      handler: async (args: { item_id: string; name: string; in_seconds: number; out_seconds: number }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");
          
          var inTicks = __secondsToTicks(${args.in_seconds}).toString();
          var outTicks = __secondsToTicks(${args.out_seconds}).toString();
          
          var subclip = item.createSubClip(
            "${escapeForExtendScript(args.name)}",
            inTicks,
            outTicks,
            0, // hasHardBoundaries
            1, // takeVideo
            1  // takeAudio
          );
          
          if (!subclip) return __error("Failed to create subclip");
          return __result({ created: true, name: "${escapeForExtendScript(args.name)}", source: item.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    edit_subclip_boundaries: {
      description:
        "Edit the in/out boundaries of an existing subclip project item. Use this to extend or trim a subclip's working range without recreating it. " +
        "Both in_seconds and out_seconds are optional — only specified ones change. " +
        "Note: in 25.4, soft-boundary subclips (default) can extend beyond original bounds; hard-boundary subclips cannot.",
      parameters: {
        type: "object" as const,
        properties: {
          subclip_id: { type: "string", description: "Node ID or name of the subclip project item" },
          in_seconds: { type: "number", description: "New in-point in seconds (optional)" },
          out_seconds: { type: "number", description: "New out-point in seconds (optional)" },
          media_type: {
            type: "string",
            enum: ["video", "audio", "both"],
            description: "Which stream to modify (default 'both' = mediaType 4)",
          },
        },
        required: ["subclip_id"],
      },
      handler: async (args: { subclip_id: string; in_seconds?: number; out_seconds?: number; media_type?: string }) => {
        const mediaTypeMap: Record<string, number> = { audio: 1, video: 2, both: 4 };
        const mediaType = mediaTypeMap[args.media_type || "both"] ?? 4;
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.subclip_id)}");
          if (!item) return __error("Subclip not found: ${escapeForExtendScript(args.subclip_id)}");

          var changes = {};
          ${args.in_seconds !== undefined ? `
          var inT = new Time(); inT.seconds = ${args.in_seconds};
          item.setInPoint(inT.ticks, ${mediaType});
          changes.in_seconds = ${args.in_seconds};
          ` : ""}
          ${args.out_seconds !== undefined ? `
          var outT = new Time(); outT.seconds = ${args.out_seconds};
          item.setOutPoint(outT.ticks, ${mediaType});
          changes.out_seconds = ${args.out_seconds};
          ` : ""}

          return __result({ subclip: item.name, changes: changes, mediaType: ${mediaType} });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    capture_frame: {
      description:
        "Capture the current playhead frame from the active sequence and return it as an inline image for the LLM to see. " +
        "Automatically finds the topmost video clip under the playhead, maps sequence time → source time (handles clip offset + speed), " +
        "then extracts via ffmpeg. Does NOT include Premiere effects/Lumetri/transforms — raw source frame only. " +
        "Requires ffmpeg (`/opt/homebrew/bin/ffmpeg` or `/usr/local/bin/ffmpeg`).",
      parameters: {
        type: "object" as const,
        properties: {
          time_seconds: {
            type: "number",
            description: "Sequence time in seconds to capture. Uses current playhead if omitted.",
          },
          max_width: {
            type: "number",
            description: "Resize to max width (preserve aspect). Default 1280. Set 0 for original resolution.",
          },
        },
      },
      handler: async (args: { time_seconds?: number; max_width?: number }) => {
        const resolveScript = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          ${args.time_seconds !== undefined
            ? `seq.setPlayerPosition(__secondsToTicks(${args.time_seconds}).toString());`
            : ""
          }

          var playheadTicks = parseFloat(seq.getPlayerPosition().ticks);
          var playheadSeconds = __ticksToSeconds(String(playheadTicks));

          // Walk video tracks top-to-bottom, find first enabled clip spanning playhead.
          var foundClip = null;
          var foundTrack = -1;
          for (var t = seq.videoTracks.numTracks - 1; t >= 0; t--) {
            var track = seq.videoTracks[t];
            for (var c = 0; c < track.clips.numItems; c++) {
              var clip = track.clips[c];
              if (parseFloat(clip.start.ticks) <= playheadTicks && parseFloat(clip.end.ticks) > playheadTicks) {
                foundClip = clip;
                foundTrack = t;
                break;
              }
            }
            if (foundClip) break;
          }

          if (!foundClip) {
            return __error("No video clip at playhead (t=" + playheadSeconds.toFixed(3) + "s). Move playhead onto a clip.");
          }

          var item = foundClip.projectItem;
          if (!item) return __error("Clip has no projectItem (synthetic/title clip — cannot extract via ffmpeg).");

          var mediaPath = "";
          try { if (typeof item.getMediaPath === "function") mediaPath = item.getMediaPath(); } catch(eM) {}
          if (!mediaPath) return __error("No media path on item: " + (item.name || "unknown") + " (offline/proxy?)");

          var clipStartSec = foundClip.start.seconds;
          var clipInPtSec  = foundClip.inPoint.seconds;
          var speedRatio = 1.0;
          try { if (typeof foundClip.getSpeed === "function") { var s = foundClip.getSpeed(); speedRatio = (s > 5) ? s / 100.0 : s; } } catch(eS) {}
          var sourceTime = clipInPtSec + (playheadSeconds - clipStartSec) * speedRatio;

          return __result({
            sourcePath:      mediaPath,
            sourceTime:      sourceTime,
            playheadSeconds: playheadSeconds,
            clipName:        foundClip.name,
            trackIndex:      foundTrack,
            itemName:        item.name,
            speedRatio:      speedRatio
          });
        `);

        const resolved = await sendCommand(resolveScript, bridgeOptions);
        if (!resolved.success) return resolved;

        type ResolvedData = { sourcePath: string; sourceTime: number; playheadSeconds: number; clipName: string; itemName: string };
        const { sourcePath, sourceTime, itemName } = (resolved as { data: ResolvedData }).data;

        if (sourceTime < 0) {
          return { success: false, error: `capture_frame: computed source_time=${sourceTime.toFixed(3)}s is negative — speed/offset mismap.` };
        }

        const tempPath = join(tmpdir(), `mcp_capture_${Date.now()}.png`);
        const ff = runFfmpegFrame({ sourcePath, sourceTime, outputPath: tempPath, maxWidth: args.max_width ?? 1280, format: "png" });
        if (!ff.success) return { success: false, error: ff.error };

        try {
          const base64 = readFileSync(tempPath).toString("base64");
          try { unlinkSync(tempPath); } catch {}
          return {
            success: true,
            data: { captured: true, mimeType: "image/png", base64, itemName, sourceTime },
          };
        } catch (e) {
          return { success: false, error: `Failed to read captured frame: ${e instanceof Error ? e.message : String(e)}` };
        }
      },
    },

    extract_frame_from_source: {
      description:
        "Extract a single frame from a project item's source media file via ffmpeg. " +
        "Mode A (project_item_id): time_seconds = thời gian trong SOURCE media (file gốc). " +
        "Mode B (clip_id): time_seconds = thời gian trong SEQUENCE, tự map sang source qua `clip.inPoint + (t - clip.start) * speed`. " +
        "Render từ source codec — KHÔNG include Premiere effect/Lumetri/transform/blend. " +
        "Trả về output path — dùng Read tool trên path đó để xem ảnh multimodal. " +
        "Use case: content recognition, frame inspection khi cần specify clip/item cụ thể thay vì playhead. " +
        "Requires ffmpeg (auto-locate `/opt/homebrew/bin/ffmpeg` → `/usr/local/bin/ffmpeg` → PATH).",
      parameters: {
        type: "object" as const,
        properties: {
          project_item_id: {
            type: "string",
            description: "Project item nodeId or name (Mode A). Ignore nếu set clip_id.",
          },
          clip_id: {
            type: "string",
            description: "Timeline clip nodeId (Mode B). Khi set, time_seconds được hiểu là sequence time.",
          },
          time_seconds: {
            type: "number",
            description: "Time. Source time ở Mode A; sequence time ở Mode B.",
          },
          output_path: {
            type: "string",
            description: "Optional absolute output path. Default: ~/Documents/ae-mcp-output/frames/<itemname>_<t>s.<format>",
          },
          format: {
            type: "string",
            enum: ["jpg", "png"],
            description: "Default jpg (~200-800KB cho 1080p). Use png cho lossless (5-15MB).",
          },
          max_width: {
            type: "number",
            description: "Resize to max width (preserve aspect). Default 1920. Set 0 để giữ resolution gốc.",
          },
        },
        required: ["time_seconds"],
      },
      handler: async (args: {
        project_item_id?: string;
        clip_id?: string;
        time_seconds: number;
        output_path?: string;
        format?: "jpg" | "png";
        max_width?: number;
      }) => {
        if (!args.project_item_id && !args.clip_id) {
          return { success: false, error: "extract_frame_from_source: must provide project_item_id (Mode A) or clip_id (Mode B)." };
        }

        const resolveScript = buildToolScript(`
          var item = null;
          var sourceTime = ${args.time_seconds};
          var clipInfo = null;

          ${args.clip_id ? `
          var fc = __findClip("${escapeForExtendScript(args.clip_id)}");
          if (!fc) return __error("Clip not found in active sequence: ${escapeForExtendScript(args.clip_id)}");
          var clip = fc.clip;
          item = clip.projectItem;
          if (!item) return __error("Clip has no projectItem (synthetic/title clip?)");
          var clipStart = clip.start.seconds;
          var clipInPt = clip.inPoint.seconds;
          var speedRatio = 1.0;
          try { if (typeof clip.getSpeed === "function") { var s = clip.getSpeed(); speedRatio = (s > 5) ? s / 100.0 : s; } } catch(eS) {}
          sourceTime = clipInPt + (sourceTime - clipStart) * speedRatio;
          clipInfo = { clipName: clip.name, clipStart: clipStart, clipInPoint: clipInPt, speedRatio: speedRatio };
          ` : `
          item = __findProjectItem("${escapeForExtendScript(args.project_item_id ?? "")}");
          if (!item) return __error("Project item not found: ${escapeForExtendScript(args.project_item_id ?? "")}");
          `}

          var mediaPath = "";
          try { if (typeof item.getMediaPath === "function") mediaPath = item.getMediaPath(); } catch(eM) {}
          if (!mediaPath) return __error("No media path on item: " + (item.name || "unknown") + " (offline/proxy-only?)");

          return __result({
            sourcePath: mediaPath,
            sourceTime: sourceTime,
            itemName: item.name,
            clipInfo: clipInfo
          });
        `);

        const resolved = await sendCommand(resolveScript, bridgeOptions);
        if (!resolved.success) return resolved;
        const resolvedData = (resolved as { data: { sourcePath: string; sourceTime: number; itemName: string; clipInfo: unknown } }).data;
        const { sourcePath, sourceTime, itemName } = resolvedData;

        if (sourceTime < 0) {
          return { success: false, error: `extract_frame_from_source: computed source_time=${sourceTime}s is negative (sequence time before clip.start, or speed mismap). clipInfo=${JSON.stringify(resolvedData.clipInfo)}` };
        }

        const format = args.format ?? "jpg";
        const safeName = (itemName ?? "frame").replace(/[^a-zA-Z0-9._-]/g, "_");
        const outputPath = args.output_path ?? join(homedir(), "Documents", "ae-mcp-output", "frames", `${safeName}_${sourceTime.toFixed(3)}s.${format}`);

        // Mode B: sourceTime computed from clip.inPoint (TC-relative) → needs TC correction.
        // Mode A: sourceTime = user-supplied file position → already file-relative, no correction.
        const ff = runFfmpegFrame({ sourcePath, sourceTime, outputPath, maxWidth: args.max_width ?? 1920, format, premiereTime: !!args.clip_id });
        if (!ff.success) return { success: false, error: ff.error };

        const stat = statSync(outputPath);
        return {
          success: true,
          data: {
            extracted: true,
            path: outputPath,
            sourcePath,
            sourceTime,
            itemName,
            sizeKB: Math.round(stat.size / 1024),
            hint: "Use Read tool on the `path` field to view the image multimodally.",
          },
        };
      },
    },

    export_omf: {
      description: "Export the active sequence as an OMF file (Open Media Framework, for audio post-production)",
      parameters: {
        type: "object" as const,
        properties: {
          output_path: {
            type: "string",
            description: "Full output file path (e.g., '/Users/me/export.omf')",
          },
          sample_rate: {
            type: "number",
            description: "Audio sample rate (default: 48000)",
          },
          bits_per_sample: {
            type: "number",
            description: "Audio bit depth (default: 16)",
          },
          audio_encapsulated: {
            type: "boolean",
            description: "Embed audio in OMF (true) or reference external files (false). Default: true",
          },
          audio_file_format: {
            type: "number",
            description: "Audio format: 0=AIFF, 1=WAV. Default: 1",
          },
          trim_audio_files: {
            type: "boolean",
            description: "Trim audio to used range plus handles (default: true)",
          },
          handle_frames: {
            type: "number",
            description: "Handle length in frames when trimming (default: 1000)",
          },
        },
        required: ["output_path"],
      },
      handler: async (args: {
        output_path: string;
        sample_rate?: number;
        bits_per_sample?: number;
        audio_encapsulated?: boolean;
        audio_file_format?: number;
        trim_audio_files?: boolean;
        handle_frames?: number;
      }) => {
        if (typeof args.output_path === "string" && args.output_path.length > 0) {
          const outputDir = dirname(args.output_path);
          if (!existsSync(outputDir)) {
            return {
              success: false,
              error: `export_omf: output directory does not exist: ${outputDir}. Create the directory before calling.`,
            };
          }
        }
        const outputPath = args.output_path;
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          app.project.exportOMF(
            seq,
            "${escapeForExtendScript(outputPath)}",
            "OMFTitle",
            ${args.sample_rate ?? 48000},
            ${args.bits_per_sample ?? 16},
            ${args.audio_encapsulated !== false ? 1 : 0},
            ${args.audio_file_format ?? 1},
            ${args.trim_audio_files !== false ? 1 : 0},
            ${args.handle_frames ?? 1000}
          );

          // Verify the OMF actually landed on disk before reporting success.
          // exportOMF is synchronous (unlike AME queue), so the file should exist immediately.
          // Sweep #18 fix (v1.2.23): __error → __result({failed:true}) so the
          // _probe field survives MCP transport.
          var outFile = new File("${escapeForExtendScript(outputPath)}");
          if (!outFile.exists) {
            return __result({
              failed: true,
              tool: "export_omf",
              error: "API returned without error but the OMF file was not written to disk. Verify output path is writable and the sequence has audio tracks.",
              _probe: { outputPath: "${escapeForExtendScript(outputPath)}" }
            });
          }

          return __result({ exported: true, outputPath: "${escapeForExtendScript(outputPath)}", format: "OMF" });
        `);
        return sendCommand(script, { ...bridgeOptions, timeoutMs: 120000 });
      },
    },

    encode_project_item: {
      description: "Encode a specific project item (not a sequence) using Adobe Media Encoder",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item to encode",
          },
          output_path: {
            type: "string",
            description: "Full output file path",
          },
          preset_path: {
            type: "string",
            description: "Path to an AME preset file (.epr)",
          },
          remove_on_completion: {
            type: "boolean",
            description: "Remove from queue on completion (default: true)",
          },
        },
        required: ["item_id", "output_path", "preset_path"],
      },
      handler: async (args: {
        item_id: string;
        output_path: string;
        preset_path: string;
        remove_on_completion?: boolean;
      }) => {
        const script = buildToolScript(`
          // Bug #69: pre-validate preset path so we don't queue with a bogus preset.
          var presetPath = "${escapeForExtendScript(args.preset_path)}";
          try {
            var pf = new File(presetPath);
            if (!pf.exists) return __error("Encoder preset not found at: " + presetPath);
          } catch(ePresetFile) {
            return __error("Could not verify preset path: " + presetPath);
          }

          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Project item not found: ${escapeForExtendScript(args.item_id)}");

          app.encoder.launchEncoder();
          $.sleep(800); // CVP pattern: let AME finish booting before queueing
          app.encoder.encodeProjectItem(
            item,
            "${escapeForExtendScript(args.output_path)}",
            presetPath,
            app.encoder.ENCODE_IN_TO_OUT,
            ${args.remove_on_completion !== false ? 1 : 0}
          );
          app.encoder.startBatch();

          return __result({
            queued: true,
            item: item.name,
            outputPath: "${escapeForExtendScript(args.output_path)}"
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    encode_file: {
      description: "Encode an external file (not in project) using Adobe Media Encoder",
      parameters: {
        type: "object" as const,
        properties: {
          input_path: {
            type: "string",
            description: "Full path to the input file",
          },
          output_path: {
            type: "string",
            description: "Full output file path",
          },
          preset_path: {
            type: "string",
            description: "Path to an AME preset file (.epr)",
          },
          in_seconds: {
            type: "number",
            description: "Optional start time in seconds",
          },
          out_seconds: {
            type: "number",
            description: "Optional end time in seconds",
          },
          remove_on_completion: {
            type: "boolean",
            description: "Remove from queue on completion (default: true)",
          },
        },
        required: ["input_path", "output_path", "preset_path"],
      },
      handler: async (args: {
        input_path: string;
        output_path: string;
        preset_path: string;
        in_seconds?: number;
        out_seconds?: number;
        remove_on_completion?: boolean;
      }) => {
        const inPointCode = args.in_seconds !== undefined
          ? `var srcIn = new Time(); srcIn.seconds = ${args.in_seconds};`
          : `var srcIn = undefined;`;
        const outPointCode = args.out_seconds !== undefined
          ? `var srcOut = new Time(); srcOut.seconds = ${args.out_seconds};`
          : `var srcOut = undefined;`;

        const script = buildToolScript(`
          // Bug #68: pre-validate input and preset paths.
          var inputPath = "${escapeForExtendScript(args.input_path)}";
          var presetPath = "${escapeForExtendScript(args.preset_path)}";
          try {
            var inFile = new File(inputPath);
            if (!inFile.exists) return __error("Input file not found at: " + inputPath);
            var pFile = new File(presetPath);
            if (!pFile.exists) return __error("Encoder preset not found at: " + presetPath);
          } catch(eFile) {
            return __error("Could not verify input/preset paths: " + eFile.toString());
          }

          app.encoder.launchEncoder();
          $.sleep(800); // CVP pattern: let AME finish booting before queueing

          ${inPointCode}
          ${outPointCode}

          app.encoder.encodeFile(
            inputPath,
            "${escapeForExtendScript(args.output_path)}",
            presetPath,
            ${args.remove_on_completion !== false ? 1 : 0},
            srcIn,
            srcOut
          );
          app.encoder.startBatch();

          return __result({
            queued: true,
            inputPath: inputPath,
            outputPath: "${escapeForExtendScript(args.output_path)}"
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    manage_proxies: {
      description:
        "Attach (or detach/inspect) a proxy for a project item. " +
        "IMPORTANT (Premiere 26.x reality, live-probed on 26.2.2): the AME-driven `item.createProxy` and the `app.project.setProxyEnabled`/`isProxyEnabled` toggle were REMOVED in 25.4+. " +
        "`item.attachProxy` IS still present and works — so the supported automated workflow is: generate the proxy externally (e.g. ffmpeg hardware encoder) then `action='attach'` with its path. " +
        "Proxy display is then toggled with the Program-monitor 'Toggle Proxies' button in the UI (no API). action='create' is kept only to return a clear 'unavailable' so callers fail fast.",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item",
          },
          action: {
            type: "string",
            enum: ["create", "attach", "toggle"],
            description:
              "Action to perform. 'attach' = link an already-generated proxy file (the working path on 26.x). 'create'/'toggle' report unavailable on 26.x (APIs removed).",
          },
          proxy_path: {
            type: "string",
            description: "Absolute path to the (already-generated) proxy file. Required for 'attach' action.",
          },
        },
        required: ["item_id", "action"],
      },
      handler: async (args: { item_id: string; action: string; proxy_path?: string }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");

          var action = "${args.action}";

          if (action === "create") {
            // Live-probed on 26.2.2: item.createProxy is undefined. There is no ExtendScript path
            // to drive AME proxy generation on 26.x. Generate externally (ffmpeg) then use action='attach'.
            if (typeof item.createProxy !== "function") {
              return __result({
                action: "create",
                available: false,
                note: "item.createProxy was removed in Premiere 25.4+ (undefined on 26.x). Generate the proxy externally (e.g. ffmpeg) and call action='attach' with proxy_path, or use Project panel > Proxy > Create Proxies in the UI."
              });
            }
            item.createProxy("", 0);
            return __result({ action: "create", item: item.name, status: "Proxy creation started" });
          } else if (action === "attach") {
            ${args.proxy_path
              ? `if (typeof item.attachProxy !== "function") {
                   return __result({ action: "attach", available: false, note: "item.attachProxy unavailable on this Premiere build." });
                 }
                 var proxyPath = "${escapeForExtendScript(args.proxy_path)}";
                 var pf = new File(proxyPath);
                 if (!pf.exists) return __error("Proxy file does not exist: " + proxyPath);
                 // attachProxy(mediaPath, isHiRes): isHiRes=0 means we are attaching a LOW-res proxy.
                 item.attachProxy(proxyPath, 0);
                 var attached = false;
                 try { attached = item.hasProxy(); } catch (eHp) {}
                 var resolvedPath = "";
                 try { resolvedPath = item.getProxyPath(); } catch (eGp) {}
                 return __result({ action: "attach", item: item.name, proxyPath: proxyPath, hasProxy: attached, resolvedProxyPath: resolvedPath });`
              : `return __error("proxy_path is required for attach action");`
            }
          } else if (action === "toggle") {
            // Live-probed on 26.2.2: app.project.setProxyEnabled / isProxyEnabled are undefined (removed in 25.4+).
            if (typeof app.project.setProxyEnabled !== "function" || typeof app.project.isProxyEnabled !== "function") {
              return __result({
                action: "toggle",
                available: false,
                note: "app.project.setProxyEnabled / isProxyEnabled were removed in 25.4+ (undefined on 26.x). Toggle proxy display via the Program-monitor 'Toggle Proxies' button in the UI."
              });
            }
            app.project.setProxyEnabled(!app.project.isProxyEnabled());
            return __result({ action: "toggle", proxiesEnabled: app.project.isProxyEnabled() });
          }

          return __error("Unknown proxy action: " + action);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    export_edl: {
      description:
        "Export the active sequence as an EDL (Edit Decision List) — industry standard for color grading, online conform, and broadcast workflows.",
      parameters: {
        type: "object" as const,
        properties: {
          output_path: {
            type: "string",
            description: "Absolute output path for the EDL file (e.g., /path/to/sequence.edl)",
          },
          track_index: {
            type: "number",
            description:
              "Optional video track index to export (default: 0 = V1). EDL traditionally exports a single video track.",
          },
        },
        required: ["output_path"],
      },
      handler: async (args: { output_path: string; track_index?: number }) => {
        const trackIndex = args.track_index ?? 0;
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          // 25.4 (Bug #57): seq.exportAsEDL removed.
          if (typeof seq.exportAsEDL !== "function") {
            return __result({
              exported: false,
              available: false,
              note: "seq.exportAsEDL removed in Premiere 25.4. Workaround: use File > Export > EDL menu in UI."
            });
          }
          try {
            seq.exportAsEDL("${escapeForExtendScript(args.output_path)}", ${trackIndex});
            return __result({ exported: true, outputPath: "${escapeForExtendScript(args.output_path)}", trackIndex: ${trackIndex} });
          } catch (ex) {
            return __error("Failed to export EDL: " + ex.toString());
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    render_sequence_preview: {
      description:
        "Render preview files for the active sequence (in/out range or whole sequence). Equivalent to pressing Enter in Premiere — generates green-bar previews so playback is realtime.",
      parameters: {
        type: "object" as const,
        properties: {
          start_seconds: {
            type: "number",
            description:
              "Optional start time in seconds (sets in-point). Omit to render entire sequence.",
          },
          end_seconds: {
            type: "number",
            description: "Optional end time in seconds (sets out-point)",
          },
        },
      },
      handler: async (args: { start_seconds?: number; end_seconds?: number }) => {
        const setRange =
          args.start_seconds !== undefined && args.end_seconds !== undefined;
        const script = buildToolScript(`
          // Sweep #24 pin (v1.2.29): live retest on Premiere 25.4.1 confirmed
          // \`qe.project.getActiveSequence().renderPreview()\` is the only
          // working render entry point. \`seq.renderSelection\`,
          // \`seq.renderPreview\`, and the entire \`qe.sequence\` namespace
          // are all undefined/null. Probe chain from v1.2.28 #124 dropped;
          // pinned to the single signature with typeof guard + \`method\`
          // field per #121 (redo) / #105+#106 (undo) pattern. Failure
          // surfaces \`probe\` so a future Adobe rename is diagnosable.
          //
          // Bug #122 (v1.2.27) finally-restore preserved: render mutates
          // in/out points when start_seconds/end_seconds given; restore in
          // finally so any failure still leaves in/out at the caller's
          // prior values. Each restore wrapped in own try because sentinel
          // "-101606400000000000" (#104) may reject reassignment.
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          app.enableQE();
          var qeSeq = (qe && qe.project && typeof qe.project.getActiveSequence === "function")
            ? qe.project.getActiveSequence()
            : null;
          if (!qeSeq || typeof qeSeq.renderPreview !== "function") {
            return __result({
              failed: true,
              tool: "render_sequence_preview",
              error: "qe.project.getActiveSequence().renderPreview is missing on this Premiere build.",
              available: false,
              workaround: "Press Enter in the Premiere timeline to render previews manually.",
              probe: {
                qeProjectGetActiveSequence: qe && qe.project ? typeof qe.project.getActiveSequence : "qe.project missing",
                qeSeqRenderPreview: qeSeq ? typeof qeSeq.renderPreview : "qeSeq missing"
              }
            });
          }
          ${
            setRange
              ? `var prevIn = null, prevOut = null;
          try { prevIn = seq.getInPoint(); } catch(eGetIn) {}
          try { prevOut = seq.getOutPoint(); } catch(eGetOut) {}`
              : ""
          }
          var renderResult;
          try {
            ${
              setRange
                ? `seq.setInPoint(${args.start_seconds});
            seq.setOutPoint(${args.end_seconds});`
                : ""
            }
            try {
              qeSeq.renderPreview();
              renderResult = __result({ rendered: true, method: "qe.project.getActiveSequence().renderPreview" });
            } catch(eRender) {
              renderResult = __result({
                failed: true,
                tool: "render_sequence_preview",
                error: "qe.project.getActiveSequence().renderPreview threw: " + eRender.toString(),
                workaround: "Press Enter in the Premiere timeline to render previews manually."
              });
            }
          } finally {
            ${
              setRange
                ? `try { if (prevIn !== null) seq.setInPoint(parseFloat(prevIn)); } catch(eRestoreIn) {}
            try { if (prevOut !== null) seq.setOutPoint(parseFloat(prevOut)); } catch(eRestoreOut) {}`
                : ""
            }
          }
          return renderResult;
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    export_direct: {
      description:
        "Export the active sequence directly without going through Adobe Media Encoder (synchronous, blocking). Faster for one-off exports but doesn't queue.",
      parameters: {
        type: "object" as const,
        properties: {
          output_path: {
            type: "string",
            description: "Absolute output path for the exported file",
          },
          preset_path: {
            type: "string",
            description: "Absolute path to an .epr export preset file",
          },
        },
        required: ["output_path", "preset_path"],
      },
      handler: async (args: { output_path: string; preset_path: string }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          try {
            seq.exportAsMediaDirect(
              "${escapeForExtendScript(args.output_path)}",
              "${escapeForExtendScript(args.preset_path)}",
              app.encoder.ENCODE_ENTIRE
            );
            return __result({ exported: true, outputPath: "${escapeForExtendScript(args.output_path)}" });
          } catch (ex) {
            return __error("Direct export failed: " + ex.toString());
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    // ─── B5-B Compose tool (v1.2.63) ─────────────────────────────────────────

    auto_create_proxies: {
      description:
        "Compose tool: scan project items in a bin (or all items) and ATTACH proxies to those that need them. " +
        "Identifies items at/above `min_width` (4K+ by default). " +
        "Premiere 26.x reality (live-probed 26.2.2): `item.createProxy` (AME-driven generation) was removed in 25.4+, but `item.attachProxy` still works. " +
        "So this tool does NOT generate proxies — generate them externally first (e.g. ffmpeg hardware encoder, one per source), drop them in `proxy_dir` named `<sourceBasename><proxy_suffix><proxy_ext>`, and this tool auto-attaches each match. " +
        "Without `proxy_dir` it is a pure scan/report (lists what needs proxying). " +
        "Deduplicates by media path (same source in multiple bins is attached once); `duplicatesSkipped` reports collapsed repeats.",
      parameters: {
        type: "object" as const,
        properties: {
          bin_id: {
            type: "string",
            description: "Node ID or name of the bin to scan. Omit to scan all project items.",
          },
          min_width: {
            type: "number",
            description: "Minimum width in pixels to consider as needing a proxy (default 3840 for 4K). Items narrower than this are skipped.",
          },
          proxy_dir: {
            type: "string",
            description:
              "Folder containing pre-generated proxy files (e.g. ffmpeg output). When provided, each candidate whose proxy file exists is attached via attachProxy. Omit to run as a scan/report only.",
          },
          proxy_suffix: {
            type: "string",
            description: "Suffix inserted between the source basename and the proxy extension (default '_proxy'). Set '' for none.",
          },
          proxy_ext: {
            type: "string",
            description: "Proxy file extension including the dot (default '.mov').",
          },
          dry_run: {
            type: "boolean",
            description: "If true (default false), report candidates and the proxy path that WOULD be attached, without attaching.",
          },
        },
        required: [],
      },
      handler: async (args: {
        bin_id?: string;
        min_width?: number;
        proxy_dir?: string;
        proxy_suffix?: string;
        proxy_ext?: string;
        dry_run?: boolean;
      }) => {
        const minWidth = args.min_width ?? 3840;
        const dryRun = args.dry_run === true;
        const binIdArg = args.bin_id ?? "";
        const proxyDirArg = args.proxy_dir ?? "";
        const proxySuffix = args.proxy_suffix ?? "_proxy";
        const proxyExt = args.proxy_ext ?? ".mov";
        const script = buildToolScript(`
          var binId = "${escapeForExtendScript(binIdArg)}";
          var minWidth = ${minWidth};
          var dryRun = ${dryRun};
          var proxyDir = "${escapeForExtendScript(proxyDirArg)}";
          var proxySuffix = "${escapeForExtendScript(proxySuffix)}";
          var proxyExt = "${escapeForExtendScript(proxyExt)}";

          var root = app.project.rootItem;
          var startItem = root;
          if (binId) {
            var found = __findProjectItem(binId);
            if (!found) return __error("Bin not found: " + binId);
            startItem = found;
          }

          var candidates = [];
          var processed = [];
          // Dedup by media path: the same source file can appear as a ProjectItem in
          // multiple bins (or as duplicate items), and each would otherwise be counted
          // — and proxied — separately. One proxy per unique media file is what's wanted.
          var seenPaths = {};
          var duplicatesSkipped = 0;

          // Premiere 25.4+ removed projectItem.getFrameWidth/getFrameHeight (undefined on 26.x).
          // Fall back to parsing "WIDTH x HEIGHT" from the item's VideoInfo metadata column.
          function clipDims(item) {
            var w = 0, h = 0;
            if (item.getFrameWidth && item.getFrameHeight) {
              try { w = item.getFrameWidth(); h = item.getFrameHeight(); } catch (eFw) {}
            }
            if ((!w || !h) && item.getProjectMetadata) {
              try {
                var xmp = item.getProjectMetadata() || "";
                var tag = xmp.match(/Column\\.Intrinsic\\.VideoInfo[^>]*>([^<]*)</);
                if (tag && tag[1]) {
                  var dim = tag[1].match(/(\\d+)\\s*x\\s*(\\d+)/);
                  if (dim) { w = parseInt(dim[1], 10); h = parseInt(dim[2], 10); }
                }
              } catch (eMeta) {}
            }
            return { w: w, h: h };
          }

          // Derive "<basename without extension>" from a media path (handles / and \\ separators).
          function baseNameNoExt(p) {
            var s = String(p).replace(/\\\\/g, "/");
            var parts = s.split("/");
            var fn = parts[parts.length - 1];
            var dot = fn.lastIndexOf(".");
            return (dot > 0) ? fn.substring(0, dot) : fn;
          }

          function expectedProxyPath(mp) {
            if (!proxyDir || !mp) return "";
            var dir = String(proxyDir).replace(/[\\/\\\\]+$/, "");
            return dir + "/" + baseNameNoExt(mp) + proxySuffix + proxyExt;
          }

          function scanItem(item) {
            if (!item) return;
            if (item.type === ProjectItemType.CLIP) {
              var mp = item.getMediaPath ? item.getMediaPath() : "";
              var dims = clipDims(item);
              var w = dims.w;
              var h = dims.h;
              if (w >= minWidth) {
                var dedupKey = mp ? ("path:" + mp) : ("name:" + item.name);
                if (seenPaths[dedupKey]) {
                  duplicatesSkipped++;
                } else {
                  seenPaths[dedupKey] = true;
                  var proxyPath = expectedProxyPath(mp);
                  candidates.push({ name: item.name, width: w, height: h, path: mp, expectedProxy: proxyPath });

                  if (!proxyDir) {
                    // Pure scan/report mode — createProxy is gone on 26.x, so we cannot generate here.
                    if (!dryRun) {
                      processed.push({ name: item.name, status: "needs_proxy", note: "Supply proxy_dir (with ffmpeg-generated proxies) to auto-attach, or generate + attach via manage_proxies action='attach'." });
                    }
                  } else {
                    var alreadyHas = false;
                    try { alreadyHas = item.hasProxy(); } catch (eHas) {}
                    if (alreadyHas) {
                      if (!dryRun) processed.push({ name: item.name, status: "already_has_proxy", proxyPath: proxyPath });
                    } else {
                      var pf = new File(proxyPath);
                      if (!pf.exists) {
                        if (!dryRun) processed.push({ name: item.name, status: "proxy_missing", expectedProxy: proxyPath });
                      } else if (!dryRun) {
                        try {
                          item.attachProxy(proxyPath, 0); // isHiRes=0 → attaching a low-res proxy
                          var ok = false; try { ok = item.hasProxy(); } catch (eVer) {}
                          processed.push({ name: item.name, status: ok ? "attached" : "attach_unverified", proxyPath: proxyPath });
                        } catch (eAtt) {
                          processed.push({ name: item.name, status: "attach_error", proxyPath: proxyPath, error: eAtt.toString() });
                        }
                      }
                    }
                  }
                }
              }
            }
            if (item.children) {
              for (var i = 0; i < item.children.numItems; i++) scanItem(item.children[i]);
            }
          }

          scanItem(startItem);
          return __result({
            dryRun: dryRun,
            mode: proxyDir ? "attach" : "scan",
            candidateCount: candidates.length,
            duplicatesSkipped: duplicatesSkipped,
            minWidthFilter: minWidth,
            proxyDir: proxyDir,
            proxyNaming: proxyDir ? ("<basename>" + proxySuffix + proxyExt) : "",
            candidates: candidates,
            processed: dryRun ? [] : processed
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

  };
}
