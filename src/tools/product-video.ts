import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

// ─────────────────────────────────────────────────────────────────────────────
// Product-video tools — free, built-in Premiere Pro only.
// Designed for studio product videos (water filter, consumer goods, etc.).
// ─────────────────────────────────────────────────────────────────────────────

// Lumetri Basic Correction presets (matched by displayName, not index).
// Values: Temperature/Tint/Contrast/Highlights/Shadows/Whites/Blacks = -100..+100
//         Exposure = -5..+5 (EV stops)
//         Saturation = 0..200 (100 = original)
const COLOR_LOOKS: Record<string, {
  label: string;
  temperature: number; tint: number; exposure: number; contrast: number;
  highlights: number; shadows: number; whites: number; blacks: number;
  saturation: number; vibrance: number;
}> = {
  water_clean: {
    label: "Water Clean — cool, fresh, minimal",
    temperature: -8, tint: 0, exposure: 0.1, contrast: 5,
    highlights: -15, shadows: 5, whites: 8, blacks: -3,
    saturation: 95, vibrance: 5,
  },
  warm_trust: {
    label: "Warm Trust — approachable, testimonial-friendly",
    temperature: 8, tint: 2, exposure: 0, contrast: 3,
    highlights: -8, shadows: 8, whites: 5, blacks: 0,
    saturation: 108, vibrance: 8,
  },
  cool_premium: {
    label: "Cool Premium — sophisticated, high-end product feel",
    temperature: -15, tint: 0, exposure: 0.15, contrast: 8,
    highlights: -20, shadows: 0, whites: 12, blacks: -8,
    saturation: 88, vibrance: 0,
  },
  bright_hero: {
    label: "Bright Hero — airy, clean hero shot",
    temperature: 0, tint: 0, exposure: 0.25, contrast: -5,
    highlights: -25, shadows: 20, whites: 8, blacks: 5,
    saturation: 100, vibrance: 5,
  },
  neutral_clean: {
    label: "Neutral Clean — safe, balanced starting point",
    temperature: 0, tint: 0, exposure: 0, contrast: 0,
    highlights: -5, shadows: 5, whites: 3, blacks: 0,
    saturation: 102, vibrance: 3,
  },
};

export function getProductVideoTools(bridgeOptions: BridgeOptions) {
  return {
    apply_product_color_look: {
      description:
        "Apply a named Lumetri Color preset optimised for product videos (water filter, consumer goods, studio shooting). " +
        "Applies Lumetri Color if not already present, then writes Basic Correction + Creative Vibrance. " +
        "Presets: water_clean (cool/minimal), warm_trust (testimonial), cool_premium (high-end), " +
        "bright_hero (airy hero shot), neutral_clean (safe baseline). " +
        "All matched by property displayName — safe across Premiere versions. " +
        "Run on an adjustment layer to grade the whole sequence, or per-clip for shot-specific tweaks.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip or adjustment layer to grade",
          },
          look: {
            type: "string",
            enum: Object.keys(COLOR_LOOKS),
            description: "Color look preset name",
          },
          intensity: {
            type: "number",
            description: "Scale factor 0.0–1.0 applied to all deltas (default: 1.0 = full strength, 0.5 = half strength)",
          },
        },
        required: ["node_id", "look"],
      },
      handler: async (args: { node_id: string; look: string; intensity?: number }) => {
        const look = COLOR_LOOKS[args.look];
        if (!look) {
          return { success: false, error: `Unknown look: ${args.look}. Available: ${Object.keys(COLOR_LOOKS).join(", ")}` };
        }
        const intensity = args.intensity ?? 1.0;
        const sc = (v: number) => v * intensity;

        // Vibrance is in Creative section — verified index 42 (set_lumetri_creative)
        const vibrance = sc(look.vibrance);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");

          var res = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!res) return __error("Clip not found: ${escapeForExtendScript(args.node_id)}");
          if (res.trackType !== "video") return __error("apply_product_color_look is video-only");

          var clip = res.clip;
          var qeClip = __getQEClip(res);
          if (!qeClip) return __error("QE clip not found");

          // ── Ensure Lumetri Color is applied ────────────────────────────────
          var lumetri = null;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Lumetri Color") { lumetri = clip.components[i]; break; }
          }
          if (!lumetri) {
            var lEff = qe.project.getVideoEffectByName("Lumetri Color");
            if (!lEff || !lEff.name) return __error("Lumetri Color not available in this Premiere build");
            qeClip.addVideoEffect(lEff);
            for (var j = 0; j < clip.components.numItems; j++) {
              if (clip.components[j].displayName === "Lumetri Color") { lumetri = clip.components[j]; break; }
            }
          }
          if (!lumetri) return __error("Lumetri Color applied but not readable — try again");

          // ── Write Basic Correction by displayName (safe across Premiere versions) ──
          var bcTargets = {
            "Temperature": ${sc(look.temperature)},
            "Tint":        ${sc(look.tint)},
            "Exposure":    ${sc(look.exposure)},
            "Contrast":    ${sc(look.contrast)},
            "Highlights":  ${sc(look.highlights)},
            "Shadows":     ${sc(look.shadows)},
            "Whites":      ${sc(look.whites)},
            "Blacks":      ${sc(look.blacks)},
            "Saturation":  ${look.saturation === 0 ? 0 : 100 + sc(look.saturation - 100)}
          };
          var changes = {};
          for (var bi = 0; bi < lumetri.properties.numItems; bi++) {
            var bprop = lumetri.properties[bi];
            var bname = "";
            try { bname = bprop.displayName; } catch(e) {}
            if (bcTargets.hasOwnProperty(bname) && changes[bname] === undefined) {
              try { bprop.setValue(bcTargets[bname], true); changes[bname] = bcTargets[bname]; }
              catch(eBC) { changes[bname] = "err:" + eBC; }
            }
          }

          // ── Write Creative Vibrance (index 42, verified 26.2.2) ────────────
          var vibranceWritten = false;
          if (${vibrance} !== 0) {
            var vProp = lumetri.properties[42];
            if (vProp && vProp.displayName === "Vibrance") {
              try { vProp.setValue(${vibrance}, true); vibranceWritten = true; } catch(eV) {}
            }
            // Fallback: scan by name if index mismatched
            if (!vibranceWritten) {
              for (var vi = 35; vi < 55; vi++) {
                var vp = lumetri.properties[vi];
                if (vp && vp.displayName === "Vibrance") {
                  try { vp.setValue(${vibrance}, true); vibranceWritten = true; break; } catch(eVF) {}
                }
              }
            }
          }

          return __result({
            applied: true,
            look: "${escapeForExtendScript(args.look)}",
            label: "${look.label}",
            intensity: ${intensity},
            basicCorrection: changes,
            vibrance: vibranceWritten ? ${vibrance} : "skipped"
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    list_product_color_looks: {
      description: "List all available product color look presets with descriptions. Use before apply_product_color_look to pick the right one.",
      parameters: { type: "object" as const, properties: {}, required: [] },
      handler: async () => {
        return {
          success: true,
          data: Object.entries(COLOR_LOOKS).map(([key, v]) => ({
            name: key,
            label: v.label,
            temperature: v.temperature,
            saturation: v.saturation,
          })),
        };
      },
    },
  };
}
