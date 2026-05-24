import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getEffectsPerspectiveFlipTools(bridgeOptions: BridgeOptions) {
  return {
    apply_sdr_conform: {
      description:
        "Apply SDR Conform effect — quick brightness/contrast/soft-knee adjustments for HDR→SDR conversion or general tone-mapping. Lightweight alternative to Lumetri Color for simple SDR delivery.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          brightness: { type: "number", description: "Brightness offset (default 10)" },
          contrast: { type: "number", description: "Contrast (default 0)" },
          soft_knee: { type: "number", description: "Soft knee compression at highlights 0-100 (default 100)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; brightness?: number; contrast?: number; soft_knee?: number }) => {
        const setLines: string[] = [];
        if (args.brightness !== undefined) setLines.push(`if (n === "Brightness") prop.setValue(${args.brightness}, true);`);
        if (args.contrast !== undefined) setLines.push(`if (n === "Contrast") prop.setValue(${args.contrast}, true);`);
        if (args.soft_knee !== undefined) setLines.push(`if (n === "Soft Knee") prop.setValue(${args.soft_knee}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("SDR Conform is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "SDR Conform") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("SDR Conform");
            if (!eff || !eff.name) return __error("SDR Conform effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "SDR Conform") {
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

    apply_vertical_flip: {
      description:
        "Apply Vertical Flip effect — flips clip top-to-bottom (mirror Y). Toggle effect; no parameters.",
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
          if (result.trackType !== "video") return __error("Vertical Flip is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Vertical Flip") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Vertical Flip");
            if (!eff || !eff.name) return __error("Vertical Flip effect not found");
            qeClip.addVideoEffect(eff);
          }

          return __result({ applied: !already, clipName: clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_horizontal_flip: {
      description:
        "Apply Horizontal Flip effect — flips clip left-to-right (mirror X). Toggle effect; no parameters.",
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
          if (result.trackType !== "video") return __error("Horizontal Flip is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Horizontal Flip") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Horizontal Flip");
            if (!eff || !eff.name) return __error("Horizontal Flip effect not found");
            qeClip.addVideoEffect(eff);
          }

          return __result({ applied: !already, clipName: clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_lighting_effects: {
      description:
        "Apply Lighting Effects — multi-light photoshop-style lighting (5 lights + ambient + bump). Wrapper exposes Light 1 + ambient/surface params. Use seen-flag pattern to target Light 1 (first occurrence of each shared name). For Light 2-5, use apply_effect_with_properties.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          light1_type: { type: "number", description: "Light 1 type enum: 0=None, 1=Directional, 2=Omni, 3=Spotlight (default)" },
          light1_color: { type: "array", items: { type: "number" }, description: "Light 1 color [R,G,B] 0-255 (default white)" },
          light1_center_x: { type: "number", description: "Light 1 center X 0-1 (default 0.5)" },
          light1_center_y: { type: "number", description: "Light 1 center Y 0-1 (default 0.5)" },
          light1_major_radius: { type: "number", description: "Light 1 major radius (default 30)" },
          light1_minor_radius: { type: "number", description: "Light 1 minor radius (default 20)" },
          light1_angle: { type: "number", description: "Light 1 angle in degrees (default 225)" },
          light1_intensity: { type: "number", description: "Light 1 intensity 0-100 (default 30)" },
          light1_focus: { type: "number", description: "Light 1 focus 0-100 (default 50)" },
          ambient_light_color: { type: "array", items: { type: "number" }, description: "Ambient light color [R,G,B] 0-255" },
          ambience_intensity: { type: "number", description: "Ambience intensity 0-100 (default 20)" },
          surface_gloss: { type: "number", description: "Surface gloss -100..100 (default 0)" },
          surface_material: { type: "number", description: "Surface material -100..100 (default 45)" },
          exposure: { type: "number", description: "Exposure -100..100 (default 0)" },
          bump_height: { type: "number", description: "Bump map height 0-100 (default 50)" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.light1_type !== undefined) setLines.push(`if (n === "Light Type" && !lightTypeSeen) { prop.setValue(${Math.round(args.light1_type)}, true); lightTypeSeen = true; }`);
        if (args.light1_color && args.light1_color.length >= 3) {
          const [r, g, b] = args.light1_color;
          const a = args.light1_color[3] ?? 255;
          setLines.push(`if (n === "Light Color" && !lightColorSeen) { prop.setColorValue(${r}, ${g}, ${b}, ${a}); lightColorSeen = true; }`);
        }
        if (args.light1_center_x !== undefined || args.light1_center_y !== undefined) {
          const cx = args.light1_center_x ?? 0.5;
          const cy = args.light1_center_y ?? 0.5;
          setLines.push(`if (n === "Center" && !centerSeen) { prop.setValue([${cx}, ${cy}], true); centerSeen = true; }`);
        }
        if (args.light1_major_radius !== undefined) setLines.push(`if (n === "Major Radius" && !majSeen) { prop.setValue(${args.light1_major_radius}, true); majSeen = true; }`);
        if (args.light1_minor_radius !== undefined) setLines.push(`if (n === "Minor Radius" && !minSeen) { prop.setValue(${args.light1_minor_radius}, true); minSeen = true; }`);
        if (args.light1_angle !== undefined) setLines.push(`if (n === "Angle" && !angleSeen) { prop.setValue(${args.light1_angle}, true); angleSeen = true; }`);
        if (args.light1_intensity !== undefined) setLines.push(`if (n === "Intensity" && !intensitySeen) { prop.setValue(${args.light1_intensity}, true); intensitySeen = true; }`);
        if (args.light1_focus !== undefined) setLines.push(`if (n === "Focus" && !focusSeen) { prop.setValue(${args.light1_focus}, true); focusSeen = true; }`);
        if (args.ambient_light_color && args.ambient_light_color.length >= 3) {
          const [r, g, b] = args.ambient_light_color;
          const a = args.ambient_light_color[3] ?? 255;
          setLines.push(`if (n === "Ambient Light Color") prop.setColorValue(${r}, ${g}, ${b}, ${a});`);
        }
        if (args.ambience_intensity !== undefined) setLines.push(`if (n === "Ambience Intensity") prop.setValue(${args.ambience_intensity}, true);`);
        if (args.surface_gloss !== undefined) setLines.push(`if (n === "Surface Gloss") prop.setValue(${args.surface_gloss}, true);`);
        if (args.surface_material !== undefined) setLines.push(`if (n === "Surface Material") prop.setValue(${args.surface_material}, true);`);
        if (args.exposure !== undefined) setLines.push(`if (n === "Exposure") prop.setValue(${args.exposure}, true);`);
        if (args.bump_height !== undefined) setLines.push(`if (n === "Bump Height") prop.setValue(${args.bump_height}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Lighting Effects is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Lighting Effects") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Lighting Effects");
            if (!eff || !eff.name) return __error("Lighting Effects effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Lighting Effects") {
              var lightTypeSeen = false; var lightColorSeen = false; var centerSeen = false;
              var majSeen = false; var minSeen = false; var angleSeen = false;
              var intensitySeen = false; var focusSeen = false;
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

    apply_gradient_wipe: {
      description:
        "Apply Gradient Wipe effect — uses a gradient image's luminance as a wipe mask (e.g. dissolve from a brush stroke gradient). Note: 'Gradient Layer' selects external layer reference and is NOT settable from API in 25.4. Other params still useful for adjusting an already-set wipe.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          transition_completion: { type: "number", description: "Wipe progress 0.0-1.0 normalized (default 0). Note: NOT 0-100 like Linear/Radial Wipe — Gradient Wipe uses 0-1." },
          transition_softness: { type: "number", description: "Wipe edge softness 0.0-1.0 normalized (default 0)" },
          gradient_placement: { type: "number", description: "Gradient placement enum (default 2)" },
          invert_gradient: { type: "boolean", description: "Invert gradient mapping (default false)" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.transition_completion !== undefined) setLines.push(`if (n === "Transition Completion") prop.setValue(${args.transition_completion}, true);`);
        if (args.transition_softness !== undefined) setLines.push(`if (n === "Transition Softness") prop.setValue(${args.transition_softness}, true);`);
        if (args.gradient_placement !== undefined) setLines.push(`if (n === "Gradient Placement") prop.setValue(${Math.round(args.gradient_placement)}, true);`);
        if (args.invert_gradient !== undefined) setLines.push(`if (n === "Invert Gradient") prop.setValue(${args.invert_gradient ? "true" : "false"}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Gradient Wipe is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Gradient Wipe") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Gradient Wipe");
            if (!eff || !eff.name) return __error("Gradient Wipe effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Gradient Wipe") {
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

    apply_noise_hls_auto: {
      description:
        "Apply Noise HLS Auto — animated color-aware noise (auto-evolves over time at noise_animation_speed fps). Like apply_noise_hls but built-in animation; no need to keyframe Phase.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          noise_type: { type: "number", description: "0=Uniform (default), 1=Squared, 2=Grain" },
          hue: { type: "number", description: "Hue noise amount 0-100 (default 0)" },
          lightness: { type: "number", description: "Lightness noise 0-100 (default 0)" },
          saturation: { type: "number", description: "Saturation noise 0-100 (default 0)" },
          grain_size: { type: "number", description: "Grain size (default 1)" },
          noise_animation_speed: { type: "number", description: "Auto-animation speed fps (default 24)" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.noise_type !== undefined) setLines.push(`if (n === "Noise") prop.setValue(${Math.round(args.noise_type)}, true);`);
        if (args.hue !== undefined) setLines.push(`if (n === "Hue") prop.setValue(${args.hue}, true);`);
        if (args.lightness !== undefined) setLines.push(`if (n === "Lightness") prop.setValue(${args.lightness}, true);`);
        if (args.saturation !== undefined) setLines.push(`if (n === "Saturation") prop.setValue(${args.saturation}, true);`);
        if (args.grain_size !== undefined) setLines.push(`if (n === "Grain Size") prop.setValue(${args.grain_size}, true);`);
        if (args.noise_animation_speed !== undefined) setLines.push(`if (n === "Noise Animation Speed") prop.setValue(${args.noise_animation_speed}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Noise HLS Auto is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Noise HLS Auto") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Noise HLS Auto");
            if (!eff || !eff.name) return __error("Noise HLS Auto effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Noise HLS Auto") {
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

    apply_noise_alpha: {
      description:
        "Apply Noise Alpha effect — adds noise to the alpha channel only. Useful for grungy edges, weathered overlays, animated grain on titles.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          noise_type: { type: "number", description: "Noise type enum (default 0=Uniform Random)" },
          amount: { type: "number", description: "Noise amount 0-200 (default 0)" },
          original_alpha: { type: "number", description: "Original Alpha mode enum (default 1=Add)" },
          overflow: { type: "number", description: "Overflow handling enum (default 1=Clip)" },
          contextual_control: { type: "number", description: "Contextual slider (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.noise_type !== undefined) setLines.push(`if (n === "Noise") prop.setValue(${Math.round(args.noise_type)}, true);`);
        if (args.amount !== undefined) setLines.push(`if (n === "Amount") prop.setValue(${args.amount}, true);`);
        if (args.original_alpha !== undefined) setLines.push(`if (n === "Original Alpha") prop.setValue(${Math.round(args.original_alpha)}, true);`);
        if (args.overflow !== undefined) setLines.push(`if (n === "Overflow") prop.setValue(${Math.round(args.overflow)}, true);`);
        if (args.contextual_control !== undefined) setLines.push(`if (n === "Contextual Control") prop.setValue(${args.contextual_control}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Noise Alpha is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Noise Alpha") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Noise Alpha");
            if (!eff || !eff.name) return __error("Noise Alpha effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Noise Alpha") {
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

    apply_remove_matte: {
      description:
        "Apply Remove Matte effect — removes color fringing from premultiplied edges (Black or White matte cleanup). Single param: matte_type.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          matte_type: { type: "number", description: "0=White (default), 1=Black. Choose the color the source was premultiplied against." },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; matte_type?: number }) => {
        const setLines: string[] = [];
        if (args.matte_type !== undefined) setLines.push(`if (n === "Matte Type") prop.setValue(${Math.round(args.matte_type)}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Remove Matte is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Remove Matte") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Remove Matte");
            if (!eff || !eff.name) return __error("Remove Matte effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Remove Matte") {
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

    apply_write_on: {
      description:
        "Apply Write-on effect — animated brush stroke that draws on a path over time. Animate `brush_position` to draw the stroke; use stroke_length to fade the trail.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          brush_x: { type: "number", description: "Brush X 0.0-1.0 (default 0.5). Animate to draw." },
          brush_y: { type: "number", description: "Brush Y 0.0-1.0 (default 0.5)" },
          color: { type: "array", items: { type: "number" }, description: "Brush color [R,G,B] 0-255 (default white)" },
          brush_size: { type: "number", description: "Brush diameter (default 2)" },
          brush_hardness: { type: "number", description: "Brush hardness 0-1 (default 0.75)" },
          brush_opacity: { type: "number", description: "Brush opacity 0-1 (default 1)" },
          stroke_length: { type: "number", description: "Stroke trail length in seconds (default 0 = persistent)" },
          brush_spacing: { type: "number", description: "Brush spacing in seconds (default 0.01)" },
          paint_style: { type: "number", description: "Paint style enum (default 0=On Original Image)" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.brush_x !== undefined || args.brush_y !== undefined) {
          const bx = args.brush_x ?? 0.5;
          const by = args.brush_y ?? 0.5;
          setLines.push(`if (n === "Brush Position") prop.setValue([${bx}, ${by}], true);`);
        }
        if (args.brush_size !== undefined) setLines.push(`if (n === "Brush Size") prop.setValue(${args.brush_size}, true);`);
        if (args.brush_hardness !== undefined) setLines.push(`if (n === "Brush Hardness") prop.setValue(${args.brush_hardness}, true);`);
        if (args.brush_opacity !== undefined) setLines.push(`if (n === "Brush Opacity") prop.setValue(${args.brush_opacity}, true);`);
        if (args.stroke_length !== undefined) setLines.push(`if (n === "Stroke Length (secs)") prop.setValue(${args.stroke_length}, true);`);
        if (args.brush_spacing !== undefined) setLines.push(`if (n === "Brush Spacing (secs)") prop.setValue(${args.brush_spacing}, true);`);
        if (args.paint_style !== undefined) setLines.push(`if (n === "Paint Style") prop.setValue(${Math.round(args.paint_style)}, true);`);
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
          if (result.trackType !== "video") return __error("Write-on is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Write-on") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Write-on");
            if (!eff || !eff.name) return __error("Write-on effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Write-on") {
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

    apply_timewarp: {
      description:
        "Apply Timewarp effect — frame-accurate time retiming with optical-flow / pixel-motion / frame-blend modes (alternative to clip-level speed change). Useful when you need slow-motion that preserves motion blur. Note: 'Smoothing' has dup name (slider + toggle); 'Tuning' / 'Weighting' / 'Motion Blur' panel toggles return object — wrapper exposes only stable numeric/enum props.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          method: { type: "number", description: "Method enum: 0=Whole Frames, 1=Frame Mix, 2=Pixel Motion (default)" },
          adjust_time_by: { type: "number", description: "0=Speed (default), 1=Source Frame" },
          speed: { type: "number", description: "Speed percent (default 50). Used when adjust_time_by=0." },
          source_frame: { type: "number", description: "Source frame number (default 0). Used when adjust_time_by=1." },
          vector_detail: { type: "number", description: "Motion-vector detail percent (default 20)" },
          global_smoothness: { type: "number", description: "Global smoothness (default 500)" },
          local_smoothness: { type: "number", description: "Local smoothness (default 500)" },
          smoothing_iterations: { type: "number", description: "Smoothing iterations (default 5)" },
          filtering: { type: "number", description: "Filtering enum (default 0)" },
          error_threshold: { type: "number", description: "Error threshold (default 1)" },
          block_size: { type: "number", description: "Block size (default 6)" },
          shutter_control: { type: "number", description: "Shutter control enum (default 1)" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.method !== undefined) setLines.push(`if (n === "Method") prop.setValue(${Math.round(args.method)}, true);`);
        if (args.adjust_time_by !== undefined) setLines.push(`if (n === "Adjust Time By") prop.setValue(${Math.round(args.adjust_time_by)}, true);`);
        if (args.speed !== undefined) setLines.push(`if (n === "Speed") prop.setValue(${args.speed}, true);`);
        if (args.source_frame !== undefined) setLines.push(`if (n === "Source Frame") prop.setValue(${args.source_frame}, true);`);
        if (args.vector_detail !== undefined) setLines.push(`if (n === "Vector Detail") prop.setValue(${args.vector_detail}, true);`);
        if (args.global_smoothness !== undefined) setLines.push(`if (n === "Global Smoothness") prop.setValue(${args.global_smoothness}, true);`);
        if (args.local_smoothness !== undefined) setLines.push(`if (n === "Local Smoothness") prop.setValue(${args.local_smoothness}, true);`);
        if (args.smoothing_iterations !== undefined) setLines.push(`if (n === "Smoothing Iterations") prop.setValue(${args.smoothing_iterations}, true);`);
        if (args.filtering !== undefined) setLines.push(`if (n === "Filtering") prop.setValue(${Math.round(args.filtering)}, true);`);
        if (args.error_threshold !== undefined) setLines.push(`if (n === "Error Threshold") prop.setValue(${args.error_threshold}, true);`);
        if (args.block_size !== undefined) setLines.push(`if (n === "Block Size") prop.setValue(${args.block_size}, true);`);
        if (args.shutter_control !== undefined) setLines.push(`if (n === "Shutter Control") prop.setValue(${Math.round(args.shutter_control)}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Timewarp is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Timewarp") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Timewarp");
            if (!eff || !eff.name) return __error("Timewarp effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Timewarp") {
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

    apply_rolling_shutter_repair: {
      description:
        "Apply Rolling Shutter Repair — corrects skew/wobble caused by rolling-shutter sensors during fast pan/whip. Set rolling_shutter_rate based on sensor; typical 50% for many cameras.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          rolling_shutter_rate: { type: "number", description: "Sensor rolling shutter rate percent (default 50). Higher = stronger correction." },
          scan_direction: { type: "number", description: "0=Top to Bottom (default), 1=Bottom to Top, 2=Left to Right, 3=Right to Left" },
          method: { type: "number", description: "Repair method: 0=Warp (default), 1=Pixel Motion" },
          pixel_motion_detail: { type: "number", description: "Detail percent when method=Pixel Motion (default 20)" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.rolling_shutter_rate !== undefined) setLines.push(`if (n === "Rolling Shutter Rate") prop.setValue(${args.rolling_shutter_rate}, true);`);
        if (args.scan_direction !== undefined) setLines.push(`if (n === "Scan Direction") prop.setValue(${Math.round(args.scan_direction)}, true);`);
        if (args.method !== undefined) setLines.push(`if (n === "Method") prop.setValue(${Math.round(args.method)}, true);`);
        if (args.pixel_motion_detail !== undefined) setLines.push(`if (n === "Pixel Motion Detail") prop.setValue(${args.pixel_motion_detail}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Rolling Shutter Repair is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Rolling Shutter Repair") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Rolling Shutter Repair");
            if (!eff || !eff.name) return __error("Rolling Shutter Repair effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Rolling Shutter Repair") {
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

    apply_clip_name_burn_in: {
      description:
        "Apply Clip Name burn-in — overlays the source clip's name as text. Useful for QC/dailies/review. Configure position, size, opacity, justification.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          position_x: { type: "number", description: "Position X 0.0-1.0 (default 0.5)" },
          position_y: { type: "number", description: "Position Y 0.0-1.0 (default 0.88)" },
          justification: { type: "number", description: "Text justification: 0=Left, 1=Center (default), 2=Right" },
          size: { type: "number", description: "Font size (default 120)" },
          opacity: { type: "number", description: "Opacity 0-100 (default 40)" },
          display: { type: "number", description: "What to display enum (default 0=Sequence Clip Name)" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.position_x !== undefined || args.position_y !== undefined) {
          const px = args.position_x ?? 0.5;
          const py = args.position_y ?? 0.88;
          setLines.push(`if (n === "Position") prop.setValue([${px}, ${py}], true);`);
        }
        if (args.justification !== undefined) setLines.push(`if (n === "Justification") prop.setValue(${Math.round(args.justification)}, true);`);
        if (args.size !== undefined) setLines.push(`if (n === "Size") prop.setValue(${args.size}, true);`);
        if (args.opacity !== undefined) setLines.push(`if (n === "Opacity") prop.setValue(${args.opacity}, true);`);
        if (args.display !== undefined) setLines.push(`if (n === "Display") prop.setValue(${Math.round(args.display)}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Clip Name is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Clip Name") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Clip Name");
            if (!eff || !eff.name) return __error("Clip Name effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Clip Name") {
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

    apply_timecode_burn_in: {
      description:
        "Apply Timecode burn-in — overlays running timecode as text. Useful for review/QC/dailies. Configure position, size, opacity, format, time-display mode.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          position_x: { type: "number", description: "Position X 0.0-1.0 (default 0.5)" },
          position_y: { type: "number", description: "Position Y 0.0-1.0 (default 0.88)" },
          size: { type: "number", description: "Font size (default 120)" },
          opacity: { type: "number", description: "Opacity 0-100 (default 40)" },
          format: { type: "number", description: "Format enum (default 0=SMPTE)" },
          timecode_source: { type: "number", description: "Source: 0=Generate, 1=Clip (default), 2=Media" },
          time_display: { type: "number", description: "Time display mode enum (default 5=24fps)" },
          offset: { type: "number", description: "Frame offset (default 0)" },
          starting_timecode: { type: "number", description: "Starting timecode in frames (default 0)" },
          label_text: { type: "number", description: "Label text enum (default 0=None)" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.position_x !== undefined || args.position_y !== undefined) {
          const px = args.position_x ?? 0.5;
          const py = args.position_y ?? 0.88;
          setLines.push(`if (n === "Position") prop.setValue([${px}, ${py}], true);`);
        }
        if (args.size !== undefined) setLines.push(`if (n === "Size") prop.setValue(${args.size}, true);`);
        if (args.opacity !== undefined) setLines.push(`if (n === "Opacity") prop.setValue(${args.opacity}, true);`);
        if (args.format !== undefined) setLines.push(`if (n === "Format") prop.setValue(${Math.round(args.format)}, true);`);
        if (args.timecode_source !== undefined) setLines.push(`if (n === "Timecode Source") prop.setValue(${Math.round(args.timecode_source)}, true);`);
        if (args.time_display !== undefined) setLines.push(`if (n === "Time Display") prop.setValue(${Math.round(args.time_display)}, true);`);
        if (args.offset !== undefined) setLines.push(`if (n === "Offset") prop.setValue(${args.offset}, true);`);
        if (args.starting_timecode !== undefined) setLines.push(`if (n === "Starting Timecode") prop.setValue(${args.starting_timecode}, true);`);
        if (args.label_text !== undefined) setLines.push(`if (n === "Label Text") prop.setValue(${Math.round(args.label_text)}, true);`);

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

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Timecode") {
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

    apply_video_limiter: {
      description:
        "Apply Video Limiter effect — broadcast-safe luminance/chroma limiter. Clips out-of-gamut values to keep within broadcast specs. **Quirk in 25.4**: Clip Level / Compression numeric setValue() silently no-ops (always returns 0) — appears to require an internal panel toggle. Wrapper still applies the effect; use UI to fine-tune values.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          clip_level: { type: "number", description: "Clip level 0-1 (default 1)" },
          compression_before_clipping: { type: "number", description: "Compression amount before hard clip (default 0)" },
          gamut_warning_color: { type: "array", items: { type: "number" }, description: "Out-of-gamut warning color [R,G,B] 0-255" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.clip_level !== undefined) setLines.push(`if (n === "Clip Level") prop.setValue(${args.clip_level}, true);`);
        if (args.compression_before_clipping !== undefined) setLines.push(`if (n === "Compression before clipping") prop.setValue(${args.compression_before_clipping}, true);`);
        if (args.gamut_warning_color && args.gamut_warning_color.length >= 3) {
          const [r, g, b] = args.gamut_warning_color;
          const a = args.gamut_warning_color[3] ?? 255;
          setLines.push(`if (n === "Gamut Warning Color") prop.setColorValue(${r}, ${g}, ${b}, ${a});`);
        }

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Video Limiter is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Video Limiter") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Video Limiter");
            if (!eff || !eff.name) return __error("Video Limiter effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Video Limiter") {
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

    apply_noise_hls: {
      description:
        "Apply Noise HLS effect — color-aware noise (separate Hue/Lightness/Saturation control + grain size). Different from grayscale Noise — this lets you control color noise independently per HSL component.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          noise_type: { type: "number", description: "Noise type: 0=Uniform (default), 1=Squared, 2=Grain" },
          hue: { type: "number", description: "Hue noise amount 0-100 (default 0)" },
          lightness: { type: "number", description: "Lightness noise amount 0-100 (default 0)" },
          saturation: { type: "number", description: "Saturation noise amount 0-100 (default 0)" },
          grain_size: { type: "number", description: "Grain size (default 1)" },
          noise_phase: { type: "number", description: "Noise phase (default 0). Animate for moving noise." },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.noise_type !== undefined) setLines.push(`if (n === "Noise") prop.setValue(${Math.round(args.noise_type)}, true);`);
        if (args.hue !== undefined) setLines.push(`if (n === "Hue") prop.setValue(${args.hue}, true);`);
        if (args.lightness !== undefined) setLines.push(`if (n === "Lightness") prop.setValue(${args.lightness}, true);`);
        if (args.saturation !== undefined) setLines.push(`if (n === "Saturation") prop.setValue(${args.saturation}, true);`);
        if (args.grain_size !== undefined) setLines.push(`if (n === "Grain Size") prop.setValue(${args.grain_size}, true);`);
        if (args.noise_phase !== undefined) setLines.push(`if (n === "Noise Phase") prop.setValue(${args.noise_phase}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Noise HLS is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Noise HLS") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Noise HLS");
            if (!eff || !eff.name) return __error("Noise HLS effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Noise HLS") {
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

    apply_corner_pin: {
      description:
        "Apply Corner Pin effect — 4-corner perspective transform. Useful for screen replacement, billboards, putting content into a TV/phone in the shot. All 4 corners are 0.0-1.0 normalized to clip bounds.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          upper_left_x: { type: "number", description: "UL X 0.0-1.0 (default 0)" },
          upper_left_y: { type: "number", description: "UL Y 0.0-1.0 (default 0)" },
          upper_right_x: { type: "number", description: "UR X 0.0-1.0 (default 1)" },
          upper_right_y: { type: "number", description: "UR Y 0.0-1.0 (default 0)" },
          lower_left_x: { type: "number", description: "LL X 0.0-1.0 (default 0)" },
          lower_left_y: { type: "number", description: "LL Y 0.0-1.0 (default 1)" },
          lower_right_x: { type: "number", description: "LR X 0.0-1.0 (default 1)" },
          lower_right_y: { type: "number", description: "LR Y 0.0-1.0 (default 1)" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        const corners: [string, number | undefined, number | undefined, number, number][] = [
          ["Upper Left", args.upper_left_x, args.upper_left_y, 0, 0],
          ["Upper Right", args.upper_right_x, args.upper_right_y, 1, 0],
          ["Lower Left", args.lower_left_x, args.lower_left_y, 0, 1],
          ["Lower Right", args.lower_right_x, args.lower_right_y, 1, 1],
        ];
        for (const [label, x, y, dx, dy] of corners) {
          if (x !== undefined || y !== undefined) {
            const px = x ?? dx;
            const py = y ?? dy;
            setLines.push(`if (n === "${label}") prop.setValue([${px}, ${py}], true);`);
          }
        }

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Corner Pin is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Corner Pin") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Corner Pin");
            if (!eff || !eff.name) return __error("Corner Pin effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Corner Pin") {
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

    apply_transform: {
      description:
        "Apply Transform effect — alternate transform with skew + opacity + motion-blur sampling. Use this when you need a second transform on top of intrinsic Motion (e.g., Motion drives camera move, Transform adds skew/opacity animation).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          anchor_x: { type: "number", description: "Anchor X 0.0-1.0 (default 0.5)" },
          anchor_y: { type: "number", description: "Anchor Y 0.0-1.0 (default 0.5)" },
          position_x: { type: "number", description: "Position X 0.0-1.0 (default 0.5)" },
          position_y: { type: "number", description: "Position Y 0.0-1.0 (default 0.5)" },
          uniform_scale: { type: "boolean", description: "Lock width to height scale (default true)" },
          scale_height: { type: "number", description: "Height scale percent (default 100)" },
          scale_width: { type: "number", description: "Width scale percent (default 100)" },
          skew: { type: "number", description: "Skew amount (default 0)" },
          skew_axis: { type: "number", description: "Skew axis in degrees (default 0)" },
          rotation: { type: "number", description: "Rotation in degrees (default 0)" },
          opacity: { type: "number", description: "Opacity 0-100 (default 100)" },
          shutter_angle: { type: "number", description: "Motion-blur shutter angle in degrees (default 0)" },
          sampling: { type: "number", description: "Sampling enum (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.anchor_x !== undefined || args.anchor_y !== undefined) {
          const ax = args.anchor_x ?? 0.5;
          const ay = args.anchor_y ?? 0.5;
          setLines.push(`if (n === "Anchor Point") prop.setValue([${ax}, ${ay}], true);`);
        }
        if (args.position_x !== undefined || args.position_y !== undefined) {
          const px = args.position_x ?? 0.5;
          const py = args.position_y ?? 0.5;
          setLines.push(`if (n === "Position") prop.setValue([${px}, ${py}], true);`);
        }
        if (args.uniform_scale !== undefined) setLines.push(`if (n === "Uniform Scale") prop.setValue(${args.uniform_scale ? "true" : "false"}, true);`);
        if (args.scale_height !== undefined) setLines.push(`if (n === "Scale Height") prop.setValue(${args.scale_height}, true);`);
        if (args.scale_width !== undefined) setLines.push(`if (n === "Scale Width") prop.setValue(${args.scale_width}, true);`);
        if (args.skew !== undefined) setLines.push(`if (n === "Skew") prop.setValue(${args.skew}, true);`);
        if (args.skew_axis !== undefined) setLines.push(`if (n === "Skew Axis") prop.setValue(${args.skew_axis}, true);`);
        if (args.rotation !== undefined) setLines.push(`if (n === "Rotation") prop.setValue(${args.rotation}, true);`);
        if (args.opacity !== undefined) setLines.push(`if (n === "Opacity") prop.setValue(${args.opacity}, true);`);
        if (args.shutter_angle !== undefined) setLines.push(`if (n === "Shutter Angle") prop.setValue(${args.shutter_angle}, true);`);
        if (args.sampling !== undefined) setLines.push(`if (n === "Sampling") prop.setValue(${Math.round(args.sampling)}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Transform is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Transform") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Transform");
            if (!eff || !eff.name) return __error("Transform effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Transform") {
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

    apply_punch_in_with_blur: {
      description:
        "Editor-feedback wrapper (P1, zoom-templates.md): Style-A unboxing whip-zoom — animates Transform Scale Width + Scale Height from `from_scale` to `to_scale` over `duration_seconds` with motion-blur shutter. Single atomic ExtendScript: adds Transform effect if missing (idempotent — reuses existing), sets Anchor Point + Uniform Scale + Shutter Angle + Sampling once, then keyframes Scale W/H at start and start+duration. Bezier ease applied to both keys when `ease='bezier'` (default) for natural ease-out feel. " +
        "Notes: Transform's Uniform Scale defaults FALSE (unlike intrinsic Motion) so the wrapper keyframes Width AND Height in lockstep. Shutter Angle is gated by 'Use Composition's Shutter Angle' — the wrapper sets that field to false so the custom angle takes effect. Per-clip; video-only.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          start_seconds: { type: "number", description: "Time on the clip (relative to clip start) where the punch-in begins" },
          duration_seconds: { type: "number", description: "Punch-in duration in seconds (default 0.2 = quick whip-zoom)" },
          from_scale: { type: "number", description: "Starting scale percent (default 100)" },
          to_scale: { type: "number", description: "End scale percent (default 130)" },
          anchor_x: { type: "number", description: "Anchor X 0.0-1.0 (default 0.5 = center)" },
          anchor_y: { type: "number", description: "Anchor Y 0.0-1.0 (default 0.5 = center)" },
          shutter_angle: { type: "number", description: "Motion-blur shutter angle in degrees (default 180 = filmic). Set 0 to disable blur." },
          sampling: { type: "number", description: "Sampling enum: 0=Bilinear, 1=Bicubic (default 1 for smoother zoom)" },
          ease: { type: "string", enum: ["linear", "bezier"], description: "Keyframe interpolation (default 'bezier'). 'bezier' on both keys = ease-out feel." },
        },
        required: ["node_id", "start_seconds"],
      },
      handler: async (args: {
        node_id: string;
        start_seconds: number;
        duration_seconds?: number;
        from_scale?: number;
        to_scale?: number;
        anchor_x?: number;
        anchor_y?: number;
        shutter_angle?: number;
        sampling?: number;
        ease?: "linear" | "bezier";
      }) => {
        const dur = args.duration_seconds ?? 0.2;
        const fromScale = args.from_scale ?? 100;
        const toScale = args.to_scale ?? 130;
        const anchorX = args.anchor_x ?? 0.5;
        const anchorY = args.anchor_y ?? 0.5;
        const shutter = args.shutter_angle ?? 180;
        const sampling = args.sampling ?? 1;
        const ease = args.ease ?? "bezier";
        const interpType = ease === "bezier" ? 5 : 0;
        const tStart = args.start_seconds;
        const tEnd = args.start_seconds + dur;

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Transform is video-only");
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var transform = null;
          for (var i = 0; i < clip.components.numItems; i++) {
            var dn = clip.components[i].displayName;
            var mn = clip.components[i].matchName;
            if (dn === "Transform" || mn === "AE.ADBE Geometry") { transform = clip.components[i]; break; }
          }
          var reused = transform !== null;
          if (!transform) {
            var eff = qe.project.getVideoEffectByName("Transform");
            if (!eff || !eff.name) return __error("Transform effect not available in this build");
            qeClip.addVideoEffect(eff);
            for (var j = 0; j < clip.components.numItems; j++) {
              if (clip.components[j].displayName === "Transform" || clip.components[j].matchName === "AE.ADBE Geometry") {
                transform = clip.components[j]; break;
              }
            }
            if (!transform) return __error("Transform applied but component not visible on read-back");
          }

          // Static props: anchor, uniform-scale lock, shutter override, sampling.
          var staticChanges = {};
          for (var p = 0; p < transform.properties.numItems; p++) {
            var prop = transform.properties[p];
            var n = prop.displayName;
            try {
              if (n === "Anchor Point") { prop.setValue([${anchorX}, ${anchorY}], true); staticChanges.anchor = true; }
              else if (n === "Uniform Scale") { prop.setValue(true, true); staticChanges.uniformScale = true; }
              else if (n === "Use Composition’s Shutter Angle" || n === "Use Composition's Shutter Angle") {
                prop.setValue(false, true); staticChanges.useCompShutter = false;
              }
              else if (n === "Shutter Angle") { prop.setValue(${shutter}, true); staticChanges.shutterAngle = ${shutter}; }
              else if (n === "Sampling") { prop.setValue(${sampling}, true); staticChanges.sampling = ${sampling}; }
            } catch(eSt) { staticChanges[n] = "setValue threw: " + eSt.toString(); }
          }

          // Resolve Scale Width + Scale Height props for keyframing.
          var sw = null, sh = null;
          for (var q = 0; q < transform.properties.numItems; q++) {
            var qn = transform.properties[q].displayName;
            if (qn === "Scale Width") sw = transform.properties[q];
            else if (qn === "Scale Height") sh = transform.properties[q];
          }
          if (!sw || !sh) return __error("Transform Scale Width/Height properties not found");

          function __addK(prop, tSec, value) {
            try { if (!prop.isTimeVarying()) prop.setTimeVarying(true); } catch(eTV) {}
            var t = new Time();
            t.ticks = __secondsToTicks(tSec).toString();
            prop.addKey(t);
            prop.setValueAtKey(t, value, true);
            return t;
          }
          function __setInterp(prop, tSec, type) {
            var t = new Time();
            t.ticks = __secondsToTicks(tSec).toString();
            try { prop.setInterpolationTypeAtKey(t, type, true); return true; } catch(eIp) { return false; }
          }

          __addK(sw, ${tStart}, ${fromScale});
          __addK(sh, ${tStart}, ${fromScale});
          __addK(sw, ${tEnd},   ${toScale});
          __addK(sh, ${tEnd},   ${toScale});

          var interpApplied = 0;
          if (${interpType} !== 0) {
            if (__setInterp(sw, ${tStart}, ${interpType})) interpApplied++;
            if (__setInterp(sh, ${tStart}, ${interpType})) interpApplied++;
            if (__setInterp(sw, ${tEnd},   ${interpType})) interpApplied++;
            if (__setInterp(sh, ${tEnd},   ${interpType})) interpApplied++;
          }

          return __result({
            applied: true,
            reused: reused,
            clipName: clip.name,
            staticChanges: staticChanges,
            keyframes: {
              property: "Scale Width + Scale Height",
              times:  [${tStart}, ${tEnd}],
              values: [${fromScale}, ${toScale}]
            },
            ease: "${ease}",
            interpolationsApplied: interpApplied
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_offset: {
      description:
        "Apply Offset effect — wraps the image so a different point becomes the center, with the original center wrapping to the edge. Useful for tiling textures, panning skybox shots, generating seamless loops.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          shift_x: { type: "number", description: "New center X 0.0-1.0 (default 0.5 = no shift)" },
          shift_y: { type: "number", description: "New center Y 0.0-1.0 (default 0.5)" },
          blend_with_original: { type: "number", description: "Blend with original 0.0-1.0 (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; shift_x?: number; shift_y?: number; blend_with_original?: number }) => {
        const setLines: string[] = [];
        if (args.shift_x !== undefined || args.shift_y !== undefined) {
          const sx = args.shift_x ?? 0.5;
          const sy = args.shift_y ?? 0.5;
          setLines.push(`if (n === "Shift Center To") prop.setValue([${sx}, ${sy}], true);`);
        }
        if (args.blend_with_original !== undefined) setLines.push(`if (n === "Blend With Original") prop.setValue(${args.blend_with_original}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Offset is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Offset") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Offset");
            if (!eff || !eff.name) return __error("Offset effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Offset") {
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

    apply_fast_blur: {
      description:
        "Apply Fast Blur effect — quick approximate blur (faster than Gaussian Blur, less precise). Good for real-time previews or when you just need cheap softening.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          blurriness: { type: "number", description: "Blur radius (default 0)" },
          blur_dimensions: { type: "number", description: "0=Both (default), 1=Horizontal, 2=Vertical" },
          repeat_edge_pixels: { type: "boolean", description: "Repeat edge pixels to avoid darkening (default true)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; blurriness?: number; blur_dimensions?: number; repeat_edge_pixels?: boolean }) => {
        const setLines: string[] = [];
        if (args.blurriness !== undefined) setLines.push(`if (n === "Blurriness") prop.setValue(${args.blurriness}, true);`);
        if (args.blur_dimensions !== undefined) setLines.push(`if (n === "Blur Dimensions") prop.setValue(${Math.round(args.blur_dimensions)}, true);`);
        if (args.repeat_edge_pixels !== undefined) setLines.push(`if (n === "Repeat Edge Pixels") prop.setValue(${args.repeat_edge_pixels ? "true" : "false"}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Fast Blur is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Fast Blur") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Fast Blur");
            if (!eff || !eff.name) return __error("Fast Blur effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Fast Blur") {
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

    apply_extract: {
      description:
        "Apply Extract effect — luminance-based key with histogram-style controls. Pixels outside [black_input, white_input] become transparent; softness creates falloff.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          black_input_level: { type: "number", description: "Black input level 0-255 (default 64). Pixels below this become transparent." },
          white_input_level: { type: "number", description: "White input level 0-255 (default 192). Pixels above become transparent." },
          softness: { type: "number", description: "Edge softness 0-255 (default 25)" },
          invert: { type: "boolean", description: "Invert: keep extremes, drop midtones (default false)" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.black_input_level !== undefined) setLines.push(`if (n === "Black Input Level") prop.setValue(${args.black_input_level}, true);`);
        if (args.white_input_level !== undefined) setLines.push(`if (n === "White Input Level") prop.setValue(${args.white_input_level}, true);`);
        if (args.softness !== undefined) setLines.push(`if (n === "Softness") prop.setValue(${args.softness}, true);`);
        if (args.invert !== undefined) setLines.push(`if (n === "Invert") prop.setValue(${args.invert ? "true" : "false"}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Extract is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Extract") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Extract");
            if (!eff || !eff.name) return __error("Extract effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Extract") {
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

    apply_turbulent_displace: {
      description:
        "Apply Turbulent Displace effect — fractal-noise displacement for water/heat-haze/organic distortion. Use Twist mode for warp-zoom looks; animate Evolution for movement.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          displacement: { type: "number", description: "Mode enum: 0=Turbulent (default), 1=Turbulent Smoother, 2=Bulge, 3=Bulge Smoother, 4=Twist, 5=Twist Smoother, 6=Vertical, 7=Horizontal, 8=Cross" },
          amount: { type: "number", description: "Distortion amount (default 50)" },
          size: { type: "number", description: "Noise size (default 100)" },
          offset_x: { type: "number", description: "Offset X 0.0-1.0 (default 0.5)" },
          offset_y: { type: "number", description: "Offset Y 0.0-1.0 (default 0.5)" },
          complexity: { type: "number", description: "Noise complexity 1-10 (default 1)" },
          evolution: { type: "number", description: "Evolution angle in degrees (default 0). Animate for motion." },
          pinning: { type: "number", description: "Edge pinning enum (default 2)" },
          resize_layer: { type: "boolean", description: "Resize layer to fit displaced result (default false)" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.displacement !== undefined) setLines.push(`if (n === "Displacement") prop.setValue(${Math.round(args.displacement)}, true);`);
        if (args.amount !== undefined) setLines.push(`if (n === "Amount") prop.setValue(${args.amount}, true);`);
        if (args.size !== undefined) setLines.push(`if (n === "Size") prop.setValue(${args.size}, true);`);
        if (args.offset_x !== undefined || args.offset_y !== undefined) {
          const ox = args.offset_x ?? 0.5;
          const oy = args.offset_y ?? 0.5;
          setLines.push(`if (n === "Offset (Turbulence)") prop.setValue([${ox}, ${oy}], true);`);
        }
        if (args.complexity !== undefined) setLines.push(`if (n === "Complexity") prop.setValue(${args.complexity}, true);`);
        if (args.evolution !== undefined) setLines.push(`if (n === "Evolution") prop.setValue(${args.evolution}, true);`);
        if (args.pinning !== undefined) setLines.push(`if (n === "Pinning") prop.setValue(${Math.round(args.pinning)}, true);`);
        if (args.resize_layer !== undefined) setLines.push(`if (n === "Resize Layer") prop.setValue(${args.resize_layer ? "true" : "false"}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Turbulent Displace is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Turbulent Displace") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Turbulent Displace");
            if (!eff || !eff.name) return __error("Turbulent Displace effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Turbulent Displace") {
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
