import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

// ─────────────────────────────────────────────────────────────────────────────
// Animation Composer-style presets for Premiere Pro clips
// All times are clip-local (0 = clip in-point).
// Presets that touch multiple components (combo) call __kf() on each prop.
// ─────────────────────────────────────────────────────────────────────────────

const ALL_PRESETS = [
  // ── Position ──────────────────────────────────────────────────────────────
  "ease_position_x",       // Ease Position X  (slide on X, ease in/out)
  "ease_position_y",       // Ease Position Y  (slide on Y, ease in/out)
  "overshoot_position_x",  // Overshoot Position X  (spring on X)
  "overshoot_position_y",  // Overshoot Position Y  (spring on Y)
  "bounce_position_x",     // Bounce Position X  (multi-oscillation elastic spring on X)
  "bounce_position_y",     // Bounce Position Y  (multi-oscillation elastic spring on Y)

  // ── Fade ──────────────────────────────────────────────────────────────────
  "ease_fade",             // Opacity 0→100 (or 100→0) with ease
  "ease_fade_slow",        // Same but 0.9s default
  "fade_blink",            // Rapid strobe-like fade in

  // ── Scale ─────────────────────────────────────────────────────────────────
  "ease_scale",            // Scale 0→100 with ease
  "bounce_scale",          // Scale with overshoot spring
  "elastic_scale",         // Scale with multi-oscillation elasticity
  "zoom_in",               // Scale 80→100 (subtle push-in)
  "zoom_out",              // Scale 100→120 (subtle push-out / zoom-out)

  // ── Rotation ──────────────────────────────────────────────────────────────
  "ease_rotate_in",        // Rotation -15°→0° (CCW tilt into rest) with ease
  "ease_rotate_out",       // Rotation 0°→-15° with ease
  "ease_rotate_cw",        // +offset_degrees → 0°  (clockwise ease in)
  "ease_rotate_ccw",       // -offset_degrees → 0°  (counter-clockwise ease in)
  "overshoot_rotate_cw",   // CW overshoot spring (past 0° then settle)
  "overshoot_rotate_ccw",  // CCW overshoot spring
  "bounce_rotate",         // Rotation overshoot settle (original)
  "bounce_rotate_cw",      // CW multi-oscillation elastic rotation
  "bounce_rotate_ccw",     // CCW multi-oscillation elastic rotation
  "spin_in",               // 360° clockwise spin → rest
  "spin_out",              // Rest → 360° clockwise spin
  "spin_ccw_in",           // 360° counter-clockwise spin → rest
  "spin_ccw_out",          // Rest → 360° counter-clockwise spin

  // ── Combo (Position + Fade) ───────────────────────────────────────────────
  "fade_up",               // Fade + slide up   (dy offset down → 0 + opacity 0→100)
  "fade_down",             // Fade + slide down (dy offset up  → 0 + opacity 0→100)
  "fade_left",             // Fade + slide from right → origin + opacity 0→100
  "fade_right",            // Fade + slide from left  → origin + opacity 0→100
  "zoom_fade_in",          // Scale 0→100 + Fade 0→100
  "zoom_fade_out",         // Scale 100→120 + Fade 100→0

  // ── Shake / Glitch ────────────────────────────────────────────────────────
  "shake_x",               // Rapid horizontal position oscillation
  "shake_y",               // Rapid vertical position oscillation
  "glitch_position",       // Irregular jitter (glitch transition feel)
] as const;

type Preset = (typeof ALL_PRESETS)[number];

export function getAnimationPresetTools(bridgeOptions: BridgeOptions) {
  return {
    apply_animation_preset: {
      description:
        "Apply an Animation Composer-style animation preset to a clip via keyframes on Motion / Opacity components. " +
        "No Mister Horse license required — pure Premiere DOM keyframe approach. " +
        "Presets mirror Animation Composer categories: Position (ease/overshoot/bounce), " +
        "Fade (ease/slow/blink), Scale (ease/bounce/elastic/zoom), " +
        "Rotation (ease/spin/bounce), Combo (fade_up/down/left/right, zoom_fade), " +
        "Shake/Glitch (shake_x/y, glitch_position). " +
        "All times are clip-local (0 = clip in-point). " +
        "direction='in' = animate INTO rest; direction='out' = animate AWAY from rest.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip to animate",
          },
          preset: {
            type: "string",
            enum: ALL_PRESETS as unknown as string[],
            description: "Animation preset name",
          },
          duration_seconds: {
            type: "number",
            description:
              "Duration of the animation in seconds. Each preset has its own default if omitted.",
          },
          offset_pixels: {
            type: "number",
            description:
              "Pixel offset for position presets. Default: 200. Also used as shake amplitude.",
          },
          offset_degrees: {
            type: "number",
            description:
              "Degree offset for rotation presets (ease_rotate_in/out, bounce_rotate). Default: 15.",
          },
          direction: {
            type: "string",
            enum: ["in", "out"],
            description:
              "'in' = animate into rest position (default). 'out' = animate away from rest.",
          },
          start_time_seconds: {
            type: "number",
            description:
              "Clip-local start time in seconds. Default: 0. For 'out' animations place at (clip duration − animation duration).",
          },
        },
        required: ["node_id", "preset"],
      },
      handler: async (args: {
        node_id: string;
        preset: string;
        duration_seconds?: number;
        offset_pixels?: number;
        offset_degrees?: number;
        direction?: string;
        start_time_seconds?: number;
      }) => {
        const preset = args.preset as Preset;
        const direction = args.direction || "in";
        const t0 = args.start_time_seconds ?? 0;
        const offsetPx = args.offset_pixels ?? 200;
        const offsetDeg = args.offset_degrees ?? 15;

        const DEFAULT_DURATION: Record<string, number> = {
          ease_position_x: 0.5,
          ease_position_y: 0.5,
          overshoot_position_x: 0.65,
          overshoot_position_y: 0.65,
          bounce_position_x: 0.8,
          bounce_position_y: 0.8,
          ease_fade: 0.4,
          ease_fade_slow: 0.9,
          fade_blink: 0.5,
          ease_scale: 0.5,
          bounce_scale: 0.65,
          elastic_scale: 0.85,
          zoom_in: 0.5,
          zoom_out: 0.5,
          ease_rotate_in: 0.5,
          ease_rotate_out: 0.5,
          spin_in: 0.6,
          spin_out: 0.6,
          bounce_rotate: 0.65,
          fade_up: 0.5,
          fade_down: 0.5,
          fade_left: 0.5,
          fade_right: 0.5,
          zoom_fade_in: 0.5,
          zoom_fade_out: 0.5,
          shake_x: 0.4,
          shake_y: 0.4,
          glitch_position: 0.35,
        };
        const dur = args.duration_seconds ?? DEFAULT_DURATION[preset] ?? 0.5;
        const t1 = t0 + dur;

        const script = buildToolScript(`
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var clip = __fc.result.clip;

          var BEZIER = 5;
          var LINEAR = 0;
          var HOLD   = 4;

          // ── Find component by displayName ──────────────────────────────────
          function __getComp(name) {
            for (var i = 0; i < clip.components.numItems; i++) {
              if (clip.components[i].displayName === name) return clip.components[i];
            }
            return null;
          }

          // ── Find property by displayName within component ──────────────────
          function __getProp(comp, name) {
            for (var p = 0; p < comp.properties.numItems; p++) {
              if (comp.properties[p].displayName === name) return comp.properties[p];
            }
            return null;
          }

          // ── Time from clip-local seconds ───────────────────────────────────
          function __t(sec) {
            var t = new Time();
            t.ticks = __secondsToTicks(sec).toString();
            return t;
          }

          // ── Read 2D position safely → [x, y] ──────────────────────────────
          function __readPos(prop) {
            var v;
            try { v = prop.getValue(); } catch(e) {
              try { v = prop.getValue(0, 0); } catch(e2) { v = null; }
            }
            if (!v) return [960, 540];
            if (v instanceof Array) return [v[0], v[1]];
            if (typeof v === "object" && v.x !== undefined) return [v.x, v.y];
            return [960, 540];
          }

          // ── Read scalar property ───────────────────────────────────────────
          function __readScalar(prop, fallback) {
            var v;
            try { v = prop.getValue(); } catch(e) {
              try { v = prop.getValue(0, 0); } catch(e2) { v = null; }
            }
            return (v !== null && v !== undefined) ? Number(v) : fallback;
          }

          // ── Add keyframe + value + interpolation ───────────────────────────
          function __kf(prop, timeSec, val, interp) {
            var t = __t(timeSec);
            try { if (!prop.isTimeVarying()) prop.setTimeVarying(true); } catch(e) {}
            prop.addKey(t);
            prop.setValueAtKey(t, val, true);
            if (interp !== undefined) {
              try { prop.setInterpolationTypeAtKey(t, interp, true); } catch(eI) {}
            }
          }

          var preset    = "${escapeForExtendScript(preset)}";
          var direction = "${escapeForExtendScript(direction)}";
          var dur  = ${dur};
          var t0   = ${t0};
          var t1   = t0 + dur;
          var px   = ${offsetPx};
          var deg  = ${offsetDeg};
          var applied = [];

          // ════════════════════════════════════════════════════════════════════
          // HELPERS for common property lookups
          // ════════════════════════════════════════════════════════════════════
          var motionComp  = __getComp("Motion");
          var opacityComp = __getComp("Opacity");
          var posProp     = motionComp  ? __getProp(motionComp, "Position") : null;
          var scaleProp   = motionComp  ? __getProp(motionComp, "Scale")    : null;
          var rotProp     = motionComp  ? __getProp(motionComp, "Rotation") : null;
          var opProp      = opacityComp ? __getProp(opacityComp, "Opacity") : null;

          // Current values (for returning to rest on animate-out)
          var curPos = posProp ? __readPos(posProp) : [960, 540];
          var cx = curPos[0], cy = curPos[1];
          var curScale = scaleProp ? __readScalar(scaleProp, 100) : 100;
          var curRot   = rotProp   ? __readScalar(rotProp, 0)     : 0;
          var curOp    = opProp    ? __readScalar(opProp, 100)    : 100;

          // ════════════════════════════════════════════════════════════════════
          // ── POSITION PRESETS ────────────────────────────────────────────────
          // ════════════════════════════════════════════════════════════════════
          if (preset === "ease_position_x" || preset === "ease_position_y" ||
              preset === "overshoot_position_x" || preset === "overshoot_position_y" ||
              preset === "bounce_position_x" || preset === "bounce_position_y") {

            if (!posProp) return __error("Position property not found in Motion component");

            var isX     = preset.indexOf("_x") >= 0;
            var isOv    = preset.indexOf("overshoot") === 0;
            var isBnc   = preset.indexOf("bounce") === 0;

            var startX  = cx + (isX && direction === "in"  ?  -px : 0);
            var startY  = cy + (!isX && direction === "in" ?  -px : 0);
            var endX    = cx + (isX && direction === "out" ?   px : 0);
            var endY    = cy + (!isX && direction === "out" ?  px : 0);

            if (!isOv && !isBnc) {
              // Simple ease
              __kf(posProp, t0, [startX, startY], BEZIER);
              __kf(posProp, t1, [endX, endY],     BEZIER);
              applied.push("ease_position");
            } else if (isOv) {
              // 3-kf overshoot: offset → past_target → target
              var ov  = px * 0.12;
              var mt  = t0 + dur * 0.70;
              var ovX = direction === "in" ? cx + (isX ? ov : 0) : endX - (isX ? ov : 0);
              var ovY = direction === "in" ? cy + (!isX ? ov : 0) : endY - (!isX ? ov : 0);
              __kf(posProp, t0,  [startX, startY], BEZIER);
              __kf(posProp, mt,  [ovX, ovY],        BEZIER);
              __kf(posProp, t1,  [endX, endY],      BEZIER);
              applied.push("overshoot_position");
            } else {
              // Bounce: 5-kf multi-oscillation spring (decaying amplitude)
              var b1 = px * 0.18, b2 = px * 0.08, b3 = px * 0.03;
              var fld = (isX ? 1 : 0), fls = (!isX ? 1 : 0);
              // For direction="in" the bounce overshoots PAST rest then decays back
              var sg  = (direction === "in") ? 1 : -1;
              var bX1 = endX + fld * sg * b1, bY1 = endY + fls * sg * b1;
              var bX2 = endX - fld * sg * b2, bY2 = endY - fls * sg * b2;
              var bX3 = endX + fld * sg * b3, bY3 = endY + fls * sg * b3;
              __kf(posProp, t0,              [startX, startY], BEZIER);
              __kf(posProp, t0 + dur * 0.50, [bX1,   bY1],    BEZIER);
              __kf(posProp, t0 + dur * 0.70, [bX2,   bY2],    BEZIER);
              __kf(posProp, t0 + dur * 0.85, [bX3,   bY3],    BEZIER);
              __kf(posProp, t1,              [endX,  endY],    BEZIER);
              applied.push("bounce_position");
            }
          }

          // ════════════════════════════════════════════════════════════════════
          // ── FADE PRESETS ─────────────────────────────────────────────────────
          // ════════════════════════════════════════════════════════════════════
          else if (preset === "ease_fade" || preset === "ease_fade_slow") {
            if (!opProp) return __error("Opacity property not found");
            var opStart = (direction === "in") ? 0   : curOp;
            var opEnd   = (direction === "in") ? 100 : 0;
            __kf(opProp, t0, opStart, BEZIER);
            __kf(opProp, t1, opEnd,   BEZIER);
            applied.push("ease_fade");
          }

          else if (preset === "fade_blink") {
            if (!opProp) return __error("Opacity property not found");
            // Strobe: 0 → 100 → 0 → 100 → ... settling at 100 (or 0 for out)
            var blinkFinal = (direction === "in") ? 100 : 0;
            var blinkStep  = dur / 6;
            __kf(opProp, t0,                       (direction === "in") ? 0   : 100, HOLD);
            __kf(opProp, t0 + blinkStep,            (direction === "in") ? 100 : 0,  HOLD);
            __kf(opProp, t0 + blinkStep * 2,        (direction === "in") ? 0   : 100, HOLD);
            __kf(opProp, t0 + blinkStep * 3,        (direction === "in") ? 100 : 0,  HOLD);
            __kf(opProp, t0 + blinkStep * 4,        (direction === "in") ? 0   : 100, HOLD);
            __kf(opProp, t1,                       blinkFinal,                        BEZIER);
            applied.push("fade_blink");
          }

          // ════════════════════════════════════════════════════════════════════
          // ── SCALE PRESETS ────────────────────────────────────────────────────
          // ════════════════════════════════════════════════════════════════════
          else if (preset === "ease_scale") {
            if (!scaleProp) return __error("Scale property not found in Motion");
            var scStart = (direction === "in") ? 0         : curScale;
            var scEnd   = (direction === "in") ? curScale  : 0;
            __kf(scaleProp, t0, scStart, BEZIER);
            __kf(scaleProp, t1, scEnd,   BEZIER);
            applied.push("ease_scale");
          }

          else if (preset === "bounce_scale") {
            if (!scaleProp) return __error("Scale property not found in Motion");
            var bscTarget = (direction === "in") ? curScale : 0;
            var bscStart  = (direction === "in") ? 0        : curScale;
            var bscOv     = bscTarget * 1.12;
            __kf(scaleProp, t0,             bscStart,  BEZIER);
            __kf(scaleProp, t0 + dur * 0.65, bscOv,    BEZIER);
            __kf(scaleProp, t1,             bscTarget, BEZIER);
            applied.push("bounce_scale");
          }

          else if (preset === "elastic_scale") {
            if (!scaleProp) return __error("Scale property not found in Motion");
            var elTarget = (direction === "in") ? curScale : 0;
            var elStart  = (direction === "in") ? 0        : curScale;
            var elOv1 = elTarget * 1.20, elUn1 = elTarget * 0.94;
            var elOv2 = elTarget * 1.06, elUn2 = elTarget * 0.98;
            __kf(scaleProp, t0,              elStart,  BEZIER);
            __kf(scaleProp, t0 + dur * 0.45, elOv1,    BEZIER);
            __kf(scaleProp, t0 + dur * 0.60, elUn1,    BEZIER);
            __kf(scaleProp, t0 + dur * 0.75, elOv2,    BEZIER);
            __kf(scaleProp, t0 + dur * 0.88, elUn2,    BEZIER);
            __kf(scaleProp, t1,              elTarget, BEZIER);
            applied.push("elastic_scale");
          }

          else if (preset === "zoom_in") {
            if (!scaleProp) return __error("Scale property not found in Motion");
            // Subtle: 80% → 100% (push-in feel, direction=in only typical)
            var ziStart = (direction === "in") ? curScale * 0.80 : curScale;
            var ziEnd   = (direction === "in") ? curScale        : curScale * 0.80;
            __kf(scaleProp, t0, ziStart, BEZIER);
            __kf(scaleProp, t1, ziEnd,   BEZIER);
            applied.push("zoom_in");
          }

          else if (preset === "zoom_out") {
            if (!scaleProp) return __error("Scale property not found in Motion");
            // 100% → 120% (push-out / zoom-out feel)
            var zoStart = (direction === "in") ? curScale * 1.20 : curScale;
            var zoEnd   = (direction === "in") ? curScale        : curScale * 1.20;
            __kf(scaleProp, t0, zoStart, BEZIER);
            __kf(scaleProp, t1, zoEnd,   BEZIER);
            applied.push("zoom_out");
          }

          // ════════════════════════════════════════════════════════════════════
          // ── ROTATION PRESETS ─────────────────────────────────────────────────
          // ════════════════════════════════════════════════════════════════════
          else if (preset === "ease_rotate_in") {
            if (!rotProp) return __error("Rotation property not found in Motion");
            var riStart = (direction === "in") ? (curRot - deg) : curRot;
            var riEnd   = (direction === "in") ? curRot : (curRot - deg);
            __kf(rotProp, t0, riStart, BEZIER);
            __kf(rotProp, t1, riEnd,   BEZIER);
            applied.push("ease_rotate_in");
          }

          else if (preset === "ease_rotate_out") {
            if (!rotProp) return __error("Rotation property not found in Motion");
            var roStart = (direction === "in") ? (curRot + deg) : curRot;
            var roEnd   = (direction === "in") ? curRot : (curRot + deg);
            __kf(rotProp, t0, roStart, BEZIER);
            __kf(rotProp, t1, roEnd,   BEZIER);
            applied.push("ease_rotate_out");
          }

          // ── CW / CCW ease variants ────────────────────────────────────────
          else if (preset === "ease_rotate_cw") {
            if (!rotProp) return __error("Rotation property not found in Motion");
            // CW = positive degrees approach (starts tilted CW, rotates to rest)
            var cwStart = (direction === "in") ? (curRot + deg) : curRot;
            var cwEnd   = (direction === "in") ? curRot : (curRot + deg);
            __kf(rotProp, t0, cwStart, BEZIER);
            __kf(rotProp, t1, cwEnd,   BEZIER);
            applied.push("ease_rotate_cw");
          }

          else if (preset === "ease_rotate_ccw") {
            if (!rotProp) return __error("Rotation property not found in Motion");
            // CCW = negative degrees approach (starts tilted CCW, rotates to rest)
            var ccwStart = (direction === "in") ? (curRot - deg) : curRot;
            var ccwEnd   = (direction === "in") ? curRot : (curRot - deg);
            __kf(rotProp, t0, ccwStart, BEZIER);
            __kf(rotProp, t1, ccwEnd,   BEZIER);
            applied.push("ease_rotate_ccw");
          }

          // ── CW / CCW overshoot variants ───────────────────────────────────
          else if (preset === "overshoot_rotate_cw") {
            if (!rotProp) return __error("Rotation property not found in Motion");
            var ocwOv  = deg * 0.15;
            var ocwS   = (direction === "in") ? (curRot + deg) : curRot;
            var ocwE   = (direction === "in") ? curRot : (curRot + deg);
            var ocwMid = (direction === "in") ? (curRot - ocwOv) : (ocwE + ocwOv);
            __kf(rotProp, t0,              ocwS,   BEZIER);
            __kf(rotProp, t0 + dur * 0.70, ocwMid, BEZIER);
            __kf(rotProp, t1,              ocwE,   BEZIER);
            applied.push("overshoot_rotate_cw");
          }

          else if (preset === "overshoot_rotate_ccw") {
            if (!rotProp) return __error("Rotation property not found in Motion");
            var occwOv  = deg * 0.15;
            var occwS   = (direction === "in") ? (curRot - deg) : curRot;
            var occwE   = (direction === "in") ? curRot : (curRot - deg);
            var occwMid = (direction === "in") ? (curRot + occwOv) : (occwE - occwOv);
            __kf(rotProp, t0,              occwS,   BEZIER);
            __kf(rotProp, t0 + dur * 0.70, occwMid, BEZIER);
            __kf(rotProp, t1,              occwE,   BEZIER);
            applied.push("overshoot_rotate_ccw");
          }

          // ── Bounce rotate (original + CW/CCW variants) ────────────────────
          else if (preset === "bounce_rotate") {
            if (!rotProp) return __error("Rotation property not found in Motion");
            var brStart = (direction === "in") ? (curRot - deg) : curRot;
            var brEnd   = (direction === "in") ? curRot : (curRot + deg);
            var brOv    = (direction === "in") ? curRot + deg * 0.15 : brEnd;
            __kf(rotProp, t0,              brStart, BEZIER);
            __kf(rotProp, t0 + dur * 0.65, brOv,   BEZIER);
            __kf(rotProp, t1,              brEnd,   BEZIER);
            applied.push("bounce_rotate");
          }

          else if (preset === "bounce_rotate_cw" || preset === "bounce_rotate_ccw") {
            if (!rotProp) return __error("Rotation property not found in Motion");
            var brcwSign  = (preset === "bounce_rotate_cw") ? 1 : -1;
            var brcwStart = (direction === "in") ? (curRot + brcwSign * deg) : curRot;
            var brcwEnd   = (direction === "in") ? curRot : (curRot + brcwSign * deg);
            // Decaying oscillation: 5 keyframes
            var brcwOv1 = brcwEnd - brcwSign * deg * 0.18;
            var brcwOv2 = brcwEnd + brcwSign * deg * 0.08;
            var brcwOv3 = brcwEnd - brcwSign * deg * 0.03;
            __kf(rotProp, t0,              brcwStart, BEZIER);
            __kf(rotProp, t0 + dur * 0.50, brcwOv1,  BEZIER);
            __kf(rotProp, t0 + dur * 0.70, brcwOv2,  BEZIER);
            __kf(rotProp, t0 + dur * 0.85, brcwOv3,  BEZIER);
            __kf(rotProp, t1,              brcwEnd,  BEZIER);
            applied.push(preset);
          }

          // ── Spin variants ─────────────────────────────────────────────────
          else if (preset === "spin_in") {
            if (!rotProp) return __error("Rotation property not found in Motion");
            var spStart = (direction === "in") ? (curRot + 360) : curRot;
            var spEnd   = (direction === "in") ? curRot : (curRot + 360);
            __kf(rotProp, t0, spStart, BEZIER);
            __kf(rotProp, t1, spEnd,   BEZIER);
            applied.push("spin_in");
          }

          else if (preset === "spin_out") {
            if (!rotProp) return __error("Rotation property not found in Motion");
            var souStart = (direction === "in") ? (curRot - 360) : curRot;
            var souEnd   = (direction === "in") ? curRot : (curRot - 360);
            __kf(rotProp, t0, souStart, BEZIER);
            __kf(rotProp, t1, souEnd,   BEZIER);
            applied.push("spin_out");
          }

          else if (preset === "spin_ccw_in") {
            if (!rotProp) return __error("Rotation property not found in Motion");
            // CCW = negative direction spin
            var sccwStart = (direction === "in") ? (curRot - 360) : curRot;
            var sccwEnd   = (direction === "in") ? curRot : (curRot - 360);
            __kf(rotProp, t0, sccwStart, BEZIER);
            __kf(rotProp, t1, sccwEnd,   BEZIER);
            applied.push("spin_ccw_in");
          }

          else if (preset === "spin_ccw_out") {
            if (!rotProp) return __error("Rotation property not found in Motion");
            var scoStart = (direction === "in") ? (curRot + 360) : curRot;
            var scoEnd   = (direction === "in") ? curRot : (curRot + 360);
            __kf(rotProp, t0, scoStart, BEZIER);
            __kf(rotProp, t1, scoEnd,   BEZIER);
            applied.push("spin_ccw_out");
          }

          // ════════════════════════════════════════════════════════════════════
          // ── COMBO PRESETS (Position + Fade) ──────────────────────────────────
          // ════════════════════════════════════════════════════════════════════
          else if (preset === "fade_up" || preset === "fade_down" ||
                   preset === "fade_left" || preset === "fade_right") {

            if (!posProp) return __error("Position property not found in Motion");
            if (!opProp)  return __error("Opacity property not found");

            var fdx = cx, fdy = cy;
            if (preset === "fade_up")    fdy = cy + (direction === "in" ? px * 0.4 : 0);
            if (preset === "fade_down")  fdy = cy - (direction === "in" ? px * 0.4 : 0);
            if (preset === "fade_left")  fdx = cx + (direction === "in" ? px * 0.4 : 0);
            if (preset === "fade_right") fdx = cx - (direction === "in" ? px * 0.4 : 0);

            var fdex = cx + (preset === "fade_left"  && direction === "out" ? -px * 0.4 :
                             preset === "fade_right" && direction === "out" ?  px * 0.4 : 0);
            var fdey = cy + (preset === "fade_up"   && direction === "out" ? -px * 0.4 :
                             preset === "fade_down" && direction === "out" ?  px * 0.4 : 0);

            __kf(posProp, t0, [fdx, fdy],     BEZIER);
            __kf(posProp, t1, [fdex || cx, fdey || cy], BEZIER);

            __kf(opProp, t0, (direction === "in") ? 0   : 100, BEZIER);
            __kf(opProp, t1, (direction === "in") ? 100 : 0,   BEZIER);
            applied.push("fade_directional", "opacity");
          }

          else if (preset === "zoom_fade_in") {
            if (!scaleProp) return __error("Scale property not found in Motion");
            if (!opProp)    return __error("Opacity property not found");
            var zfiScStart = (direction === "in") ? 0         : curScale;
            var zfiScEnd   = (direction === "in") ? curScale  : 0;
            var zfiOpStart = (direction === "in") ? 0   : curOp;
            var zfiOpEnd   = (direction === "in") ? 100 : 0;
            __kf(scaleProp, t0, zfiScStart, BEZIER);
            __kf(scaleProp, t1, zfiScEnd,   BEZIER);
            __kf(opProp,    t0, zfiOpStart, BEZIER);
            __kf(opProp,    t1, zfiOpEnd,   BEZIER);
            applied.push("scale", "opacity");
          }

          else if (preset === "zoom_fade_out") {
            if (!scaleProp) return __error("Scale property not found in Motion");
            if (!opProp)    return __error("Opacity property not found");
            // In: 120% → 100% + 0→100 opacity
            // Out: 100% → 120% + 100→0 opacity
            var zfoScStart = (direction === "in") ? curScale * 1.20 : curScale;
            var zfoScEnd   = (direction === "in") ? curScale         : curScale * 1.20;
            var zfoOpStart = (direction === "in") ? 0   : curOp;
            var zfoOpEnd   = (direction === "in") ? 100 : 0;
            __kf(scaleProp, t0, zfoScStart, BEZIER);
            __kf(scaleProp, t1, zfoScEnd,   BEZIER);
            __kf(opProp,    t0, zfoOpStart, BEZIER);
            __kf(opProp,    t1, zfoOpEnd,   BEZIER);
            applied.push("scale", "opacity");
          }

          // ════════════════════════════════════════════════════════════════════
          // ── SHAKE / GLITCH PRESETS ────────────────────────────────────────────
          // ════════════════════════════════════════════════════════════════════
          else if (preset === "shake_x" || preset === "shake_y") {
            if (!posProp) return __error("Position property not found in Motion");
            var shAmp = px * 0.15;  // shake amplitude relative to offset
            var shN   = 8;          // keyframes per shake cycle
            var shStep = dur / shN;
            var shIsX = (preset === "shake_x");
            // Decaying sinusoid: amplitude decreases toward end
            for (var si = 0; si <= shN; si++) {
              var shT    = t0 + si * shStep;
              var decay  = 1 - (si / shN);
              var shSign = (si % 2 === 0) ? 1 : -1;
              var shOff  = shSign * shAmp * decay;
              var shX    = cx + (shIsX ? shOff : 0);
              var shY    = cy + (!shIsX ? shOff : 0);
              __kf(posProp, shT, [shX, shY], si === 0 || si === shN ? BEZIER : LINEAR);
            }
            applied.push("shake");
          }

          else if (preset === "glitch_position") {
            if (!posProp) return __error("Position property not found in Motion");
            // Irregular jitter: random-ish offsets at short LINEAR intervals
            var glAmp  = px * 0.08;
            var glKfs  = [
              [t0,                    cx,              cy             ],
              [t0 + dur * 0.10,  cx + glAmp * 2.1,  cy - glAmp * 0.7],
              [t0 + dur * 0.18,  cx - glAmp * 1.5,  cy + glAmp * 1.2],
              [t0 + dur * 0.26,  cx + glAmp * 3.0,  cy - glAmp * 0.3],
              [t0 + dur * 0.32,  cx - glAmp * 0.8,  cy + glAmp * 2.0],
              [t0 + dur * 0.40,  cx + glAmp * 1.3,  cy + glAmp * 0.5],
              [t0 + dur * 0.52,  cx - glAmp * 2.2,  cy - glAmp * 1.0],
              [t0 + dur * 0.62,  cx + glAmp * 0.6,  cy + glAmp * 1.5],
              [t1,                    cx,              cy             ]
            ];
            for (var gi = 0; gi < glKfs.length; gi++) {
              var gkf = glKfs[gi];
              __kf(posProp, gkf[0], [gkf[1], gkf[2]],
                   (gi === 0 || gi === glKfs.length - 1) ? BEZIER : LINEAR);
            }
            applied.push("glitch_position");
          }

          else {
            return __error("Unknown preset: " + preset);
          }

          return __result({
            applied: true,
            preset: preset,
            direction: direction,
            duration: dur,
            components: applied
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
  };
}
