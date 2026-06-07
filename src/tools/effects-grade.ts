import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

/**
 * Effects / grade tools (WS-3, v1.2.93) — ported from the ayushozha audit's
 * effects/grade group. Built on the repo's verified effect/keyframe DOM idioms
 * (clip.components[i].displayName/matchName · comp.properties[p] · prop.getValue ·
 * prop.setValue · prop.setTimeVarying/addKey/setValueAtKey/getKeys · __findClip /
 * __findClipForMutation). compare_effect_settings is read-only; the other two
 * MUTATE (read-back verified) — test on a SANDBOX.
 */

// Shared ES3 helpers: safe property-value getter + component/property finders.
const GRADE_HELPERS = `
  function __pv(prop){
    var v = null;
    try { v = prop.getValue(0, 0); } catch (e) { try { v = prop.getValue(); } catch (e2) {} }
    if (v === null || v === undefined) return null;
    if (typeof v === "number" || typeof v === "boolean") return v;
    if (typeof v === "string") return (v.length > 200) ? null : v;
    try { var s = String(v); if (s && s !== "[object Object]" && s.length <= 200) return s; } catch (e3) {}
    return null;
  }
  function __findComp(clip, name){
    for (var i = 0; i < clip.components.numItems; i++) {
      var c = clip.components[i];
      var dn = null, mn = null;
      try { dn = c.displayName; } catch (e) {}
      try { mn = c.matchName; } catch (e2) {}
      if (dn === name || mn === name) return c;
    }
    return null;
  }
  function __isInternal(name){
    if (name === null || name === undefined) return true;
    var s = String(name);
    if (s.length === 0) return true;
    if (!/[A-Za-z0-9]/.test(s)) return true;
    return false;
  }
  // collect { displayName: value } for non-internal, primitive-valued props (first occurrence wins)
  function __collectProps(comp){
    var out = {}; var order = [];
    for (var p = 0; p < comp.properties.numItems; p++) {
      var prop = comp.properties[p];
      var dn = null; try { dn = prop.displayName; } catch (e) { continue; }
      if (__isInternal(dn)) continue;
      if (out.hasOwnProperty(dn)) continue;
      var val = __pv(prop);
      out[dn] = val; order.push(dn);
    }
    return { values: out, order: order };
  }
`;

export function getEffectsGradeTools(bridgeOptions: BridgeOptions) {
  return {
    compare_effect_settings: {
      description: "Compare a named effect's property values between two clips, listing which properties match and which differ (with both values). Read-only. Identify clips by node_id (from list_clip_effects / get_full_sequence_info). Useful to spot why two clips look different or to audit a copied grade.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id_1: { type: "string", description: "Node ID of the first clip." },
          node_id_2: { type: "string", description: "Node ID of the second clip." },
          effect_name: { type: "string", description: "Effect display name (or matchName) present on BOTH clips, e.g. 'Lumetri Color', 'Motion', 'Gaussian Blur'." },
        },
        required: ["node_id_1", "node_id_2", "effect_name"],
      },
      handler: async (args: { node_id_1: string; node_id_2: string; effect_name: string }) => {
        const script = buildToolScript(`
          var name = "${escapeForExtendScript(args.effect_name)}";
          ${GRADE_HELPERS}
          var r1 = __findClip("${escapeForExtendScript(args.node_id_1)}");
          if (!r1 || r1.error || !r1.clip) return __error("Clip 1 not found: ${escapeForExtendScript(args.node_id_1)}");
          var r2 = __findClip("${escapeForExtendScript(args.node_id_2)}");
          if (!r2 || r2.error || !r2.clip) return __error("Clip 2 not found: ${escapeForExtendScript(args.node_id_2)}");
          var c1 = __findComp(r1.clip, name);
          if (!c1) return __error("Effect '" + name + "' not found on clip 1 ('" + r1.clip.name + "')");
          var c2 = __findComp(r2.clip, name);
          if (!c2) return __error("Effect '" + name + "' not found on clip 2 ('" + r2.clip.name + "')");
          var a = __collectProps(c1), b = __collectProps(c2);
          // union of property names, c1 order first then any c2-only
          var names = a.order.slice(0);
          for (var k = 0; k < b.order.length; k++) { var present = false; for (var m = 0; m < names.length; m++) { if (names[m] === b.order[k]) { present = true; break; } } if (!present) names.push(b.order[k]); }
          var diffs = [], same = 0;
          for (var n = 0; n < names.length; n++) {
            var nm = names[n];
            var v1 = a.values.hasOwnProperty(nm) ? a.values[nm] : null;
            var v2 = b.values.hasOwnProperty(nm) ? b.values[nm] : null;
            if (v1 === v2) same++; else diffs.push({ property: nm, value1: v1, value2: v2 });
          }
          return __result({ effect: name, clip1: { nodeId: "${escapeForExtendScript(args.node_id_1)}", name: r1.clip.name }, clip2: { nodeId: "${escapeForExtendScript(args.node_id_2)}", name: r2.clip.name }, propertyCount: names.length, sameCount: same, diffCount: diffs.length, differences: diffs });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    animate_effect_parameter: {
      description: "Apply a SERIES of keyframes to one effect property in a single call, from a list of {time, value} points (bulk version of add_keyframe). Enables time-varying, adds each key, sets its value, then read-back verifies via prop.getKeys(). MUTATES — test on a SANDBOX. NOTE: `time` is in seconds relative to the CLIP start (clip-local, e.g. 0 = first frame of the clip), and enabling time-varying auto-creates one initial keyframe, so keyCountAfter is requested or requested+1 (the auto-key merges when it coincides with one of your times — e.g. a key at time 0). The result reports keyframesAdded separately. value is numeric.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the clip." },
          effect_name: { type: "string", description: "Effect display name or matchName, e.g. 'Motion', 'Gaussian Blur', 'Lumetri Color'." },
          property_name: { type: "string", description: "Property display name within the effect, e.g. 'Scale', 'Opacity', 'Blurriness'." },
          keyframes: {
            type: "array",
            description: "Array of keyframe points, each {time: <seconds>, value: <number>}. e.g. [{\"time\":0,\"value\":100},{\"time\":2,\"value\":150}].",
            items: {
              type: "object",
              properties: {
                time: { type: "number", description: "Time in seconds relative to the CLIP start (clip-local; 0 = first frame of the clip)." },
                value: { type: "number", description: "Numeric value at this time." },
              },
              required: ["time", "value"],
            },
          },
        },
        required: ["node_id", "effect_name", "property_name", "keyframes"],
      },
      handler: async (args: { node_id: string; effect_name: string; property_name: string; keyframes: Array<{ time: number; value: number }> }) => {
        const kfs = (args.keyframes || []).filter((k) => typeof k.time === "number" && typeof k.value === "number");
        if (kfs.length === 0) {
          return { success: false, error: "keyframes must be a non-empty array of {time, value} with numeric fields." };
        }
        const kfLiteral = "[" + kfs.map((k) => `{t:${Number(k.time)},v:${Number(k.value)}}`).join(",") + "]";
        const script = buildToolScript(`
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var clip = __fc.result.clip;
          var effectName = "${escapeForExtendScript(args.effect_name)}";
          var propName = "${escapeForExtendScript(args.property_name)}";
          var __kfs = ${kfLiteral};
          ${GRADE_HELPERS}
          var comp = __findComp(clip, effectName);
          if (!comp) return __error("Effect not found: " + effectName);
          var prop = null;
          for (var p = 0; p < comp.properties.numItems; p++) { var dn = null; try { dn = comp.properties[p].displayName; } catch (e) {} if (dn === propName) { prop = comp.properties[p]; break; } }
          if (!prop) return __error("Property '" + propName + "' not found on effect '" + effectName + "'");
          try { if (typeof prop.areKeyframesSupported === "function" && !prop.areKeyframesSupported()) return __error("Property '" + propName + "' does not support keyframes."); } catch (e) {}
          try { prop.setTimeVarying(true); } catch (eTV) { return __error("setTimeVarying failed: " + eTV.toString()); }
          var added = 0, errors = [];
          for (var i = 0; i < __kfs.length; i++) {
            try { prop.addKey(__kfs[i].t); prop.setValueAtKey(__kfs[i].t, __kfs[i].v, true); added++; }
            catch (eK) { errors.push({ time: __kfs[i].t, error: eK.toString() }); }
          }
          var keyTimes = [];
          try { var keys = prop.getKeys(); for (var k = 0; k < keys.length; k++) { try { keyTimes.push(__ticksToSeconds(keys[k].ticks)); } catch (e2) { try { keyTimes.push(Number(keys[k])); } catch (e3) {} } } } catch (eGK) {}
          var verified = (added === __kfs.length) && (keyTimes.length >= added);
          return __result({ animated: verified, verified: verified, clip: clip.name, effect: effectName, property: propName, requested: __kfs.length, keyframesAdded: added, keyCountAfter: keyTimes.length, keyTimes: keyTimes, errorCount: errors.length, errors: errors.slice(0, 10) });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_color_grade_to_all: {
      description: "Copy a named effect's settings from a source clip to EVERY other clip on a track that already carries the same effect (a batch grade-match). Copies primitive (number/boolean) property values only; clips that don't have the effect are skipped with a reason (it does NOT auto-add the effect — add it first with apply_lumetri/apply_effect if needed). Returns the props-copied count per clip (each is a setValue that didn't throw); to confirm the landed values, run compare_effect_settings between the source and a target. MUTATES — test on a SANDBOX. Defaults to the source clip's own video track.",
      parameters: {
        type: "object" as const,
        properties: {
          source_node_id: { type: "string", description: "Node ID of the reference clip that has the desired grade." },
          effect_name: { type: "string", description: "Effect display name to copy. Default 'Lumetri Color'." },
          track_index: { type: "number", description: "0-based VIDEO track index to apply across. Default: the source clip's own track. Use -1 for ALL video tracks." },
          include_source: { type: "boolean", description: "Also re-apply to the source clip itself (no-op). Default false." },
        },
        required: ["source_node_id"],
      },
      handler: async (args: { source_node_id: string; effect_name?: string; track_index?: number; include_source?: boolean }) => {
        const effectName = args.effect_name ?? "Lumetri Color";
        const trackIndex = typeof args.track_index === "number" ? args.track_index : "null";
        const includeSource = args.include_source === true ? "true" : "false";
        const script = buildToolScript(`
          var effectName = "${escapeForExtendScript(effectName)}";
          var __trackIndex = ${trackIndex};
          var __includeSource = ${includeSource};
          ${GRADE_HELPERS}
          var sr = __findClip("${escapeForExtendScript(args.source_node_id)}");
          if (!sr || sr.error || !sr.clip) return __error("Source clip not found: ${escapeForExtendScript(args.source_node_id)}");
          var sourceClip = sr.clip;
          var sourceNodeId = sourceClip.nodeId;
          var srcComp = __findComp(sourceClip, effectName);
          if (!srcComp) return __error("Effect '" + effectName + "' not found on the source clip ('" + sourceClip.name + "'). Add it first (apply_lumetri/apply_effect).");
          var src = __collectProps(srcComp); // values + order
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          // resolve target video tracks
          var trackList = [];
          if (__trackIndex === null) { trackList.push(sr.trackIndex); }
          else if (__trackIndex === -1) { for (var t = 0; t < seq.videoTracks.numTracks; t++) trackList.push(t); }
          else { trackList.push(__trackIndex); }
          var applied = [], skipped = [];
          for (var ti = 0; ti < trackList.length; ti++) {
            var tIdx = trackList[ti];
            if (tIdx < 0 || tIdx >= seq.videoTracks.numTracks) { skipped.push({ track: tIdx, reason: "track index out of range" }); continue; }
            var track = seq.videoTracks[tIdx];
            for (var c = 0; c < track.clips.numItems; c++) {
              var clip = track.clips[c];
              if (clip.nodeId === sourceNodeId && !__includeSource) continue;
              var comp = __findComp(clip, effectName);
              if (!comp) { skipped.push({ clip: clip.name, track: tIdx, reason: "no '" + effectName + "' effect" }); continue; }
              var copied = 0;
              for (var oi = 0; oi < src.order.length; oi++) {
                var nm = src.order[oi];
                var val = src.values[nm];
                if (val === null || (typeof val !== "number" && typeof val !== "boolean")) continue; // only safe primitive copies
                for (var p = 0; p < comp.properties.numItems; p++) {
                  var dn = null; try { dn = comp.properties[p].displayName; } catch (e) {}
                  if (dn === nm) { try { comp.properties[p].setValue(val, true); copied++; } catch (eS) {} break; }
                }
              }
              applied.push({ clip: clip.name, track: tIdx, propsCopied: copied });
            }
          }
          return __result({ effect: effectName, source: { nodeId: sourceNodeId, name: sourceClip.name }, tracksTargeted: trackList, sourcePropCount: src.order.length, appliedCount: applied.length, skippedCount: skipped.length, applied: applied.slice(0, 50), skipped: skipped.slice(0, 50) });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
  };
}
