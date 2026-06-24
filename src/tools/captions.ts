import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getCaptionTools(bridgeOptions: BridgeOptions) {
  return {
    create_caption_track: {
      description:
        "Create a caption/subtitle track in the active sequence from an imported caption file (e.g., .srt, .vtt). " +
        "v1.2.53 BLOCKED-pattern guard: on Premiere 26.2.2 `seq.captionTracks` is undefined and `seq.createCaptionTrack` is a zombie (callable, returns truthy, no track materializes). When detected (captionTracksAfter===0 with `captionTracks` undefined), the response surfaces `apiAvailable:false` + a warning so callers don't proceed against a no-op. May still work on Premiere 25.4 — caller can re-probe via `apiAvailable` field.",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description:
              "Node ID or name of the imported caption project item (e.g., an .srt file)",
          },
          start_seconds: {
            type: "number",
            description:
              "Offset in seconds from the start of the sequence (default: 0)",
          },
          caption_format: {
            type: "string",
            description:
              "Caption format: 'subtitle' (default), '608', '708', 'teletext', 'ebu', 'op42', 'op47'",
          },
        },
        required: ["item_id"],
      },
      handler: async (args: {
        item_id: string;
        start_seconds?: number;
        caption_format?: string;
      }) => {
        const startSeconds = args.start_seconds ?? 0;
        const formatMap: Record<string, string> = {
          subtitle: "Sequence.CAPTION_FORMAT_SUBTITLE",
          "608": "Sequence.CAPTION_FORMAT_608",
          "708": "Sequence.CAPTION_FORMAT_708",
          teletext: "Sequence.CAPTION_FORMAT_TELETEXT",
          ebu: "Sequence.CAPTION_FORMAT_OPEN_EBU",
          op42: "Sequence.CAPTION_FORMAT_OP42",
          op47: "Sequence.CAPTION_FORMAT_OP47",
        };
        const format =
          formatMap[args.caption_format || "subtitle"] ||
          "Sequence.CAPTION_FORMAT_SUBTITLE";

        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Caption item not found: ${escapeForExtendScript(args.item_id)}");

          // Bug #138 family (v1.2.37): snapshot caption track count so we can
          // surface the new track index (caption tracks have no nodeId; index
          // is the chain identifier callers reference via add_caption / get_captions).
          var beforeTrackCount = 0;
          try { beforeTrackCount = seq.captionTracks.numTracks; } catch (eBT) {}

          var result = seq.createCaptionTrack(item, ${startSeconds}, ${format});
          if (!result) return __error("Failed to create caption track");

          var afterTrackCount = 0;
          var newTrackIndex = null;
          var newTrackName = null;
          var captionTracksApiAvailable = (typeof seq.captionTracks !== "undefined" && !!seq.captionTracks);
          try {
            afterTrackCount = seq.captionTracks.numTracks;
            if (afterTrackCount > beforeTrackCount) {
              newTrackIndex = afterTrackCount - 1;
              newTrackName = seq.captionTracks[newTrackIndex].name;
            }
          } catch (eAT) {}

          // Zombie-detection (Premiere 26.2.2): createCaptionTrack returns truthy but
          // captionTracks collection is undefined OR after===before===0 — track did NOT
          // materialize in any reachable form. Surface honest result so caller doesn't
          // proceed against a no-op.
          var zombieDetected = (!captionTracksApiAvailable) || (afterTrackCount === 0 && beforeTrackCount === 0);

          return __result({
            created: !zombieDetected,
            apiAvailable: captionTracksApiAvailable,
            zombieDetected: zombieDetected,
            warning: zombieDetected ? "Caption track collection API gone on this Premiere build (likely 26.2.2). seq.createCaptionTrack returned truthy but no enumerable track exists. Workaround: build captions in Premiere UI (Window > Text > Transcript)." : null,
            item: item.name,
            startSeconds: ${startSeconds},
            format: "${escapeForExtendScript(args.caption_format || "subtitle")}",
            captionTracksBefore: beforeTrackCount,
            captionTracksAfter: afterTrackCount,
            newCaptionTrackIndex: newTrackIndex,
            newCaptionTrackName: newTrackName
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_caption_tracks: {
      description:
        "List all caption tracks in the active sequence with their indices, names, and caption counts",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var tracks = [];
          try {
            for (var i = 0; i < seq.captionTracks.numTracks; i++) {
              var track = seq.captionTracks[i];
              tracks.push({
                index: i,
                name: track.name,
                numCaptions: track.clips ? track.clips.numItems : 0
              });
            }
          } catch (ex) {
            return __result({ note: "Caption tracks API not available in this Premiere Pro version.", tracks: [] });
          }
          return __result({ tracks: tracks });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_captions: {
      description:
        "Get all captions on a specific caption track (text, start/end times)",
      parameters: {
        type: "object" as const,
        properties: {
          track_index: {
            type: "number",
            description: "Index of the caption track (0-based)",
          },
        },
        required: ["track_index"],
      },
      handler: async (args: { track_index: number }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          // 25.4 (Bug #44): seq.captionTracks may be undefined when sequence has no caption track.
          if (typeof seq.captionTracks === "undefined" || !seq.captionTracks) {
            return __result({ count: 0, captions: [], note: "No caption tracks in this sequence" });
          }
          if (${args.track_index} >= seq.captionTracks.numTracks) {
            return __result({ count: 0, captions: [], note: "Caption track index out of range (have " + seq.captionTracks.numTracks + " tracks)" });
          }
          try {
            var captionTrack = seq.captionTracks[${args.track_index}];
            if (!captionTrack) return __result({ count: 0, captions: [], note: "Caption track at index ${args.track_index} is null" });

            var captions = [];
            if (captionTrack.clips) {
              for (var i = 0; i < captionTrack.clips.numItems; i++) {
                var clip = captionTrack.clips[i];
                captions.push({
                  index: i,
                  text: clip.name || "",
                  startSeconds: __ticksToSeconds(clip.start.ticks),
                  endSeconds: __ticksToSeconds(clip.end.ticks)
                });
              }
            }
            return __result({ captions: captions, count: captions.length });
          } catch (ex) {
            return __error("Failed to get captions: " + ex.toString());
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    add_caption: {
      description:
        "Add a single caption (text + start/end time) to a caption track. " +
        "Bug #45 fix: previously threw 'TypeError: undefined is not an object' when the sequence had no caption tracks. " +
        "Now returns a clear actionable error directing the caller to first run `create_caption_track` (or import a .srt/.vtt file), since Premiere's caption-track creation requires a source caption-format project item — there's no plain 'empty caption track' DOM API.",
      parameters: {
        type: "object" as const,
        properties: {
          track_index: {
            type: "number",
            description: "Index of the caption track (0-based). Use 0 if the sequence has only one caption track.",
          },
          text: { type: "string", description: "Caption text content" },
          start_seconds: { type: "number", description: "Start time in seconds" },
          end_seconds: { type: "number", description: "End time in seconds" },
        },
        required: ["track_index", "text", "start_seconds", "end_seconds"],
      },
      handler: async (args: {
        track_index: number;
        text: string;
        start_seconds: number;
        end_seconds: number;
      }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          // Bug #45: detect missing captionTracks collection or empty list before indexing.
          if (!seq.captionTracks || seq.captionTracks.numTracks === 0) {
            return __error(
              "add_caption: this sequence has no caption tracks. " +
              "Premiere's DOM does not expose a 'create empty caption track' API — you must first " +
              "import a caption source file (.srt / .vtt / .scc) via import_captions or import_media, " +
              "then call create_caption_track(item_id) to attach it. After that, add_caption can append " +
              "additional captions to the resulting track."
            );
          }
          if (${args.track_index} >= seq.captionTracks.numTracks) {
            return __error(
              "add_caption: track_index " + ${args.track_index} + " out of range. " +
              "Sequence has " + seq.captionTracks.numTracks + " caption track(s) (valid indexes 0.." + (seq.captionTracks.numTracks - 1) + ")."
            );
          }

          try {
            var captionTrack = seq.captionTracks[${args.track_index}];
            if (!captionTrack) return __error("Caption track not found at index: ${args.track_index}");
            captionTrack.addCaption(${args.start_seconds}, ${args.end_seconds}, "${escapeForExtendScript(args.text)}");
            return __result({ added: true, text: "${escapeForExtendScript(args.text)}" });
          } catch (ex) {
            return __error("Failed to add caption: " + ex.toString());
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    update_caption: {
      description:
        "Update an existing caption's text and/or start/end times",
      parameters: {
        type: "object" as const,
        properties: {
          track_index: { type: "number", description: "Caption track index" },
          caption_index: { type: "number", description: "Caption index on the track" },
          text: { type: "string", description: "New caption text (optional)" },
          start_seconds: { type: "number", description: "New start time in seconds (optional)" },
          end_seconds: { type: "number", description: "New end time in seconds (optional)" },
        },
        required: ["track_index", "caption_index"],
      },
      handler: async (args: {
        track_index: number;
        caption_index: number;
        text?: string;
        start_seconds?: number;
        end_seconds?: number;
      }) => {
        const text = args.text !== undefined ? `"${escapeForExtendScript(args.text)}"` : "null";
        const startSec = args.start_seconds !== undefined ? args.start_seconds : -1;
        const endSec = args.end_seconds !== undefined ? args.end_seconds : -1;
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          // v1.2.53: caption track collection gone on Premiere 26.2.2 — honest-fail before
          // dereferencing seq.captionTracks[i] (which would TypeError).
          if (typeof seq.captionTracks === "undefined" || !seq.captionTracks) {
            return __error(
              "update_caption: caption track collection API gone on this Premiere build (likely 26.2.2). " +
              "seq.captionTracks is undefined. Workaround: edit captions in Premiere UI (Window > Text)."
            );
          }
          try {
            var captionTrack = seq.captionTracks[${args.track_index}];
            if (!captionTrack) return __error("Caption track not found");
            var clip = captionTrack.clips[${args.caption_index}];
            if (!clip) return __error("Caption not found at index: ${args.caption_index}");

            var newText = ${text};
            if (newText !== null) clip.name = newText;
            if (${startSec} >= 0) {
              clip.start = { ticks: __secondsToTicks(${startSec}).toString(), seconds: ${startSec} };
            }
            if (${endSec} >= 0) {
              clip.end = { ticks: __secondsToTicks(${endSec}).toString(), seconds: ${endSec} };
            }
            return __result({ updated: true });
          } catch (ex) {
            return __error("Failed to update caption: " + ex.toString());
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    remove_caption: {
      description:
        "Remove a caption from a caption track. " +
        "Bug #137 family (v1.2.37): read-back verifies the caption count on that track dropped. Surfaces `persistedToDisk` + optional `auto_save`.",
      parameters: {
        type: "object" as const,
        properties: {
          track_index: { type: "number", description: "Caption track index" },
          caption_index: { type: "number", description: "Caption index to remove" },
          auto_save: {
            type: "boolean",
            description: "If true, call app.project.save() after removing. Default false.",
          },
        },
        required: ["track_index", "caption_index"],
      },
      handler: async (args: { track_index: number; caption_index: number; auto_save?: boolean }) => {
        const autoSave = args.auto_save === true;
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          // v1.2.53: caption track collection gone on Premiere 26.2.2 — honest-fail before
          // dereferencing seq.captionTracks[i] (which would TypeError).
          if (typeof seq.captionTracks === "undefined" || !seq.captionTracks) {
            return __error(
              "remove_caption: caption track collection API gone on this Premiere build (likely 26.2.2). " +
              "seq.captionTracks is undefined. Workaround: remove captions in Premiere UI (Window > Text)."
            );
          }
          try {
            var captionTrack = seq.captionTracks[${args.track_index}];
            if (!captionTrack) return __error("Caption track not found");
            var clip = captionTrack.clips[${args.caption_index}];
            if (!clip) return __error("Caption not found");
            var beforeCount = captionTrack.clips.numItems;
            clip.remove(false, false);
            var afterCount = captionTrack.clips.numItems;
            if (afterCount !== beforeCount - 1) {
              return __error({ reason: "remove_caption: read-back failed — caption count did not drop", trackIndex: ${args.track_index}, captionIndex: ${args.caption_index}, captionsBefore: beforeCount, captionsAfter: afterCount });
            }
            return __finalizeDestructive({ removed: true, trackIndex: ${args.track_index}, captionIndex: ${args.caption_index}, captionsBefore: beforeCount, captionsAfter: afterCount }, ${autoSave ? "true" : "false"});
          } catch (ex) {
            return __error("Failed to remove caption: " + ex.toString());
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    import_captions: {
      description:
        "Import a caption/subtitle file (.srt, .vtt, .scc) into the active sequence",
      parameters: {
        type: "object" as const,
        properties: {
          file_path: {
            type: "string",
            description: "Absolute path to the caption file",
          },
        },
        required: ["file_path"],
      },
      handler: async (args: { file_path: string }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          // Bug #46: pre-validate file existence to avoid silent false-positive on
          // 25.4's importFiles() that doesn't throw for missing paths.
          var captionPath = "${escapeForExtendScript(args.file_path)}";
          try {
            var f = new File(captionPath);
            if (!f.exists) return __error("Caption file not found at: " + captionPath);
          } catch(eFile) {
            return __error("Could not verify caption path: " + captionPath);
          }

          try {
            seq.importCaptionFile(captionPath);
            return __result({ imported: true, filePath: captionPath });
          } catch (ex) {
            try {
              app.project.importFiles([captionPath], false, app.project.rootItem, false);
              return __result({ imported: true, filePath: captionPath, note: "Imported as media (not directly into caption track)" });
            } catch (ex2) {
              return __error("Failed to import captions: " + ex.toString());
            }
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    export_captions: {
      description:
        "Export captions from the active sequence to a caption file (.srt, .vtt, .scc, etc.)",
      parameters: {
        type: "object" as const,
        properties: {
          output_path: {
            type: "string",
            description: "Absolute output path for the caption file",
          },
        },
        required: ["output_path"],
      },
      handler: async (args: { output_path: string }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          try {
            seq.exportCaptionFile("${escapeForExtendScript(args.output_path)}");
            return __result({ exported: true, outputPath: "${escapeForExtendScript(args.output_path)}" });
          } catch (ex) {
            return __error("Failed to export captions: " + ex.toString());
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    transcribe_sequence: {
      description:
        "Start automatic speech-to-text transcription on the active sequence (Premiere generates captions). Progress is shown in Premiere Pro UI.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          // 25.4 (Bug #64): seq.transcribe is undefined.
          if (typeof seq.transcribe !== "function") {
            return __result({
              started: false,
              available: false,
              note: "seq.transcribe API removed in Premiere 25.4. Workaround: open Window > Text > Transcript > Transcribe Sequence in UI."
            });
          }
          try {
            seq.transcribe();
            return __result({ started: true, note: "Transcription started. Check Premiere Pro for progress." });
          } catch (ex) {
            return __error("Transcription failed: " + ex.toString());
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    analyze_transcript_gaps: {
      description:
        "Read a transcript and return its segments plus computed silence gaps between them — a READ-ONLY helper for auto rough-cut. Surfaces candidate dead-air ranges; does NOT cut anything (feed gaps to `ripple_delete_range`). " +
        "TRANSCRIPT SOURCE: prefer `srt_path` — on Premiere 26.2.2 `seq.captionTracks` is GONE (verified live), so the DOM caption path is a no-op on the current host; the realistic source is a transcript/caption file exported from the UI (Window > Text > Transcript, then Export to .srt/.vtt). Pass that file path. If `srt_path` is omitted the tool falls back to reading caption track `track_index` from the DOM (works on Premiere 25.4, returns an honest note when captionTracks is unavailable). " +
        "Filler/off-topic detection is intentionally NOT done here — that is semantic and belongs to the orchestrator (Claude reads `segments` and decides which to remove). This tool only computes the deterministic part (silence gaps).",
      parameters: {
        type: "object" as const,
        properties: {
          srt_path: {
            type: "string",
            description: "Path to a transcript/caption file (.srt or .vtt) exported from Premiere's Transcript panel. Strongly preferred on Premiere 26.x where the caption-track DOM is gone.",
          },
          track_index: {
            type: "number",
            description: "Caption track index (0-based) to read when `srt_path` is omitted. Default 0. Only works on hosts where seq.captionTracks exists (Premiere 25.4).",
          },
          min_gap_seconds: {
            type: "number",
            description: "Only report gaps >= this many seconds as silence candidates. Default 0.8.",
          },
        },
      },
      handler: async (args: { srt_path?: string; track_index?: number; min_gap_seconds?: number }) => {
        const trackIndex = typeof args.track_index === "number" ? args.track_index : 0;
        const minGap = typeof args.min_gap_seconds === "number" ? args.min_gap_seconds : 0.8;
        const srtPath = args.srt_path ? escapeForExtendScript(args.srt_path) : "";
        const script = buildToolScript(`
          var SEG_CAP = 500;
          var minGap = ${minGap};
          var srtPath = "${srtPath}";
          var segments = [];
          var source = null;
          var truncated = false; // set when a parsed cue is dropped by SEG_CAP

          function tcToSeconds(h, m, s, ms) {
            // h is undefined for the VTT short form (MM:SS.mmm, no hours); ms is undefined
            // for integer-second timestamps (HH:MM:SS with no fraction). Both -> 0.
            var hh = (h === undefined || h === null || h === "") ? 0 : parseInt(h, 10);
            var frac = (ms === undefined || ms === null || ms === "") ? 0 : (parseInt(ms, 10) / Math.pow(10, String(ms).length));
            return hh * 3600 + parseInt(m, 10) * 60 + parseInt(s, 10) + frac;
          }

          if (srtPath) {
            // --- Parse an .srt/.vtt file (the real path on Premiere 26.x) ---
            var f = new File(srtPath);
            if (!f.exists) return __error("analyze_transcript_gaps: file not found: " + srtPath);
            f.encoding = "UTF-8";
            if (!f.open("r")) return __error("analyze_transcript_gaps: cannot open file: " + srtPath);
            var content = f.read();
            f.close();
            source = "file:" + (srtPath.toLowerCase().indexOf(".vtt") >= 0 ? "vtt" : "srt");

            // normalize: strip BOM, CRLF->LF, and trailing per-line whitespace (so a
            // "blank" separator line that contains spaces/tabs still splits blocks).
            content = content.replace(/\\uFEFF/g, "").replace(/\\r\\n/g, "\\n").replace(/\\r/g, "\\n").replace(/[ \\t]+\\n/g, "\\n");
            var blocks = content.split(/\\n\\n+/);
            // hours AND milliseconds are optional so all of HH:MM:SS,mmm (SRT / full VTT),
            // MM:SS.mmm (short VTT) and HH:MM:SS (no fraction) parse.
            // groups: [hh?,mm,ss,ms?, hh2?,mm2,ss2,ms2?].
            var timeRe = /(?:(\\d{1,2}):)?(\\d{1,2}):(\\d{2})(?:[,.](\\d{1,3}))?\\s*-->\\s*(?:(\\d{1,2}):)?(\\d{1,2}):(\\d{2})(?:[,.](\\d{1,3}))?/;
            var idx = 0;
            for (var b = 0; b < blocks.length; b++) {
              var lines = blocks[b].split("\\n");
              var startS = null, endS = null, textLines = [];
              for (var li = 0; li < lines.length; li++) {
                var mm = lines[li].match(timeRe);
                // accept ONLY the first timing line per block; a later line that happens to
                // contain a timecode (caption text quoting a time) is treated as text.
                if (mm && startS === null) {
                  startS = tcToSeconds(mm[1], mm[2], mm[3], mm[4]);
                  endS = tcToSeconds(mm[5], mm[6], mm[7], mm[8]);
                } else if (startS !== null) {
                  // every non-empty line after the timing line is caption text
                  // (index/cue-id lines appear BEFORE timing and are skipped)
                  if (lines[li] !== "") textLines.push(lines[li]);
                }
              }
              if (startS !== null && endS !== null) {
                idx++;
                if (segments.length < SEG_CAP) {
                  segments.push({ index: idx, text: textLines.join(" "), start: startS, end: endS });
                } else { truncated = true; }
              }
            }
          } else {
            // --- Fallback: read caption track from the DOM (Premiere 25.4 only) ---
            var seq = app.project.activeSequence;
            if (!seq) return __error("No active sequence");
            if (typeof seq.captionTracks === "undefined" || !seq.captionTracks) {
              return __result({
                segmentCount: 0, segments: [], gaps: [], totalSilence: 0, source: "none",
                note: "seq.captionTracks is unavailable on this host (gone on Premiere 26.x). Export the transcript/captions to an .srt/.vtt from the UI (Window > Text > Transcript) and pass it via srt_path."
              });
            }
            if (${trackIndex} >= seq.captionTracks.numTracks) {
              return __result({ segmentCount: 0, segments: [], gaps: [], totalSilence: 0, source: "captionTrack",
                note: "Caption track index ${trackIndex} out of range (have " + seq.captionTracks.numTracks + ")." });
            }
            source = "captionTrack:" + ${trackIndex};
            var ct = seq.captionTracks[${trackIndex}];
            if (ct && ct.clips) {
              for (var i = 0; i < ct.clips.numItems; i++) {
                var clip = ct.clips[i];
                if (segments.length < SEG_CAP) {
                  segments.push({ index: i + 1, text: clip.name || "",
                    start: __ticksToSeconds(clip.start.ticks), end: __ticksToSeconds(clip.end.ticks) });
                } else { truncated = true; }
              }
            }
          }

          // sort by start (defensive — files are usually ordered already)
          segments.sort(function (a, b) { return a.start - b.start; });

          function r3(x) { return Math.round(x * 1000) / 1000; }

          // Compute silence gaps. Measure each gap from the RUNNING-MAXIMUM end seen so far,
          // not just the immediately-preceding segment's end — otherwise a short caption
          // NESTED inside a long one would report phantom dead-air over live speech (which,
          // fed to ripple_delete_range, would delete spoken content).
          var gaps = [], totalSilence = 0;
          if (segments.length > 0 && segments[0].start >= minGap) {
            gaps.push({ afterSegment: 0, start: 0, end: r3(segments[0].start), duration: r3(segments[0].start) });
            totalSilence += segments[0].start;
          }
          if (segments.length > 0) {
            var prevEnd = segments[0].end, prevEndIdx = segments[0].index;
            for (var g = 1; g < segments.length; g++) {
              var gap = segments[g].start - prevEnd;
              if (gap >= minGap) {
                gaps.push({ afterSegment: prevEndIdx, start: r3(prevEnd), end: r3(segments[g].start), duration: r3(gap) });
                totalSilence += gap;
              }
              if (segments[g].end > prevEnd) { prevEnd = segments[g].end; prevEndIdx = segments[g].index; }
            }
          }

          return __result({
            segmentCount: segments.length,
            segmentsTruncated: truncated,
            segments: segments,
            gapCount: gaps.length,
            gaps: gaps,
            totalSilence: r3(totalSilence),
            source: source,
            minGapSeconds: minGap,
            note: "Gaps >= min_gap_seconds are deterministic silence candidates. Filler (e.g. o/a/um/uh) and off-topic detection is semantic — read the segments array and choose ranges, then remove via ripple_delete_range (latest-range-first)."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
  };
}
