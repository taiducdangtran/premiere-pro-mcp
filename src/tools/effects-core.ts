import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getEffectsCoreTools(bridgeOptions: BridgeOptions) {
  return {
    apply_effect: {
      description: "Apply a video effect to a clip. Uses QE DOM for effect lookup.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip to apply the effect to",
          },
          effect_name: {
            type: "string",
            description: "Name of the effect (e.g., 'Gaussian Blur', 'Lumetri Color')",
          },
        },
        required: ["node_id", "effect_name"],
      },
      handler: async (args: { node_id: string; effect_name: string }) => {
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found: ${escapeForExtendScript(args.node_id)}");
          
          // Find the effect in QE
          var effectName = "${escapeForExtendScript(args.effect_name)}";
          var qeTrack = result.trackType === "video" 
            ? qeSeq.getVideoTrackAt(result.trackIndex)
            : qeSeq.getAudioTrackAt(result.trackIndex);
          
          if (!qeTrack) return __error("QE track not found");
          
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");
          
          // Look up the effect by name (Premiere 25.4+: getVideoEffectList returns string[],
          // not collection of objects, so we use getVideoEffectByName).
          // Caveat: getVideoEffectByName always returns a QEVideoEffect; for unknown names
          // the .name field is "" — that's the only validity signal.
          var effObj = qe.project.getVideoEffectByName(effectName);
          if (!effObj || !effObj.name) return __error("Effect not found: " + effectName);
          qeClip.addVideoEffect(effObj);
          return __result({ applied: true, effect: effectName, clipName: result.clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_effect_with_properties: {
      description:
        "Apply a video effect AND set multiple properties in a single call — convenience over chaining apply_effect + set_effect_property. " +
        "Use when you know the effect name + property values upfront. For tuning later, use set_effect_property. " +
        "Properties are matched by displayName; if multiple properties share a name (e.g. 3 'Saturation' in Lumetri), only the FIRST occurrence is set — use set_effect_property with index for precise control.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the clip" },
          effect_name: { type: "string", description: "Effect display name (e.g. 'Lumetri Color', 'Lens Distortion')" },
          properties: {
            type: "object",
            description: "Object map of property name → value. e.g. { 'Curvature': -50, 'Vertical Decentering': 10 }",
            additionalProperties: true,
          },
          skip_if_already_applied: {
            type: "boolean",
            description: "If true and the effect is already on the clip, skip re-applying (just set properties on existing). Default true.",
          },
        },
        required: ["node_id", "effect_name", "properties"],
      },
      handler: async (args: {
        node_id: string;
        effect_name: string;
        properties: Record<string, unknown>;
        skip_if_already_applied?: boolean;
      }) => {
        const skipIfApplied = args.skip_if_already_applied !== false;
        const propsEntries = Object.entries(args.properties);
        const propsLines = propsEntries.map(([name, value]) => {
          let valExpr: string;
          if (typeof value === "boolean") valExpr = value ? "true" : "false";
          else if (typeof value === "number") valExpr = String(value);
          else if (typeof value === "string") valExpr = `"${escapeForExtendScript(value)}"`;
          else throw new Error(`Unsupported property value type for "${name}": ${typeof value}`);
          return `if (n === "${escapeForExtendScript(name)}") { prop.setValue(${valExpr}, true); applied[n] = true; }`;
        });

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var effectName = "${escapeForExtendScript(args.effect_name)}";
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === effectName) { already = true; break; }
          }
          var didApply = false;
          if (!already || !${skipIfApplied}) {
            var eff = qe.project.getVideoEffectByName(effectName);
            if (!eff || !eff.name) return __error("Effect not found in QE list: " + effectName);
            qeClip.addVideoEffect(eff);
            didApply = true;
          }

          // Find target component (last instance — typically the one we just added)
          var target = null;
          for (var k = clip.components.numItems - 1; k >= 0; k--) {
            if (clip.components[k].displayName === effectName) { target = clip.components[k]; break; }
          }
          if (!target) return __error("Effect component not found after apply");

          // Set properties (first matching displayName per name)
          var applied = {};
          var seen = {};
          for (var p = 0; p < target.properties.numItems; p++) {
            var prop = target.properties[p];
            var n = prop.displayName;
            if (seen[n]) continue;
            ${propsLines.join("\n            ")}
            seen[n] = true;
          }

          // Compute set vs unset
          var requested = ${JSON.stringify(propsEntries.map(([k]) => k))};
          var unset = [];
          for (var u = 0; u < requested.length; u++) {
            if (!applied[requested[u]]) unset.push(requested[u]);
          }

          return __result({
            clipName: clip.name,
            effect: effectName,
            applied: didApply,
            propertiesSet: applied,
            propertiesNotFound: unset
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_audio_effect: {
      description: "Apply an audio effect to a clip",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
          effect_name: {
            type: "string",
            description: "Name of the audio effect",
          },
        },
        required: ["node_id", "effect_name"],
      },
      handler: async (args: { node_id: string; effect_name: string }) => {
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          
          var effectName = "${escapeForExtendScript(args.effect_name)}";
          var qeTrack = qeSeq.getAudioTrackAt(result.trackIndex);
          if (!qeTrack) return __error("QE audio track not found");
          
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");
          
          var effObj = qe.project.getAudioEffectByName(effectName);
          if (!effObj || !effObj.name) return __error("Audio effect not found: " + effectName);
          qeClip.addAudioEffect(effObj);
          return __result({ applied: true, effect: effectName });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    remove_effect: {
      description: "Remove an effect from a clip by its index or name. Uses QE DOM in Premiere 25.4+.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
          effect_index: {
            type: "number",
            description: "Index of the effect to remove (0-based). Use get_clip_properties to see effects list.",
          },
          effect_name: {
            type: "string",
            description: "Name of the effect to remove (alternative to effect_index). Removes the LAST occurrence if multiple match.",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; effect_index?: number; effect_name?: string }) => {
        const script = buildToolScript(`
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");

          var clip = result.clip;
          var targetIdx = -1;
          var effectName = "";
          ${args.effect_index !== undefined ? `
          if (${args.effect_index} >= clip.components.numItems) return __error("Effect index out of range");
          targetIdx = ${args.effect_index};
          effectName = clip.components[targetIdx].displayName;
          ` : `
          var wantedName = "${escapeForExtendScript(args.effect_name || "")}";
          for (var i = clip.components.numItems - 1; i >= 0; i--) {
            if (clip.components[i].displayName === wantedName) {
              targetIdx = i;
              effectName = wantedName;
              break;
            }
          }
          if (targetIdx === -1) return __error("Effect not found: " + wantedName);
          `}

          // Premiere 25.4: clip.components[i].remove() returns "not a function".
          // The working path is the QE-level component: qeClip.getComponentAt(idx).remove()
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("QE sequence unavailable");
          var qeTrack = result.trackType === "video"
            ? qeSeq.getVideoTrackAt(result.trackIndex)
            : qeSeq.getAudioTrackAt(result.trackIndex);
          if (!qeTrack) return __error("QE track not found");
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");
          var qeComp = qeClip.getComponentAt(targetIdx);
          if (!qeComp) return __error("QE component not found at index " + targetIdx);

          var beforeCount = clip.components.numItems;
          qeComp.remove();
          var afterCount = clip.components.numItems;

          return __result({
            removed: afterCount < beforeCount,
            effect: effectName,
            indexRemoved: targetIdx,
            componentsBefore: beforeCount,
            componentsAfter: afterCount
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    list_available_effects: {
      description:
        "List all available video effects in Premiere Pro. Uses QE DOM. " +
        "Bug #78 fix: detects duplicate display names (e.g., 'Noise', 'Transform' appear 2x) and flags them with `duplicateGroup` + `dupIndex`. " +
        "Callers can pass `effect_index` to `apply_effect` to disambiguate (e.g., `apply_effect(name='Noise', effect_index=42)` vs `effect_index=43`).",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          app.enableQE();
          var effects = qe.project.getVideoEffectList();
          var list = [];
          var counts = {};
          for (var i = 0; i < effects.length; i++) {
            var nm = String(effects[i]);
            counts[nm] = (counts[nm] || 0) + 1;
          }
          var seen = {};
          for (var j = 0; j < effects.length; j++) {
            var nm2 = String(effects[j]);
            var entry = { name: nm2, index: j };
            if (counts[nm2] > 1) {
              seen[nm2] = (seen[nm2] || 0);
              entry.duplicateGroup = nm2;
              entry.dupIndex = seen[nm2];
              entry.dupCount = counts[nm2];
              seen[nm2]++;
            }
            list.push(entry);
          }
          return __result(list);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    list_available_audio_effects: {
      description:
        "List all available audio effects in Premiere Pro. Uses QE DOM. " +
        "Bug #78 fix: flags duplicate display names with `duplicateGroup` + `dupIndex` so callers can disambiguate.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          app.enableQE();
          var effects = qe.project.getAudioEffectList();
          var list = [];
          var counts = {};
          for (var i = 0; i < effects.length; i++) {
            var nm = String(effects[i]);
            counts[nm] = (counts[nm] || 0) + 1;
          }
          var seen = {};
          for (var j = 0; j < effects.length; j++) {
            var nm2 = String(effects[j]);
            var entry = { name: nm2, index: j };
            if (counts[nm2] > 1) {
              seen[nm2] = (seen[nm2] || 0);
              entry.duplicateGroup = nm2;
              entry.dupIndex = seen[nm2];
              entry.dupCount = counts[nm2];
              seen[nm2]++;
            }
            list.push(entry);
          }
          return __result(list);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    color_correct: {
      description:
        "Apply basic color correction to a clip using Lumetri Color. " +
        "B2-2 (v1.2.75): `value_mode` — `absolute` (default, value overwrites) or `relative` (value is a DELTA added to the property's current value, e.g. nudge Exposure +0.3 from wherever it is). " +
        "Values are clamped to documented ranges; the result reports each property's `{value, mode, current, clamped}` so you can see what actually landed.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
          value_mode: {
            type: "string",
            enum: ["absolute", "relative"],
            description: "absolute (default): each value overwrites. relative: each value is a delta added to the current property value (read-then-add). Useful for composite/brand-kit grading.",
          },
          exposure: { type: "number", description: "Exposure (absolute -4.0..4.0; clamped -5..5). In relative mode this is a delta." },
          contrast: { type: "number", description: "Contrast (-100..100). Delta in relative mode." },
          highlights: { type: "number", description: "Highlights (-100..100). Delta in relative mode." },
          shadows: { type: "number", description: "Shadows (-100..100). Delta in relative mode." },
          whites: { type: "number", description: "Whites (-100..100). Delta in relative mode." },
          blacks: { type: "number", description: "Blacks (-100..100). Delta in relative mode." },
          temperature: { type: "number", description: "Color temperature (unclamped). Delta in relative mode." },
          tint: { type: "number", description: "Tint (unclamped). Delta in relative mode." },
          saturation: { type: "number", description: "Saturation (0..200, 100 = normal). Delta in relative mode." },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        value_mode?: "absolute" | "relative";
        exposure?: number;
        contrast?: number;
        highlights?: number;
        shadows?: number;
        whites?: number;
        blacks?: number;
        temperature?: number;
        tint?: number;
        saturation?: number;
      }) => {
        const valueMode = args.value_mode === "relative" ? "relative" : "absolute";
        // Per-property [min,max] clamp ranges. null = no clamp on that side.
        // Each line: prop displayName, requested value, clamp min, clamp max, changes key.
        const cc = (displayName: string, value: number, min: string, max: string, key: string) =>
          `if (name === "${displayName}") { var c = __computeLumetriValue(prop, ${value}, __vmode, ${min}, ${max}); try { prop.setValue(c.value, true); changes.${key} = c; } catch(eCC) { changes.${key} = { error: eCC.toString(), requested: ${value} }; } }`;
        // First apply Lumetri Color effect, then set its properties
        const script = buildToolScript(`
          app.enableQE();
          var __vmode = "${valueMode}";
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");

          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");

          // Apply Lumetri Color if not already present
          var clip = result.clip;
          var hasLumetri = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Lumetri Color") {
              hasLumetri = true;
              break;
            }
          }

          if (!hasLumetri) {
            var qeTrack = qeSeq.getVideoTrackAt(result.trackIndex);
            var qeClip = __getQEClip(result);
            // B2-1: alias-lookup survives an effect-level rename (see __findEffectByAliases).
            var lumetriFound = __findEffectByAliases(["Lumetri Color", "AE.ADBE Lumetri", "Lumetri"]);
            if (!lumetriFound) return __error("Lumetri Color effect unavailable in this Premiere build");
            qeClip.addVideoEffect(lumetriFound.effect);
          }

          // Set Lumetri properties via __computeLumetriValue (B2-2: absolute/relative + clamp).
          // Bug #74: "Saturation" appears 3x in Lumetri (Basic / Creative / Color Wheels).
          // Iterating in order and stopping at first "Saturation" hits Basic Correction
          // — which is what we want — but the OTHER two Saturation entries are color
          // arrays, not numbers. We skip any Saturation prop whose current value is not a
          // plain number (also makes relative-mode read safe — non-number current → absolute).
          var changes = {};
          var saturationAttempts = 0;
          var saturationErrors = [];
          for (var i = 0; i < clip.components.numItems; i++) {
            var comp = clip.components[i];
            if (comp.displayName === "Lumetri Color") {
              for (var p = 0; p < comp.properties.numItems; p++) {
                var prop = comp.properties[p];
                var name = prop.displayName;
                ${args.exposure !== undefined ? cc("Exposure", args.exposure, "-5", "5", "exposure") : ""}
                ${args.contrast !== undefined ? cc("Contrast", args.contrast, "-100", "100", "contrast") : ""}
                ${args.highlights !== undefined ? cc("Highlights", args.highlights, "-100", "100", "highlights") : ""}
                ${args.shadows !== undefined ? cc("Shadows", args.shadows, "-100", "100", "shadows") : ""}
                ${args.whites !== undefined ? cc("Whites", args.whites, "-100", "100", "whites") : ""}
                ${args.blacks !== undefined ? cc("Blacks", args.blacks, "-100", "100", "blacks") : ""}
                ${args.temperature !== undefined ? cc("Temperature", args.temperature, "null", "null", "temperature") : ""}
                ${args.tint !== undefined ? cc("Tint", args.tint, "null", "null", "tint") : ""}
                ${args.saturation !== undefined ? `
                if (name === "Saturation") {
                  saturationAttempts++;
                  var curVal = null;
                  try { curVal = prop.getValue(); } catch(eGS) {}
                  if (typeof curVal === "number" && changes.saturation === undefined) {
                    var cSat = __computeLumetriValue(prop, ${args.saturation}, __vmode, 0, 200);
                    try { prop.setValue(cSat.value, true); changes.saturation = cSat; }
                    catch(eSt) { saturationErrors.push("idx " + p + " setValue: " + eSt.toString()); }
                  }
                }
                ` : ""}
              }
              break;
            }
          }
          ${args.saturation !== undefined ? `if (changes.saturation === undefined) {
            return __error("Bug #74: could not set Lumetri Saturation. Attempts=" + saturationAttempts + " errors=" + saturationErrors.join("; "));
          }` : ""}

          return __result({ colorCorrected: true, clipName: clip.name, valueMode: __vmode, changes: changes });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

  };
}
