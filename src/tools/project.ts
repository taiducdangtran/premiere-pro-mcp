import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";
import { existsSync } from "node:fs";

export function getProjectTools(bridgeOptions: BridgeOptions) {
  return {
    save_project: {
      description: "Save the current Premiere Pro project",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var project = app.project;
          if (!project) return __error("No project is open");
          project.save();
          return __result({ saved: true, name: project.name, path: project.path });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    save_project_as: {
      description: "Save the current project to a new location",
      parameters: {
        type: "object" as const,
        properties: {
          path: {
            type: "string",
            description: "Full file path to save the project to (e.g., '/Users/me/projects/MyProject.prproj')",
          },
        },
        required: ["path"],
      },
      handler: async (args: { path: string }) => {
        const script = buildToolScript(`
          var project = app.project;
          if (!project) return __error("No project is open");
          project.saveAs("${escapeForExtendScript(args.path)}");
          return __result({ saved: true, path: "${escapeForExtendScript(args.path)}" });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    open_project: {
      description: "Open a Premiere Pro project file",
      parameters: {
        type: "object" as const,
        properties: {
          path: {
            type: "string",
            description: "Full file path to the .prproj file",
          },
        },
        required: ["path"],
      },
      handler: async (args: { path: string }) => {
        const script = buildToolScript(`
          // Suppress the implicit "Save changes before closing?" modal that pops when
          // openDocument replaces a project with unsaved edits (same Bug #70 class as
          // close_project — otherwise the bridge hangs until the dialog is dismissed).
          return __withDialogsSuppressed(function() {
            app.openDocument("${escapeForExtendScript(args.path)}");
            var project = app.project;
            return __result({ opened: true, name: project.name, path: project.path });
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_active_sequence: {
      description: "Set the active sequence by name or ID",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: {
            type: "string",
            description: "Sequence name or ID to make active",
          },
        },
        required: ["sequence_id"],
      },
      handler: async (args: { sequence_id: string }) => {
        const script = buildToolScript(`
          var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}");
          if (!seq) return __error("Sequence not found: ${escapeForExtendScript(args.sequence_id)}");
          app.project.activeSequence = seq;
          return __result({ active: true, name: seq.name, id: seq.sequenceID });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    undo: {
      description: "Undo the last action in Premiere Pro",
      parameters: {
        type: "object" as const,
        properties: {
          count: {
            type: "number",
            description: "Number of times to undo (default: 1)",
          },
        },
      },
      handler: async (args: { count?: number }) => {
        const count = args.count || 1;
        const script = buildToolScript(`
          // Bug #101 (v1.2.23 pin): sweep #18 confirmed qe.project.undo is the
          // only working path on Premiere 25.4. v1.2.22 probed five paths;
          // pinned to the single working one.
          // Bug #105/#106 fix (v1.2.24): both failure branches return
          // __result({failed:true,...}) so the probe + lastError survive the
          // MCP transport (the prior __error({obj}) shape risked flattening).
          // Partial-success branch (undone > 0 but < requested) now surfaces
          // lastError + partial:true so callers see why the loop stopped early.
          app.enableQE();
          if (!qe || !qe.project || typeof qe.project.undo !== "function") {
            return __result({
              failed: true,
              tool: "undo",
              error: "undo API unavailable: qe.project.undo is missing in this Premiere build (verified missing in pre-25.4 builds; required for sweep #18 path).",
              available: false,
              workaround: "Press Cmd/Ctrl+Z in the Premiere UI manually.",
              probe: { qeProjectUndo: qe && qe.project ? typeof qe.project.undo : "qe.project missing" }
            });
          }
          var undone = 0;
          var lastError = null;
          for (var i = 0; i < ${count}; i++) {
            try { qe.project.undo(); undone++; }
            catch(e) { lastError = e.toString(); break; }
          }
          if (undone === 0) {
            return __result({
              failed: true,
              tool: "undo",
              error: "undo: qe.project.undo threw on the first call.",
              undone: 0,
              lastError: lastError,
              workaround: "Press Cmd/Ctrl+Z in the Premiere UI manually."
            });
          }
          var partial = undone < ${count};
          return __result({
            undone: undone,
            method: "qe.project.undo",
            requestedCount: ${count},
            partial: partial,
            lastError: partial ? lastError : null
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    consolidate_duplicates: {
      description: "Consolidate duplicate project items",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          app.project.consolidateDuplicates();
          return __result({ consolidated: true });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    create_project: {
      description: "Create a new Premiere Pro project at the specified path",
      parameters: {
        type: "object" as const,
        properties: {
          path: {
            type: "string",
            description: "Full file path for the new .prproj file",
          },
        },
        required: ["path"],
      },
      handler: async (args: { path: string }) => {
        const script = buildToolScript(`
          // Suppress the implicit unsaved-changes save prompt when newProject replaces
          // an open project with unsaved edits (same Bug #70 class as close_project).
          return __withDialogsSuppressed(function() {
            app.newProject("${escapeForExtendScript(args.path)}");
            var project = app.project;
            if (!project) return __error("Failed to create project");
            return __result({ created: true, name: project.name, path: project.path });
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    close_project: {
      description: "Close the current Premiere Pro project",
      parameters: {
        type: "object" as const,
        properties: {
          save_first: {
            type: "boolean",
            description: "Whether to save before closing (default: true)",
          },
        },
      },
      handler: async (args: { save_first?: boolean }) => {
        const save = args.save_first !== false;
        const script = buildToolScript(`
          var project = app.project;
          if (!project) return __error("No project is open");
          var name = project.name;
          // Suppress "Save before closing?" dialog (Bug #70). When save_first=false we
          // explicitly tell closeDocument to discard; the dialog suppression also covers
          // any "Are you sure?" follow-up prompt 25.4 may bring up.
          return __withDialogsSuppressed(function() {
            project.closeDocument(${save ? "1" : "0"}, ${save ? "0" : "0"});
            return __result({ closed: true, name: name, saved: ${save} });
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    import_ae_comps: {
      description: "Import After Effects compositions from an .aep file",
      parameters: {
        type: "object" as const,
        properties: {
          ae_project_path: {
            type: "string",
            description: "Full path to the .aep file",
          },
          comp_names: {
            type: "array",
            description: "Array of composition names to import. If omitted, imports all comps.",
          },
          target_bin: {
            type: "string",
            description: "Target bin name or node ID (optional)",
          },
        },
        required: ["ae_project_path"],
      },
      handler: async (args: { ae_project_path: string; comp_names?: string[]; target_bin?: string }) => {
        const binLookup = args.target_bin
          ? `var targetBin = __findProjectItem("${escapeForExtendScript(args.target_bin)}"); if (!targetBin) return __error("Bin not found");`
          : `var targetBin = app.project.rootItem;`;

        if (args.comp_names && args.comp_names.length > 0) {
          const comps = args.comp_names.map(c => `"${escapeForExtendScript(c)}"`).join(", ");
          const script = buildToolScript(`
            ${binLookup}
            app.project.importAEComps("${escapeForExtendScript(args.ae_project_path)}", [${comps}], targetBin);
            return __result({ imported: true, comps: [${comps}] });
          `);
          return sendCommand(script, bridgeOptions);
        } else {
          const script = buildToolScript(`
            ${binLookup}
            app.project.importAllAEComps("${escapeForExtendScript(args.ae_project_path)}", targetBin);
            return __result({ imported: true, allComps: true });
          `);
          return sendCommand(script, bridgeOptions);
        }
      },
    },

    delete_bin: {
      description:
        "Delete a bin (folder) from the project panel. " +
        "Bug #137 fix (v1.2.36): now read-back verifies the bin's nodeId really left the project tree (previously returned deleted:true blindly on any non-throw from deleteBin). " +
        "Also surfaces `persistedToDisk` — like delete_sequence, deleteBin is in-memory only; pass `auto_save:true` to call app.project.save() immediately after so the change survives a host/bridge restart.",
      parameters: {
        type: "object" as const,
        properties: {
          bin_id: {
            type: "string",
            description: "Name or node ID of the bin to delete",
          },
          auto_save: {
            type: "boolean",
            description: "If true, call app.project.save() after delete so the change persists across bridge/host restart. Default false.",
          },
        },
        required: ["bin_id"],
      },
      handler: async (args: { bin_id: string; auto_save?: boolean }) => {
        const autoSave = args.auto_save === true;
        const script = buildToolScript(`
          var bin = __findProjectItem("${escapeForExtendScript(args.bin_id)}");
          if (!bin) return __error("Bin not found: ${escapeForExtendScript(args.bin_id)}");
          if (bin.type !== 2) return __error("Item is not a bin");
          var name = bin.name;
          var nodeId = bin.nodeId;

          // Bug #137: snapshot recursive tree count so read-back can verify the
          // nodeId really left. deleteBin is silent — never throws on no-op.
          function __countItems(root) {
            if (!root || !root.children) return 0;
            var n = 0;
            for (var i = 0; i < root.children.numItems; i++) {
              n++;
              var c = root.children[i];
              if (c && c.type === 2) n += __countItems(c);
            }
            return n;
          }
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

          var beforeCount = __countItems(app.project.rootItem);

          try { bin.deleteBin(); } catch (eDel) {
            return __error("deleteBin threw: " + eDel.toString());
          }

          var afterCount = __countItems(app.project.rootItem);
          var stillPresent = __containsNode(app.project.rootItem, nodeId);
          if (stillPresent || afterCount >= beforeCount) {
            return __error({
              reason: "delete_bin: read-back failed — bin still in project tree after deleteBin",
              itemCountBefore: beforeCount,
              itemCountAfter: afterCount,
              stillPresent: stillPresent,
              binNodeId: nodeId,
              name: name
            });
          }

          var persistedToDisk = false;
          var saveError = null;
          if (${autoSave ? "true" : "false"}) {
            try { app.project.save(); persistedToDisk = true; }
            catch (eSv) { saveError = eSv.toString(); }
          }

          var resp = {
            deleted: true,
            name: name,
            binNodeId: nodeId,
            itemCountBefore: beforeCount,
            itemCountAfter: afterCount,
            persistedToDisk: persistedToDisk
          };
          if (!persistedToDisk) {
            resp.warning = "Delete is in-memory only. Call save_project before any bridge/host restart, or pass auto_save:true, otherwise the bin will revive on reload.";
          }
          if (saveError) resp.saveError = saveError;
          return __result(resp);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    rename_bin: {
      description: "Rename a bin (folder) in the project panel",
      parameters: {
        type: "object" as const,
        properties: {
          bin_id: {
            type: "string",
            description: "Name or node ID of the bin to rename",
          },
          new_name: {
            type: "string",
            description: "New name for the bin",
          },
        },
        required: ["bin_id", "new_name"],
      },
      handler: async (args: { bin_id: string; new_name: string }) => {
        const script = buildToolScript(`
          var bin = __findProjectItem("${escapeForExtendScript(args.bin_id)}");
          if (!bin) return __error("Bin not found: ${escapeForExtendScript(args.bin_id)}");
          if (bin.type !== 2) return __error("Item is not a bin");
          var oldName = bin.name;
          bin.renameBin("${escapeForExtendScript(args.new_name)}");
          return __result({ renamed: true, oldName: oldName, newName: "${escapeForExtendScript(args.new_name)}" });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    create_smart_bin: {
      description: "Create a smart bin (search bin) in the project panel",
      parameters: {
        type: "object" as const,
        properties: {
          name: {
            type: "string",
            description: "Name for the smart bin",
          },
          query: {
            type: "string",
            description: "Search query for the smart bin",
          },
        },
        required: ["name", "query"],
      },
      handler: async (args: { name: string; query: string }) => {
        const script = buildToolScript(`
          app.project.rootItem.createSmartBin("${escapeForExtendScript(args.name)}", "${escapeForExtendScript(args.query)}");
          return __result({ created: true, name: "${escapeForExtendScript(args.name)}", query: "${escapeForExtendScript(args.query)}" });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    find_items_by_media_path: {
      description: "Find project items whose media path contains the given search string",
      parameters: {
        type: "object" as const,
        properties: {
          path_search: {
            type: "string",
            description: "Partial file path to search for",
          },
        },
        required: ["path_search"],
      },
      handler: async (args: { path_search: string }) => {
        const script = buildToolScript(`
          var root = app.project.rootItem;
          var matches = root.findItemsMatchingMediaPath("${escapeForExtendScript(args.path_search)}");
          var items = [];
          if (matches) {
            for (var i = 0; i < matches.length; i++) {
              items.push({
                nodeId: matches[i].nodeId,
                name: matches[i].name,
                type: __projectItemType(matches[i])
              });
            }
          }
          return __result({ count: items.length, items: items });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    start_batch_encode: {
      description: "Start encoding all items in the Adobe Media Encoder render queue",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          // Bug #118 fix (v1.2.27): add encoder availability pre-check for
          // parity with export.ts:241-242. Without this, AME uninstalled =
          // raw "Cannot read property 'startBatch' of undefined" throw.
          var encoder = app.encoder;
          if (!encoder) {
            return __error({
              reason: "Adobe Media Encoder not available",
              probe: { appEncoder: typeof app.encoder }
            });
          }
          encoder.startBatch();
          return __result({ started: true });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    add_custom_metadata_field: {
      description: "Add a custom metadata field to the project's metadata schema",
      parameters: {
        type: "object" as const,
        properties: {
          field_name: {
            type: "string",
            description: "Internal name for the metadata field",
          },
          field_label: {
            type: "string",
            description: "Display label for the field",
          },
          field_type: {
            type: "number",
            description: "Type of the field: 0 = Integer, 1 = Real, 2 = String, 3 = Boolean",
          },
        },
        required: ["field_name", "field_label", "field_type"],
      },
      handler: async (args: { field_name: string; field_label: string; field_type: number }) => {
        const script = buildToolScript(`
          app.project.addPropertyToProjectMetadataSchema("${escapeForExtendScript(args.field_name)}", "${escapeForExtendScript(args.field_label)}", ${args.field_type});
          return __result({ added: true, name: "${escapeForExtendScript(args.field_name)}", label: "${escapeForExtendScript(args.field_label)}" });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
    import_sequences: {
      description: "Import sequences from another Premiere Pro project file",
      parameters: {
        type: "object" as const,
        properties: {
          project_path: {
            type: "string",
            description: "Full path to the source .prproj file",
          },
          sequence_ids: {
            type: "array",
            description: "Array of sequence IDs to import from the source project. If omitted, all sequences are imported.",
          },
        },
        required: ["project_path"],
      },
      handler: async (args: { project_path: string; sequence_ids?: string[] }) => {
        if (typeof args.project_path === "string" && args.project_path.length > 0 && !existsSync(args.project_path)) {
          return {
            success: false,
            error: `import_sequences: project_path does not exist: ${args.project_path}`,
          };
        }
        const path = escapeForExtendScript(args.project_path);
        const ids = JSON.stringify(args.sequence_ids ?? []);
        const script = buildToolScript(`
          // Bug #93 (v1.2.23 pin): sweep #18 confirmed the 2-arg(path, ids)
          // signature works on Premiere 25.4. v1.2.21 probed four signatures;
          // pinned to the single working one. State diff still runs to detect
          // silent no-ops where the API accepts the call but adds nothing.
          var path = "${path}";
          var ids = ${ids};
          if (typeof app.project.importSequences !== "function") {
            return __result({
              failed: true,
              tool: "import_sequences",
              error: "app.project.importSequences is not a function in this Premiere build.",
              probe: { typeOfFn: typeof app.project.importSequences }
            });
          }
          var rootBefore = app.project.rootItem.children.numItems;
          try {
            app.project.importSequences(path, ids);
          } catch(e) {
            return __result({
              failed: true,
              tool: "import_sequences",
              error: "importSequences(path, ids) threw: " + e.toString(),
              signature: "2-arg(path, ids)",
              rootItemsBefore: rootBefore
            });
          }
          var rootAfter = app.project.rootItem.children.numItems;
          if (rootAfter === rootBefore) {
            return __result({
              failed: true,
              tool: "import_sequences",
              error: "API call accepted but no project items were added. Likely sequence_ids did not match any sequence in the source project, or the source file is invalid.",
              signature: "2-arg(path, ids)",
              rootItemsBefore: rootBefore,
              rootItemsAfter: rootAfter,
              rootItemsAdded: 0
            });
          }
          return __result({
            imported: true,
            signature: "2-arg(path, ids)",
            sequenceIds: ids,
            rootItemsBefore: rootBefore,
            rootItemsAfter: rootAfter,
            rootItemsAdded: rootAfter - rootBefore
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    create_bars_and_tone: {
      description: "Create a Bars and Tone synthetic media item in the project (useful for leader/calibration)",
      parameters: {
        type: "object" as const,
        properties: {
          width: {
            type: "number",
            description: "Frame width in pixels (default: 1920)",
          },
          height: {
            type: "number",
            description: "Frame height in pixels (default: 1080)",
          },
          timebase: {
            type: "string",
            description: "Timebase as ticks-per-second string (default uses sequence timebase)",
          },
          name: {
            type: "string",
            description: "Name for the bars and tone item (default: 'Bars and Tone')",
          },
        },
      },
      handler: async (args: { width?: number; height?: number; timebase?: string; name?: string }) => {
        const w = args.width ?? 1920;
        const h = args.height ?? 1080;
        const name = args.name ?? "Bars and Tone";
        const script = buildToolScript(`
          // Bug #95 fix history:
          // - v1.2.20: legacy signatures 4-arg / 7-arg / 8-arg — all rejected on 25.4 and 26.2.2.
          // - v1.2.48 (Sweep #40): probe found Premiere 26.2.2 ships a NEW 0-arg signature
          //   \`app.project.newBarsAndTone()\` that pulls width/height/timebase/sampleRate
          //   from the active sequence preset. width/height/timebase params on this wrapper
          //   are honored only via post-create rename when supported; for full control
          //   the user must build a custom sequence preset.
          // Wrapper now attempts 0-arg first (modern path), falls back to legacy arities
          // for builds where the new signature is rejected.
          var seq = app.project.activeSequence;
          var wantedName = "${escapeForExtendScript(name)}";
          var w = ${w};
          var h = ${h};
          var timebase = ${args.timebase ? `"${escapeForExtendScript(args.timebase)}"` : `(seq && seq.timebase) ? seq.timebase : "254016000000"`};
          var par = 1.0;
          var fields = 0;
          var sampleRate = 48000;
          var channelType = 1;
          var fnLength = (typeof app.project.newBarsAndTone === "function") ? app.project.newBarsAndTone.length : null;
          var attempts = [];

          function trySig(label, fn) {
            try { fn(); attempts.push(label + ": OK"); return label; }
            catch(e) { attempts.push(label + ": " + e.toString()); return null; }
          }

          var beforeIds = {};
          try {
            for (var bi = 0; bi < app.project.rootItem.children.numItems; bi++) {
              beforeIds[app.project.rootItem.children[bi].nodeId] = true;
            }
          } catch (eS) {}

          var sig = null;
          // 0-arg (Premiere 26.2.2 — verified working via Sweep #40 probe):
          //   uses active sequence preset for resolution/timebase/audio; ignores w/h/timebase args.
          if (!sig) sig = trySig("0-arg() [modern, uses active seq preset]", function() {
            app.project.newBarsAndTone();
          });
          // 4-arg (pre-2018): (width, height, timebase, name)
          if (!sig) sig = trySig("4-arg(w,h,timebase,name)", function() {
            app.project.newBarsAndTone(w, h, timebase, wantedName);
          });
          // 8-arg (2020+): (width, height, par, timebase, fields, sampleRate, channelType, name)
          if (!sig) sig = trySig("8-arg(w,h,par,timebase,fields,rate,chan,name)", function() {
            app.project.newBarsAndTone(w, h, par, timebase, fields, sampleRate, channelType, wantedName);
          });
          // 7-arg (2018+): (width, height, par, fields, timebase, sampleRate, name)
          if (!sig) sig = trySig("7-arg(w,h,par,fields,timebase,rate,name)", function() {
            app.project.newBarsAndTone(w, h, par, fields, timebase, sampleRate, wantedName);
          });

          if (!sig) {
            return __result({
              failed: true,
              tool: "create_bars_and_tone",
              error: "every known newBarsAndTone signature was rejected by this Premiere build.",
              fnLength: fnLength,
              attempts: attempts
            });
          }

          // Identify the new item (added since snapshot).
          var newItemNodeId = null;
          var newItemName = null;
          var newItemRef = null;
          try {
            for (var ai = 0; ai < app.project.rootItem.children.numItems; ai++) {
              var c = app.project.rootItem.children[ai];
              if (!beforeIds[c.nodeId]) { newItemNodeId = c.nodeId; newItemName = c.name; newItemRef = c; break; }
            }
          } catch (eA) {}

          // Rename if 0-arg path was used (Adobe defaulted to "Bars and Tone")
          // and caller asked for a custom name.
          var renamed = false;
          if (newItemRef && wantedName !== "Bars and Tone" && newItemName !== wantedName) {
            try { newItemRef.name = wantedName; newItemName = newItemRef.name; renamed = true; }
            catch(eR) { /* keep default name */ }
          }

          return __result({
            created: true,
            name: newItemName,
            requestedName: wantedName,
            renamed: renamed,
            width: w,
            height: h,
            signature: sig,
            fnLength: fnLength,
            newItemNodeId: newItemNodeId,
            newItemName: newItemName,
            note: (sig && sig.indexOf("0-arg") === 0) ? "0-arg path: width/height/timebase come from active sequence preset, not from these args." : null
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    build_intro_sequence: {
      description:
        "Orchestrator (Phase 3, P1 from docs/plans/archive/orchestrators-proposal.md candidate #1): TGLT's standard intro chain — optional bars-and-tone leader + logo reveal MOGRT + brand/product title MOGRT (with text written into a named slot) + optional BGM with fade-in + transition into scene 1. Single atomic ExtendScript: each step is best-effort and honest-fails independently (response surfaces which steps landed). Common to all 3 styles (A showcase / B presenter / C TVC). " +
        "Asset paths are explicit — caller resolves logo/title MOGRT and BGM via `tglt-asset-library` query first (see SKILL.md). The wrapper does NOT auto-route by brand to keep the v1 surface small and predictable.",
      parameters: {
        type: "object" as const,
        properties: {
          start_seconds: { type: "number", description: "Where the intro starts on the active sequence timeline (default 0)." },
          logo_mogrt_path: { type: "string", description: "Absolute path to the logo-reveal .mogrt (required when include_logo=true). Skip with empty string." },
          logo_offset_seconds: { type: "number", description: "Offset from start_seconds where the logo appears (default 0)." },
          title_mogrt_path: { type: "string", description: "Absolute path to the brand/product title .mogrt." },
          title_text: { type: "string", description: "Text to write into the title MOGRT's text slot." },
          title_slot_name: { type: "string", description: "Display name of the text property on the title MOGRT (default 'Source Text'; many TGLT MOGRTs use 'Text 01')." },
          title_offset_seconds: { type: "number", description: "Offset from start_seconds where the title appears (default 2)." },
          video_track: { type: "number", description: "Target video track index (0-based, default 1 = V2 — V1 reserved for scene content)." },
          include_bars_tone: { type: "boolean", description: "If true, place a bars-and-tone leader at start_seconds for broadcast/cinema spec (default false)." },
          bars_tone_offset_seconds: { type: "number", description: "Offset from start_seconds for the bars (default 0)." },
          bars_tone_duration_seconds: { type: "number", description: "How long the bars hold before logo (default 1.5)." },
          bgm_path: { type: "string", description: "Optional BGM file path. Empty string = no BGM placed." },
          bgm_audio_track: { type: "number", description: "BGM audio track index (default 3 = A4)." },
          bgm_fade_in_seconds: { type: "number", description: "BGM fade-in ramp duration (default 1)." },
          end_transition_name: { type: "string", description: "Transition at intro end (default 'Cross Dissolve'). Pass empty string to skip." },
          end_transition_at_seconds: { type: "number", description: "Sequence time where the transition out of the intro lands (default = start_seconds + 8). A clip on video_track must end at this time for the transition to attach." },
        },
        required: ["title_mogrt_path", "title_text"],
      },
      handler: async (args: {
        start_seconds?: number;
        logo_mogrt_path?: string;
        logo_offset_seconds?: number;
        title_mogrt_path: string;
        title_text: string;
        title_slot_name?: string;
        title_offset_seconds?: number;
        video_track?: number;
        include_bars_tone?: boolean;
        bars_tone_offset_seconds?: number;
        bars_tone_duration_seconds?: number;
        bgm_path?: string;
        bgm_audio_track?: number;
        bgm_fade_in_seconds?: number;
        end_transition_name?: string;
        end_transition_at_seconds?: number;
      }) => {
        const start = args.start_seconds ?? 0;
        const logoPath = args.logo_mogrt_path ?? "";
        const logoOff = args.logo_offset_seconds ?? 0;
        const titleSlot = args.title_slot_name ?? "Source Text";
        const titleOff = args.title_offset_seconds ?? 2;
        const vTrack = args.video_track ?? 1;
        const incBars = args.include_bars_tone === true;
        const barsOff = args.bars_tone_offset_seconds ?? 0;
        const bgmPath = args.bgm_path ?? "";
        const bgmTrack = args.bgm_audio_track ?? 3;
        const bgmFade = args.bgm_fade_in_seconds ?? 1;
        const endTrans = args.end_transition_name ?? "Cross Dissolve";
        const endTransAt = args.end_transition_at_seconds ?? (start + 8);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var startSec = ${start};
          var vTrack = ${vTrack};
          var steps = {};

          // ---- Step 1: bars-and-tone (optional) ----
          if (${incBars}) {
            try {
              var rootBefore = app.project.rootItem.children.numItems;
              app.project.newBarsAndTone();
              var rootAfter = app.project.rootItem.children.numItems;
              if (rootAfter > rootBefore) {
                var barsItem = app.project.rootItem.children[rootAfter - 1];
                var tlT = new Time(); tlT.seconds = startSec + ${barsOff};
                seq.overwriteClip(barsItem, tlT.ticks, vTrack, 0);
                steps.barsTone = { placed: true, atSeconds: startSec + ${barsOff}, itemName: barsItem.name, nodeId: barsItem.nodeId };
              } else {
                steps.barsTone = { placed: false, error: "newBarsAndTone returned but no new item appeared" };
              }
            } catch(eBT) { steps.barsTone = { placed: false, error: "threw: " + eBT.toString() }; }
          } else {
            steps.barsTone = { skipped: true };
          }

          // ---- Step 2: logo MOGRT (optional) ----
          var logoPath = "${escapeForExtendScript(logoPath)}";
          if (logoPath) {
            try {
              var logoStartSec = startSec + ${logoOff};
              var logoStart = new Time(); logoStart.seconds = logoStartSec;
              var logoMogrt = seq.importMGT(logoPath, logoStart.ticks, vTrack, 0);
              steps.logo = logoMogrt ? { placed: true, atSeconds: logoStartSec, nodeId: logoMogrt.nodeId } : { placed: false, error: "importMGT returned null" };
            } catch(eL) { steps.logo = { placed: false, error: "threw: " + eL.toString() }; }
          } else {
            steps.logo = { skipped: true, reason: "no logo_mogrt_path" };
          }

          // ---- Step 3: title MOGRT + text slot ----
          var titlePath = "${escapeForExtendScript(args.title_mogrt_path)}";
          var titleSlot = "${escapeForExtendScript(titleSlot)}";
          var titleText = "${escapeForExtendScript(args.title_text)}";
          try {
            var titleStartSec = startSec + ${titleOff};
            var titleStart = new Time(); titleStart.seconds = titleStartSec;
            var titleMogrt = seq.importMGT(titlePath, titleStart.ticks, vTrack, 0);
            if (!titleMogrt) {
              steps.title = { placed: false, error: "importMGT returned null" };
            } else {
              // Write the text slot
              var slotSet = false;
              var slotError = null;
              try {
                if (titleMogrt.getMGTComponent) {
                  var mgtComp = titleMogrt.getMGTComponent();
                  if (mgtComp && mgtComp.properties) {
                    for (var pp = 0; pp < mgtComp.properties.numItems; pp++) {
                      var prop = mgtComp.properties[pp];
                      if (prop.displayName === titleSlot) {
                        prop.setValue(titleText, 1);
                        slotSet = true;
                        break;
                      }
                    }
                    if (!slotSet) slotError = "slot '" + titleSlot + "' not found in title MOGRT properties";
                  } else {
                    slotError = "getMGTComponent returned null or no properties";
                  }
                } else {
                  slotError = "MOGRT has no getMGTComponent method on this build";
                }
              } catch(eS) { slotError = "slot set threw: " + eS.toString(); }
              steps.title = { placed: true, atSeconds: titleStartSec, nodeId: titleMogrt.nodeId, textSlot: titleSlot, textApplied: slotSet, slotError: slotError };
            }
          } catch(eT) { steps.title = { placed: false, error: "title importMGT threw: " + eT.toString() }; }

          // ---- Step 4: BGM with fade-in (optional) ----
          var bgmPath = "${escapeForExtendScript(bgmPath)}";
          if (bgmPath) {
            try {
              var bgmStartSec = startSec;
              var rootBeforeBgm = app.project.rootItem.children.numItems;
              app.project.importFiles([bgmPath]);
              var rootAfterBgm = app.project.rootItem.children.numItems;
              var bgmItem = null;
              for (var bg = app.project.rootItem.children.numItems - 1; bg >= 0; bg--) {
                var bch = app.project.rootItem.children[bg];
                if (bch && bch.getMediaPath && bch.getMediaPath() === bgmPath) { bgmItem = bch; break; }
              }
              if (!bgmItem) {
                steps.bgm = { imported: false, placed: false, error: "imported but item not found in rootItem" };
              } else {
                var bgmStart = new Time(); bgmStart.seconds = bgmStartSec;
                seq.overwriteClip(bgmItem, bgmStart.ticks, ${bgmTrack}, ${bgmTrack});
                // Find the placed clip on the BGM audio track at bgmStartSec
                var bgmTrack = seq.audioTracks[${bgmTrack}];
                var placedBgmClip = null;
                if (bgmTrack) {
                  for (var bgi = 0; bgi < bgmTrack.clips.numItems; bgi++) {
                    var cBg = bgmTrack.clips[bgi];
                    var cStart = parseFloat(cBg.start.ticks) / TICKS_PER_SECOND;
                    if (Math.abs(cStart - bgmStartSec) < 0.05) { placedBgmClip = cBg; break; }
                  }
                }
                // Apply fade-in via Volume Level keyframes
                var fadeApplied = false;
                var fadeError = null;
                if (placedBgmClip && ${bgmFade} > 0) {
                  var levelProp = null;
                  for (var fci = 0; fci < placedBgmClip.components.numItems; fci++) {
                    var fcomp = placedBgmClip.components[fci];
                    if (fcomp.displayName === "Volume" || fcomp.matchName === "audioVolume") {
                      for (var fpi = 0; fpi < fcomp.properties.numItems; fpi++) {
                        if (fcomp.properties[fpi].displayName === "Level") { levelProp = fcomp.properties[fpi]; break; }
                      }
                      if (levelProp) break;
                    }
                  }
                  if (levelProp && typeof levelProp.addKey === "function") {
                    try {
                      levelProp.setTimeVarying(true);
                      var fStart = __secondsToTicks(bgmStartSec).toString();
                      var fEnd   = __secondsToTicks(bgmStartSec + ${bgmFade}).toString();
                      levelProp.addKey(fStart); levelProp.setValueAtKey(fStart, -60, true);
                      levelProp.addKey(fEnd);   levelProp.setValueAtKey(fEnd, 0, true);
                      fadeApplied = true;
                    } catch(eF) { fadeError = "fade kf threw: " + eF.toString(); }
                  } else {
                    fadeError = "no Volume/Level property or addKey API";
                  }
                }
                steps.bgm = { imported: true, placed: true, atSeconds: bgmStartSec, itemName: bgmItem.name, audioTrack: ${bgmTrack}, fadeInApplied: fadeApplied, fadeError: fadeError };
              }
            } catch(eBGM) { steps.bgm = { imported: false, placed: false, error: "threw: " + eBGM.toString() }; }
          } else {
            steps.bgm = { skipped: true, reason: "no bgm_path" };
          }

          // ---- Step 5: end transition (optional) ----
          var endName = "${escapeForExtendScript(endTrans)}";
          if (endName) {
            try {
              var transQE = qe.project.getVideoTransitionByName(endName);
              if (!transQE || !transQE.name) {
                steps.endTransition = { added: false, error: "transition not found: " + endName };
              } else {
                var domTrack = seq.videoTracks[vTrack];
                if (!domTrack) {
                  steps.endTransition = { added: false, error: "video track " + vTrack + " not found" };
                } else {
                  var cutTicksNum = __secondsToTicks(${endTransAt});
                  var pickedIdx = -1;
                  for (var ec = 0; ec < domTrack.clips.numItems; ec++) {
                    var ceEnd = parseFloat(domTrack.clips[ec].end.ticks);
                    if (Math.abs(ceEnd - cutTicksNum) < 1) { pickedIdx = ec; break; }
                  }
                  if (pickedIdx === -1) {
                    steps.endTransition = { added: false, error: "no clip ends at end_transition_at_seconds=" + ${endTransAt} };
                  } else {
                    var fakeR = { trackIndex: vTrack, clipIndex: pickedIdx, trackType: "video", clip: domTrack.clips[pickedIdx] };
                    var qeC = __getQEClip(fakeR);
                    if (!qeC) {
                      steps.endTransition = { added: false, error: "QE clip not found" };
                    } else {
                      qeC.addTransition(transQE, 1);
                      steps.endTransition = { added: true, transition: endName, atSeconds: ${endTransAt} };
                    }
                  }
                }
              }
            } catch(eET) { steps.endTransition = { added: false, error: "threw: " + eET.toString() }; }
          } else {
            steps.endTransition = { skipped: true };
          }

          return __result({
            built: true,
            startSeconds: startSec,
            videoTrack: vTrack,
            steps: steps
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    import_fcp_xml: {
      description:
        "Import a Final Cut Pro XML file into the current project. " +
        "Bug #60 fix: pre-validates the file path exists before invoking openFCPXML (previously threw a generic 'Not Enough Parameters' when path was wrong).",
      parameters: {
        type: "object" as const,
        properties: {
          path: {
            type: "string",
            description: "Full path to the FCP XML file (.xml / .fcpxml)",
          },
        },
        required: ["path"],
      },
      handler: async (args: { path: string }) => {
        const script = buildToolScript(`
          var f = new File("${escapeForExtendScript(args.path)}");
          if (!f.exists) return __error("FCP XML file not found at: ${escapeForExtendScript(args.path)}");

          var ok = false;
          try { ok = !!app.openFCPXML("${escapeForExtendScript(args.path)}"); }
          catch(e) { return __error("openFCPXML threw: " + e.toString()); }

          return __result({ imported: ok, path: "${escapeForExtendScript(args.path)}" });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_transcode_on_ingest: {
      description: "Enable or disable transcoding on ingest for the project",
      parameters: {
        type: "object" as const,
        properties: {
          enabled: {
            type: "boolean",
            description: "True to enable transcode on ingest, false to disable",
          },
        },
        required: ["enabled"],
      },
      handler: async (args: { enabled: boolean }) => {
        const script = buildToolScript(`
          app.project.setEnableTranscodeOnIngest(${args.enabled ? 1 : 0});
          return __result({ set: true, transcodeOnIngest: ${args.enabled} });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_insertion_bin: {
      description: "Get the current target bin for new imports (the bin that is currently focused in the Project panel)",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var bin = app.project.getInsertionBin();
          if (!bin) return __error("No insertion bin found");
          return __result({ name: bin.name, nodeId: bin.nodeId, treePath: bin.treePath });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_project_panel_metadata: {
      description:
        "Get the current project panel metadata/column configuration as XML. " +
        "Bug #22 fix (v1.2.10): raw XML can be 130KB+ on large projects and overflow context. " +
        "Default mode `summary` returns size + a count of `<MetadataEntry>` rows + a 2KB head/tail preview. " +
        "Pass `format: 'raw'` to get the full XML (use only when you really need to set_project_panel_metadata back).",
      parameters: {
        type: "object" as const,
        properties: {
          format: {
            type: "string",
            enum: ["summary", "raw"],
            description: "'summary' (default): compact size + preview; 'raw': full XML.",
          },
        },
      },
      handler: async (args: { format?: string }) => {
        const fmt = args.format === "raw" ? "raw" : "summary";
        const script = buildToolScript(`
          var meta = app.project.getProjectPanelMetadata();
          if (!meta) return __error("Could not retrieve project panel metadata");

          var fmt = "${fmt}";
          if (fmt === "raw") {
            return __result({ metadata: meta, format: "raw", byteSize: meta.length });
          }

          // summary mode
          var entryCount = 0;
          try {
            var re = /<MetadataEntry/g;
            var match;
            while ((match = re.exec(meta)) !== null) entryCount++;
          } catch(eRE) {}

          var headLen = 1024;
          var tailLen = 1024;
          var head = meta.length > headLen ? meta.substring(0, headLen) : meta;
          var tail = meta.length > headLen + tailLen ? meta.substring(meta.length - tailLen) : "";

          return __result({
            format: "summary",
            byteSize: meta.length,
            metadataEntryCount: entryCount,
            headPreview: head,
            tailPreview: tail,
            _note: "Pass format='raw' to get full XML. Default summary avoids 130KB+ context overflow."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_project_panel_metadata: {
      description: "Set the project panel metadata/column configuration from XML",
      parameters: {
        type: "object" as const,
        properties: {
          metadata_xml: {
            type: "string",
            description: "XML string containing the project panel metadata configuration",
          },
        },
        required: ["metadata_xml"],
      },
      handler: async (args: { metadata_xml: string }) => {
        const script = buildToolScript(`
          app.project.setProjectPanelMetadata("${escapeForExtendScript(args.metadata_xml)}");
          return __result({ set: true });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_graphics_white_luminance: {
      description: "Get the graphics white luminance value (HDR setting) for the project",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var val = app.project.getGraphicsWhiteLuminance();
          return __result({ graphicsWhiteLuminance: val });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_graphics_white_luminance: {
      description: "Set the graphics white luminance value (HDR setting) for the project",
      parameters: {
        type: "object" as const,
        properties: {
          luminance: {
            type: "number",
            description: "White luminance value in nits",
          },
        },
        required: ["luminance"],
      },
      handler: async (args: { luminance: number }) => {
        const script = buildToolScript(`
          app.project.setGraphicsWhiteLuminance(${args.luminance});
          return __result({ set: true, graphicsWhiteLuminance: ${args.luminance} });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_scratch_disk_path: {
      description: "Set the scratch disk path for a specific media type",
      parameters: {
        type: "object" as const,
        properties: {
          scratch_disk_type: {
            type: "string",
            description: "Type: 'capturedVideo', 'capturedAudio', 'videoPreview', 'audioPreview', 'autoSave', 'ccLibraries'",
          },
          path: {
            type: "string",
            description: "Full directory path for the scratch disk",
          },
        },
        required: ["scratch_disk_type", "path"],
      },
      handler: async (args: { scratch_disk_type: string; path: string }) => {
        const script = buildToolScript(`
          app.setScratchDiskPath("${escapeForExtendScript(args.path)}", "${escapeForExtendScript(args.scratch_disk_type)}");
          return __result({ set: true, type: "${escapeForExtendScript(args.scratch_disk_type)}", path: "${escapeForExtendScript(args.path)}" });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    import_sequences_from_project: {
      description:
        "Import one or more sequences from another Premiere Pro project (.prproj) file into the current project.",
      parameters: {
        type: "object" as const,
        properties: {
          project_path: {
            type: "string",
            description: "Absolute path to the source .prproj file",
          },
          sequence_ids: {
            type: "array",
            description:
              "Array of sequence IDs (or names) to import from the source project. Pass empty array to import all sequences.",
          },
        },
        required: ["project_path"],
      },
      handler: async (args: { project_path: string; sequence_ids?: string[] }) => {
        if (typeof args.project_path === "string" && args.project_path.length > 0 && !existsSync(args.project_path)) {
          return {
            success: false,
            error: `import_sequences_from_project: project_path does not exist: ${args.project_path}`,
          };
        }
        const ids = JSON.stringify(args.sequence_ids ?? []);
        const script = buildToolScript(`
          // Bug #107 fix (v1.2.24): mirror import_sequences defensive pattern —
          // explicit typeof === "function" pre-check + try/catch around the API
          // call (previously used a truthy ternary that fell through to
          // openDocument when the API was absent, and rethrew sync errors as
          // __error which loses _probe over the transport). Now every failure
          // branch returns __result({failed:true}) so callers see the same
          // structured shape as import_sequences.
          var path = "${escapeForExtendScript(args.project_path)}";
          var ids = ${ids};
          if (typeof app.project.importSequences !== "function") {
            return __result({
              failed: true,
              tool: "import_sequences_from_project",
              error: "app.project.importSequences is not a function in this Premiere build.",
              probe: { typeOfFn: typeof app.project.importSequences }
            });
          }
          var rootBefore = app.project.rootItem.children.numItems;
          try {
            app.project.importSequences(path, ids);
          } catch (ex) {
            return __result({
              failed: true,
              tool: "import_sequences_from_project",
              error: "importSequences(path, ids) threw: " + ex.toString(),
              signature: "2-arg(path, ids)",
              _probe: {
                projectPath: path,
                sequenceIds: ids,
                rootItemsBefore: rootBefore
              }
            });
          }
          var rootAfter = app.project.rootItem.children.numItems;
          if (rootAfter === rootBefore) {
            // Sweep #18 fix (v1.2.23): __error → __result({failed:true}) so
            // _probe data survives MCP transport.
            return __result({
              failed: true,
              tool: "import_sequences_from_project",
              error: "API returned without error but no new project items were added. Likely sequence_ids did not match any sequence in the source project, or the source file is empty/invalid. Pass an empty sequence_ids array to import all sequences.",
              _probe: {
                projectPath: path,
                sequenceIds: ids,
                rootItemsBefore: rootBefore,
                rootItemsAfter: rootAfter,
                rootItemsAdded: 0
              }
            });
          }
          return __result({
            imported: true,
            count: ids.length || "all",
            rootItemsBefore: rootBefore,
            rootItemsAfter: rootAfter,
            rootItemsAdded: rootAfter - rootBefore
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
  };
}
