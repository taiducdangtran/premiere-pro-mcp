import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getCaptionTools(bridgeOptions: BridgeOptions) {
  return {
    create_caption_track: {
      description:
        "Create a caption/subtitle track in the active sequence from an imported caption file (e.g., .srt, .vtt)",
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
          try {
            afterTrackCount = seq.captionTracks.numTracks;
            if (afterTrackCount > beforeTrackCount) {
              newTrackIndex = afterTrackCount - 1;
              newTrackName = seq.captionTracks[newTrackIndex].name;
            }
          } catch (eAT) {}

          return __result({
            created: true,
            item: item.name,
            startSeconds: ${startSeconds},
            format: "${args.caption_format || "subtitle"}",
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

    find_in_captions: {
      description:
        "Search captions on a caption track for a text pattern. Read-only orchestrator (Sprint 4, B0-5 from docs/plans/BACKLOG.md): scans `track.clips[].name` and returns every match with caption_index + text + startSeconds + endSeconds. Pattern can be substring (default) or regex. " +
        "Use case: editor wants to find every spot where MC says \"Karofi\" / \"công nghệ RO\" → tool returns timeline positions → editor jumps to each via `set_playhead_position`. Pairs with `delete_caption_range` (delete found ranges) and `delete_filler_words` (delete known fillers).",
      parameters: {
        type: "object" as const,
        properties: {
          track_index: { type: "number", description: "Caption track index (0-based)" },
          pattern: { type: "string", description: "Search pattern (substring by default; set `regex:true` for regex)" },
          regex: { type: "boolean", description: "If true, treat `pattern` as a JavaScript regex source. Default false (plain substring match)." },
          case_insensitive: { type: "boolean", description: "Case-insensitive match. Default true." },
        },
        required: ["track_index", "pattern"],
      },
      handler: async (args: {
        track_index: number;
        pattern: string;
        regex?: boolean;
        case_insensitive?: boolean;
      }) => {
        const isRegex = args.regex === true;
        const caseInsensitive = args.case_insensitive !== false;
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          if (typeof seq.captionTracks === "undefined" || !seq.captionTracks) {
            return __result({ matches: [], count: 0, totalCaptions: 0, note: "No caption tracks in this sequence" });
          }
          if (${args.track_index} < 0 || ${args.track_index} >= seq.captionTracks.numTracks) {
            return __error("track_index " + ${args.track_index} + " out of range (have " + seq.captionTracks.numTracks + " tracks)");
          }
          var track = seq.captionTracks[${args.track_index}];
          if (!track || !track.clips) return __result({ matches: [], count: 0, totalCaptions: 0, note: "Track has no clips" });

          var pattern = "${escapeForExtendScript(args.pattern)}";
          var isRegex = ${isRegex ? "true" : "false"};
          var caseInsensitive = ${caseInsensitive ? "true" : "false"};
          var matcher = null;
          if (isRegex) {
            try { matcher = new RegExp(pattern, caseInsensitive ? "i" : ""); }
            catch(eR) { return __error("Invalid regex pattern: " + eR.toString()); }
          }
          var needle = caseInsensitive && !isRegex ? pattern.toLowerCase() : pattern;

          var matches = [];
          for (var i = 0; i < track.clips.numItems; i++) {
            var c = track.clips[i];
            var text = c.name || "";
            var hit = false;
            if (isRegex) {
              hit = matcher.test(text);
            } else {
              var hay = caseInsensitive ? text.toLowerCase() : text;
              hit = hay.indexOf(needle) !== -1;
            }
            if (hit) {
              matches.push({
                captionIndex: i,
                text: text,
                startSeconds: __ticksToSeconds(c.start.ticks),
                endSeconds: __ticksToSeconds(c.end.ticks)
              });
            }
          }
          return __result({
            matches: matches,
            count: matches.length,
            totalCaptions: track.clips.numItems,
            trackIndex: ${args.track_index},
            pattern: pattern,
            regex: isRegex,
            caseInsensitive: caseInsensitive
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    delete_caption_range: {
      description:
        "Delete every caption on a caption track whose start/end falls within [start_seconds, end_seconds]. Orchestrator (Sprint 4, B0-5 from docs/plans/BACKLOG.md): iterates caption clips back-to-front so indices stay valid during removal, calls `clip.remove(false, false)` per caption, read-back verifies the post-remove count. Optionally also razors-and-removes timeline clips in the same time range (`also_remove_timeline_clips=true`) — useful for text-based editing where deleting a transcript sentence should also lift the corresponding video. " +
        "Match policy: a caption is in range if BOTH its start AND end fall within [start, end] (default, conservative — won't partial-delete). Set `partial_overlap=true` to also delete captions that overlap the range edges.",
      parameters: {
        type: "object" as const,
        properties: {
          track_index: { type: "number", description: "Caption track index (0-based)" },
          start_seconds: { type: "number", description: "Range start in seconds" },
          end_seconds: { type: "number", description: "Range end in seconds" },
          partial_overlap: { type: "boolean", description: "If true, also delete captions whose start OR end falls in [start, end]. Default false (must be fully contained)." },
          also_remove_timeline_clips: { type: "boolean", description: "If true, also razor + ripple-delete timeline clips on V1/A1 within the range. Default false (captions only)." },
          auto_save: { type: "boolean", description: "If true, call app.project.save() after removal. Default false." },
        },
        required: ["track_index", "start_seconds", "end_seconds"],
      },
      handler: async (args: {
        track_index: number;
        start_seconds: number;
        end_seconds: number;
        partial_overlap?: boolean;
        also_remove_timeline_clips?: boolean;
        auto_save?: boolean;
      }) => {
        const partial = args.partial_overlap === true;
        const removeTimeline = args.also_remove_timeline_clips === true;
        const autoSave = args.auto_save === true;
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          if (typeof seq.captionTracks === "undefined" || !seq.captionTracks) {
            return __error("No caption tracks in this sequence");
          }
          if (${args.track_index} < 0 || ${args.track_index} >= seq.captionTracks.numTracks) {
            return __error("track_index out of range (have " + seq.captionTracks.numTracks + " tracks)");
          }
          var track = seq.captionTracks[${args.track_index}];
          if (!track || !track.clips) return __error("Track has no clips");

          var rangeStart = ${args.start_seconds};
          var rangeEnd = ${args.end_seconds};
          if (rangeEnd <= rangeStart) return __error("end_seconds must be > start_seconds");
          var partial = ${partial ? "true" : "false"};

          var captionsBefore = track.clips.numItems;
          // Walk back-to-front so removing earlier captions doesn't shift later indices we still need to visit.
          var removedCaptions = [];
          for (var i = track.clips.numItems - 1; i >= 0; i--) {
            var c = track.clips[i];
            var s = __ticksToSeconds(c.start.ticks);
            var e = __ticksToSeconds(c.end.ticks);
            var inRange = false;
            if (partial) {
              // Overlap if not entirely outside range.
              inRange = !(e <= rangeStart || s >= rangeEnd);
            } else {
              // Fully contained.
              inRange = (s >= rangeStart && e <= rangeEnd);
            }
            if (inRange) {
              try {
                var text = c.name || "";
                c.remove(false, false);
                removedCaptions.push({ originalIndex: i, text: text, startSeconds: s, endSeconds: e });
              } catch(eR) {
                removedCaptions.push({ originalIndex: i, text: c.name, error: eR.toString() });
              }
            }
          }
          var captionsAfter = track.clips.numItems;
          var expected = captionsBefore - removedCaptions.length;
          var readBackOK = (captionsAfter === expected);

          var timelineResult = null;
          ${removeTimeline ? `
          // Razor + remove timeline clips on V1 + A1 inside the range.
          try {
            var startTicks = __secondsToTicks(rangeStart).toString();
            var endTicks = __secondsToTicks(rangeEnd).toString();
            app.enableQE();
            var qeSeq = qe.project.getActiveSequence();
            var tlRemoved = { videoClipsRemoved: 0, audioClipsRemoved: 0, attempts: [] };
            // Helper: razor a track at the given ticks-string and return TRUE if a split happened.
            function razorTrack(qeT, ticksStr, label) {
              try {
                var beforeN = qeT.numItems;
                qeT.razor(ticksStr);
                var afterN = qeT.numItems;
                tlRemoved.attempts.push(label + " razor@" + ticksStr + ": " + beforeN + "->" + afterN);
                return afterN > beforeN;
              } catch(eRz) { tlRemoved.attempts.push(label + " razor@" + ticksStr + " err: " + eRz.toString()); return false; }
            }
            var qeV = qeSeq.getVideoTrackAt(0);
            var qeA = qeSeq.getAudioTrackAt(0);
            if (qeV) { razorTrack(qeV, startTicks, "V1"); razorTrack(qeV, endTicks, "V1"); }
            if (qeA) { razorTrack(qeA, startTicks, "A1"); razorTrack(qeA, endTicks, "A1"); }
            // Now remove video clips fully inside [rangeStart, rangeEnd].
            var vTrack = seq.videoTracks[0];
            if (vTrack) {
              for (var vi = vTrack.clips.numItems - 1; vi >= 0; vi--) {
                var vc = vTrack.clips[vi];
                var vs = __ticksToSeconds(vc.start.ticks);
                var ve = __ticksToSeconds(vc.end.ticks);
                if (vs >= rangeStart && ve <= rangeEnd) {
                  try { vc.remove(false, false); tlRemoved.videoClipsRemoved++; } catch(eVc) {}
                }
              }
            }
            var aTrack = seq.audioTracks[0];
            if (aTrack) {
              for (var ai = aTrack.clips.numItems - 1; ai >= 0; ai--) {
                var ac = aTrack.clips[ai];
                var as = __ticksToSeconds(ac.start.ticks);
                var ae = __ticksToSeconds(ac.end.ticks);
                if (as >= rangeStart && ae <= rangeEnd) {
                  try { ac.remove(false, false); tlRemoved.audioClipsRemoved++; } catch(eAc) {}
                }
              }
            }
            timelineResult = tlRemoved;
          } catch(eTl) { timelineResult = { error: eTl.toString() }; }
          ` : ""}

          return __finalizeDestructive({
            trackIndex: ${args.track_index},
            range: { startSeconds: rangeStart, endSeconds: rangeEnd },
            partialOverlap: partial,
            captionsBefore: captionsBefore,
            captionsAfter: captionsAfter,
            removedCount: removedCaptions.length,
            readBackOK: readBackOK,
            removedCaptions: removedCaptions,
            timelineRemoval: timelineResult
          }, ${autoSave ? "true" : "false"});
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    delete_filler_words: {
      description:
        "Delete caption clips whose text is purely a filler word (\"ơ\", \"ừm\", \"uh\", \"um\", etc.). Orchestrator (Sprint 4, B0-5 from docs/plans/BACKLOG.md): iterates back-to-front, matches each caption text against a default Vietnamese+English filler set (caller can override via `filler_patterns`). " +
        "Match policy: by default the WHOLE caption text must equal a filler (after trim + optional case-fold). For more aggressive cleanup, set `match_mode='contains'` to delete any caption that contains a filler word anywhere. Set `also_remove_timeline_clips=true` to also razor+remove timeline clips on V1/A1 covering each removed caption's time range.",
      parameters: {
        type: "object" as const,
        properties: {
          track_index: { type: "number", description: "Caption track index (0-based)" },
          filler_patterns: {
            type: "array",
            description: "Override filler word list. Default: [\"ơ\",\"ờ\",\"ừm\",\"ừ\",\"à\",\"uhm\",\"uh\",\"um\",\"er\",\"ah\",\"hmm\",\"eh\"]",
          },
          match_mode: {
            type: "string",
            enum: ["exact", "contains"],
            description: "'exact' (default) — whole caption text equals a filler. 'contains' — caption text contains a filler substring (more aggressive).",
          },
          case_insensitive: { type: "boolean", description: "Case-insensitive match. Default true." },
          also_remove_timeline_clips: { type: "boolean", description: "If true, also razor+remove timeline clips on V1/A1 in each removed caption's range. Default false." },
          auto_save: { type: "boolean", description: "If true, call app.project.save() after removal. Default false." },
        },
        required: ["track_index"],
      },
      handler: async (args: {
        track_index: number;
        filler_patterns?: string[];
        match_mode?: string;
        case_insensitive?: boolean;
        also_remove_timeline_clips?: boolean;
        auto_save?: boolean;
      }) => {
        const fillers = (args.filler_patterns && args.filler_patterns.length > 0)
          ? args.filler_patterns
          : ["ơ", "ờ", "ừm", "ừ", "à", "uhm", "uh", "um", "er", "ah", "hmm", "eh"];
        const mode = args.match_mode === "contains" ? "contains" : "exact";
        const caseInsensitive = args.case_insensitive !== false;
        const removeTimeline = args.also_remove_timeline_clips === true;
        const autoSave = args.auto_save === true;
        const fillersJSON = JSON.stringify(fillers.map((s) => s.toString()));
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          if (typeof seq.captionTracks === "undefined" || !seq.captionTracks) {
            return __error("No caption tracks in this sequence");
          }
          if (${args.track_index} < 0 || ${args.track_index} >= seq.captionTracks.numTracks) {
            return __error("track_index out of range (have " + seq.captionTracks.numTracks + " tracks)");
          }
          var track = seq.captionTracks[${args.track_index}];
          if (!track || !track.clips) return __error("Track has no clips");

          var fillers = ${fillersJSON};
          var mode = "${mode}";
          var caseInsensitive = ${caseInsensitive ? "true" : "false"};
          var caseFold = caseInsensitive ? function(s){return s.toLowerCase();} : function(s){return s;};
          var foldedFillers = [];
          for (var fi = 0; fi < fillers.length; fi++) foldedFillers.push(caseFold(fillers[fi]));

          var captionsBefore = track.clips.numItems;
          var removedCaptions = [];
          var removedRanges = [];
          for (var i = track.clips.numItems - 1; i >= 0; i--) {
            var c = track.clips[i];
            var raw = (c.name || "").replace(/^\\s+|\\s+$/g, ""); // ES3-safe trim
            var text = caseFold(raw);
            var isFiller = false;
            if (mode === "exact") {
              for (var ei = 0; ei < foldedFillers.length; ei++) {
                if (text === foldedFillers[ei]) { isFiller = true; break; }
              }
            } else {
              for (var ci = 0; ci < foldedFillers.length; ci++) {
                if (text.indexOf(foldedFillers[ci]) !== -1) { isFiller = true; break; }
              }
            }
            if (isFiller) {
              var s = __ticksToSeconds(c.start.ticks);
              var e = __ticksToSeconds(c.end.ticks);
              try {
                c.remove(false, false);
                removedCaptions.push({ originalIndex: i, text: raw, startSeconds: s, endSeconds: e });
                removedRanges.push({ startSeconds: s, endSeconds: e });
              } catch(eR) {
                removedCaptions.push({ originalIndex: i, text: raw, error: eR.toString() });
              }
            }
          }
          var captionsAfter = track.clips.numItems;

          var timelineResult = null;
          ${removeTimeline ? `
          if (removedRanges.length > 0) {
            try {
              app.enableQE();
              var qeSeq = qe.project.getActiveSequence();
              var tlRemoved = { videoClipsRemoved: 0, audioClipsRemoved: 0 };
              var qeV = qeSeq.getVideoTrackAt(0);
              var qeA = qeSeq.getAudioTrackAt(0);
              for (var ri = 0; ri < removedRanges.length; ri++) {
                var rng = removedRanges[ri];
                var st = __secondsToTicks(rng.startSeconds).toString();
                var et = __secondsToTicks(rng.endSeconds).toString();
                try { if (qeV) { qeV.razor(st); qeV.razor(et); } } catch(eRz1) {}
                try { if (qeA) { qeA.razor(st); qeA.razor(et); } } catch(eRz2) {}
              }
              // Remove clips fully inside any removed range.
              function inAnyRange(s, e) {
                for (var k = 0; k < removedRanges.length; k++) {
                  if (s >= removedRanges[k].startSeconds && e <= removedRanges[k].endSeconds) return true;
                }
                return false;
              }
              var vTrack = seq.videoTracks[0];
              if (vTrack) {
                for (var vi = vTrack.clips.numItems - 1; vi >= 0; vi--) {
                  var vc = vTrack.clips[vi];
                  var vs = __ticksToSeconds(vc.start.ticks);
                  var ve = __ticksToSeconds(vc.end.ticks);
                  if (inAnyRange(vs, ve)) { try { vc.remove(false, false); tlRemoved.videoClipsRemoved++; } catch(eVc) {} }
                }
              }
              var aTrack = seq.audioTracks[0];
              if (aTrack) {
                for (var ai = aTrack.clips.numItems - 1; ai >= 0; ai--) {
                  var ac = aTrack.clips[ai];
                  var as = __ticksToSeconds(ac.start.ticks);
                  var ae = __ticksToSeconds(ac.end.ticks);
                  if (inAnyRange(as, ae)) { try { ac.remove(false, false); tlRemoved.audioClipsRemoved++; } catch(eAc) {} }
                }
              }
              timelineResult = tlRemoved;
            } catch(eTl) { timelineResult = { error: eTl.toString() }; }
          }
          ` : ""}

          return __finalizeDestructive({
            trackIndex: ${args.track_index},
            mode: mode,
            caseInsensitive: caseInsensitive,
            fillerPatterns: fillers,
            captionsBefore: captionsBefore,
            captionsAfter: captionsAfter,
            removedCount: removedCaptions.length,
            removedCaptions: removedCaptions,
            timelineRemoval: timelineResult
          }, ${autoSave ? "true" : "false"});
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
  };
}
