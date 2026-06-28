import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

// Lumetri Color property names used in Effect Controls
// All values are normalized unless noted.
// Basic Correction: Input LUT, WB (Temp/Tint), Tone (Exposure/Contrast/Highlights/Shadows/Whites/Blacks/Saturation)
// Creative: Look (LUT), Faded Film, Sharpen, Vibrance, Saturation, Shadow/Midtone/Highlight Tint
// Curves, Color Wheels, HSL Secondary, Vignette
//
// The matchName for Lumetri Color is "AdobeLumetriLook/Color" (Premiere 25+) or "AdobeColor".
// We apply properties via the DOM Effect Controls panel path:
// clip.components → find Lumetri → iterate properties recursively.

type LookPreset = {
  label: string;
  description: string;
  // Basic panel values (all optional)
  basic?: {
    exposure?: number;       // -5 to +5
    contrast?: number;       // -100 to +100
    highlights?: number;     // -100 to +100
    shadows?: number;        // -100 to +100
    whites?: number;         // -100 to +100
    blacks?: number;         // -100 to +100
    saturation?: number;     // 0 to 200, 100 = normal
    temperature?: number;    // -100 to +100 (WB shift)
    tint?: number;           // -100 to +100
  };
  // Creative panel values
  creative?: {
    faded_film?: number;     // 0 to 100
    sharpen?: number;        // 0 to 100
    vibrance?: number;       // -100 to +100
    saturation?: number;     // 0 to 200
  };
  // Vignette
  vignette?: {
    amount?: number;         // -100 to +100 (negative = darken edges)
    midpoint?: number;       // 0 to 100
    roundness?: number;      // -100 to +100
    feather?: number;        // 0 to 100
  };
};

const LOOK_PRESETS: Record<string, LookPreset> = {
  cinematic: {
    label: "Cinematic",
    description: "Film-like: lifted blacks, slight desaturation, warm highlights, subtle vignette. Good for drama, narrative, documentary storytelling.",
    basic: { contrast: 15, highlights: -20, shadows: 25, blacks: 15, saturation: 85, temperature: 10 },
    creative: { faded_film: 18, vibrance: -8 },
    vignette: { amount: -25, midpoint: 55, feather: 80 },
  },
  documentary: {
    label: "Documentary",
    description: "Naturalistic and clean. Slight contrast lift, neutral whites, no fading. Optimized for talking-head interviews and B-roll.",
    basic: { contrast: 20, highlights: -10, shadows: 10, saturation: 95 },
    creative: { sharpen: 15, vibrance: 5 },
    vignette: { amount: -15, midpoint: 60, feather: 90 },
  },
  vibrant: {
    label: "Vibrant",
    description: "Punchy and energetic. High saturation, lifted exposure, crisp highlights. Best for YouTube, social media, travel, sports.",
    basic: { exposure: 0.2, contrast: 25, highlights: -15, shadows: 15, saturation: 120 },
    creative: { sharpen: 20, vibrance: 25, faded_film: 0 },
    vignette: { amount: -10, midpoint: 65, feather: 85 },
  },
  corporate: {
    label: "Corporate",
    description: "Clean, professional, neutral. Minimal color shift, just a slight contrast and saturation boost. Good for presentations, interviews, product demos.",
    basic: { contrast: 10, highlights: -5, shadows: 5, saturation: 100, temperature: 3 },
    creative: { sharpen: 10, vibrance: 0 },
    vignette: { amount: -8, midpoint: 70, feather: 95 },
  },
  cool: {
    label: "Cool / Teal",
    description: "Blue-shifted, slightly desaturated. Works for tech, finance, thriller, winter aesthetics.",
    basic: { contrast: 15, highlights: -15, shadows: 10, saturation: 90, temperature: -20, tint: -5 },
    creative: { vibrance: -10, faded_film: 5 },
    vignette: { amount: -18, midpoint: 58, feather: 80 },
  },
  warm: {
    label: "Warm / Golden",
    description: "Warm orange-gold tone. Good for lifestyle, food, fashion, sunset scenes.",
    basic: { contrast: 12, highlights: -10, shadows: 12, saturation: 105, temperature: 25, tint: 5 },
    creative: { vibrance: 15, faded_film: 8 },
    vignette: { amount: -20, midpoint: 55, feather: 85 },
  },
  flat: {
    label: "Flat / Log-like",
    description: "Reduce contrast and saturation for a flat base suitable for further grading. Lifted blacks, reduced contrast.",
    basic: { exposure: 0.1, contrast: -35, highlights: -30, shadows: 30, blacks: 25, saturation: 75 },
    creative: { faded_film: 25, vibrance: -15 },
    vignette: { amount: 0, midpoint: 50, feather: 80 },
  },
  high_contrast: {
    label: "High Contrast",
    description: "Deep blacks, bright whites, punchy mids. Good for action, horror, moody commercial work.",
    basic: { exposure: 0.1, contrast: 50, highlights: -25, shadows: -20, whites: 15, blacks: -20, saturation: 95 },
    creative: { sharpen: 20, faded_film: 0 },
    vignette: { amount: -30, midpoint: 50, feather: 75 },
  },
};

export function getEffectsLookPresetsTools(bridgeOptions: BridgeOptions) {
  return {
    apply_look_preset: {
      description:
        "Apply a named color look preset (Lumetri Color) to a clip in one call. " +
        "Each preset is a curated bundle of Basic Correction + Creative + Vignette settings " +
        "designed for a specific project type. Available presets: " +
        Object.entries(LOOK_PRESETS)
          .map(([k, v]) => `'${k}' — ${v.description}`)
          .join(" | ") +
        " The tool adds Lumetri Color to the clip if not already present, then sets the preset values. " +
        "Use 'flat' as a base before manual grading; use the others as finishing looks. " +
        "Combine with apply_lut for external LUT support. " +
        "All preset values can be individually overridden via the overrides parameter.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the video clip (from get_timeline_summary / get_selected_clips).",
          },
          preset: {
            type: "string",
            enum: Object.keys(LOOK_PRESETS),
            description: "Preset name. One of: " + Object.keys(LOOK_PRESETS).join(", "),
          },
          overrides: {
            type: "object",
            description:
              "Override individual Basic values after applying the preset. " +
              "Keys: exposure, contrast, highlights, shadows, whites, blacks, saturation, temperature, tint, " +
              "faded_film, sharpen, vibrance, vignette_amount. Values are the same scale as the preset definition.",
            additionalProperties: { type: "number" },
          },
          strength: {
            type: "number",
            description:
              "Scale all preset values by this factor (0.0–1.0, default 1.0). " +
              "Use 0.5 to apply at half intensity, useful for subtle grading or stacking looks.",
          },
        },
        required: ["node_id", "preset"],
      },
      handler: async (args: {
        node_id: string;
        preset: string;
        overrides?: Record<string, number>;
        strength?: number;
      }) => {
        const preset = LOOK_PRESETS[args.preset];
        if (!preset) {
          return { success: false, error: `Unknown preset '${args.preset}'. Valid: ${Object.keys(LOOK_PRESETS).join(", ")}` };
        }

        const strength = Math.max(0, Math.min(1, args.strength ?? 1.0));
        const overrides = args.overrides ?? {};

        // Merge: preset values × strength, then apply overrides
        const basic = { ...preset.basic };
        const creative = { ...preset.creative };
        const vignette = { ...preset.vignette };

        // Scale by strength
        if (strength !== 1.0) {
          for (const k of Object.keys(basic) as (keyof typeof basic)[]) {
            if (basic[k] !== undefined) basic[k] = (basic[k] as number) * strength;
          }
          for (const k of Object.keys(creative) as (keyof typeof creative)[]) {
            if (creative[k] !== undefined) creative[k] = (creative[k] as number) * strength;
          }
          if (vignette.amount !== undefined) vignette.amount = vignette.amount * strength;
        }

        // Apply overrides
        if ("exposure"       in overrides) basic.exposure       = overrides.exposure;
        if ("contrast"       in overrides) basic.contrast       = overrides.contrast;
        if ("highlights"     in overrides) basic.highlights     = overrides.highlights;
        if ("shadows"        in overrides) basic.shadows        = overrides.shadows;
        if ("whites"         in overrides) basic.whites         = overrides.whites;
        if ("blacks"         in overrides) basic.blacks         = overrides.blacks;
        if ("saturation"     in overrides) basic.saturation     = overrides.saturation;
        if ("temperature"    in overrides) basic.temperature    = overrides.temperature;
        if ("tint"           in overrides) basic.tint           = overrides.tint;
        if ("faded_film"     in overrides) creative.faded_film  = overrides.faded_film;
        if ("sharpen"        in overrides) creative.sharpen     = overrides.sharpen;
        if ("vibrance"       in overrides) creative.vibrance    = overrides.vibrance;
        if ("vignette_amount" in overrides) vignette.amount     = overrides.vignette_amount;

        // Build the ExtendScript property-setting block.
        // Lumetri Color exposes nested panels (Basic Correction, Creative, Vignette) under
        // the main component. We locate them by displayName and set child properties.
        // The property displayNames are localized but consistent within a Premiere version.
        const basicLines: string[] = [];
        const setBasic = (prop: string, val: number | undefined) => {
          if (val === undefined) return;
          basicLines.push(`__setLumetriProp(basicPanel, "${prop}", ${val.toFixed(4)});`);
        };
        setBasic("Exposure", basic.exposure);
        setBasic("Contrast", basic.contrast);
        setBasic("Highlights", basic.highlights);
        setBasic("Shadows", basic.shadows);
        setBasic("Whites", basic.whites);
        setBasic("Blacks", basic.blacks);
        setBasic("Saturation", basic.saturation);
        setBasic("White Balance Selector", undefined); // skip; temp/tint set below
        setBasic("Temperature", basic.temperature);
        setBasic("Tint", basic.tint);

        const creativeLines: string[] = [];
        const setCreative = (prop: string, val: number | undefined) => {
          if (val === undefined) return;
          creativeLines.push(`__setLumetriProp(creativePanel, "${prop}", ${val.toFixed(4)});`);
        };
        setCreative("Faded Film", creative.faded_film);
        setCreative("Sharpen", creative.sharpen);
        setCreative("Vibrance", creative.vibrance);
        setCreative("Saturation", creative.saturation);

        const vignetteLines: string[] = [];
        const setVignette = (prop: string, val: number | undefined) => {
          if (val === undefined) return;
          vignetteLines.push(`__setLumetriProp(vignettePanel, "${prop}", ${val.toFixed(4)});`);
        };
        setVignette("Amount", vignette.amount);
        setVignette("Midpoint", vignette.midpoint);
        setVignette("Roundness", vignette.roundness);
        setVignette("Feather", vignette.feather);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");

          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found: ${escapeForExtendScript(args.node_id)}");
          if (result.trackType !== "video") return __error("apply_look_preset: video clips only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");
          var clip = result.clip;

          // Find or add Lumetri Color
          var LUMETRI_NAMES = ["Lumetri Color", "AdobeLumetriLook/Color", "AdobeColor", "lumetri"];
          var lumetriComp = null;
          for (var ci = 0; ci < clip.components.numItems; ci++) {
            var comp = clip.components[ci];
            var dn = comp.displayName || "";
            for (var li = 0; li < LUMETRI_NAMES.length; li++) {
              if (dn.indexOf(LUMETRI_NAMES[li]) >= 0) { lumetriComp = comp; break; }
            }
            if (lumetriComp) break;
          }

          var didAdd = false;
          if (!lumetriComp) {
            // Apply Lumetri Color via QE
            var lumetriEff = qe.project.getVideoEffectByName("Lumetri Color");
            if (!lumetriEff || !lumetriEff.name) {
              lumetriEff = qe.project.getVideoEffectByName("AdobeLumetriLook/Color");
            }
            if (!lumetriEff || !lumetriEff.name) return __error("Lumetri Color effect not found in QE list. Ensure Premiere Pro is fully loaded.");
            qeClip.addVideoEffect(lumetriEff);
            didAdd = true;
            // Re-find the component after adding
            for (var ci2 = clip.components.numItems - 1; ci2 >= 0; ci2--) {
              var comp2 = clip.components[ci2];
              var dn2 = comp2.displayName || "";
              for (var li2 = 0; li2 < LUMETRI_NAMES.length; li2++) {
                if (dn2.indexOf(LUMETRI_NAMES[li2]) >= 0) { lumetriComp = comp2; break; }
              }
              if (lumetriComp) break;
            }
            if (!lumetriComp) return __error("Lumetri Color applied but component not found on clip");
          }

          // Helper: find a panel (sub-component group) inside Lumetri by displayName, then set a child property.
          // Lumetri's properties are FLAT on older builds but GROUPED on 25+.
          // Strategy: search all properties recursively for a matching displayName.
          function __setLumetriProp(panel, propName, value) {
            if (!panel) return false;
            // Flat search within the panel (or the root component if panel = lumetriComp)
            var src = panel.properties || panel;
            if (!src || !src.numItems) return false;
            for (var pi = 0; pi < src.numItems; pi++) {
              var p = src[pi];
              if (!p) continue;
              if (p.displayName === propName) {
                try { p.setValue(value, true); return true; } catch(eS) { return false; }
              }
            }
            return false;
          }

          // Find panels by displayName on lumetriComp.properties
          var basicPanel = null, creativePanel = null, vignettePanel = null;
          for (var pi = 0; pi < lumetriComp.properties.numItems; pi++) {
            var pp = lumetriComp.properties[pi];
            if (!pp) continue;
            var pdn = pp.displayName || "";
            if (pdn === "Basic Correction" || pdn === "Basic") basicPanel = pp;
            else if (pdn === "Creative") creativePanel = pp;
            else if (pdn === "Vignette") vignettePanel = pp;
          }
          // Fallback: if Lumetri uses a flat structure (older build), panels stay null
          // and __setLumetriProp receives null — it returns false silently.
          // In that case also try searching lumetriComp directly.
          if (!basicPanel) basicPanel = lumetriComp;
          if (!creativePanel) creativePanel = lumetriComp;
          if (!vignettePanel) vignettePanel = lumetriComp;

          var applied = {};

          // === Basic Correction ===
          ${basicLines.join("\n          ")}

          // === Creative ===
          ${creativeLines.join("\n          ")}

          // === Vignette ===
          ${vignetteLines.join("\n          ")}

          return __result({
            clipName: clip.name,
            preset: "${escapeForExtendScript(args.preset)}",
            presetLabel: "${escapeForExtendScript(preset.label)}",
            strength: ${strength.toFixed(3)},
            lumetriAdded: didAdd,
            note: "Look applied. Use compare_effect_settings to verify landed values, or get_effect_properties for the full Lumetri state."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    list_look_presets: {
      description:
        "List all available color look presets with their descriptions. " +
        "Use this to discover which preset fits your project before calling apply_look_preset.",
      parameters: { type: "object" as const, properties: {} },
      handler: async () => {
        const presets = Object.entries(LOOK_PRESETS).map(([key, val]) => ({
          key,
          label: val.label,
          description: val.description,
          panels: [
            val.basic ? "basic_correction" : null,
            val.creative ? "creative" : null,
            val.vignette ? "vignette" : null,
          ].filter(Boolean),
        }));
        return {
          success: true,
          data: {
            total: presets.length,
            presets,
            usage: "Call apply_look_preset(node_id, preset) to apply. Use strength (0.0–1.0) to blend. Use overrides to tweak individual values.",
          },
        };
      },
    },

    batch_apply_look_preset: {
      description:
        "Apply a color look preset to every clip on a video track (or within a time range). " +
        "Adds Lumetri Color and sets all preset values in one pass. " +
        "Same presets as apply_look_preset: cinematic, documentary, vibrant, corporate, cool, warm, flat, high_contrast. " +
        "Use strength to control intensity (0.5 = half strength). " +
        "Returns per-clip results so you can verify and catch any failures.",
      parameters: {
        type: "object" as const,
        properties: {
          preset: {
            type: "string",
            enum: Object.keys(LOOK_PRESETS),
            description: "Preset name.",
          },
          track_index: {
            type: "number",
            description: "0-based video track index (default: 0).",
          },
          time_range_start_seconds: {
            type: "number",
            description: "Optional: only process clips that overlap this time range.",
          },
          time_range_end_seconds: {
            type: "number",
            description: "Optional: end of time range filter.",
          },
          strength: {
            type: "number",
            description: "Scale all preset values (0.0–1.0, default 1.0).",
          },
          skip_if_lumetri_present: {
            type: "boolean",
            description: "Skip clips that already have Lumetri Color (default: false — re-apply and overwrite).",
          },
        },
        required: ["preset"],
      },
      handler: async (args: {
        preset: string;
        track_index?: number;
        time_range_start_seconds?: number;
        time_range_end_seconds?: number;
        strength?: number;
        skip_if_lumetri_present?: boolean;
      }) => {
        const preset = LOOK_PRESETS[args.preset];
        if (!preset) {
          return { success: false, error: `Unknown preset '${args.preset}'. Valid: ${Object.keys(LOOK_PRESETS).join(", ")}` };
        }

        const trackIndex = args.track_index ?? 0;
        const strength = Math.max(0, Math.min(1, args.strength ?? 1.0));
        const skipIfPresent = args.skip_if_lumetri_present === true;
        const hasTimeRange = args.time_range_start_seconds !== undefined || args.time_range_end_seconds !== undefined;
        const rangeStart = args.time_range_start_seconds ?? -Infinity;
        const rangeEnd   = args.time_range_end_seconds   ?? Infinity;

        // Merge preset + strength into flat value set for ExtendScript interpolation
        const b = preset.basic ?? {};
        const c = preset.creative ?? {};
        const v = preset.vignette ?? {};
        const s = strength;

        type NumOrUndef = number | undefined;
        const scale = (n: NumOrUndef) => n !== undefined ? (n * s).toFixed(4) : null;

        const basicProps = ([
          ["Exposure",    scale(b.exposure)],
          ["Contrast",    scale(b.contrast)],
          ["Highlights",  scale(b.highlights)],
          ["Shadows",     scale(b.shadows)],
          ["Whites",      scale(b.whites)],
          ["Blacks",      scale(b.blacks)],
          ["Saturation",  scale(b.saturation)],
          ["Temperature", scale(b.temperature)],
          ["Tint",        scale(b.tint)],
        ] as [string, string | null][]).filter((x): x is [string, string] => x[1] !== null);

        const creativeProps = ([
          ["Faded Film", scale(c.faded_film)],
          ["Sharpen",    scale(c.sharpen)],
          ["Vibrance",   scale(c.vibrance)],
          ["Saturation", scale(c.saturation)],
        ] as [string, string | null][]).filter((x): x is [string, string] => x[1] !== null);

        const vignetteProps = ([
          ["Amount",     v.amount !== undefined ? (v.amount * s).toFixed(4) : null],
          ["Midpoint",   v.midpoint?.toFixed(4) ?? null],
          ["Roundness",  v.roundness?.toFixed(4) ?? null],
          ["Feather",    v.feather?.toFixed(4) ?? null],
        ] as [string, string | null][]).filter((x): x is [string, string] => x[1] !== null);

        // Generate property-set lines for each panel
        const makeSetLines = (pairs: [string, string][]) =>
          pairs.map(([name, val]) =>
            `__setLumetriProp(targetPanel, "${escapeForExtendScript(name)}", ${val});`
          ).join("\n              ");

        const script = buildToolScript(`
          app.enableQE();
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");

          var domTrack = seq.videoTracks[${trackIndex}];
          if (!domTrack) return __error("Video track ${trackIndex} not found.");

          var lumetriEff = qe.project.getVideoEffectByName("Lumetri Color");
          if (!lumetriEff || !lumetriEff.name) lumetriEff = qe.project.getVideoEffectByName("AdobeLumetriLook/Color");
          if (!lumetriEff || !lumetriEff.name) return __error("Lumetri Color effect not found.");

          var LUMETRI_NAMES = ["Lumetri Color", "AdobeLumetriLook/Color", "AdobeColor", "lumetri"];
          var skipIfPresent = ${skipIfPresent ? "true" : "false"};
          var rangeStart = ${hasTimeRange ? rangeStart : "-Infinity"};
          var rangeEnd   = ${hasTimeRange ? rangeEnd : "Infinity"};

          function __findLumetri(clip) {
            for (var ci = 0; ci < clip.components.numItems; ci++) {
              var dn = (clip.components[ci].displayName || "");
              for (var li = 0; li < LUMETRI_NAMES.length; li++) {
                if (dn.indexOf(LUMETRI_NAMES[li]) >= 0) return clip.components[ci];
              }
            }
            return null;
          }

          function __setLumetriProp(panel, propName, value) {
            if (!panel) return false;
            var src = panel.properties || panel;
            if (!src || !src.numItems) return false;
            for (var pi = 0; pi < src.numItems; pi++) {
              var p = src[pi];
              if (!p) continue;
              if (p.displayName === propName) {
                try { p.setValue(value, true); return true; } catch(e) { return false; }
              }
            }
            return false;
          }

          function __applyPreset(lumetriComp) {
            var basicPanel = null, creativePanel = null, vignettePanel = null;
            for (var pi = 0; pi < lumetriComp.properties.numItems; pi++) {
              var pp = lumetriComp.properties[pi];
              if (!pp) continue;
              var pdn = pp.displayName || "";
              if (pdn === "Basic Correction" || pdn === "Basic") basicPanel = pp;
              else if (pdn === "Creative") creativePanel = pp;
              else if (pdn === "Vignette") vignettePanel = pp;
            }
            if (!basicPanel) basicPanel = lumetriComp;
            if (!creativePanel) creativePanel = lumetriComp;
            if (!vignettePanel) vignettePanel = lumetriComp;

            // Basic
            var targetPanel = basicPanel;
            ${makeSetLines(basicProps)}

            // Creative
            targetPanel = creativePanel;
            ${makeSetLines(creativeProps)}

            // Vignette
            targetPanel = vignettePanel;
            ${makeSetLines(vignetteProps)}
          }

          var results = [];
          for (var c = 0; c < domTrack.clips.numItems; c++) {
            var clip = domTrack.clips[c];
            var clipStart = __ticksToSeconds(clip.start.ticks);
            var clipEnd   = __ticksToSeconds(clip.end.ticks);
            if (clipEnd <= rangeStart || clipStart >= rangeEnd) continue;

            var existing = __findLumetri(clip);
            if (existing && skipIfPresent) {
              results.push({ clip: clip.name, startSeconds: clipStart, status: "skipped_lumetri_present" });
              continue;
            }

            var fr = { trackIndex: ${trackIndex}, clipIndex: c, trackType: "video", clip: clip };
            var qeClip = __getQEClip(fr);
            if (!qeClip) {
              results.push({ clip: clip.name, startSeconds: clipStart, status: "error", error: "QE clip not found" });
              continue;
            }

            var didAdd = false;
            if (!existing) {
              try { qeClip.addVideoEffect(lumetriEff); didAdd = true; }
              catch(eAdd) {
                results.push({ clip: clip.name, startSeconds: clipStart, status: "error", error: "addVideoEffect: " + eAdd.toString() });
                continue;
              }
            }

            // Re-find after potential add
            var lumetriComp = __findLumetri(clip);
            if (!lumetriComp) {
              results.push({ clip: clip.name, startSeconds: clipStart, status: "error", error: "Lumetri component not found after add" });
              continue;
            }

            try {
              __applyPreset(lumetriComp);
              results.push({ clip: clip.name, startSeconds: clipStart, status: didAdd ? "added_and_applied" : "overwritten", lumetriAdded: didAdd });
            } catch(eP) {
              results.push({ clip: clip.name, startSeconds: clipStart, status: "error", error: "applyPreset: " + eP.toString() });
            }
          }

          var added = 0, overwritten = 0, skipped = 0, errors = 0;
          for (var r = 0; r < results.length; r++) {
            var s = results[r].status;
            if (s === "added_and_applied") added++;
            else if (s === "overwritten") overwritten++;
            else if (s === "skipped_lumetri_present") skipped++;
            else errors++;
          }

          return __result({
            preset: "${escapeForExtendScript(args.preset)}",
            presetLabel: "${escapeForExtendScript(preset.label)}",
            trackIndex: ${trackIndex},
            strength: ${strength.toFixed(3)},
            addedCount: added,
            overwrittenCount: overwritten,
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
