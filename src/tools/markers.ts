import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getMarkerTools(bridgeOptions: BridgeOptions) {
  return {
    add_marker: {
      description: "Add a marker to the active sequence or a clip",
      parameters: {
        type: "object" as const,
        properties: {
          time_seconds: {
            type: "number",
            description: "Time position in seconds for the marker",
          },
          name: {
            type: "string",
            description: "Name/label for the marker",
          },
          comments: {
            type: "string",
            description: "Comments for the marker",
          },
          color: {
            type: "number",
            description: "Marker color index (0=Green, 1=Red, 2=Purple, 3=Orange, 4=Yellow, 5=White, 6=Blue, 7=Cyan)",
          },
          duration_seconds: {
            type: "number",
            description: "Duration of the marker in seconds (0 for point marker)",
          },
          node_id: {
            type: "string",
            description: "Optional clip node ID to add marker to clip instead of sequence",
          },
        },
        required: ["time_seconds"],
      },
      handler: async (args: {
        time_seconds: number;
        name?: string;
        comments?: string;
        color?: number;
        duration_seconds?: number;
        node_id?: string;
      }) => {
        // Bug #42 / #43: 25.4 expects time as Number (seconds), and clip-level markers
        // require getMarkers() rather than .markers property in some builds. Probe both.
        const markerTarget = args.node_id
          ? `var clipResult = __findClip("${escapeForExtendScript(args.node_id)}");
             if (!clipResult) return __error("Clip not found");
             // 25.4: clip.markers may be undefined; try clip.getMarkers() first.
             var markers = null;
             if (typeof clipResult.clip.getMarkers === "function") {
               try { markers = clipResult.clip.getMarkers(); } catch(eGM) {}
             }
             if (!markers) markers = clipResult.clip.markers;
             if (!markers) {
               return __result({
                 added: false,
                 available: false,
                 note: "Clip-level markers API unavailable in 25.4 — clip.getMarkers and clip.markers both undefined."
               });
             }`
          : `var seq = app.project.activeSequence;
             if (!seq) return __error("No active sequence");
             var markers = seq.markers;`;

        const script = buildToolScript(`
          ${markerTarget}

          // 25.4: createMarker takes Number (seconds), not ticks.
          var marker = null;
          try {
            marker = markers.createMarker(${args.time_seconds});
          } catch(e1) {
            // Older builds: try ticks-as-number
            try {
              marker = markers.createMarker(parseFloat(__secondsToTicks(${args.time_seconds}).toString()));
            } catch(e2) {
              return __error("createMarker failed: " + e1.toString() + " / fallback: " + e2.toString());
            }
          }
          if (!marker) return __error("createMarker returned null");

          try { ${args.name ? `marker.name = "${escapeForExtendScript(args.name)}";` : "/* no name */"} } catch(e) {}
          try { ${args.comments ? `marker.comments = "${escapeForExtendScript(args.comments)}";` : "/* no comments */"} } catch(e) {}
          try { ${args.color !== undefined ? `marker.setColorByIndex(${args.color});` : "/* no color */"} } catch(e) {}
          ${args.duration_seconds
            ? `try {
                 // marker.end expects same type as createMarker accepts (seconds).
                 marker.end = ${args.time_seconds + args.duration_seconds};
               } catch(eDur) {
                 try { marker.end = __secondsToTicks(${args.time_seconds + args.duration_seconds}).toString(); } catch(eDur2) {}
               }`
            : ""}

          return __result({
            added: true,
            timeSeconds: ${args.time_seconds},
            name: marker.name,
            comments: marker.comments
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    add_markers_from_beat_list: {
      description:
        "Editor-feedback wrapper (P1 #7 from docs/plans/archive/editor-feedback-2026-05.md): batch-create sequence markers from a list of timestamps. Pairs with `cut_to_markers` to implement editor ĐỨC's cut-to-beat workflow — typically the timestamps come from an external beat-detection step (ffmpeg onset / librosa / Audition) and this tool rails them onto the timeline so the cut step can razor every track at each marker. " +
        "Single atomic ExtendScript: loops `timestamps`, calls `seq.markers.createMarker(time)` for each, names them `${name_prefix} N` (1-based), sets the same color and optional comments on all. Non-finite or negative timestamps go to `errors[]` and don't abort the batch. Premiere has no native 'beat' marker type — these are standard Comment markers; semantic tagging lives in name + comments. Sequence-level only (clip-level marker batching is a separate workflow).",
      parameters: {
        type: "object" as const,
        properties: {
          timestamps: {
            type: "array",
            items: { type: "number" },
            description: "Marker times in seconds (sequence-relative). Typically beat onsets from external detection.",
          },
          name_prefix: {
            type: "string",
            description: "Each marker is named `${name_prefix} N` where N is 1-based index (default 'beat'). Set '' to leave names blank.",
          },
          color: {
            type: "number",
            description: "Marker color index 0-7 (0=Green, 1=Red, 2=Purple, 3=Orange, 4=Yellow, 5=White, 6=Blue, 7=Cyan). Default 6=Blue.",
          },
          comments: {
            type: "string",
            description: "Comments string applied to every marker (default empty). Use to tag e.g. 'beat onset 120bpm'.",
          },
        },
        required: ["timestamps"],
      },
      handler: async (args: {
        timestamps: number[];
        name_prefix?: string;
        color?: number;
        comments?: string;
      }) => {
        const namePrefix = args.name_prefix ?? "beat";
        const color = args.color ?? 6;
        const comments = args.comments ?? "";
        const timestampsLiteral = JSON.stringify(args.timestamps ?? []);

        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          var markers = seq.markers;
          if (!markers) return __error("Sequence has no markers collection");

          var ts = ${timestampsLiteral};
          if (!ts || !ts.length) return __error("timestamps array is empty");

          var prefix = "${escapeForExtendScript(namePrefix)}";
          var colorIdx = ${color};
          var sharedComments = "${escapeForExtendScript(comments)}";

          var added = 0;
          var errors = [];
          for (var i = 0; i < ts.length; i++) {
            var t = ts[i];
            if (typeof t !== "number" || !isFinite(t) || t < 0) {
              errors.push({ index: i, time: t, error: "invalid timestamp (must be finite non-negative number)" });
              continue;
            }
            var marker = null;
            try {
              marker = markers.createMarker(t);
            } catch(eM1) {
              try {
                marker = markers.createMarker(parseFloat(__secondsToTicks(t).toString()));
              } catch(eM2) {
                errors.push({ index: i, time: t, error: "createMarker failed: " + eM1.toString() });
                continue;
              }
            }
            if (!marker) {
              errors.push({ index: i, time: t, error: "createMarker returned null" });
              continue;
            }
            try { if (prefix !== "") marker.name = prefix + " " + (i + 1); } catch(eN) {}
            try { if (sharedComments !== "") marker.comments = sharedComments; } catch(eC) {}
            try { marker.setColorByIndex(colorIdx); } catch(eCol) {}
            added++;
          }

          return __result({
            added: added,
            requested: ts.length,
            errors: errors,
            namePrefix: prefix,
            color: colorIdx
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    delete_marker: {
      description:
        "Delete a marker at a specific time position. " +
        "Bug #137 family (v1.2.37): now read-back verifies the marker at the target tick is actually gone (previously trusted any non-throw deleteMarker). Surfaces `persistedToDisk` + optional `auto_save`. When `node_id` is passed, uses __findClipForMutation to refuse cross-seq writes.",
      parameters: {
        type: "object" as const,
        properties: {
          time_seconds: {
            type: "number",
            description: "Time position of the marker to delete",
          },
          node_id: {
            type: "string",
            description: "Optional clip node ID (deletes from sequence if omitted)",
          },
          auto_save: {
            type: "boolean",
            description: "If true, call app.project.save() after delete. Default false.",
          },
        },
        required: ["time_seconds"],
      },
      handler: async (args: { time_seconds: number; node_id?: string; auto_save?: boolean }) => {
        const autoSave = args.auto_save === true;
        const markerTarget = args.node_id
          ? `// Bug #136 cross-seq guard.
             var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
             if (!__fc.ok) return __fc.error;
             var clipResult = __fc.result;
             var markers = clipResult.clip.markers;`
          : `var seq = app.project.activeSequence;
             if (!seq) return __error("No active sequence");
             var markers = seq.markers;`;

        const script = buildToolScript(`
          ${markerTarget}

          var targetTicks = __secondsToTicks(${args.time_seconds});
          var marker = markers.getFirstMarker();
          var deleted = false;

          while (marker) {
            var markerTicks = parseFloat(marker.start.ticks);
            if (Math.abs(markerTicks - targetTicks) < TICKS_PER_SECOND * 0.01) {
              markers.deleteMarker(marker);
              deleted = true;
              break;
            }
            marker = markers.getNextMarker(marker);
          }

          if (!deleted) return __error("No marker found at " + ${args.time_seconds} + "s");

          // Read-back: confirm no marker remains at targetTicks.
          var stillPresent = false;
          var m2 = markers.getFirstMarker();
          while (m2) {
            if (Math.abs(parseFloat(m2.start.ticks) - targetTicks) < TICKS_PER_SECOND * 0.01) {
              stillPresent = true; break;
            }
            m2 = markers.getNextMarker(m2);
          }
          if (stillPresent) {
            return __error({ reason: "delete_marker: read-back failed — marker still present at target tick", timeSeconds: ${args.time_seconds} });
          }

          return __finalizeDestructive({ deleted: true, timeSeconds: ${args.time_seconds} }, ${autoSave ? "true" : "false"});
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    update_marker: {
      description: "Update an existing marker's properties",
      parameters: {
        type: "object" as const,
        properties: {
          time_seconds: {
            type: "number",
            description: "Time position of the marker to update",
          },
          name: { type: "string", description: "New name" },
          comments: { type: "string", description: "New comments" },
          color: { type: "number", description: "New color index" },
        },
        required: ["time_seconds"],
      },
      handler: async (args: { time_seconds: number; name?: string; comments?: string; color?: number }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          
          var targetTicks = __secondsToTicks(${args.time_seconds});
          var marker = seq.markers.getFirstMarker();
          var found = false;
          
          while (marker) {
            var markerTicks = parseFloat(marker.start.ticks);
            if (Math.abs(markerTicks - targetTicks) < TICKS_PER_SECOND * 0.01) {
              ${args.name ? `marker.name = "${escapeForExtendScript(args.name)}";` : ""}
              ${args.comments ? `marker.comments = "${escapeForExtendScript(args.comments)}";` : ""}
              ${args.color !== undefined ? `marker.setColorByIndex(${args.color});` : ""}
              found = true;
              break;
            }
            marker = seq.markers.getNextMarker(marker);
          }
          
          if (!found) return __error("No marker found at " + ${args.time_seconds} + "s");
          return __result({ updated: true, timeSeconds: ${args.time_seconds} });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    list_markers: {
      description: "List all markers on the active sequence or a specific clip",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Optional clip node ID to list clip markers instead of sequence markers",
          },
        },
      },
      handler: async (args: { node_id?: string }) => {
        const markerTarget = args.node_id
          ? `var clipResult = __findClip("${escapeForExtendScript(args.node_id)}");
             if (!clipResult) return __error("Clip not found");
             var markers = clipResult.clip.markers;`
          : `var seq = app.project.activeSequence;
             if (!seq) return __error("No active sequence");
             var markers = seq.markers;`;

        const script = buildToolScript(`
          ${markerTarget}
          
          var list = [];
          var marker = markers.getFirstMarker();
          while (marker) {
            list.push({
              name: marker.name,
              comments: marker.comments,
              startSeconds: __ticksToSeconds(marker.start.ticks),
              endSeconds: __ticksToSeconds(marker.end.ticks),
              type: marker.type
            });
            marker = markers.getNextMarker(marker);
          }
          
          return __result(list);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    clear_all_markers: {
      description:
        "Remove all markers from the active sequence. " +
        "Bug #137 family (v1.2.37): now read-back verifies the marker list is empty after the loop (previously trusted the counter). Surfaces `persistedToDisk` + optional `auto_save`.",
      parameters: {
        type: "object" as const,
        properties: {
          auto_save: {
            type: "boolean",
            description: "If true, call app.project.save() after clearing. Default false.",
          },
        },
      },
      handler: async (args: { auto_save?: boolean }) => {
        const autoSave = args.auto_save === true;
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var markers = seq.markers;
          var marker = markers.getFirstMarker();
          var count = 0;
          while (marker) {
            var next = markers.getNextMarker(marker);
            markers.deleteMarker(marker);
            count++;
            marker = next;
          }

          // Read-back: confirm zero markers remain.
          var remaining = 0;
          var m2 = markers.getFirstMarker();
          while (m2) { remaining++; m2 = markers.getNextMarker(m2); }
          if (remaining > 0) {
            return __error({ reason: "clear_all_markers: read-back failed — markers still present", attempted: count, remaining: remaining });
          }

          return __finalizeDestructive({ removed: count, remaining: 0 }, ${autoSave ? "true" : "false"});
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    // ---- WS-3 (v1.2.91): marker <-> CSV interchange + chapter generation ----

    export_markers_as_csv: {
      description: "Export a sequence's markers to a CSV file (RFC-4180 quoted): index, name, type, startSeconds, endSeconds, startTimecode, durationSeconds, comments. Read-only. Defaults to the active sequence. Round-trips with import_markers_from_csv.",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: { type: "string", description: "Sequence name or ID. Default: active sequence." },
          output_path: { type: "string", description: "Absolute path for the output CSV (e.g. /tmp/markers.csv)." },
        },
        required: ["output_path"],
      },
      handler: async (args: { sequence_id?: string; output_path: string }) => {
        const seqLookup = args.sequence_id
          ? `var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}"); if (!seq) return __error("Sequence not found: ${escapeForExtendScript(args.sequence_id)}");`
          : `var seq = app.project.activeSequence; if (!seq) return __error("No active sequence");`;
        const script = buildToolScript(`
          ${seqLookup}
          var __NL = String.fromCharCode(10);
          function __csv(v){ if(v===null||v===undefined)return ""; var s=String(v); if(s.indexOf(",")>=0||s.indexOf("\\"")>=0||s.indexOf("\\n")>=0||s.indexOf("\\r")>=0)return "\\""+s.replace(/"/g,"\\"\\"")+"\\""; return s; }
          function __round(n,dp){ var f=Math.pow(10,dp||3); return Math.round(n*f)/f; }
          var fps = __getSequenceFps(seq);
          var rows = ["index,name,type,startSeconds,endSeconds,startTimecode,durationSeconds,comments"];
          var marker = seq.markers.getFirstMarker();
          var n = 0;
          while (marker) {
            var startSec=0, endSec=0, stc="";
            try { startSec = __ticksToSeconds(marker.start.ticks); } catch(e) {}
            try { endSec = marker.end ? __ticksToSeconds(marker.end.ticks) : startSec; } catch(e) { endSec = startSec; }
            try { stc = __ticksToTimecode(marker.start.ticks, fps); } catch(e) {}
            var nm="", ty="", cm="";
            try { nm = marker.name; } catch(e) {}
            try { ty = marker.type; } catch(e) {}
            try { cm = marker.comments; } catch(e) {}
            rows.push([__csv(n), __csv(nm), __csv(ty), __csv(__round(startSec,3)), __csv(__round(endSec,3)), __csv(stc), __csv(__round(endSec-startSec,3)), __csv(cm)].join(","));
            n++;
            marker = seq.markers.getNextMarker(marker);
          }
          var content = rows.join(__NL);
          var f = new File("${escapeForExtendScript(args.output_path)}");
          f.encoding = "UTF-8"; f.lineFeed = "Unix";
          if (!f.open("w")) return __result({ failed: true, tool: "export_markers_as_csv", error: "cannot open for write: ${escapeForExtendScript(args.output_path)}" });
          try { f.write(content); } catch(eW) { try { f.close(); } catch(eC) {} return __result({ failed: true, tool: "export_markers_as_csv", error: "write threw: " + eW.toString() }); }
          f.close();
          if (!f.exists) return __result({ failed: true, tool: "export_markers_as_csv", error: "file not on disk after write" });
          return __result({ written: true, outputPath: "${escapeForExtendScript(args.output_path)}", markerCount: n, byteLength: f.length, charLength: content.length });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    import_markers_from_csv: {
      description: "Import markers into a sequence from a CSV file (the format export_markers_as_csv writes; an `index`/`startTimecode` column is ignored). Required column: startSeconds. Optional: name, type (Comment/Chapter/WebLink), endSeconds, comments. RFC-4180 quoted fields are parsed. MUTATES — test on a SANDBOX. Read-back verifies the marker count grew by the rows imported.",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: { type: "string", description: "Sequence name or ID. Default: active sequence." },
          input_path: { type: "string", description: "Absolute path of the CSV to read." },
          clear_existing: { type: "boolean", description: "Delete all existing markers before importing. Default false (append)." },
          auto_save: { type: "boolean", description: "Save the project after import so it persists across restart. Default false." },
        },
        required: ["input_path"],
      },
      handler: async (args: { sequence_id?: string; input_path: string; clear_existing?: boolean; auto_save?: boolean }) => {
        const seqLookup = args.sequence_id
          ? `var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}"); if (!seq) return __error("Sequence not found: ${escapeForExtendScript(args.sequence_id)}");`
          : `var seq = app.project.activeSequence; if (!seq) return __error("No active sequence");`;
        const clear = args.clear_existing === true ? "true" : "false";
        const autoSave = args.auto_save === true ? "true" : "false";
        const script = buildToolScript(`
          ${seqLookup}
          var __clear = ${clear};
          function __lc(s){ return String(s==null?"":s).toLowerCase(); }
          function __parseCsvLine(line){ var out=[]; var cur=""; var inQ=false; for(var i=0;i<line.length;i++){ var ch=line.charAt(i); if(inQ){ if(ch==='"'){ if(i+1<line.length && line.charAt(i+1)==='"'){ cur+='"'; i++; } else { inQ=false; } } else { cur+=ch; } } else { if(ch===','){ out.push(cur); cur=""; } else if(ch==='"'){ inQ=true; } else { cur+=ch; } } } out.push(cur); return out; }
          var f = new File("${escapeForExtendScript(args.input_path)}");
          f.encoding = "UTF-8";
          if (!f.exists) return __error("CSV not found: ${escapeForExtendScript(args.input_path)}");
          if (!f.open("r")) return __error("cannot open CSV for read: ${escapeForExtendScript(args.input_path)}");
          var raw = f.read(); f.close();
          var allLines = raw.split(/\\r\\n|\\r|\\n/);
          var lines = [];
          for (var li=0; li<allLines.length; li++) { if (allLines[li] !== "" ) lines.push(allLines[li]); }
          if (lines.length < 2) return __error("CSV has no data rows (need a header + >=1 row)");
          var header = __parseCsvLine(lines[0]);
          var col = {};
          for (var h=0; h<header.length; h++) { col[__lc(header[h])] = h; }
          if (col["startseconds"] === undefined) return __error("CSV missing required column 'startSeconds'. Header was: " + lines[0]);
          var before = seq.markers.numMarkers;
          if (__clear) { var dm = seq.markers.getFirstMarker(); while (dm) { var nx = seq.markers.getNextMarker(dm); seq.markers.deleteMarker(dm); dm = nx; } }
          var created = 0; var errors = [];
          for (var r=1; r<lines.length; r++) {
            var cells = __parseCsvLine(lines[r]);
            var startSec = parseFloat(cells[col["startseconds"]]);
            if (!isFinite(startSec)) { errors.push({ row: r, reason: "bad startSeconds: " + cells[col["startseconds"]] }); continue; }
            var marker = null;
            try { marker = seq.markers.createMarker(startSec); } catch(e1) { try { marker = seq.markers.createMarker(parseFloat(__secondsToTicks(startSec).toString())); } catch(e2) { errors.push({ row: r, reason: "createMarker failed: " + e1.toString() }); continue; } }
            if (!marker) { errors.push({ row: r, reason: "createMarker returned null" }); continue; }
            try { if (col["name"] !== undefined && cells[col["name"]] !== "") marker.name = cells[col["name"]]; } catch(e) {}
            try { if (col["comments"] !== undefined && cells[col["comments"]] !== "") marker.comments = cells[col["comments"]]; } catch(e) {}
            try { if (col["endseconds"] !== undefined) { var endSec = parseFloat(cells[col["endseconds"]]); if (isFinite(endSec) && endSec > startSec) marker.end = endSec; } } catch(e) {}
            try { if (col["type"] !== undefined) { var ty = __lc(cells[col["type"]]); if (ty === "chapter" && typeof marker.setTypeAsChapter === "function") marker.setTypeAsChapter(); else if (ty === "weblink" && typeof marker.setTypeAsWebLink === "function") { var url = (col["comments"] !== undefined) ? cells[col["comments"]] : ""; marker.setTypeAsWebLink(url, ""); } } } catch(e) {}
            created++;
          }
          var after = seq.markers.numMarkers;
          var expected = __clear ? created : (before + created);
          var verified = (after === expected);
          return __finalizeDestructive({ imported: created, verified: verified, markerCountBefore: before, markerCountAfter: after, cleared: __clear, errorCount: errors.length, errors: errors.slice(0, 10) }, ${autoSave});
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    generate_chapters_from_markers: {
      description: "Convert a sequence's markers into Chapter markers (for YouTube/DVD chapters) via marker.setTypeAsChapter(). By default only converts Comment markers; set all_types:true to convert every marker. MUTATES — test on a SANDBOX. Read-back verifies each target became type 'Chapter'.",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: { type: "string", description: "Sequence name or ID. Default: active sequence." },
          all_types: { type: "boolean", description: "Convert ALL markers (not just Comment markers). Default false." },
          auto_save: { type: "boolean", description: "Save the project after conversion. Default false." },
        },
      },
      handler: async (args: { sequence_id?: string; all_types?: boolean; auto_save?: boolean }) => {
        const seqLookup = args.sequence_id
          ? `var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}"); if (!seq) return __error("Sequence not found: ${escapeForExtendScript(args.sequence_id)}");`
          : `var seq = app.project.activeSequence; if (!seq) return __error("No active sequence");`;
        const allTypes = args.all_types === true ? "true" : "false";
        const autoSave = args.auto_save === true ? "true" : "false";
        const script = buildToolScript(`
          ${seqLookup}
          var __all = ${allTypes};
          var converted = 0, skipped = 0, failed = 0;
          var marker = seq.markers.getFirstMarker();
          while (marker) {
            var t = ""; try { t = marker.type; } catch(e) {}
            if (__all || t === "Comment") {
              if (typeof marker.setTypeAsChapter === "function") {
                try { marker.setTypeAsChapter(); converted++; } catch(e) { failed++; }
              } else { failed++; }
            } else { skipped++; }
            marker = seq.markers.getNextMarker(marker);
          }
          // Read-back: count Chapter markers now present.
          var chapterCount = 0, total = 0;
          var m2 = seq.markers.getFirstMarker();
          while (m2) { total++; var tt=""; try { tt = m2.type; } catch(e) {} if (tt === "Chapter") chapterCount++; m2 = seq.markers.getNextMarker(m2); }
          var verified = (chapterCount >= converted) && (converted > 0 || total === skipped);
          return __finalizeDestructive({ converted: converted, skipped: skipped, failed: failed, chapterCount: chapterCount, totalMarkers: total, verified: verified }, ${autoSave});
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
  };
}
