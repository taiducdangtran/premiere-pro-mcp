import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getEffectsBlurShadowTools(bridgeOptions: BridgeOptions) {
  return {
    apply_lens_distortion_correction: {
      description:
        "Apply Lens Distortion effect to correct fisheye/wide-angle camera distortion (GoPro, action cam, fisheye lenses). " +
        "Uses Premiere's 'Lens Distortion' effect. Tune curvature/decentering via set_effect_property after apply.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          curvature: { type: "number", description: "Lens curvature -100 to 100. Positive = correct barrel distortion (fisheye), negative = pincushion. Default: -50 for typical GoPro." },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; curvature?: number }) => {
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Lens Distortion is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Lens Distortion") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Lens Distortion");
            if (!eff || !eff.name) return __error("Lens Distortion effect not found");
            qeClip.addVideoEffect(eff);
          }

          ${args.curvature !== undefined ? `
          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Lens Distortion") {
              for (var p = 0; p < comp.properties.numItems; p++) {
                if (comp.properties[p].displayName === "Curvature") {
                  comp.properties[p].setValue(${args.curvature}, true);
                  break;
                }
              }
              break;
            }
          }
          ` : ""}

          return __result({ applied: !already, clipName: clip.name, curvature: ${args.curvature !== undefined ? args.curvature : "null"} });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_drop_shadow: {
      description:
        "Apply Drop Shadow effect to a clip with sensible defaults (45° angle, 50% opacity, 5px distance, soft edge). " +
        "Useful for making titles/graphics pop on busy backgrounds. All visual params optional.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          opacity: { type: "number", description: "Shadow opacity 0-100 (default 50)" },
          direction: { type: "number", description: "Shadow angle in degrees 0-360 (default 135 = down-right)" },
          distance: { type: "number", description: "Shadow distance in pixels (default 5)" },
          softness: { type: "number", description: "Edge softness 0-100 (default 10)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; opacity?: number; direction?: number; distance?: number; softness?: number }) => {
        const setLines: string[] = [];
        if (args.opacity !== undefined) setLines.push(`if (n === "Opacity") prop.setValue(${args.opacity}, true);`);
        if (args.direction !== undefined) setLines.push(`if (n === "Direction") prop.setValue(${args.direction}, true);`);
        if (args.distance !== undefined) setLines.push(`if (n === "Distance") prop.setValue(${args.distance}, true);`);
        if (args.softness !== undefined) setLines.push(`if (n === "Softness") prop.setValue(${args.softness}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Drop Shadow is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Drop Shadow") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Drop Shadow");
            if (!eff || !eff.name) return __error("Drop Shadow effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Drop Shadow") {
              for (var p = 0; p < comp.properties.numItems; p++) {
                var prop = comp.properties[p];
                var n = prop.displayName;
                ${setLines.join("\n                ")}
              }
              break;
            }
          }

          return __result({ applied: !already, clipName: clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    burn_in_timecode: {
      description:
        "Apply the 'Timecode' effect to burn the timecode into the rendered video — useful for dailies, QC reviews, " +
        "and reference cuts. Adds the effect with default settings; use set_effect_property to tune position/opacity/size.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          opacity: { type: "number", description: "Burn-in opacity 0-100 (default: leave Premiere default)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; opacity?: number }) => {
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Timecode is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Timecode") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Timecode");
            if (!eff || !eff.name) return __error("Timecode effect not found");
            qeClip.addVideoEffect(eff);
          }

          ${args.opacity !== undefined ? `
          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Timecode") {
              for (var p = 0; p < comp.properties.numItems; p++) {
                if (comp.properties[p].displayName === "Opacity") {
                  comp.properties[p].setValue(${args.opacity}, true);
                  break;
                }
              }
              break;
            }
          }
          ` : ""}

          return __result({ applied: !already, clipName: clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_basic_3d: {
      description:
        "Apply Basic 3D effect (swivel/tilt/distance/specular highlight). " +
        "Useful for tilting titles/clips for stylistic 3D look. All transform params optional.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          swivel: { type: "number", description: "Horizontal rotation in degrees -180 to 180 (default 0)" },
          tilt: { type: "number", description: "Vertical rotation in degrees -180 to 180 (default 0)" },
          distance_to_image: { type: "number", description: "Distance to image (perspective) -1000 to 1000 (default 0)" },
          specular_highlight: { type: "boolean", description: "Show specular highlight (default false)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        swivel?: number;
        tilt?: number;
        distance_to_image?: number;
        specular_highlight?: boolean;
      }) => {
        const setLines: string[] = [];
        if (args.swivel !== undefined) setLines.push(`if (n === "Swivel") prop.setValue(${args.swivel}, true);`);
        if (args.tilt !== undefined) setLines.push(`if (n === "Tilt") prop.setValue(${args.tilt}, true);`);
        if (args.distance_to_image !== undefined) setLines.push(`if (n === "Distance to Image") prop.setValue(${args.distance_to_image}, true);`);
        if (args.specular_highlight !== undefined) setLines.push(`if (n === "Show Specular Highlight") prop.setValue(${args.specular_highlight}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Basic 3D is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Basic 3D") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Basic 3D");
            if (!eff || !eff.name) return __error("Basic 3D effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Basic 3D") {
              for (var p = 0; p < comp.properties.numItems; p++) {
                var prop = comp.properties[p];
                var n = prop.displayName;
                ${setLines.join("\n                ")}
              }
              break;
            }
          }

          return __result({ applied: !already, clipName: clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_directional_blur: {
      description:
        "Apply Directional Blur — motion-style blur in a specific direction. Use blur_length 5-30 for subtle motion feel, 50-100 for strong streaking.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          direction: { type: "number", description: "Direction in degrees 0-360 (default 0 = horizontal right-to-left motion)" },
          blur_length: { type: "number", description: "Blur length 0-1000 (default 10)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; direction?: number; blur_length?: number }) => {
        // Bug #140: GPU "Impact" migration renamed props (Direction→Angle, Blur Length→Amount).
        // Match by alias + read-back verify via __setEffectParams.
        const specs: string[] = [];
        if (args.direction !== undefined) specs.push(`{ aliases: ["Direction","Angle"], value: ${args.direction}, label: "direction" }`);
        if (args.blur_length !== undefined) specs.push(`{ aliases: ["Blur Length","Amount"], value: ${args.blur_length}, label: "blur_length" }`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Directional Blur is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Directional Blur") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Directional Blur");
            if (!eff || !eff.name) return __error("Directional Blur effect not found");
            qeClip.addVideoEffect(eff);
          }

          var __specs = [${specs.join(", ")}];
          var __pres = { paramsApplied: [], paramsSkipped: [] };
          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Directional Blur") {
              __pres = __setEffectParams(comp, __specs);
              if (__pres.paramsSkipped.length > 0) __pres.availablePropertyNames = __effectPropNames(comp);
              break;
            }
          }

          return __result({ applied: !already, clipName: clip.name, paramsApplied: __pres.paramsApplied, paramsSkipped: __pres.paramsSkipped, availablePropertyNames: __pres.availablePropertyNames });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_black_white: {
      description:
        "Apply Black & White conversion to a clip. Simple toggle effect — desaturates the image to monochrome. " +
        "For tonal control over individual color channels, use Lumetri Color → HSL Secondary instead.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string }) => {
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Black & White is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Black & White") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Black & White");
            if (!eff || !eff.name) return __error("Black & White effect not found");
            qeClip.addVideoEffect(eff);
          }

          return __result({ applied: !already, clipName: clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_invert: {
      description:
        "Apply Invert effect — inverts color channels (negative image look). Channel selector controls which channels are inverted (RGB by default; can target individual R/G/B/A or alpha-only).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          channel: {
            type: "string",
            enum: ["RGB", "Red", "Green", "Blue", "Alpha", "Hue", "Lightness", "Saturation", "Yellow", "Magenta", "Cyan"],
            description: "Channel to invert (default 'RGB' = all color channels)",
          },
          blend_with_original: { type: "number", description: "Blend with original 0-100 (0 = full inverted, 100 = unchanged). Default 0." },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; channel?: string; blend_with_original?: number }) => {
        // Premiere 25.4: Channel is enum int, not string. Mapping verified empirically.
        const channelMap: Record<string, number> = {
          "RGB": 0, "Red": 1, "Green": 2, "Blue": 3, "Alpha": 4,
          "Hue": 5, "Lightness": 6, "Saturation": 7,
          "Yellow": 8, "Magenta": 9, "Cyan": 10,
        };
        const setLines: string[] = [];
        if (args.channel !== undefined) {
          const v = channelMap[args.channel];
          if (v === undefined) throw new Error(`Invalid channel: ${args.channel}`);
          setLines.push(`if (n === "Channel") prop.setValue(${v}, true);`);
        }
        if (args.blend_with_original !== undefined) setLines.push(`if (n === "Blend With Original") prop.setValue(${args.blend_with_original}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Invert is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Invert") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Invert");
            if (!eff || !eff.name) return __error("Invert effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Invert") {
              for (var p = 0; p < comp.properties.numItems; p++) {
                var prop = comp.properties[p];
                var n = prop.displayName;
                ${setLines.join("\n                ")}
              }
              break;
            }
          }

          return __result({ applied: !already, clipName: clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_gaussian_blur: {
      description:
        "Apply Gaussian Blur — soft, even blur. Use blurriness 5-20 for subtle softening, 30-80 for strong defocus. " +
        "Direction: 'Horizontal and Vertical' (default), 'Horizontal', or 'Vertical' for motion-style blur.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          blurriness: { type: "number", description: "Blur amount 0-250 (default: leave Premiere default)" },
          blur_dimensions: {
            type: "string",
            enum: ["Horizontal and Vertical", "Horizontal", "Vertical"],
            description: "Blur direction (default: 'Horizontal and Vertical')",
          },
          repeat_edge_pixels: { type: "boolean", description: "Repeat edge pixels to avoid transparent edges (default: true)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; blurriness?: number; blur_dimensions?: string; repeat_edge_pixels?: boolean }) => {
        const dirMap: Record<string, number> = { "Horizontal and Vertical": 1, "Horizontal": 2, "Vertical": 3 };
        // Bug #140: Gaussian Blur → AE.Impact_Blur_FX renames "Blurriness"→"Amount".
        const specs: string[] = [];
        if (args.blurriness !== undefined) specs.push(`{ aliases: ["Blurriness","Amount"], value: ${args.blurriness}, label: "blurriness" }`);
        if (args.blur_dimensions !== undefined) {
          const d = dirMap[args.blur_dimensions];
          if (d) specs.push(`{ aliases: ["Blur Dimensions","Dimensions"], value: ${d}, label: "blur_dimensions" }`);
        }
        if (args.repeat_edge_pixels !== undefined) specs.push(`{ aliases: ["Repeat Edge Pixels"], value: ${args.repeat_edge_pixels ? "true" : "false"}, label: "repeat_edge_pixels" }`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Gaussian Blur is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Gaussian Blur") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Gaussian Blur");
            if (!eff || !eff.name) return __error("Gaussian Blur effect not found");
            qeClip.addVideoEffect(eff);
          }

          var __specs = [${specs.join(", ")}];
          var __pres = { paramsApplied: [], paramsSkipped: [] };
          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Gaussian Blur") {
              __pres = __setEffectParams(comp, __specs);
              if (__pres.paramsSkipped.length > 0) __pres.availablePropertyNames = __effectPropNames(comp);
              break;
            }
          }

          return __result({ applied: !already, clipName: clip.name, paramsApplied: __pres.paramsApplied, paramsSkipped: __pres.paramsSkipped, availablePropertyNames: __pres.availablePropertyNames });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_mosaic: {
      description:
        "Apply Mosaic (pixelate) effect — useful for blurring out faces, license plates, sensitive info, or for stylistic chunky-pixel look. " +
        "Higher block count = finer pixels (less obscured). " +
        "⚠️ Premiere 26+ note: Adobe replaced legacy Mosaic with the GPU 'Impact Mosaic', a tiling-art effect with a SINGLE tile count (no separate H/V) and no sharp-colors toggle. On 26+, horizontal_blocks/vertical_blocks map (lossy) to 'Num. Tiles' using the larger of the two so face/plate blur-out still works; sharp_colors has no equivalent and is honest-skipped (see paramsSkipped). For full Impact-Mosaic styling (Shape, Distortion, Tile Roundness, …) use apply_effect_with_properties.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          horizontal_blocks: { type: "number", description: "Horizontal block count 1-1000 (lower = chunkier; default 10). On Premiere 26+ Impact Mosaic this maps to 'Num. Tiles'." },
          vertical_blocks: { type: "number", description: "Vertical block count 1-1000 (default 10). On Premiere 26+ Impact Mosaic there is no separate vertical count; the larger of horizontal/vertical drives 'Num. Tiles'." },
          sharp_colors: { type: "boolean", description: "Sharp colors (no anti-aliasing between blocks) (default false). No equivalent on Premiere 26+ Impact Mosaic — honest-skipped there." },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; horizontal_blocks?: number; vertical_blocks?: number; sharp_colors?: boolean }) => {
        // Bug #140 (v1.2.38 → mosaic hard-map): legacy Mosaic has separate H/V block
        // counts; Premiere 26's AE.Impact_Mosaic_FX is a different (tiling-art) effect
        // with a single "Num. Tiles". Emit BOTH legacy specs AND an Impact "Num. Tiles"
        // spec (= max of provided H/V, lossy) so whichever variant the build resolved
        // gets the right value; the non-applicable specs honest-skip. sharp_colors has
        // no Impact equivalent.
        const specs: string[] = [];
        if (args.horizontal_blocks !== undefined) specs.push(`{ aliases: ["Horizontal Blocks"], value: ${args.horizontal_blocks}, label: "horizontal_blocks" }`);
        if (args.vertical_blocks !== undefined) specs.push(`{ aliases: ["Vertical Blocks"], value: ${args.vertical_blocks}, label: "vertical_blocks" }`);
        const tileVals = [args.horizontal_blocks, args.vertical_blocks].filter((v): v is number => v !== undefined);
        if (tileVals.length > 0) {
          const tiles = Math.max(...tileVals);
          specs.push(`{ aliases: ["Num. Tiles"], value: ${tiles}, label: "num_tiles" }`);
        }
        if (args.sharp_colors !== undefined) specs.push(`{ aliases: ["Sharp Colors"], value: ${args.sharp_colors ? "true" : "false"}, label: "sharp_colors" }`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Mosaic is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Mosaic") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Mosaic");
            if (!eff || !eff.name) return __error("Mosaic effect not found");
            qeClip.addVideoEffect(eff);
          }

          var __specs = [${specs.join(", ")}];
          var __pres = { paramsApplied: [], paramsSkipped: [] };
          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Mosaic") {
              __pres = __setEffectParams(comp, __specs);
              if (__pres.paramsSkipped.length > 0) __pres.availablePropertyNames = __effectPropNames(comp);
              break;
            }
          }

          return __result({ applied: !already, clipName: clip.name, paramsApplied: __pres.paramsApplied, paramsSkipped: __pres.paramsSkipped, availablePropertyNames: __pres.availablePropertyNames });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_lens_flare: {
      description:
        "Apply Lens Flare effect — bright sun/light spot with rays. Default position is center; flare_brightness controls intensity. " +
        "Lens type changes the optical character (50-300mm zoom = standard, 35mm prime = sharper).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          flare_brightness: { type: "number", description: "Brightness 0-300 (default ~100)" },
          lens_type: {
            type: "string",
            enum: ["50-300mm Zoom", "35mm Prime", "105mm Prime"],
            description: "Lens optical type (default '50-300mm Zoom')",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; flare_brightness?: number; lens_type?: string }) => {
        const lensMap: Record<string, number> = { "50-300mm Zoom": 1, "35mm Prime": 2, "105mm Prime": 3 };
        const setLines: string[] = [];
        if (args.flare_brightness !== undefined) setLines.push(`if (n === "Flare Brightness") prop.setValue(${args.flare_brightness}, true);`);
        if (args.lens_type !== undefined) {
          const v = lensMap[args.lens_type];
          if (v) setLines.push(`if (n === "Lens Type") prop.setValue(${v}, true);`);
        }

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Lens Flare is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Lens Flare") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Lens Flare");
            if (!eff || !eff.name) return __error("Lens Flare effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Lens Flare") {
              for (var p = 0; p < comp.properties.numItems; p++) {
                var prop = comp.properties[p];
                var n = prop.displayName;
                ${setLines.join("\n                ")}
              }
              break;
            }
          }

          return __result({ applied: !already, clipName: clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_skin_tone_smoothing: {
      description:
        "Apply skin tone smoothing — combines Camera Blur (light) with optional contrast preservation. " +
        "Subtle by default (intensity=20). For full beauty work, follow with Lumetri HSL Secondary keyed on skin tone.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          intensity: { type: "number", description: "Smoothing intensity 0-100 (default 20). Higher = more skin smoothing but loses detail." },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; intensity?: number }) => {
        const intensity = args.intensity ?? 20;
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Skin tone smoothing is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Camera Blur") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Camera Blur");
            if (!eff || !eff.name) return __error("Camera Blur effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Camera Blur") {
              for (var p = 0; p < comp.properties.numItems; p++) {
                var prop = comp.properties[p];
                var n = prop.displayName;
                if (n === "Percent Blur" || n === "Blur Length" || n === "Blur") prop.setValue(${intensity}, true);
              }
              break;
            }
          }

          return __result({
            applied: !already,
            clipName: clip.name,
            intensity: ${intensity},
            note: "Mild smoothing via Camera Blur. For full beauty work, layer with Lumetri HSL Secondary keyed on skin tone."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_skin_soften: {
      description:
        "Native Premiere skin softening — frequency-separation-lite, a free replacement for the (paid) Beauty Box plugin. " +
        "Duplicates the source clip onto the video track ABOVE it (V+1), applies Gaussian Blur to the duplicate, and blends it back via Opacity. " +
        "The blur smooths even-tone skin while the sharp original underneath keeps eyes/lips/hair detail through the opacity gap; the background picks up a gentle softlight (a pleasant fake depth-of-field). " +
        "Presets: light (blur 12 / opacity 25%, brief on-screen presenter), normal (20 / 35%, default — review/explainer talking-head), heavy (30 / 50%, beauty/cosmetic close-up). " +
        "NO MASK: Premiere 26.x removed the ExtendScript mask API (see BLOCKED.md), and a fixed mask can't track a moving face, so this is intentionally full-frame. " +
        "PRECONDITION: an empty video track must exist directly above the source's range (call add_track first if V+1 is missing). If V+1 is occupied across the clip's range the tool ABORTS without mutating unless allow_overwrite=true. " +
        "DATA-SAFE: additive only — it never removes or edits the source clip. It stamps the source in/out onto the master projectItem (snapshot+restored) so the copy lands at the exact trimmed length, places via overwriteClip (the mechanism that works on 26.2.2 — insertClip silently no-ops, see #149), then VERIFIES the duplicate landed before reporting success. " +
        "26.x note: Gaussian Blur is now AE.Impact_Blur_FX, so the blur amount property is 'Amount' (legacy 'Blurriness'); 'Repeat Edge Pixels' has no Impact equivalent and honest-skips (Edge Behavior already defaults to repeat). " +
        "CAVEAT: a speed-changed source re-lands at native length (timeline span ≠ source in/out span) — apply before speed changes, or verify overlay alignment. Running again stacks ANOTHER duplicate on the next track up.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the source video clip (on V1 or any lower track). The duplicate is placed on the track directly above it." },
          intensity: {
            type: "string",
            enum: ["light", "normal", "heavy"],
            description: "Strength preset. Default 'normal'. light=blur 12/opacity 25%; normal=blur 20/opacity 35%; heavy=blur 30/opacity 50%.",
          },
          allow_overwrite: {
            type: "boolean",
            description: "If true, allow the duplicate to overwrite clips already occupying the destination range on V+1. Default false → the tool aborts (no mutation) when V+1 is occupied, reporting the occupying clips.",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; intensity?: string; allow_overwrite?: boolean }) => {
        const presets: Record<string, { blur: number; opacity: number }> = {
          light: { blur: 12, opacity: 25 },
          normal: { blur: 20, opacity: 35 },
          heavy: { blur: 30, opacity: 50 },
        };
        const intensity = args.intensity && presets[args.intensity] ? args.intensity : "normal";
        const p = presets[intensity];
        const allowOverwrite = args.allow_overwrite === true;

        const script = buildToolScript(`
          // Big-integer (ticks string) compare — Number() loses precision on long sequences.
          function __tickCmp(a, b) {
            a = String(a); b = String(b);
            while (a.length > 1 && a.charAt(0) === "0") { a = a.substring(1); }
            while (b.length > 1 && b.charAt(0) === "0") { b = b.substring(1); }
            if (a.length !== b.length) return a.length < b.length ? -1 : 1;
            if (a < b) return -1;
            if (a > b) return 1;
            return 0;
          }
          // Half-open ranges [aS,aE) and [bS,bE) overlap iff aS < bE && bS < aE.
          function __ticksOverlap(aS, aE, bS, bE) {
            return __tickCmp(aS, bE) < 0 && __tickCmp(bS, aE) < 0;
          }

          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");

          // Bug #136: refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;
          if (result.trackType !== "video") return __error("Skin soften is video-only");

          var clip = result.clip;
          var seq = app.project.activeSequence;
          var srcTrackIndex = result.trackIndex;
          var newTrackIndex = srcTrackIndex + 1;
          if (newTrackIndex >= seq.videoTracks.numTracks) {
            return __result({
              failed: true,
              tool: "apply_skin_soften",
              error: "Track V" + (newTrackIndex + 1) + " doesn't exist (need an empty video track ABOVE the source). Call add_track first, then retry.",
              sourceTrackIndex: srcTrackIndex,
              videoTrackCount: seq.videoTracks.numTracks
            });
          }

          var projItem = clip.projectItem;
          if (!projItem) {
            return __result({ failed: true, tool: "apply_skin_soften", error: "Cannot read clip.projectItem — needed to duplicate the clip. Source untouched." });
          }

          var startTicks = String(clip.start.ticks);
          var endTicks = String(clip.end.ticks);
          var inPointTicks = null, outPointTicks = null;
          try { inPointTicks = String(clip.inPoint.ticks); } catch (eIn) {}
          try { outPointTicks = String(clip.outPoint.ticks); } catch (eOut) {}

          var destTrack = seq.videoTracks[newTrackIndex];

          // TARGET SAFETY: refuse to clobber occupied destination range unless allowed.
          var occupying = [];
          for (var oi = 0; oi < destTrack.clips.numItems; oi++) {
            var oc = destTrack.clips[oi];
            if (__ticksOverlap(startTicks, endTicks, String(oc.start.ticks), String(oc.end.ticks))) {
              occupying.push({ name: oc.name, startTicks: String(oc.start.ticks), endTicks: String(oc.end.ticks) });
            }
          }
          var allowOverwrite = ${allowOverwrite ? "true" : "false"};
          if (occupying.length > 0 && !allowOverwrite) {
            return __result({
              failed: true, aborted: true, dataLossPrevented: true,
              tool: "apply_skin_soften",
              error: "Track V" + (newTrackIndex + 1) + " is occupied across the clip's range — refusing to overwrite. Free that range, add an empty track above, or pass allow_overwrite=true. Source untouched.",
              targetOccupied: occupying
            });
          }

          // Snapshot dest nodeIds to find the NEW clip after placement.
          var beforeIds = {};
          for (var bi = 0; bi < destTrack.clips.numItems; bi++) beforeIds[String(destTrack.clips[bi].nodeId)] = true;

          // Stamp the source in/out onto the master projItem so overwriteClip places a copy
          // of the exact trimmed length (never over-extends). Snapshot+restore the shared bin
          // entry — see master-projectitem-mutation-pattern.
          var prevInTicks = null, prevOutTicks = null;
          try { var pIn = projItem.getInPoint(); if (pIn && pIn.ticks) prevInTicks = String(pIn.ticks); } catch (ePin) {}
          try { var pOut = projItem.getOutPoint(); if (pOut && pOut.ticks) prevOutTicks = String(pOut.ticks); } catch (ePout) {}

          if (inPointTicks !== null && outPointTicks !== null) {
            var stampOk = true;
            try { projItem.setInPoint(inPointTicks, 4); projItem.setOutPoint(outPointTicks, 4); }
            catch (eStamp) { stampOk = false; }
            if (!stampOk) {
              try { if (prevInTicks !== null) projItem.setInPoint(prevInTicks, 4); } catch (eR1) {}
              try { if (prevOutTicks !== null) projItem.setOutPoint(prevOutTicks, 4); } catch (eR2) {}
              return __result({ failed: true, aborted: true, dataLossPrevented: true, tool: "apply_skin_soften", error: "Could not stamp source in/out onto the master projectItem; aborting before placement to avoid an unbounded overwrite. Source untouched." });
            }
          }

          // PLACE the duplicate on V+1 (video-only). Source is never removed.
          var placeErr = null;
          try { seq.overwriteClip(projItem, startTicks, newTrackIndex, -1); }
          catch (eO) { placeErr = eO.toString(); }

          // Restore the master projItem in/out — ALWAYS, even if placement threw.
          try { if (prevInTicks !== null) projItem.setInPoint(prevInTicks, 4); } catch (eRr1) {}
          try { if (prevOutTicks !== null) projItem.setOutPoint(prevOutTicks, 4); } catch (eRr2) {}

          // VERIFY: a NEW nodeId sitting at startTicks on the dest track.
          var newClip = null;
          for (var ai = 0; ai < destTrack.clips.numItems; ai++) {
            var nc = destTrack.clips[ai];
            if (!beforeIds[String(nc.nodeId)] && String(nc.start.ticks) === startTicks) { newClip = nc; break; }
          }
          if (!newClip) {
            return __result({
              failed: true, aborted: true, dataLossPrevented: true,
              tool: "apply_skin_soften",
              error: "Duplicate placement could not be verified on V" + (newTrackIndex + 1) + " (overwriteClip no-op / degraded API). Source clip untouched, nothing added." + (placeErr ? " overwriteClip error: " + placeErr : "")
            });
          }
          var newClipNodeId = String(newClip.nodeId);

          // Belt-and-suspenders trim correction on the duplicate (projItem stamp already sized it).
          try { if (inPointTicks !== null && typeof newClip.setInPoint === "function") newClip.setInPoint(inPointTicks, 1); } catch (eTi) {}
          try { if (outPointTicks !== null && typeof newClip.setOutPoint === "function") newClip.setOutPoint(outPointTicks, 1); } catch (eTo) {}

          // Resolve the QE wrapper for the duplicate (scan the QE target track for the item at startTicks).
          var qeTargetTrack = qeSeq.getVideoTrackAt(newTrackIndex);
          var qeNewClip = null;
          if (qeTargetTrack) {
            for (var qi = 0; qi < qeTargetTrack.numItems; qi++) {
              var qti = qeTargetTrack.getItemAt(qi);
              if (qti && qti.type !== "Empty" && String(qti.start.ticks) === startTicks) { qeNewClip = qti; break; }
            }
          }
          if (!qeNewClip) {
            return __result({
              failed: true, partial: true, dataLossPrevented: true,
              tool: "apply_skin_soften",
              error: "Duplicate placed on V" + (newTrackIndex + 1) + " but its QE wrapper could not be resolved to add the blur. The duplicate exists (no data loss); remove it manually or retry.",
              newClipNodeId: newClipNodeId
            });
          }

          // Add Gaussian Blur to the duplicate (idempotency guard).
          var alreadyBlur = false;
          for (var ci = 0; ci < newClip.components.numItems; ci++) {
            if (newClip.components[ci].displayName === "Gaussian Blur") { alreadyBlur = true; break; }
          }
          if (!alreadyBlur) {
            // B2-1: alias-lookup survives an effect-level rename (Impact migration / 27+).
            var blurFound = __findEffectByAliases(["Gaussian Blur", "AE.Impact_Blur_FX", "Gaussian Blur (Legacy)"]);
            if (!blurFound) {
              return __result({ failed: true, partial: true, dataLossPrevented: true, tool: "apply_skin_soften", error: "Gaussian Blur effect not resolvable; duplicate exists on V" + (newTrackIndex + 1) + " (no data loss).", newClipNodeId: newClipNodeId });
            }
            qeNewClip.addVideoEffect(blurFound.effect);
          }

          // Set blur amount (Impact alias-aware) + opacity blend.
          var blurReport = { paramsApplied: [], paramsSkipped: [] };
          var opReport = { paramsApplied: [], paramsSkipped: [] };
          for (var j = 0; j < newClip.components.numItems; j++) {
            var comp = newClip.components[j];
            if (comp.displayName === "Gaussian Blur") {
              blurReport = __setEffectParams(comp, [
                { aliases: ["Blurriness", "Amount"], value: ${p.blur}, label: "blurriness" },
                { aliases: ["Repeat Edge Pixels"], value: true, label: "repeat_edge_pixels" }
              ]);
              if (blurReport.paramsSkipped.length > 0) blurReport.availablePropertyNames = __effectPropNames(comp);
            }
            if (comp.displayName === "Opacity") {
              opReport = __setEffectParams(comp, [
                { aliases: ["Opacity"], value: ${p.opacity}, label: "opacity" }
              ]);
            }
          }

          return __result({
            applied: true,
            tool: "apply_skin_soften",
            dataLossPrevented: true,
            originalClipName: clip.name,
            sourceNodeId: String(clip.nodeId),
            newClipNodeId: newClipNodeId,
            sourceTrackIndex: srcTrackIndex,
            newTrackIndex: newTrackIndex,
            intensity: "${intensity}",
            requestedBlurriness: ${p.blur},
            requestedOpacity: ${p.opacity},
            blurParams: blurReport,
            opacityParams: opReport,
            targetOverwrote: occupying.length > 0 ? occupying : null,
            note: "Skin soften applied: Gaussian Blur on a V+1 duplicate, blended via Opacity. Blur amount uses Impact 'Amount' on 26.x ('Blurriness' on legacy); 'Repeat Edge Pixels' honest-skips on Impact. Scrub the timeline / render preview to confirm tone; adjust intensity if over/under-smoothed. Running again stacks another duplicate on the next track up."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_levels: {
      description:
        "Apply Levels effect — input/output black/white point control per channel. Use for fast contrast/exposure correction. " +
        "Channel: 'RGB' (default, all channels), 'Red', 'Green', 'Blue', or 'Alpha'.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          input_black: { type: "number", description: "Input black point 0-255 (default 0)" },
          input_white: { type: "number", description: "Input white point 0-255 (default 255)" },
          gamma: { type: "number", description: "Gamma 0.1-9.99 (default 1.0). Tool converts to Premiere's internal integer (1.0 → 100, 1.5 → 150)." },
          output_black: { type: "number", description: "Output black point 0-255 (default 0)" },
          output_white: { type: "number", description: "Output white point 0-255 (default 255)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        input_black?: number;
        input_white?: number;
        gamma?: number;
        output_black?: number;
        output_white?: number;
      }) => {
        const setLines: string[] = [];
        // Premiere 25.4 prop names (verified via probe): "(RGB) Black Input Level", etc.
        if (args.input_black !== undefined) setLines.push(`if (n === "(RGB) Black Input Level") prop.setValue(${args.input_black}, true);`);
        if (args.input_white !== undefined) setLines.push(`if (n === "(RGB) White Input Level") prop.setValue(${args.input_white}, true);`);
        // Premiere stores Gamma as integer where 100 = 1.0. Convert user-facing float.
        if (args.gamma !== undefined) setLines.push(`if (n === "(RGB) Gamma") prop.setValue(${Math.round(args.gamma * 100)}, true);`);
        if (args.output_black !== undefined) setLines.push(`if (n === "(RGB) Black Output Level") prop.setValue(${args.output_black}, true);`);
        if (args.output_white !== undefined) setLines.push(`if (n === "(RGB) White Output Level") prop.setValue(${args.output_white}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Levels is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Levels") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Levels");
            if (!eff || !eff.name) return __error("Levels effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Levels") {
              for (var p = 0; p < comp.properties.numItems; p++) {
                var prop = comp.properties[p];
                var n = prop.displayName;
                ${setLines.join("\n                ")}
              }
              break;
            }
          }

          return __result({ applied: !already, clipName: clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_unsharp_mask: {
      description:
        "Apply Unsharp Mask sharpening to a clip. Higher amount = stronger edge enhancement; threshold prevents sharpening of flat areas (skin, sky). " +
        "Sensible defaults for video: amount=50-100, radius=1.0-2.0, threshold=2-10.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          amount: { type: "number", description: "Sharpening strength 0-500% (default: leave Premiere default)" },
          radius: { type: "number", description: "Pixel radius 0.1-300 (default: leave Premiere default)" },
          threshold: { type: "number", description: "Threshold 0-100 (default: leave Premiere default)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; amount?: number; radius?: number; threshold?: number }) => {
        const setLines: string[] = [];
        if (args.amount !== undefined) setLines.push(`if (n === "Amount") prop.setValue(${args.amount}, true);`);
        if (args.radius !== undefined) setLines.push(`if (n === "Radius") prop.setValue(${args.radius}, true);`);
        if (args.threshold !== undefined) setLines.push(`if (n === "Threshold") prop.setValue(${args.threshold}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Unsharp Mask is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Unsharp Mask") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Unsharp Mask");
            if (!eff || !eff.name) return __error("Unsharp Mask effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Unsharp Mask") {
              for (var p = 0; p < comp.properties.numItems; p++) {
                var prop = comp.properties[p];
                var n = prop.displayName;
                ${setLines.join("\n                ")}
              }
              break;
            }
          }

          return __result({ applied: !already, clipName: clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_brightness_contrast: {
      description:
        "Apply Brightness & Contrast effect for quick tonal adjustments. " +
        "For finer color control, prefer Lumetri Color (color_correct or set_lumetri_creative). " +
        "Both params optional; only set what's specified.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          brightness: { type: "number", description: "Brightness adjustment -100 to 100 (default 0)" },
          contrast: { type: "number", description: "Contrast adjustment -100 to 100 (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; brightness?: number; contrast?: number }) => {
        const setLines: string[] = [];
        if (args.brightness !== undefined) setLines.push(`if (n === "Brightness") prop.setValue(${args.brightness}, true);`);
        if (args.contrast !== undefined) setLines.push(`if (n === "Contrast") prop.setValue(${args.contrast}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Brightness & Contrast is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Brightness & Contrast") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Brightness & Contrast");
            if (!eff || !eff.name) return __error("Brightness & Contrast effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Brightness & Contrast") {
              for (var p = 0; p < comp.properties.numItems; p++) {
                var prop = comp.properties[p];
                var n = prop.displayName;
                ${setLines.join("\n                ")}
              }
              break;
            }
          }

          return __result({ applied: !already, clipName: clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_camera_blur: {
      description:
        "Apply Camera Blur effect for depth-of-field / soft-focus look. percent_blur 0-100 (default 50). " +
        "Use lower values (10-30) for subtle focus shift, higher (50+) for strong defocus.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          percent_blur: { type: "number", description: "Blur intensity 0-100 (default: leave Premiere default)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; percent_blur?: number }) => {
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Camera Blur is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Camera Blur") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Camera Blur");
            if (!eff || !eff.name) return __error("Camera Blur effect not found");
            qeClip.addVideoEffect(eff);
          }

          ${args.percent_blur !== undefined ? `
          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Camera Blur") {
              for (var p = 0; p < comp.properties.numItems; p++) {
                var prop = comp.properties[p];
                var n = prop.displayName;
                if (n === "Percent Blur" || n === "Blur Length" || n === "Blur") prop.setValue(${args.percent_blur}, true);
              }
              break;
            }
          }
          ` : ""}

          return __result({ applied: !already, clipName: clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    burn_in_metadata: {
      description:
        "Apply 'Metadata & Timecode Burn-in' effect — burns clip metadata (timecode, clip name, source TC, marker comments) onto the rendered video. " +
        "More flexible than burn_in_timecode for QC workflows where you also want clip name / source TC visible. " +
        "Configure detailed fields via set_effect_property after apply.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string }) => {
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Metadata burn-in is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Metadata & Timecode Burn-in") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Metadata & Timecode Burn-in");
            if (!eff || !eff.name) return __error("Metadata & Timecode Burn-in effect not found");
            qeClip.addVideoEffect(eff);
          }

          return __result({ applied: !already, clipName: clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_lut: {
      description: "Apply a LUT file to a clip via Lumetri Color",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
          lut_path: {
            type: "string",
            description: "Full path to the .cube or .3dl LUT file",
          },
        },
        required: ["node_id", "lut_path"],
      },
      handler: async (args: { node_id: string; lut_path: string }) => {
        const script = buildToolScript(`
          // Bug #26: pre-validate file existence so error message is useful.
          var lutPath = "${escapeForExtendScript(args.lut_path)}";
          try {
            var f = new File(lutPath);
            if (!f.exists) return __error("LUT file not found at: " + lutPath);
          } catch(eFile) {
            return __error("Could not verify LUT path: " + lutPath + " (" + eFile.toString() + ")");
          }

          app.enableQE();
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");

          var clip = result.clip;

          // Find or apply Lumetri Color
          var lumetriComp = null;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Lumetri Color") {
              lumetriComp = clip.components[i];
              break;
            }
          }

          if (!lumetriComp) {
            var qeSeq = qe.project.getActiveSequence();
            var qeTrack = qeSeq.getVideoTrackAt(result.trackIndex);
            var qeClip = __getQEClip(result);
            if (!qeClip) return __error("QE clip not found (cross-sequence or empty placeholder)");
            var lumetriEff = qe.project.getVideoEffectByName("Lumetri Color");
            if (!lumetriEff || !lumetriEff.name) return __error("Lumetri Color effect unavailable");
            qeClip.addVideoEffect(lumetriEff);
            // Re-find the component
            for (var i = 0; i < clip.components.numItems; i++) {
              if (clip.components[i].displayName === "Lumetri Color") {
                lumetriComp = clip.components[i];
                break;
              }
            }
          }
          
          if (!lumetriComp) return __error("Could not apply Lumetri Color effect");
          
          // Set the LUT path
          for (var p = 0; p < lumetriComp.properties.numItems; p++) {
            var prop = lumetriComp.properties[p];
            if (prop.displayName === "Input LUT") {
              prop.setValue("${escapeForExtendScript(args.lut_path)}", true);
              break;
            }
          }
          
          return __result({ lutApplied: true, clipName: clip.name, lutPath: "${escapeForExtendScript(args.lut_path)}" });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

  };
}
