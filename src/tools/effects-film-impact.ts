import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

// Film Impact effects occupy indices 104–133 in the QE video effect list.
// Their display names are distinct from native effects (native duplicates carry
// a "(Legacy)" suffix), so name-based lookup is unambiguous. Providing
// effect_index (104–133) is the safest path: the tool resolves the name from
// getVideoEffectList() at that index, bypassing any future naming collision.
const FI_INDEX_MIN = 104;
const FI_INDEX_MAX = 133;

export function getEffectsFilmImpactTools(bridgeOptions: BridgeOptions) {
  return {
    apply_film_impact_effect: {
      description:
        "Apply a Film Impact plugin effect to a clip, optionally setting properties in the same call. " +
        "Film Impact effects are indexed 104–133 in the QE effect list (see list_available_effects). " +
        "Pass effect_index to resolve the name from the live QE list — safest for the 4 effects whose " +
        "names overlap with native (Legacy) variants: Gaussian Blur=104, Directional Blur=112, Mosaic=121, Noise=123. " +
        "Pass effect_name alone when the name is unambiguous (Vignette, Bokeh Blur, Rounded Crop, etc.). " +
        "Properties are matched by displayName (first occurrence). " +
        "Use get_effect_properties after to inspect available params if unknown.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the video clip (from get_timeline_summary / get_selected_clips).",
          },
          effect_name: {
            type: "string",
            description:
              "Film Impact effect display name, e.g. 'Vignette', 'Bokeh Blur', 'Rounded Crop'. " +
              "Ignored when effect_index is provided.",
          },
          effect_index: {
            type: "number",
            description:
              "QE list index of the Film Impact effect (104–133). " +
              "When supplied, the name is resolved from getVideoEffectList()[index] — " +
              "use this to avoid ambiguity for Gaussian Blur (104), Directional Blur (112), Mosaic (121), Noise (123).",
          },
          properties: {
            type: "object",
            description:
              "Optional map of property displayName → value to set immediately after applying. " +
              "e.g. { 'Amount': 60, 'Midpoint': 50 } for Vignette. " +
              "Run get_effect_properties on the clip after to discover all available param names.",
            additionalProperties: true,
          },
          skip_if_already_applied: {
            type: "boolean",
            description: "If true (default) and the effect is already on the clip, skip re-applying and only update properties.",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        effect_name?: string;
        effect_index?: number;
        properties?: Record<string, unknown>;
        skip_if_already_applied?: boolean;
      }) => {
        if (args.effect_index === undefined && !args.effect_name) {
          return { success: false, error: "Provide effect_name or effect_index (104–133)." };
        }

        const skipIfApplied = args.skip_if_already_applied !== false;
        const props = args.properties ?? {};
        const propsEntries = Object.entries(props);
        const propsLines = propsEntries.map(([name, value]) => {
          let valExpr: string;
          if (typeof value === "boolean") valExpr = value ? "true" : "false";
          else if (typeof value === "number") valExpr = String(value);
          else if (typeof value === "string") valExpr = `"${escapeForExtendScript(value)}"`;
          else throw new Error(`Unsupported property value type for "${name}": ${typeof value}`);
          return `if (propName === "${escapeForExtendScript(name)}") { prop.setValue(${valExpr}, true); appliedProps[propName] = true; }`;
        });

        const indexCheck = args.effect_index !== undefined
          ? `
          if (fiIndex < ${FI_INDEX_MIN} || fiIndex > ${FI_INDEX_MAX}) {
            return __error("effect_index " + fiIndex + " is outside the Film Impact range (${FI_INDEX_MIN}–${FI_INDEX_MAX}). Use list_available_effects to verify.");
          }
          var allEffects = qe.project.getVideoEffectList();
          if (fiIndex >= allEffects.length) return __error("effect_index " + fiIndex + " out of range (list has " + allEffects.length + " effects).");
          effectName = String(allEffects[fiIndex]);`
          : "";

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");

          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found: ${escapeForExtendScript(args.node_id)}");
          if (result.trackType !== "video") return __error("Film Impact effects are video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var fiIndex = ${args.effect_index ?? "null"};
          var effectName = "${escapeForExtendScript(args.effect_name ?? "")}";
          ${indexCheck}

          if (!effectName) return __error("Could not resolve effect name. Provide effect_name or a valid effect_index.");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === effectName) { already = true; break; }
          }

          var didApply = false;
          if (!already || !${skipIfApplied}) {
            var eff = qe.project.getVideoEffectByName(effectName);
            if (!eff || !eff.name) return __error("Film Impact effect not found in QE list: " + effectName + ". Is Film Impact installed and Premiere restarted?");
            qeClip.addVideoEffect(eff);
            didApply = true;
          }

          // Find last-applied instance (the one we just added)
          var target = null;
          for (var k = clip.components.numItems - 1; k >= 0; k--) {
            if (clip.components[k].displayName === effectName) { target = clip.components[k]; break; }
          }
          if (!target) return __error("Effect component not found on clip after apply");

          // Set properties
          var appliedProps = {};
          var seenProps = {};
          for (var p = 0; p < target.properties.numItems; p++) {
            var prop = target.properties[p];
            var propName = prop.displayName;
            if (seenProps[propName]) continue;
            ${propsLines.join("\n            ")}
            seenProps[propName] = true;
          }

          var requested = ${JSON.stringify(propsEntries.map(([k]) => k))};
          var notFound = [];
          for (var u = 0; u < requested.length; u++) {
            if (!appliedProps[requested[u]]) notFound.push(requested[u]);
          }

          return __result({
            clipName: clip.name,
            effect: effectName,
            resolvedViaIndex: fiIndex !== null,
            appliedEffect: didApply,
            propertiesSet: appliedProps,
            propertiesNotFound: notFound
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
    list_film_impact_effects: {
      description:
        "List all Film Impact plugin effects currently installed in Premiere Pro, " +
        "by reading the live QE video effect list at indices 104–133. " +
        "Returns index, display name, and whether the name is ambiguous with a native " +
        "(Legacy) effect. Use the index with apply_film_impact_effect or batch_apply_film_impact " +
        "to guarantee you get the Film Impact version, not the native one. " +
        "If fewer than expected effects appear, Film Impact may not be installed or Premiere " +
        "needs a restart to register the plugin.",
      parameters: { type: "object" as const, properties: {} },
      handler: async () => {
        const script = buildToolScript(`
          app.enableQE();
          var allEffects = qe.project.getVideoEffectList();
          var results = [];
          var AMBIGUOUS = { 104: true, 112: true, 121: true, 123: true };
          var start = ${FI_INDEX_MIN};
          var end = Math.min(${FI_INDEX_MAX}, allEffects.length - 1);
          for (var i = start; i <= end; i++) {
            results.push({
              index: i,
              name: String(allEffects[i]),
              nameAmbiguousWithNative: !!AMBIGUOUS[i]
            });
          }
          return __result({
            totalEffectsInList: allEffects.length,
            filmImpactRange: "${FI_INDEX_MIN}–${FI_INDEX_MAX}",
            installed: results.length,
            effects: results,
            note: results.length === 0
              ? "No Film Impact effects found in range ${FI_INDEX_MIN}–${FI_INDEX_MAX}. Is Film Impact installed? Try restarting Premiere after installation."
              : "Use effect_index in apply_film_impact_effect or batch_apply_film_impact for unambiguous lookup."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    batch_apply_film_impact: {
      description:
        "Apply a Film Impact plugin effect to every clip on a video track, optionally " +
        "restricted to a time range and with properties set in one pass. " +
        "Designed for consistent looks across a sequence: apply the same Vignette, " +
        "Bokeh Blur, Rounded Crop, etc. to all interview shots, all B-roll clips, etc. " +
        "Use effect_index (104–133) to avoid the 4 ambiguous names (Gaussian Blur, " +
        "Directional Blur, Mosaic, Noise that overlap with native Legacy effects). " +
        "Returns per-clip results so you can see exactly what was applied, skipped, or failed.",
      parameters: {
        type: "object" as const,
        properties: {
          effect_name: {
            type: "string",
            description: "Film Impact effect display name. Ignored when effect_index is provided.",
          },
          effect_index: {
            type: "number",
            description: "QE list index (104–133). Preferred over effect_name for ambiguous names.",
          },
          track_index: {
            type: "number",
            description: "0-based video track index to process (default: 0).",
          },
          time_range_start_seconds: {
            type: "number",
            description: "If set, only process clips that overlap this time range start.",
          },
          time_range_end_seconds: {
            type: "number",
            description: "If set, only process clips that overlap this time range end.",
          },
          properties: {
            type: "object",
            description:
              "Optional property map to set on every clip after applying. " +
              "Same format as apply_film_impact_effect. e.g. { 'Amount': 60 } for Vignette.",
            additionalProperties: true,
          },
          skip_if_already_applied: {
            type: "boolean",
            description: "Skip clips that already have the effect (default: true). Set false to re-apply.",
          },
        },
        required: [],
      },
      handler: async (args: {
        effect_name?: string;
        effect_index?: number;
        track_index?: number;
        time_range_start_seconds?: number;
        time_range_end_seconds?: number;
        properties?: Record<string, unknown>;
        skip_if_already_applied?: boolean;
      }) => {
        if (args.effect_index === undefined && !args.effect_name) {
          return { success: false, error: "Provide effect_name or effect_index (104–133)." };
        }

        const trackIndex = args.track_index ?? 0;
        const skipIfApplied = args.skip_if_already_applied !== false;
        const hasTimeRange = args.time_range_start_seconds !== undefined || args.time_range_end_seconds !== undefined;
        const rangeStart = args.time_range_start_seconds ?? -Infinity;
        const rangeEnd = args.time_range_end_seconds ?? Infinity;
        const props = args.properties ?? {};
        const propsEntries = Object.entries(props);
        const propsLines = propsEntries.map(([name, value]) => {
          let valExpr: string;
          if (typeof value === "boolean") valExpr = value ? "true" : "false";
          else if (typeof value === "number") valExpr = String(value);
          else if (typeof value === "string") valExpr = `"${escapeForExtendScript(value)}"`;
          else throw new Error(`Unsupported property type for "${name}": ${typeof value}`);
          return `if (pName === "${escapeForExtendScript(name)}") { pr.setValue(${valExpr}, true); hitProps["${escapeForExtendScript(name)}"] = true; }`;
        });

        const indexCheck = args.effect_index !== undefined
          ? `
          if (fiIdx < ${FI_INDEX_MIN} || fiIdx > ${FI_INDEX_MAX}) return __error("effect_index " + fiIdx + " outside Film Impact range ${FI_INDEX_MIN}–${FI_INDEX_MAX}.");
          var allEff = qe.project.getVideoEffectList();
          if (fiIdx >= allEff.length) return __error("effect_index " + fiIdx + " out of range (list has " + allEff.length + " effects).");
          effectName = String(allEff[fiIdx]);`
          : "";

        const script = buildToolScript(`
          app.enableQE();
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");

          var fiIdx = ${args.effect_index ?? "null"};
          var effectName = "${escapeForExtendScript(args.effect_name ?? "")}";
          ${indexCheck}
          if (!effectName) return __error("Could not resolve effect name.");

          var eff = qe.project.getVideoEffectByName(effectName);
          if (!eff || !eff.name) return __error("Film Impact effect not found in QE: " + effectName + ". Is Film Impact installed?");

          var domTrack = seq.videoTracks[${trackIndex}];
          if (!domTrack) return __error("Video track ${trackIndex} not found.");

          var rangeStart = ${hasTimeRange ? rangeStart : "-Infinity"};
          var rangeEnd   = ${hasTimeRange ? rangeEnd : "Infinity"};
          var skipApplied = ${skipIfApplied ? "true" : "false"};
          var wantedProps = ${JSON.stringify(propsEntries.map(([k]) => k))};

          var results = [];
          for (var c = 0; c < domTrack.clips.numItems; c++) {
            var clip = domTrack.clips[c];
            var clipStart = __ticksToSeconds(clip.start.ticks);
            var clipEnd   = __ticksToSeconds(clip.end.ticks);

            // Time range filter: skip if clip doesn't overlap the range
            if (clipEnd <= rangeStart || clipStart >= rangeEnd) continue;

            // Check if already applied
            var already = false;
            for (var k = 0; k < clip.components.numItems; k++) {
              if (clip.components[k].displayName === effectName) { already = true; break; }
            }
            if (already && skipApplied) {
              results.push({ clip: clip.name, startSeconds: clipStart, status: "skipped_already_applied" });
              continue;
            }

            // Get QE clip and apply
            var fr = { trackIndex: ${trackIndex}, clipIndex: c, trackType: "video", clip: clip };
            var qeClip = __getQEClip(fr);
            if (!qeClip) {
              results.push({ clip: clip.name, startSeconds: clipStart, status: "error", error: "QE clip not found" });
              continue;
            }

            try {
              if (!already) qeClip.addVideoEffect(eff);
            } catch(eApp) {
              results.push({ clip: clip.name, startSeconds: clipStart, status: "error", error: "addVideoEffect: " + eApp.toString() });
              continue;
            }

            // Find last-applied instance to set properties on
            var target = null;
            for (var t = clip.components.numItems - 1; t >= 0; t--) {
              if (clip.components[t].displayName === effectName) { target = clip.components[t]; break; }
            }

            var hitProps = {};
            if (target && wantedProps.length > 0) {
              for (var p = 0; p < target.properties.numItems; p++) {
                var pr = target.properties[p];
                var pName = pr.displayName;
                ${propsLines.join("\n                ")}
              }
            }

            var notFound = [];
            for (var u = 0; u < wantedProps.length; u++) {
              if (!hitProps[wantedProps[u]]) notFound.push(wantedProps[u]);
            }

            results.push({
              clip: clip.name,
              startSeconds: clipStart,
              status: already ? "re_applied" : "applied",
              propertiesSet: hitProps,
              propertiesNotFound: notFound
            });
          }

          var applied = 0, skipped = 0, errors = 0;
          for (var r = 0; r < results.length; r++) {
            if (results[r].status === "applied" || results[r].status === "re_applied") applied++;
            else if (results[r].status === "skipped_already_applied") skipped++;
            else errors++;
          }

          return __result({
            effect: effectName,
            trackIndex: ${trackIndex},
            appliedCount: applied,
            skippedCount: skipped,
            errorCount: errors,
            totalProcessed: results.length,
            results: results
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
  };
}
