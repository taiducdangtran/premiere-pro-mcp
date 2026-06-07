import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";
import { readFileSync, existsSync } from "node:fs";

/**
 * Analytics / report tools (WS-3, v1.2.89) — read-only reports computed from the
 * sequence/project DOM. Ported from the ayushozha-ppro-mcp audit (the 8 "new-real"
 * analytics tools the ROADMAP §WS-3 flagged ⭐ Cao). Pure reads — zero mutation —
 * so they're safe to run on the real project (no SANDBOX needed). Each resolves
 * a sequence via __findSequence (name or ID; default = active) and walks tracks/
 * clips/transitions with the shared ES3 helpers (__getAllClips, __getSequenceFps,
 * __ticksToSeconds, __ticksToTimecode). The four export_* tools additionally write
 * a file via the core ExtendScript File API (host-independent), with an exists
 * read-back so a silent write failure surfaces as failed:true (D6 zombie-guard).
 */

// Resolve a sequence into `var seq` (name/ID or active fallback). Used at the top of each tool.
function resolveSeq(idArg: string | undefined): string {
  return idArg
    ? `var seq = __findSequence("${escapeForExtendScript(idArg)}"); if (!seq) return __error("Sequence not found: ${escapeForExtendScript(idArg)}");`
    : `var seq = app.project.activeSequence; if (!seq) return __error("No active sequence");`;
}

// Small ES3 helpers shared across the analytics scripts (median + CSV-escape + safe getters).
const ANALYTICS_HELPERS = `
  var __NL = String.fromCharCode(10); // unambiguous LF for file joins (avoids escape-seq transport ambiguity)
  function __median(nums) {
    if (!nums || !nums.length) return 0;
    var a = nums.slice(0); a.sort(function(x, y){ return x - y; });
    var m = Math.floor(a.length / 2);
    return (a.length % 2) ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  function __round(n, dp) { var f = Math.pow(10, dp || 3); return Math.round(n * f) / f; }
  function __csv(v) {
    if (v === null || v === undefined) return "";
    var s = String(v);
    if (s.indexOf(",") >= 0 || s.indexOf("\\"") >= 0 || s.indexOf("\\n") >= 0 || s.indexOf("\\r") >= 0) return "\\"" + s.replace(/"/g, "\\"\\"") + "\\"";
    return s;
  }
  function __clipSource(clip) {
    var src = { name: null, mediaPath: null };
    try { src.name = clip.name; } catch (e) {}
    try { var pi = clip.projectItem; if (pi) { try { src.name = pi.name; } catch (e2) {} try { src.mediaPath = pi.getMediaPath(); } catch (e3) {} } } catch (e4) {}
    return src;
  }
  function __writeTextFile(path, content) {
    var f = new File(path);
    f.encoding = "UTF-8";
    f.lineFeed = "Unix"; // else ExtendScript translates LF->CR on macOS (Mac default), producing CR-only files (wc -l = 0). Live-verified.
    if (!f.open("w")) return { ok: false, error: "cannot open for write: " + path };
    var wrote = false;
    try { wrote = f.write(content); } catch (eW) { try { f.close(); } catch (eC) {} return { ok: false, error: "write threw: " + eW.toString() }; }
    f.close();
    if (!f.exists) return { ok: false, error: "file not on disk after write (path writable?): " + path };
    // File.length = true on-disk UTF-8 byte count (live-verified == wc -c). content.length is
    // UTF-16 code units, which undercounts multi-byte text (e.g. Vietnamese) — report both.
    return { ok: true, bytes: f.length, charLength: content.length };
  }
`;

export function getAnalyticsTools(bridgeOptions: BridgeOptions) {
  return {
    get_pacing_report: {
      description: "Get a pacing report for a sequence: total duration, video clip count, average / median / min / max clip duration, cuts-per-minute and edit-points-per-minute. Read-only (computed from the timeline DOM). Defaults to the active sequence; pass sequence_id (name or ID) to target another.",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: { type: "string", description: "Sequence name or ID. Default: active sequence." },
        },
      },
      handler: async (args: { sequence_id?: string }) => {
        const script = buildToolScript(`
          ${resolveSeq(args.sequence_id)}
          ${ANALYTICS_HELPERS}
          var clips = __getAllClips(seq);
          var durs = [];
          var i;
          for (i = 0; i < clips.length; i++) { if (clips[i].trackType === "video") durs.push(clips[i].duration); }
          var n = durs.length, total = 0, minD = null, maxD = null;
          for (i = 0; i < durs.length; i++) { total += durs[i]; if (minD === null || durs[i] < minD) minD = durs[i]; if (maxD === null || durs[i] > maxD) maxD = durs[i]; }
          var seqSec = 0; try { seqSec = __ticksToSeconds(seq.end); } catch (e) {}
          var minutes = seqSec / 60;
          var avg = n ? total / n : 0;
          return __result({
            sequence: seq.name,
            sequenceId: seq.sequenceID,
            sequenceDurationSeconds: __round(seqSec, 3),
            videoClipCount: n,
            avgClipDurationSeconds: __round(avg, 3),
            medianClipDurationSeconds: __round(__median(durs), 3),
            minClipDurationSeconds: minD === null ? 0 : __round(minD, 3),
            maxClipDurationSeconds: maxD === null ? 0 : __round(maxD, 3),
            cutsPerMinute: minutes > 0 ? __round(n / minutes, 2) : 0,
            editPointsPerMinute: minutes > 0 ? __round(n / minutes, 2) : 0
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_track_utilization_report: {
      description: "Per-track utilization for a sequence: for each video and audio track, the total used clip time vs the sequence duration (utilization %), the clip count, and whether the track is empty. Read-only. Defaults to the active sequence.",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: { type: "string", description: "Sequence name or ID. Default: active sequence." },
        },
      },
      handler: async (args: { sequence_id?: string }) => {
        const script = buildToolScript(`
          ${resolveSeq(args.sequence_id)}
          ${ANALYTICS_HELPERS}
          var seqSec = 0; try { seqSec = __ticksToSeconds(seq.end); } catch (e) {}
          var tracks = [];
          var t, c, used, cnt;
          for (t = 0; t < seq.videoTracks.numTracks; t++) {
            var vt = seq.videoTracks[t]; used = 0; cnt = vt.clips.numItems;
            for (c = 0; c < cnt; c++) { try { used += __ticksToSeconds(vt.clips[c].duration.ticks); } catch (e) {} }
            tracks.push({ track: "V" + (t + 1), trackType: "video", trackIndex: t, clipCount: cnt, usedSeconds: __round(used, 3), utilizationPercent: seqSec > 0 ? __round(used / seqSec * 100, 1) : 0, empty: cnt === 0 });
          }
          for (t = 0; t < seq.audioTracks.numTracks; t++) {
            var at = seq.audioTracks[t]; used = 0; cnt = at.clips.numItems;
            for (c = 0; c < cnt; c++) { try { used += __ticksToSeconds(at.clips[c].duration.ticks); } catch (e) {} }
            tracks.push({ track: "A" + (t + 1), trackType: "audio", trackIndex: t, clipCount: cnt, usedSeconds: __round(used, 3), utilizationPercent: seqSec > 0 ? __round(used / seqSec * 100, 1) : 0, empty: cnt === 0 });
          }
          var emptyCount = 0; for (var k = 0; k < tracks.length; k++) if (tracks[k].empty) emptyCount++;
          return __result({ sequence: seq.name, sequenceId: seq.sequenceID, sequenceDurationSeconds: __round(seqSec, 3), trackCount: tracks.length, emptyTrackCount: emptyCount, tracks: tracks });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_transitions_usage_report: {
      description: "Count the transitions used in a sequence, grouped by type/name, with a per-track breakdown and the position of each. Read-only (walks track.transitions). Defaults to the active sequence.",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: { type: "string", description: "Sequence name or ID. Default: active sequence." },
        },
      },
      handler: async (args: { sequence_id?: string }) => {
        const script = buildToolScript(`
          ${resolveSeq(args.sequence_id)}
          ${ANALYTICS_HELPERS}
          var byType = {};
          var perTrack = [];
          var total = 0;
          function scanTracks(coll, prefix, kind) {
            for (var t = 0; t < coll.numTracks; t++) {
              var tr = coll[t];
              var list = [];
              if (tr.transitions) {
                for (var x = 0; x < tr.transitions.numItems; x++) {
                  var trn = tr.transitions[x];
                  var nm = null, startSec = null;
                  try { nm = trn.name; } catch (e) {}
                  if (nm === null) { try { nm = trn.matchName; } catch (e2) {} }
                  if (nm === null) nm = "(unknown)";
                  try { startSec = __ticksToSeconds(trn.start.ticks); } catch (e3) {}
                  byType[nm] = (byType[nm] || 0) + 1;
                  total++;
                  list.push({ name: nm, startSeconds: startSec === null ? null : __round(startSec, 3) });
                }
              }
              if (list.length) perTrack.push({ track: prefix + (t + 1), trackType: kind, count: list.length, transitions: list });
            }
          }
          scanTracks(seq.videoTracks, "V", "video");
          scanTracks(seq.audioTracks, "A", "audio");
          return __result({ sequence: seq.name, sequenceId: seq.sequenceID, totalTransitions: total, byType: byType, byTrack: perTrack });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_clip_usage_in_sequences: {
      description: "Find every sequence in the project that uses a given source clip, and where it appears (track + start time). Matches by case-insensitive substring against the clip name, its project-item name, and (optionally) its media path. Read-only — walks ALL sequences. Useful before deleting/replacing media.",
      parameters: {
        type: "object" as const,
        properties: {
          clip_name: { type: "string", description: "Source clip / media name (or substring) to search for, e.g. 'C7984' or 'intro.mov'." },
          match_media_path: { type: "boolean", description: "Also match against each clip's media file path. Default false (name-only)." },
        },
        required: ["clip_name"],
      },
      handler: async (args: { clip_name: string; match_media_path?: boolean }) => {
        const script = buildToolScript(`
          var query = "${escapeForExtendScript(args.clip_name)}".toLowerCase();
          var matchPath = ${args.match_media_path === true ? "true" : "false"};
          ${ANALYTICS_HELPERS}
          function matchClip(clip) {
            try { if (clip.name && String(clip.name).toLowerCase().indexOf(query) >= 0) return true; } catch (e) {}
            try { var pi = clip.projectItem; if (pi && pi.name && String(pi.name).toLowerCase().indexOf(query) >= 0) return true; } catch (e2) {}
            if (matchPath) { try { var mp = clip.projectItem.getMediaPath(); if (mp && String(mp).toLowerCase().indexOf(query) >= 0) return true; } catch (e3) {} }
            return false;
          }
          function scan(coll, prefix, kind, occ) {
            for (var t = 0; t < coll.numTracks; t++) {
              var tr = coll[t];
              for (var c = 0; c < tr.clips.numItems; c++) {
                var clip = tr.clips[c];
                if (matchClip(clip)) {
                  var s = __clipSource(clip);
                  var startSec = null; try { startSec = __ticksToSeconds(clip.start.ticks); } catch (e) {}
                  occ.push({ track: prefix + (t + 1), trackType: kind, trackIndex: t, clipIndex: c, clipName: s.name, mediaPath: s.mediaPath, startSeconds: startSec === null ? null : __round(startSec, 3) });
                }
              }
            }
          }
          var results = [];
          var totalOcc = 0;
          var sequences = app.project.sequences;
          for (var i = 0; i < sequences.numSequences; i++) {
            var sq = sequences[i];
            var occ = [];
            try { scan(sq.videoTracks, "V", "video", occ); scan(sq.audioTracks, "A", "audio", occ); } catch (eSeq) {}
            if (occ.length) { results.push({ sequence: sq.name, sequenceId: sq.sequenceID, occurrenceCount: occ.length, occurrences: occ }); totalOcc += occ.length; }
          }
          return __result({ query: "${escapeForExtendScript(args.clip_name)}", matchedMediaPath: matchPath, sequencesSearched: sequences.numSequences, sequencesWithUsage: results.length, totalOccurrences: totalOcc, results: results });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    compare_sequences: {
      description: "Compare two sequences side by side: duration, video/audio track counts, video/audio clip counts, transition counts, and the deltas between them. Read-only. Identify each by name or ID.",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id_1: { type: "string", description: "First sequence (name or ID)." },
          sequence_id_2: { type: "string", description: "Second sequence (name or ID)." },
        },
        required: ["sequence_id_1", "sequence_id_2"],
      },
      handler: async (args: { sequence_id_1: string; sequence_id_2: string }) => {
        const script = buildToolScript(`
          var s1 = __findSequence("${escapeForExtendScript(args.sequence_id_1)}");
          if (!s1) return __error("Sequence not found: ${escapeForExtendScript(args.sequence_id_1)}");
          var s2 = __findSequence("${escapeForExtendScript(args.sequence_id_2)}");
          if (!s2) return __error("Sequence not found: ${escapeForExtendScript(args.sequence_id_2)}");
          ${ANALYTICS_HELPERS}
          function summarize(seq) {
            var vClips = 0, aClips = 0, trans = 0, t, c;
            for (t = 0; t < seq.videoTracks.numTracks; t++) { vClips += seq.videoTracks[t].clips.numItems; if (seq.videoTracks[t].transitions) trans += seq.videoTracks[t].transitions.numItems; }
            for (t = 0; t < seq.audioTracks.numTracks; t++) { aClips += seq.audioTracks[t].clips.numItems; if (seq.audioTracks[t].transitions) trans += seq.audioTracks[t].transitions.numItems; }
            var sec = 0; try { sec = __ticksToSeconds(seq.end); } catch (e) {}
            return { name: seq.name, sequenceId: seq.sequenceID, durationSeconds: __round(sec, 3), videoTracks: seq.videoTracks.numTracks, audioTracks: seq.audioTracks.numTracks, videoClips: vClips, audioClips: aClips, totalClips: vClips + aClips, transitions: trans };
          }
          var a = summarize(s1), b = summarize(s2);
          var diff = {
            durationSeconds: __round(b.durationSeconds - a.durationSeconds, 3),
            videoTracks: b.videoTracks - a.videoTracks,
            audioTracks: b.audioTracks - a.audioTracks,
            videoClips: b.videoClips - a.videoClips,
            audioClips: b.audioClips - a.audioClips,
            totalClips: b.totalClips - a.totalClips,
            transitions: b.transitions - a.transitions
          };
          return __result({ sequence1: a, sequence2: b, diff: diff });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    export_clip_list: {
      description: "Export a sequence's clip list to a file (CSV or JSON). Columns: track, trackIndex, clipIndex, name, source media path, start/end/duration seconds, start/end timecode, in/out points. Writes the file (read-back verified). Defaults to the active sequence.",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: { type: "string", description: "Sequence name or ID. Default: active sequence." },
          output_path: { type: "string", description: "Absolute path for the output file (e.g. /tmp/clips.csv)." },
          format: { type: "string", description: "Output format: 'csv' (default) or 'json'.", enum: ["csv", "json"] },
        },
        required: ["output_path"],
      },
      handler: async (args: { sequence_id?: string; output_path: string; format?: string }) => {
        const fmt = args.format === "json" ? "json" : "csv";
        const script = buildToolScript(`
          ${resolveSeq(args.sequence_id)}
          ${ANALYTICS_HELPERS}
          var fmt = "${fmt}";
          var fps = __getSequenceFps(seq);
          var rows = [];
          function collect(coll, prefix, kind) {
            for (var t = 0; t < coll.numTracks; t++) {
              var tr = coll[t];
              for (var c = 0; c < tr.clips.numItems; c++) {
                var clip = tr.clips[c];
                var s = __clipSource(clip);
                var startSec = 0, endSec = 0, durSec = 0, inP = 0, outP = 0, startTC = "", endTC = "";
                try { startSec = __ticksToSeconds(clip.start.ticks); } catch (e) {}
                try { endSec = __ticksToSeconds(clip.end.ticks); } catch (e) {}
                try { durSec = __ticksToSeconds(clip.duration.ticks); } catch (e) {}
                try { inP = __ticksToSeconds(clip.inPoint.ticks); } catch (e) {}
                try { outP = __ticksToSeconds(clip.outPoint.ticks); } catch (e) {}
                try { startTC = __ticksToTimecode(clip.start.ticks, fps); } catch (e) {}
                try { endTC = __ticksToTimecode(clip.end.ticks, fps); } catch (e) {}
                rows.push({ track: prefix + (t + 1), trackType: kind, trackIndex: t, clipIndex: c, name: s.name, mediaPath: s.mediaPath, startSeconds: __round(startSec, 3), endSeconds: __round(endSec, 3), durationSeconds: __round(durSec, 3), startTimecode: startTC, endTimecode: endTC, inPoint: __round(inP, 3), outPoint: __round(outP, 3) });
              }
            }
          }
          collect(seq.videoTracks, "V", "video");
          collect(seq.audioTracks, "A", "audio");
          var content;
          if (fmt === "json") {
            content = __jsonStringify({ sequence: seq.name, sequenceId: seq.sequenceID, clipCount: rows.length, clips: rows });
          } else {
            var lines = ["track,trackIndex,clipIndex,name,mediaPath,startSeconds,endSeconds,durationSeconds,startTimecode,endTimecode,inPoint,outPoint"];
            for (var r = 0; r < rows.length; r++) {
              var o = rows[r];
              lines.push([__csv(o.track), __csv(o.trackIndex), __csv(o.clipIndex), __csv(o.name), __csv(o.mediaPath), __csv(o.startSeconds), __csv(o.endSeconds), __csv(o.durationSeconds), __csv(o.startTimecode), __csv(o.endTimecode), __csv(o.inPoint), __csv(o.outPoint)].join(","));
            }
            content = lines.join(__NL);
          }
          var w = __writeTextFile("${escapeForExtendScript(args.output_path)}", content);
          if (!w.ok) return __result({ failed: true, tool: "export_clip_list", error: w.error, outputPath: "${escapeForExtendScript(args.output_path)}" });
          return __result({ written: true, outputPath: "${escapeForExtendScript(args.output_path)}", format: fmt, clipCount: rows.length, byteLength: w.bytes, charLength: w.charLength });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    export_timeline_as_text: {
      description: "Export a sequence's timeline as human-readable text to a file: a header (name, duration, fps) then each track top-to-bottom with its clips as '[startTC - endTC] name (durTC)'. Writes the file (read-back verified). Defaults to the active sequence.",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: { type: "string", description: "Sequence name or ID. Default: active sequence." },
          output_path: { type: "string", description: "Absolute path for the output text file (e.g. /tmp/timeline.txt)." },
        },
        required: ["output_path"],
      },
      handler: async (args: { sequence_id?: string; output_path: string }) => {
        const script = buildToolScript(`
          ${resolveSeq(args.sequence_id)}
          ${ANALYTICS_HELPERS}
          var fps = __getSequenceFps(seq);
          var seqSec = 0; try { seqSec = __ticksToSeconds(seq.end); } catch (e) {}
          var L = [];
          L.push("SEQUENCE: " + seq.name);
          L.push("Duration: " + __round(seqSec, 3) + "s  |  FPS: " + __round(fps, 3) + "  |  Video tracks: " + seq.videoTracks.numTracks + "  |  Audio tracks: " + seq.audioTracks.numTracks);
          L.push("");
          function block(coll, prefix) {
            for (var t = coll.numTracks - 1; t >= 0; t--) {
              var tr = coll[t];
              L.push(prefix + (t + 1) + " (" + tr.clips.numItems + " clips):");
              for (var c = 0; c < tr.clips.numItems; c++) {
                var clip = tr.clips[c];
                var s = __clipSource(clip);
                var stc = "", etc = "", dtc = "";
                try { stc = __ticksToTimecode(clip.start.ticks, fps); } catch (e) {}
                try { etc = __ticksToTimecode(clip.end.ticks, fps); } catch (e) {}
                try { dtc = __ticksToTimecode(clip.duration.ticks, fps); } catch (e) {}
                L.push("  [" + stc + " - " + etc + "] " + (s.name || "(unnamed)") + " (" + dtc + ")");
              }
              L.push("");
            }
          }
          block(seq.videoTracks, "V");
          block(seq.audioTracks, "A");
          var content = L.join(__NL);
          var w = __writeTextFile("${escapeForExtendScript(args.output_path)}", content);
          if (!w.ok) return __result({ failed: true, tool: "export_timeline_as_text", error: w.error, outputPath: "${escapeForExtendScript(args.output_path)}" });
          return __result({ written: true, outputPath: "${escapeForExtendScript(args.output_path)}", lineCount: L.length, byteLength: w.bytes, charLength: w.charLength });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    export_project_report: {
      description: "Export a comprehensive project report to a file (JSON or text): project name/path, every sequence with its duration / track counts / clip counts / transition count, and project-wide media stats. Writes the file (read-back verified).",
      parameters: {
        type: "object" as const,
        properties: {
          output_path: { type: "string", description: "Absolute path for the output report file (e.g. /tmp/project-report.json)." },
          format: { type: "string", description: "Report format: 'json' (default) or 'text'.", enum: ["json", "text"] },
        },
        required: ["output_path"],
      },
      handler: async (args: { output_path: string; format?: string }) => {
        const fmt = args.format === "text" ? "text" : "json";
        const script = buildToolScript(`
          var project = app.project;
          if (!project) return __error("No project is open");
          ${ANALYTICS_HELPERS}
          var fmt = "${fmt}";
          function summarize(seq) {
            var vClips = 0, aClips = 0, trans = 0, t;
            for (t = 0; t < seq.videoTracks.numTracks; t++) { vClips += seq.videoTracks[t].clips.numItems; if (seq.videoTracks[t].transitions) trans += seq.videoTracks[t].transitions.numItems; }
            for (t = 0; t < seq.audioTracks.numTracks; t++) { aClips += seq.audioTracks[t].clips.numItems; if (seq.audioTracks[t].transitions) trans += seq.audioTracks[t].transitions.numItems; }
            var sec = 0; try { sec = __ticksToSeconds(seq.end); } catch (e) {}
            return { name: seq.name, sequenceId: seq.sequenceID, durationSeconds: __round(sec, 3), videoTracks: seq.videoTracks.numTracks, audioTracks: seq.audioTracks.numTracks, videoClips: vClips, audioClips: aClips, transitions: trans };
          }
          var seqs = [];
          for (var i = 0; i < project.sequences.numSequences; i++) { try { seqs.push(summarize(project.sequences[i])); } catch (e) {} }
          // project-wide media stats (recursive bin walk)
          var mediaCount = 0, binCount = 0, offlineCount = 0;
          function walk(item) {
            for (var k = 0; k < item.children.numItems; k++) {
              var ch = item.children[k];
              var ty = __projectItemType(ch); // returns lowercase: "bin"/"footage"/"sequence"/"file"
              if (ty === "bin") { binCount++; walk(ch); }
              else if (ty === "footage" || ty === "file") { mediaCount++; try { if (ch.isOffline && ch.isOffline()) offlineCount++; } catch (e) {} }
            }
          }
          try { walk(project.rootItem); } catch (eW) {}
          var report = {
            project: { name: project.name, path: project.path },
            sequenceCount: seqs.length,
            sequences: seqs,
            media: { clipCount: mediaCount, binCount: binCount, offlineCount: offlineCount }
          };
          var content;
          if (fmt === "text") {
            var L = [];
            L.push("PROJECT REPORT: " + project.name);
            L.push("Path: " + project.path);
            L.push("Sequences: " + seqs.length + "  |  Media clips: " + mediaCount + "  |  Bins: " + binCount + "  |  Offline: " + offlineCount);
            L.push("");
            for (var s = 0; s < seqs.length; s++) {
              var q = seqs[s];
              L.push("- " + q.name + "  [" + q.durationSeconds + "s]  V:" + q.videoTracks + " A:" + q.audioTracks + "  clips V/A: " + q.videoClips + "/" + q.audioClips + "  transitions: " + q.transitions);
            }
            content = L.join(__NL);
          } else {
            content = __jsonStringify(report);
          }
          var w = __writeTextFile("${escapeForExtendScript(args.output_path)}", content);
          if (!w.ok) return __result({ failed: true, tool: "export_project_report", error: w.error, outputPath: "${escapeForExtendScript(args.output_path)}" });
          return __result({ written: true, outputPath: "${escapeForExtendScript(args.output_path)}", format: fmt, sequenceCount: seqs.length, mediaClipCount: mediaCount, byteLength: w.bytes, charLength: w.charLength });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    // ---- WS-3 (v1.2.95): timeline version / diff (snapshot + compare) ----

    snapshot_timeline: {
      description: "Capture a sequence's full timeline state as a JSON snapshot — every clip (nodeId, name, track, start/end/duration, media path, effect count), all markers, and the sequence fingerprint — written to a file (or returned inline). Read-only. Take two snapshots at different times and diff them with compare_timeline_snapshots to see exactly what changed. Defaults to the active sequence.",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: { type: "string", description: "Sequence name or ID. Default: active sequence." },
          output_path: { type: "string", description: "Absolute path to write the snapshot JSON to (e.g. /tmp/snap-before.json). If omitted, the snapshot is returned inline as `snapshot`." },
          label: { type: "string", description: "Optional label stored in the snapshot (e.g. 'before-recut')." },
        },
      },
      handler: async (args: { sequence_id?: string; output_path?: string; label?: string }) => {
        const seqLookup = args.sequence_id
          ? `var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}"); if (!seq) return __error("Sequence not found: ${escapeForExtendScript(args.sequence_id)}");`
          : `var seq = app.project.activeSequence; if (!seq) return __error("No active sequence");`;
        const script = buildToolScript(`
          ${seqLookup}
          var __NL = String.fromCharCode(10);
          function __round(n, dp) { var f = Math.pow(10, dp || 3); return Math.round(n * f) / f; }
          var fps = __getSequenceFps(seq);
          var clips = [];
          function walk(coll, prefix, kind) {
            for (var t = 0; t < coll.numTracks; t++) {
              var tr = coll[t];
              for (var c = 0; c < tr.clips.numItems; c++) {
                var clip = tr.clips[c];
                var nm = null, mp = null, ec = 0;
                try { nm = clip.name; } catch (e) {}
                try { var pi = clip.projectItem; if (pi) { try { nm = pi.name; } catch (e2) {} try { mp = pi.getMediaPath(); } catch (e3) {} } } catch (e4) {}
                try { ec = clip.components.numItems; } catch (e5) {}
                var s = 0, en = 0, d = 0;
                try { s = __ticksToSeconds(clip.start.ticks); } catch (e6) {}
                try { en = __ticksToSeconds(clip.end.ticks); } catch (e7) {}
                try { d = __ticksToSeconds(clip.duration.ticks); } catch (e8) {}
                var nid = null; try { nid = clip.nodeId; } catch (e9) {}
                clips.push({ nodeId: nid, name: nm, track: prefix + (t + 1), trackType: kind, trackIndex: t, clipIndex: c, startSeconds: __round(s, 3), endSeconds: __round(en, 3), durationSeconds: __round(d, 3), mediaPath: mp, effectCount: ec });
              }
            }
          }
          walk(seq.videoTracks, "V", "video");
          walk(seq.audioTracks, "A", "audio");
          var markers = [];
          var mk = seq.markers.getFirstMarker();
          while (mk) {
            var mn = "", mt = "", ms = 0;
            try { mn = mk.name; } catch (e) {}
            try { mt = mk.type; } catch (e) {}
            try { ms = __ticksToSeconds(mk.start.ticks); } catch (e) {}
            markers.push({ name: mn, type: mt, startSeconds: __round(ms, 3) });
            mk = seq.markers.getNextMarker(mk);
          }
          var dur = 0; try { dur = __ticksToSeconds(seq.end); } catch (e) {}
          var fp = null; try { fp = __getSequenceFingerprint(seq); } catch (e) {}
          var snap = {
            type: "premiere-timeline-snapshot",
            version: 1,
            label: ${JSON.stringify(args.label ?? null)},
            sequence: { name: seq.name, id: seq.sequenceID, fps: __round(fps, 3), durationSeconds: __round(dur, 3), videoTracks: seq.videoTracks.numTracks, audioTracks: seq.audioTracks.numTracks },
            fingerprint: fp,
            clipCount: clips.length,
            clips: clips,
            markerCount: markers.length,
            markers: markers
          };
          var __out = ${JSON.stringify(args.output_path ?? null)};
          if (__out) {
            var content = __jsonStringify(snap);
            var f = new File(__out); f.encoding = "UTF-8"; f.lineFeed = "Unix";
            if (!f.open("w")) return __result({ failed: true, tool: "snapshot_timeline", error: "cannot open for write: " + __out });
            try { f.write(content); } catch (eW) { try { f.close(); } catch (eC) {} return __result({ failed: true, tool: "snapshot_timeline", error: "write threw: " + eW.toString() }); }
            f.close();
            if (!f.exists) return __result({ failed: true, tool: "snapshot_timeline", error: "file not on disk after write" });
            return __result({ written: true, outputPath: __out, sequence: seq.name, clipCount: clips.length, markerCount: markers.length, fingerprint: fp, byteLength: f.length });
          }
          return __result({ snapshot: snap });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    compare_timeline_snapshots: {
      description: "Diff two timeline snapshots (from snapshot_timeline) and report exactly what changed: clips added / removed / moved-or-retimed (matched by nodeId), marker changes, and duration/track/fingerprint deltas. Pure comparison (no Premiere needed). Pass file paths (snapshot_a_path / snapshot_b_path) or inline JSON (snapshot_a_json / snapshot_b_json). 'A' is the baseline (before), 'B' is the later state (after).",
      parameters: {
        type: "object" as const,
        properties: {
          snapshot_a_path: { type: "string", description: "Path to the baseline (before) snapshot JSON." },
          snapshot_b_path: { type: "string", description: "Path to the later (after) snapshot JSON." },
          snapshot_a_json: { type: "string", description: "Inline baseline snapshot JSON (used if snapshot_a_path omitted)." },
          snapshot_b_json: { type: "string", description: "Inline later snapshot JSON (used if snapshot_b_path omitted)." },
        },
      },
      handler: async (args: { snapshot_a_path?: string; snapshot_b_path?: string; snapshot_a_json?: string; snapshot_b_json?: string }) => {
        const load = (path?: string, json?: string, which?: string): any => {
          let raw = json;
          if (!raw && path) {
            if (!existsSync(path)) throw new Error(`Snapshot ${which} not found: ${path}`);
            raw = readFileSync(path, "utf-8");
          }
          if (!raw) throw new Error(`Provide snapshot_${which}_path or snapshot_${which}_json`);
          let obj;
          try { obj = JSON.parse(raw); } catch (e) { throw new Error(`Snapshot ${which} is not valid JSON: ${(e as Error).message}`); }
          if (obj && obj.type !== "premiere-timeline-snapshot") throw new Error(`Snapshot ${which} is not a premiere-timeline-snapshot (got type: ${obj.type})`);
          return obj;
        };
        try {
          const A = load(args.snapshot_a_path, args.snapshot_a_json, "a");
          const B = load(args.snapshot_b_path, args.snapshot_b_json, "b");
          const idx = (snap: any): Map<string, any> => {
            const m = new Map<string, any>();
            for (const c of snap.clips || []) if (c && c.nodeId != null) m.set(String(c.nodeId), c);
            return m;
          };
          const ma = idx(A), mb = idx(B);
          const added: any[] = [], removed: any[] = [], changed: any[] = [];
          for (const [id, c] of mb) if (!ma.has(id)) added.push({ nodeId: id, name: c.name, track: c.track, startSeconds: c.startSeconds });
          for (const [id, c] of ma) if (!mb.has(id)) removed.push({ nodeId: id, name: c.name, track: c.track, startSeconds: c.startSeconds });
          for (const [id, a] of ma) {
            const b = mb.get(id);
            if (!b) continue;
            const ch: Record<string, { a: any; b: any }> = {};
            for (const f of ["startSeconds", "durationSeconds", "trackIndex", "trackType", "effectCount", "name"]) {
              if (a[f] !== b[f]) ch[f] = { a: a[f], b: b[f] };
            }
            if (Object.keys(ch).length) changed.push({ nodeId: id, name: b.name ?? a.name, changes: ch });
          }
          // marker diff (by type + rounded start + name)
          const mkey = (m: any) => `${m.type}|${Math.round((m.startSeconds || 0) * 100) / 100}|${m.name || ""}`;
          const sa = new Set((A.markers || []).map(mkey));
          const sb = new Set((B.markers || []).map(mkey));
          const markersAdded = (B.markers || []).filter((m: any) => !sa.has(mkey(m)));
          const markersRemoved = (A.markers || []).filter((m: any) => !sb.has(mkey(m)));
          const result = {
            success: true,
            data: {
              sequenceA: A.sequence?.name, sequenceB: B.sequence?.name,
              // fingerprint can be an object ({seqId, clipCount, fingerprint:"hash"}) or a string —
              // compare by serialized value, not reference (JSON.parse yields fresh objects).
              fingerprintChanged: JSON.stringify(A.fingerprint ?? null) !== JSON.stringify(B.fingerprint ?? null),
              fingerprintA: A.fingerprint, fingerprintB: B.fingerprint,
              summary: {
                clipsAdded: added.length, clipsRemoved: removed.length, clipsChanged: changed.length,
                clipCountA: (A.clips || []).length, clipCountB: (B.clips || []).length,
                durationDeltaSeconds: Math.round(((B.sequence?.durationSeconds || 0) - (A.sequence?.durationSeconds || 0)) * 1000) / 1000,
                markersAdded: markersAdded.length, markersRemoved: markersRemoved.length,
                identical: added.length === 0 && removed.length === 0 && changed.length === 0 && markersAdded.length === 0 && markersRemoved.length === 0,
              },
              added, removed, changed,
              markersAdded: markersAdded.slice(0, 50), markersRemoved: markersRemoved.slice(0, 50),
            },
          };
          return result;
        } catch (e) {
          return { success: false, error: (e as Error).message };
        }
      },
    },
  };
}
