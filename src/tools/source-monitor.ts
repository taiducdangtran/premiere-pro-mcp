import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getSourceMonitorTools(bridgeOptions: BridgeOptions) {
  return {
    open_in_source: {
      description: "Open a project item in the Source Monitor for preview and trimming.",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item to open",
          },
        },
        required: ["item_id"],
      },
      handler: async (args: { item_id: string }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Project item not found");
          app.sourceMonitor.openProjectItem(item);
          return __result({ opened: true, item: item.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    close_source_monitor: {
      description: "Close the clip currently open in the Source Monitor.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          app.sourceMonitor.closeClip();
          return __result({ closed: true });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    close_all_source_clips: {
      description: "Close all clips in the Source Monitor.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          app.sourceMonitor.closeAllClips();
          return __result({ closed: true });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_source_in_out: {
      description: "Set in and/or out points on the clip currently open in the Source Monitor.",
      parameters: {
        type: "object" as const,
        properties: {
          in_seconds: {
            type: "number",
            description: "In point in seconds (optional)",
          },
          out_seconds: {
            type: "number",
            description: "Out point in seconds (optional)",
          },
        },
      },
      handler: async (args: { in_seconds?: number; out_seconds?: number }) => {
        const script = buildToolScript(`
          var item = app.sourceMonitor.getProjectItem();
          if (!item) return __error("No clip open in Source Monitor");

          ${args.in_seconds !== undefined ? `
          var inTime = new Time();
          inTime.seconds = ${args.in_seconds};
          item.setInPoint(inTime.ticks, 4);
          ` : ""}

          ${args.out_seconds !== undefined ? `
          var outTime = new Time();
          outTime.seconds = ${args.out_seconds};
          item.setOutPoint(outTime.ticks, 4);
          ` : ""}

          return __result({
            item: item.name,
            inSet: ${args.in_seconds !== undefined},
            outSet: ${args.out_seconds !== undefined}
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    insert_from_source: {
      description: "Insert the clip from the Source Monitor at the playhead position (insert edit — shifts existing clips). " +
        "IMPORTANT: video_track_index is REQUIRED. Premiere compositing: V1 (index 0) = bottom/background, higher = foreground. " +
        "Call get_active_sequence to confirm track layout before specifying.",
      parameters: {
        type: "object" as const,
        properties: {
          video_track_index: {
            type: "number",
            description: "Target video track index (0-based, REQUIRED). 0=V1 bottom/background — clips on V1 are hidden behind higher tracks.",
          },
          audio_track_index: {
            type: "number",
            description: "Target audio track index (0-based, defaults to same as video_track_index). Pass -1 to skip audio.",
          },
        },
        required: ["video_track_index"],
      },
      handler: async (args: { video_track_index: number; audio_track_index?: number }) => {
        const vTrack = args.video_track_index;
        const aTrack = args.audio_track_index ?? vTrack;
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var __nVTsm = seq.videoTracks.numTracks;
          if (${vTrack} >= __nVTsm) return __error(
            "video_track_index " + ${vTrack} + " would auto-create a new track " +
            "(sequence has " + __nVTsm + " video tracks, valid: 0.." + (__nVTsm - 1) + "). " +
            "Call get_active_sequence to see the current track layout."
          );

          var item = app.sourceMonitor.getProjectItem();
          if (!item) return __error("No clip open in Source Monitor");

          var pos = seq.getPlayerPosition().ticks;
          seq.insertClip(item, pos, ${vTrack}, ${aTrack});

          return __result({ inserted: true, item: item.name, atSeconds: __ticksToSeconds(pos) });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    overwrite_from_source: {
      description: "Overwrite the clip from the Source Monitor at the playhead position (overwrite edit — replaces existing clips). " +
        "IMPORTANT: video_track_index is REQUIRED. Premiere compositing: V1 (index 0) = bottom/background, higher = foreground. " +
        "Call get_active_sequence to confirm track layout before specifying.",
      parameters: {
        type: "object" as const,
        properties: {
          video_track_index: {
            type: "number",
            description: "Target video track index (0-based, REQUIRED). 0=V1 bottom/background — clips on V1 are hidden behind higher tracks.",
          },
          audio_track_index: {
            type: "number",
            description: "Target audio track index (0-based, defaults to same as video_track_index). Pass -1 to skip audio.",
          },
        },
        required: ["video_track_index"],
      },
      handler: async (args: { video_track_index: number; audio_track_index?: number }) => {
        const vTrack = args.video_track_index;
        const aTrack = args.audio_track_index ?? vTrack;
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var __nVTsmow = seq.videoTracks.numTracks;
          if (${vTrack} >= __nVTsmow) return __error(
            "video_track_index " + ${vTrack} + " would auto-create a new track " +
            "(sequence has " + __nVTsmow + " video tracks, valid: 0.." + (__nVTsmow - 1) + "). " +
            "Call get_active_sequence to see the current track layout."
          );

          var item = app.sourceMonitor.getProjectItem();
          if (!item) return __error("No clip open in Source Monitor");

          var pos = seq.getPlayerPosition().ticks;
          seq.overwriteClip(item, pos, ${vTrack}, ${aTrack});

          return __result({ overwritten: true, item: item.name, atSeconds: __ticksToSeconds(pos) });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_source_monitor_info: {
      description: "Get information about the clip currently loaded in the Source Monitor.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var item = app.sourceMonitor.getProjectItem();
          if (!item) return __result({ loaded: false });

          var info = {
            loaded: true,
            nodeId: item.nodeId,
            name: item.name
          };
          try { info.mediaPath = item.getMediaPath(); } catch(e) {}
          try { info.inPoint = __ticksToSeconds(item.getInPoint().ticks); } catch(e) {}
          try { info.outPoint = __ticksToSeconds(item.getOutPoint().ticks); } catch(e) {}

          return __result(info);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
  };
}
