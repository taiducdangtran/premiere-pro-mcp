import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";
import { readFileSync, unlinkSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir, homedir } from "node:os";
import { execFileSync } from "node:child_process";

export function getExportTools(bridgeOptions: BridgeOptions) {
  return {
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
            note: "seq.exportFramePNG removed in 25.4. Workaround: use capture_frame tool (returns base64) or File > Export > Media in UI."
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
      description: "Capture the current frame and return it as inline image data for the LLM to see. This lets the AI visually inspect the current state of the timeline.",
      parameters: {
        type: "object" as const,
        properties: {
          time_seconds: {
            type: "number",
            description: "Time position in seconds to capture. Uses current playhead if omitted.",
          },
        },
      },
      handler: async (args: { time_seconds?: number }) => {
        const tempPath = join(tmpdir(), `mcp_frame_capture_${Date.now()}.png`);
        const escapedPath = escapeForExtendScript(tempPath);

        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          
          ${args.time_seconds !== undefined
            ? `seq.setPlayerPosition(__secondsToTicks(${args.time_seconds}).toString());`
            : ""
          }
          
          var outputPath = "${escapedPath}";
          // Bug #100 bonus (v1.2.20): seq.exportFramePNG removed in 25.4 — same
          // defensive pattern as export_frame / freeze_frame.
          var method = null;
          if (typeof seq.exportFramePNG === "function") {
            try { seq.exportFramePNG(seq.getPlayerPosition().ticks, outputPath); method = "exportFramePNG"; }
            catch(e1) {}
          }
          if (!method && typeof seq.exportFrameJPEG === "function") {
            try { seq.exportFrameJPEG(seq.getPlayerPosition().ticks, outputPath); method = "exportFrameJPEG"; }
            catch(e2) {}
          }
          if (!method) {
            // Sweep #18 fix (v1.2.23): __error → __result({failed:true,
            // deprecated:true}) for consistent permanent-removal signalling.
            return __result({
              failed: true,
              deprecated: true,
              tool: "capture_frame",
              error: "seq.exportFramePNG and exportFrameJPEG both unavailable in this Premiere build (removed in 25.4).",
              workaround: "Use File > Export > Frame in the Premiere UI.",
              probe: {
                exportFramePNG: typeof seq.exportFramePNG,
                exportFrameJPEG: typeof seq.exportFrameJPEG
              }
            });
          }

          return __result({ exported: true, outputPath: outputPath, method: method });
        `);

        const result = await sendCommand(script, bridgeOptions);
        if (!result.success) return result;

        // v1.2.44 — the ExtendScript returns __result({failed:true, deprecated:true, ...})
        // when both seq.exportFramePNG and seq.exportFrameJPEG are unavailable (26.2.2).
        // Without this check the next block would block 2s waiting for a file that the
        // honest-fail script never wrote, then return a misleading "file not found" error.
        const data = (result as { data?: { failed?: boolean } }).data;
        if (data && data.failed === true) return result;

        // Read the exported PNG and return as base64 image content
        // Wait a moment for the file to be written
        let attempts = 0;
        while (!existsSync(tempPath) && attempts < 20) {
          await new Promise(r => setTimeout(r, 100));
          attempts++;
        }

        if (!existsSync(tempPath)) {
          return { success: false, error: "Frame export completed but file not found at: " + tempPath };
        }

        try {
          const imageData = readFileSync(tempPath);
          const base64 = imageData.toString("base64");
          // Clean up temp file
          try { unlinkSync(tempPath); } catch {}
          return {
            success: true,
            data: {
              captured: true,
              mimeType: "image/png",
              base64: base64,
            },
          };
        } catch (e) {
          return { success: false, error: `Failed to read captured frame: ${e instanceof Error ? e.message : String(e)}` };
        }
      },
    },

    extract_frame_from_source: {
      description:
        "Extract a single frame from a project item's source media file via ffmpeg. " +
        "Workaround cho `seq.exportFramePNG` / `capture_frame` đã gone trên Premiere 26.2.2+ — agent có thể đọc khung hình bằng cách: (1) gọi tool này → nhận output path, (2) gọi Read tool trên path đó để xem ảnh multimodal. " +
        "Mode A (project_item_id): time_seconds = thời gian trong SOURCE media (file gốc). " +
        "Mode B (clip_id): time_seconds = thời gian trong SEQUENCE, tự map sang source qua `clip.inPoint + (t - clip.start) * speed`. " +
        "Render từ source codec — KHÔNG include Premiere effect/Lumetri/transform/blend. " +
        "Use case: content recognition cho video TVC/showcase/không thoại. " +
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

        if (!existsSync(sourcePath)) {
          return { success: false, error: `Source media not found on disk: ${sourcePath}` };
        }

        const ffmpegCandidates = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/opt/local/bin/ffmpeg"];
        let ffmpegBin: string | null = null;
        for (const cand of ffmpegCandidates) {
          if (existsSync(cand)) { ffmpegBin = cand; break; }
        }
        if (!ffmpegBin) {
          return { success: false, error: `ffmpeg binary not found at any of: ${ffmpegCandidates.join(", ")}. Install: brew install ffmpeg.` };
        }

        const format = args.format ?? "jpg";
        const safeName = (itemName ?? "frame").replace(/[^a-zA-Z0-9._-]/g, "_");
        const defaultOutDir = join(homedir(), "Documents", "ae-mcp-output", "frames");
        const outputPath = args.output_path ?? join(defaultOutDir, `${safeName}_${sourceTime.toFixed(3)}s.${format}`);

        const outDir = dirname(outputPath);
        if (!existsSync(outDir)) {
          try { mkdirSync(outDir, { recursive: true }); }
          catch (e) { return { success: false, error: `Failed to create output dir ${outDir}: ${e instanceof Error ? e.message : String(e)}` }; }
        }

        const maxWidth = args.max_width ?? 1920;
        const ffmpegArgs: string[] = [
          "-ss", String(sourceTime),
          "-i", sourcePath,
          "-frames:v", "1",
          "-update", "1",
        ];
        if (maxWidth > 0) {
          ffmpegArgs.push("-vf", `scale='min(${maxWidth},iw)':-2`);
        }
        if (format === "jpg") {
          ffmpegArgs.push("-q:v", "4");
        }
        ffmpegArgs.push("-y", outputPath);

        try {
          execFileSync(ffmpegBin, ffmpegArgs, { stdio: "pipe", timeout: 30000 });
        } catch (e) {
          const stderr = (e as { stderr?: Buffer }).stderr?.toString() ?? "";
          return { success: false, error: `ffmpeg failed: ${e instanceof Error ? e.message : String(e)}. stderr: ${stderr.slice(-500)}` };
        }

        if (!existsSync(outputPath)) {
          return { success: false, error: `ffmpeg ran but no output file at: ${outputPath}` };
        }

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
      description: "Create or attach proxies for a project item",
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
            description: "Action to perform on proxies",
          },
          proxy_path: {
            type: "string",
            description: "Path to proxy file (required for 'attach' action)",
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
            if (typeof item.createProxy !== "function") {
              return __result({ action: "create", available: false, note: "item.createProxy removed in 25.4. Workaround: use Project Manager UI > Create Proxies." });
            }
            item.createProxy("", 0);
            return __result({ action: "create", item: item.name, status: "Proxy creation started" });
          } else if (action === "attach") {
            ${args.proxy_path
              ? `if (typeof item.attachProxy !== "function") {
                   return __result({ action: "attach", available: false, note: "item.attachProxy removed in 25.4." });
                 }
                 item.attachProxy("${escapeForExtendScript(args.proxy_path)}", 0);
                 return __result({ action: "attach", item: item.name, proxyPath: "${escapeForExtendScript(args.proxy_path)}" });`
              : `return __error("proxy_path is required for attach action");`
            }
          } else if (action === "toggle") {
            // 25.4 (Bug #63): app.project.setProxyEnabled removed.
            if (typeof app.project.setProxyEnabled !== "function" || typeof app.project.isProxyEnabled !== "function") {
              return __result({
                action: "toggle",
                available: false,
                note: "app.project.setProxyEnabled / isProxyEnabled removed in 25.4. Workaround: toggle proxies via Project menu in UI."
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
        "Compose tool (v1.2.63 B5-B): scan project items in a bin (or all items) and create proxies for those that need them. " +
        "Identifies items that are 4K+ resolution or large files. Calls manage_proxies action='create' on each candidate. " +
        "Note: item.createProxy API was removed in Premiere 25.4+ — on affected builds, returns a list of items that need proxies with a UI workaround instruction. " +
        "Useful for getting a report of what needs proxying even when the API is unavailable.",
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
          dry_run: {
            type: "boolean",
            description: "If true (default false), report candidates without actually creating proxies.",
          },
        },
        required: [],
      },
      handler: async (args: { bin_id?: string; min_width?: number; dry_run?: boolean }) => {
        const minWidth = args.min_width ?? 3840;
        const dryRun = args.dry_run === true;
        const binIdArg = args.bin_id ?? "";
        const script = buildToolScript(`
          var binId = "${escapeForExtendScript(binIdArg)}";
          var minWidth = ${minWidth};
          var dryRun = ${dryRun};

          var root = app.project.rootItem;
          var startItem = root;
          if (binId) {
            var found = __findProjectItem(binId);
            if (!found) return __error("Bin not found: " + binId);
            startItem = found;
          }

          var candidates = [];
          var processed = [];

          function scanItem(item) {
            if (!item) return;
            if (item.type === ProjectItemType.CLIP) {
              var mp = item.getMediaPath ? item.getMediaPath() : "";
              var w = item.getFrameWidth ? item.getFrameWidth() : 0;
              var h = item.getFrameHeight ? item.getFrameHeight() : 0;
              if (w >= minWidth) {
                candidates.push({ name: item.name, width: w, height: h, path: mp });
                if (!dryRun) {
                  if (typeof item.createProxy === "function") {
                    try { item.createProxy("", 0); processed.push({ name: item.name, status: "proxy_started" }); }
                    catch(e) { processed.push({ name: item.name, status: "error", error: e.toString() }); }
                  } else {
                    processed.push({ name: item.name, status: "api_removed", note: "createProxy removed in 25.4. Use Project menu > Proxies > Create Proxies in UI." });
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
            candidateCount: candidates.length,
            minWidthFilter: minWidth,
            candidates: candidates,
            processed: dryRun ? [] : processed
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

  };
}
