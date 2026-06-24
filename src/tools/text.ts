import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getTextTools(bridgeOptions: BridgeOptions) {
  return {
    add_text_overlay: {
      description:
        "Add a text overlay (title graphic) to the active sequence. NOTE: Adobe removed the legacy Title Designer in Premiere 2024+ and provides NO direct DOM API to create a text graphic (confirmed by Adobe community manager Bruce Bullis). The only programmatic path is via Motion Graphics Templates (.mogrt). This tool probes for hypothetical title APIs and, if none exist, returns clear instructions to use the MOGRT workflow: `import_mogrt` (or `import_mogrt_from_library`) + `set_mogrt_property` to edit the text. Use `add_caption` if you actually want subtitles instead.",
      parameters: {
        type: "object" as const,
        properties: {
          text: {
            type: "string",
            description: "Text content to display",
          },
          track_index: {
            type: "number",
            description: "Video track index to place the text on (default: topmost track)",
          },
          start_seconds: {
            type: "number",
            description: "Start time in seconds (default: 0)",
          },
          duration_seconds: {
            type: "number",
            description: "Duration in seconds (default: 5)",
          },
          font_size: {
            type: "number",
            description: "Font size (default: 60)",
          },
        },
        required: ["text"],
      },
      handler: async (args: {
        text: string;
        track_index?: number;
        start_seconds?: number;
        duration_seconds?: number;
        font_size?: number;
      }) => {
        const startSeconds = args.start_seconds ?? 0;
        const durationSeconds = args.duration_seconds ?? 5;

        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var trackIndex = ${args.track_index !== undefined ? args.track_index : "seq.videoTracks.numTracks - 1"};
          var textContent = "${escapeForExtendScript(args.text)}";
          var w = seq.frameSizeHorizontal;
          var h = seq.frameSizeVertical;
          var attempts = [];

          // Probe hypothetical DOM-level title creation paths. None are documented for
          // Premiere 25.4 — but if Adobe quietly adds one in a future point release, we
          // pick it up automatically. We do NOT call qe.project.newTitle: same trap as
          // qe.project.newColorMatte (Bug #37) — would open Title Designer modal.
          try {
            if (typeof app.project.createSupportItem === "function") {
              var item1 = app.project.createSupportItem("title", textContent);
              if (item1) {
                var startTicks = __secondsToTicks(${startSeconds}).toString();
                seq.overwriteClip(item1, startTicks, trackIndex, -1);
                // Bug #138 family (v1.2.37): surface newItemNodeId.
                return __result({ added: true, method: "dom:createSupportItem", text: textContent, newItemNodeId: item1.nodeId, newItemName: item1.name });
              }
            } else {
              attempts.push("project.createSupportItem: not available");
            }
          } catch(e1) { attempts.push("project.createSupportItem: " + e1.toString()); }

          try {
            var root = app.project.rootItem;
            if (root && typeof root.createTitle === "function") {
              var item2 = root.createTitle(textContent, w, h);
              if (item2) {
                var startTicks2 = __secondsToTicks(${startSeconds}).toString();
                seq.overwriteClip(item2, startTicks2, trackIndex, -1);
                return __result({ added: true, method: "dom:rootItem.createTitle", text: textContent, newItemNodeId: item2.nodeId, newItemName: item2.name });
              }
            } else {
              attempts.push("rootItem.createTitle: not available");
            }
          } catch(e2) { attempts.push("rootItem.createTitle: " + e2.toString()); }

          // No working DOM path. Refuse to invoke qe.project.newTitle (would spawn
          // Legacy Title Designer dialog and block bridge — same trap as #37).
          // Previous v1.2.1 implementation called createCaptionTrack which created a
          // subtitle track (wrong feature entirely) — that has been removed.
          return __error(
            "add_text_overlay: Adobe removed the legacy Title Designer in Premiere 2024+ " +
            "and provides no DOM API to create a text graphic. " +
            "Workarounds: " +
            "(1) Author a text .mogrt in After Effects, then use import_mogrt(mogrt_path, ...) " +
            "+ set_mogrt_property(track_index, clip_index, 'Source Text', '" + textContent + "'); " +
            "(2) import_mogrt_from_library(mogrt_name, ...) if you have a text MOGRT in your " +
            "Adobe Library; " +
            "(3) add_caption(...) if you wanted subtitles, not a text overlay graphic; " +
            "(4) create the title manually in Premiere then continue automating. " +
            "Probe results: " + attempts.join("; ")
          );
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    import_mogrt: {
      description: "Import a Motion Graphics Template (.mogrt) file and add it to the timeline",
      parameters: {
        type: "object" as const,
        properties: {
          mogrt_path: {
            type: "string",
            description: "Full path to the .mogrt file",
          },
          track_index: {
            type: "number",
            description: "Video track index (default: 0)",
          },
          start_seconds: {
            type: "number",
            description: "Start time in seconds (default: 0)",
          },
          duration_seconds: {
            type: "number",
            description: "Duration in seconds (default: 5)",
          },
        },
        required: ["mogrt_path"],
      },
      handler: async (args: {
        mogrt_path: string;
        track_index?: number;
        start_seconds?: number;
        duration_seconds?: number;
      }) => {
        const trackIndex = args.track_index ?? 0;
        const startSeconds = args.start_seconds ?? 0;
        const durationSeconds = args.duration_seconds ?? 5;

        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var mogrtPath = "${escapeForExtendScript(args.mogrt_path)}";
          var startTicks = __secondsToTicks(${startSeconds}).toString();
          var durationTicks = __secondsToTicks(${durationSeconds}).toString();

          // Bug #138 family (v1.2.37): snapshot track clip nodeIds before import
          // so we can identify the newly-added MOGRT clip and surface its nodeId.
          var track = seq.videoTracks[${trackIndex}];
          var beforeIds = {};
          if (track) {
            for (var bi = 0; bi < track.clips.numItems; bi++) {
              beforeIds[track.clips[bi].nodeId] = true;
            }
          }

          var success = seq.importMGT(
            mogrtPath,
            startTicks,
            ${trackIndex},
            ${trackIndex}  // audio track index
          );

          if (!success) return __error("Failed to import MOGRT");

          var newItemNodeId = null;
          var newItemName = null;
          if (track) {
            for (var ai = 0; ai < track.clips.numItems; ai++) {
              var c = track.clips[ai];
              if (!beforeIds[c.nodeId]) {
                newItemNodeId = c.nodeId;
                newItemName = c.name;
                break;
              }
            }
          }

          return __result({
            imported: true,
            mogrtPath: mogrtPath,
            trackIndex: ${trackIndex},
            startSeconds: ${startSeconds},
            durationSeconds: ${durationSeconds},
            newItemNodeId: newItemNodeId,
            newItemName: newItemName
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    import_mogrt_from_library: {
      description:
        "Import a MOGRT from an Adobe Creative Cloud Library by name. " +
        "Bug #66 v3 (v1.2.12): correct signature confirmed via Adobe ExtendScript docs — " +
        "`seq.importMGTFromLibrary(libraryName, mgtName, time, vidTrackOffset, audTrackOffset)`. " +
        "Sweep #6 graceful-disable was based on a probe of `app.project.importMGTFromLibrary` (which is undefined), but the method actually lives on the Sequence object. Tool now calls the correct path.",
      parameters: {
        type: "object" as const,
        properties: {
          mogrt_name: {
            type: "string",
            description: "Name of the MOGRT template inside the library",
          },
          library_name: {
            type: "string",
            description: "Name of the Adobe Creative Cloud library containing the MOGRT (required).",
          },
          track_index: {
            type: "number",
            description: "Video track index (default: 0)",
          },
          audio_track_index: {
            type: "number",
            description: "Audio track index (default: same as track_index)",
          },
          start_seconds: {
            type: "number",
            description: "Start time in seconds (default: 0)",
          },
        },
        required: ["mogrt_name", "library_name"],
      },
      handler: async (args: {
        mogrt_name: string;
        library_name: string;
        track_index?: number;
        audio_track_index?: number;
        start_seconds?: number;
      }) => {
        const vTrack = args.track_index ?? 0;
        const aTrack = args.audio_track_index ?? vTrack;
        const startSeconds = args.start_seconds ?? 0;
        const script = buildToolScript(`
          __probeState = { tool: "import_mogrt_from_library" };

          var seq = app.project.activeSequence;
          if (!seq) return __error({ reason: "No active sequence", _probe: __probeState });

          __probeState["seq.importMGTFromLibrary"] = typeof seq.importMGTFromLibrary;
          if (typeof seq.importMGTFromLibrary !== "function") {
            return __error({
              reason: "import_mogrt_from_library: API not exposed in this Premiere build. " +
                      "Workarounds: (1) Download the MOGRT from CC Libraries panel, then use import_mogrt(file_path, ...); " +
                      "(2) Use add_caption(...) for simple subtitles.",
              _probe: __probeState
            });
          }

          var libraryName = "${escapeForExtendScript(args.library_name)}";
          var mogrtName = "${escapeForExtendScript(args.mogrt_name)}";
          var startTicks = __secondsToTicks(${startSeconds}).toString();
          var vIdx = ${vTrack};
          var aIdx = ${aTrack};
          __probeState.params = { libraryName: libraryName, mogrtName: mogrtName, startTicks: startTicks, vIdx: vIdx, aIdx: aIdx };

          // Bug #88 fix (v1.2.13): API silently succeeds even when library/mogrt
          // doesn't exist — verify by counting clips and project items before/after.
          var vClipsBefore = (vIdx < seq.videoTracks.numTracks) ? seq.videoTracks[vIdx].clips.numItems : 0;
          var rootItemsBefore = app.project.rootItem.children.numItems;
          __probeState.vClipsBefore = vClipsBefore;
          __probeState.rootItemsBefore = rootItemsBefore;

          var trackItem = null;
          try {
            trackItem = seq.importMGTFromLibrary(libraryName, mogrtName, startTicks, vIdx, aIdx);
          } catch(eIM) {
            __probeState.error = eIM.toString();
            return __error({
              reason: "import_mogrt_from_library: " + eIM.toString(),
              _probe: __probeState
            });
          }

          var vClipsAfter = (vIdx < seq.videoTracks.numTracks) ? seq.videoTracks[vIdx].clips.numItems : 0;
          var rootItemsAfter = app.project.rootItem.children.numItems;
          __probeState.vClipsAfter = vClipsAfter;
          __probeState.rootItemsAfter = rootItemsAfter;

          if (vClipsAfter === vClipsBefore && rootItemsAfter === rootItemsBefore) {
            return __error({
              reason: "import_mogrt_from_library: API returned without error but no new clip on video track " + vIdx +
                      " and no new project item. Library '" + libraryName + "' or MOGRT '" + mogrtName + "' likely does not exist in CC Libraries. " +
                      "Workaround: verify the library and MOGRT names match what's in the CC Libraries panel.",
              _probe: __probeState
            });
          }

          // Find the inserted clip if API didn't return one
          var insertedClip = trackItem;
          if (!insertedClip && vClipsAfter > vClipsBefore) {
            try { insertedClip = seq.videoTracks[vIdx].clips[vClipsAfter - 1]; } catch(eIC) {}
          }

          __probeState = null;
          return __result({
            imported: true,
            libraryName: libraryName,
            mogrtName: mogrtName,
            videoTrackIndex: vIdx,
            audioTrackIndex: aIdx,
            trackItemName: insertedClip ? insertedClip.name : null,
            trackItemNodeId: (insertedClip && insertedClip.nodeId) ? insertedClip.nodeId : null,
            vClipsAdded: vClipsAfter - vClipsBefore,
            rootItemsAdded: rootItemsAfter - rootItemsBefore
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_mogrt_properties: {
      description:
        "List all editable properties of a MOGRT (Motion Graphics Template) clip on the timeline",
      parameters: {
        type: "object" as const,
        properties: {
          track_index: { type: "number", description: "Video track index (0-based)" },
          clip_index: { type: "number", description: "Clip index on the track" },
        },
        required: ["track_index", "clip_index"],
      },
      handler: async (args: { track_index: number; clip_index: number }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          if (${args.track_index} >= seq.videoTracks.numTracks) return __error("Track index out of range");
          var track = seq.videoTracks[${args.track_index}];
          if (${args.clip_index} >= track.clips.numItems) return __error("Clip index out of range");
          var clip = track.clips[${args.clip_index}];

          var props = [];
          var mgtFound = false;
          try {
            var mgt = clip.getMGTComponent();
            if (mgt) {
              mgtFound = true;
              for (var i = 0; i < mgt.properties.numItems; i++) {
                var prop = mgt.properties[i];
                var info = { index: i, displayName: prop.displayName };
                try { info.value = prop.getValue(); } catch (ex) {}
                props.push(info);
              }
            }
          } catch (ex) {}

          if (!mgtFound) {
            for (var i = 0; i < clip.components.numItems; i++) {
              var comp = clip.components[i];
              for (var j = 0; j < comp.properties.numItems; j++) {
                var info = {
                  componentIndex: i,
                  componentName: comp.displayName,
                  propertyIndex: j,
                  displayName: comp.properties[j].displayName
                };
                try { info.value = comp.properties[j].getValue(); } catch (ex) {}
                props.push(info);
              }
            }
          }
          return __result({ properties: props, mgtComponent: mgtFound });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_mogrt_property: {
      description:
        "Set a MOGRT (Motion Graphics Template) property value by display name on a timeline clip",
      parameters: {
        type: "object" as const,
        properties: {
          track_index: { type: "number", description: "Video track index" },
          clip_index: { type: "number", description: "Clip index on the track" },
          property_name: {
            type: "string",
            description: "Display name of the property to set (e.g., 'Source Text', 'Position', 'Color')",
          },
          value: {
            type: "any",
            description:
              "Value to set. Strings for text, numbers for numeric, [x,y] for positions, [r,g,b] for colors",
          },
        },
        required: ["track_index", "clip_index", "property_name", "value"],
      },
      handler: async (args: {
        track_index: number;
        clip_index: number;
        property_name: string;
        value: any;
      }) => {
        let valueLiteral = JSON.stringify(args.value);
        // JSON.stringify leaves U+2028/U+2029 raw; they are ES3 line terminators
        // and would break the embedded ExtendScript string literal at parse time.
        if (typeof valueLiteral === "string") {
          valueLiteral = valueLiteral.replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
        }
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          if (${args.track_index} >= seq.videoTracks.numTracks) return __error("Track index out of range");
          var track = seq.videoTracks[${args.track_index}];
          if (${args.clip_index} >= track.clips.numItems) return __error("Clip index out of range");
          var clip = track.clips[${args.clip_index}];

          var newValue = ${valueLiteral};
          var propertyName = "${escapeForExtendScript(args.property_name)}";

          // Bug #67: detect non-MOGRT clip up front and report clearly instead of falling
          // through to a generic "Property not found".
          var isMGT = false;
          var mgt = null;
          try {
            if (typeof clip.getMGTComponent === "function") {
              mgt = clip.getMGTComponent();
              isMGT = !!mgt;
            }
          } catch (exM) {}

          if (isMGT) {
            for (var i = 0; i < mgt.properties.numItems; i++) {
              if (mgt.properties[i].displayName === propertyName) {
                try { mgt.properties[i].setValue(newValue, true); }
                catch(eSv) { return __error("MGT property '" + propertyName + "' setValue failed: " + eSv.toString()); }
                return __result({ property: propertyName, set: true, viaMGT: true });
              }
            }
            // MOGRT clip but the named property isn't in its MGT component — probe sibling props.
            var availMGT = [];
            for (var k = 0; k < mgt.properties.numItems; k++) availMGT.push(mgt.properties[k].displayName);
            return __error(
              "set_mogrt_property: MOGRT clip found but property '" + propertyName + "' not exposed. " +
              "Available MGT properties: " + availMGT.join(" | ")
            );
          }

          // Not a MOGRT clip — refuse with a clear redirect. Previously this fell through
          // to a regular-component scan that succeeded by accident and confused callers.
          var compNames = [];
          for (var c2 = 0; c2 < clip.components.numItems; c2++) compNames.push(clip.components[c2].displayName);
          return __error(
            "set_mogrt_property: clip '" + clip.name + "' is NOT a MOGRT (no MGT component). " +
            "set_mogrt_property is for Motion Graphics Template clips only. " +
            "For regular effects use set_effect_property(node_id, effect_name='" +
            (compNames[0] || "Motion") + "', property_name='" + propertyName + "', ...). " +
            "Clip components: " + compNames.join(" | ")
          );
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    add_text_with_sfx: {
      description:
        "Editor-feedback wrapper (v1.2.43, P0 from docs/plans/archive/editor-feedback-2026-05.md): combo for Style A workflow — drop a text MOGRT on the timeline, write the text content into the MOGRT's text slot, and (optionally) place a matching SFX on an audio track at the same time. Single atomic ExtendScript: imports MOGRT, sets the text property, imports + places SFX. Animation reveal is baked into the MOGRT chosen (Pop / Fade / Slide depends on the .mogrt file). Caller MUST supply mogrt_path — there is no project-wide default. Use this instead of add_text_overlay (which only returns instructions because Adobe removed the Title Designer API).",
      parameters: {
        type: "object" as const,
        properties: {
          text: { type: "string", description: "Text content to write into the MOGRT's text slot." },
          mogrt_path: { type: "string", description: "Full path to the title .mogrt file (caller-supplied). The MOGRT carries the reveal animation." },
          start_seconds: { type: "number", description: "Timeline start time in seconds." },
          duration_seconds: { type: "number", description: "Optional duration override in seconds (default 5 = same as import_mogrt). The MOGRT's own duration metadata is used if you pass null/omit." },
          video_track: { type: "number", description: "0-based video track index for the MOGRT (default 2 = V3, matches TGLT Style A convention)." },
          text_property: { type: "string", description: "MOGRT text slot displayName to set (default 'Source Text'). Common alternatives: 'Text 01', 'Text 02', 'Title'. If the named slot is not found, the error surfaces the MGT's actual property names." },
          sfx_path: { type: "string", description: "Optional file path for the SFX (any audio file Premiere can ingest). Omitted = MOGRT-only, no SFX placed." },
          audio_track: { type: "number", description: "0-based audio track index for the SFX (default 2 = A3). Ignored when sfx_path omitted." },
        },
        required: ["text", "mogrt_path", "start_seconds"],
      },
      handler: async (args: {
        text: string;
        mogrt_path: string;
        start_seconds: number;
        duration_seconds?: number;
        video_track?: number;
        text_property?: string;
        sfx_path?: string;
        audio_track?: number;
      }) => {
        const vTrack = args.video_track ?? 2;
        const aTrack = args.audio_track ?? 2;
        const durationSeconds = args.duration_seconds ?? 5;
        const textProperty = args.text_property ?? "Source Text";
        const hasSfx = !!args.sfx_path;
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var mogrtPath = "${escapeForExtendScript(args.mogrt_path)}";
          var textValue = "${escapeForExtendScript(args.text)}";
          var textProp = "${escapeForExtendScript(textProperty)}";
          var startSec = ${args.start_seconds};
          var startTicks = __secondsToTicks(startSec).toString();
          var vIdx = ${vTrack};
          var aIdx = ${aTrack};

          if (vIdx >= seq.videoTracks.numTracks) return __error("video_track out of range");
          var vTrackObj = seq.videoTracks[vIdx];

          // Step 1 — import MOGRT (snapshot clip ids to identify the new clip after).
          var beforeIds = {};
          for (var bi = 0; bi < vTrackObj.clips.numItems; bi++) beforeIds[vTrackObj.clips[bi].nodeId] = true;

          var importOk = seq.importMGT(mogrtPath, startTicks, vIdx, aIdx);
          if (!importOk) return __error("seq.importMGT failed for: " + mogrtPath);

          var mogrtClip = null;
          var mogrtClipIndex = -1;
          for (var ai = 0; ai < vTrackObj.clips.numItems; ai++) {
            var c = vTrackObj.clips[ai];
            if (!beforeIds[c.nodeId]) { mogrtClip = c; mogrtClipIndex = ai; break; }
          }
          if (!mogrtClip) return __error("MOGRT imported but new clip not found on track " + vIdx);

          var mogrtNodeId = mogrtClip.nodeId;
          var mogrtName = mogrtClip.name;

          // Step 2 — write text into the MGT property (mirrors set_mogrt_property internals).
          var mgt = null;
          try { if (typeof mogrtClip.getMGTComponent === "function") mgt = mogrtClip.getMGTComponent(); } catch(eGM) {}
          var textApplied = false;
          var availableMgtProps = [];
          if (mgt) {
            for (var mp = 0; mp < mgt.properties.numItems; mp++) {
              availableMgtProps.push(mgt.properties[mp].displayName);
              if (!textApplied && mgt.properties[mp].displayName === textProp) {
                try { mgt.properties[mp].setValue(textValue, true); textApplied = true; }
                catch(eSv) { return __error("MGT text setValue failed: " + eSv.toString()); }
              }
            }
          }
          // Bug #67 alignment: surface real MGT property list when slot name missed.

          // Step 3 — optional SFX import + place on audio track.
          var sfxResult = null;
          ${hasSfx ? `
          var sfxPath = "${escapeForExtendScript(args.sfx_path || "")}";
          if (aIdx >= seq.audioTracks.numTracks) return __error("audio_track out of range");
          var aTrackObj = seq.audioTracks[aIdx];
          var rootChildrenBefore = app.project.rootItem.children.numItems;
          var importedOk = false;
          try { importedOk = app.project.importFiles([sfxPath], false, app.project.rootItem, false); } catch(eIF) {}
          var sfxItem = null;
          if (app.project.rootItem.children.numItems > rootChildrenBefore) {
            sfxItem = app.project.rootItem.children[app.project.rootItem.children.numItems - 1];
          }
          if (!sfxItem) return __error("SFX import did not produce a project item: " + sfxPath);

          // Place SFX via DOM TrackItem insertion. Use overwriteClip semantics (matches add_to_timeline).
          var aClipsBefore = aTrackObj.clips.numItems;
          var placeOk = false;
          try { placeOk = aTrackObj.overwriteClip(sfxItem, startTicks); }
          catch(ePC) { return __error("audio overwriteClip failed: " + ePC.toString()); }
          var sfxClip = null;
          if (aTrackObj.clips.numItems > aClipsBefore) {
            // newest clip on audio track
            for (var sc = aTrackObj.clips.numItems - 1; sc >= 0; sc--) {
              if (aTrackObj.clips[sc].nodeId !== undefined) { sfxClip = aTrackObj.clips[sc]; break; }
            }
          }
          sfxResult = {
            sfxImported: importedOk,
            sfxPlaced: placeOk,
            sfxItemNodeId: sfxItem && sfxItem.nodeId ? sfxItem.nodeId : null,
            sfxClipNodeId: sfxClip ? sfxClip.nodeId : null,
            sfxClipName: sfxClip ? sfxClip.name : null,
            audioTrack: aIdx
          };
          ` : ""}

          return __result({
            applied: true,
            mogrtNodeId: mogrtNodeId,
            mogrtName: mogrtName,
            mogrtClipIndex: mogrtClipIndex,
            videoTrack: vIdx,
            startSeconds: startSec,
            durationSeconds: ${durationSeconds},
            textApplied: textApplied,
            textProperty: textProp,
            textValue: textValue,
            availableMgtProperties: textApplied ? null : availableMgtProps,
            sfx: sfxResult
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_available_mogrts: {
      description:
        "Get a list of MOGRT (Motion Graphics Template) project items currently imported into the project",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var items = [];
          function walk(rootItem) {
            for (var i = 0; i < rootItem.children.numItems; i++) {
              var item = rootItem.children[i];
              if (item.type === 2) {
                walk(item);
              } else {
                var name = item.name || "";
                var path = "";
                try { path = item.getMediaPath ? item.getMediaPath() : ""; } catch (ex) {}
                if (path.toLowerCase().indexOf(".mogrt") >= 0 || name.toLowerCase().indexOf(".mogrt") >= 0) {
                  items.push({ name: name, nodeId: item.nodeId, path: path });
                }
              }
            }
          }
          walk(app.project.rootItem);
          return __result({ mogrts: items, count: items.length });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
  };
}
