import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";
import { existsSync } from "node:fs";

export function getSequenceTools(bridgeOptions: BridgeOptions) {
  return {
    create_sequence: {
      description:
        "Create a new sequence in the project. " +
        "Bug #53 fix (v1.2.10): Premiere 25.4 removed the 1-arg `createNewSequence(name)` overload — `preset_path` is now effectively required. " +
        "v1.2.105 fix: on Premiere 26.2.2 `createNewSequenceFromPreset` is gone (undefined); the live-verified 2-arg call is `createNewSequence(name, presetPath)`. " +
        "Tool now pre-validates and returns an actionable error if preset_path is missing, with hints for common presets.",
      parameters: {
        type: "object" as const,
        properties: {
          name: {
            type: "string",
            description: "Name for the new sequence",
          },
          preset_path: {
            type: "string",
            description: "Path to a sequence preset file (.sqpreset). Required in Premiere 25.4. Common locations: ~/Documents/Adobe/Premiere Pro/25.0/Profile-<user>/Settings/Custom/*.sqpreset, or installed presets under Premiere Pro/Settings/SequencePresets/. Or use create_sequence_from_clips / create_sequence_from_preset for higher-level helpers.",
          },
        },
        required: ["name"],
      },
      handler: async (args: { name: string; preset_path?: string }) => {
        if (!args.preset_path) {
          return {
            success: false,
            error:
              "create_sequence: preset_path is required in Premiere 25.4 (Adobe removed the no-preset overload — calling createNewSequence(name) throws 'Not Enough Parameters'). " +
              "Workarounds: (1) Pass an explicit preset_path to a .sqpreset file; (2) Use create_sequence_from_clips(...) which derives settings from a source clip; (3) Use create_sequence_from_preset(...) for built-in presets.",
          };
        }
        // Premiere 26.2.2: createNewSequenceFromPreset is undefined; createNewSequence(name, presetPath) is the live-verified call.
        const presetCode = `app.project.createNewSequence("${escapeForExtendScript(args.name)}", "${escapeForExtendScript(args.preset_path)}");`;

        const script = buildToolScript(`
          ${presetCode}
          var seq = app.project.activeSequence;
          if (!seq) return __error("Failed to create sequence");

          // Bug #138 family (v1.2.37): also surface newItemNodeId + newItemName
          // (ProjectItem-level) so callers can chain rename_project_item / move
          // without the locale-dependent name fallback.
          var newItemNodeId = null;
          var newItemName = null;
          try {
            var pi = seq.projectItem;
            if (pi) { newItemNodeId = pi.nodeId; newItemName = pi.name; }
          } catch (eSP) {}

          return __result({
            created: true,
            name: seq.name,
            id: seq.sequenceID,
            newItemNodeId: newItemNodeId,
            newItemName: newItemName
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    duplicate_sequence: {
      description:
        "Duplicate an existing sequence. Returns both originalSequenceId and newSequenceId so callers can reference the copy. " +
        "By default the duplicate becomes the active sequence (Premiere's `clone()` behaviour) — " +
        "set `make_active: false` to restore the original as active afterward. " +
        "Bug #76 fix: previously this returned no new ID and silently switched active sequence, invalidating in-flight nodeId tracking.",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: {
            type: "string",
            description: "Sequence name or ID to duplicate",
          },
          make_active: {
            type: "boolean",
            description: "If false, restore the original sequence as active after cloning (default: true, keeps Premiere's native behaviour)",
          },
        },
        required: ["sequence_id"],
      },
      handler: async (args: { sequence_id: string; make_active?: boolean }) => {
        const restoreOriginal = args.make_active === false;
        const script = buildToolScript(`
          var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}");
          if (!seq) return __error("Sequence not found: ${escapeForExtendScript(args.sequence_id)}");

          var originalId = seq.sequenceID;
          var originalName = seq.name;

          // Snapshot existing sequence IDs so we can identify the new clone afterward.
          var beforeIds = {};
          var sequences = app.project.sequences;
          for (var i = 0; i < sequences.numSequences; i++) {
            beforeIds[sequences[i].sequenceID] = true;
          }

          seq.clone();

          // Find the newly added sequence (only ID not in the snapshot).
          var newSeq = null;
          for (var j = 0; j < sequences.numSequences; j++) {
            if (!beforeIds[sequences[j].sequenceID]) { newSeq = sequences[j]; break; }
          }

          // Bug #131 / #131b: locate the corresponding ProjectItem so callers
          // can chain rename_project_item / move_item_to_bin / delete_project_item
          // without the locale-dependent name fallback.
          //
          // Earlier patch walked rootItem.children looking for ProjectItem.getSequence()
          // — that method does NOT exist on Premiere 26.2.2; the try/catch swallowed
          // the ReferenceError and walk returned null. Reverse the lookup: every
          // Sequence carries a back-pointer .projectItem, so scan sequences[] and
          // grab .projectItem.nodeId directly.
          var newItemNodeId = null;
          var newItemName = null;
          if (newSeq) {
            for (var pi_i = 0; pi_i < sequences.numSequences; pi_i++) {
              var __s = sequences[pi_i];
              if (__s && __s.sequenceID === newSeq.sequenceID) {
                try {
                  var pi = __s.projectItem;
                  if (pi) {
                    newItemNodeId = pi.nodeId;
                    newItemName = pi.name;
                  }
                } catch (eSP) {}
                break;
              }
            }
          }

          var restored = false;
          if (${restoreOriginal ? "true" : "false"} && newSeq) {
            try { app.project.activeSequence = seq; restored = true; } catch(e) {}
          }

          return __result({
            duplicated: true,
            originalSequenceId: originalId,
            originalName: originalName,
            newSequenceId: newSeq ? newSeq.sequenceID : null,
            newName: newSeq ? newSeq.name : null,
            newItemNodeId: newItemNodeId,
            newItemName: newItemName,
            activeSequenceId: app.project.activeSequence ? app.project.activeSequence.sequenceID : null,
            activeRestored: restored
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    delete_sequence: {
      description:
        "Delete a sequence from the project (works for sequences in bins too). " +
        "Bug #135 fix (v1.2.35): now read-back verifies that the sequence actually left app.project.sequences[] (previously returned deleted:true blindly on any non-throw from deleteSequence). " +
        "Also surfaces `persistedToDisk` — Premiere's deleteSequence is in-memory only; if the project isn't saved before a host/bridge restart, the deletion reverts. Pass `auto_save:true` to call app.project.save() immediately after a successful delete.",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: {
            type: "string",
            description: "Sequence name or ID to delete",
          },
          auto_save: {
            type: "boolean",
            description: "If true, call app.project.save() right after delete so the change persists across bridge/host restart. Default false — caller may choose to batch deletes and save once.",
          },
        },
        required: ["sequence_id"],
      },
      handler: async (args: { sequence_id: string; auto_save?: boolean }) => {
        const autoSave = args.auto_save === true;
        const script = buildToolScript(`
          var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}");
          if (!seq) return __error("Sequence not found: ${escapeForExtendScript(args.sequence_id)}");

          var name = seq.name;
          var id = seq.sequenceID;
          var sequences = app.project.sequences;
          var beforeCount = sequences.numSequences;

          try { app.project.deleteSequence(seq); } catch (eDel) {
            return __error("deleteSequence threw: " + eDel.toString());
          }

          // Bug #135: deleteSequence returns void and never throws on a no-op,
          // so the only honest signal is a read-back. Confirm the ID truly left
          // the collection AND the count dropped by 1.
          var afterCount = sequences.numSequences;
          var stillPresent = false;
          for (var i = 0; i < afterCount; i++) {
            if (sequences[i].sequenceID === id) { stillPresent = true; break; }
          }
          if (stillPresent || afterCount !== beforeCount - 1) {
            return __error({
              reason: "delete_sequence: read-back failed — sequence still in project after deleteSequence",
              sequencesBefore: beforeCount,
              sequencesAfter: afterCount,
              stillPresent: stillPresent,
              sequenceId: id,
              name: name
            });
          }

          // Persistence: deleteSequence is in-memory only. Without save_project,
          // the deletion can revert when the host/bridge restarts and Premiere
          // re-reads the .prproj from disk. auto_save flushes immediately.
          var persistedToDisk = false;
          var saveError = null;
          if (${autoSave ? "true" : "false"}) {
            try { app.project.save(); persistedToDisk = true; }
            catch (eSv) { saveError = eSv.toString(); }
          }

          var resp = {
            deleted: true,
            name: name,
            sequenceId: id,
            sequencesBefore: beforeCount,
            sequencesAfter: afterCount,
            persistedToDisk: persistedToDisk
          };
          if (!persistedToDisk) {
            resp.warning = "Delete is in-memory only. Call save_project before any bridge/host restart, or pass auto_save:true, otherwise the sequence will revive on reload.";
          }
          if (saveError) resp.saveError = saveError;
          return __result(resp);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_sequence_settings: {
      description: "Modify sequence settings (frame size, frame rate, etc.)",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: {
            type: "string",
            description: "Sequence name or ID. Uses active sequence if omitted.",
          },
          width: {
            type: "number",
            description: "Frame width in pixels",
          },
          height: {
            type: "number",
            description: "Frame height in pixels",
          },
        },
      },
      handler: async (args: { sequence_id?: string; width?: number; height?: number }) => {
        const seqLookup = args.sequence_id
          ? `var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}"); if (!seq) return __error("Sequence not found");`
          : `var seq = app.project.activeSequence; if (!seq) return __error("No active sequence");`;

        const setters: string[] = [];
        if (args.width) setters.push(`seq.frameSizeHorizontal = ${args.width};`);
        if (args.height) setters.push(`seq.frameSizeVertical = ${args.height};`);

        const script = buildToolScript(`
          ${seqLookup}
          var settings = seq.getSettings();
          ${setters.join("\n          ")}
          seq.setSettings(settings);
          return __result({ updated: true, name: seq.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    list_sequence_color_spaces: {
      description:
        "List the available working color spaces for the sequence (Rec. 709, Rec. 2100 HLG, Rec. 2100 PQ, ACEScct, ...). " +
        "Returns the index, name, and properties for each entry, plus the currently active color space. " +
        "Use the index/name with set_sequence_color_space to switch.",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: { type: "string", description: "Sequence name or ID. Uses active sequence if omitted." },
        },
      },
      handler: async (args: { sequence_id?: string }) => {
        const seqLookup = args.sequence_id
          ? `var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}"); if (!seq) return __error("Sequence not found");`
          : `var seq = app.project.activeSequence; if (!seq) return __error("No active sequence");`;
        const script = buildToolScript(`
          ${seqLookup}
          var settings = seq.getSettings();
          var list = settings.workingColorSpaceList;
          var current = settings.workingColorSpace;
          var spaces = [];
          if (list && list.length !== undefined) {
            for (var i = 0; i < list.length; i++) {
              var s = list[i];
              spaces.push({
                index: i,
                name: s.name,
                primaries: s.primaries,
                transferCharacteristic: s.transferCharacteristic,
                isSceneReferred: s.isSceneReferred,
                matrixEquation: s.matrixEquation,
                isCurrent: current && (current.name === s.name)
              });
            }
          }
          return __result({ sequence: seq.name, spaces: spaces, current: current ? current.name : null });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_sequence_color_space: {
      description:
        "Set the working color space of a sequence (HDR workflow). " +
        "Common values: 'Rec. 709' (SDR default), 'Rec. 2100 HLG' (HDR for broadcast), 'Rec. 2100 PQ' (HDR for streaming/Dolby Vision), 'ACEScct' (color science). " +
        "Use list_sequence_color_spaces first to see exact names available in your project.",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: { type: "string", description: "Sequence name or ID. Uses active sequence if omitted." },
          color_space_name: {
            type: "string",
            description: "Color space name from workingColorSpaceList (e.g. 'Rec. 709', 'Rec. 2100 HLG').",
          },
          color_space_index: {
            type: "number",
            description: "Alternative to name: 0-based index into workingColorSpaceList.",
          },
        },
        required: [],
      },
      handler: async (args: { sequence_id?: string; color_space_name?: string; color_space_index?: number }) => {
        if (args.color_space_name === undefined && args.color_space_index === undefined) {
          throw new Error("Provide either color_space_name or color_space_index");
        }
        const seqLookup = args.sequence_id
          ? `var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}"); if (!seq) return __error("Sequence not found");`
          : `var seq = app.project.activeSequence; if (!seq) return __error("No active sequence");`;
        const lookup = args.color_space_index !== undefined
          ? `var picked = list[${args.color_space_index}]; if (!picked) return __error("color_space_index out of range");`
          : `var wantedName = "${escapeForExtendScript(args.color_space_name!)}"; var picked = null; for (var i = 0; i < list.length; i++) { if (list[i].name === wantedName) { picked = list[i]; break; } } if (!picked) return __error("Color space not found: " + wantedName);`;
        const script = buildToolScript(`
          ${seqLookup}
          var settings = seq.getSettings();
          var list = settings.workingColorSpaceList;
          if (!list || list.length === undefined) return __error("workingColorSpaceList not available");
          ${lookup}
          var prevName = settings.workingColorSpace ? settings.workingColorSpace.name : null;
          settings.workingColorSpace = picked;
          seq.setSettings(settings);
          var verifySettings = seq.getSettings();
          return __result({
            sequence: seq.name,
            previous: prevName,
            current: verifySettings.workingColorSpace ? verifySettings.workingColorSpace.name : null
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_sequence_hdr_options: {
      description:
        "Toggle sequence-level HDR/color rendering options: auto tone mapping, automatic input gamut compression, and linear-light compositing. " +
        "All parameters are optional; only specified ones are changed. These settings affect how Premiere blends and tone-maps clips with mismatched color ranges (e.g. SDR clips in an HDR sequence).",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: { type: "string", description: "Sequence name or ID. Uses active sequence if omitted." },
          auto_tone_map_enabled: {
            type: "boolean",
            description: "Auto-tone-map clips with mismatched dynamic range (e.g. HDR clip into SDR sequence).",
          },
          auto_input_gamut_compression_enabled: {
            type: "boolean",
            description: "Compress out-of-gamut colors when input clip's gamut exceeds working color space.",
          },
          composite_linear_color: {
            type: "boolean",
            description: "Compose layers in linear light (correct blending math; recommended for HDR pipelines).",
          },
        },
      },
      handler: async (args: {
        sequence_id?: string;
        auto_tone_map_enabled?: boolean;
        auto_input_gamut_compression_enabled?: boolean;
        composite_linear_color?: boolean;
      }) => {
        const seqLookup = args.sequence_id
          ? `var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}"); if (!seq) return __error("Sequence not found");`
          : `var seq = app.project.activeSequence; if (!seq) return __error("No active sequence");`;
        const setters: string[] = [];
        if (args.auto_tone_map_enabled !== undefined) setters.push(`settings.autoToneMapEnabled = ${args.auto_tone_map_enabled}; changes.auto_tone_map_enabled = ${args.auto_tone_map_enabled};`);
        if (args.auto_input_gamut_compression_enabled !== undefined) setters.push(`settings.autoInputGamutCompressionEnabled = ${args.auto_input_gamut_compression_enabled}; changes.auto_input_gamut_compression_enabled = ${args.auto_input_gamut_compression_enabled};`);
        if (args.composite_linear_color !== undefined) setters.push(`settings.compositeLinearColor = ${args.composite_linear_color}; changes.composite_linear_color = ${args.composite_linear_color};`);

        const script = buildToolScript(`
          ${seqLookup}
          var settings = seq.getSettings();
          var changes = {};
          ${setters.join("\n          ")}
          seq.setSettings(settings);
          return __result({ sequence: seq.name, changes: changes });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    list_clip_color_space_overrides: {
      description:
        "List the color space overrides available for a project item (master clip). " +
        "These include camera-native spaces (S-Log, V-Log, ARRI, RED, etc.) plus standard SDR/HDR spaces. " +
        "Use the name with set_clip_color_space_override to override how a clip is interpreted by the sequence.",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: { type: "string", description: "Project item nodeId or name" },
        },
        required: ["item_id"],
      },
      handler: async (args: { item_id: string }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Project item not found: ${escapeForExtendScript(args.item_id)}");
          var list = item.getOverrideColorSpaceList;
          if (!list || list.length === undefined) return __error("Override color space list not available for this item");
          var spaces = [];
          for (var i = 0; i < list.length; i++) {
            var s = list[i];
            spaces.push({
              index: i,
              name: s.name,
              primaries: s.primaries,
              transferCharacteristic: s.transferCharacteristic,
              isSceneReferred: s.isSceneReferred
            });
          }
          return __result({ item: item.name, count: spaces.length, spaces: spaces });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_clip_color_space_override: {
      description:
        "Override the color space of a master clip (project item). The override takes precedence over the auto-detected source color space and propagates to all timeline instances of this master clip. " +
        "Use list_clip_color_space_overrides to see available options for the item (typically includes camera-native spaces and standard SDR/HDR spaces).",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: { type: "string", description: "Project item nodeId or name" },
          color_space_name: { type: "string", description: "Color space name (use list_clip_color_space_overrides to see options)" },
          color_space_index: { type: "number", description: "Alternative to name: 0-based index into the override list" },
        },
        required: ["item_id"],
      },
      handler: async (args: { item_id: string; color_space_name?: string; color_space_index?: number }) => {
        if (args.color_space_name === undefined && args.color_space_index === undefined) {
          throw new Error("Provide either color_space_name or color_space_index");
        }
        const lookup = args.color_space_index !== undefined
          ? `var picked = list[${args.color_space_index}]; if (!picked) return __error("color_space_index out of range");`
          : `var wantedName = "${escapeForExtendScript(args.color_space_name!)}"; var picked = null; for (var i = 0; i < list.length; i++) { if (list[i].name === wantedName) { picked = list[i]; break; } } if (!picked) return __error("Color space not found: " + wantedName);`;
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Project item not found");
          var list = item.getOverrideColorSpaceList;
          if (!list || list.length === undefined) return __error("Override color space list not available");
          ${lookup}
          item.setOverrideColorSpace(picked);
          return __result({ item: item.name, override: picked.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    create_subsequence: {
      description: "Create a subsequence (nested sequence) from selected clips or a time range",
      parameters: {
        type: "object" as const,
        properties: {
          ignore_track_targeting: {
            type: "boolean",
            description: "Whether to ignore track targeting (default: false)",
          },
        },
      },
      handler: async (args: { ignore_track_targeting?: boolean }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var newSeq = seq.createSubsequence(${args.ignore_track_targeting ? "true" : "false"});
          if (!newSeq) return __error("Failed to create subsequence");

          // Bug #138 family (v1.2.37): surface newItemNodeId of the ProjectItem.
          var newItemNodeId = null;
          var newItemName = null;
          try {
            var pi = newSeq.projectItem;
            if (pi) { newItemNodeId = pi.nodeId; newItemName = pi.name; }
          } catch (eSP) {}

          return __result({
            created: true,
            name: newSeq.name,
            id: newSeq.sequenceID,
            newSequenceId: newSeq.sequenceID,
            newItemNodeId: newItemNodeId,
            newItemName: newItemName
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    auto_reframe_sequence: {
      description:
        "Auto-reframe a sequence for a different aspect ratio. " +
        "Bug #65 v3 (v1.2.12): correct signature `autoReframeSequence(numerator, denominator, motionPreset, newName, useNestedSequences)`. " +
        "Bug #87 fix (v1.2.13): Premiere natively switches active sequence to the reframed copy. Tool now snapshots active before/after and accepts `make_active: false` (default) to restore the original, mirroring the Bug #76 pattern for `duplicate_sequence`. Returns both `sourceSequenceId` and `newSequenceId`.",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: {
            type: "string",
            description: "Sequence name or ID to reframe. Uses active sequence if omitted.",
          },
          target_width: {
            type: "number",
            description: "Target frame width in pixels (e.g. 1080 for square/9:16)",
          },
          target_height: {
            type: "number",
            description: "Target frame height in pixels (e.g. 1080 for square, 1920 for 9:16)",
          },
          motion_preset: {
            type: "string",
            enum: ["slower", "default", "faster"],
            description: "Motion tracking preset string (default: 'default'). Per Adobe docs.",
          },
          new_name: {
            type: "string",
            description: "Name for the new reframed sequence (default: '<source name> - Auto Reframe').",
          },
          use_nested_sequences: {
            type: "boolean",
            description: "Use nested sequences (default: false). 5th arg per Adobe docs.",
          },
          make_active: {
            type: "boolean",
            description: "Bug #87: Premiere natively switches active sequence to the reframed copy. Set true to keep that behaviour, or false (default) to restore the original sequence as active so subsequent nodeIds keep working.",
          },
        },
        required: ["target_width", "target_height"],
      },
      handler: async (args: {
        sequence_id?: string;
        target_width: number;
        target_height: number;
        motion_preset?: string;
        new_name?: string;
        use_nested_sequences?: boolean;
        make_active?: boolean;
      }) => {
        const seqLookup = args.sequence_id
          ? `var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}"); if (!seq) return __error("Sequence not found");`
          : `var seq = app.project.activeSequence; if (!seq) return __error("No active sequence");`;
        const motion = args.motion_preset || "default";
        const newName = args.new_name || "";
        const useNested = args.use_nested_sequences === true;
        const makeActive = args.make_active === true;

        const script = buildToolScript(`
          __probeState = { tool: "auto_reframe_sequence" };

          ${seqLookup}
          if (typeof seq.autoReframeSequence !== "function") {
            return __error({ reason: "auto_reframe_sequence: API not exposed in this Premiere build", _probe: __probeState });
          }

          var w = ${args.target_width};
          var h = ${args.target_height};
          function gcd(a, b) { return b ? gcd(b, a % b) : a; }
          var g = gcd(w, h);
          var num = w / g;
          var den = h / g;
          var motion = "${motion}";
          if (motion === "slowerMotion") motion = "slower";
          else if (motion === "fastMotion") motion = "faster";
          var newName = "${escapeForExtendScript(newName)}";
          if (!newName) newName = seq.name + " - Auto Reframe";
          var useNested = ${useNested ? "true" : "false"};
          var makeActive = ${makeActive ? "true" : "false"};

          // Bug #87 fix: snapshot active + sequence IDs before reframe
          var sourceId = seq.sequenceID;
          var sourceName = seq.name;
          var idsBefore = {};
          try {
            for (var b = 0; b < app.project.sequences.numSequences; b++) {
              idsBefore[app.project.sequences[b].sequenceID] = true;
            }
          } catch(eIB) {}

          __probeState.params = { num: num, den: den, motion: motion, newName: newName, useNested: useNested, makeActive: makeActive };

          try {
            seq.autoReframeSequence(num, den, motion, newName, useNested);
          } catch(eARS) {
            __probeState.error = eARS.toString();
            return __error({
              reason: "auto_reframe_sequence: " + eARS.toString(),
              _probe: __probeState
            });
          }

          // Find the new sequence (the one not in idsBefore)
          var newSeq = null;
          try {
            for (var a = 0; a < app.project.sequences.numSequences; a++) {
              var sq = app.project.sequences[a];
              if (!idsBefore[sq.sequenceID]) { newSeq = sq; break; }
            }
          } catch(eFN) {}

          // Bug #87: restore original active sequence if make_active=false
          var activeRestored = false;
          if (!makeActive) {
            try {
              for (var r = 0; r < app.project.sequences.numSequences; r++) {
                if (app.project.sequences[r].sequenceID === sourceId) {
                  app.project.openSequence(sourceId);
                  activeRestored = true;
                  break;
                }
              }
            } catch(eAR) { __probeState.restoreError = eAR.toString(); }
          }

          // Bug #138 family (v1.2.37): surface newItemNodeId of the ProjectItem.
          var newItemNodeId = null;
          var newItemName = null;
          if (newSeq) {
            try {
              var pi = newSeq.projectItem;
              if (pi) { newItemNodeId = pi.nodeId; newItemName = pi.name; }
            } catch (eSP) {}
          }

          __probeState = null;
          return __result({
            reframed: true,
            sourceName: sourceName,
            sourceSequenceId: sourceId,
            newName: newName,
            newSequenceId: newSeq ? newSeq.sequenceID : null,
            newItemNodeId: newItemNodeId,
            newItemName: newItemName,
            activeSequenceId: app.project.activeSequence ? app.project.activeSequence.sequenceID : null,
            activeRestored: activeRestored,
            targetSize: w + "x" + h,
            aspectRatio: num + ":" + den,
            motionPreset: motion,
            useNestedSequences: useNested
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    split_for_vertical_delivery: {
      description:
        "Orchestrator (Phase 3, P1 from docs/plans/archive/orchestrators-proposal.md candidate #3): TGLT's standard dual-aspect deliverable — `16:9 + 9:16 luôn xuất kèm` (per style-profile.json). Single atomic ExtendScript: calls `seq.autoReframeSequence` on the master to produce a 9:16 sequence, optionally adjusts overlay-graphic positions on specified V-tracks (title/lower-third often need a Y-shift after crop), then optionally queues both master and the new vertical into Adobe Media Encoder with named preset paths. " +
        "Auto Reframe analysis is background (Adobe AI) — wrapper returns after kickoff; verify the result visually before render. Make-active behavior: master sequence remains active by default (so subsequent calls don't accidentally target the vertical copy).",
      parameters: {
        type: "object" as const,
        properties: {
          master_sequence_id: { type: "string", description: "Sequence name or ID of the master 16:9 (default = active sequence)." },
          vertical_sequence_name: { type: "string", description: "Name for the new 9:16 sequence (default `<master> - 9:16`)." },
          target_width: { type: "number", description: "Vertical target width (default 1080)." },
          target_height: { type: "number", description: "Vertical target height (default 1920)." },
          motion_preset: { type: "string", enum: ["slower", "default", "faster"], description: "Auto Reframe motion preset (default 'slower' — gentler tracking for TGLT review-style content)." },
          use_nested_sequences: { type: "boolean", description: "Auto Reframe uses nested sequences flag (default false)." },
          graphics_track_offsets: {
            type: "array",
            items: {
              type: "object",
              properties: {
                v_track: { type: "number", description: "Video track index (0-based) carrying graphics" },
                offset_y_normalized: { type: "number", description: "Y offset in normalized coordinates (-1 to 1). Negative = shift up. Common: -0.2 for lower-third to bring it into 9:16 safe area." },
              },
              required: ["v_track", "offset_y_normalized"],
            },
            description: "Apply Y-position offsets to all clips on these V-tracks in the vertical sequence. Use to fix lower-thirds / titles that fell out of frame after the 9:16 crop. Empty array = no offsets applied.",
          },
          master_render_output_path: { type: "string", description: "Optional: absolute output file path for master render. Empty = don't queue master." },
          master_render_preset_path: { type: "string", description: "Required if master_render_output_path is set: absolute path to AME .epr preset file." },
          vertical_render_output_path: { type: "string", description: "Optional: absolute output file path for vertical render. Empty = don't queue vertical." },
          vertical_render_preset_path: { type: "string", description: "Required if vertical_render_output_path is set: absolute path to AME .epr preset file." },
        },
      },
      handler: async (args: {
        master_sequence_id?: string;
        vertical_sequence_name?: string;
        target_width?: number;
        target_height?: number;
        motion_preset?: "slower" | "default" | "faster";
        use_nested_sequences?: boolean;
        graphics_track_offsets?: { v_track: number; offset_y_normalized: number }[];
        master_render_output_path?: string;
        master_render_preset_path?: string;
        vertical_render_output_path?: string;
        vertical_render_preset_path?: string;
      }) => {
        const targetW = args.target_width ?? 1080;
        const targetH = args.target_height ?? 1920;
        const motion = args.motion_preset ?? "slower";
        const useNested = args.use_nested_sequences === true;
        const vertName = args.vertical_sequence_name ?? "";
        const offsets = args.graphics_track_offsets ?? [];
        const offsetsJson = JSON.stringify(offsets);
        const masterOutPath = args.master_render_output_path ?? "";
        const masterPreset = args.master_render_preset_path ?? "";
        const vertOutPath = args.vertical_render_output_path ?? "";
        const vertPreset = args.vertical_render_preset_path ?? "";

        const masterLookup = args.master_sequence_id
          ? `var master = __findSequence("${escapeForExtendScript(args.master_sequence_id)}"); if (!master) return __error("Master sequence not found");`
          : `var master = app.project.activeSequence; if (!master) return __error("No active sequence");`;

        const script = buildToolScript(`
          ${masterLookup}

          if (typeof master.autoReframeSequence !== "function") {
            return __error("auto_reframe_sequence: API not exposed in this Premiere build");
          }

          // ---- Step 1: Auto Reframe ----
          var w = ${targetW};
          var h = ${targetH};
          function gcd(a, b) { return b ? gcd(b, a % b) : a; }
          var g = gcd(w, h);
          var num = w / g;
          var den = h / g;
          var motion = "${motion}";
          var newName = "${escapeForExtendScript(vertName)}";
          if (!newName) newName = master.name + " - 9:16";
          var sourceId = master.sequenceID;
          var sourceName = master.name;

          var idsBefore = {};
          for (var b = 0; b < app.project.sequences.numSequences; b++) {
            idsBefore[app.project.sequences[b].sequenceID] = true;
          }

          try {
            master.autoReframeSequence(num, den, motion, newName, ${useNested});
          } catch(eAR) {
            return __error("autoReframeSequence threw: " + eAR.toString());
          }

          // Find the new sequence
          var verticalSeq = null;
          for (var ai = 0; ai < app.project.sequences.numSequences; ai++) {
            var s = app.project.sequences[ai];
            if (!idsBefore[s.sequenceID]) { verticalSeq = s; break; }
          }
          if (!verticalSeq) return __error("Auto Reframe ran but no new sequence appeared");

          // Restore active to master (Premiere may have switched it)
          if (app.project.activeSequence && app.project.activeSequence.sequenceID !== sourceId) {
            try { app.project.activeSequence = master; } catch(eRA) {}
          }

          // ---- Step 2: graphics Y offsets on vertical sequence ----
          var offsets = ${offsetsJson};
          var graphicsResults = [];
          if (offsets.length > 0) {
            for (var oi = 0; oi < offsets.length; oi++) {
              var off = offsets[oi];
              var vt = verticalSeq.videoTracks[off.v_track];
              if (!vt) {
                graphicsResults.push({ v_track: off.v_track, error: "video track not found in vertical sequence" });
                continue;
              }
              var clipsTouched = [];
              for (var ci = 0; ci < vt.clips.numItems; ci++) {
                var clip = vt.clips[ci];
                // Find Motion component, set Position prop
                for (var mi = 0; mi < clip.components.numItems; mi++) {
                  var mcomp = clip.components[mi];
                  if (mcomp.displayName !== "Motion") continue;
                  for (var mpi = 0; mpi < mcomp.properties.numItems; mpi++) {
                    if (mcomp.properties[mpi].displayName === "Position") {
                      try {
                        // Position is [x, y] in PIXELS (e.g. [540, 960] for 1080x1920),
                        // NOT normalized. Read current then offset Y by the normalized
                        // amount scaled to frame height. Fallback is the pixel center.
                        var curVal = mcomp.properties[mpi].getValue ? mcomp.properties[mpi].getValue() : [w / 2, h / 2];
                        var curX = (curVal && curVal[0] !== undefined) ? curVal[0] : w / 2;
                        var curY = (curVal && curVal[1] !== undefined) ? curVal[1] : h / 2;
                        var newY = curY + (off.offset_y_normalized * h);
                        mcomp.properties[mpi].setValue([curX, newY], true);
                        clipsTouched.push({ name: clip.name, oldY: curY, newY: newY });
                      } catch(eP) { clipsTouched.push({ name: clip.name, error: eP.toString() }); }
                      break;
                    }
                  }
                  break;
                }
              }
              graphicsResults.push({ v_track: off.v_track, offsetY: off.offset_y_normalized, clipsTouched: clipsTouched });
            }
          }

          // ---- Step 3: optionally queue both into AME ----
          var renderResults = { master: null, vertical: null };
          var encoder = app.encoder;
          var masterOut = "${escapeForExtendScript(masterOutPath)}";
          var masterPre = "${escapeForExtendScript(masterPreset)}";
          var vertOut = "${escapeForExtendScript(vertOutPath)}";
          var vertPre = "${escapeForExtendScript(vertPreset)}";

          function tryQueue(seq, outPath, presetPath, label) {
            if (!outPath) return { skipped: true };
            if (!presetPath) return { queued: false, error: "preset path required (Premiere 25.4+)" };
            try {
              var pf = new File(presetPath);
              if (!pf.exists) return { queued: false, error: "preset not found at: " + presetPath };
            } catch(ePf) { return { queued: false, error: "preset path verify threw: " + ePf.toString() }; }
            try {
              encoder.launchEncoder();
              encoder.encodeSequence(seq, outPath, presetPath, 0, 1);
              return { queued: true, output: outPath, preset: presetPath };
            } catch(eEnc) { return { queued: false, error: "encodeSequence threw: " + eEnc.toString() }; }
          }

          if (masterOut || vertOut) {
            if (!encoder) {
              renderResults = { error: "Adobe Media Encoder not available (app.encoder is null)" };
            } else {
              renderResults.master = tryQueue(master, masterOut, masterPre, "master");
              renderResults.vertical = tryQueue(verticalSeq, vertOut, vertPre, "vertical");
            }
          } else {
            renderResults = { skipped: true, reason: "no render output paths provided" };
          }

          return __result({
            built: true,
            master: { id: master.sequenceID, name: sourceName },
            vertical: { id: verticalSeq.sequenceID, name: verticalSeq.name, dimensions: w + "x" + h, aspectRatio: num + ":" + den, motion: motion },
            graphicsOffsets: graphicsResults,
            render: renderResults,
            note: "Auto Reframe analysis runs in background (Adobe AI). Verify the vertical sequence visually before trusting the crop."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    unnest_sequence: {
      description: "Unnest a nested sequence on the timeline, replacing it with the contents of the nested sequence",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the nested sequence clip on the timeline to unnest",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          // Bug #136 (v1.2.37): refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;

          var clip = result.clip;
          var clipName = clip.name;
          var projectItem = clip.projectItem;

          if (!projectItem) return __error("Cannot find project item for this clip");
          
          // Check if the project item is a sequence (type 3 = sequence)
          // For nested sequences, the projectItem should reference another sequence
          var nestedSeq = null;
          for (var i = 0; i < app.project.sequences.numSequences; i++) {
            var s = app.project.sequences[i];
            if ((s.projectItem && s.projectItem.nodeId === projectItem.nodeId) || s.name === projectItem.name) {
              nestedSeq = s;
              break;
            }
          }
          
          if (!nestedSeq) return __error("Clip is not a nested sequence: " + clipName);
          
          var startTicks = clip.start.ticks;
          var trackIndex = result.trackIndex;
          var trackType = result.trackType;

          // A nest is a single source placed on BOTH a video and an audio track,
          // linked together. node_id resolves to only ONE of those TrackItems, so we
          // must remove the matched clip AND its linked counterpart(s) — otherwise the
          // un-removed half stays on the timeline as an orphaned nest reference.
          var linkedItems = null;
          try { linkedItems = clip.getLinkedItems(); } catch (eLnk) {}
          if (linkedItems) {
            for (var li = 0; li < linkedItems.numItems; li++) {
              var linkedClip = linkedItems[li];
              if (linkedClip && linkedClip.nodeId !== clip.nodeId) {
                try { linkedClip.remove(false, false); } catch (eLR) {}
              }
            }
          }
          // Remove the matched nested sequence clip.
          clip.remove(false, false);

          // Re-insert the nested sequence's contents. We DON'T know whether node_id
          // resolved to the video or audio half, and unnesting must restore BOTH media
          // types. So iterate the nest's video tracks (insert onto video axis) AND its
          // audio tracks (insert onto audio axis), regardless of which matched.
          //
          // result.trackIndex is the index ON THE MATCHED AXIS only. Using it as the
          // base for BOTH axes mis-routes the other half (e.g. if node_id resolved to
          // the audio half, video clips would land on an audio-indexed track). Derive a
          // per-axis base: trackIndex applies only to its own media type, the other axis
          // starts at 0.
          var vBase = (trackType === "video") ? trackIndex : 0;
          var aBase = (trackType === "audio") ? trackIndex : 0;
          var addedClips = [];

          for (var vt = 0; vt < nestedSeq.videoTracks.numTracks; vt++) {
            var vTrack = nestedSeq.videoTracks[vt];
            for (var vc = 0; vc < vTrack.clips.numItems; vc++) {
              var vNested = vTrack.clips[vc];
              if (vNested.projectItem) {
                var vInsertTime = (parseFloat(startTicks) + parseFloat(vNested.start.ticks)).toString();
                seq.insertClip(vNested.projectItem, vInsertTime, vBase + vt, -1);
                addedClips.push(vNested.name);
              }
            }
          }

          for (var at = 0; at < nestedSeq.audioTracks.numTracks; at++) {
            var aTrack = nestedSeq.audioTracks[at];
            for (var ac = 0; ac < aTrack.clips.numItems; ac++) {
              var aNested = aTrack.clips[ac];
              if (aNested.projectItem) {
                var aInsertTime = (parseFloat(startTicks) + parseFloat(aNested.start.ticks)).toString();
                seq.insertClip(aNested.projectItem, aInsertTime, -1, aBase + at);
                addedClips.push(aNested.name);
              }
            }
          }

          return __result({
            unnested: true,
            nestedSequence: clipName,
            clipsAdded: addedClips.length,
            clips: addedClips
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    create_sequence_from_preset: {
      description: "Create a new sequence from a specific preset file (.sqpreset)",
      parameters: {
        type: "object" as const,
        properties: {
          name: {
            type: "string",
            description: "Name for the new sequence",
          },
          preset_path: {
            type: "string",
            description: "Full path to the .sqpreset file",
          },
        },
        required: ["name", "preset_path"],
      },
      handler: async (args: { name: string; preset_path: string }) => {
        const script = buildToolScript(`
          // Premiere 26.2.2: createNewSequenceFromPreset is undefined; createNewSequence(name, presetPath) is the live-verified call.
          app.project.createNewSequence("${escapeForExtendScript(args.name)}", "${escapeForExtendScript(args.preset_path)}");
          var seq = app.project.activeSequence;
          if (!seq) return __error("Failed to create sequence from preset");
          return __result({ created: true, name: seq.name, id: seq.sequenceID });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    attach_custom_property: {
      description: "Attach a custom property (key/value pair) to the active sequence",
      parameters: {
        type: "object" as const,
        properties: {
          property_id: {
            type: "string",
            description: "Unique identifier for the custom property",
          },
          property_value: {
            type: "string",
            description: "Value for the custom property",
          },
        },
        required: ["property_id", "property_value"],
      },
      handler: async (args: { property_id: string; property_value: string }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          seq.attachCustomProperty("${escapeForExtendScript(args.property_id)}", "${escapeForExtendScript(args.property_value)}");
          return __result({ attached: true, propertyId: "${escapeForExtendScript(args.property_id)}", value: "${escapeForExtendScript(args.property_value)}" });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    is_work_area_enabled: {
      description: "Check whether the work area bar is enabled on the active sequence (returns available=false if API removed in 25.4).",
      parameters: {
        type: "object" as const,
        properties: {},
      },
      handler: async () => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          if (typeof seq.isWorkAreaBarEnabled !== "function") {
            return __result({ available: false, sequenceName: seq.name, note: "seq.isWorkAreaBarEnabled removed in 25.4" });
          }
          try {
            var enabled = seq.isWorkAreaBarEnabled();
            return __result({ available: true, sequenceName: seq.name, workAreaEnabled: enabled });
          } catch(e) {
            return __result({ available: false, sequenceName: seq.name, note: "isWorkAreaBarEnabled threw: " + e.toString() });
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_export_file_extension: {
      description: "Get the file extension that would be used when exporting the active sequence with a given preset",
      parameters: {
        type: "object" as const,
        properties: {
          preset_path: {
            type: "string",
            description: "Full path to the export preset file (.epr)",
          },
        },
        required: ["preset_path"],
      },
      handler: async (args: { preset_path: string }) => {
        // Minor fix (v1.2.22): pre-flight preset_path so callers get an explicit
        // error instead of `extension: null` for a missing/wrong path.
        if (typeof args.preset_path === "string" && args.preset_path.length > 0 && !existsSync(args.preset_path)) {
          return {
            success: false,
            error: `get_export_file_extension: preset_path does not exist: ${args.preset_path}`,
          };
        }
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          var presetPath = "${escapeForExtendScript(args.preset_path)}";
          var ext = seq.getExportFileExtension(presetPath);
          if (!ext) {
            return __error({
              reason: "get_export_file_extension: preset file exists but Premiere returned no extension. " +
                      "The .epr may be malformed, incompatible with this Premiere build, or for a different host (AME-only).",
              presetPath: presetPath
            });
          }
          return __result({ sequenceName: seq.name, presetPath: presetPath, extension: ext });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_sequence_vr_settings: {
      description: "Read VR/360 sequence settings (layout, projection, captured view angles). Use this before set_sequence_vr_settings to inspect current values.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          var s = seq.getSettings();
          return __result({
            sequenceName: seq.name,
            vrLayout: s.vrLayout,
            vrProjection: s.vrProjection,
            vrHorzCapturedView: s.vrHorzCapturedView,
            vrVertCapturedView: s.vrVertCapturedView,
            note: "vrLayout/vrProjection are integer enums. 0 typically means 'monoscopic / not VR'. Set to non-zero values to enable VR. Captured view fields are degrees (e.g. 360 horz / 180 vert for full equirectangular)."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_sequence_vr_settings: {
      description: "Configure VR/360 settings on the active sequence. Switches a regular sequence into VR mode (or back) by setting layout, projection, and captured view angles. All parameters optional — only provided fields are changed.",
      parameters: {
        type: "object" as const,
        properties: {
          vr_layout: {
            type: "number",
            description: "VR layout enum (0 = Monoscopic / not VR, 1 = Stereoscopic Side by Side, 2 = Stereoscopic Top/Bottom). Default unchanged.",
          },
          vr_projection: {
            type: "number",
            description: "VR projection enum (0 = None / not VR, 1 = Equirectangular). Default unchanged.",
          },
          vr_horz_captured_view: {
            type: "number",
            description: "Horizontal captured view in degrees (e.g. 360 for full equirectangular, 180 for half-sphere)",
          },
          vr_vert_captured_view: {
            type: "number",
            description: "Vertical captured view in degrees (e.g. 180 for full equirectangular, 90 for half-sphere)",
          },
        },
      },
      handler: async (args: {
        vr_layout?: number;
        vr_projection?: number;
        vr_horz_captured_view?: number;
        vr_vert_captured_view?: number;
      }) => {
        const setLines: string[] = [];
        if (args.vr_layout !== undefined) setLines.push(`s.vrLayout = ${args.vr_layout};`);
        if (args.vr_projection !== undefined) setLines.push(`s.vrProjection = ${args.vr_projection};`);
        if (args.vr_horz_captured_view !== undefined) setLines.push(`s.vrHorzCapturedView = ${args.vr_horz_captured_view};`);
        if (args.vr_vert_captured_view !== undefined) setLines.push(`s.vrVertCapturedView = ${args.vr_vert_captured_view};`);

        if (setLines.length === 0) {
          return { success: false, error: "No VR settings provided to update" };
        }

        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          var s = seq.getSettings();
          ${setLines.join("\n          ")}
          var ok = seq.setSettings(s);
          if (!ok) return __error("setSettings failed");
          var s2 = seq.getSettings();
          return __result({
            sequenceName: seq.name,
            applied: {
              vrLayout: s2.vrLayout,
              vrProjection: s2.vrProjection,
              vrHorzCapturedView: s2.vrHorzCapturedView,
              vrVertCapturedView: s2.vrVertCapturedView
            }
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    list_vr_effects_and_transitions: {
      description: "List VR/360-specific video effects and transitions available in Premiere. Useful for AI agents working on VR sequences to discover usable effects without scanning the full effects catalog.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          app.enableQE();
          var effectNames = [
            "VR Plane to Sphere", "VR Rotate Sphere", "VR Sharpen", "VR Glow",
            "VR Color Gradients", "VR Projection", "VR Digital Glitch",
            "VR Chromatic Aberrations", "VR Blur", "VR De-Noise", "VR Fractal Noise"
          ];
          var transitionNames = [
            "VR Chroma Leaks", "VR Light Rays", "VR Mobius Zoom",
            "VR Random Blocks", "VR Iris Wipe", "VR Spherical Blur",
            "VR Gradient Wipe"
          ];
          var availableEffects = [];
          for (var i = 0; i < effectNames.length; i++) {
            var e = qe.project.getVideoEffectByName(effectNames[i]);
            if (e && e.name && e.name.length > 0) availableEffects.push(e.name);
          }
          var availableTransitions = [];
          for (var j = 0; j < transitionNames.length; j++) {
            var t = qe.project.getVideoTransitionByName(transitionNames[j]);
            if (t && t.name && t.name.length > 0) availableTransitions.push(t.name);
          }
          return __result({
            videoEffects: availableEffects,
            videoTransitions: availableTransitions,
            note: "Apply via apply_effect / add_transition_to_clip with the names above."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
  };
}
