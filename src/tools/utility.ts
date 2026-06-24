import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getUtilityTools(bridgeOptions: BridgeOptions) {
  return {
    delete_project_item: {
      description:
        "Delete a project item (clip, bin, sequence, etc.) from the project panel. Routes by type: sequences via deleteSequence, bins via deleteBin, others via deleteAsset. " +
        "Bug #137 fix (v1.2.36): now read-back verifies the nodeId really left the project tree (previously returned deleted:true blindly on any non-throw). " +
        "Also surfaces `persistedToDisk` — all underlying delete APIs are in-memory only; pass `auto_save:true` to call app.project.save() immediately after so the change survives a host/bridge restart.",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item to delete",
          },
          auto_save: {
            type: "boolean",
            description: "If true, call app.project.save() after delete so the change persists across bridge/host restart. Default false.",
          },
        },
        required: ["item_id"],
      },
      handler: async (args: { item_id: string; auto_save?: boolean }) => {
        const autoSave = args.auto_save === true;
        const script = buildToolScript(`
          var query = "${escapeForExtendScript(args.item_id)}";

          // Bug #137: shared read-back helpers + auto_save flush.
          function __containsNode(root, id) {
            if (!root || !root.children) return false;
            for (var i = 0; i < root.children.numItems; i++) {
              var c = root.children[i];
              if (!c) continue;
              if (c.nodeId === id) return true;
              if (c.type === 2 && __containsNode(c, id)) return true;
            }
            return false;
          }
          function __maybeSave() {
            if (${autoSave ? "true" : "false"}) {
              try { app.project.save(); return { persisted: true, error: null }; }
              catch (eSv) { return { persisted: false, error: eSv.toString() }; }
            }
            return { persisted: false, error: null };
          }
          function __wrapPersist(resp) {
            var s = __maybeSave();
            resp.persistedToDisk = s.persisted;
            if (s.error) resp.saveError = s.error;
            if (!s.persisted) {
              resp.warning = "Delete is in-memory only. Call save_project before any bridge/host restart, or pass auto_save:true, otherwise the item will revive on reload.";
            }
            return resp;
          }

          var seq = __findSequence(query);
          if (seq) {
            var sname = seq.name;
            var sid = seq.sequenceID;
            var seqBefore = app.project.sequences.numSequences;
            try { app.project.deleteSequence(seq); } catch (eDS) {
              return __error("deleteSequence threw: " + eDS.toString());
            }
            var seqAfter = app.project.sequences.numSequences;
            var seqStill = false;
            for (var si = 0; si < seqAfter; si++) {
              if (app.project.sequences[si].sequenceID === sid) { seqStill = true; break; }
            }
            if (seqStill || seqAfter !== seqBefore - 1) {
              return __error({ reason: "delete_project_item: sequence still in project after deleteSequence", sequencesBefore: seqBefore, sequencesAfter: seqAfter, stillPresent: seqStill, sequenceId: sid, name: sname });
            }
            return __result(__wrapPersist({ deleted: true, name: sname, kind: "sequence", sequenceId: sid, sequencesBefore: seqBefore, sequencesAfter: seqAfter }));
          }

          var item = __findProjectItem(query);
          if (!item) return __error("Item not found: " + query);

          var name = item.name;
          var type = item.type;
          var nodeId = item.nodeId;

          if (type === 2) {
            try { item.deleteBin(); }
            catch (ex) { return __error("Failed to delete bin: " + ex.toString()); }
            if (__containsNode(app.project.rootItem, nodeId)) {
              return __error({ reason: "delete_project_item: bin still in tree after deleteBin", binNodeId: nodeId, name: name });
            }
            return __result(__wrapPersist({ deleted: true, name: name, kind: "bin", binNodeId: nodeId }));
          }

          // Bug #82: app.project.deleteAsset removed in Premiere 25.4.
          // Research-backed fallback chain (see docs/bugs/archive/notebug.md Bug #82 v2):
          //   1. item.deleteBin() — community-documented: works on ANY ProjectItem, not just bins
          //   2. qe.project.deleteAsset(item) — QE parallel that often survives DOM strip
          //   3. item.select() + executeCommand(findMenuCommandId("Clear")) — Bruce Bullis pattern
          //   4. move into trash bin via moveBin() — graceful soft-delete fallback
          // NOTE: item.clearOut() does NOT exist on ProjectItem (was confused with clearOutPoint).
          var deleted = false;
          var via = null;
          var errors = [];
          var probe = {};

          // Probe what's actually available so the error message is useful.
          probe.hasDeleteAsset = (typeof app.project.deleteAsset === "function");
          probe.hasDeleteBin = (typeof item.deleteBin === "function");
          probe.hasSelect = (typeof item.select === "function");
          probe.hasMoveBin = (typeof item.moveBin === "function");
          probe.hasFindMenuCmd = (typeof app.findMenuCommandId === "function");

          // Bug #142 fix (v1.2.50): Adobe 26.2.2 returns true from item.deleteBin
          // on NON-bin items but doesn't actually delete (zombie API — same class as
          // qeSeq.exportFramePNG, sweep #40). The old code trusted deleted=true and
          // short-circuited later paths. Fix: read-back-verify after each path; if the
          // node is still in the tree, unmark deleted and try the next path.
          function verifyGone() {
            return !__containsNode(app.project.rootItem, nodeId);
          }

          // Path 1: legacy deleteAsset (if still present in this build)
          if (!deleted && probe.hasDeleteAsset) {
            try {
              app.project.deleteAsset(item);
              if (verifyGone()) { deleted = true; via = "app.project.deleteAsset"; }
              else { errors.push("deleteAsset: returned but node still in tree (zombie)"); }
            }
            catch(eA) { errors.push("deleteAsset: " + eA.toString()); }
          }

          // Path 2: item.deleteBin() — works on REAL BINS in modern builds; zombies
          // on non-bin items on 26.2.2 (returns true, no actual delete).
          if (!deleted && probe.hasDeleteBin) {
            try {
              item.deleteBin();
              if (verifyGone()) { deleted = true; via = "item.deleteBin"; }
              else { errors.push("item.deleteBin: zombie on this build (returned but node still in tree)"); }
            }
            catch(eDB) { errors.push("item.deleteBin: " + eDB.toString()); }
          }

          // Path 3: QE parallel
          if (!deleted) {
            try {
              app.enableQE();
              if (qe && qe.project && typeof qe.project.deleteAsset === "function") {
                qe.project.deleteAsset(item);
                if (verifyGone()) { deleted = true; via = "qe.project.deleteAsset"; }
                else { errors.push("qe.deleteAsset: returned but node still in tree (zombie)"); }
              } else {
                probe.hasQEDeleteAsset = false;
              }
            } catch(eQE) { errors.push("qe.deleteAsset: " + eQE.toString()); }
          }

          // Path 4: select + executeCommand(Clear) with dynamic cmdId lookup
          if (!deleted && probe.hasSelect && probe.hasFindMenuCmd) {
            try {
              item.select();
              var clearId = null;
              try { clearId = app.findMenuCommandId("Clear"); } catch(eFM1) {}
              if (!clearId) { try { clearId = app.findMenuCommandId("Edit.Clear"); } catch(eFM2) {} }
              if (!clearId) { try { clearId = app.findMenuCommandId("Delete"); } catch(eFM3) {} }
              probe.clearMenuCmdId = clearId;
              if (clearId) {
                app.executeCommand(clearId);
                if (verifyGone()) { deleted = true; via = "executeCommand(findMenuCommandId)"; }
                else { errors.push("executeCommand: ran but node still in tree"); }
              }
            } catch(eEx) { errors.push("executeCommand: " + eEx.toString()); }
          }

          // Path 5: moveBin into a fresh bin then deleteBin THAT bin. deleteBin works
          // correctly on real bins (cascades children); it's the non-bin-item path that's
          // zombie. Use a unique trash bin name per call so the cascade is always total.
          // Verified live 2026-05-23 on Premiere 26.2.2 for the residual "Bars and Tone"
          // item that resisted Paths 1-4.
          if (!deleted && probe.hasMoveBin) {
            try {
              var stamp = Math.floor(new Date().getTime());
              var trashName = "__mcp_trash_" + stamp;
              var trashBin = app.project.rootItem.createBin(trashName);
              if (!trashBin) {
                errors.push("createBin returned null");
              } else {
                item.moveBin(trashBin);
                // Verify item moved into trash before deleting the trash
                var movedOK = false;
                for (var ti = 0; ti < trashBin.children.numItems; ti++) {
                  if (trashBin.children[ti].nodeId === nodeId) { movedOK = true; break; }
                }
                if (!movedOK) {
                  errors.push("moveBin: item did not appear in trash bin");
                } else {
                  // deleteBin on a real bin cascades children
                  trashBin.deleteBin();
                  if (verifyGone()) {
                    deleted = true; via = "moveBin → fresh trash bin → deleteBin (cascade)";
                  } else {
                    errors.push("moveBin cascade: trash bin deleted but child still in tree");
                  }
                }
              }
            } catch(eMB) { errors.push("moveBin cascade: " + eMB.toString()); }
          }

          if (!deleted) {
            return __error(
              "Bug #82: no working delete path in Premiere build (item type " + type + "). " +
              "Probe: " + JSON.stringify(probe) + ". " +
              "Errors: " + errors.join(" | ") + ". " +
              "Workaround: select the item in the Project panel manually and press Backspace, " +
              "or use execute_extendscript to call app.executeCommand(app.findMenuCommandId('Clear')) " +
              "after manually selecting the item."
            );
          }

          // Bug #137: final read-back verify (each path already verifies internally
          // post bug #142 fix; this catches any race or unverified path).
          if (__containsNode(app.project.rootItem, nodeId)) {
            return __error({
              reason: "delete_project_item: asset still in tree after delete path '" + via + "'",
              itemNodeId: nodeId,
              name: name,
              via: via,
              _probe: probe
            });
          }
          var assetResp = { deleted: true, name: name, kind: "asset", type: type, via: via, _probe: probe, itemNodeId: nodeId };
          return __result(__wrapPersist(assetResp));
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    delete_multiple_project_items: {
      description:
        "Delete multiple project items at once. Each item is routed by type (sequence/bin/asset) for correct deletion. " +
        "Bug #137 family (v1.2.37): per-item read-back verifies the nodeId actually left the project; `verified` is reported separately from `attempted`. Surfaces `persistedToDisk` + optional `auto_save`.",
      parameters: {
        type: "object" as const,
        properties: {
          item_ids: {
            type: "array",
            description: "Array of node IDs or names of items to delete",
          },
          auto_save: {
            type: "boolean",
            description: "If true, call app.project.save() once after the batch completes. Default false.",
          },
        },
        required: ["item_ids"],
      },
      handler: async (args: { item_ids: string[]; auto_save?: boolean }) => {
        const autoSave = args.auto_save === true;
        const idsJson = JSON.stringify(args.item_ids);
        const script = buildToolScript(`
          var ids = ${idsJson};
          var attempted = 0;
          var verified = 0;
          var failed = [];
          var names = [];

          function __containsNode(root, id) {
            if (!root || !root.children) return false;
            for (var i = 0; i < root.children.numItems; i++) {
              var c = root.children[i];
              if (!c) continue;
              if (c.nodeId === id) return true;
              if (c.type === 2 && __containsNode(c, id)) return true;
            }
            return false;
          }
          function __seqStillThere(id) {
            for (var s = 0; s < app.project.sequences.numSequences; s++) {
              if (app.project.sequences[s].sequenceID === id) return true;
            }
            return false;
          }

          for (var i = 0; i < ids.length; i++) {
            var query = ids[i];
            attempted++;

            var seq = __findSequence(query);
            if (seq) {
              var sid = seq.sequenceID;
              names.push(seq.name);
              try {
                app.project.deleteSequence(seq);
                if (__seqStillThere(sid)) { failed.push({ id: query, error: "read-back: sequence still in project" }); }
                else { verified++; }
              } catch (ex) { failed.push({ id: query, error: ex.toString() }); }
              continue;
            }

            var item = __findProjectItem(query);
            if (!item) { failed.push({ id: query, error: "not found" }); continue; }

            var nid = item.nodeId;
            names.push(item.name);

            if (item.type === 2) {
              try {
                item.deleteBin();
                if (__containsNode(app.project.rootItem, nid)) { failed.push({ id: query, error: "read-back: bin still in tree" }); }
                else { verified++; }
              } catch (ex) { failed.push({ id: query, error: ex.toString() }); }
            } else {
              // Bug #82 v2 + #142 fix (v1.2.50): chain same fallbacks as single delete,
              // with read-back after EACH path so zombie deleteBin (Adobe 26.2.2 returns
              // true but doesn't delete on non-bin items) falls through to the cascade.
              var ok = false; var via = null;
              function __gone(id) { return !__containsNode(app.project.rootItem, id); }

              try {
                if (typeof app.project.deleteAsset === "function") {
                  app.project.deleteAsset(item);
                  if (__gone(nid)) { ok = true; via = "deleteAsset"; }
                }
              } catch(eA) {}
              if (!ok) {
                try {
                  if (typeof item.deleteBin === "function") {
                    item.deleteBin();
                    if (__gone(nid)) { ok = true; via = "item.deleteBin"; }
                  }
                } catch(eDB) {}
              }
              if (!ok) {
                try {
                  app.enableQE();
                  if (qe && qe.project && typeof qe.project.deleteAsset === "function") {
                    qe.project.deleteAsset(item);
                    if (__gone(nid)) { ok = true; via = "qe.deleteAsset"; }
                  }
                } catch(eQE) {}
              }
              if (!ok && typeof item.select === "function" && typeof app.findMenuCommandId === "function") {
                try {
                  item.select();
                  var cid = null;
                  try { cid = app.findMenuCommandId("Clear"); } catch(eF1) {}
                  if (!cid) { try { cid = app.findMenuCommandId("Edit.Clear"); } catch(eF2) {} }
                  if (cid) {
                    app.executeCommand(cid);
                    if (__gone(nid)) { ok = true; via = "executeCommand"; }
                  }
                } catch(eEx) {}
              }
              // Path 5: moveBin → fresh trash bin → deleteBin (cascade-delete).
              // Real bin's deleteBin works; zombie only affects non-bin items.
              if (!ok && typeof item.moveBin === "function") {
                try {
                  var stamp = Math.floor(new Date().getTime());
                  var trashBin = app.project.rootItem.createBin("__mcp_trash_" + stamp);
                  if (trashBin) {
                    item.moveBin(trashBin);
                    trashBin.deleteBin();
                    if (__gone(nid)) { ok = true; via = "moveBin cascade"; }
                  }
                } catch(eMB) {}
              }
              if (ok) {
                verified++;
              } else {
                failed.push({ id: query, error: "Bug #142: no working delete path on this build (all paths verified item still in tree after attempt)." });
              }
            }
          }
          return __finalizeDestructive({ deleted: verified, attempted: attempted, verified: verified, total: ids.length, names: names, failed: failed }, ${autoSave ? "true" : "false"});
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    rename_project_item: {
      description: "Rename a project item in the project panel.",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item",
          },
          new_name: {
            type: "string",
            description: "New name for the item",
          },
        },
        required: ["item_id", "new_name"],
      },
      handler: async (args: { item_id: string; new_name: string }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");

          var oldName = item.name;
          item.name = "${escapeForExtendScript(args.new_name)}";
          return __result({ oldName: oldName, newName: item.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    add_adjustment_layer: {
      description: "Add an adjustment layer to the active sequence via QE DOM. The layer is added at the playhead position on the specified track.",
      parameters: {
        type: "object" as const,
        properties: {
          track_index: {
            type: "number",
            description: "Video track index (default: 0)",
          },
        },
      },
      handler: async (args: { track_index?: number }) => {
        const track = args.track_index ?? 0;
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();

          // 25.4 (Bug #36): qeSeq.addAdjustmentLayer is undefined. Try the project-item path
          // (rootItem.createNewAdjustmentLayer or createAdjustmentLayer) and fall back to a
          // graceful failure with workaround.
          var rootItem = app.project.rootItem;
          // Bug #138 family (v1.2.37): snapshot rootItem so qeSeq.addAdjustmentLayer (no return value) path can identify the new item.
          var beforeIds = {};
          try {
            for (var bi = 0; bi < rootItem.children.numItems; bi++) {
              beforeIds[rootItem.children[bi].nodeId] = true;
            }
          } catch (eS) {}
          if (typeof qeSeq.addAdjustmentLayer === "function") {
            try {
              qeSeq.addAdjustmentLayer(${track});
              var newItemNodeId = null, newItemName = null;
              try {
                for (var ai = 0; ai < rootItem.children.numItems; ai++) {
                  var c = rootItem.children[ai];
                  if (!beforeIds[c.nodeId]) { newItemNodeId = c.nodeId; newItemName = c.name; break; }
                }
              } catch (eA) {}
              return __result({ added: true, trackIndex: ${track}, method: "qeSeq.addAdjustmentLayer", newItemNodeId: newItemNodeId, newItemName: newItemName });
            } catch(e1) {}
          }
          if (rootItem && typeof rootItem.createNewAdjustmentLayer === "function") {
            try {
              var item = rootItem.createNewAdjustmentLayer();
              if (item) {
                var phTicks = (typeof seq.getPlayerPosition === "function" && seq.getPlayerPosition() != null) ?
                  String(seq.getPlayerPosition()) : "0";
                seq.overwriteClip(item, phTicks, ${track}, -1);
                return __result({ added: true, trackIndex: ${track}, method: "rootItem.createNewAdjustmentLayer + overwriteClip", newItemNodeId: item.nodeId, newItemName: item.name });
              }
            } catch(e2) {}
          }
          return __error({
            reason: "add_adjustment_layer: API removed in Premiere 25.4 — both qeSeq.addAdjustmentLayer and rootItem.createNewAdjustmentLayer are undefined. Workarounds: (1) Import an adjustment layer template (.prproj fragment) via import_media; (2) Create one via Premiere UI (File > New > Adjustment Layer) then add_to_timeline by name; (3) Use add_black_video + Lumetri color override for color-grade overlays.",
            _probe: {
              "qeSeq.addAdjustmentLayer": typeof qeSeq.addAdjustmentLayer,
              "rootItem.createNewAdjustmentLayer": typeof (rootItem && rootItem.createNewAdjustmentLayer)
            }
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    freeze_frame: {
      description: "Create a freeze frame from a clip at a specific time. Exports the frame and imports it back as a still image.",
      parameters: {
        type: "object" as const,
        properties: {
          time_seconds: {
            type: "number",
            description: "Time in the sequence to freeze (in seconds). Uses playhead if omitted.",
          },
          output_path: {
            type: "string",
            description: "Full path for the exported frame (e.g., /path/to/freeze.png)",
          },
          duration_seconds: {
            type: "number",
            description: "Duration of the freeze frame on the timeline (default: 2)",
          },
        },
        required: ["output_path"],
      },
      handler: async (args: { time_seconds?: number; output_path: string; duration_seconds?: number }) => {
        const outputPath = escapeForExtendScript(args.output_path);
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          ${args.time_seconds !== undefined
            ? `var timeTicks = __secondsToTicks(${args.time_seconds}).toString();`
            : `var timeTicks = seq.getPlayerPosition().ticks;`}

          // Bug #100 fix (v1.2.20): seq.exportFramePNG removed in 25.4.
          // Mirror the defensive pattern from export_frame: PNG → JPEG → error.
          var outputPath = "${outputPath}";
          var method = null;
          if (typeof seq.exportFramePNG === "function") {
            try { seq.exportFramePNG(timeTicks, outputPath); method = "exportFramePNG"; }
            catch(e1) {}
          }
          if (!method && typeof seq.exportFrameJPEG === "function") {
            try { seq.exportFrameJPEG(timeTicks, outputPath); method = "exportFrameJPEG"; }
            catch(e2) {}
          }
          if (!method) {
            // Sweep #18 fix (v1.2.23): __error → __result({failed:true,
            // deprecated:true}) so callers can detect a permanent removal
            // distinct from a transient error.
            return __result({
              failed: true,
              deprecated: true,
              tool: "freeze_frame",
              error: "seq.exportFramePNG and exportFrameJPEG both unavailable in this Premiere build (removed in 25.4).",
              workaround: "Use File > Export > Frame in the Premiere UI; no MCP equivalent until Adobe restores a frame-export API.",
              probe: {
                exportFramePNG: typeof seq.exportFramePNG,
                exportFrameJPEG: typeof seq.exportFrameJPEG
              }
            });
          }

          // Import back
          app.project.importFiles([outputPath], false, app.project.rootItem, false);

          return __result({
            exported: true,
            path: outputPath,
            atSeconds: __ticksToSeconds(timeTicks),
            method: method,
            note: "Frame exported and imported. Add to timeline with add_to_timeline."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_sequence_frame_rate: {
      description: "Change the frame rate of the active sequence.",
      parameters: {
        type: "object" as const,
        properties: {
          frame_rate: {
            type: "number",
            description: "New frame rate (e.g., 23.976, 24, 25, 29.97, 30, 50, 59.94, 60)",
          },
        },
        required: ["frame_rate"],
      },
      handler: async (args: { frame_rate: number }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var settings = seq.getSettings();
          if (!settings) return __error("Could not get sequence settings");

          settings.videoFrameRate = ${args.frame_rate};
          seq.setSettings(settings);

          return __result({ frameRate: ${args.frame_rate}, sequence: seq.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_sequence_resolution: {
      description: "Change the resolution (frame size) of the active sequence.",
      parameters: {
        type: "object" as const,
        properties: {
          width: {
            type: "number",
            description: "Width in pixels",
          },
          height: {
            type: "number",
            description: "Height in pixels",
          },
        },
        required: ["width", "height"],
      },
      handler: async (args: { width: number; height: number }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var settings = seq.getSettings();
          if (!settings) return __error("Could not get sequence settings");

          settings.videoFrameWidth = ${args.width};
          settings.videoFrameHeight = ${args.height};
          seq.setSettings(settings);

          return __result({ width: ${args.width}, height: ${args.height}, sequence: seq.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_sequence_audio_settings: {
      description: "Change audio settings of the active sequence (sample rate, channel type).",
      parameters: {
        type: "object" as const,
        properties: {
          sample_rate: {
            type: "number",
            description: "Audio sample rate (e.g., 44100, 48000, 96000)",
          },
          channel_type: {
            type: "number",
            description: "Channel type: 0=Mono, 1=Stereo, 2=5.1, 3=Multichannel",
          },
        },
      },
      handler: async (args: { sample_rate?: number; channel_type?: number }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var settings = seq.getSettings();
          if (!settings) return __error("Could not get sequence settings");

          ${args.sample_rate !== undefined ? `settings.audioSampleRate = ${args.sample_rate};` : ""}
          ${args.channel_type !== undefined ? `settings.audioChannelType = ${args.channel_type};` : ""}
          seq.setSettings(settings);

          return __result({ sequence: seq.name, sampleRate: settings.audioSampleRate, channelType: settings.audioChannelType });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_sequence_pixel_aspect_ratio: {
      description:
        "Change the pixel aspect ratio of the active sequence. " +
        "Bug #52 v2 (v1.2.8): videoPixelAspectRatio property removed from Sequence DOM in Premiere 25.4 — confirmed via live probe (typeof = undefined; all writes silently no-op). Tool now returns a clear error with workarounds.",
      parameters: {
        type: "object" as const,
        properties: {
          ratio: {
            type: "number",
            description: "Pixel aspect ratio (1.0 for square pixels, 1.4222 for 16:9 DV, etc.)",
          },
        },
        required: ["ratio"],
      },
      handler: async (args: { ratio: number }) => {
        const script = buildToolScript(`
          __probeState = { tool: "set_sequence_pixel_aspect_ratio", ratio: ${args.ratio} };

          var seq = app.project.activeSequence;
          if (!seq) return __error({ reason: "No active sequence", _probe: __probeState });

          var settings = null;
          try { settings = seq.getSettings(); } catch(eGS) {}
          __probeState["seq.videoPixelAspectRatio"] = typeof seq.videoPixelAspectRatio;
          __probeState["settings.videoPixelAspectRatio"] = settings ? typeof settings.videoPixelAspectRatio : "(no settings)";
          __probeState["seq.setPixelAspectRatio"] = typeof seq.setPixelAspectRatio;

          return __error({
            reason: "set_sequence_pixel_aspect_ratio: videoPixelAspectRatio property removed from Sequence DOM in Premiere 25.4. " +
                    "Workarounds: (1) Set PAR via Sequence Settings dialog in Premiere UI; " +
                    "(2) Use set_sequence_settings(...) which may expose PAR via a struct param; " +
                    "(3) Create a new sequence with proper PAR via create_sequence(preset_path).",
            _probe: __probeState
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_sequence_field_type: {
      description: "Set the field order of the active sequence.",
      parameters: {
        type: "object" as const,
        properties: {
          field_type: {
            type: "number",
            description: "0=No Fields (Progressive), 1=Upper Field First, 2=Lower Field First",
          },
        },
        required: ["field_type"],
      },
      handler: async (args: { field_type: number }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var settings = seq.getSettings();
          if (!settings) return __error("Could not get sequence settings");

          settings.videoFieldType = ${args.field_type};
          seq.setSettings(settings);

          return __result({ fieldType: ${args.field_type}, sequence: seq.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_all_project_paths: {
      description: "Get all unique media file paths used in the project. Useful for asset management and archiving.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var paths = {};
          function scan(bin) {
            for (var i = 0; i < bin.children.numItems; i++) {
              var item = bin.children[i];
              try {
                var mp = item.getMediaPath();
                if (mp && !paths[mp]) {
                  paths[mp] = {
                    path: mp,
                    name: item.name,
                    nodeId: item.nodeId,
                    offline: false
                  };
                  try { paths[mp].offline = item.isOffline(); } catch(e) {}
                }
              } catch(e) {}
              if (item.type === 2) scan(item);
            }
          }
          scan(app.project.rootItem);

          var result = [];
          for (var key in paths) {
            if (paths.hasOwnProperty(key)) result.push(paths[key]);
          }
          return __result({ pathCount: result.length, paths: result });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_unused_media: {
      description: "Find all project items that are NOT used in any sequence. Useful for cleaning up projects.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          // First, collect all project item nodeIds used in any sequence
          var usedIds = {};
          for (var s = 0; s < app.project.sequences.numSequences; s++) {
            var seq = app.project.sequences[s];
            function scanTracks(tracks) {
              for (var t = 0; t < tracks.numTracks; t++) {
                for (var c = 0; c < tracks[t].clips.numItems; c++) {
                  try {
                    var src = tracks[t].clips[c].projectItem;
                    if (src) usedIds[src.nodeId] = true;
                  } catch(e) {}
                }
              }
            }
            scanTracks(seq.videoTracks);
            scanTracks(seq.audioTracks);
          }

          // Then find items not in usedIds
          var unused = [];
          function findUnused(bin) {
            for (var i = 0; i < bin.children.numItems; i++) {
              var item = bin.children[i];
              if (item.type === 1 || item.type === 4) { // clips and files
                if (!usedIds[item.nodeId]) {
                  var entry = {
                    nodeId: item.nodeId,
                    name: item.name,
                    treePath: item.treePath
                  };
                  try { entry.mediaPath = item.getMediaPath(); } catch(e) {}
                  unused.push(entry);
                }
              }
              if (item.type === 2) findUnused(item);
            }
          }
          findUnused(app.project.rootItem);

          return __result({ unusedCount: unused.length, items: unused });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_duplicate_media: {
      description: "Find project items that reference the same source media file. Useful for consolidation.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var pathMap = {};
          function scan(bin) {
            for (var i = 0; i < bin.children.numItems; i++) {
              var item = bin.children[i];
              try {
                var mp = item.getMediaPath();
                if (mp) {
                  if (!pathMap[mp]) pathMap[mp] = [];
                  pathMap[mp].push({ nodeId: item.nodeId, name: item.name, treePath: item.treePath });
                }
              } catch(e) {}
              if (item.type === 2) scan(item);
            }
          }
          scan(app.project.rootItem);

          var duplicates = [];
          for (var path in pathMap) {
            if (pathMap.hasOwnProperty(path) && pathMap[path].length > 1) {
              duplicates.push({ mediaPath: path, count: pathMap[path].length, items: pathMap[path] });
            }
          }

          return __result({ duplicateGroupCount: duplicates.length, duplicates: duplicates });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    lift_selection: {
      description: "Lift (remove without closing gap) the content between sequence in/out points or selected clips.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          // Bug #102 fix (v1.2.21): qeSeq.lift removed in 25.4 ("not a function").
          // Probe known lift entry points: QE-level, DOM-level, and per-track QE.
          // Snapshot total clip count before/after to verify the lift took effect.
          app.enableQE();
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");

          function countClips() {
            var n = 0;
            for (var t = 0; t < seq.videoTracks.numTracks; t++) n += seq.videoTracks[t].clips.numItems;
            for (var t2 = 0; t2 < seq.audioTracks.numTracks; t2++) n += seq.audioTracks[t2].clips.numItems;
            return n;
          }

          var clipsBefore = countClips();
          var attempts = [];
          function trySig(label, fn) {
            try { fn(); attempts.push(label + ": OK"); return label; }
            catch(e) { attempts.push(label + ": " + e.toString()); return null; }
          }

          var sig = null;
          // Path 1: qeSeq.lift() — legacy QE
          if (!sig) sig = trySig("qeSeq.lift()", function() {
            if (typeof qeSeq.lift !== "function") throw new Error("qeSeq.lift not a function");
            qeSeq.lift();
          });
          // Path 2: qeSeq.liftSelection() — alternative name
          if (!sig) sig = trySig("qeSeq.liftSelection()", function() {
            if (typeof qeSeq.liftSelection !== "function") throw new Error("qeSeq.liftSelection not a function");
            qeSeq.liftSelection();
          });
          // Path 3: seq.lift() — DOM-level, sometimes moved out of QE
          if (!sig) sig = trySig("seq.lift()", function() {
            if (typeof seq.lift !== "function") throw new Error("seq.lift not a function");
            seq.lift();
          });
          // Path 4: seq.performSequenceEdit("lift") — newer API hypothesis
          if (!sig) sig = trySig('seq.performSequenceEdit("lift")', function() {
            if (typeof seq.performSequenceEdit !== "function") throw new Error("seq.performSequenceEdit not a function");
            seq.performSequenceEdit("lift");
          });

          var clipsAfter = countClips();
          if (!sig) {
            // Sweep #18 fix (v1.2.23): __error → __result({failed:true}) so
            // probe map + attempts[] reach the tester.
            return __result({
              failed: true,
              tool: "lift_selection",
              error: "no working lift API found in Premiere 25.4.",
              workaround: "Set sequence in/out points then use Edit > Lift in the UI (shortcut Cmd/Ctrl+;).",
              attempts: attempts,
              clipsBefore: clipsBefore,
              clipsAfter: clipsAfter,
              probe: {
                qeSeqLift: typeof qeSeq.lift,
                qeSeqLiftSelection: typeof qeSeq.liftSelection,
                seqLift: typeof seq.lift,
                seqPerformSequenceEdit: typeof seq.performSequenceEdit
              }
            });
          }
          return __result({
            lifted: true,
            signature: sig,
            clipsBefore: clipsBefore,
            clipsAfter: clipsAfter,
            clipsRemoved: clipsBefore - clipsAfter
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    extract_selection: {
      description: "Extract (remove and close gap) the content between sequence in/out points.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          app.enableQE();
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          try {
            var qeSeq = qe.project.getActiveSequence();
            qeSeq.extract();
            return __result({ extracted: true });
          } catch(e) {
            return __error("Extract failed: " + e.message);
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_clip_links: {
      description: "Get information about linked clips (audio/video linked together) for a given clip.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string }) => {
        const script = buildToolScript(`
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");

          var clip = result.clip;
          var info = {
            nodeId: clip.nodeId,
            name: clip.name,
            trackType: result.trackType,
            trackIndex: result.trackIndex
          };

          // Find linked clips by matching projectItem and overlapping time.
          // Bug fix: __findClip's cross-sequence fallback can resolve a clip in a
          // NON-active sequence (result.sequenceId), so scan THAT sequence — not
          // app.project.activeSequence, which would walk the wrong tracks and
          // return linkedClips:[] for a clip that is actually linked.
          var linked = [];
          var seq = result.sequenceId ? __findSequence(result.sequenceId) : null;
          if (!seq) seq = app.project.activeSequence;
          if (!seq) return __error("Could not resolve the sequence containing the clip");
          var clipStart = clip.start.ticks;
          var clipEnd = clip.end.ticks;
          var srcId = null;
          try { srcId = clip.projectItem ? clip.projectItem.nodeId : null; } catch(e) {}

          function findLinked(tracks, type) {
            for (var t = 0; t < tracks.numTracks; t++) {
              for (var c = 0; c < tracks[t].clips.numItems; c++) {
                var other = tracks[t].clips[c];
                if (other.nodeId === clip.nodeId) continue;
                // Check same source and overlapping time
                try {
                  var otherSrcId = other.projectItem ? other.projectItem.nodeId : null;
                  if (srcId && otherSrcId === srcId && other.start.ticks === clipStart) {
                    linked.push({
                      nodeId: other.nodeId,
                      name: other.name,
                      trackType: type,
                      trackIndex: t,
                      startSeconds: __ticksToSeconds(other.start.ticks),
                      endSeconds: __ticksToSeconds(other.end.ticks)
                    });
                  }
                } catch(e) {}
              }
            }
          }

          findLinked(seq.videoTracks, "video");
          findLinked(seq.audioTracks, "audio");

          info.linkedClips = linked;
          info.linkedCount = linked.length;

          return __result(info);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_sequence_markers_by_type: {
      description: "Get all markers of a specific type (comment, chapter, web link, etc.) from a sequence.",
      parameters: {
        type: "object" as const,
        properties: {
          marker_type: {
            type: "string",
            enum: ["Comment", "Chapter", "Segmentation", "WebLink", "FlashCuePoint"],
            description: "Type of marker to filter",
          },
          sequence_id: {
            type: "string",
            description: "Sequence name or ID. Uses active sequence if omitted.",
          },
        },
        required: ["marker_type"],
      },
      handler: async (args: { marker_type: string; sequence_id?: string }) => {
        const seqLookup = args.sequence_id
          ? `var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}"); if (!seq) return __error("Sequence not found");`
          : `var seq = app.project.activeSequence; if (!seq) return __error("No active sequence");`;

        const script = buildToolScript(`
          ${seqLookup}

          var markers = [];
          var m = seq.markers.getFirstMarker();
          while (m) {
            if (m.type === "${escapeForExtendScript(args.marker_type)}") {
              markers.push({
                name: m.name,
                comments: m.comments,
                startSeconds: __ticksToSeconds(m.start.ticks),
                endSeconds: __ticksToSeconds(m.end.ticks),
                type: m.type
              });
            }
            m = seq.markers.getNextMarker(m);
          }

          return __result({ type: "${escapeForExtendScript(args.marker_type)}", count: markers.length, markers: markers });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_clip_markers: {
      description: "Get all markers on a specific project item (source clip markers, not sequence markers).",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item",
          },
        },
        required: ["item_id"],
      },
      handler: async (args: { item_id: string }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");

          var markers = [];
          try {
            var m = item.getMarkers().getFirstMarker();
            while (m) {
              var mi = {
                name: m.name,
                comments: m.comments,
                startSeconds: __ticksToSeconds(m.start.ticks),
                type: m.type
              };
              try { mi.endSeconds = __ticksToSeconds(m.end.ticks); } catch(e) {}
              try { mi.colorIndex = m.getColorByIndex(); } catch(e) {}
              markers.push(mi);
              m = item.getMarkers().getNextMarker(m);
            }
          } catch(e) {}

          return __result({ item: item.name, markerCount: markers.length, markers: markers });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    add_marker_to_project_item: {
      description: "Add a marker to a project item (source clip marker).",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item",
          },
          time_seconds: {
            type: "number",
            description: "Time in seconds for the marker",
          },
          name: {
            type: "string",
            description: "Marker name",
          },
          comments: {
            type: "string",
            description: "Marker comments",
          },
          duration_seconds: {
            type: "number",
            description: "Duration of the marker in seconds (0 for point marker)",
          },
          type: {
            type: "string",
            enum: ["Comment", "Chapter", "Segmentation", "WebLink"],
            description: "Marker type (default: Comment)",
          },
          color_index: {
            type: "number",
            description: "Color label index (0-7)",
          },
        },
        required: ["item_id", "time_seconds"],
      },
      handler: async (args: {
        item_id: string;
        time_seconds: number;
        name?: string;
        comments?: string;
        duration_seconds?: number;
        type?: string;
        color_index?: number;
      }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");

          var markers = item.getMarkers();
          var marker = markers.createMarker(${args.time_seconds});

          ${args.name ? `marker.name = "${escapeForExtendScript(args.name)}";` : ""}
          ${args.comments ? `marker.comments = "${escapeForExtendScript(args.comments)}";` : ""}
          ${args.type ? `marker.type = "${escapeForExtendScript(args.type)}";` : ""}
          ${args.duration_seconds !== undefined ? `
          var endTime = new Time();
          endTime.seconds = ${args.time_seconds + args.duration_seconds};
          marker.end = endTime;
          ` : ""}
          ${args.color_index !== undefined ? `marker.setColorByIndex(${args.color_index});` : ""}

          return __result({ added: true, item: item.name, timeSeconds: ${args.time_seconds} });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_sequence_display_format: {
      description: "Set the timecode display format for the active sequence.",
      parameters: {
        type: "object" as const,
        properties: {
          video_display_format: {
            type: "number",
            description: "Video: 0=24 Timecode, 1=25 Timecode, 2=29.97 Drop-frame, 3=29.97 Non-drop-frame, 4=30 Timecode, 5=50 Timecode, 6=59.94 Drop-frame, 7=59.94 Non-drop-frame, 8=60 Timecode, 9=Frames, 10=Feet+Frames 16mm, 11=Feet+Frames 35mm",
          },
          audio_display_format: {
            type: "number",
            description: "Audio: 0=Audio Samples, 1=Milliseconds",
          },
        },
      },
      handler: async (args: { video_display_format?: number; audio_display_format?: number }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var settings = seq.getSettings();
          if (!settings) return __error("Could not get sequence settings");

          ${args.video_display_format !== undefined ? `settings.videoDisplayFormat = ${args.video_display_format};` : ""}
          ${args.audio_display_format !== undefined ? `settings.audioDisplayFormat = ${args.audio_display_format};` : ""}
          seq.setSettings(settings);

          return __result({ sequence: seq.name, videoDisplayFormat: settings.videoDisplayFormat, audioDisplayFormat: settings.audioDisplayFormat });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_clip_at_playhead: {
      description: "Get all clips at the current playhead position across all tracks.",
      parameters: {
        type: "object" as const,
        properties: {
          track_type: {
            type: "string",
            enum: ["video", "audio", "both"],
            description: "Track type to check (default: both)",
          },
        },
      },
      handler: async (args: { track_type?: string }) => {
        const trackType = args.track_type || "both";
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var posTicks = parseFloat(seq.getPlayerPosition().ticks);
          var clips = [];

          function findAtPlayhead(tracks, type) {
            for (var t = 0; t < tracks.numTracks; t++) {
              for (var c = 0; c < tracks[t].clips.numItems; c++) {
                var clip = tracks[t].clips[c];
                var cs = parseFloat(clip.start.ticks);
                var ce = parseFloat(clip.end.ticks);
                if (cs <= posTicks && ce > posTicks) {
                  var ci = {
                    nodeId: clip.nodeId,
                    name: clip.name,
                    trackType: type,
                    trackIndex: t,
                    trackName: tracks[t].name,
                    clipIndex: c,
                    startSeconds: __ticksToSeconds(clip.start.ticks),
                    endSeconds: __ticksToSeconds(clip.end.ticks)
                  };
                  try { ci.enabled = !clip.isDisabled(); } catch(e) { ci.enabled = true; }
                  clips.push(ci);
                }
              }
            }
          }

          if ("${trackType}" !== "audio") findAtPlayhead(seq.videoTracks, "video");
          if ("${trackType}" !== "video") findAtPlayhead(seq.audioTracks, "audio");

          return __result({
            playheadSeconds: __ticksToSeconds(seq.getPlayerPosition().ticks),
            clipCount: clips.length,
            clips: clips
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_next_edit_point: {
      description: "Find the next or previous edit point (clip boundary) from the playhead position.",
      parameters: {
        type: "object" as const,
        properties: {
          direction: {
            type: "string",
            enum: ["next", "previous"],
            description: "Direction to search (default: next)",
          },
          track_type: {
            type: "string",
            enum: ["video", "audio", "both"],
            description: "Track type to check (default: both)",
          },
        },
      },
      handler: async (args: { direction?: string; track_type?: string }) => {
        const direction = args.direction || "next";
        const trackType = args.track_type || "both";
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var posTicks = parseFloat(seq.getPlayerPosition().ticks);
          var editPoints = [];

          function collectPoints(tracks, type) {
            for (var t = 0; t < tracks.numTracks; t++) {
              for (var c = 0; c < tracks[t].clips.numItems; c++) {
                var clip = tracks[t].clips[c];
                editPoints.push(parseFloat(clip.start.ticks));
                editPoints.push(parseFloat(clip.end.ticks));
              }
            }
          }

          if ("${trackType}" !== "audio") collectPoints(seq.videoTracks, "video");
          if ("${trackType}" !== "video") collectPoints(seq.audioTracks, "audio");

          // Sort and deduplicate
          editPoints.sort(function(a, b) { return a - b; });
          var unique = [];
          for (var i = 0; i < editPoints.length; i++) {
            if (unique.length === 0 || editPoints[i] !== unique[unique.length - 1]) {
              unique.push(editPoints[i]);
            }
          }

          var found = null;
          if ("${direction}" === "next") {
            for (var i = 0; i < unique.length; i++) {
              if (unique[i] > posTicks + 1) { found = unique[i]; break; }
            }
          } else {
            for (var i = unique.length - 1; i >= 0; i--) {
              if (unique[i] < posTicks - 1) { found = unique[i]; break; }
            }
          }

          if (found === null) return __result({ found: false, direction: "${direction}" });

          return __result({
            found: true,
            direction: "${direction}",
            editPointSeconds: __ticksToSeconds("" + found),
            playheadSeconds: __ticksToSeconds("" + posTicks)
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    move_playhead_to_edit: {
      description: "Move the playhead to the next or previous edit point.",
      parameters: {
        type: "object" as const,
        properties: {
          direction: {
            type: "string",
            enum: ["next", "previous"],
            description: "Direction (default: next)",
          },
        },
      },
      handler: async (args: { direction?: string }) => {
        const direction = args.direction || "next";
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var posTicks = parseFloat(seq.getPlayerPosition().ticks);
          var editPoints = [];

          function collectPoints(tracks) {
            for (var t = 0; t < tracks.numTracks; t++) {
              for (var c = 0; c < tracks[t].clips.numItems; c++) {
                editPoints.push(parseFloat(tracks[t].clips[c].start.ticks));
                editPoints.push(parseFloat(tracks[t].clips[c].end.ticks));
              }
            }
          }

          collectPoints(seq.videoTracks);
          collectPoints(seq.audioTracks);

          editPoints.sort(function(a, b) { return a - b; });
          var unique = [];
          for (var i = 0; i < editPoints.length; i++) {
            if (unique.length === 0 || editPoints[i] !== unique[unique.length - 1]) unique.push(editPoints[i]);
          }

          var found = null;
          if ("${direction}" === "next") {
            for (var i = 0; i < unique.length; i++) {
              if (unique[i] > posTicks + 1) { found = unique[i]; break; }
            }
          } else {
            for (var i = unique.length - 1; i >= 0; i--) {
              if (unique[i] < posTicks - 1) { found = unique[i]; break; }
            }
          }

          if (found === null) return __error("No " + "${direction}" + " edit point found");

          seq.setPlayerPosition("" + found);

          return __result({ movedTo: __ticksToSeconds("" + found), direction: "${direction}" });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_project_scratch_disk: {
      description: "Set the project's scratch disk paths for captured video, audio, and previews.",
      parameters: {
        type: "object" as const,
        properties: {
          captured_video: {
            type: "string",
            description: "Path for captured video",
          },
          captured_audio: {
            type: "string",
            description: "Path for captured audio",
          },
          video_previews: {
            type: "string",
            description: "Path for video previews",
          },
          audio_previews: {
            type: "string",
            description: "Path for audio previews",
          },
        },
      },
      handler: async (args: { captured_video?: string; captured_audio?: string; video_previews?: string; audio_previews?: string }) => {
        // Bug #108 fix (v1.2.24): all 4 disk args are optional in the schema,
        // so an empty call like set_project_scratch_disk() would hit every
        // conditional empty, return success with set={} and no warning — easy
        // UX trap. Reject up-front when no path is provided.
        if (!args.captured_video && !args.captured_audio && !args.video_previews && !args.audio_previews) {
          return {
            success: false,
            error: "set_project_scratch_disk: at least one disk path is required (captured_video, captured_audio, video_previews, or audio_previews).",
          };
        }
        const script = buildToolScript(`
          // Bug #103 fix (v1.2.21): previously every setScratchDiskPath error was
          // silently swallowed, so the response was empty {} regardless of outcome.
          // Try numeric-enum (legacy) then string-enum (Adobe 2020+) and surface
          // every failure so the tester can see why the API is rejecting.
          var project = app.project;
          if (!project) return __error("No project open");
          if (typeof project.setScratchDiskPath !== "function") {
            // Sweep #18 fix (v1.2.23): switch to __result({failed:true}).
            return __result({
              failed: true,
              tool: "set_project_scratch_disk",
              error: "project.setScratchDiskPath is not a function in this Premiere build (removed in 25.4).",
              probe: { typeOfFn: typeof project.setScratchDiskPath }
            });
          }

          // Adobe 2020+ replaced integer disk-type codes with string constants.
          // Try numeric first (legacy), fall back to the string equivalent.
          var DISK_NUM = { capturedVideo: 0, capturedAudio: 1, videoPreviews: 2, audioPreviews: 3 };
          var DISK_STR = {
            capturedVideo: "ScratchDiskType.PrCapturedVideoDiskType",
            capturedAudio: "ScratchDiskType.PrCapturedAudioDiskType",
            videoPreviews: "ScratchDiskType.PrVideoPreviewDiskType",
            audioPreviews: "ScratchDiskType.PrAudioPreviewDiskType"
          };

          function setOne(key, path) {
            var errs = [];
            try { project.setScratchDiskPath(path, DISK_NUM[key]); return { ok: true, signature: "numeric(" + DISK_NUM[key] + ")" }; }
            catch(eNum) { errs.push("numeric: " + eNum.toString()); }
            try { project.setScratchDiskPath(path, DISK_STR[key]); return { ok: true, signature: "string(" + DISK_STR[key] + ")" }; }
            catch(eStr) { errs.push("string: " + eStr.toString()); }
            return { ok: false, errors: errs };
          }

          var set = {};
          var failed = {};
          ${args.captured_video ? `(function(){ var r = setOne("capturedVideo", "${escapeForExtendScript(args.captured_video)}"); if (r.ok) set.capturedVideo = { path: "${escapeForExtendScript(args.captured_video)}", signature: r.signature }; else failed.capturedVideo = r.errors; })();` : ""}
          ${args.captured_audio ? `(function(){ var r = setOne("capturedAudio", "${escapeForExtendScript(args.captured_audio)}"); if (r.ok) set.capturedAudio = { path: "${escapeForExtendScript(args.captured_audio)}", signature: r.signature }; else failed.capturedAudio = r.errors; })();` : ""}
          ${args.video_previews ? `(function(){ var r = setOne("videoPreviews", "${escapeForExtendScript(args.video_previews)}"); if (r.ok) set.videoPreviews = { path: "${escapeForExtendScript(args.video_previews)}", signature: r.signature }; else failed.videoPreviews = r.errors; })();` : ""}
          ${args.audio_previews ? `(function(){ var r = setOne("audioPreviews", "${escapeForExtendScript(args.audio_previews)}"); if (r.ok) set.audioPreviews = { path: "${escapeForExtendScript(args.audio_previews)}", signature: r.signature }; else failed.audioPreviews = r.errors; })();` : ""}

          var nSet = 0; for (var k in set) if (set.hasOwnProperty(k)) nSet++;
          var nFailed = 0; for (var k2 in failed) if (failed.hasOwnProperty(k2)) nFailed++;
          if (nSet === 0 && nFailed > 0) {
            // Sweep #18 fix (v1.2.23): __error → __result({failed:true}) so the
            // per-disk failure detail reaches the tester for v1.2.24+ enum work.
            return __result({
              failed: true,
              tool: "set_project_scratch_disk",
              error: "every setScratchDiskPath call was rejected (both numeric and string disk-type forms).",
              failedDetail: failed
            });
          }
          return __result({ set: set, failedDetail: nFailed > 0 ? failed : undefined });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_project_scratch_disks: {
      description: "Get the current scratch disk paths for the project.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          // Bug #103 fix (v1.2.21): silent catch was returning empty {}. Try
          // numeric-enum then string-enum, surface per-disk errors when both fail.
          var project = app.project;
          if (!project) return __error("No project open");
          if (typeof project.getScratchDiskPath !== "function") {
            // Sweep #18 fix (v1.2.23): switch to __result({failed:true}). The
            // tester confirmed this branch fires on 25.4 (API removed) — surface
            // it cleanly instead of as a thrown error.
            return __result({
              failed: true,
              tool: "get_project_scratch_disks",
              error: "project.getScratchDiskPath is not a function in this Premiere build (removed in 25.4).",
              probe: { typeOfFn: typeof project.getScratchDiskPath }
            });
          }

          var DISK_NUM = { capturedVideo: 0, capturedAudio: 1, videoPreviews: 2, audioPreviews: 3 };
          var DISK_STR = {
            capturedVideo: "ScratchDiskType.PrCapturedVideoDiskType",
            capturedAudio: "ScratchDiskType.PrCapturedAudioDiskType",
            videoPreviews: "ScratchDiskType.PrVideoPreviewDiskType",
            audioPreviews: "ScratchDiskType.PrAudioPreviewDiskType"
          };

          function getOne(key) {
            var errs = [];
            try { var p = project.getScratchDiskPath(DISK_NUM[key]); return { ok: true, path: p, signature: "numeric(" + DISK_NUM[key] + ")" }; }
            catch(eNum) { errs.push("numeric: " + eNum.toString()); }
            try { var p2 = project.getScratchDiskPath(DISK_STR[key]); return { ok: true, path: p2, signature: "string(" + DISK_STR[key] + ")" }; }
            catch(eStr) { errs.push("string: " + eStr.toString()); }
            return { ok: false, errors: errs };
          }

          var disks = {};
          var failed = {};
          var keys = ["capturedVideo", "capturedAudio", "videoPreviews", "audioPreviews"];
          for (var i = 0; i < keys.length; i++) {
            var r = getOne(keys[i]);
            if (r.ok) disks[keys[i]] = { path: r.path, signature: r.signature };
            else failed[keys[i]] = r.errors;
          }

          var nGot = 0; for (var k in disks) if (disks.hasOwnProperty(k)) nGot++;
          var nFailed = 0; for (var k2 in failed) if (failed.hasOwnProperty(k2)) nFailed++;
          if (nGot === 0 && nFailed > 0) {
            // Sweep #18 fix (v1.2.23): __error → __result({failed:true}).
            return __result({
              failed: true,
              tool: "get_project_scratch_disks",
              error: "every getScratchDiskPath call was rejected (both numeric and string disk-type forms).",
              failedDetail: failed
            });
          }
          return __result({ disks: disks, failedDetail: nFailed > 0 ? failed : undefined });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    nest_clips: {
      description:
        "Nest selected clips into a nested sequence. Select the clips first, then call this tool. " +
        "Bug #127 fix: the old handler collected selected clips only to length-check them, then called `seq.createSubsequence(true)` — which does NOT nest the selection (it creates a standalone subsequence in the project bin from the in/out range and leaves the timeline untouched), yet always returned `nested:true`. Now probes a QE DOM nest path, calls `createSubsequence` only as a read-back-verified fallback (timeline clip count must actually drop), and returns an honest `nested:false`+`failed:true`+`error` when no path genuinely nests the timeline.",
      parameters: {
        type: "object" as const,
        properties: {
          name: {
            type: "string",
            description: "Name for the nested sequence",
          },
        },
        required: ["name"],
      },
      handler: async (args: { name: string }) => {
        const script = buildToolScript(`
          // Bug #127 fix (v1.2.32): old handler called seq.createSubsequence(true)
          // and returned nested:true unconditionally. createSubsequence is NOT
          // the nest API — it builds a standalone subsequence in the bin from
          // the in/out range and leaves the timeline's clips in place, so the
          // tool reported a nest that never happened (and ignored \`name\`).
          // New flow: count timeline clips before, probe a QE nest path, then
          // try createSubsequence as a verified fallback (a real nest drops the
          // timeline clip count). If nothing verifiably nests, return an honest
          // failure instead of a fake nested:true.
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          // Collect selected clips (also used for the length-0 guard).
          var selected = [];
          function getSelected(tracks) {
            for (var t = 0; t < tracks.numTracks; t++) {
              for (var c = 0; c < tracks[t].clips.numItems; c++) {
                if (tracks[t].clips[c].isSelected()) selected.push(tracks[t].clips[c]);
              }
            }
          }
          getSelected(seq.videoTracks);
          getSelected(seq.audioTracks);
          if (selected.length === 0) return __error("No clips selected. Select clips first.");

          // Total timeline clip count — a real nest replaces N selected clips
          // with 1 nested-sequence clip, so this number must drop.
          function totalClips() {
            var n = 0;
            for (var vt = 0; vt < seq.videoTracks.numTracks; vt++) n += seq.videoTracks[vt].clips.numItems;
            for (var at = 0; at < seq.audioTracks.numTracks; at++) n += seq.audioTracks[at].clips.numItems;
            return n;
          }
          var clipsBefore = totalClips();

          var attempts = [];
          var signature = null;
          var newSeq = null;

          // Probe 1 — QE DOM. No nest command is documented for QE on PPro
          // 25.4; probe defensively in case a build exposes one.
          try {
            app.enableQE();
            var qeSeq = (typeof qe !== "undefined" && qe.project) ? qe.project.getActiveSequence() : null;
            if (qeSeq && typeof qeSeq.nestSelection === "function") {
              qeSeq.nestSelection();
              if (totalClips() < clipsBefore) signature = "qe.sequence.nestSelection()";
              else attempts.push("qe.nestSelection(): timeline clip count unchanged");
            } else {
              attempts.push("QE DOM: no nest method exposed (qeSeq.nestSelection unavailable)");
            }
          } catch (eQE) { attempts.push("QE nest probe: " + eQE.toString()); }

          // Probe 2 — Sequence.createSubsequence, read-back verified. Only
          // counts as a nest if the timeline clip count actually dropped.
          if (!signature) {
            try {
              if (typeof seq.createSubsequence === "function") {
                newSeq = seq.createSubsequence(true);
                if (totalClips() < clipsBefore) {
                  signature = "Sequence.createSubsequence(true)";
                } else {
                  attempts.push("createSubsequence(true): timeline unchanged (clipCount " + clipsBefore + "→" + totalClips() + ") — created a standalone subsequence in the bin, did NOT nest the timeline");
                }
              } else {
                attempts.push("seq.createSubsequence unavailable (typeof=" + (typeof seq.createSubsequence) + ")");
              }
            } catch (eCS) { attempts.push("createSubsequence(true): " + eCS.toString()); }
          }

          var clipsAfter = totalClips();
          var nested = (signature !== null);

          if (!nested) {
            return __result({
              nested: false,
              failed: true,
              tool: "nest_clips",
              name: "${escapeForExtendScript(args.name)}",
              selectedCount: selected.length,
              clipCountBefore: clipsBefore,
              clipCountAfter: clipsAfter,
              attempts: attempts,
              error: "nest_clips: nesting is not supported via ExtendScript/QE on this Premiere build. createSubsequence builds a standalone subsequence in the project bin from the in/out range but does NOT replace the selected timeline clips with a nested sequence, and QE DOM exposes no nest command.",
              workaround: "Nest manually in Premiere: select the clips on the timeline, then right-click → Nest…  (createSubsequence may have left an unused subsequence in the project bin — delete it if so)."
            });
          }

          // Real nest confirmed — rename the produced sequence to the request.
          var renamed = false;
          if (newSeq) {
            try { newSeq.name = "${escapeForExtendScript(args.name)}"; renamed = true; } catch (eR) {}
          }
          // Bug #138 family (v1.2.37): surface newSequenceId + newItemNodeId of the
          // ProjectItem so callers can chain rename_project_item / move_item_to_bin.
          var newSequenceId = newSeq ? newSeq.sequenceID : null;
          var newItemNodeId = null;
          var newItemName = null;
          if (newSeq) {
            try {
              var pi = newSeq.projectItem;
              if (pi) { newItemNodeId = pi.nodeId; newItemName = pi.name; }
            } catch (eSP) {}
          }
          return __result({
            nested: true,
            name: "${escapeForExtendScript(args.name)}",
            renamed: renamed,
            signature: signature,
            selectedCount: selected.length,
            clipCountBefore: clipsBefore,
            clipCountAfter: clipsAfter,
            attempts: attempts,
            newSequenceId: newSequenceId,
            newItemNodeId: newItemNodeId,
            newItemName: newItemName
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_sequence_count: {
      description: "Get the total number of sequences in the project.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var project = app.project;
          if (!project) return __error("No project open");
          return __result({ count: project.sequences.numSequences });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_total_clip_count: {
      description: "Get the total number of clips across all tracks in the active sequence.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var video = 0, audio = 0;
          for (var t = 0; t < seq.videoTracks.numTracks; t++) video += seq.videoTracks[t].clips.numItems;
          for (var t = 0; t < seq.audioTracks.numTracks; t++) audio += seq.audioTracks[t].clips.numItems;

          return __result({ videoClips: video, audioClips: audio, total: video + audio });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    match_frame: {
      description: "Get source media info for the frame at the current playhead on a specific track. Useful for match frame operations.",
      parameters: {
        type: "object" as const,
        properties: {
          track_type: {
            type: "string",
            enum: ["video", "audio"],
            description: "Track type (default: video)",
          },
          track_index: {
            type: "number",
            description: "Track index (default: 0)",
          },
        },
      },
      handler: async (args: { track_type?: string; track_index?: number }) => {
        const trackType = args.track_type || "video";
        const trackIndex = args.track_index ?? 0;
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var tracks = ${trackType === "video" ? "seq.videoTracks" : "seq.audioTracks"};
          if (${trackIndex} >= tracks.numTracks) return __error("Track index out of range");

          var posTicks = parseFloat(seq.getPlayerPosition().ticks);
          var track = tracks[${trackIndex}];
          var found = null;

          for (var c = 0; c < track.clips.numItems; c++) {
            var clip = track.clips[c];
            if (parseFloat(clip.start.ticks) <= posTicks && parseFloat(clip.end.ticks) > posTicks) {
              found = clip;
              break;
            }
          }

          if (!found) return __error("No clip at playhead on ${trackType} track ${trackIndex}");

          var offsetTicks = posTicks - parseFloat(found.start.ticks) + parseFloat(found.inPoint.ticks);

          var result = {
            clipName: found.name,
            clipNodeId: found.nodeId,
            timelineSeconds: __ticksToSeconds("" + posTicks),
            sourceSeconds: __ticksToSeconds("" + offsetTicks)
          };

          try {
            var src = found.projectItem;
            if (src) {
              result.sourceNodeId = src.nodeId;
              result.sourceName = src.name;
              try { result.sourceMediaPath = src.getMediaPath(); } catch(e) {}
            }
          } catch(e) {}

          return __result(result);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
  };
}
