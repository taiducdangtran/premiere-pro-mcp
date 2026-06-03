import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getEffectsExtendedTools(bridgeOptions: BridgeOptions) {
  return {
    apply_asc_cdl: {
      description:
        "Apply ASC CDL effect — industry-standard Color Decision List (Slope/Offset/Power per RGB + Saturation). Used in DI/finishing pipelines for portable color grades that round-trip across DaVinci/Avid/Nuke. All 10 numeric params default to identity (Slope=1, Offset=0, Power=1, Saturation=1).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          red_slope: { type: "number", description: "Red slope (gain), default 1.0. >1 brightens highlights." },
          red_offset: { type: "number", description: "Red offset (lift), default 0. Adds to all values." },
          red_power: { type: "number", description: "Red power (gamma), default 1.0. Lower = brighter midtones." },
          green_slope: { type: "number", description: "Green slope, default 1.0" },
          green_offset: { type: "number", description: "Green offset, default 0" },
          green_power: { type: "number", description: "Green power, default 1.0" },
          blue_slope: { type: "number", description: "Blue slope, default 1.0" },
          blue_offset: { type: "number", description: "Blue offset, default 0" },
          blue_power: { type: "number", description: "Blue power, default 1.0" },
          saturation: { type: "number", description: "Overall saturation, default 1.0 (0=B&W, 2=oversaturated)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        red_slope?: number; red_offset?: number; red_power?: number;
        green_slope?: number; green_offset?: number; green_power?: number;
        blue_slope?: number; blue_offset?: number; blue_power?: number;
        saturation?: number;
      }) => {
        const setLines: string[] = [];
        const map: [string, number | undefined][] = [
          ["Red Slope", args.red_slope], ["Red Offset", args.red_offset], ["Red Power", args.red_power],
          ["Green Slope", args.green_slope], ["Green Offset", args.green_offset], ["Green Power", args.green_power],
          ["Blue Slope", args.blue_slope], ["Blue Offset", args.blue_offset], ["Blue Power", args.blue_power],
          ["Saturation", args.saturation],
        ];
        for (const [n, v] of map) {
          if (v !== undefined) setLines.push(`if (n === "${n}") prop.setValue(${v}, true);`);
        }

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("ASC CDL is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "ASC CDL") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("ASC CDL");
            if (!eff || !eff.name) return __error("ASC CDL effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "ASC CDL") {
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

    apply_color_space_transform: {
      description:
        "Apply Color Space Transform effect — explicit color space conversion (e.g. Rec.709 → Rec.2020). Note: SCS/TCS are integer enums whose mapping is internal to Premiere; probe via execute_extendscript before relying on specific values. Tone-mapping params (Gain/Desaturation/Knee) work standalone.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          scs: { type: "number", description: "Source Color Space integer enum (default 0). Mapping is internal — verify via execute_extendscript. Most uses keep this default." },
          tcs: { type: "number", description: "Target Color Space integer enum (default 0). Same caveat as scs." },
          tone_map_method: { type: "number", description: "Tone-map method enum int (default 0)" },
          gain: { type: "number", description: "Output gain multiplier (default 1.0)" },
          desaturation: { type: "number", description: "Desaturation factor (default 1.0)" },
          knee: { type: "number", description: "Knee for tone-map curve (default 0)" },
          gc_methods: { type: "number", description: "Gamut compression method enum int (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        scs?: number; tcs?: number; tone_map_method?: number;
        gain?: number; desaturation?: number; knee?: number; gc_methods?: number;
      }) => {
        const setLines: string[] = [];
        if (args.scs !== undefined) setLines.push(`if (n === "SCS") prop.setValue(${Math.round(args.scs)}, true);`);
        if (args.tcs !== undefined) setLines.push(`if (n === "TCS") prop.setValue(${Math.round(args.tcs)}, true);`);
        if (args.tone_map_method !== undefined) setLines.push(`if (n === "Tone Map Method") prop.setValue(${Math.round(args.tone_map_method)}, true);`);
        if (args.gain !== undefined) setLines.push(`if (n === "Gain") prop.setValue(${args.gain}, true);`);
        if (args.desaturation !== undefined) setLines.push(`if (n === "Desaturation") prop.setValue(${args.desaturation}, true);`);
        if (args.knee !== undefined) setLines.push(`if (n === "Knee") prop.setValue(${args.knee}, true);`);
        if (args.gc_methods !== undefined) setLines.push(`if (n === "GC Methods") prop.setValue(${Math.round(args.gc_methods)}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Color Space Transform is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Color Space Transform") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Color Space Transform");
            if (!eff || !eff.name) return __error("Color Space Transform effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Color Space Transform") {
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

    apply_cineon_converter: {
      description:
        "Apply Cineon Converter effect — convert between Cineon log and linear color spaces. Standard for film scan workflows. Default config is Lin→Log conversion with 10-bit black=95, white=685 (Cineon spec).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          conversion_type: { type: "number", description: "0=Log to Linear, 1=Linear to Log (default), 2=Log to Log" },
          ten_bit_black_point: { type: "number", description: "10-bit black point in code values (default 95)" },
          internal_black_point: { type: "number", description: "Internal (linear) black point 0-1 (default 0)" },
          ten_bit_white_point: { type: "number", description: "10-bit white point in code values (default 685)" },
          internal_white_point: { type: "number", description: "Internal (linear) white point 0-1 (default 1)" },
          gamma: { type: "number", description: "Gamma correction (default 1.7 — Cineon film density)" },
          highlight_rolloff: { type: "number", description: "Highlight rolloff (default 20). Compresses values above white point." },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        conversion_type?: number;
        ten_bit_black_point?: number; internal_black_point?: number;
        ten_bit_white_point?: number; internal_white_point?: number;
        gamma?: number; highlight_rolloff?: number;
      }) => {
        const setLines: string[] = [];
        if (args.conversion_type !== undefined) setLines.push(`if (n === "Conversion Type") prop.setValue(${Math.round(args.conversion_type)}, true);`);
        if (args.ten_bit_black_point !== undefined) setLines.push(`if (n === "10 Bit Black Point") prop.setValue(${args.ten_bit_black_point}, true);`);
        if (args.internal_black_point !== undefined) setLines.push(`if (n === "Internal Black Point") prop.setValue(${args.internal_black_point}, true);`);
        if (args.ten_bit_white_point !== undefined) setLines.push(`if (n === "10 Bit White Point") prop.setValue(${args.ten_bit_white_point}, true);`);
        if (args.internal_white_point !== undefined) setLines.push(`if (n === "Internal White Point") prop.setValue(${args.internal_white_point}, true);`);
        if (args.gamma !== undefined) setLines.push(`if (n === "Gamma") prop.setValue(${args.gamma}, true);`);
        if (args.highlight_rolloff !== undefined) setLines.push(`if (n === "Highlight Rolloff") prop.setValue(${args.highlight_rolloff}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Cineon Converter is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Cineon Converter") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Cineon Converter");
            if (!eff || !eff.name) return __error("Cineon Converter effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Cineon Converter") {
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

    apply_solid_composite: {
      description:
        "Apply Solid Composite effect — composites a solid color over the clip with configurable blend mode + opacities. Useful for tints, color washes, or quick lookahead overlays.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          source_opacity: { type: "number", description: "Source layer opacity 0-100 (default 100)" },
          color: {
            type: "array",
            items: { type: "number" },
            description: "Solid color [R, G, B] each 0-255 (optional 4th alpha 0-255). Default white.",
          },
          opacity: { type: "number", description: "Solid color opacity 0-100 (default 100)" },
          blending_mode: { type: "number", description: "Blend mode integer enum (default 0=Normal). Common: 1=Multiply, 5=Screen, 9=Overlay." },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        source_opacity?: number;
        color?: number[];
        opacity?: number;
        blending_mode?: number;
      }) => {
        const setLines: string[] = [];
        if (args.source_opacity !== undefined) setLines.push(`if (n === "Source Opacity") prop.setValue(${args.source_opacity}, true);`);
        if (args.opacity !== undefined) setLines.push(`if (n === "Opacity") prop.setValue(${args.opacity}, true);`);
        if (args.blending_mode !== undefined) setLines.push(`if (n === "Blending Mode") prop.setValue(${Math.round(args.blending_mode)}, true);`);
        if (args.color && args.color.length >= 3) {
          const [r, g, b] = args.color;
          const a = args.color[3] ?? 255;
          setLines.push(`if (n === "Color") prop.setColorValue(${r}, ${g}, ${b}, ${a});`);
        }

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Solid Composite is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Solid Composite") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Solid Composite");
            if (!eff || !eff.name) return __error("Solid Composite effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Solid Composite") {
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

    apply_texturize: {
      description:
        "Apply Texturize effect — applies a texture from an external layer with light direction and contrast. Note: 'Texture Layer' parameter selects the source layer and is NOT settable from API in 25.4 (layer reference). Other params still useful for adjusting an already-set texture.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          light_direction: { type: "number", description: "Light direction in degrees (default 135)" },
          texture_contrast: { type: "number", description: "Texture intensity (default 1.0)" },
          texture_placement: { type: "number", description: "0=Tile (default), 1=Center, 2=Stretch" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        light_direction?: number;
        texture_contrast?: number;
        texture_placement?: number;
      }) => {
        const setLines: string[] = [];
        if (args.light_direction !== undefined) setLines.push(`if (n === "Light Direction") prop.setValue(${args.light_direction}, true);`);
        if (args.texture_contrast !== undefined) setLines.push(`if (n === "Texture Contrast") prop.setValue(${args.texture_contrast}, true);`);
        if (args.texture_placement !== undefined) setLines.push(`if (n === "Texture Placement") prop.setValue(${Math.round(args.texture_placement)}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Texturize is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Texturize") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Texturize");
            if (!eff || !eff.name) return __error("Texturize effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Texturize") {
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

    apply_brush_strokes: {
      description:
        "Apply Brush Strokes effect — painterly look with configurable angle/size/density. Common stylization for art-style transitions or watercolor look.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          stroke_angle: { type: "number", description: "Brush stroke angle in degrees (default 135)" },
          brush_size: { type: "number", description: "Brush size 0-10 (default 2). Larger = chunkier strokes." },
          stroke_length: { type: "number", description: "Stroke length (default 5)" },
          stroke_density: { type: "number", description: "Stroke density 0-1 (default 1)" },
          stroke_randomness: { type: "number", description: "Randomness 0-1 (default 1)" },
          paint_surface: { type: "number", description: "Background: 0=Paint On Original (default), 1=On Transparent, 2=On White, 3=On Black" },
          blend_with_original: { type: "number", description: "Blend with original 0.0-1.0 (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        stroke_angle?: number;
        brush_size?: number;
        stroke_length?: number;
        stroke_density?: number;
        stroke_randomness?: number;
        paint_surface?: number;
        blend_with_original?: number;
      }) => {
        const setLines: string[] = [];
        if (args.stroke_angle !== undefined) setLines.push(`if (n === "Stroke Angle") prop.setValue(${args.stroke_angle}, true);`);
        if (args.brush_size !== undefined) setLines.push(`if (n === "Brush Size") prop.setValue(${args.brush_size}, true);`);
        if (args.stroke_length !== undefined) setLines.push(`if (n === "Stroke Length") prop.setValue(${args.stroke_length}, true);`);
        if (args.stroke_density !== undefined) setLines.push(`if (n === "Stroke Density") prop.setValue(${args.stroke_density}, true);`);
        if (args.stroke_randomness !== undefined) setLines.push(`if (n === "Stroke Randomness") prop.setValue(${args.stroke_randomness}, true);`);
        if (args.paint_surface !== undefined) setLines.push(`if (n === "Paint Surface") prop.setValue(${Math.round(args.paint_surface)}, true);`);
        if (args.blend_with_original !== undefined) setLines.push(`if (n === "Blend With Original") prop.setValue(${args.blend_with_original}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Brush Strokes is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Brush Strokes") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Brush Strokes");
            if (!eff || !eff.name) return __error("Brush Strokes effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Brush Strokes") {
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

    apply_emboss: {
      description:
        "Apply Emboss effect — grayscale embossed look (highlights edges as raised relief on a neutral gray). For colored embossing, use apply_color_emboss.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          direction: { type: "number", description: "Light direction in degrees (default 45)" },
          relief: { type: "number", description: "Relief depth 0-50 (default 1). Larger = more pronounced 3D look." },
          contrast: { type: "number", description: "Contrast 0-1000 (default 100)" },
          blend_with_original: { type: "number", description: "Blend with original 0.0-1.0 (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        direction?: number;
        relief?: number;
        contrast?: number;
        blend_with_original?: number;
      }) => {
        const setLines: string[] = [];
        if (args.direction !== undefined) setLines.push(`if (n === "Direction") prop.setValue(${args.direction}, true);`);
        if (args.relief !== undefined) setLines.push(`if (n === "Relief") prop.setValue(${args.relief}, true);`);
        if (args.contrast !== undefined) setLines.push(`if (n === "Contrast") prop.setValue(${args.contrast}, true);`);
        if (args.blend_with_original !== undefined) setLines.push(`if (n === "Blend With Original") prop.setValue(${args.blend_with_original}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Emboss is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Emboss") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Emboss");
            if (!eff || !eff.name) return __error("Emboss effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Emboss") {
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

    apply_color_emboss: {
      description:
        "Apply Color Emboss effect — preserves original colors while adding embossed edge relief. For grayscale embossing use apply_emboss.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          direction: { type: "number", description: "Light direction in degrees (default 45)" },
          relief: { type: "number", description: "Relief depth (default 1)" },
          contrast: { type: "number", description: "Contrast (default 100)" },
          blend_with_original: { type: "number", description: "Blend with original 0.0-1.0 (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        direction?: number;
        relief?: number;
        contrast?: number;
        blend_with_original?: number;
      }) => {
        const setLines: string[] = [];
        if (args.direction !== undefined) setLines.push(`if (n === "Direction") prop.setValue(${args.direction}, true);`);
        if (args.relief !== undefined) setLines.push(`if (n === "Relief") prop.setValue(${args.relief}, true);`);
        if (args.contrast !== undefined) setLines.push(`if (n === "Contrast") prop.setValue(${args.contrast}, true);`);
        if (args.blend_with_original !== undefined) setLines.push(`if (n === "Blend With Original") prop.setValue(${args.blend_with_original}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Color Emboss is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Color Emboss") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Color Emboss");
            if (!eff || !eff.name) return __error("Color Emboss effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Color Emboss") {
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

    apply_linear_wipe: {
      description:
        "Apply Linear Wipe effect — directional wipe revealing transparency from one edge. Animate `transition_completion` over time for a wipe-on/wipe-off transition. Acts on the layer (not as a transition between two clips).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          transition_completion: { type: "number", description: "Wipe progress 0-100 (default 0 = fully visible, 100 = fully wiped to transparent). Animate this for the actual wipe." },
          wipe_angle: { type: "number", description: "Wipe direction in degrees (default 90 = wipe from left). 0=top, 90=left, 180=bottom, 270=right." },
          feather: { type: "number", description: "Wipe edge softness in pixels (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        transition_completion?: number;
        wipe_angle?: number;
        feather?: number;
      }) => {
        const setLines: string[] = [];
        if (args.transition_completion !== undefined) setLines.push(`if (n === "Transition Completion") prop.setValue(${args.transition_completion}, true);`);
        if (args.wipe_angle !== undefined) setLines.push(`if (n === "Wipe Angle") prop.setValue(${args.wipe_angle}, true);`);
        if (args.feather !== undefined) setLines.push(`if (n === "Feather") prop.setValue(${args.feather}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Linear Wipe is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          // Sweep #39a fix: Premiere 26+ renamed legacy "Linear Wipe" → "Linear Wipe (Legacy)"
          // (the bare name now belongs to a GPU effect). Resolve against both names so the
          // wrapper works on 25.4.1 and 26.2.2.
          var __names = ["Linear Wipe (Legacy)", "Linear Wipe"];
          function __hasName(dn) { for (var x = 0; x < __names.length; x++) { if (dn === __names[x]) return true; } return false; }

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (__hasName(clip.components[i].displayName)) { already = true; break; }
          }
          if (!already) {
            var eff = null;
            for (var e = 0; e < __names.length; e++) {
              eff = qe.project.getVideoEffectByName(__names[e]);
              if (eff && eff.name) break;
            }
            if (!eff || !eff.name) return __error("Linear Wipe effect not found (tried: " + __names.join(", ") + ")");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (__hasName(comp.displayName)) {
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

    apply_radial_wipe: {
      description:
        "Apply Radial Wipe effect — clock-style wipe revealing transparency around a center point. Acts on the layer (not as a transition between two clips). Animate `transition_completion` over time.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          transition_completion: { type: "number", description: "Wipe progress 0-100 (default 0)" },
          start_angle: { type: "number", description: "Start angle in degrees (default 0 = top, clockwise)" },
          center_x: { type: "number", description: "Pivot X 0.0-1.0 normalized (default 0.5 = center)" },
          center_y: { type: "number", description: "Pivot Y 0.0-1.0 normalized (default 0.5)" },
          wipe: { type: "number", description: "Direction: 0=Clockwise (default), 1=Counterclockwise, 2=Both (sweeping outward)" },
          feather: { type: "number", description: "Edge softness in pixels (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        transition_completion?: number;
        start_angle?: number;
        center_x?: number;
        center_y?: number;
        wipe?: number;
        feather?: number;
      }) => {
        const setLines: string[] = [];
        if (args.transition_completion !== undefined) setLines.push(`if (n === "Transition Completion") prop.setValue(${args.transition_completion}, true);`);
        if (args.start_angle !== undefined) setLines.push(`if (n === "Start Angle") prop.setValue(${args.start_angle}, true);`);
        if (args.center_x !== undefined || args.center_y !== undefined) {
          const cx = args.center_x ?? 0.5;
          const cy = args.center_y ?? 0.5;
          setLines.push(`if (n === "Wipe Center") prop.setValue([${cx}, ${cy}], true);`);
        }
        if (args.wipe !== undefined) setLines.push(`if (n === "Wipe") prop.setValue(${Math.round(args.wipe)}, true);`);
        if (args.feather !== undefined) setLines.push(`if (n === "Feather") prop.setValue(${args.feather}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Radial Wipe is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Radial Wipe") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Radial Wipe");
            if (!eff || !eff.name) return __error("Radial Wipe effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Radial Wipe") {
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

    apply_lens_distortion: {
      description:
        "Apply Lens Distortion effect — simulate or correct lens curvature/decentering/prism aberration. Different from existing apply_lens_distortion_correction (which uses Lens Correction effect).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          curvature: { type: "number", description: "Barrel/pincushion -100 to 100 (default 0). Negative = pincushion, positive = barrel." },
          vertical_decentering: { type: "number", description: "Vertical lens shift (default 0)" },
          horizontal_decentering: { type: "number", description: "Horizontal lens shift (default 0)" },
          vertical_prism_fx: { type: "number", description: "Vertical chromatic prism (default 0)" },
          horizontal_prism_fx: { type: "number", description: "Horizontal chromatic prism (default 0)" },
          fill_alpha: { type: "boolean", description: "Fill empty edges with alpha transparency (default true). False = use fill_color." },
          fill_color: {
            type: "array",
            items: { type: "number" },
            description: "Edge fill color [R, G, B] each 0-255 (optional 4th alpha) — only used when fill_alpha=false. Default white.",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        curvature?: number;
        vertical_decentering?: number;
        horizontal_decentering?: number;
        vertical_prism_fx?: number;
        horizontal_prism_fx?: number;
        fill_alpha?: boolean;
        fill_color?: number[];
      }) => {
        const setLines: string[] = [];
        if (args.curvature !== undefined) setLines.push(`if (n === "Curvature") prop.setValue(${args.curvature}, true);`);
        if (args.vertical_decentering !== undefined) setLines.push(`if (n === "Vertical Decentering") prop.setValue(${args.vertical_decentering}, true);`);
        if (args.horizontal_decentering !== undefined) setLines.push(`if (n === "Horizontal Decentering") prop.setValue(${args.horizontal_decentering}, true);`);
        if (args.vertical_prism_fx !== undefined) setLines.push(`if (n === "Vertical Prism FX") prop.setValue(${args.vertical_prism_fx}, true);`);
        if (args.horizontal_prism_fx !== undefined) setLines.push(`if (n === "Horizontal Prism FX") prop.setValue(${args.horizontal_prism_fx}, true);`);
        if (args.fill_alpha !== undefined) setLines.push(`if (n === "Fill Alpha") prop.setValue(${args.fill_alpha ? "true" : "false"}, true);`);
        if (args.fill_color && args.fill_color.length >= 3) {
          const [r, g, b] = args.fill_color;
          const a = args.fill_color[3] ?? 255;
          setLines.push(`if (n === "Fill Color") prop.setColorValue(${r}, ${g}, ${b}, ${a});`);
        }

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

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Lens Distortion") {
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

    apply_posterize_time: {
      description:
        "Apply Posterize Time effect — locks playback to a fixed frame rate, freezing N frames into 1 (creates stop-motion / stutter look). Common for music-video / animation styles.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          frame_rate: { type: "number", description: "Posterized frame rate fps (default 24). Lower = more pronounced stutter (e.g. 12 = anime, 8 = strong stop-motion)." },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; frame_rate?: number }) => {
        const setLines: string[] = [];
        if (args.frame_rate !== undefined) setLines.push(`if (n === "Frame Rate") prop.setValue(${args.frame_rate}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Posterize Time is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Posterize Time") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Posterize Time");
            if (!eff || !eff.name) return __error("Posterize Time effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Posterize Time") {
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

    apply_edge_feather: {
      description:
        "Apply Edge Feather effect — softly fades the rectangular frame edges to transparent. Single Amount parameter (pixels).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          amount: { type: "number", description: "Feather amount in pixels (default 4). 0 = no feather, higher = wider soft edge." },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; amount?: number }) => {
        const setLines: string[] = [];
        if (args.amount !== undefined) setLines.push(`if (n === "Amount") prop.setValue(${args.amount}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Edge Feather is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Edge Feather") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Edge Feather");
            if (!eff || !eff.name) return __error("Edge Feather effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Edge Feather") {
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

    apply_magnify: {
      description:
        "Apply Magnify effect — circular/rectangular magnifying-glass overlay zooming a region. Useful for emphasizing UI elements, text, or details.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          shape: { type: "number", description: "0=Circle (default), 1=Square" },
          center_x: { type: "number", description: "Center X 0.0-1.0 normalized (default 0.5)" },
          center_y: { type: "number", description: "Center Y 0.0-1.0 normalized (default 0.5)" },
          magnification: { type: "number", description: "Zoom percent (default 150). 100 = no zoom, 200 = 2x." },
          link: { type: "number", description: "Link mode: 0=None (default), 1=Size to Magnification, 2=Size & Feather to Magnification" },
          size: { type: "number", description: "Magnifier size in pixels (default 100). Ignored if link != 0." },
          feather: { type: "number", description: "Edge softness in pixels (default 0)" },
          opacity: { type: "number", description: "Magnifier opacity 0-100 (default 100)" },
          scaling: { type: "number", description: "0=Standard (default), 1=Soft, 2=Scatter" },
          resize_layer: { type: "boolean", description: "Resize layer (default false)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        shape?: number;
        center_x?: number;
        center_y?: number;
        magnification?: number;
        link?: number;
        size?: number;
        feather?: number;
        opacity?: number;
        scaling?: number;
        resize_layer?: boolean;
      }) => {
        const setLines: string[] = [];
        if (args.shape !== undefined) setLines.push(`if (n === "Shape") prop.setValue(${Math.round(args.shape)}, true);`);
        if (args.center_x !== undefined || args.center_y !== undefined) {
          const cx = args.center_x ?? 0.5;
          const cy = args.center_y ?? 0.5;
          setLines.push(`if (n === "Center") prop.setValue([${cx}, ${cy}], true);`);
        }
        if (args.magnification !== undefined) setLines.push(`if (n === "Magnification") prop.setValue(${args.magnification}, true);`);
        if (args.link !== undefined) setLines.push(`if (n === "Link") prop.setValue(${Math.round(args.link)}, true);`);
        if (args.size !== undefined) setLines.push(`if (n === "Size") prop.setValue(${args.size}, true);`);
        if (args.feather !== undefined) setLines.push(`if (n === "Feather") prop.setValue(${args.feather}, true);`);
        if (args.opacity !== undefined) setLines.push(`if (n === "Opacity") prop.setValue(${args.opacity}, true);`);
        if (args.scaling !== undefined) setLines.push(`if (n === "Scaling") prop.setValue(${Math.round(args.scaling)}, true);`);
        if (args.resize_layer !== undefined) setLines.push(`if (n === "Resize Layer") prop.setValue(${args.resize_layer ? "true" : "false"}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Magnify is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          // Sweep #39a fix: Premiere 26+ renamed legacy "Magnify" → "Magnify (Legacy)".
          // Resolve against both names so the wrapper works on 25.4.1 and 26.2.2.
          var __names = ["Magnify (Legacy)", "Magnify"];
          function __hasName(dn) { for (var x = 0; x < __names.length; x++) { if (dn === __names[x]) return true; } return false; }

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (__hasName(clip.components[i].displayName)) { already = true; break; }
          }
          if (!already) {
            var eff = null;
            for (var e = 0; e < __names.length; e++) {
              eff = qe.project.getVideoEffectByName(__names[e]);
              if (eff && eff.name) break;
            }
            if (!eff || !eff.name) return __error("Magnify effect not found (tried: " + __names.join(", ") + ")");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (__hasName(comp.displayName)) {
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

    apply_magnify_callout: {
      description:
        "Editor-feedback wrapper (P1, zoom-templates.md): Style-B presenter callout — magnifies a screen region with ramp-in / hold / ramp-out timing. Single atomic ExtendScript: adds Magnify effect if missing (handles 'Magnify (Legacy)' rename from sweep #39a + matchName 'AE.ADBE Magnify'), sets shape/center/size/feather statically, then keyframes Magnification across 4 timing points so the magnifier eases in, holds, then eases out. " +
        "Common use: tutorial soi vào button trên UI, nhãn sản phẩm, hoặc chi tiết text. Per-clip; video-only.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          target_x: { type: "number", description: "Magnifier center X 0.0-1.0 normalized" },
          target_y: { type: "number", description: "Magnifier center Y 0.0-1.0 normalized" },
          start_seconds: { type: "number", description: "When the callout begins (clip-relative seconds)" },
          ramp_in_seconds: { type: "number", description: "Ease-in duration (default 0.3)" },
          hold_seconds: { type: "number", description: "How long the magnification holds at peak (default 1.0)" },
          ramp_out_seconds: { type: "number", description: "Ease-out duration (default 0.3)" },
          magnification: { type: "number", description: "Peak zoom percent (default 180; 100 = no zoom)" },
          size_px: { type: "number", description: "Magnifier size in pixels (default 200)" },
          feather_px: { type: "number", description: "Edge feather in pixels (default 20)" },
          shape: { type: "string", enum: ["circle", "square"], description: "Magnifier shape (default 'circle')" },
          ease: { type: "string", enum: ["linear", "bezier"], description: "Keyframe interpolation (default 'bezier' = smooth in/out)" },
        },
        required: ["node_id", "target_x", "target_y", "start_seconds"],
      },
      handler: async (args: {
        node_id: string;
        target_x: number;
        target_y: number;
        start_seconds: number;
        ramp_in_seconds?: number;
        hold_seconds?: number;
        ramp_out_seconds?: number;
        magnification?: number;
        size_px?: number;
        feather_px?: number;
        shape?: "circle" | "square";
        ease?: "linear" | "bezier";
      }) => {
        const rampIn = args.ramp_in_seconds ?? 0.3;
        const hold = args.hold_seconds ?? 1.0;
        const rampOut = args.ramp_out_seconds ?? 0.3;
        const mag = args.magnification ?? 180;
        const sizePx = args.size_px ?? 200;
        const featherPx = args.feather_px ?? 20;
        const shapeIdx = args.shape === "square" ? 1 : 0;
        const ease = args.ease ?? "bezier";
        const interpType = ease === "bezier" ? 5 : 0;

        const t0 = args.start_seconds;
        const t1 = args.start_seconds + rampIn;
        const t2 = args.start_seconds + rampIn + hold;
        const t3 = args.start_seconds + rampIn + hold + rampOut;

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Magnify is video-only");
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          // matchName "AE.ADBE Magnify" is the stable anchor; displayName is
          // "Magnify (Legacy)" on 26+ but "Magnify" on earlier builds (sweep #39a).
          var __names = ["Magnify (Legacy)", "Magnify"];
          function __isMag(comp) {
            if (comp.matchName === "AE.ADBE Magnify") return true;
            for (var x = 0; x < __names.length; x++) if (comp.displayName === __names[x]) return true;
            return false;
          }

          var clip = result.clip;
          var magnify = null;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (__isMag(clip.components[i])) { magnify = clip.components[i]; break; }
          }
          var reused = magnify !== null;
          if (!magnify) {
            var eff = null;
            for (var e = 0; e < __names.length; e++) {
              eff = qe.project.getVideoEffectByName(__names[e]);
              if (eff && eff.name) break;
            }
            if (!eff || !eff.name) return __error("Magnify effect not available (tried: " + __names.join(", ") + ")");
            qeClip.addVideoEffect(eff);
            for (var j = 0; j < clip.components.numItems; j++) {
              if (__isMag(clip.components[j])) { magnify = clip.components[j]; break; }
            }
            if (!magnify) return __error("Magnify applied but component not visible on read-back");
          }

          // Static props.
          var staticChanges = {};
          var magnifProp = null;
          for (var p = 0; p < magnify.properties.numItems; p++) {
            var prop = magnify.properties[p];
            var n = prop.displayName;
            try {
              if (n === "Shape") { prop.setValue(${shapeIdx}, true); staticChanges.shape = "${args.shape ?? "circle"}"; }
              else if (n === "Center") { prop.setValue([${args.target_x}, ${args.target_y}], true); staticChanges.center = [${args.target_x}, ${args.target_y}]; }
              else if (n === "Size") { prop.setValue(${sizePx}, true); staticChanges.size = ${sizePx}; }
              else if (n === "Feather") { prop.setValue(${featherPx}, true); staticChanges.feather = ${featherPx}; }
              else if (n === "Magnification") { magnifProp = prop; }
            } catch(eSt) { staticChanges[n] = "setValue threw: " + eSt.toString(); }
          }
          if (!magnifProp) return __error("Magnify 'Magnification' property not found");

          function __addK(prop, tSec, value) {
            try { if (!prop.isTimeVarying()) prop.setTimeVarying(true); } catch(eTV) {}
            var t = new Time();
            t.ticks = __secondsToTicks(tSec).toString();
            prop.addKey(t);
            prop.setValueAtKey(t, value, true);
          }
          function __setInterp(prop, tSec, type) {
            var t = new Time();
            t.ticks = __secondsToTicks(tSec).toString();
            try { prop.setInterpolationTypeAtKey(t, type, true); return true; } catch(eIp) { return false; }
          }

          __addK(magnifProp, ${t0}, 100);
          __addK(magnifProp, ${t1}, ${mag});
          __addK(magnifProp, ${t2}, ${mag});
          __addK(magnifProp, ${t3}, 100);

          var interpApplied = 0;
          if (${interpType} !== 0) {
            if (__setInterp(magnifProp, ${t0}, ${interpType})) interpApplied++;
            if (__setInterp(magnifProp, ${t1}, ${interpType})) interpApplied++;
            if (__setInterp(magnifProp, ${t2}, ${interpType})) interpApplied++;
            if (__setInterp(magnifProp, ${t3}, ${interpType})) interpApplied++;
          }

          return __result({
            applied: true,
            reused: reused,
            clipName: clip.name,
            staticChanges: staticChanges,
            keyframes: {
              property: "Magnification",
              times:  [${t0}, ${t1}, ${t2}, ${t3}],
              values: [100, ${mag}, ${mag}, 100]
            },
            ease: "${ease}",
            interpolationsApplied: interpApplied
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_product_callout: {
      description:
        "Editor-feedback wrapper (P1 #4 from docs/plans/archive/editor-feedback-2026-05.md): the MC-pointing callout HUY DƯƠNG runs 5–15 times per Style-B video. Single atomic ExtendScript: applies Alpha Glow (idempotent) with a Brightness envelope (0 → peak → peak → 0) keyframed at in_seconds, in+ramp_in, out-ramp_out, out_seconds — so the glow fades in when the MC starts pointing, holds, then fades out. Optionally (when `magnification != null`) also applies Magnify with matching Magnification envelope (100 → target → target → 100) at the same 4 timing points. " +
        "Brightness uses 0-255 scale (matches Premiere's Alpha Glow property). Bezier ease applied to all keys when `ease='bezier'` (default). Magnify component name handled across the 'Magnify (Legacy)' rename (sweep #39a) via matchName. Per-clip; video-only.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the product clip" },
          in_seconds: { type: "number", description: "When MC starts pointing — glow/magnifier fade-in begins (clip-relative seconds)" },
          out_seconds: { type: "number", description: "When MC stops pointing — glow/magnifier fully faded out by this time" },
          ramp_in_seconds: { type: "number", description: "Fade-in duration (default 0.2)" },
          ramp_out_seconds: { type: "number", description: "Fade-out duration (default 0.2)" },
          target_x: { type: "number", description: "Callout center X 0.0-1.0 (default 0.5) — used by Magnify Center and as reference for visual focus" },
          target_y: { type: "number", description: "Callout center Y 0.0-1.0 (default 0.5)" },
          glow_brightness: { type: "number", description: "Peak Alpha Glow Brightness 0-255 (default 200). 0 = no visible glow." },
          glow_radius: { type: "number", description: "Alpha Glow 'Glow' radius (default 25, static)" },
          magnification: { type: "number", description: "Peak Magnify percent (default 130). Pass 0 to skip the magnify pass entirely (glow-only callout)." },
          magnifier_size: { type: "number", description: "Magnify size in pixels (default 200, static)" },
          magnifier_feather: { type: "number", description: "Magnify feather in pixels (default 30, static)" },
          shape: { type: "string", enum: ["circle", "square"], description: "Magnify shape (default 'circle')" },
          ease: { type: "string", enum: ["linear", "bezier"], description: "Keyframe interpolation (default 'bezier')" },
        },
        required: ["node_id", "in_seconds", "out_seconds"],
      },
      handler: async (args: {
        node_id: string;
        in_seconds: number;
        out_seconds: number;
        ramp_in_seconds?: number;
        ramp_out_seconds?: number;
        target_x?: number;
        target_y?: number;
        glow_brightness?: number;
        glow_radius?: number;
        magnification?: number | null;
        magnifier_size?: number;
        magnifier_feather?: number;
        shape?: "circle" | "square";
        ease?: "linear" | "bezier";
      }) => {
        const rampIn = args.ramp_in_seconds ?? 0.2;
        const rampOut = args.ramp_out_seconds ?? 0.2;
        const targetX = args.target_x ?? 0.5;
        const targetY = args.target_y ?? 0.5;
        const glowBrightness = args.glow_brightness ?? 200;
        const glowRadius = args.glow_radius ?? 25;
        const wantMagnify = args.magnification !== null && args.magnification !== undefined && args.magnification !== 0;
        const mag = args.magnification ?? 130;
        const magSize = args.magnifier_size ?? 200;
        const magFeather = args.magnifier_feather ?? 30;
        const shapeIdx = args.shape === "square" ? 1 : 0;
        const ease = args.ease ?? "bezier";
        const interpType = ease === "bezier" ? 5 : 0;

        const t0 = args.in_seconds;
        const t1 = args.in_seconds + rampIn;
        const t2 = args.out_seconds - rampOut;
        const t3 = args.out_seconds;

        const script = buildToolScript(`
          if (${t1} >= ${t2}) return __error("ramp_in + ramp_out >= (out_seconds - in_seconds); callout has no hold region. in=${args.in_seconds}, out=${args.out_seconds}, ramp_in=${rampIn}, ramp_out=${rampOut}");
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Product callout is video-only");
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;

          // --- Alpha Glow: detect or add ---
          var glow = null;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Alpha Glow") { glow = clip.components[i]; break; }
          }
          var glowReused = glow !== null;
          if (!glow) {
            var glowEff = qe.project.getVideoEffectByName("Alpha Glow");
            if (!glowEff || !glowEff.name) return __error("Alpha Glow effect not available");
            qeClip.addVideoEffect(glowEff);
            for (var j = 0; j < clip.components.numItems; j++) {
              if (clip.components[j].displayName === "Alpha Glow") { glow = clip.components[j]; break; }
            }
            if (!glow) return __error("Alpha Glow applied but component not visible on read-back");
          }

          var glowChanges = {};
          var brightnessProp = null;
          for (var p = 0; p < glow.properties.numItems; p++) {
            var prop = glow.properties[p];
            var n = prop.displayName;
            try {
              if (n === "Glow") { prop.setValue(${glowRadius}, true); glowChanges.radius = ${glowRadius}; }
              else if (n === "Brightness") { brightnessProp = prop; }
            } catch(eGs) { glowChanges[n] = "setValue threw: " + eGs.toString(); }
          }
          if (!brightnessProp) return __error("Alpha Glow 'Brightness' property not found");

          // --- Magnify: detect or add (only if requested) ---
          var wantMag = ${wantMagnify};
          var magReused = null;
          var magnify = null;
          var magnifProp = null;
          var magChanges = {};
          if (wantMag) {
            var __names = ["Magnify (Legacy)", "Magnify"];
            function __isMag(comp) {
              if (comp.matchName === "AE.ADBE Magnify") return true;
              for (var x = 0; x < __names.length; x++) if (comp.displayName === __names[x]) return true;
              return false;
            }
            for (var k = 0; k < clip.components.numItems; k++) {
              if (__isMag(clip.components[k])) { magnify = clip.components[k]; break; }
            }
            magReused = magnify !== null;
            if (!magnify) {
              var magEff = null;
              for (var e = 0; e < __names.length; e++) {
                magEff = qe.project.getVideoEffectByName(__names[e]);
                if (magEff && magEff.name) break;
              }
              if (!magEff || !magEff.name) return __error("Magnify effect not available (tried: " + __names.join(", ") + ")");
              qeClip.addVideoEffect(magEff);
              for (var m = 0; m < clip.components.numItems; m++) {
                if (__isMag(clip.components[m])) { magnify = clip.components[m]; break; }
              }
              if (!magnify) return __error("Magnify applied but component not visible on read-back");
            }
            for (var pm = 0; pm < magnify.properties.numItems; pm++) {
              var mp = magnify.properties[pm];
              var mn = mp.displayName;
              try {
                if (mn === "Shape") { mp.setValue(${shapeIdx}, true); magChanges.shape = "${args.shape ?? "circle"}"; }
                else if (mn === "Center") { mp.setValue([${targetX}, ${targetY}], true); magChanges.center = [${targetX}, ${targetY}]; }
                else if (mn === "Size") { mp.setValue(${magSize}, true); magChanges.size = ${magSize}; }
                else if (mn === "Feather") { mp.setValue(${magFeather}, true); magChanges.feather = ${magFeather}; }
                else if (mn === "Magnification") { magnifProp = mp; }
              } catch(eMs) { magChanges[mn] = "setValue threw: " + eMs.toString(); }
            }
            if (!magnifProp) return __error("Magnify 'Magnification' property not found");
          }

          // --- Keyframe envelopes ---
          function __addK(prop, tSec, value) {
            try { if (!prop.isTimeVarying()) prop.setTimeVarying(true); } catch(eTV) {}
            var t = new Time();
            t.ticks = __secondsToTicks(tSec).toString();
            prop.addKey(t);
            prop.setValueAtKey(t, value, true);
          }
          function __setInterp(prop, tSec, type) {
            var t = new Time();
            t.ticks = __secondsToTicks(tSec).toString();
            try { prop.setInterpolationTypeAtKey(t, type, true); return true; } catch(eIp) { return false; }
          }

          __addK(brightnessProp, ${t0}, 0);
          __addK(brightnessProp, ${t1}, ${glowBrightness});
          __addK(brightnessProp, ${t2}, ${glowBrightness});
          __addK(brightnessProp, ${t3}, 0);
          if (wantMag) {
            __addK(magnifProp, ${t0}, 100);
            __addK(magnifProp, ${t1}, ${mag});
            __addK(magnifProp, ${t2}, ${mag});
            __addK(magnifProp, ${t3}, 100);
          }

          var interpApplied = 0;
          if (${interpType} !== 0) {
            if (__setInterp(brightnessProp, ${t0}, ${interpType})) interpApplied++;
            if (__setInterp(brightnessProp, ${t1}, ${interpType})) interpApplied++;
            if (__setInterp(brightnessProp, ${t2}, ${interpType})) interpApplied++;
            if (__setInterp(brightnessProp, ${t3}, ${interpType})) interpApplied++;
            if (wantMag) {
              if (__setInterp(magnifProp, ${t0}, ${interpType})) interpApplied++;
              if (__setInterp(magnifProp, ${t1}, ${interpType})) interpApplied++;
              if (__setInterp(magnifProp, ${t2}, ${interpType})) interpApplied++;
              if (__setInterp(magnifProp, ${t3}, ${interpType})) interpApplied++;
            }
          }

          return __result({
            applied: true,
            clipName: clip.name,
            glow: {
              reused: glowReused,
              radius: ${glowRadius},
              peakBrightness: ${glowBrightness},
              changes: glowChanges
            },
            magnify: wantMag ? {
              reused: magReused,
              peakMagnification: ${mag},
              changes: magChanges
            } : null,
            keyframes: {
              times: [${t0}, ${t1}, ${t2}, ${t3}],
              glowBrightness: [0, ${glowBrightness}, ${glowBrightness}, 0],
              magnification: wantMag ? [100, ${mag}, ${mag}, 100] : null
            },
            ease: "${ease}",
            interpolationsApplied: interpApplied
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_compound_blur: {
      description:
        "Apply Compound Blur effect — variable blur amount based on luminance map (the layer's own luminance acts as the map). Bright pixels = strong blur, dark = sharp. Note: 'Blur Layer' parameter selects external layer reference and is not settable from API in 25.4.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          maximum_blur: { type: "number", description: "Maximum blur radius at brightest map pixels (default 20)" },
          stretch_map_to_fit: { type: "boolean", description: "Stretch luminance map to fit layer bounds (default true)" },
          invert_blur: { type: "boolean", description: "Invert: dark=blur, bright=sharp (default false)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        maximum_blur?: number;
        stretch_map_to_fit?: boolean;
        invert_blur?: boolean;
      }) => {
        // Bug #140: Compound Blur → AE.Impact_Compound_Blur_FX renames "Maximum Blur"→"Blur Amount".
        const specs: string[] = [];
        if (args.maximum_blur !== undefined) specs.push(`{ aliases: ["Maximum Blur","Blur Amount"], value: ${args.maximum_blur}, label: "maximum_blur" }`);
        if (args.stretch_map_to_fit !== undefined) specs.push(`{ aliases: ["Stretch Map to Fit"], value: ${args.stretch_map_to_fit ? "true" : "false"}, label: "stretch_map_to_fit" }`);
        if (args.invert_blur !== undefined) specs.push(`{ aliases: ["Invert Blur"], value: ${args.invert_blur ? "true" : "false"}, label: "invert_blur" }`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Compound Blur is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Compound Blur") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Compound Blur");
            if (!eff || !eff.name) return __error("Compound Blur effect not found");
            qeClip.addVideoEffect(eff);
          }

          var __specs = [${specs.join(", ")}];
          var __pres = { paramsApplied: [], paramsSkipped: [] };
          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Compound Blur") {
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

    apply_color_replace: {
      description:
        "Apply Color Replace effect — swaps a target color with a replacement color. Useful for changing the color of an object/wall/garment without rotoscoping.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          target_color: {
            type: "array",
            items: { type: "number" },
            description: "Color to replace as [R, G, B] each 0-255 (optional 4th alpha 0-255).",
          },
          replace_color: {
            type: "array",
            items: { type: "number" },
            description: "Replacement color as [R, G, B] each 0-255 (optional 4th alpha 0-255).",
          },
          similarity: { type: "number", description: "Similarity threshold 0-100 (default 10). Higher = wider color range matched." },
          solid_colors: { type: "boolean", description: "Replace as solid color instead of preserving luminance (default false)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        target_color?: number[];
        replace_color?: number[];
        similarity?: number;
        solid_colors?: boolean;
      }) => {
        const setLines: string[] = [];
        if (args.similarity !== undefined) setLines.push(`if (n === "Similarity") prop.setValue(${args.similarity}, true);`);
        if (args.solid_colors !== undefined) setLines.push(`if (n === "Solid Colors") prop.setValue(${args.solid_colors ? "true" : "false"}, true);`);
        if (args.target_color && args.target_color.length >= 3) {
          const [tr, tg, tb] = args.target_color;
          const ta = args.target_color[3] ?? 255;
          setLines.push(`if (n === "Target Color") prop.setColorValue(${tr}, ${tg}, ${tb}, ${ta});`);
        }
        if (args.replace_color && args.replace_color.length >= 3) {
          const [rr, rg, rb] = args.replace_color;
          const ra = args.replace_color[3] ?? 255;
          setLines.push(`if (n === "Replace Color") prop.setColorValue(${rr}, ${rg}, ${rb}, ${ra});`);
        }

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Color Replace is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Color Replace") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Color Replace");
            if (!eff || !eff.name) return __error("Color Replace effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Color Replace") {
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

    apply_color_pass: {
      description:
        "Apply Color Pass effect — preserves only one color (or its inverse), desaturates everything else. Classic Schindler's-List-style selective color look.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          color: {
            type: "array",
            items: { type: "number" },
            description: "Color to preserve as [R, G, B] each 0-255 (optional 4th alpha 0-255). Default red.",
          },
          similarity: { type: "number", description: "Similarity threshold 0-100 (default 10). Higher = wider color range preserved." },
          reverse: { type: "boolean", description: "Reverse: desaturate the chosen color, preserve the rest (default false)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; color?: number[]; similarity?: number; reverse?: boolean }) => {
        const setLines: string[] = [];
        if (args.similarity !== undefined) setLines.push(`if (n === "Similarity") prop.setValue(${args.similarity}, true);`);
        if (args.reverse !== undefined) setLines.push(`if (n === "Reverse") prop.setValue(${args.reverse ? "true" : "false"}, true);`);
        if (args.color && args.color.length >= 3) {
          const [r, g, b] = args.color;
          const a = args.color[3] ?? 255;
          setLines.push(`if (n === "Color") prop.setColorValue(${r}, ${g}, ${b}, ${a});`);
        }

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Color Pass is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Color Pass") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Color Pass");
            if (!eff || !eff.name) return __error("Color Pass effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Color Pass") {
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

    apply_gamma_correction: {
      description:
        "Apply Gamma Correction effect — adjusts midtones without affecting black/white points. Default stored value is 10 (= linear/no change). Higher = brighter midtones, lower = darker midtones. Premiere UI typical range 1-28.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          gamma: { type: "number", description: "Gamma value, integer 1-28 (default 10 = no change). 28=brightest midtones, 1=darkest. Note: this is the raw slider value, not the 0.1-2.8 gamma curve." },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; gamma?: number }) => {
        const setLines: string[] = [];
        if (args.gamma !== undefined) setLines.push(`if (n === "Gamma") prop.setValue(${Math.round(args.gamma)}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Gamma Correction is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Gamma Correction") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Gamma Correction");
            if (!eff || !eff.name) return __error("Gamma Correction effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Gamma Correction") {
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

    apply_channel_blur: {
      description:
        "Apply Channel Blur effect — blurs each RGBA channel independently. Useful for chromatic-aberration looks (different blur per RGB) or selective alpha softening.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          red_blurriness: { type: "number", description: "Red channel blur radius (default 0)" },
          green_blurriness: { type: "number", description: "Green channel blur radius (default 0)" },
          blue_blurriness: { type: "number", description: "Blue channel blur radius (default 0)" },
          alpha_blurriness: { type: "number", description: "Alpha channel blur radius (default 0)" },
          repeat_edge_pixels: { type: "boolean", description: "Repeat edge pixels to avoid darkening edges (default true)" },
          blur_dimensions: { type: "number", description: "0=Both (default), 1=Horizontal only, 2=Vertical only" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        red_blurriness?: number;
        green_blurriness?: number;
        blue_blurriness?: number;
        alpha_blurriness?: number;
        repeat_edge_pixels?: boolean;
        blur_dimensions?: number;
      }) => {
        // Bug #140: Channel Blur → AE.Impact_Channel_Blur_FX renames
        // "Red/Green/Blue Blurriness"→"Red/Green/Blue".
        const specs: string[] = [];
        if (args.red_blurriness !== undefined) specs.push(`{ aliases: ["Red Blurriness","Red"], value: ${args.red_blurriness}, label: "red_blurriness" }`);
        if (args.green_blurriness !== undefined) specs.push(`{ aliases: ["Green Blurriness","Green"], value: ${args.green_blurriness}, label: "green_blurriness" }`);
        if (args.blue_blurriness !== undefined) specs.push(`{ aliases: ["Blue Blurriness","Blue"], value: ${args.blue_blurriness}, label: "blue_blurriness" }`);
        if (args.alpha_blurriness !== undefined) specs.push(`{ aliases: ["Alpha Blurriness","Alpha"], value: ${args.alpha_blurriness}, label: "alpha_blurriness" }`);
        if (args.repeat_edge_pixels !== undefined) specs.push(`{ aliases: ["Repeat Edge Pixels"], value: ${args.repeat_edge_pixels ? "true" : "false"}, label: "repeat_edge_pixels" }`);
        if (args.blur_dimensions !== undefined) specs.push(`{ aliases: ["Blur Dimensions","Dimensions"], value: ${Math.round(args.blur_dimensions)}, label: "blur_dimensions" }`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Channel Blur is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Channel Blur") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Channel Blur");
            if (!eff || !eff.name) return __error("Channel Blur effect not found");
            qeClip.addVideoEffect(eff);
          }

          var __specs = [${specs.join(", ")}];
          var __pres = { paramsApplied: [], paramsSkipped: [] };
          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Channel Blur") {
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

    apply_strobe_light: {
      description:
        "Apply Strobe Light effect — adds rhythmic flashes/strobing. Configure flash duration, period (frequency), color, and operator (how the strobe combines with the source).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          strobe_color: {
            type: "array",
            items: { type: "number" },
            description: "Strobe flash color [R, G, B] each 0-255 (optional 4th alpha). Default white.",
          },
          blend_with_original: { type: "number", description: "Blend with original 0.0-1.0 normalized (default 0 = full strobe color)" },
          strobe_duration: { type: "number", description: "Duration of each flash in seconds (default 0.5)" },
          strobe_period: { type: "number", description: "Period between flash starts in seconds (default 1.0). Must be > strobe_duration." },
          random_strobe_probability: { type: "number", description: "Probability of random strobe events 0.0-1.0 (default 0)" },
          strobe: { type: "number", description: "0=Operates on Color Only (default), 1=Makes Layer Transparent" },
          strobe_operator: { type: "number", description: "Combine operator: 0=Copy (default), 1=Add, 2=Subtract, 3=Multiply, 4=Difference, 5=Or, 6=And, 7=Xor" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        strobe_color?: number[];
        blend_with_original?: number;
        strobe_duration?: number;
        strobe_period?: number;
        random_strobe_probability?: number;
        strobe?: number;
        strobe_operator?: number;
      }) => {
        const setLines: string[] = [];
        if (args.blend_with_original !== undefined) setLines.push(`if (n === "Blend With Original") prop.setValue(${args.blend_with_original}, true);`);
        if (args.strobe_duration !== undefined) setLines.push(`if (n === "Strobe Duration (secs)") prop.setValue(${args.strobe_duration}, true);`);
        if (args.strobe_period !== undefined) setLines.push(`if (n === "Strobe Period (secs)") prop.setValue(${args.strobe_period}, true);`);
        if (args.random_strobe_probability !== undefined) setLines.push(`if (n === "Random Strobe Probablity") prop.setValue(${args.random_strobe_probability}, true);`);
        if (args.strobe !== undefined) setLines.push(`if (n === "Strobe") prop.setValue(${Math.round(args.strobe)}, true);`);
        if (args.strobe_operator !== undefined) setLines.push(`if (n === "Strobe Operator") prop.setValue(${Math.round(args.strobe_operator)}, true);`);
        if (args.strobe_color && args.strobe_color.length >= 3) {
          const [r, g, b] = args.strobe_color;
          const a = args.strobe_color[3] ?? 255;
          setLines.push(`if (n === "Strobe Color") prop.setColorValue(${r}, ${g}, ${b}, ${a});`);
        }

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Strobe Light is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Strobe Light") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Strobe Light");
            if (!eff || !eff.name) return __error("Strobe Light effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Strobe Light") {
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

    apply_median_legacy: {
      description:
        "Apply Median (Legacy) effect — replaces each pixel with the median of neighboring pixels. Removes salt-and-pepper noise; creates a painterly look at higher radii.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          radius: { type: "number", description: "Neighborhood radius in pixels (default 0 = no effect, typical 1-5). Larger = stronger smoothing/painterly look but heavier compute." },
          operate_on_alpha: { type: "boolean", description: "Apply median to alpha channel too (default false)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; radius?: number; operate_on_alpha?: boolean }) => {
        const setLines: string[] = [];
        if (args.radius !== undefined) setLines.push(`if (n === "Radius") prop.setValue(${args.radius}, true);`);
        if (args.operate_on_alpha !== undefined) setLines.push(`if (n === "Operate On Alpha Channel") prop.setValue(${args.operate_on_alpha ? "true" : "false"}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Median (Legacy) is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Median (Legacy)") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Median (Legacy)");
            if (!eff || !eff.name) return __error("Median (Legacy) effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Median (Legacy)") {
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

    // ─── B5-B Compose tools (v1.2.63) ────────────────────────────────────────

    rescue_exposure: {
      description:
        "Compose tool (v1.2.63 B5-B): quick exposure rescue for a single clip. " +
        "Applies Lumetri Color Basic Correction delta — direction 'over' pulls back blown highlights (Exposure -0.5 to -1.5, Highlights -30, Whites -20); " +
        "direction 'under' lifts crushed shadows (Exposure +0.5 to +1.5, Shadows +30, Blacks +15). " +
        "Strength 'light'=half-delta, 'normal'=full delta (default), 'strong'=1.5× delta. " +
        "If Lumetri not present, applies it first. Safe to run multiple times — subsequent runs overwrite same properties.",
      parameters: {
        type: "object" as const,
        properties: {
          clip_id: { type: "string", description: "Node ID of the clip to rescue" },
          direction: {
            type: "string",
            enum: ["over", "under"],
            description: "'over' = overexposed/blown highlights; 'under' = underexposed/crushed shadows",
          },
          strength: {
            type: "string",
            enum: ["light", "normal", "strong"],
            description: "Correction strength — 'normal' (default) covers most cases; 'strong' for heavily clipped footage",
          },
        },
        required: ["clip_id", "direction"],
      },
      handler: async (args: { clip_id: string; direction: "over" | "under"; strength?: string }) => {
        const s = args.strength ?? "normal";
        const mult = s === "light" ? 0.5 : s === "strong" ? 1.5 : 1.0;
        const isOver = args.direction === "over";
        const exposure   = isOver ? -0.8 * mult :  0.8 * mult;
        const highlights = isOver ? -30  * mult :  0;
        const whites     = isOver ? -20  * mult :  0;
        const shadows    = isOver ?  0          :  30 * mult;
        const blacks     = isOver ?  0          :  15 * mult;

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var res = __findClip("${escapeForExtendScript(args.clip_id)}");
          if (!res) return __error("Clip not found");
          if (res.trackType !== "video") return __error("rescue_exposure is video-only");
          var clip = res.clip;
          var qeClip = __getQEClip(res);
          if (!qeClip) return __error("QE clip not found");

          var lumetri = null;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Lumetri Color") { lumetri = clip.components[i]; break; }
          }
          if (!lumetri) {
            var lEff = qe.project.getVideoEffectByName("Lumetri Color");
            if (!lEff || !lEff.name) return __error("Lumetri Color not available");
            qeClip.addVideoEffect(lEff);
            for (var j = 0; j < clip.components.numItems; j++) {
              if (clip.components[j].displayName === "Lumetri Color") { lumetri = clip.components[j]; break; }
            }
          }
          if (!lumetri) return __error("Lumetri Color applied but not readable");

          // Match Basic Correction props by NAME (each is unique within Lumetri).
          // Fixed indices (was 1/3/5) broke on Premiere 26.x — the HDR section shifted the
          // layout (live: Exposure=19, Highlights=21, Whites=23, Shadows=22, Blacks=24).
          // Only the non-zero deltas for the chosen direction are written, so the inactive
          // shadow/highlight sliders are left untouched.
          var changes = {};
          var bcTargets = { "Exposure": ${exposure}, "Highlights": ${highlights}, "Whites": ${whites}, "Shadows": ${shadows}, "Blacks": ${blacks} };
          for (var bi = 0; bi < lumetri.properties.numItems; bi++) {
            var bprop = lumetri.properties[bi];
            var bname = bprop.displayName;
            if (bcTargets.hasOwnProperty(bname) && bcTargets[bname] !== 0 && changes[bname] === undefined) {
              try { bprop.setValue(bcTargets[bname], true); changes[bname] = bcTargets[bname]; }
              catch(e) { changes[bname] = "err:" + e; }
            }
          }

          return __result({ clipName: clip.name, direction: "${args.direction}", strength: "${s}", changes: changes });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    smooth_judder: {
      description:
        "Compose tool (v1.2.63 B5-B): reduce motion judder on a clip by combining frame interpolation + light pixel motion blur. " +
        "Sets Time Interpolation to Optical Flow (smooth motion from low-fps footage) and optionally adds Pixel Motion Blur " +
        "for natural-looking motion blur on fast-moving content. Use on slow-motion footage that looks choppy, or drone footage with micro-jitter.",
      parameters: {
        type: "object" as const,
        properties: {
          clip_id: { type: "string", description: "Node ID of the clip" },
          add_pixel_motion_blur: {
            type: "boolean",
            description: "If true (default false), also applies Pixel Motion Blur effect (Shutter Angle=90, Samples=8) for natural motion blur",
          },
          shutter_angle: {
            type: "number",
            description: "Pixel Motion Blur shutter angle 0-720 (default 90). Only used when add_pixel_motion_blur=true.",
          },
        },
        required: ["clip_id"],
      },
      handler: async (args: { clip_id: string; add_pixel_motion_blur?: boolean; shutter_angle?: number }) => {
        const addPMB = args.add_pixel_motion_blur === true;
        const shutterAngle = args.shutter_angle ?? 90;
        const script = buildToolScript(`
          var result = __findClip("${escapeForExtendScript(args.clip_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("smooth_judder is video-only");
          var clip = result.clip;

          // Set Time Interpolation to Optical Flow via QE.
          // trackItem.setTimeInterpolation was removed in Premiere 25.4+ (undefined on 26.x);
          // qe clip.setTimeInterpolationType(0=Frame Sampling, 1=Frame Blend, 2=Optical Flow) still works.
          app.enableQE();
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");
          if (typeof qeClip.setTimeInterpolationType !== "function") return __error("setTimeInterpolationType unavailable in this Premiere build");
          qeClip.setTimeInterpolationType(2);

          var pmbApplied = false;
          if (${addPMB}) {
            var hadPMB = false;
            for (var i = 0; i < clip.components.numItems; i++) {
              if (clip.components[i].displayName === "Pixel Motion Blur") { hadPMB = true; break; }
            }
            if (!hadPMB && qeClip) {
              var pmbEff = qe.project.getVideoEffectByName("Pixel Motion Blur");
              if (pmbEff && pmbEff.name) {
                qeClip.addVideoEffect(pmbEff);
                for (var j = 0; j < clip.components.numItems; j++) {
                  var c = clip.components[j];
                  if (c.displayName !== "Pixel Motion Blur") continue;
                  for (var p = 0; p < c.properties.numItems; p++) {
                    var prop = c.properties[p];
                    if (prop.displayName === "Shutter Angle") { try { prop.setValue(${shutterAngle}, true); } catch(e){} }
                    if (prop.displayName === "Samples")       { try { prop.setValue(8, true); } catch(e){} }
                  }
                  pmbApplied = true;
                  break;
                }
              }
            } else if (hadPMB) {
              pmbApplied = true;
            }
          }

          return __result({ clipName: clip.name, timeInterpolation: "Optical Flow", pixelMotionBlur: pmbApplied, shutterAngle: ${shutterAngle} });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    shot_match_to_reference: {
      description:
        "Compose tool (v1.2.63 B5-B): copy Lumetri Creative look from a reference clip to one or more target clips. " +
        "Reads the Lumetri Creative section (Faded Film, Vibrance, Saturation, Tint Balance, Sharpen) from the reference clip " +
        "and writes the same values to each target. Use after color_correct to propagate a finished look across multiple clips. " +
        "Only copies Creative section — Basic Correction (exposure, white balance) is intentionally left untouched on targets.",
      parameters: {
        type: "object" as const,
        properties: {
          reference_clip_id: {
            type: "string",
            description: "Node ID of the clip with the finished Lumetri Creative look to copy from",
          },
          target_clip_ids: {
            type: "array",
            items: { type: "string" },
            description: "Node IDs of clips to receive the same Creative look",
          },
        },
        required: ["reference_clip_id", "target_clip_ids"],
      },
      handler: async (args: { reference_clip_id: string; target_clip_ids: string[] }) => {
        const targetIdsLiteral = JSON.stringify(args.target_clip_ids);
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");

          // Read Creative values from reference clip
          var refRes = __findClip("${escapeForExtendScript(args.reference_clip_id)}");
          if (!refRes) return __error("Reference clip not found");
          var refClip = refRes.clip;
          var refLumetri = null;
          for (var i = 0; i < refClip.components.numItems; i++) {
            if (refClip.components[i].displayName === "Lumetri Color") { refLumetri = refClip.components[i]; break; }
          }
          if (!refLumetri) return __error("Reference clip has no Lumetri Color");

          // Creative indices 40-45 (verified in set_lumetri_creative + apply_mc_look)
          var creativeIdx = { "Faded Film": 40, "Sharpen": 41, "Vibrance": 42, "Saturation": 43, "Tint Balance": 45 };
          var refValues = {};
          for (var propName in creativeIdx) {
            var idx = creativeIdx[propName];
            if (refLumetri.properties[idx] && refLumetri.properties[idx].displayName === propName) {
              try { refValues[propName] = refLumetri.properties[idx].getValue(); } catch(e) {}
            }
          }
          // ExtendScript is ES3 — Object.keys is unavailable; count via for-in instead.
          var refValueCount = 0;
          for (var rvk in refValues) { if (refValues.hasOwnProperty(rvk)) refValueCount++; }
          if (refValueCount === 0) return __error("Could not read any Creative properties from reference");

          // Apply to each target
          var targetIds = ${targetIdsLiteral};
          var results = [];
          for (var ti = 0; ti < targetIds.length; ti++) {
            var tRes = __findClip(targetIds[ti]);
            if (!tRes) { results.push({ nodeId: targetIds[ti], applied: false, error: "clip not found" }); continue; }
            var tClip = tRes.clip;
            var tQe = __getQEClip(tRes);

            var tLumetri = null;
            for (var k = 0; k < tClip.components.numItems; k++) {
              if (tClip.components[k].displayName === "Lumetri Color") { tLumetri = tClip.components[k]; break; }
            }
            if (!tLumetri && tQe) {
              var lEff = qe.project.getVideoEffectByName("Lumetri Color");
              if (lEff && lEff.name) {
                tQe.addVideoEffect(lEff);
                for (var m = 0; m < tClip.components.numItems; m++) {
                  if (tClip.components[m].displayName === "Lumetri Color") { tLumetri = tClip.components[m]; break; }
                }
              }
            }
            if (!tLumetri) { results.push({ nodeId: targetIds[ti], applied: false, error: "could not apply Lumetri" }); continue; }

            var written = {};
            for (var pn in refValues) {
              var pIdx = creativeIdx[pn];
              if (tLumetri.properties[pIdx] && tLumetri.properties[pIdx].displayName === pn) {
                try { tLumetri.properties[pIdx].setValue(refValues[pn], true); written[pn] = refValues[pn]; } catch(e) {}
              }
            }
            results.push({ nodeId: targetIds[ti], clipName: tClip.name, applied: true, written: written });
          }

          return __result({ referenceClip: refClip.name, valuesRead: refValues, targetCount: targetIds.length, results: results });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

  };
}
