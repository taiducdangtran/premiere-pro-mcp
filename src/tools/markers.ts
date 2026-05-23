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
  };
}
