import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getEffectsGenerateTools(bridgeOptions: BridgeOptions) {
  return {
    apply_arithmetic: {
      description:
        "Apply Arithmetic effect — simple per-channel arithmetic between source and a constant RGB color. Lightweight alternative to Compound Arithmetic; no second-source layer needed.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          operator: { type: "number", description: "Operator enum (default 2). Common: 0=And, 1=Or, 2=Xor, 3=Add, 4=Subtract, 5=Multiply, 6=Difference, 7=Max, 8=Min." },
          red_value: { type: "number", description: "Red constant 0-255 (default 0)" },
          green_value: { type: "number", description: "Green constant 0-255 (default 0)" },
          blue_value: { type: "number", description: "Blue constant 0-255 (default 0)" },
          clip_result_values: { type: "boolean", description: "Clip result to valid 0-255 range (default true)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        operator?: number;
        red_value?: number; green_value?: number; blue_value?: number;
        clip_result_values?: boolean;
      }) => {
        const setLines: string[] = [];
        if (args.operator !== undefined) setLines.push(`if (n === "Operator") prop.setValue(${Math.round(args.operator)}, true);`);
        if (args.red_value !== undefined) setLines.push(`if (n === "Red Value") prop.setValue(${args.red_value}, true);`);
        if (args.green_value !== undefined) setLines.push(`if (n === "Green Value") prop.setValue(${args.green_value}, true);`);
        if (args.blue_value !== undefined) setLines.push(`if (n === "Blue Value") prop.setValue(${args.blue_value}, true);`);
        if (args.clip_result_values !== undefined) setLines.push(`if (n === "Clip Result Values") prop.setValue(${args.clip_result_values ? "true" : "false"}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Arithmetic is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Arithmetic") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Arithmetic");
            if (!eff || !eff.name) return __error("Arithmetic effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Arithmetic") {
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

    apply_auto_reframe: {
      description:
        "Apply Auto Reframe effect — Adobe Sensei AI-driven reframing for aspect-ratio change (16:9 → 9:16 or square). Auto-tracks subject and generates Position/Scale keyframes. Wrapper exposes only user-controllable params; auto-generated keyframes managed by Premiere internally.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          motion_tracking: { type: "number", description: "Tracking quality enum: 0=Slower (More Precise), 1=Default, 2=Faster (Less Precise)" },
          overwrite_generated_path: { type: "boolean", description: "Overwrite auto-generated path with manual values (default false)" },
          reframe_offset_x: { type: "number", description: "Manual offset X (used when overwrite=true)" },
          reframe_offset_y: { type: "number", description: "Manual offset Y" },
          reframe_scale: { type: "number", description: "Manual scale percent" },
          reframe_rotation: { type: "number", description: "Manual rotation in degrees" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.motion_tracking !== undefined) setLines.push(`if (n === "Motion Tracking") prop.setValue(${Math.round(args.motion_tracking)}, true);`);
        if (args.overwrite_generated_path !== undefined) setLines.push(`if (n === "Overwrite generated path") prop.setValue(${args.overwrite_generated_path ? "true" : "false"}, true);`);
        if (args.reframe_offset_x !== undefined || args.reframe_offset_y !== undefined) {
          const ox = args.reframe_offset_x ?? 0;
          const oy = args.reframe_offset_y ?? 0;
          setLines.push(`if (n === "Reframe Offset") prop.setValue([${ox}, ${oy}], true);`);
        }
        if (args.reframe_scale !== undefined) setLines.push(`if (n === "Reframe Scale") prop.setValue(${args.reframe_scale}, true);`);
        if (args.reframe_rotation !== undefined) setLines.push(`if (n === "Reframe Rotation") prop.setValue(${args.reframe_rotation}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Auto Reframe is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Auto Reframe") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Auto Reframe");
            if (!eff || !eff.name) return __error("Auto Reframe effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Auto Reframe") {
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

    apply_radial_shadow: {
      description:
        "Apply Radial Shadow effect — drop shadow with a point light source (radial casting), unlike Drop Shadow's directional offset. Useful for stage spotlights, magnifying glass shadows.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          shadow_color: { type: "array", items: { type: "number" }, description: "Shadow color [R,G,B] 0-255 (optional 4th alpha). Default black." },
          opacity: { type: "number", description: "Shadow opacity 0.0-1.0 normalized (default 0.5). Note: NOT 0-100." },
          light_x: { type: "number", description: "Light source X 0.0-1.0 (default 0.25)" },
          light_y: { type: "number", description: "Light source Y 0.0-1.0 (default 0.25)" },
          projection_distance: { type: "number", description: "Shadow projection distance (default 10)" },
          softness: { type: "number", description: "Shadow softness in pixels (default 0)" },
          render: { type: "number", description: "Render mode: 0=Regular (default), 1=Glass Edge" },
          color_influence: { type: "number", description: "Color influence 0-1 (default 1)" },
          shadow_only: { type: "boolean", description: "Render only shadow (no source layer) (default false)" },
          resize_layer: { type: "boolean", description: "Resize layer for shadow extent (default false)" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.opacity !== undefined) setLines.push(`if (n === "Opacity") prop.setValue(${args.opacity}, true);`);
        if (args.light_x !== undefined || args.light_y !== undefined) {
          const lx = args.light_x ?? 0.25;
          const ly = args.light_y ?? 0.25;
          setLines.push(`if (n === "Light Source") prop.setValue([${lx}, ${ly}], true);`);
        }
        if (args.projection_distance !== undefined) setLines.push(`if (n === "Projection Distance") prop.setValue(${args.projection_distance}, true);`);
        if (args.softness !== undefined) setLines.push(`if (n === "Softness") prop.setValue(${args.softness}, true);`);
        if (args.render !== undefined) setLines.push(`if (n === "Render") prop.setValue(${Math.round(args.render)}, true);`);
        if (args.color_influence !== undefined) setLines.push(`if (n === "Color Influence") prop.setValue(${args.color_influence}, true);`);
        if (args.shadow_only !== undefined) setLines.push(`if (n === "Shadow Only") prop.setValue(${args.shadow_only ? "true" : "false"}, true);`);
        if (args.resize_layer !== undefined) setLines.push(`if (n === "Resize Layer") prop.setValue(${args.resize_layer ? "true" : "false"}, true);`);
        if (args.shadow_color && args.shadow_color.length >= 3) {
          const [r, g, b] = args.shadow_color;
          const a = args.shadow_color[3] ?? 255;
          setLines.push(`if (n === "Shadow Color") prop.setColorValue(${r}, ${g}, ${b}, ${a});`);
        }

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Radial Shadow is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Radial Shadow") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Radial Shadow");
            if (!eff || !eff.name) return __error("Radial Shadow effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Radial Shadow") {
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

    apply_paint_bucket: {
      description:
        "Apply Paint Bucket effect — flood-fills a contiguous color region with a chosen color. Useful for animated color replacement on solid-color cartoon/UI elements.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          fill_x: { type: "number", description: "Fill seed point X 0.0-1.0 (default 0.5)" },
          fill_y: { type: "number", description: "Fill seed point Y 0.0-1.0 (default 0.5)" },
          fill_selector: { type: "number", description: "Fill mode enum (default 0=Color & Alpha). Other: 1=Straight Color, 2=Transparency, 3=Opacity, 4=Alpha Channel." },
          tolerance: { type: "number", description: "Color match tolerance 0-255 (default 50). Higher = wider color range filled." },
          stroke: { type: "number", description: "Stroke style enum (default 0=Antialias)" },
          contextual_slider: { type: "number", description: "Stroke-specific value (default 3, meaning depends on stroke enum)" },
          invert_fill: { type: "boolean", description: "Invert fill region (default false)" },
          color: { type: "array", items: { type: "number" }, description: "Fill color [R,G,B] 0-255 (optional 4th alpha)" },
          opacity: { type: "number", description: "Fill opacity 0-100 (default 100)" },
          blending_mode: { type: "number", description: "Blend mode int (default 1)" },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.fill_x !== undefined || args.fill_y !== undefined) {
          const fx = args.fill_x ?? 0.5;
          const fy = args.fill_y ?? 0.5;
          setLines.push(`if (n === "Fill Point") prop.setValue([${fx}, ${fy}], true);`);
        }
        if (args.fill_selector !== undefined) setLines.push(`if (n === "Fill Selector") prop.setValue(${Math.round(args.fill_selector)}, true);`);
        if (args.tolerance !== undefined) setLines.push(`if (n === "Tolerance") prop.setValue(${args.tolerance}, true);`);
        if (args.stroke !== undefined) setLines.push(`if (n === "Stroke") prop.setValue(${Math.round(args.stroke)}, true);`);
        if (args.contextual_slider !== undefined) setLines.push(`if (n === "Contextual Slider") prop.setValue(${args.contextual_slider}, true);`);
        if (args.invert_fill !== undefined) setLines.push(`if (n === "Invert Fill") prop.setValue(${args.invert_fill ? "true" : "false"}, true);`);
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
          if (result.trackType !== "video") return __error("Paint Bucket is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Paint Bucket") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Paint Bucket");
            if (!eff || !eff.name) return __error("Paint Bucket effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Paint Bucket") {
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

    apply_lightning: {
      description:
        "Apply Lightning effect — animated lightning generator with branching, jaggedness, and width. Common for sci-fi/storm scenes. 25 properties — wrapper exposes the most useful subset (start/end points, branching, color, width, speed, random_seed).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          start_x: { type: "number", description: "Start point X 0.0-1.0 (default 0.25)" },
          start_y: { type: "number", description: "Start point Y 0.0-1.0 (default 0.5)" },
          end_x: { type: "number", description: "End point X 0.0-1.0 (default 0.75)" },
          end_y: { type: "number", description: "End point Y 0.0-1.0 (default 0.5)" },
          segments: { type: "number", description: "Main bolt segments (default 7). More = jaggier." },
          amplitude: { type: "number", description: "Main bolt amplitude/zigzag (default 10)" },
          detail_level: { type: "number", description: "Detail level (default 2)" },
          detail_amplitude: { type: "number", description: "Detail amplitude 0-1 (default 0.3)" },
          branching: { type: "number", description: "Branching probability 0-1 (default 0.2)" },
          rebranching: { type: "number", description: "Rebranching probability 0-1 (default 0.1)" },
          branch_angle: { type: "number", description: "Branch angle in degrees (default 20)" },
          branch_seg_length: { type: "number", description: "Branch segment length 0-1 (default 0.5)" },
          branch_segments: { type: "number", description: "Branch segments per branch (default 4)" },
          branch_width: { type: "number", description: "Branch width 0-1 (default 0.7)" },
          speed: { type: "number", description: "Animation speed (default 10)" },
          stability: { type: "number", description: "Stability 0-1 (default 0.3)" },
          fixed_endpoint: { type: "boolean", description: "Fix endpoint position (default true)" },
          width: { type: "number", description: "Bolt width in pixels (default 10)" },
          width_variation: { type: "number", description: "Width variation 0-1 (default 0)" },
          core_width: { type: "number", description: "Core (bright center) width 0-1 (default 0.4)" },
          outside_color: { type: "array", items: { type: "number" }, description: "Outer glow color [R,G,B] 0-255. Default green-blue." },
          inside_color: { type: "array", items: { type: "number" }, description: "Inside (core) color [R,G,B] 0-255. Default white." },
          random_seed: { type: "number", description: "Random seed (default 1)" },
          blending_mode: { type: "number", description: "Blend mode int (default 1=Add)" },
          rerun_at_each_frame: { type: "boolean", description: "Rerun simulation each frame (default false). True = animated lightning." },
        },
        required: ["node_id"],
      },
      handler: async (args: any) => {
        const setLines: string[] = [];
        if (args.start_x !== undefined || args.start_y !== undefined) {
          const sx = args.start_x ?? 0.25;
          const sy = args.start_y ?? 0.5;
          setLines.push(`if (n === "Start point") prop.setValue([${sx}, ${sy}], true);`);
        }
        if (args.end_x !== undefined || args.end_y !== undefined) {
          const ex = args.end_x ?? 0.75;
          const ey = args.end_y ?? 0.5;
          setLines.push(`if (n === "End point") prop.setValue([${ex}, ${ey}], true);`);
        }
        const numericMap: [string, number | undefined][] = [
          ["Segments", args.segments], ["Amplitude", args.amplitude],
          ["Detail Level", args.detail_level], ["Detail Amplitude", args.detail_amplitude],
          ["Branching", args.branching], ["Rebranching", args.rebranching],
          ["Branch Angle", args.branch_angle], ["Branch Seg. Length", args.branch_seg_length],
          ["Branch Segments", args.branch_segments], ["Branch Width", args.branch_width],
          ["Speed", args.speed], ["Stability", args.stability],
          ["Width", args.width], ["Width Variation", args.width_variation], ["Core Width", args.core_width],
          ["Random Seed", args.random_seed], ["Blending Mode", args.blending_mode],
        ];
        for (const [n, v] of numericMap) {
          if (v !== undefined) setLines.push(`if (n === "${n}") prop.setValue(${v}, true);`);
        }
        if (args.fixed_endpoint !== undefined) setLines.push(`if (n === "Fixed Endpoint") prop.setValue(${args.fixed_endpoint ? "true" : "false"}, true);`);
        if (args.rerun_at_each_frame !== undefined) setLines.push(`if (n === "Rerun At Each Frame") prop.setValue(${args.rerun_at_each_frame ? "true" : "false"}, true);`);
        if (args.outside_color && args.outside_color.length >= 3) {
          const [r, g, b] = args.outside_color;
          const a = args.outside_color[3] ?? 255;
          setLines.push(`if (n === "Outside Color") prop.setColorValue(${r}, ${g}, ${b}, ${a});`);
        }
        if (args.inside_color && args.inside_color.length >= 3) {
          const [r, g, b] = args.inside_color;
          const a = args.inside_color[3] ?? 255;
          setLines.push(`if (n === "Inside Color") prop.setColorValue(${r}, ${g}, ${b}, ${a});`);
        }

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Lightning is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Lightning") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Lightning");
            if (!eff || !eff.name) return __error("Lightning effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Lightning") {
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

    apply_vector_motion: {
      description:
        "Apply Vector Motion effect — secondary motion controls (position/scale/rotation/anchor) that stack with the intrinsic Motion. Useful when you want to keyframe two layers of transforms independently — for example, intrinsic Motion drives the camera move, Vector Motion drives a wobble.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          position_x: { type: "number", description: "Position X 0.0-1.0 normalized (default 0.5)" },
          position_y: { type: "number", description: "Position Y 0.0-1.0 normalized (default 0.5)" },
          scale: { type: "number", description: "Uniform scale percent (default 100)" },
          scale_width: { type: "number", description: "Width scale percent when uniform_scale=false (default 100)" },
          uniform_scale: { type: "boolean", description: "Lock scale_width to scale (default true)" },
          rotation: { type: "number", description: "Rotation in degrees (default 0)" },
          anchor_x: { type: "number", description: "Anchor X 0.0-1.0 (default 0.5)" },
          anchor_y: { type: "number", description: "Anchor Y 0.0-1.0 (default 0.5)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        position_x?: number; position_y?: number;
        scale?: number; scale_width?: number; uniform_scale?: boolean;
        rotation?: number;
        anchor_x?: number; anchor_y?: number;
      }) => {
        const setLines: string[] = [];
        if (args.position_x !== undefined || args.position_y !== undefined) {
          const px = args.position_x ?? 0.5;
          const py = args.position_y ?? 0.5;
          setLines.push(`if (n === "Position") prop.setValue([${px}, ${py}], true);`);
        }
        if (args.scale !== undefined) setLines.push(`if (n === "Scale") prop.setValue(${args.scale}, true);`);
        if (args.scale_width !== undefined) setLines.push(`if (n === "Scale Width") prop.setValue(${args.scale_width}, true);`);
        if (args.uniform_scale !== undefined) setLines.push(`if (n === "Uniform Scale") prop.setValue(${args.uniform_scale ? "true" : "false"}, true);`);
        if (args.rotation !== undefined) setLines.push(`if (n === "Rotation") prop.setValue(${args.rotation}, true);`);
        if (args.anchor_x !== undefined || args.anchor_y !== undefined) {
          const ax = args.anchor_x ?? 0.5;
          const ay = args.anchor_y ?? 0.5;
          setLines.push(`if (n === "Anchor Point") prop.setValue([${ax}, ${ay}], true);`);
        }

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Vector Motion is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Vector Motion") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Vector Motion");
            if (!eff || !eff.name) return __error("Vector Motion effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Vector Motion") {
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

    apply_eyedropper_fill: {
      description:
        "Apply Eyedropper Fill effect — fills the entire clip with a color sampled from a single point (or averaged area) of the source. Animate `sample_point` to drive a clip's color from a moving feature in the source.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          sample_x: { type: "number", description: "Sample X 0.0-1.0 (default 0.5)" },
          sample_y: { type: "number", description: "Sample Y 0.0-1.0 (default 0.5)" },
          sample_radius: { type: "number", description: "Sample radius in pixels (default 10). Larger = averages more pixels around point." },
          average_pixel_colors: { type: "number", description: "Averaging mode enum (default 0=Skip Empty/Hidden Pixels)" },
          maintain_original_alpha: { type: "boolean", description: "Preserve source alpha (default false)" },
          blend_with_original: { type: "number", description: "Blend with original 0.0-1.0 (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        sample_x?: number; sample_y?: number;
        sample_radius?: number;
        average_pixel_colors?: number;
        maintain_original_alpha?: boolean;
        blend_with_original?: number;
      }) => {
        const setLines: string[] = [];
        if (args.sample_x !== undefined || args.sample_y !== undefined) {
          const sx = args.sample_x ?? 0.5;
          const sy = args.sample_y ?? 0.5;
          setLines.push(`if (n === "Sample Point") prop.setValue([${sx}, ${sy}], true);`);
        }
        if (args.sample_radius !== undefined) setLines.push(`if (n === "Sample Radius") prop.setValue(${args.sample_radius}, true);`);
        if (args.average_pixel_colors !== undefined) setLines.push(`if (n === "Average Pixel Colors") prop.setValue(${Math.round(args.average_pixel_colors)}, true);`);
        if (args.maintain_original_alpha !== undefined) setLines.push(`if (n === "Maintain Original Alpha") prop.setValue(${args.maintain_original_alpha ? "true" : "false"}, true);`);
        if (args.blend_with_original !== undefined) setLines.push(`if (n === "Blend With Original") prop.setValue(${args.blend_with_original}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Eyedropper Fill is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Eyedropper Fill") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Eyedropper Fill");
            if (!eff || !eff.name) return __error("Eyedropper Fill effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Eyedropper Fill") {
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

    apply_calculations: {
      description:
        "Apply Calculations effect — channel math between input and a second source. Note: 'Second Layer' reference NOT settable from API; second-source numeric/enum/blend params still useful for adjusting an already-set layer.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          input_channel: { type: "number", description: "Input channel enum (default 0=RGBA, 1=RGB, 2=Alpha, 3=Gray, 4=Red/Green/Blue, 5=Hue, 6=Saturation, 7=Lightness)" },
          invert_input: { type: "boolean", description: "Invert input (default false)" },
          second_layer_channel: { type: "number", description: "Second layer channel enum int (default 0)" },
          second_layer_opacity: { type: "number", description: "Second layer opacity 0.0-1.0 normalized (default 0). Note: NOT 0-100 like UI suggests — 50 clamps to 1.0." },
          invert_second_layer: { type: "boolean", description: "Invert second layer (default false)" },
          stretch_second_layer_to_fit: { type: "boolean", description: "Stretch second layer (default true)" },
          blending_mode: { type: "number", description: "Blend mode int (default 0)" },
          preserve_transparency: { type: "boolean", description: "Preserve transparency (default true)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        input_channel?: number; invert_input?: boolean;
        second_layer_channel?: number; second_layer_opacity?: number;
        invert_second_layer?: boolean; stretch_second_layer_to_fit?: boolean;
        blending_mode?: number; preserve_transparency?: boolean;
      }) => {
        const setLines: string[] = [];
        if (args.input_channel !== undefined) setLines.push(`if (n === "Input Channel") prop.setValue(${Math.round(args.input_channel)}, true);`);
        if (args.invert_input !== undefined) setLines.push(`if (n === "Invert Input") prop.setValue(${args.invert_input ? "true" : "false"}, true);`);
        if (args.second_layer_channel !== undefined) setLines.push(`if (n === "Second Layer Channel") prop.setValue(${Math.round(args.second_layer_channel)}, true);`);
        if (args.second_layer_opacity !== undefined) setLines.push(`if (n === "Second Layer Opacity") prop.setValue(${args.second_layer_opacity}, true);`);
        if (args.invert_second_layer !== undefined) setLines.push(`if (n === "Invert Second Layer") prop.setValue(${args.invert_second_layer ? "true" : "false"}, true);`);
        if (args.stretch_second_layer_to_fit !== undefined) setLines.push(`if (n === "Stretch Second Layer to Fit") prop.setValue(${args.stretch_second_layer_to_fit ? "true" : "false"}, true);`);
        if (args.blending_mode !== undefined) setLines.push(`if (n === "Blending Mode") prop.setValue(${Math.round(args.blending_mode)}, true);`);
        if (args.preserve_transparency !== undefined) setLines.push(`if (n === "Preserve Transparency") prop.setValue(${args.preserve_transparency ? "true" : "false"}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Calculations is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Calculations") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Calculations");
            if (!eff || !eff.name) return __error("Calculations effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Calculations") {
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

    apply_alpha_adjust: {
      description:
        "Apply Alpha Adjust effect — controls clip's alpha channel: opacity multiplier, ignore alpha, invert alpha, or output as luma matte (Mask Only). Useful when intrinsic Opacity is keyframed and you need a second alpha layer.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          opacity: { type: "number", description: "Alpha multiplier 0-100 (default 100)" },
          ignore_alpha: { type: "boolean", description: "Ignore source alpha — treat as fully opaque (default false)" },
          invert_alpha: { type: "boolean", description: "Invert alpha channel (default false)" },
          mask_only: { type: "boolean", description: "Output the alpha as a luma-only matte (default false)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        opacity?: number; ignore_alpha?: boolean;
        invert_alpha?: boolean; mask_only?: boolean;
      }) => {
        const setLines: string[] = [];
        if (args.opacity !== undefined) setLines.push(`if (n === "Opacity") prop.setValue(${args.opacity}, true);`);
        if (args.ignore_alpha !== undefined) setLines.push(`if (n === "Ignore Alpha") prop.setValue(${args.ignore_alpha ? "true" : "false"}, true);`);
        if (args.invert_alpha !== undefined) setLines.push(`if (n === "Invert Alpha") prop.setValue(${args.invert_alpha ? "true" : "false"}, true);`);
        if (args.mask_only !== undefined) setLines.push(`if (n === "Mask Only") prop.setValue(${args.mask_only ? "true" : "false"}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Alpha Adjust is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Alpha Adjust") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Alpha Adjust");
            if (!eff || !eff.name) return __error("Alpha Adjust effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Alpha Adjust") {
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

    apply_color_key: {
      description:
        "Apply Color Key (legacy chroma key) — keys out a single solid color with tolerance. For better results use the existing apply_ultra_key. Color Key remains useful for simple solid-color removals.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          key_color: {
            type: "array",
            items: { type: "number" },
            description: "Color to key out [R, G, B] each 0-255 (optional 4th alpha). Default black.",
          },
          color_tolerance: { type: "number", description: "Tolerance 0-255 (default 0). Higher = wider color range keyed out." },
          edge_thin: { type: "number", description: "Edge thinning -5 to 5 (default 0). Negative grows, positive shrinks." },
          edge_feather: { type: "number", description: "Edge feather in pixels (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        key_color?: number[]; color_tolerance?: number;
        edge_thin?: number; edge_feather?: number;
      }) => {
        const setLines: string[] = [];
        if (args.color_tolerance !== undefined) setLines.push(`if (n === "Color Tolerance") prop.setValue(${args.color_tolerance}, true);`);
        if (args.edge_thin !== undefined) setLines.push(`if (n === "Edge Thin") prop.setValue(${args.edge_thin}, true);`);
        if (args.edge_feather !== undefined) setLines.push(`if (n === "Edge Feather") prop.setValue(${args.edge_feather}, true);`);
        if (args.key_color && args.key_color.length >= 3) {
          const [r, g, b] = args.key_color;
          const a = args.key_color[3] ?? 255;
          setLines.push(`if (n === "Key Color") prop.setColorValue(${r}, ${g}, ${b}, ${a});`);
        }

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Color Key is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Color Key") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Color Key");
            if (!eff || !eff.name) return __error("Color Key effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Color Key") {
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

    apply_luma_key: {
      description:
        "Apply Luma Key (legacy luminance key) — keys out pixels based on brightness. Threshold sets the start of the key range, Cutoff softens the falloff. Useful for keying smoke/light effects against dark backgrounds.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          threshold: { type: "number", description: "Luminance threshold 0-100 (default 100)" },
          cutoff: { type: "number", description: "Cutoff 0-100 (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; threshold?: number; cutoff?: number }) => {
        const setLines: string[] = [];
        if (args.threshold !== undefined) setLines.push(`if (n === "Threshold") prop.setValue(${args.threshold}, true);`);
        if (args.cutoff !== undefined) setLines.push(`if (n === "Cutoff") prop.setValue(${args.cutoff}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Luma Key is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Luma Key") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Luma Key");
            if (!eff || !eff.name) return __error("Luma Key effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Luma Key") {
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

    apply_non_red_key: {
      description:
        "Apply Non Red Key (legacy chroma key) — early Adobe keyer optimized for blue/green screens by treating non-red channels. Use apply_ultra_key for modern workflows; this is for legacy project compatibility.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          threshold: { type: "number", description: "Threshold 0-100 (default 100)" },
          cutoff: { type: "number", description: "Cutoff 0-100 (default 0)" },
          defringing: { type: "number", description: "Defringing enum int (default 0=None)" },
          smoothing: { type: "number", description: "Smoothing enum int (default 0=None)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        threshold?: number; cutoff?: number;
        defringing?: number; smoothing?: number;
      }) => {
        const setLines: string[] = [];
        if (args.threshold !== undefined) setLines.push(`if (n === "Threshold") prop.setValue(${args.threshold}, true);`);
        if (args.cutoff !== undefined) setLines.push(`if (n === "Cutoff") prop.setValue(${args.cutoff}, true);`);
        if (args.defringing !== undefined) setLines.push(`if (n === "Defringing") prop.setValue(${Math.round(args.defringing)}, true);`);
        if (args.smoothing !== undefined) setLines.push(`if (n === "Smoothing") prop.setValue(${Math.round(args.smoothing)}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Non Red Key is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Non Red Key") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Non Red Key");
            if (!eff || !eff.name) return __error("Non Red Key effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Non Red Key") {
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

    apply_circle: {
      description:
        "Apply Circle effect — generates a circle shape overlay. Useful for vignettes, masks, lower-thirds backgrounds. Note: 'Feather Inner Edge' has duplicate names — wrapper sets only first occurrence (the actual feather slider).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          center_x: { type: "number", description: "Center X 0.0-1.0 (default 0.5)" },
          center_y: { type: "number", description: "Center Y 0.0-1.0 (default 0.5)" },
          radius: { type: "number", description: "Circle radius in pixels (default 75)" },
          edge: { type: "number", description: "Edge mode enum (default 0). Affects how Contextual Slider is interpreted." },
          contextual_slider: { type: "number", description: "Edge thickness/inner radius (default 10). Meaning depends on edge enum." },
          feather_outer_edge: { type: "number", description: "Outer edge feather in pixels (default 0)" },
          feather_inner_edge: { type: "number", description: "Inner edge feather in pixels (default 0)" },
          invert_circle: { type: "boolean", description: "Invert: solid outside, empty inside (default false)" },
          color: { type: "array", items: { type: "number" }, description: "Circle color [R,G,B] 0-255 (optional 4th alpha). Default white." },
          opacity: { type: "number", description: "Opacity 0-100 (default 100)" },
          blending_mode: { type: "number", description: "Blend mode int (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        center_x?: number; center_y?: number;
        radius?: number; edge?: number; contextual_slider?: number;
        feather_outer_edge?: number; feather_inner_edge?: number;
        invert_circle?: boolean;
        color?: number[]; opacity?: number; blending_mode?: number;
      }) => {
        const setLines: string[] = [];
        if (args.center_x !== undefined || args.center_y !== undefined) {
          const cx = args.center_x ?? 0.5;
          const cy = args.center_y ?? 0.5;
          setLines.push(`if (n === "Center") prop.setValue([${cx}, ${cy}], true);`);
        }
        if (args.radius !== undefined) setLines.push(`if (n === "Radius") prop.setValue(${args.radius}, true);`);
        if (args.edge !== undefined) setLines.push(`if (n === "Edge") prop.setValue(${Math.round(args.edge)}, true);`);
        if (args.contextual_slider !== undefined) setLines.push(`if (n === "Contextual Slider") prop.setValue(${args.contextual_slider}, true);`);
        if (args.feather_outer_edge !== undefined) setLines.push(`if (n === "Feather Outer Edge") prop.setValue(${args.feather_outer_edge}, true);`);
        if (args.feather_inner_edge !== undefined) setLines.push(`if (n === "Feather Inner Edge" && !innerSeen) { prop.setValue(${args.feather_inner_edge}, true); innerSeen = true; }`);
        if (args.invert_circle !== undefined) setLines.push(`if (n === "Invert Circle") prop.setValue(${args.invert_circle ? "true" : "false"}, true);`);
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
          if (result.trackType !== "video") return __error("Circle is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Circle") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Circle");
            if (!eff || !eff.name) return __error("Circle effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Circle") {
              var innerSeen = false;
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

    apply_ellipse: {
      description:
        "Apply Ellipse effect — generates an outlined ellipse. Configurable inside/outside colors and softness. Useful for highlights, vignettes, target reticles.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          center_x: { type: "number", description: "Center X 0.0-1.0 (default 0.5)" },
          center_y: { type: "number", description: "Center Y 0.0-1.0 (default 0.5)" },
          width: { type: "number", description: "Ellipse width in pixels (default 50)" },
          height: { type: "number", description: "Ellipse height in pixels (default 50)" },
          thickness: { type: "number", description: "Outline thickness in pixels (default 8)" },
          softness: { type: "number", description: "Edge softness 0-1 (default 0.5)" },
          inside_color: { type: "array", items: { type: "number" }, description: "Inside color [R,G,B] 0-255" },
          outside_color: { type: "array", items: { type: "number" }, description: "Outside color [R,G,B] 0-255" },
          composite_on_original: { type: "boolean", description: "Composite over the source layer instead of replacing (default false)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        center_x?: number; center_y?: number;
        width?: number; height?: number; thickness?: number; softness?: number;
        inside_color?: number[]; outside_color?: number[];
        composite_on_original?: boolean;
      }) => {
        const setLines: string[] = [];
        if (args.center_x !== undefined || args.center_y !== undefined) {
          const cx = args.center_x ?? 0.5;
          const cy = args.center_y ?? 0.5;
          setLines.push(`if (n === "Center") prop.setValue([${cx}, ${cy}], true);`);
        }
        if (args.width !== undefined) setLines.push(`if (n === "Width") prop.setValue(${args.width}, true);`);
        if (args.height !== undefined) setLines.push(`if (n === "Height") prop.setValue(${args.height}, true);`);
        if (args.thickness !== undefined) setLines.push(`if (n === "Thickness") prop.setValue(${args.thickness}, true);`);
        if (args.softness !== undefined) setLines.push(`if (n === "Softness") prop.setValue(${args.softness}, true);`);
        if (args.composite_on_original !== undefined) setLines.push(`if (n === "Composite On Original") prop.setValue(${args.composite_on_original ? "true" : "false"}, true);`);
        if (args.inside_color && args.inside_color.length >= 3) {
          const [r, g, b] = args.inside_color;
          const a = args.inside_color[3] ?? 255;
          setLines.push(`if (n === "Inside Color") prop.setColorValue(${r}, ${g}, ${b}, ${a});`);
        }
        if (args.outside_color && args.outside_color.length >= 3) {
          const [r, g, b] = args.outside_color;
          const a = args.outside_color[3] ?? 255;
          setLines.push(`if (n === "Outside Color") prop.setColorValue(${r}, ${g}, ${b}, ${a});`);
        }

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Ellipse is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Ellipse") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Ellipse");
            if (!eff || !eff.name) return __error("Ellipse effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Ellipse") {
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

    apply_venetian_blinds: {
      description:
        "Apply Venetian Blinds effect — louvre-style wipe revealing transparency in horizontal/vertical bands. Acts on a single clip; animate `transition_completion` for the actual blinds-opening motion.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          transition_completion: { type: "number", description: "Wipe progress 0-100 (default 0)" },
          direction: { type: "number", description: "Blinds direction in degrees (default 0 = horizontal slats)" },
          width: { type: "number", description: "Slat width in pixels (default 20)" },
          feather: { type: "number", description: "Edge softness (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        transition_completion?: number; direction?: number; width?: number; feather?: number;
      }) => {
        const setLines: string[] = [];
        if (args.transition_completion !== undefined) setLines.push(`if (n === "Transition Completion") prop.setValue(${args.transition_completion}, true);`);
        if (args.direction !== undefined) setLines.push(`if (n === "Direction") prop.setValue(${args.direction}, true);`);
        if (args.width !== undefined) setLines.push(`if (n === "Width") prop.setValue(${args.width}, true);`);
        if (args.feather !== undefined) setLines.push(`if (n === "Feather") prop.setValue(${args.feather}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Venetian Blinds is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Venetian Blinds") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Venetian Blinds");
            if (!eff || !eff.name) return __error("Venetian Blinds effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Venetian Blinds") {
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

    apply_block_dissolve: {
      description:
        "Apply Block Dissolve effect — randomized block-style dissolve to transparency. Acts on a single clip; animate `transition_completion`.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          transition_completion: { type: "number", description: "Dissolve progress 0-100 (default 0)" },
          block_width: { type: "number", description: "Block width in pixels (default 1)" },
          block_height: { type: "number", description: "Block height in pixels (default 1)" },
          feather: { type: "number", description: "Edge softness (default 0)" },
          soft_edges: { type: "boolean", description: "Soft Edges (Best Quality) — default true. Slower but smoother." },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        transition_completion?: number; block_width?: number; block_height?: number;
        feather?: number; soft_edges?: boolean;
      }) => {
        const setLines: string[] = [];
        if (args.transition_completion !== undefined) setLines.push(`if (n === "Transition Completion") prop.setValue(${args.transition_completion}, true);`);
        if (args.block_width !== undefined) setLines.push(`if (n === "Block Width") prop.setValue(${args.block_width}, true);`);
        if (args.block_height !== undefined) setLines.push(`if (n === "Block Height") prop.setValue(${args.block_height}, true);`);
        if (args.feather !== undefined) setLines.push(`if (n === "Feather") prop.setValue(${args.feather}, true);`);
        if (args.soft_edges !== undefined) setLines.push(`if (n === "Soft Edges (Best Quality)") prop.setValue(${args.soft_edges ? "true" : "false"}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Block Dissolve is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Block Dissolve") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Block Dissolve");
            if (!eff || !eff.name) return __error("Block Dissolve effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Block Dissolve") {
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

    apply_convolution_kernel: {
      description:
        "Apply Convolution Kernel effect — custom 3x3 matrix filter (sharpen, edge-detect, blur, emboss kernels). M11-M33 form the 3x3 kernel; output = (sum of kernel*neighbors + Offset) / Scale.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          m11: { type: "number", description: "Top-left kernel coefficient (default 0)" },
          m12: { type: "number", description: "Top-center (default 1)" },
          m13: { type: "number", description: "Top-right (default 0)" },
          m21: { type: "number", description: "Mid-left (default 1)" },
          m22: { type: "number", description: "Center (default 2)" },
          m23: { type: "number", description: "Mid-right (default 1)" },
          m31: { type: "number", description: "Bottom-left (default 0)" },
          m32: { type: "number", description: "Bottom-center (default 1)" },
          m33: { type: "number", description: "Bottom-right (default 0)" },
          offset: { type: "number", description: "Bias added to result before scaling (default 0)" },
          scale: { type: "number", description: "Divisor for normalization (default 6 = sum of default kernel)" },
          process_alpha: { type: "boolean", description: "Apply kernel to alpha channel (default true)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        m11?: number; m12?: number; m13?: number;
        m21?: number; m22?: number; m23?: number;
        m31?: number; m32?: number; m33?: number;
        offset?: number; scale?: number; process_alpha?: boolean;
      }) => {
        const setLines: string[] = [];
        const matrix: [string, number | undefined][] = [
          ["M11", args.m11], ["M12", args.m12], ["M13", args.m13],
          ["M21", args.m21], ["M22", args.m22], ["M23", args.m23],
          ["M31", args.m31], ["M32", args.m32], ["M33", args.m33],
        ];
        for (const [label, val] of matrix) {
          if (val !== undefined) setLines.push(`if (n === "${label}") prop.setValue(${val}, true);`);
        }
        if (args.offset !== undefined) setLines.push(`if (n === "Offset") prop.setValue(${args.offset}, true);`);
        if (args.scale !== undefined) setLines.push(`if (n === "Scale") prop.setValue(${args.scale}, true);`);
        if (args.process_alpha !== undefined) setLines.push(`if (n === "Process Alpha") prop.setValue(${args.process_alpha ? "true" : "false"}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Convolution Kernel is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Convolution Kernel") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Convolution Kernel");
            if (!eff || !eff.name) return __error("Convolution Kernel effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Convolution Kernel") {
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

    apply_compound_arithmetic: {
      description:
        "Apply Compound Arithmetic effect — combines clip with another layer per-channel using arithmetic operator. Note: 'Second Source Layer' selects external layer reference — NOT settable from API in 25.4. Other params still useful.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          operator: { type: "number", description: "Arithmetic operator enum int (default 0). Common: 0=Add, 1=Subtract, 2=Multiply, 3=Divide, 4=Max, 5=Min." },
          operate_on_channels: { type: "number", description: "Channel selection enum int (default 0=RGBA). E.g. 1=ARGB, 2=R only, 3=G only, 4=B only." },
          overflow_behavior: { type: "number", description: "Overflow handling enum int (default 0=Clip)" },
          stretch_second_source_to_fit: { type: "boolean", description: "Stretch second source to layer bounds (default true)" },
          blend_with_original: { type: "number", description: "Blend with original 0.0-1.0 (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        operator?: number; operate_on_channels?: number; overflow_behavior?: number;
        stretch_second_source_to_fit?: boolean; blend_with_original?: number;
      }) => {
        const setLines: string[] = [];
        if (args.operator !== undefined) setLines.push(`if (n === "Operator") prop.setValue(${Math.round(args.operator)}, true);`);
        if (args.operate_on_channels !== undefined) setLines.push(`if (n === "Operate on Channels") prop.setValue(${Math.round(args.operate_on_channels)}, true);`);
        if (args.overflow_behavior !== undefined) setLines.push(`if (n === "Overflow Behavior") prop.setValue(${Math.round(args.overflow_behavior)}, true);`);
        if (args.stretch_second_source_to_fit !== undefined) setLines.push(`if (n === "Stretch Second Source to Fit") prop.setValue(${args.stretch_second_source_to_fit ? "true" : "false"}, true);`);
        if (args.blend_with_original !== undefined) setLines.push(`if (n === "Blend With Original") prop.setValue(${args.blend_with_original}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Compound Arithmetic is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Compound Arithmetic") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Compound Arithmetic");
            if (!eff || !eff.name) return __error("Compound Arithmetic effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Compound Arithmetic") {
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

    apply_pixel_motion_blur: {
      description:
        "Apply Pixel Motion Blur effect — analyzes inter-frame pixel motion to add natural-looking motion blur in post. Better than synthesizing blur via animation; doesn't require keyframes.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          shutter_control: { type: "number", description: "0=Auto (default), 1=Manual" },
          shutter_angle: { type: "number", description: "Virtual shutter angle in degrees (default 180 = standard cinematic)" },
          shutter_samples: { type: "number", description: "Sample count (default 5). Higher = smoother but slower." },
          vector_detail: { type: "number", description: "Motion-vector detail percent (default 20). Higher = more accurate vectors but slower." },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        shutter_control?: number; shutter_angle?: number;
        shutter_samples?: number; vector_detail?: number;
      }) => {
        const setLines: string[] = [];
        if (args.shutter_control !== undefined) setLines.push(`if (n === "Shutter Control") prop.setValue(${Math.round(args.shutter_control)}, true);`);
        if (args.shutter_angle !== undefined) setLines.push(`if (n === "Shutter Angle") prop.setValue(${args.shutter_angle}, true);`);
        if (args.shutter_samples !== undefined) setLines.push(`if (n === "Shutter Samples") prop.setValue(${Math.round(args.shutter_samples)}, true);`);
        if (args.vector_detail !== undefined) setLines.push(`if (n === "Vector Detail") prop.setValue(${args.vector_detail}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Pixel Motion Blur is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Pixel Motion Blur") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Pixel Motion Blur");
            if (!eff || !eff.name) return __error("Pixel Motion Blur effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Pixel Motion Blur") {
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

    apply_ramp: {
      description:
        "Apply Ramp effect — generates a linear or radial gradient from start_color to end_color. Useful for masks, sky replacement, color overlay sources.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          start_x: { type: "number", description: "Start X 0.0-1.0 normalized (default 0.5)" },
          start_y: { type: "number", description: "Start Y 0.0-1.0 normalized (default 0.0 = top)" },
          start_color: { type: "array", items: { type: "number" }, description: "Start color [R,G,B] 0-255 (optional 4th alpha). Default black." },
          end_x: { type: "number", description: "End X 0.0-1.0 normalized (default 0.5)" },
          end_y: { type: "number", description: "End Y 0.0-1.0 normalized (default 1.0 = bottom)" },
          end_color: { type: "array", items: { type: "number" }, description: "End color [R,G,B] 0-255 (optional 4th alpha). Default white." },
          ramp_shape: { type: "number", description: "0=Linear (default), 1=Radial" },
          ramp_scatter: { type: "number", description: "Dithering 0-100 (default 0)" },
          blend_with_original: { type: "number", description: "Blend with original 0.0-1.0 (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        start_x?: number; start_y?: number; start_color?: number[];
        end_x?: number; end_y?: number; end_color?: number[];
        ramp_shape?: number; ramp_scatter?: number; blend_with_original?: number;
      }) => {
        const setLines: string[] = [];
        if (args.start_x !== undefined || args.start_y !== undefined) {
          const sx = args.start_x ?? 0.5;
          const sy = args.start_y ?? 0;
          setLines.push(`if (n === "Start of Ramp") prop.setValue([${sx}, ${sy}], true);`);
        }
        if (args.end_x !== undefined || args.end_y !== undefined) {
          const ex = args.end_x ?? 0.5;
          const ey = args.end_y ?? 1;
          setLines.push(`if (n === "End of Ramp") prop.setValue([${ex}, ${ey}], true);`);
        }
        if (args.start_color && args.start_color.length >= 3) {
          const [r, g, b] = args.start_color;
          const a = args.start_color[3] ?? 255;
          setLines.push(`if (n === "Start Color") prop.setColorValue(${r}, ${g}, ${b}, ${a});`);
        }
        if (args.end_color && args.end_color.length >= 3) {
          const [r, g, b] = args.end_color;
          const a = args.end_color[3] ?? 255;
          setLines.push(`if (n === "End Color") prop.setColorValue(${r}, ${g}, ${b}, ${a});`);
        }
        if (args.ramp_shape !== undefined) setLines.push(`if (n === "Ramp Shape") prop.setValue(${Math.round(args.ramp_shape)}, true);`);
        if (args.ramp_scatter !== undefined) setLines.push(`if (n === "Ramp Scatter") prop.setValue(${args.ramp_scatter}, true);`);
        if (args.blend_with_original !== undefined) setLines.push(`if (n === "Blend With Original") prop.setValue(${args.blend_with_original}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Ramp is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Ramp") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Ramp");
            if (!eff || !eff.name) return __error("Ramp effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Ramp") {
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

    apply_grid: {
      description:
        "Apply Grid effect — overlay a grid pattern. Useful for layout guides, technical references, or stylistic looks. Width/Height require size_from=2 (Width & Height Sliders); ignored when size_from=0 (Corner Point).",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          anchor_x: { type: "number", description: "Grid anchor X 0.0-1.0 (default 0.5)" },
          anchor_y: { type: "number", description: "Grid anchor Y 0.0-1.0 (default 0.5)" },
          size_from: { type: "number", description: "0=Corner Point (default), 1=Width Slider, 2=Width & Height Sliders" },
          width: { type: "number", description: "Cell width in pixels (default 32). Used when size_from is 1 or 2." },
          height: { type: "number", description: "Cell height in pixels (default 24). Used when size_from is 2." },
          border: { type: "number", description: "Border thickness in pixels (default 5)" },
          invert_grid: { type: "boolean", description: "Invert: filled cells (default false)" },
          color: { type: "array", items: { type: "number" }, description: "Grid color [R,G,B] 0-255 (optional 4th alpha). Default white." },
          opacity: { type: "number", description: "Grid opacity 0-100 (default 100)" },
          blending_mode: { type: "number", description: "Blend mode int (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        anchor_x?: number; anchor_y?: number; size_from?: number;
        width?: number; height?: number; border?: number;
        invert_grid?: boolean; color?: number[]; opacity?: number; blending_mode?: number;
      }) => {
        const setLines: string[] = [];
        if (args.anchor_x !== undefined || args.anchor_y !== undefined) {
          const ax = args.anchor_x ?? 0.5;
          const ay = args.anchor_y ?? 0.5;
          setLines.push(`if (n === "Anchor") prop.setValue([${ax}, ${ay}], true);`);
        }
        if (args.size_from !== undefined) setLines.push(`if (n === "Size From") prop.setValue(${Math.round(args.size_from)}, true);`);
        if (args.width !== undefined) setLines.push(`if (n === "Width" && !widthSeen) { prop.setValue(${args.width}, true); widthSeen = true; }`);
        if (args.height !== undefined) setLines.push(`if (n === "Height" && !heightSeen) { prop.setValue(${args.height}, true); heightSeen = true; }`);
        if (args.border !== undefined) setLines.push(`if (n === "Border") prop.setValue(${args.border}, true);`);
        if (args.invert_grid !== undefined) setLines.push(`if (n === "Invert Grid") prop.setValue(${args.invert_grid ? "true" : "false"}, true);`);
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
          if (result.trackType !== "video") return __error("Grid is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Grid") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Grid");
            if (!eff || !eff.name) return __error("Grid effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Grid") {
              var widthSeen = false;
              var heightSeen = false;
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

    apply_checkerboard: {
      description:
        "Apply Checkerboard effect — overlay a checker pattern. Useful for transparent-area indicators, technical references, or stylistic backgrounds.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          anchor_x: { type: "number", description: "Anchor X 0.0-1.0 (default 0.5)" },
          anchor_y: { type: "number", description: "Anchor Y 0.0-1.0 (default 0.5)" },
          size_from: { type: "number", description: "0=Corner Point, 1=Width Slider (default), 2=Width & Height Sliders" },
          width: { type: "number", description: "Cell width in pixels (default 16). Used when size_from is 1 or 2." },
          height: { type: "number", description: "Cell height in pixels (default 8). Used when size_from is 2." },
          color: { type: "array", items: { type: "number" }, description: "Square color [R,G,B,A] 0-255. Default white." },
          opacity: { type: "number", description: "Opacity 0-100 (default 100)" },
          blending_mode: { type: "number", description: "Blend mode int (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        anchor_x?: number; anchor_y?: number; size_from?: number;
        width?: number; height?: number;
        color?: number[]; opacity?: number; blending_mode?: number;
      }) => {
        const setLines: string[] = [];
        if (args.anchor_x !== undefined || args.anchor_y !== undefined) {
          const ax = args.anchor_x ?? 0.5;
          const ay = args.anchor_y ?? 0.5;
          setLines.push(`if (n === "Anchor") prop.setValue([${ax}, ${ay}], true);`);
        }
        if (args.size_from !== undefined) setLines.push(`if (n === "Size From") prop.setValue(${Math.round(args.size_from)}, true);`);
        if (args.width !== undefined) setLines.push(`if (n === "Width" && !widthSeen) { prop.setValue(${args.width}, true); widthSeen = true; }`);
        if (args.height !== undefined) setLines.push(`if (n === "Height" && !heightSeen) { prop.setValue(${args.height}, true); heightSeen = true; }`);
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
          if (result.trackType !== "video") return __error("Checkerboard is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Checkerboard") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Checkerboard");
            if (!eff || !eff.name) return __error("Checkerboard effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Checkerboard") {
              var widthSeen = false;
              var heightSeen = false;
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

    apply_4color_gradient: {
      description:
        "Apply 4-Color Gradient effect — blend 4 colors anchored at 4 points. Default points are corners; great for color washes, mood overlays, or stylized backgrounds.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          point1_x: { type: "number", description: "Point 1 X 0.0-1.0 (default 0.1)" },
          point1_y: { type: "number", description: "Point 1 Y 0.0-1.0 (default 0.1)" },
          color1: { type: "array", items: { type: "number" }, description: "Color 1 [R,G,B,A] 0-255" },
          point2_x: { type: "number", description: "Point 2 X (default 0.9)" },
          point2_y: { type: "number", description: "Point 2 Y (default 0.1)" },
          color2: { type: "array", items: { type: "number" }, description: "Color 2 [R,G,B,A]" },
          point3_x: { type: "number", description: "Point 3 X (default 0.1)" },
          point3_y: { type: "number", description: "Point 3 Y (default 0.9)" },
          color3: { type: "array", items: { type: "number" }, description: "Color 3 [R,G,B,A]" },
          point4_x: { type: "number", description: "Point 4 X (default 0.9)" },
          point4_y: { type: "number", description: "Point 4 Y (default 0.9)" },
          color4: { type: "array", items: { type: "number" }, description: "Color 4 [R,G,B,A]" },
          blend: { type: "number", description: "Blend amount 0-100 (default 100)" },
          jitter: { type: "number", description: "Jitter 0-100 (default 0)" },
          opacity: { type: "number", description: "Opacity 0-100 (default 100)" },
          blending_mode: { type: "number", description: "Blend mode int (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        point1_x?: number; point1_y?: number; color1?: number[];
        point2_x?: number; point2_y?: number; color2?: number[];
        point3_x?: number; point3_y?: number; color3?: number[];
        point4_x?: number; point4_y?: number; color4?: number[];
        blend?: number; jitter?: number; opacity?: number; blending_mode?: number;
      }) => {
        const setLines: string[] = [];
        const pts: [string, number | undefined, number | undefined, number, number][] = [
          ["Point 1", args.point1_x, args.point1_y, 0.1, 0.1],
          ["Point 2", args.point2_x, args.point2_y, 0.9, 0.1],
          ["Point 3", args.point3_x, args.point3_y, 0.1, 0.9],
          ["Point 4", args.point4_x, args.point4_y, 0.9, 0.9],
        ];
        for (const [label, x, y, dx, dy] of pts) {
          if (x !== undefined || y !== undefined) {
            const px = x ?? dx;
            const py = y ?? dy;
            setLines.push(`if (n === "${label}") prop.setValue([${px}, ${py}], true);`);
          }
        }
        const cols: [string, number[] | undefined][] = [
          ["Color 1", args.color1],
          ["Color 2", args.color2],
          ["Color 3", args.color3],
        ];
        for (const [label, c] of cols) {
          if (c && c.length >= 3) {
            const [r, g, b] = c;
            const a = c[3] ?? 255;
            setLines.push(`if (n === "${label}") prop.setColorValue(${r}, ${g}, ${b}, ${a});`);
          }
        }
        // Color 4 has a duplicate — guard with flag
        if (args.color4 && args.color4.length >= 3) {
          const [r, g, b] = args.color4;
          const a = args.color4[3] ?? 255;
          setLines.push(`if (n === "Color 4" && !color4Seen) { prop.setColorValue(${r}, ${g}, ${b}, ${a}); color4Seen = true; }`);
        }
        if (args.blend !== undefined) setLines.push(`if (n === "Blend") prop.setValue(${args.blend}, true);`);
        if (args.jitter !== undefined) setLines.push(`if (n === "Jitter") prop.setValue(${args.jitter}, true);`);
        if (args.opacity !== undefined) setLines.push(`if (n === "Opacity") prop.setValue(${args.opacity}, true);`);
        if (args.blending_mode !== undefined) setLines.push(`if (n === "Blending Mode") prop.setValue(${Math.round(args.blending_mode)}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("4-Color Gradient is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "4-Color Gradient") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("4-Color Gradient");
            if (!eff || !eff.name) return __error("4-Color Gradient effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "4-Color Gradient") {
              var color4Seen = false;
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

    apply_cell_pattern: {
      description:
        "Apply Cell Pattern effect — procedural cell/voronoi noise generator. Use for organic textures, water caustics, animated backgrounds. 'Cells Vertical' has a duplicate property name — only first match is set.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          cell_pattern: { type: "number", description: "Pattern type enum int 0-11 (default 0=Bubbles). Try 1-11 for crystals/plates/static plates etc." },
          invert: { type: "boolean", description: "Invert pattern (default false)" },
          contextual_slider: { type: "number", description: "Contextual slider 0-100 (default 100). Meaning depends on cell_pattern." },
          disperse: { type: "number", description: "Disperse 0-1 (default 1)" },
          size: { type: "number", description: "Cell size in pixels (default 60)" },
          offset_x: { type: "number", description: "Offset X 0.0-1.0 (default 0.5)" },
          offset_y: { type: "number", description: "Offset Y 0.0-1.0 (default 0.5)" },
          enable_tiling: { type: "boolean", description: "Enable tiling (default false)" },
          cells_horizontal: { type: "number", description: "Horizontal tile count (default 4). Used when enable_tiling=true." },
          cells_vertical: { type: "number", description: "Vertical tile count (default 4). Used when enable_tiling=true." },
          evolution: { type: "number", description: "Evolution angle in degrees (default 0). Animate to evolve pattern." },
          random_seed: { type: "number", description: "Random seed (default 0)" },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        cell_pattern?: number; invert?: boolean; contextual_slider?: number;
        disperse?: number; size?: number;
        offset_x?: number; offset_y?: number;
        enable_tiling?: boolean; cells_horizontal?: number; cells_vertical?: number;
        evolution?: number; random_seed?: number;
      }) => {
        const setLines: string[] = [];
        if (args.cell_pattern !== undefined) setLines.push(`if (n === "Cell Pattern") prop.setValue(${Math.round(args.cell_pattern)}, true);`);
        if (args.invert !== undefined) setLines.push(`if (n === "Invert") prop.setValue(${args.invert ? "true" : "false"}, true);`);
        if (args.contextual_slider !== undefined) setLines.push(`if (n === "Contextual Slider") prop.setValue(${args.contextual_slider}, true);`);
        if (args.disperse !== undefined) setLines.push(`if (n === "Disperse") prop.setValue(${args.disperse}, true);`);
        if (args.size !== undefined) setLines.push(`if (n === "Size") prop.setValue(${args.size}, true);`);
        if (args.offset_x !== undefined || args.offset_y !== undefined) {
          const ox = args.offset_x ?? 0.5;
          const oy = args.offset_y ?? 0.5;
          setLines.push(`if (n === "Offset") prop.setValue([${ox}, ${oy}], true);`);
        }
        if (args.enable_tiling !== undefined) setLines.push(`if (n === "Enable Tiling") prop.setValue(${args.enable_tiling ? "true" : "false"}, true);`);
        if (args.cells_horizontal !== undefined) setLines.push(`if (n === "Cells Horizontal") prop.setValue(${args.cells_horizontal}, true);`);
        if (args.cells_vertical !== undefined) setLines.push(`if (n === "Cells Vertical" && !cellsVerticalSeen) { prop.setValue(${args.cells_vertical}, true); cellsVerticalSeen = true; }`);
        if (args.evolution !== undefined) setLines.push(`if (n === "Evolution") prop.setValue(${args.evolution}, true);`);
        if (args.random_seed !== undefined) setLines.push(`if (n === "Random Seed") prop.setValue(${args.random_seed}, true);`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          if (result.trackType !== "video") return __error("Cell Pattern is video-only");

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var clip = result.clip;
          var already = false;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Cell Pattern") { already = true; break; }
          }
          if (!already) {
            var eff = qe.project.getVideoEffectByName("Cell Pattern");
            if (!eff || !eff.name) return __error("Cell Pattern effect not found");
            qeClip.addVideoEffect(eff);
          }

          for (var j = 0; j < clip.components.numItems; j++) {
            var comp = clip.components[j];
            if (comp.displayName === "Cell Pattern") {
              var cellsVerticalSeen = false;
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
