import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getEffectsStylizeTools(bridgeOptions: BridgeOptions) {
  return {
    set_effect_enabled: {
      description:
        "Enable or disable an effect on a clip without removing it (toggle the eyeball)",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the clip" },
          effect_index: {
            type: "number",
            description: "Index of the effect/component on the clip (0-based)",
          },
          enabled: { type: "boolean", description: "true to enable, false to disable" },
        },
        required: ["node_id", "effect_index", "enabled"],
      },
      handler: async (args: {
        node_id: string;
        effect_index: number;
        enabled: boolean;
      }) => {
        const script = buildToolScript(`
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          var clip = result.clip;

          if (${args.effect_index} < 0 || ${args.effect_index} >= clip.components.numItems) return __error("Effect index out of range");
          var effect = clip.components[${args.effect_index}];

          var found = false;
          for (var i = 0; i < effect.properties.numItems; i++) {
            var pname = effect.properties[i].displayName;
            if (pname === "enabled" || pname === "Enabled") {
              effect.properties[i].setValue(${args.enabled ? "true" : "false"}, true);
              found = true;
              break;
            }
          }
          return __result({ effectIndex: ${args.effect_index}, enabled: ${args.enabled}, toggled: found });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_tint: {
      description:
        "Apply Tint effect to remap shadows + highlights to two colors. " +
        "amount_to_tint 0-100 controls how much of the tint is applied (default 100 = full).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          amount_to_tint: { type: "number", description: "Tint intensity 0-100 (default Premiere 100)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; amount_to_tint?: number }) => {
        const setLines: string[] = [];
        if (args.amount_to_tint !== undefined) setLines.push(`if (n === "Amount to Tint") prop.setValue(${args.amount_to_tint}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Tint is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Tint") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Tint");
            if (!eff || !eff.name) return __error("Tint effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Tint") {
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

    apply_alpha_glow: {
      description:
        "Apply Alpha Glow effect — adds a colored glow around alpha edges. " +
        "Common for titles, logos, and stylized text.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          glow: { type: "number", description: "Glow radius/spread (default Premiere 25)" },
          brightness: { type: "number", description: "Glow brightness 0-255 (default 255)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; glow?: number; brightness?: number }) => {
        const setLines: string[] = [];
        if (args.glow !== undefined) setLines.push(`if (n === "Glow") prop.setValue(${args.glow}, true);`);
        if (args.brightness !== undefined) setLines.push(`if (n === "Brightness") prop.setValue(${args.brightness}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Alpha Glow is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Alpha Glow") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Alpha Glow");
            if (!eff || !eff.name) return __error("Alpha Glow effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Alpha Glow") {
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

    apply_posterize: {
      description:
        "Apply Posterize effect to quantize colors into discrete levels. " +
        "Lower level (e.g. 2-4) gives strong stylized look; higher (10+) is subtle.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          level: { type: "number", description: "Number of color levels per channel (default Premiere 7, range 2-200)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; level?: number }) => {
        const setLines: string[] = [];
        if (args.level !== undefined) setLines.push(`if (n === "Level") prop.setValue(${args.level}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Posterize is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Posterize") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Posterize");
            if (!eff || !eff.name) return __error("Posterize effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Posterize") {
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

    apply_threshold: {
      description:
        "Apply Threshold effect to convert image to high-contrast black/white based on luminance cutoff. " +
        "Level 0-1 (default 0.5) — pixels brighter than level become white, darker become black.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          level: { type: "number", description: "Luminance cutoff 0.0-1.0 (default 0.5)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; level?: number }) => {
        const setLines: string[] = [];
        if (args.level !== undefined) setLines.push(`if (n === "Level") prop.setValue(${args.level}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Threshold is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Threshold") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Threshold");
            if (!eff || !eff.name) return __error("Threshold effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Threshold") {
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

    apply_find_edges: {
      description:
        "Apply Find Edges effect — detects and highlights edges in the image (sketch-like look). " +
        "Optional invert + blend with original.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          invert: { type: "boolean", description: "Invert edges (white-on-black vs black-on-white)" },
          blend_with_original: { type: "number", description: "Blend with original 0.0-1.0 (default 0 = pure edges, 1 = no effect). Note: normalized — not percent." },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; invert?: boolean; blend_with_original?: number }) => {
        const setLines: string[] = [];
        if (args.invert !== undefined) setLines.push(`if (n === "Invert") prop.setValue(${args.invert ? "true" : "false"}, true);`);
        if (args.blend_with_original !== undefined) setLines.push(`if (n === "Blend With Original") prop.setValue(${args.blend_with_original}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Find Edges is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Find Edges") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Find Edges");
            if (!eff || !eff.name) return __error("Find Edges effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Find Edges") {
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

    apply_mirror: {
      description:
        "Apply Mirror effect — reflects image around a configurable axis. " +
        "reflection_center [x,y] normalized 0-1 (default [1, 0.5]); reflection_angle in degrees.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          center_x: { type: "number", description: "Reflection center X normalized 0-1 (default 1.0)" },
          center_y: { type: "number", description: "Reflection center Y normalized 0-1 (default 0.5)" },
          reflection_angle: { type: "number", description: "Reflection axis angle in degrees (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; center_x?: number; center_y?: number; reflection_angle?: number }) => {
        const setLines: string[] = [];
        if (args.center_x !== undefined || args.center_y !== undefined) {
          // Mirror's "Reflection Center" is [x, y] array; need to read current then set both
          const cx = args.center_x !== undefined ? args.center_x : `prop.getValue()[0]`;
          const cy = args.center_y !== undefined ? args.center_y : `prop.getValue()[1]`;
          setLines.push(`if (n === "Reflection Center") prop.setValue([${cx}, ${cy}], true);`);
        }
        if (args.reflection_angle !== undefined) setLines.push(`if (n === "Reflection Angle") prop.setValue(${args.reflection_angle}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Mirror is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Mirror") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Mirror");
            if (!eff || !eff.name) return __error("Mirror effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Mirror") {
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

    apply_sharpen: {
      description:
        "Apply Sharpen effect (simple sharpening — different from Unsharp Mask which has finer controls). " +
        "Use Unsharp Mask for radius/threshold control. This one has just amount.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          sharpen_amount: { type: "number", description: "Sharpen intensity 0-100 (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; sharpen_amount?: number }) => {
        const setLines: string[] = [];
        if (args.sharpen_amount !== undefined) setLines.push(`if (n === "Sharpen Amount") prop.setValue(${args.sharpen_amount}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Sharpen is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Sharpen") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Sharpen");
            if (!eff || !eff.name) return __error("Sharpen effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Sharpen") {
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

    apply_proc_amp: {
      description:
        "Apply ProcAmp effect — broadcast-style brightness/contrast/hue/saturation in one wrapper. " +
        "Different from Lumetri (lighter, faster, broadcast convention). " +
        "Brightness default 0, Contrast/Saturation default 100, Hue default 0 degrees.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          brightness: { type: "number", description: "Brightness offset (default 0)" },
          contrast: { type: "number", description: "Contrast 0-200 (default 100)" },
          hue: { type: "number", description: "Hue rotation in degrees (default 0)" },
          saturation: { type: "number", description: "Saturation 0-200 (default 100)" },
          split_screen: { type: "boolean", description: "Show split-screen comparison (before/after)" },
          split_percent: { type: "number", description: "Split position percent 0-100 (default 50)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        brightness?: number;
        contrast?: number;
        hue?: number;
        saturation?: number;
        split_screen?: boolean;
        split_percent?: number;
      }) => {
        const setLines: string[] = [];
        if (args.brightness !== undefined) setLines.push(`if (n === "Brightness") prop.setValue(${args.brightness}, true);`);
        if (args.contrast !== undefined) setLines.push(`if (n === "Contrast") prop.setValue(${args.contrast}, true);`);
        if (args.hue !== undefined) setLines.push(`if (n === "Hue") prop.setValue(${args.hue}, true);`);
        if (args.saturation !== undefined) setLines.push(`if (n === "Saturation") prop.setValue(${args.saturation}, true);`);
        if (args.split_screen !== undefined) setLines.push(`if (n === "Split Screen") prop.setValue(${args.split_screen ? "true" : "false"}, true);`);
        if (args.split_percent !== undefined) setLines.push(`if (n === "Split Percent") prop.setValue(${args.split_percent}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("ProcAmp is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "ProcAmp") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("ProcAmp");
            if (!eff || !eff.name) return __error("ProcAmp effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "ProcAmp") {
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

    apply_echo: {
      description:
        "Apply Echo effect — frame ghosting/trails. Negative echo_time creates trailing echoes (ghosts of past frames), positive creates upcoming.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          echo_time: { type: "number", description: "Time delay between echoes in seconds (default -1/30 for one-frame trail)" },
          number_of_echoes: { type: "number", description: "Number of ghost frames (default 1)" },
          starting_intensity: { type: "number", description: "Intensity of first echo 0-1 (default 1)" },
          decay: { type: "number", description: "Decay multiplier per echo 0-1 (default 1 = no decay)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; echo_time?: number; number_of_echoes?: number; starting_intensity?: number; decay?: number }) => {
        const setLines: string[] = [];
        if (args.echo_time !== undefined) setLines.push(`if (n === "Echo Time (seconds)") prop.setValue(${args.echo_time}, true);`);
        if (args.number_of_echoes !== undefined) setLines.push(`if (n === "Number Of Echoes") prop.setValue(${args.number_of_echoes}, true);`);
        if (args.starting_intensity !== undefined) setLines.push(`if (n === "Starting Intensity") prop.setValue(${args.starting_intensity}, true);`);
        if (args.decay !== undefined) setLines.push(`if (n === "Decay") prop.setValue(${args.decay}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Echo is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Echo") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Echo");
            if (!eff || !eff.name) return __error("Echo effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Echo") {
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

    apply_solarize: {
      description:
        "Apply Solarize effect — luminance values above threshold are inverted (creates psychedelic / overexposed look).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          threshold: { type: "number", description: "Luminance threshold 0-255 (default 128 = midpoint)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; threshold?: number }) => {
        const setLines: string[] = [];
        if (args.threshold !== undefined) setLines.push(`if (n === "Threshold") prop.setValue(${args.threshold}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Solarize is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Solarize") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Solarize");
            if (!eff || !eff.name) return __error("Solarize effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Solarize") {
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

    apply_spherize: {
      description:
        "Apply Spherize effect — bulge (positive radius) or pinch (negative radius) image around a center point. Useful for fish-eye / lens caricature.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          radius: { type: "number", description: "Bulge radius (positive = bulge out, negative = pinch in, 0 = no effect)" },
          center_x: { type: "number", description: "Sphere center X normalized 0-1 (default 0.5)" },
          center_y: { type: "number", description: "Sphere center Y normalized 0-1 (default 0.5)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; radius?: number; center_x?: number; center_y?: number }) => {
        const setLines: string[] = [];
        if (args.radius !== undefined) setLines.push(`if (n === "Radius") prop.setValue(${args.radius}, true);`);
        if (args.center_x !== undefined || args.center_y !== undefined) {
          const cx = args.center_x !== undefined ? args.center_x : `prop.getValue()[0]`;
          const cy = args.center_y !== undefined ? args.center_y : `prop.getValue()[1]`;
          setLines.push(`if (n === "Center of Sphere") prop.setValue([${cx}, ${cy}], true);`);
        }

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Spherize is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Spherize") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Spherize");
            if (!eff || !eff.name) return __error("Spherize effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Spherize") {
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

    apply_twirl: {
      description:
        "Apply Twirl effect — swirls pixels around a center point. Useful for portal/vortex transitions and stylized distortions.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          angle: { type: "number", description: "Twirl angle in degrees (default 0). Positive = clockwise; large values = strong swirl." },
          twirl_radius: { type: "number", description: "Twirl effective radius 0-100 (default 30)" },
          center_x: { type: "number", description: "Twirl center X normalized 0-1 (default 0.5)" },
          center_y: { type: "number", description: "Twirl center Y normalized 0-1 (default 0.5)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; angle?: number; twirl_radius?: number; center_x?: number; center_y?: number }) => {
        const setLines: string[] = [];
        if (args.angle !== undefined) setLines.push(`if (n === "Angle") prop.setValue(${args.angle}, true);`);
        if (args.twirl_radius !== undefined) setLines.push(`if (n === "Twirl Radius") prop.setValue(${args.twirl_radius}, true);`);
        if (args.center_x !== undefined || args.center_y !== undefined) {
          const cx = args.center_x !== undefined ? args.center_x : `prop.getValue()[0]`;
          const cy = args.center_y !== undefined ? args.center_y : `prop.getValue()[1]`;
          setLines.push(`if (n === "Twirl Center") prop.setValue([${cx}, ${cy}], true);`);
        }

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Twirl is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Twirl") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Twirl");
            if (!eff || !eff.name) return __error("Twirl effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Twirl") {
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

    apply_wave_warp: {
      description:
        "Apply Wave Warp effect — sinusoidal/triangle/square wave distortion. Useful for water reflections, heat haze, animated stylization.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          wave_type: { type: "number", description: "Wave shape enum (0=Sine, 1=Triangle, 2=Square, 3=Saw, 4=Inverse Saw, 5=Noise, 6=Smooth Noise). Default 0." },
          wave_height: { type: "number", description: "Wave amplitude in pixels (default 10)" },
          wave_width: { type: "number", description: "Wavelength in pixels (default 40)" },
          direction: { type: "number", description: "Wave direction in degrees 0-360 (default 90)" },
          wave_speed: { type: "number", description: "Animation speed (default 1)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; wave_type?: number; wave_height?: number; wave_width?: number; direction?: number; wave_speed?: number }) => {
        const setLines: string[] = [];
        if (args.wave_type !== undefined) setLines.push(`if (n === "Wave Type") prop.setValue(${args.wave_type}, true);`);
        if (args.wave_height !== undefined) setLines.push(`if (n === "Wave Height") prop.setValue(${args.wave_height}, true);`);
        if (args.wave_width !== undefined) setLines.push(`if (n === "Wave Width") prop.setValue(${args.wave_width}, true);`);
        if (args.direction !== undefined) setLines.push(`if (n === "Direction") prop.setValue(${args.direction}, true);`);
        if (args.wave_speed !== undefined) setLines.push(`if (n === "Wave Speed") prop.setValue(${args.wave_speed}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Wave Warp is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Wave Warp") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Wave Warp");
            if (!eff || !eff.name) return __error("Wave Warp effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Wave Warp") {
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

    apply_bevel_alpha: {
      description:
        "Apply Bevel Alpha effect — adds 3D bevel based on the alpha channel (edges of opaque areas get raised look). Common for titles and logos.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          edge_thickness: { type: "number", description: "Edge thickness in pixels (default 2)" },
          light_angle: { type: "number", description: "Light direction in degrees (default -60)" },
          light_intensity: { type: "number", description: "Light intensity 0-1 (default ~0.4)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; edge_thickness?: number; light_angle?: number; light_intensity?: number }) => {
        const setLines: string[] = [];
        if (args.edge_thickness !== undefined) setLines.push(`if (n === "Edge Thickness") prop.setValue(${args.edge_thickness}, true);`);
        if (args.light_angle !== undefined) setLines.push(`if (n === "Light Angle") prop.setValue(${args.light_angle}, true);`);
        if (args.light_intensity !== undefined) setLines.push(`if (n === "Light Intensity") prop.setValue(${args.light_intensity}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Bevel Alpha is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Bevel Alpha") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Bevel Alpha");
            if (!eff || !eff.name) return __error("Bevel Alpha effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Bevel Alpha") {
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

    apply_noise: {
      description:
        "Apply Noise effect — add grain/noise to image. Useful for film look, masking compression artifacts, or stylized texture. " +
        "⚠️ Premiere 26+ note: Adobe replaced legacy Noise with AE.ADBE_Noise_FX whose main control is 'Intensity' (+ tonal Shadows/Midtones/Highlights) instead of 'Amount of Noise'. amount_of_noise hard-maps to Intensity on 26+; use_color_noise / clip_result_values have no Impact equivalent and honest-skip there (see paramsSkipped).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          amount_of_noise: { type: "number", description: "Noise amount 0-100 percent (default 0). On Premiere 26+ maps to 'Intensity'." },
          use_color_noise: { type: "boolean", description: "Color noise vs monochrome (default true = color). No equivalent on Premiere 26+ Noise — honest-skipped there." },
          clip_result_values: { type: "boolean", description: "Clip noise to legal values (default true). No equivalent on Premiere 26+ Noise — honest-skipped there." },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; amount_of_noise?: number; use_color_noise?: boolean; clip_result_values?: boolean }) => {
        // Bug #140 (sweep #39a): on 26.2.2 "Noise" resolves to AE.ADBE_Noise_FX with
        // props Intensity/Shadows/Midtones/Highlights — wrapper's legacy "Amount of
        // Noise/Use Color Noise/Clip Result Values" no longer match. Alias-map +
        // read-back: amount_of_noise → Intensity (legacy "Amount of Noise" kept first
        // for older builds); the two booleans have no Impact equivalent → honest-skip.
        const specs: string[] = [];
        if (args.amount_of_noise !== undefined) specs.push(`{ aliases: ["Amount of Noise","Intensity"], value: ${args.amount_of_noise}, label: "amount_of_noise" }`);
        if (args.use_color_noise !== undefined) specs.push(`{ aliases: ["Use Color Noise"], value: ${args.use_color_noise ? "true" : "false"}, label: "use_color_noise" }`);
        if (args.clip_result_values !== undefined) specs.push(`{ aliases: ["Clip Result Values"], value: ${args.clip_result_values ? "true" : "false"}, label: "clip_result_values" }`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Noise is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Noise") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Noise");
            if (!eff || !eff.name) return __error("Noise effect not found");
            qeClip.addVideoEffect(eff);
          }

          var __specs = [${specs.join(", ")}];
          var __pres = { paramsApplied: [], paramsSkipped: [] };
          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Noise") {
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

    apply_dust_and_scratches: {
      description:
        "Apply Dust & Scratches effect — reduces small dust/scratch artifacts in archival/scanned footage by smoothing pixels that differ strongly from neighbors.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          radius: { type: "number", description: "Search radius in pixels (default 1, larger = stronger but blurrier)" },
          threshold: { type: "number", description: "Threshold 0.0-1.0 normalized (default 0). Higher = preserve more detail (only smooth larger differences). Note: normalized — not 0-255 like Premiere UI may suggest." },
          operate_on_alpha: { type: "boolean", description: "Apply to alpha channel too (default false)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; radius?: number; threshold?: number; operate_on_alpha?: boolean }) => {
        const setLines: string[] = [];
        if (args.radius !== undefined) setLines.push(`if (n === "Radius") prop.setValue(${args.radius}, true);`);
        if (args.threshold !== undefined) setLines.push(`if (n === "Threshold") prop.setValue(${args.threshold}, true);`);
        if (args.operate_on_alpha !== undefined) setLines.push(`if (n === "Operate on Alpha channel") prop.setValue(${args.operate_on_alpha ? "true" : "false"}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Dust & Scratches is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Dust & Scratches") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Dust & Scratches");
            if (!eff || !eff.name) return __error("Dust & Scratches effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Dust & Scratches") {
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

    apply_replicate: {
      description:
        "Apply Replicate effect — divides screen into a grid and shows a scaled-down copy of the clip in each cell. Useful for warhol/multiplication looks.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          count: { type: "number", description: "Grid size NxN (default 2 → 2x2 = 4 copies). Integer 2-10. Higher = more cells, smaller copies." },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; count?: number }) => {
        const setLines: string[] = [];
        if (args.count !== undefined) setLines.push(`if (n === "Count") prop.setValue(${Math.round(args.count)}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Replicate is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Replicate") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Replicate");
            if (!eff || !eff.name) return __error("Replicate effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Replicate") {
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

    apply_roughen_edges: {
      description:
        "Apply Roughen Edges effect — distorts alpha edges with fractal noise for grungy/torn-paper looks. Multiple edge styles (rough/spiky/photocopy/rusty etc.).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          edge_type: { type: "number", description: "Edge style 0-8: 0=Roughen, 1=Roughen Color, 2=Cut, 3=Spiky, 4=Stained Glass, 5=Photocopy, 6=Photocopy Color, 7=Rusty, 8=Rusty Color (default 0)" },
          border: { type: "number", description: "Border thickness in pixels (default 8)" },
          edge_sharpness: { type: "number", description: "Edge sharpness (default 1, higher = harder edges)" },
          fractal_influence: { type: "number", description: "Fractal noise contribution 0-2 (default 1)" },
          scale: { type: "number", description: "Fractal scale (default 100)" },
          complexity: { type: "number", description: "Noise complexity 1-10 integer (default 2)" },
          evolution: { type: "number", description: "Evolution angle in degrees (default 0). Animate to evolve fractal pattern." },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        edge_type?: number;
        border?: number;
        edge_sharpness?: number;
        fractal_influence?: number;
        scale?: number;
        complexity?: number;
        evolution?: number;
      }) => {
        const setLines: string[] = [];
        if (args.edge_type !== undefined) setLines.push(`if (n === "Edge Type") prop.setValue(${Math.round(args.edge_type)}, true);`);
        if (args.border !== undefined) setLines.push(`if (n === "Border") prop.setValue(${args.border}, true);`);
        if (args.edge_sharpness !== undefined) setLines.push(`if (n === "Edge Sharpness") prop.setValue(${args.edge_sharpness}, true);`);
        if (args.fractal_influence !== undefined) setLines.push(`if (n === "Fractal Influence") prop.setValue(${args.fractal_influence}, true);`);
        if (args.scale !== undefined) setLines.push(`if (n === "Scale") prop.setValue(${args.scale}, true);`);
        if (args.complexity !== undefined) setLines.push(`if (n === "Complexity") prop.setValue(${Math.round(args.complexity)}, true);`);
        if (args.evolution !== undefined) setLines.push(`if (n === "Evolution") prop.setValue(${args.evolution}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Roughen Edges is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Roughen Edges") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Roughen Edges");
            if (!eff || !eff.name) return __error("Roughen Edges effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Roughen Edges") {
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

    apply_bevel_edges: {
      description:
        "Apply Bevel Edges effect — adds 3D-look bevel along the rectangular frame edges. For rounded/alpha-shaped bevels use apply_bevel_alpha instead.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          edge_thickness: { type: "number", description: "Edge thickness 0.0-1.0 normalized (default 0.1). Note: normalized, not pixels." },
          light_angle: { type: "number", description: "Light angle in degrees (default -60)" },
          light_intensity: { type: "number", description: "Light intensity 0.0-1.0 normalized (default 0.4)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        edge_thickness?: number;
        light_angle?: number;
        light_intensity?: number;
      }) => {
        const setLines: string[] = [];
        if (args.edge_thickness !== undefined) setLines.push(`if (n === "Edge Thickness") prop.setValue(${args.edge_thickness}, true);`);
        if (args.light_angle !== undefined) setLines.push(`if (n === "Light Angle") prop.setValue(${args.light_angle}, true);`);
        if (args.light_intensity !== undefined) setLines.push(`if (n === "Light Intensity") prop.setValue(${args.light_intensity}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Bevel Edges is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Bevel Edges") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Bevel Edges");
            if (!eff || !eff.name) return __error("Bevel Edges effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Bevel Edges") {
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

    apply_reduce_interlace_flicker: {
      description:
        "Apply Reduce Interlace Flicker effect — softens horizontal lines that flicker on interlaced output (typical of fine high-contrast detail in 1080i/SD).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          softness: { type: "number", description: "Softness amount (default 0). Higher = stronger vertical blur to suppress flicker. Typical range 0.0-2.0." },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; softness?: number }) => {
        const setLines: string[] = [];
        if (args.softness !== undefined) setLines.push(`if (n === "Softness") prop.setValue(${args.softness}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Reduce Interlace Flicker is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Reduce Interlace Flicker") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Reduce Interlace Flicker");
            if (!eff || !eff.name) return __error("Reduce Interlace Flicker effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Reduce Interlace Flicker") {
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

  };
}
