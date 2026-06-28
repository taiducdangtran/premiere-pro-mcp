import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getMediaTools(bridgeOptions: BridgeOptions) {
  return {
    import_media: {
      description: "Import media files into the project",
      parameters: {
        type: "object" as const,
        properties: {
          file_paths: {
            oneOf: [
              { type: "array", items: { type: "string" } },
              { type: "string" },
            ],
            description: "Array of file paths to import (also accepts a single path string)",
          },
          target_bin: {
            type: "string",
            description: "Optional bin name or node ID to import into. Imports to root if omitted.",
          },
          suppress_ui: {
            type: "boolean",
            description: "Suppress import dialogs (default: true)",
          },
        },
        required: ["file_paths"],
      },
      handler: async (args: { file_paths: string | string[]; target_bin?: string; suppress_ui?: boolean }) => {
        const filePaths = Array.isArray(args.file_paths) ? args.file_paths : [args.file_paths];
        const paths = filePaths.map((p) => `"${escapeForExtendScript(p)}"`).join(", ");
        const suppress = args.suppress_ui !== false ? "true" : "false";
        const binLookup = args.target_bin
          ? `var targetBin = __findProjectItem("${escapeForExtendScript(args.target_bin)}");
             if (!targetBin) return __error("Bin not found: ${escapeForExtendScript(args.target_bin)} — create it first with create_bin, then retry import_media with the same target_bin");`
          : `var targetBin = app.project.rootItem;`;

        const script = buildToolScript(`
          ${binLookup}
          var filePaths = [${paths}];
          var importSuccess = app.project.importFiles(filePaths, ${suppress}, targetBin, false);
          if (!importSuccess) return __error("Import failed");
          return __result({ imported: filePaths.length, files: filePaths });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    import_folder: {
      description:
        "Import a folder of media into the project. " +
        "Bug #58 fix: filters by common media extensions, supports recursive=true for subfolders, skips hidden/system files (.DS_Store etc), and reports the actual folder contents in the error when nothing matches so the caller can debug.",
      parameters: {
        type: "object" as const,
        properties: {
          folder_path: {
            type: "string",
            description: "Path to the folder to import",
          },
          recursive: {
            type: "boolean",
            description: "Walk subfolders too (default: false)",
          },
          extensions: {
            type: "array",
            description:
              "Optional array of file extensions to import (with or without leading dot). " +
              "Defaults to common video/audio/image formats: mp4 mov m4v avi mkv wmv flv webm mxf mts m2ts mp3 wav aif aiff aac m4a flac ogg jpg jpeg png tif tiff bmp psd ai r3d braw arri ari dpx exr.",
          },
        },
        required: ["folder_path"],
      },
      handler: async (args: { folder_path: string; recursive?: boolean; extensions?: string[] }) => {
        const recursive = args.recursive === true;
        const defaultExts = [
          "mp4","mov","m4v","avi","mkv","wmv","flv","webm","mxf","mts","m2ts",
          "mp3","wav","aif","aiff","aac","m4a","flac","ogg",
          "jpg","jpeg","png","tif","tiff","bmp","psd","ai",
          "r3d","braw","arri","ari","dpx","exr"
        ];
        const exts = (args.extensions && args.extensions.length > 0)
          ? args.extensions.map(e => e.toLowerCase().replace(/^\./, ""))
          : defaultExts;
        const extsLiteral = JSON.stringify(exts);
        const script = buildToolScript(`
          var folder = new Folder("${escapeForExtendScript(args.folder_path)}");
          if (!folder.exists) return __error("Folder not found: ${escapeForExtendScript(args.folder_path)}");

          var allowExts = ${extsLiteral};
          var extMap = {};
          for (var ex = 0; ex < allowExts.length; ex++) extMap[allowExts[ex]] = true;

          var filePaths = [];
          var skippedNonMedia = [];

          function collect(folderObj) {
            var entries = folderObj.getFiles();
            if (!entries) return;
            for (var i = 0; i < entries.length; i++) {
              var entry = entries[i];
              var name = entry.name;
              // Skip hidden / system files.
              if (name.charAt(0) === ".") continue;
              if (entry instanceof Folder) {
                if (${recursive ? "true" : "false"}) collect(entry);
                continue;
              }
              if (entry instanceof File) {
                var dotIdx = name.lastIndexOf(".");
                var ext = (dotIdx >= 0) ? name.substring(dotIdx + 1).toLowerCase() : "";
                if (extMap[ext]) filePaths.push(entry.fsName);
                else skippedNonMedia.push(name);
              }
            }
          }
          collect(folder);

          if (filePaths.length === 0) {
            return __error(
              "import_folder: no media files matched in '" + folder.fsName + "'" +
              (${recursive ? "true" : "false"} ? " (recursive)" : "") +
              ". Skipped non-media files: " + (skippedNonMedia.length ? skippedNonMedia.slice(0, 20).join(", ") : "(none)") +
              ". Use the 'extensions' param to widen the filter."
            );
          }

          var importSuccess = app.project.importFiles(filePaths, true, app.project.rootItem, false);
          if (!importSuccess) return __error("importFiles() returned false for " + filePaths.length + " path(s)");
          return __result({
            imported: filePaths.length,
            folder: "${escapeForExtendScript(args.folder_path)}",
            recursive: ${recursive ? "true" : "false"},
            skippedNonMedia: skippedNonMedia.length
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    create_bin: {
      description:
        "Create a new bin (folder) in the project panel. " +
        "Bug #138 fix (v1.2.36): response now carries `newItemNodeId` + `newItemName` to align with duplicate_sequence's chain-deterministic naming convention. Legacy `nodeId` + `name` are kept for backward compatibility but new code should prefer the `newItem*` fields — v1.2.37 will audit all artifact-creating tools to share this shape.",
      parameters: {
        type: "object" as const,
        properties: {
          name: {
            type: "string",
            description: "Name of the new bin",
          },
          parent_bin: {
            type: "string",
            description: "Optional parent bin name or node ID. Creates in root if omitted.",
          },
        },
        required: ["name"],
      },
      handler: async (args: { name: string; parent_bin?: string }) => {
        const parentLookup = args.parent_bin
          ? `var parent = __findProjectItem("${escapeForExtendScript(args.parent_bin)}");
             if (!parent) return __error("Parent bin not found");`
          : `var parent = app.project.rootItem;`;

        const script = buildToolScript(`
          ${parentLookup}
          var newBin = parent.createBin("${escapeForExtendScript(args.name)}");
          return __result({
            created: true,
            name: "${escapeForExtendScript(args.name)}",
            nodeId: newBin.nodeId,
            newItemNodeId: newBin.nodeId,
            newItemName: newBin.name
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    move_item_to_bin: {
      description:
        "Move a project item to a different bin. " +
        "Bug #126 fix: previously called `item.moveBin(targetBin)` then returned `moved:true` unconditionally with no read-back verification — if `moveBin` silently no-ops (Adobe API quirk, or `target_bin` resolved to a clip/sequence of the same name rather than a bin) callers saw a fake success. Now validates the target is a bin (`type === 2`) and reads back `targetBin.children` for the moved item's `nodeId`, reporting `moved:false`+`failed:true` when the item is not actually in the target bin.",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the item to move",
          },
          target_bin: {
            type: "string",
            description: "Name or node ID of the target bin",
          },
        },
        required: ["item_id", "target_bin"],
      },
      handler: async (args: { item_id: string; target_bin: string }) => {
        const script = buildToolScript(`
          // Bug #126 fix (v1.2.32): old handler did \`item.moveBin(targetBin)\`
          // then \`return __result({ moved:true })\` unconditionally — no check
          // that the target was a bin, no read-back that the item actually
          // landed there. Same false-positive class as #125. Now: (1) reject
          // a non-bin target (type !== 2, matching move_items_to_bin), and
          // (2) scan targetBin.children for the item's nodeId after the move.
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found: ${escapeForExtendScript(args.item_id)}");

          var targetBin = __findProjectItem("${escapeForExtendScript(args.target_bin)}");
          if (!targetBin) return __error("Target bin not found: ${escapeForExtendScript(args.target_bin)}");
          if (targetBin.type !== 2) return __error("Target is not a bin (type=" + targetBin.type + "): ${escapeForExtendScript(args.target_bin)}");

          var itemNodeId = item.nodeId;
          var itemName = item.name;
          var binBefore = "";
          try { binBefore = String(item.treePath); } catch (eB) {}

          // Read-back scan: find the item inside targetBin.children by nodeId
          // (nodeId is stable across the move; the item ref may go stale).
          var foundItem = null;
          function inTargetBin() {
            foundItem = null;
            try {
              for (var i = 0; i < targetBin.children.numItems; i++) {
                if (targetBin.children[i].nodeId === itemNodeId) {
                  foundItem = targetBin.children[i];
                  return true;
                }
              }
            } catch (eScan) {}
            return false;
          }

          var alreadyThere = inTargetBin();

          var moveErr = null;
          try { item.moveBin(targetBin); } catch (eMove) { moveErr = eMove.toString(); }

          var moved = inTargetBin();
          var binAfter = binBefore;
          try { binAfter = String((foundItem || item).treePath); } catch (eA) {}

          var resp = {
            moved: moved,
            item: itemName,
            toBin: targetBin.name,
            binBefore: binBefore,
            binAfter: binAfter
          };
          if (alreadyThere && moved) {
            resp.signature = "no-op (item already in target bin)";
          }
          if (!moved) {
            resp.failed = true;
            resp.tool = "move_item_to_bin";
            resp.error = moveErr
              ? ("move_item_to_bin: moveBin threw — " + moveErr)
              : "move_item_to_bin: moveBin returned but the item is not in the target bin's children — silent no-op on this Premiere build.";
            resp.workaround = "Drag the item into the bin manually in the Project panel, or verify item_id / target_bin point at current objects.";
          }
          return __result(resp);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    relink_media: {
      description: "Relink an offline media item to a new file path",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the item to relink",
          },
          new_path: {
            type: "string",
            description: "New file path for the media",
          },
        },
        required: ["item_id", "new_path"],
      },
      handler: async (args: { item_id: string; new_path: string }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found: ${escapeForExtendScript(args.item_id)}");
          
          var success = item.changeMediaPath("${escapeForExtendScript(args.new_path)}", true);
          return __result({ relinked: success, item: item.name, newPath: "${escapeForExtendScript(args.new_path)}" });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    refresh_media: {
      description: "Refresh a project item to pick up changes to the source file",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the item to refresh",
          },
        },
        required: ["item_id"],
      },
      handler: async (args: { item_id: string }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found: ${escapeForExtendScript(args.item_id)}");
          item.refreshMedia();
          return __result({ refreshed: true, item: item.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    check_offline_media: {
      description: "Check for offline (missing) media in the project",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var offlineItems = [];
          
          function checkItem(item) {
            if (item.type === 1) {
              try {
                if (item.isOffline && item.isOffline()) {
                  offlineItems.push({
                    nodeId: item.nodeId,
                    name: item.name,
                    mediaPath: item.getMediaPath ? item.getMediaPath() : ""
                  });
                }
              } catch(e) {}
            }
            if (item.type === 2 && item.children) {
              for (var i = 0; i < item.children.numItems; i++) {
                checkItem(item.children[i]);
              }
            }
          }
          
          var root = app.project.rootItem;
          for (var i = 0; i < root.children.numItems; i++) {
            checkItem(root.children[i]);
          }
          
          return __result({ offlineCount: offlineItems.length, items: offlineItems });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
    set_offline: {
      description: "Set a project item to offline status (unlinks its media)",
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
          if (!item) return __error("Item not found: ${escapeForExtendScript(args.item_id)}");
          item.setOffline();
          return __result({ offline: true, item: item.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    has_proxy: {
      description: "Check if a project item has a proxy attached",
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
          
          var info = { item: item.name };
          try { info.hasProxy = item.hasProxy(); } catch(e) { info.hasProxy = false; }
          try { info.canProxy = item.canProxy(); } catch(e) { info.canProxy = false; }
          try { info.proxyPath = item.getProxyPath(); } catch(e) {}
          
          return __result(info);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    detach_proxy: {
      description: "Detach/remove the proxy from a project item",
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
          item.detachProxy();
          return __result({ detached: true, item: item.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_override_frame_rate: {
      description: "Override the frame rate of a project item (useful for image sequences or misinterpreted media)",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item",
          },
          frame_rate: {
            type: "number",
            description: "Frame rate to set (e.g., 23.976, 24, 29.97, 30, 60)",
          },
        },
        required: ["item_id", "frame_rate"],
      },
      handler: async (args: { item_id: string; frame_rate: number }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");
          item.setOverrideFrameRate(${args.frame_rate});
          return __result({ set: true, item: item.name, frameRate: ${args.frame_rate} });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_override_pixel_aspect_ratio: {
      description: "Override the pixel aspect ratio of a project item",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item",
          },
          numerator: {
            type: "number",
            description: "PAR numerator (e.g., 1 for square pixels)",
          },
          denominator: {
            type: "number",
            description: "PAR denominator (e.g., 1 for square pixels)",
          },
        },
        required: ["item_id", "numerator", "denominator"],
      },
      handler: async (args: { item_id: string; numerator: number; denominator: number }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");
          item.setOverridePixelAspectRatio(${args.numerator}, ${args.denominator});
          return __result({ set: true, item: item.name, par: "${args.numerator}:${args.denominator}" });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_scale_to_frame_size: {
      description: "Enable 'Scale to Frame Size' on a project item so it fills the sequence frame",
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
          item.setScaleToFrameSize();
          return __result({ set: true, item: item.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_item_info: {
      description: "Get detailed type info about a project item (is it a sequence, multicam, merged clip, etc.)",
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
          
          var info = {
            name: item.name,
            nodeId: item.nodeId,
            type: item.type === 1 ? "clip" : item.type === 2 ? "bin" : item.type === 3 ? "sequence" : "unknown",
            treePath: item.treePath
          };
          try { info.isSequence = item.isSequence(); } catch(e) {}
          try { info.isMulticamClip = item.isMulticamClip(); } catch(e) {}
          try { info.isMergedClip = item.isMergedClip(); } catch(e) {}
          try { info.isOffline = item.isOffline(); } catch(e) {}
          try { info.mediaPath = item.getMediaPath(); } catch(e) {}
          try { info.hasProxy = item.hasProxy(); } catch(e) {}
          try { info.canProxy = item.canProxy(); } catch(e) {}
          
          return __result(info);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    select_item: {
      description: "Select a project item in the Project panel",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item to select",
          },
        },
        required: ["item_id"],
      },
      handler: async (args: { item_id: string }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");
          item.select();
          return __result({ selected: true, item: item.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_start_time: {
      description: "Set the start time (timecode offset) for a project item",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item",
          },
          start_seconds: {
            type: "number",
            description: "Start time in seconds",
          },
        },
        required: ["item_id", "start_seconds"],
      },
      handler: async (args: { item_id: string; start_seconds: number }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");
          
          var ticks = __secondsToTicks(${args.start_seconds}).toString();
          item.setStartTime(ticks);
          return __result({ set: true, item: item.name, startSeconds: ${args.start_seconds} });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    // ─── B5-B Compose tool (v1.2.63) ─────────────────────────────────────────

    batch_relink_media: {
      description:
        "Compose tool (v1.2.63 B5-B): relink multiple offline items by replacing a root path prefix. " +
        "Finds all project items whose mediaPath starts with `old_root`, then calls changeMediaPath replacing `old_root` with `new_root`. " +
        "Optional `pattern` filters which items to relink (substring match on mediaPath). " +
        "Useful when moving a project between machines or drives — run once with the old drive path and new drive path.",
      parameters: {
        type: "object" as const,
        properties: {
          old_root: {
            type: "string",
            description: "Old path prefix to match and replace (e.g. '/Volumes/OldDrive/Project')",
          },
          new_root: {
            type: "string",
            description: "New path prefix to substitute in (e.g. '/Volumes/NewDrive/Project')",
          },
          pattern: {
            type: "string",
            description: "Optional substring filter on mediaPath — only relink items matching this (e.g. '.mp4', 'Interview'). Omit to relink all items under old_root.",
          },
          dry_run: {
            type: "boolean",
            description: "If true, report what would be relinked without actually changing paths (default false)",
          },
        },
        required: ["old_root", "new_root"],
      },
      handler: async (args: { old_root: string; new_root: string; pattern?: string; dry_run?: boolean }) => {
        const pattern = args.pattern ?? "";
        const dryRun = args.dry_run === true;
        const script = buildToolScript(`
          var oldRoot = "${escapeForExtendScript(args.old_root)}";
          var newRoot = "${escapeForExtendScript(args.new_root)}";
          var filterPattern = "${escapeForExtendScript(pattern)}";
          var dryRun = ${dryRun};

          var results = [];
          var rootItem = app.project.rootItem;

          function processItem(item) {
            if (!item) return;
            if (item.type === ProjectItemType.CLIP) {
              var mp = item.getMediaPath ? item.getMediaPath() : "";
              if (mp && mp.indexOf(oldRoot) === 0) {
                if (!filterPattern || mp.indexOf(filterPattern) !== -1) {
                  var newPath = newRoot + mp.substring(oldRoot.length);
                  var relinked = false;
                  if (!dryRun) {
                    try { relinked = item.changeMediaPath(newPath, true); }
                    catch(e) { relinked = false; }
                  }
                  results.push({ name: item.name, oldPath: mp, newPath: newPath, relinked: dryRun ? "dry_run" : relinked });
                }
              }
            }
            if (item.children) {
              for (var i = 0; i < item.children.numItems; i++) {
                processItem(item.children[i]);
              }
            }
          }

          processItem(rootItem);
          // Cap the results array — a whole-drive prefix can match hundreds of items and blow
          // past the response token limit. Keep the full count, sample the first RESULT_CAP rows.
          var RESULT_CAP = 50;
          var truncated = results.length > RESULT_CAP;
          var relinkedCount = 0;
          if (!dryRun) {
            for (var ri = 0; ri < results.length; ri++) {
              if (results[ri].relinked === true) relinkedCount++;
            }
          }
          return __result({
            dryRun: dryRun,
            matched: results.length,
            relinked: dryRun ? "dry_run" : relinkedCount,
            resultsTruncated: truncated,
            results: truncated ? results.slice(0, RESULT_CAP) : results
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

  };
}
