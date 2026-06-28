import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions, CommandResult } from "../bridge/file-bridge.js";
import { sendUxpCommand } from "../bridge/uxp-bridge.js";
import { buildUxpScript } from "../bridge/uxp-script-builder.js";

export function getTransitionsTools(bridgeOptions: BridgeOptions) {
  return {
    add_transition: {
      description: "Add a video transition between two clips at a cut point. Uses QE DOM.",
      parameters: {
        type: "object" as const,
        properties: {
          transition_name: {
            type: "string",
            description: "Name of the transition (e.g., 'Cross Dissolve', 'Dip to Black')",
          },
          track_index: {
            type: "number",
            description: "Video track index (0-based)",
          },
          cut_point_seconds: {
            type: "number",
            description: "Time position in seconds of the cut point where the transition should be placed",
          },
          duration_seconds: {
            type: "number",
            description: "Duration of the transition in seconds (default: 1.0)",
          },
        },
        required: ["transition_name", "track_index", "cut_point_seconds"],
      },
      handler: async (args: {
        transition_name: string;
        track_index: number;
        cut_point_seconds: number;
        duration_seconds?: number;
      }) => {
        const duration = args.duration_seconds ?? 1.0;
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");

          var transitionName = "${escapeForExtendScript(args.transition_name)}";
          // Premiere 25.4+: getVideoTransitionList returns string[]; resolve via getVideoTransitionByName.
          var transitionQE = qe.project.getVideoTransitionByName(transitionName);
          if (!transitionQE || !transitionQE.name) return __error("Transition not found: " + transitionName);

          // 25.4: qeTrack.addTransition removed; must call qeClip.addTransition on the clip
          // at the cut. We find the DOM clip whose end matches the cut point, then resolve
          // its QE counterpart (skipping Empty placeholders) via __getQEClip.
          var seq = app.project.activeSequence;
          var domTrack = seq.videoTracks[${args.track_index}];
          if (!domTrack) return __error("DOM track not found");
          var cutTicksNum = __secondsToTicks(${args.cut_point_seconds});
          var pickedClipIndex = -1;
          for (var c = 0; c < domTrack.clips.numItems; c++) {
            var clipEnd = parseFloat(domTrack.clips[c].end.ticks);
            if (Math.abs(clipEnd - cutTicksNum) < 1) { pickedClipIndex = c; break; }
          }
          if (pickedClipIndex === -1) return __error("No clip ends at cut_point_seconds=" + ${args.cut_point_seconds});
          var fakeResult = { trackIndex: ${args.track_index}, clipIndex: pickedClipIndex, trackType: "video", clip: domTrack.clips[pickedClipIndex] };
          var qeClip = __getQEClip(fakeResult);
          if (!qeClip) return __error("QE clip not found for cut point");

          // alignment 1 = transition at clip's END (out-going side of the cut). Verified working in 25.4.
          qeClip.addTransition(transitionQE, 1);

          return __result({
            added: true,
            transition: transitionName,
            trackIndex: ${args.track_index},
            atSeconds: ${args.cut_point_seconds},
            durationSeconds: ${duration},
            note: "Premiere 25.4: duration_seconds is currently ignored (new qeClip.addTransition signature is 2-arg)."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    add_transition_to_clip: {
      description: "Add a transition to a specific clip's start or end",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
          transition_name: {
            type: "string",
            description: "Name of the transition",
          },
          position: {
            type: "string",
            enum: ["start", "end", "both"],
            description: "Where to apply the transition (default: end)",
          },
          duration_seconds: {
            type: "number",
            description: "Duration of the transition in seconds (default: 1.0)",
          },
        },
        required: ["node_id", "transition_name"],
      },
      handler: async (args: {
        node_id: string;
        transition_name: string;
        position?: string;
        duration_seconds?: number;
      }) => {
        const position = args.position || "end";
        const duration = args.duration_seconds ?? 1.0;

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          
          var transitionName = "${escapeForExtendScript(args.transition_name)}";
          var transitionQE = qe.project.getVideoTransitionByName(transitionName);
          if (!transitionQE || !transitionQE.name) return __error("Transition not found: " + transitionName);

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");
          var clip = result.clip;
          var position = "${position}";

          // 25.4: alignment 0 = transition at clip's START (in-coming), 1 = at clip's END (out-going).
          if (position === "start" || position === "both") {
            qeClip.addTransition(transitionQE, 0);
          }
          if (position === "end" || position === "both") {
            qeClip.addTransition(transitionQE, 1);
          }
          
          return __result({
            added: true,
            transition: transitionName,
            clipName: clip.name,
            position: position,
            durationSeconds: ${duration}
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    apply_chapter_transition: {
      description:
        "Orchestrator (Phase 3, P1 from docs/plans/archive/orchestrators-proposal.md candidate #2): a chapter-boundary cut. Codifies the observed TGLT rule from style-profile.json — 'Impact transition CHỈ dùng ở ranh giới chương + LUÔN kèm SFX swoosh'. Single atomic ExtendScript: adds the transition on every video track listed, places an SFX clip on the chosen audio track at the same time, and (optionally) keyframes BGM Volume Level to a duck-and-recover V-shape around the transition. " +
        "Default transition is 'Impact C-Push' (per the style-profile's chapter_break list); falls back to 'Cross Dissolve' if Impact isn't installed. Duck V-shape: at time-ramp = 0dB, at time = duck_db, at time+ramp = 0dB. Per the underlying add_transition limitation (Premiere 25.4+: qeClip.addTransition is 2-arg), `transition_duration_seconds` is currently ignored by Premiere itself but surfaced in the response so the caller knows what was requested. Sequence-level; the active sequence is the target.",
      parameters: {
        type: "object" as const,
        properties: {
          time_seconds: { type: "number", description: "Cut point (sequence-time, seconds) where the chapter boundary lands. A clip on each chosen video track must END at this time (transition needs a clip-out side to attach to)." },
          transition_name: { type: "string", description: "Transition name (default 'Impact C-Push'). Fallback to 'Cross Dissolve' if not found. Other style-profile chapter options: 'Impact Wipe', 'Impact Plateau Wipe', 'Impact Panel Wipe', 'Dip to White' (Style B)." },
          fallback_transition_name: { type: "string", description: "Backup if `transition_name` isn't installed (default 'Cross Dissolve'). Set to empty string to disable fallback." },
          video_tracks: { type: "array", items: { type: "number" }, description: "Video track indices to apply transition on (0-based). Default [0, 1] = V1 + V2. Pass [0] for V1-only." },
          transition_duration_seconds: { type: "number", description: "Requested duration in seconds (default 0.6). Premiere 25.4+ ignores this — surfaced in response so caller knows it was requested." },
          sfx_path: { type: "string", description: "Absolute path to the SFX swoosh file (.wav / .mp3). Required when the rule mandates SFX — pass empty string to skip (rare). Search tglt-asset-library: `node query-assets.mjs --category sfx --tag premiere-composer`." },
          sfx_audio_track: { type: "number", description: "0-based audio track index for the SFX (default 2 = A3 per TGLT layout)." },
          duck_bgm: { type: "boolean", description: "If true (default), V-shape duck BGM Volume Level around the transition." },
          bgm_audio_track: { type: "number", description: "0-based audio track index where BGM lives (default 3 = A4). The wrapper iterates clips on this track and finds the one containing time_seconds." },
          duck_db: { type: "number", description: "BGM Level dip in dB (default -3). Editor TGLT observed value." },
          duck_ramp_seconds: { type: "number", description: "Ramp-in and ramp-out duration on either side of the dip (default 0.3)." },
        },
        required: ["time_seconds"],
      },
      handler: async (args: {
        time_seconds: number;
        transition_name?: string;
        fallback_transition_name?: string;
        video_tracks?: number[];
        transition_duration_seconds?: number;
        sfx_path?: string;
        sfx_audio_track?: number;
        duck_bgm?: boolean;
        bgm_audio_track?: number;
        duck_db?: number;
        duck_ramp_seconds?: number;
      }) => {
        const transitionName = args.transition_name ?? "Impact C-Push";
        const fallbackName = args.fallback_transition_name ?? "Cross Dissolve";
        const videoTracks = args.video_tracks ?? [0, 1];
        const transDur = args.transition_duration_seconds ?? 0.6;
        const sfxPath = args.sfx_path ?? "";
        const sfxTrack = args.sfx_audio_track ?? 2;
        const duckBgm = args.duck_bgm !== false;
        const bgmTrack = args.bgm_audio_track ?? 3;
        const duckDb = args.duck_db ?? -3;
        const duckRamp = args.duck_ramp_seconds ?? 0.3;
        const tracksJson = JSON.stringify(videoTracks);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          // ---- Step 1: resolve transition name (try requested, fall back) ----
          var wantedName = "${escapeForExtendScript(transitionName)}";
          var fallback = "${escapeForExtendScript(fallbackName)}";
          var transQE = qe.project.getVideoTransitionByName(wantedName);
          var resolvedName = wantedName;
          var usedFallback = false;
          if (!transQE || !transQE.name) {
            if (fallback) {
              transQE = qe.project.getVideoTransitionByName(fallback);
              if (transQE && transQE.name) { resolvedName = fallback; usedFallback = true; }
            }
            if (!transQE || !transQE.name) {
              return __error("Neither '" + wantedName + "' nor fallback '" + fallback + "' is installed.");
            }
          }

          // ---- Step 2: apply transition on every requested video track ----
          var tracksWanted = ${tracksJson};
          var cutTicksNum = __secondsToTicks(${args.time_seconds});
          var transitionResults = [];
          for (var ti = 0; ti < tracksWanted.length; ti++) {
            var trackIdx = tracksWanted[ti];
            var domTrack = seq.videoTracks[trackIdx];
            if (!domTrack) {
              transitionResults.push({ track: trackIdx, added: false, error: "DOM video track not found" });
              continue;
            }
            var pickedIdx = -1;
            for (var c = 0; c < domTrack.clips.numItems; c++) {
              var clipEnd = parseFloat(domTrack.clips[c].end.ticks);
              if (Math.abs(clipEnd - cutTicksNum) < 1) { pickedIdx = c; break; }
            }
            if (pickedIdx === -1) {
              transitionResults.push({ track: trackIdx, added: false, error: "no clip ends at time_seconds=" + ${args.time_seconds} });
              continue;
            }
            var fakeResult = { trackIndex: trackIdx, clipIndex: pickedIdx, trackType: "video", clip: domTrack.clips[pickedIdx] };
            var qeClip = __getQEClip(fakeResult);
            if (!qeClip) {
              transitionResults.push({ track: trackIdx, added: false, error: "QE clip not found at cut" });
              continue;
            }
            try {
              qeClip.addTransition(transQE, 1);
              transitionResults.push({ track: trackIdx, added: true, transition: resolvedName });
            } catch(eTx) {
              transitionResults.push({ track: trackIdx, added: false, error: "addTransition threw: " + eTx.toString() });
            }
          }

          // ---- Step 3: place SFX swoosh on chosen audio track ----
          var sfxPath = "${escapeForExtendScript(sfxPath)}";
          var sfxResult = null;
          if (sfxPath) {
            try {
              var imported = app.project.importFiles([sfxPath]);
              if (imported) {
                // Find newly imported item
                var sfxItem = null;
                for (var bi = app.project.rootItem.children.numItems - 1; bi >= 0; bi--) {
                  var ch = app.project.rootItem.children[bi];
                  if (ch && ch.getMediaPath && ch.getMediaPath() === sfxPath) { sfxItem = ch; break; }
                }
                if (sfxItem) {
                  var tlT = new Time(); tlT.seconds = ${args.time_seconds};
                  // overwriteClip on the chosen audio track
                  seq.overwriteClip(sfxItem, tlT.ticks, ${sfxTrack}, ${sfxTrack});
                  sfxResult = { imported: true, placed: true, item: sfxItem.name, audioTrack: ${sfxTrack}, atSeconds: ${args.time_seconds} };
                } else {
                  sfxResult = { imported: true, placed: false, error: "SFX imported but item not found in rootItem" };
                }
              } else {
                sfxResult = { imported: false, error: "importFiles returned falsy" };
              }
            } catch(eSx) {
              sfxResult = { error: "SFX import/place threw: " + eSx.toString() };
            }
          } else {
            sfxResult = { skipped: true, reason: "no sfx_path provided" };
          }

          // ---- Step 4: BGM ducking V-shape keyframes ----
          var duckResult = null;
          if (${duckBgm}) {
            var bgmTrackIdx = ${bgmTrack};
            var bgmTrack = seq.audioTracks[bgmTrackIdx];
            if (!bgmTrack) {
              duckResult = { error: "BGM audio track " + bgmTrackIdx + " not found" };
            } else {
              // Find BGM clip containing time_seconds
              var bgmClip = null;
              for (var bi = 0; bi < bgmTrack.clips.numItems; bi++) {
                var cl = bgmTrack.clips[bi];
                var startSec = parseFloat(cl.start.ticks) / TICKS_PER_SECOND;
                var endSec   = parseFloat(cl.end.ticks)   / TICKS_PER_SECOND;
                if (startSec <= ${args.time_seconds} && ${args.time_seconds} < endSec) {
                  bgmClip = cl;
                  break;
                }
              }
              if (!bgmClip) {
                duckResult = { error: "no BGM clip overlaps time_seconds=" + ${args.time_seconds} + " on audio track " + bgmTrackIdx };
              } else {
                // Locate Volume / Level property
                var levelProp = null;
                for (var ci = 0; ci < bgmClip.components.numItems; ci++) {
                  var comp = bgmClip.components[ci];
                  if (comp.displayName === "Volume" || comp.matchName === "audioVolume") {
                    for (var pi = 0; pi < comp.properties.numItems; pi++) {
                      if (comp.properties[pi].displayName === "Level") { levelProp = comp.properties[pi]; break; }
                    }
                    if (levelProp) break;
                  }
                }
                if (!levelProp) {
                  duckResult = { error: "BGM clip has no Volume/Level property" };
                } else if (typeof levelProp.addKey !== "function" || typeof levelProp.setValueAtKey !== "function") {
                  duckResult = { available: false, note: "Audio level keyframe API removed on this build. Skipping duck (transition + SFX still applied)." };
                } else {
                  try { levelProp.setTimeVarying(true); } catch(eTV) {}
                  function addK(tSec, level) {
                    var t = __secondsToTicks(tSec).toString();
                    levelProp.addKey(t);
                    levelProp.setValueAtKey(t, level, true);
                  }
                  var t0 = ${args.time_seconds} - ${duckRamp};
                  var t1 = ${args.time_seconds};
                  var t2 = ${args.time_seconds} + ${duckRamp};
                  // Volume>Level is a NORMALIZED LINEAR gain (1.0 = unity/0 dB, 0 = silence),
                  // NOT decibels. Convert the dB dip to a linear factor and anchor the
                  // un-ducked keyframes at unity (1.0) instead of silence (0).
                  var duckLinear = Math.pow(10, (${duckDb}) / 20);
                  try {
                    addK(t0, 1.0);
                    addK(t1, duckLinear);
                    addK(t2, 1.0);
                    duckResult = { applied: true, clipName: bgmClip.name, duckDb: ${duckDb}, duckLinear: duckLinear, keyframes: [{ time: t0, level: 1.0 }, { time: t1, level: duckLinear }, { time: t2, level: 1.0 }] };
                  } catch(eKf) {
                    duckResult = { error: "keyframe add threw: " + eKf.toString() };
                  }
                }
              }
            }
          } else {
            duckResult = { skipped: true, reason: "duck_bgm=false" };
          }

          return __result({
            applied: true,
            transition: resolvedName,
            usedFallback: usedFallback,
            requestedDurationSeconds: ${transDur},
            durationNote: "Premiere 25.4+: qeClip.addTransition is 2-arg, duration_seconds ignored by host.",
            videoTracksResult: transitionResults,
            sfx: sfxResult,
            bgmDuck: duckResult
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    batch_add_transitions: {
      description: "Add the same transition to all cut points on a track",
      parameters: {
        type: "object" as const,
        properties: {
          transition_name: {
            type: "string",
            description: "Name of the transition (e.g., 'Cross Dissolve')",
          },
          track_index: {
            type: "number",
            description: "Video track index (0-based, default: 0)",
          },
          duration_seconds: {
            type: "number",
            description: "Duration of each transition in seconds (default: 1.0)",
          },
        },
        required: ["transition_name"],
      },
      handler: async (args: {
        transition_name: string;
        track_index?: number;
        duration_seconds?: number;
      }) => {
        const trackIndex = args.track_index ?? 0;
        const duration = args.duration_seconds ?? 1.0;

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          
          var transitionName = "${escapeForExtendScript(args.transition_name)}";
          var transitionQE = qe.project.getVideoTransitionByName(transitionName);
          if (!transitionQE || !transitionQE.name) return __error("Transition not found: " + transitionName);

          var track = seq.videoTracks[${trackIndex}];
          var count = 0;

          // 25.4: walk DOM clips, resolve each to QE clip via __getQEClip (skips Empty placeholders),
          // call addTransition with alignment 1 (clip's end).
          for (var c = 0; c < track.clips.numItems - 1; c++) {
            var fakeResult = { trackIndex: ${trackIndex}, clipIndex: c, trackType: "video", clip: track.clips[c] };
            var qeClip = __getQEClip(fakeResult);
            if (!qeClip) continue;
            try {
              qeClip.addTransition(transitionQE, 1);
              count++;
            } catch(e) {}
          }
          
          return __result({
            added: count,
            transition: transitionName,
            trackIndex: ${trackIndex},
            durationSeconds: ${duration}
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    list_available_transitions: {
      description: "List all available video transitions. Uses QE DOM.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          app.enableQE();
          // Premiere 25.4+: returns Array of strings (length, not numItems).
          var transitions = qe.project.getVideoTransitionList();
          var list = [];
          for (var i = 0; i < transitions.length; i++) {
            list.push({ name: String(transitions[i]), index: i });
          }
          return __result(list);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    list_available_audio_transitions: {
      description: "List all available audio transitions. Uses QE DOM.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          app.enableQE();
          var transitions = qe.project.getAudioTransitionList();
          var list = [];
          for (var i = 0; i < transitions.length; i++) {
            list.push({ name: String(transitions[i]), index: i });
          }
          return __result(list);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_default_transition: {
      description:
        "Set the default video or audio transition (used by keyboard shortcuts and one-click transition buttons).",
      parameters: {
        type: "object" as const,
        properties: {
          transition_name: {
            type: "string",
            description: "Exact name of the transition (e.g., 'Cross Dissolve', 'Constant Power')",
          },
          track_type: {
            type: "string",
            enum: ["video", "audio"],
            description: "Set as default for video or audio (default: video)",
          },
        },
        required: ["transition_name"],
      },
      handler: async (args: { transition_name: string; track_type?: string }) => {
        const trackType = args.track_type || "video";
        const script = buildToolScript(`
          app.enableQE();
          try {
            var transObj = ${trackType === "audio"
              ? `qe.project.getAudioTransitionByName("${escapeForExtendScript(args.transition_name)}")`
              : `qe.project.getVideoTransitionByName("${escapeForExtendScript(args.transition_name)}")`};
            if (!transObj || !transObj.name) return __error("Transition not found: ${escapeForExtendScript(args.transition_name)}");
            if (transObj.setAsDefaultTransition) {
              transObj.setAsDefaultTransition();
              return __result({ set: true, transition: "${escapeForExtendScript(args.transition_name)}" });
            }
            return __result({ set: false, note: "setAsDefaultTransition API not available; transition exists." });
          } catch (ex) {
            return __error("Failed: " + ex.toString());
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_transition_duration: {
      description:
        "Set the duration of an existing transition at a cut point. " +
        "Probes 4 approaches in order: (1) DOM Time.seconds mutation on tr.start/end, " +
        "(2) new Time() object assignment, (3) QE clip transition properties (setTransitionDuration / outTransition.setDuration), " +
        "(4) remove + re-add with 3-arg qeClip.addTransition(transQE, alignment, frames) — " +
        "which may work on Premiere < 25.4 but is 2-arg (duration ignored) on 25.4+. " +
        "KNOWN LIMITATION (Premiere 26.x): all DOM property setters for transitions are no-ops and " +
        "the QE duration API is not exposed — the tool returns set:false with blocked:true and " +
        "a full attempts log. Workaround: drag the transition edge in the Timeline panel, or " +
        "double-click the transition and enter duration in Effect Controls.",
      parameters: {
        type: "object" as const,
        properties: {
          track_type: {
            type: "string",
            enum: ["video", "audio"],
            description: "Track type (default: video)",
          },
          track_index: {
            type: "number",
            description: "Track index (0-based)",
          },
          cut_point_seconds: {
            type: "number",
            description: "Time in seconds of the cut where the transition lives (the boundary between two clips)",
          },
          duration_seconds: {
            type: "number",
            description: "New duration for the transition in seconds",
          },
        },
        required: ["track_index", "cut_point_seconds", "duration_seconds"],
      },
      handler: async (args: {
        track_type?: string;
        track_index: number;
        cut_point_seconds: number;
        duration_seconds: number;
      }) => {
        const trackType = args.track_type || "video";
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          app.enableQE();

          var domTrack = ${trackType === "audio"
            ? `seq.audioTracks[${args.track_index}]`
            : `seq.videoTracks[${args.track_index}]`};
          if (!domTrack) return __error("Track not found: ${trackType} index ${args.track_index}");
          if (!domTrack.transitions) return __error("Track has no transitions collection");

          var cutTicks    = __secondsToTicks(${args.cut_point_seconds});
          var newDurTicks = __secondsToTicks(${args.duration_seconds});
          var fps         = __getSequenceFps(seq);
          var frameTicks  = TICKS_PER_SECOND / fps;
          var newDurFrames = Math.round(${args.duration_seconds} * fps);

          // --- Find the transition whose span contains the cut point ---
          var hitTr = null, hitIdx = -1;
          for (var ti = 0; ti < domTrack.transitions.numItems; ti++) {
            var tr = domTrack.transitions[ti];
            if (!tr || !tr.start || !tr.end) continue;
            var trS = parseFloat(tr.start.ticks);
            var trE = parseFloat(tr.end.ticks);
            var trM = (trS + trE) / 2;
            var matches = (cutTicks >= trS - frameTicks && cutTicks <= trE + frameTicks)
              || Math.abs(trM - cutTicks) <= frameTicks
              || Math.abs(trS - cutTicks) <= frameTicks
              || Math.abs(trE - cutTicks) <= frameTicks;
            if (matches) { hitTr = tr; hitIdx = ti; break; }
          }
          if (!hitTr) return __error(
            "No transition found at cut_point_seconds=${args.cut_point_seconds} on ${trackType} track ${args.track_index}. " +
            "Use list_available_transitions or inspect the track to confirm a transition exists there."
          );

          var oldStartTicks = parseFloat(hitTr.start.ticks);
          var oldEndTicks   = parseFloat(hitTr.end.ticks);
          var oldDurTicks   = oldEndTicks - oldStartTicks;
          var trCenter      = (oldStartTicks + oldEndTicks) / 2;
          var newStartTicks = trCenter - newDurTicks / 2;
          var newEndTicks   = trCenter + newDurTicks / 2;
          var attempts      = [];

          function __readBackDur() {
            try { return parseFloat(hitTr.end.ticks) - parseFloat(hitTr.start.ticks); } catch(e) { return oldDurTicks; }
          }
          function __durMoved(afterDurTicks) {
            return Math.abs(afterDurTicks - newDurTicks) < frameTicks * 2;
          }

          // --- Attempt 1: Mutate existing Time objects via .seconds ---
          try {
            hitTr.start.seconds = newStartTicks / TICKS_PER_SECOND;
            hitTr.end.seconds   = newEndTicks   / TICKS_PER_SECOND;
            var a1dur = __readBackDur();
            var ok1 = __durMoved(a1dur);
            attempts.push({ method: "tr.start/end.seconds mutation", verified: ok1, resultDurationSeconds: a1dur / TICKS_PER_SECOND });
            if (ok1) return __result({
              set: true, method: "tr.start/end.seconds mutation",
              oldDurationSeconds: oldDurTicks / TICKS_PER_SECOND,
              newDurationSeconds: a1dur / TICKS_PER_SECOND,
              trackIndex: ${args.track_index}, transitionIndex: hitIdx
            });
          } catch(e1) { attempts.push({ method: "tr.start/end.seconds mutation", error: e1.toString() }); }

          // --- Attempt 2: Assign new Time() objects to tr.start / tr.end ---
          try {
            var ts = new Time(); ts.ticks = String(Math.round(newStartTicks));
            var te = new Time(); te.ticks = String(Math.round(newEndTicks));
            hitTr.start = ts;
            hitTr.end   = te;
            var a2dur = __readBackDur();
            var ok2 = __durMoved(a2dur);
            attempts.push({ method: "new Time() object assignment", verified: ok2, resultDurationSeconds: a2dur / TICKS_PER_SECOND });
            if (ok2) return __result({
              set: true, method: "new Time() object assignment",
              oldDurationSeconds: oldDurTicks / TICKS_PER_SECOND,
              newDurationSeconds: a2dur / TICKS_PER_SECOND,
              trackIndex: ${args.track_index}, transitionIndex: hitIdx
            });
          } catch(e2) { attempts.push({ method: "new Time() object assignment", error: e2.toString() }); }

          // --- Attempt 3: QE clip transition properties ---
          try {
            var qeSeq3 = qe.project.getActiveSequence();
            var qeTrack3 = ${trackType === "audio"
              ? `qeSeq3.getAudioTrackAt(${args.track_index})`
              : `qeSeq3.getVideoTrackAt(${args.track_index})`};
            var clipIdx3 = -1;
            for (var c3 = 0; c3 < domTrack.clips.numItems; c3++) {
              if (Math.abs(parseFloat(domTrack.clips[c3].end.ticks) - cutTicks) < frameTicks * 2) { clipIdx3 = c3; break; }
            }
            var tried3 = [];
            if (clipIdx3 >= 0 && qeTrack3) {
              var fr3 = { trackIndex: ${args.track_index}, clipIndex: clipIdx3, trackType: "${trackType}", sequenceId: null };
              var qeClip3 = __getQEClip(fr3);
              if (qeClip3) {
                if (typeof qeClip3.setTransitionDuration === "function") {
                  qeClip3.setTransitionDuration(newDurFrames);
                  tried3.push("qeClip.setTransitionDuration(" + newDurFrames + ")");
                }
                var qeTr3 = null;
                try { qeTr3 = qeClip3.outTransition; } catch(eOT) {}
                if (!qeTr3) { try { qeTr3 = qeClip3.transitionOut; } catch(eTRO) {} }
                if (qeTr3) {
                  if (typeof qeTr3.setDuration === "function") { try { qeTr3.setDuration(newDurFrames); tried3.push("qeTr.setDuration(" + newDurFrames + ")"); } catch(eSD) {} }
                  if (typeof qeTr3.duration !== "undefined") { try { qeTr3.duration = newDurFrames; tried3.push("qeTr.duration=" + newDurFrames); } catch(eDU) {} }
                }
              } else { tried3.push("QE clip not found for clipIdx3=" + clipIdx3); }
            } else { tried3.push("no clip ends at cut point or QE track unavailable"); }
            var a3dur = __readBackDur();
            var ok3 = tried3.length > 0 && __durMoved(a3dur);
            attempts.push({ method: "QE clip transition properties", tried: tried3, verified: ok3, resultDurationSeconds: a3dur / TICKS_PER_SECOND });
            if (ok3) return __result({
              set: true, method: "QE clip transition properties", triedAPIs: tried3,
              oldDurationSeconds: oldDurTicks / TICKS_PER_SECOND,
              newDurationSeconds: a3dur / TICKS_PER_SECOND
            });
          } catch(e3) { attempts.push({ method: "QE clip transition properties", error: e3.toString() }); }

          // --- Attempt 4: Remove + re-add with 3-arg addTransition (works on Premiere < 25.4) ---
          // Note: hitTr reference may become stale after remove; re-find after re-add.
          try {
            var trName4 = "";
            try { trName4 = hitTr.name || hitTr.displayName || ""; } catch(eN4) {}
            if (trName4) {
              var trQE4 = ${trackType === "audio"
                ? `qe.project.getAudioTransitionByName(trName4)`
                : `qe.project.getVideoTransitionByName(trName4)`};
              if (trQE4 && trQE4.name) {
                var clipIdx4 = -1;
                for (var c4 = 0; c4 < domTrack.clips.numItems; c4++) {
                  if (Math.abs(parseFloat(domTrack.clips[c4].end.ticks) - cutTicks) < frameTicks * 2) { clipIdx4 = c4; break; }
                }
                if (clipIdx4 >= 0) {
                  var fr4 = { trackIndex: ${args.track_index}, clipIndex: clipIdx4, trackType: "${trackType}", sequenceId: null };
                  var qeClip4 = __getQEClip(fr4);
                  if (qeClip4) {
                    try { hitTr.remove(false, false); } catch(eRm4) {}
                    // 3-arg: some pre-25.4 builds accept (transition, alignment, durationFrames)
                    try { qeClip4.addTransition(trQE4, 1, newDurFrames); } catch(eA3) {
                      try { qeClip4.addTransition(trQE4, 1); } catch(eA2) {}
                    }
                    // Re-find the transition to read back actual duration
                    var finalDur4 = null;
                    for (var ti4 = 0; ti4 < domTrack.transitions.numItems; ti4++) {
                      var tr4 = domTrack.transitions[ti4];
                      if (!tr4 || !tr4.start || !tr4.end) continue;
                      var s4 = parseFloat(tr4.start.ticks), e4b = parseFloat(tr4.end.ticks), m4 = (s4 + e4b) / 2;
                      if (Math.abs(m4 - cutTicks) < frameTicks * 4 || (cutTicks >= s4 - frameTicks && cutTicks <= e4b + frameTicks)) {
                        finalDur4 = (e4b - s4) / TICKS_PER_SECOND;
                        break;
                      }
                    }
                    var ok4 = finalDur4 !== null && Math.abs(finalDur4 - ${args.duration_seconds}) < (2 / fps + 0.01);
                    attempts.push({ method: "remove + re-add (3-arg addTransition)", transitionName: trName4, finalDurationSeconds: finalDur4, verified: ok4 });
                    if (ok4) return __result({
                      set: true, method: "remove + re-add (qeClip.addTransition 3-arg)",
                      transitionName: trName4,
                      oldDurationSeconds: oldDurTicks / TICKS_PER_SECOND,
                      newDurationSeconds: finalDur4
                    });
                  } else { attempts.push({ method: "remove + re-add (3-arg addTransition)", error: "QE clip not found" }); }
                } else { attempts.push({ method: "remove + re-add (3-arg addTransition)", error: "no clip ends at cut point" }); }
              } else { attempts.push({ method: "remove + re-add (3-arg addTransition)", error: "QE transition not found by name: " + trName4 }); }
            } else { attempts.push({ method: "remove + re-add (3-arg addTransition)", error: "could not read transition name from DOM object" }); }
          } catch(e4) { attempts.push({ method: "remove + re-add (3-arg addTransition)", error: e4.toString() }); }

          // All attempts failed
          return __result({
            set: false,
            blocked: true,
            note: "set_transition_duration: all 4 approaches failed on this Premiere build. " +
              "Premiere 26.x: tr.start/end property setters are no-ops; QE transition duration API not exposed; " +
              "qeClip.addTransition is 2-arg (3rd arg ignored). " +
              "Workaround: drag the transition edge in the Timeline panel, or double-click the transition and set duration in Effect Controls.",
            existingTransitionIndex: hitIdx,
            oldDurationSeconds: oldDurTicks / TICKS_PER_SECOND,
            requestedDurationSeconds: ${args.duration_seconds},
            attempts: attempts
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    remove_transition: {
      description:
        "Remove the transition at the start or end of a clip on the timeline. " +
        "Bug #130 fix: previously gave up after the per-clip DOM probe (`clip.transitionIn/Out.remove()`) failed and returned `removed:false` with note 'API removed in 25.4', missing the working per-track DOM path `track.transitions[i].remove(ripple, alignment)`. The tool now probes that path as Attempt 4 — matches the right transition by clip-boundary tick distance, calls `.remove(false, false)`, and read-back verifies `transitions.numItems` actually decreased. Tester-discovered on a multi-version setup (25.4.1 + 26.2.2 both installed); the host version this works on is pinned in the response `method` field.",
      parameters: {
        type: "object" as const,
        properties: {
          track_type: {
            type: "string",
            enum: ["video", "audio"],
            description: "Track type",
          },
          track_index: { type: "number", description: "Track index (0-based)" },
          clip_index: { type: "number", description: "Clip index on the track" },
          position: {
            type: "string",
            enum: ["start", "end"],
            description: "Which transition to remove (default: start)",
          },
        },
        required: ["track_type", "track_index", "clip_index"],
      },
      handler: async (args: {
        track_type: string;
        track_index: number;
        clip_index: number;
        position?: string;
      }) => {
        const position = args.position || "start";
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          app.enableQE();
          try {
            var qeSeq = qe.project.getActiveSequence();
            var qeTrack = ${
              args.track_type === "video"
                ? `qeSeq.getVideoTrackAt(${args.track_index})`
                : `qeSeq.getAudioTrackAt(${args.track_index})`
            };
            if (!qeTrack) return __error("QE track not found");
            var qeClip = qeTrack.getItemAt(${args.clip_index});
            if (!qeClip) return __error("QE clip not found");

            // 25.4 (Bug #29): qeClip.removeTransition is undefined. Try several alternative
            // signatures discovered across Premiere versions before giving up.
            var atStart = ${position === "start" ? "true" : "false"};
            if (typeof qeClip.removeTransition === "function") {
              qeClip.removeTransition(atStart);
              return __result({ removed: true, position: "${position}", method: "qeClip.removeTransition" });
            }
            if (typeof qeClip.removeTransitionAt === "function") {
              qeClip.removeTransitionAt(atStart ? 0 : 1);
              return __result({ removed: true, position: "${position}", method: "qeClip.removeTransitionAt" });
            }
            // Try DOM transitionIn / transitionOut path
            var domClip = null;
            var domTrack = ${args.track_type === "video"
              ? `seq.videoTracks[${args.track_index}]`
              : `seq.audioTracks[${args.track_index}]`};
            if (domTrack && domTrack.clips && ${args.clip_index} < domTrack.clips.numItems) {
              domClip = domTrack.clips[${args.clip_index}];
            }
            if (domClip) {
              var trProp = atStart ? domClip.transitionIn : domClip.transitionOut;
              if (trProp && typeof trProp.remove === "function") {
                trProp.remove();
                return __result({ removed: true, position: "${position}", method: "DOM transitionIn/Out.remove" });
              }
            }

            // Attempt 4 (Bug #130 — tester-discovered bypass 2026-05-20):
            // Per-track DOM transitions[] survives. Match the right transition by tick
            // distance from the clip boundary, then read-back verify the count dropped.
            if (domClip && domTrack && domTrack.transitions) {
              var boundaryTicks = parseFloat(atStart ? domClip.start.ticks : domClip.end.ticks);
              // seq.timebase is ticks-per-frame; fall back to 30 fps if absent.
              // Default transitions are CENTER-aligned around the boundary, so the
              // endpoint-only tolerance used previously (200 ticks) missed them by
              // billions of ticks. Use one frame of slack and check the boundary
              // sits inside the transition span — covers start/centered/end
              // alignments in one rule.
              var frameTicks = TICKS_PER_SECOND / __getSequenceFps(seq);
              var beforeCount = domTrack.transitions.numItems;
              var hitIndex = -1;
              for (var ti = 0; ti < beforeCount; ti++) {
                var tr = domTrack.transitions[ti];
                if (!tr || !tr.start || !tr.end) continue;
                var trStart = parseFloat(tr.start.ticks);
                var trEnd = parseFloat(tr.end.ticks);
                var trMid = (trStart + trEnd) / 2;
                var matches = (boundaryTicks >= trStart - frameTicks && boundaryTicks <= trEnd + frameTicks)
                  || Math.abs(trMid - boundaryTicks) <= frameTicks
                  || Math.abs(trStart - boundaryTicks) <= frameTicks
                  || Math.abs(trEnd - boundaryTicks) <= frameTicks;
                if (matches) { hitIndex = ti; break; }
              }
              if (hitIndex >= 0) {
                var trHit = domTrack.transitions[hitIndex];
                if (typeof trHit.remove === "function") {
                  try { trHit.remove(false, false); } catch (e4) {
                    return __error("remove_transition Attempt 4 (per-track DOM): " + e4.toString());
                  }
                  if (domTrack.transitions.numItems < beforeCount) {
                    return __result({
                      removed: true,
                      position: "${position}",
                      method: "DOM track.transitions[" + hitIndex + "].remove(false, false)",
                      transitionsBefore: beforeCount,
                      transitionsAfter: domTrack.transitions.numItems
                    });
                  }
                }
              }
            }

            return __result({
              removed: false,
              available: false,
              note: "remove_transition: tried qeClip.removeTransition, qeClip.removeTransitionAt, per-clip DOM transitionIn/Out.remove, and per-track DOM track.transitions[i].remove(false,false) — none succeeded on this Premiere build. Workaround: select the transition in the UI and press Delete."
            });
          } catch (ex) {
            return __error("Failed to remove transition: " + ex.toString());
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    remove_transition_at_time: {
      description:
        "Remove exactly ONE transition at a specific time position on a specific track. " +
        "Surgical alternative to batch_remove_transitions — targets a single track+time pair " +
        "without scanning any other track. Supports both CEP (≤25.x) and UXP (26.x) engines " +
        "with automatic routing. CEP route: walks DOM track.transitions[] on the given track, " +
        "matches by span containment (boundary sits inside [trStart-1frame, trEnd+1frame]), " +
        "calls tr.remove(false,false), and verifies count dropped. UXP route (video only): " +
        "finds the clip whose end (or start) is nearest to time_seconds, calls " +
        "createRemoveVideoTransitionAction(END) then (START) until one succeeds.",
      parameters: {
        type: "object" as const,
        properties: {
          track_index: {
            type: "number",
            description: "0-based track index (video or audio depending on track_type)",
          },
          time_seconds: {
            type: "number",
            description:
              "Sequence-time in seconds of the cut point where the transition lives. " +
              "The transition span must contain (or be within 1 frame of) this time.",
          },
          track_type: {
            type: "string",
            enum: ["video", "audio"],
            description: "Track type (default: video). UXP route only supports video.",
          },
        },
        required: ["track_index", "time_seconds"],
      },
      handler: async (args: {
        track_index: number;
        time_seconds: number;
        track_type?: string;
      }): Promise<CommandResult> => {
        const trackType = args.track_type ?? "video";
        const isAudio = trackType === "audio";

        // CEP path: walk DOM track.transitions[], match by time span containment
        const cepScript = buildToolScript(`
          var __major = 0;
          try { __major = parseInt(String(app.version).split(".")[0], 10) || 0; } catch (eVer) {}
          if (__major >= 26) {
            return __result({ route: "uxp", premiereVersion: (function () { try { return app.version; } catch (e) { return null; } })() });
          }
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          app.enableQE();

          var domTrack = ${isAudio
            ? `seq.audioTracks[${args.track_index}]`
            : `seq.videoTracks[${args.track_index}]`};
          if (!domTrack) return __error("Track not found: ${trackType} index ${args.track_index}");
          if (!domTrack.transitions) return __error("Track has no transitions collection");

          var targetTicks = __secondsToTicks(${args.time_seconds});
          var frameTicks  = TICKS_PER_SECOND / __getSequenceFps(seq);
          var beforeCount = domTrack.transitions.numItems;
          var hitIndex    = -1;
          var hitName     = null;

          for (var ti = 0; ti < beforeCount; ti++) {
            var tr = domTrack.transitions[ti];
            if (!tr || !tr.start || !tr.end) continue;
            var trS = parseFloat(tr.start.ticks);
            var trE = parseFloat(tr.end.ticks);
            var trM = (trS + trE) / 2;
            var matches = (targetTicks >= trS - frameTicks && targetTicks <= trE + frameTicks)
              || Math.abs(trM - targetTicks) <= frameTicks
              || Math.abs(trS - targetTicks) <= frameTicks
              || Math.abs(trE - targetTicks) <= frameTicks;
            if (matches) {
              hitIndex = ti;
              try { hitName = tr.name || tr.displayName || tr.matchName || null; } catch (eN) {}
              break;
            }
          }
          if (hitIndex < 0) return __error(
            "No transition found at time_seconds=${args.time_seconds} on ${trackType} track ${args.track_index}. " +
            "Check the cut point time or use get_transitions_usage_report to inspect the track."
          );

          var hitTr = domTrack.transitions[hitIndex];
          if (typeof hitTr.remove !== "function") {
            return __result({
              removed: false,
              note: "transition.remove() not available on this Premiere build — workaround: select the transition in Timeline and press Delete.",
              trackIndex: ${args.track_index}, trackType: "${trackType}", atSeconds: ${args.time_seconds}, transitionName: hitName
            });
          }
          var removeErr = null;
          try { hitTr.remove(false, false); } catch (eRm) { removeErr = eRm.toString(); }
          if (domTrack.transitions.numItems < beforeCount) {
            return __result({
              route: "cep",
              removed: true,
              method: "DOM track.transitions[" + hitIndex + "].remove(false, false)",
              transitionName: hitName,
              trackIndex: ${args.track_index},
              trackType: "${trackType}",
              atSeconds: ${args.time_seconds},
              transitionsBefore: beforeCount,
              transitionsAfter: domTrack.transitions.numItems
            });
          }
          return __result({
            route: "cep",
            removed: false,
            error: removeErr || "remove() call succeeded but transitions.numItems did not decrease",
            transitionName: hitName,
            trackIndex: ${args.track_index}, trackType: "${trackType}", atSeconds: ${args.time_seconds}
          });
        `);

        const cepRes = await sendCommand(cepScript, bridgeOptions);
        const cepData = (cepRes?.data as Record<string, unknown> | undefined) ?? undefined;
        if (cepRes?.success === false || !cepData || cepData.route !== "uxp") {
          return cepRes;
        }

        // 26.x host → UXP engine (video only)
        if (isAudio) {
          return {
            success: true,
            data: {
              routedVia: "uxp (Premiere 26.x)",
              premiereVersion: cepData.premiereVersion,
              removed: false,
              note: "track_type:'audio' on Premiere 26.x — UXP exposes no audio-transition removal API. Open the project in Premiere 25.4.x and re-run, or delete the transition manually in the Timeline.",
            },
          };
        }

        const uxpCode = `
  const TT = ppro.Constants.TrackItemType;
  const POS = ppro.Constants.TransitionPosition;
  const project = await getProject();
  const seq = await getSequence();
  const vCount = await seq.getVideoTrackCount();
  if (${args.track_index} >= vCount) return __error("Video track index ${args.track_index} out of range (sequence has " + vCount + " tracks)");
  const tr = await seq.getVideoTrack(${args.track_index});
  const clips = await tr.getTrackItems(TT.CLIP, false);
  const beforeItems = await tr.getTrackItems(TT.TRANSITION, false);
  const targetSec = ${args.time_seconds};
  // Find clip whose end or start is nearest to targetSec (within 1s tolerance)
  let bestClip = null, bestDist = Infinity;
  for (const c of clips) {
    const startSec = c.start.seconds;
    const endSec   = c.end.seconds;
    const dEnd   = Math.abs(endSec   - targetSec);
    const dStart = Math.abs(startSec - targetSec);
    const d = Math.min(dEnd, dStart);
    if (d < bestDist) { bestDist = d; bestClip = c; }
  }
  if (!bestClip || bestDist > 2) return __error("No clip near time_seconds=${args.time_seconds} on V${args.track_index + 1} (closest was " + bestDist.toFixed(3) + "s away). Check the cut point time.");
  let removed = false;
  for (const pos of [POS.END, POS.START]) {
    try {
      runTransaction(project, "MCP remove video transition at time", (ca) =>
        ca.addAction(bestClip.createRemoveVideoTransitionAction(pos)));
      removed = true; break;
    } catch (e) {}
  }
  const afterItems = await tr.getTrackItems(TT.TRANSITION, false);
  const actuallyRemoved = afterItems.length < beforeItems.length;
  return __result({
    engine: "uxp",
    removed: actuallyRemoved,
    trackIndex: ${args.track_index},
    trackType: "video",
    atSeconds: targetSec,
    transitionsBefore: beforeItems.length,
    transitionsAfter: afterItems.length,
    note: actuallyRemoved ? "Transition removed." : "createRemoveVideoTransitionAction ran but transition count did not decrease — it may already have been absent."
  });`;

        const uxpRes = await sendUxpCommand(buildUxpScript(uxpCode), { timeoutMs: bridgeOptions.timeoutMs });
        const uxpData = (uxpRes?.data as Record<string, unknown> | undefined) ?? undefined;
        return {
          ...uxpRes,
          data: {
            routedVia: "uxp (Premiere 26.x)",
            premiereVersion: cepData.premiereVersion,
            ...(uxpData ?? {}),
          },
        };
      },
    },

    get_transition_at_cut: {
      description:
        "Inspect the transition that exists at (or near) a specific cut point on a track. " +
        "Returns: transition name, start/end/duration in seconds, the outgoing and incoming " +
        "clip names, inferred alignment (center/start_at_cut/end_at_cut), and a " +
        "drift_suspected flag when the transition's center doesn't match the actual cut. " +
        "Useful for QC across any project type: verify chapter transitions in documentaries, " +
        "check timing in TVCs, audit batch-applied transitions in YouTube edits. " +
        "On Premiere 26.x the DOM transitions[] collection is empty — the tool returns a " +
        "note explaining the limitation and suggests using list_sequence_tracks for a count.",
      parameters: {
        type: "object" as const,
        properties: {
          track_index: {
            type: "number",
            description: "0-based track index.",
          },
          time_seconds: {
            type: "number",
            description: "Sequence-time in seconds near the cut. The tool matches the first transition whose span contains this time (within 1 frame of tolerance).",
          },
          track_type: {
            type: "string",
            enum: ["video", "audio"],
            description: "Track type (default: video).",
          },
        },
        required: ["track_index", "time_seconds"],
      },
      handler: async (args: {
        track_index: number;
        time_seconds: number;
        track_type?: string;
      }) => {
        const trackType = args.track_type ?? "video";
        const isAudio = trackType === "audio";

        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          app.enableQE();

          var domTrack = ${isAudio
            ? `seq.audioTracks[${args.track_index}]`
            : `seq.videoTracks[${args.track_index}]`};
          if (!domTrack) return __error("Track not found: ${trackType} index ${args.track_index}");

          var major = 0;
          try { major = parseInt(String(app.version).split(".")[0], 10) || 0; } catch(eV) {}

          if (!domTrack.transitions || domTrack.transitions.numItems === 0) {
            return __result({
              found: false,
              trackIndex: ${args.track_index},
              trackType: "${trackType}",
              atSeconds: ${args.time_seconds},
              premiereVersion: (function() { try { return app.version; } catch(e) { return null; } })(),
              note: major >= 26
                ? "Premiere 26.x: DOM transitions[] is empty — ExtendScript cannot enumerate existing transitions. " +
                  "Use the Timeline UI to inspect, or use remove_transition_at_time (UXP route) to verify existence."
                : "No transitions on this track."
            });
          }

          var targetTicks = __secondsToTicks(${args.time_seconds});
          var fps = __getSequenceFps(seq);
          var frameTicks = TICKS_PER_SECOND / fps;

          // Find transition whose span contains the target time (±1 frame tolerance)
          var hitTr = null, hitIdx = -1;
          for (var ti = 0; ti < domTrack.transitions.numItems; ti++) {
            var tr = domTrack.transitions[ti];
            if (!tr || !tr.start || !tr.end) continue;
            var trS = parseFloat(tr.start.ticks);
            var trE = parseFloat(tr.end.ticks);
            if (targetTicks >= trS - frameTicks && targetTicks <= trE + frameTicks) {
              hitTr = tr; hitIdx = ti; break;
            }
          }

          if (!hitTr) {
            // Build context: list all transition positions on this track to help the user
            var nearby = [];
            for (var ni = 0; ni < domTrack.transitions.numItems; ni++) {
              var ntr = domTrack.transitions[ni];
              if (!ntr || !ntr.start || !ntr.end) continue;
              var nS = __ticksToSeconds(ntr.start.ticks);
              var nE = __ticksToSeconds(ntr.end.ticks);
              if (Math.abs((nS + nE) / 2 - ${args.time_seconds}) < 10) {
                var nName = null;
                try { nName = ntr.name || ntr.displayName || ntr.matchName; } catch(eNN) {}
                nearby.push({ name: nName, startSeconds: nS, endSeconds: nE, centerSeconds: (nS + nE) / 2 });
              }
            }
            return __result({
              found: false,
              trackIndex: ${args.track_index},
              trackType: "${trackType}",
              atSeconds: ${args.time_seconds},
              totalTransitionsOnTrack: domTrack.transitions.numItems,
              nearbyTransitions: nearby,
              note: "No transition found within 1 frame of time_seconds=${args.time_seconds}. " +
                "Check nearbyTransitions[] for close candidates (within ±10s)."
            });
          }

          var trName = null;
          try { trName = hitTr.name || hitTr.displayName || hitTr.matchName; } catch(eN) {}
          var startSec = __ticksToSeconds(hitTr.start.ticks);
          var endSec   = __ticksToSeconds(hitTr.end.ticks);
          var durSec   = endSec - startSec;
          var midSec   = (startSec + endSec) / 2;

          // Find the clip whose END is near the transition (outgoing clip)
          // and the clip whose START is near the transition (incoming clip).
          // A clip "participates" if its boundary sits inside the transition span (±1 frame).
          var outgoing = null, incoming = null;
          for (var c = 0; c < domTrack.clips.numItems; c++) {
            var cl = domTrack.clips[c];
            var clE = __ticksToSeconds(cl.end.ticks);
            var clS = __ticksToSeconds(cl.start.ticks);
            if (clE >= startSec - 1/fps && clE <= endSec + 1/fps) {
              outgoing = { name: cl.name, endSeconds: clE, clipIndex: c };
            }
            if (clS >= startSec - 1/fps && clS <= endSec + 1/fps) {
              incoming = { name: cl.name, startSeconds: clS, clipIndex: c };
            }
          }

          // Infer alignment from cut position inside the transition span
          // Cut = outgoing clip end (or incoming clip start — they should match)
          var cutSec = outgoing ? outgoing.endSeconds : (incoming ? incoming.startSeconds : midSec);
          var distFromTransStart = cutSec - startSec;  // how far from transition START to actual cut
          var distFromTransEnd   = endSec - cutSec;    // how far from actual cut to transition END
          var tolerance = 2 / fps;  // within 2 frames → consider "at edge"
          var inferredAlignment = "center";
          if (distFromTransStart <= tolerance) inferredAlignment = "start_at_cut";
          else if (distFromTransEnd <= tolerance) inferredAlignment = "end_at_cut";

          // Drift suspected if cut is >15% of duration away from the middle
          var driftSuspected = Math.abs(midSec - cutSec) > durSec * 0.15;

          return __result({
            found: true,
            transitionIndex: hitIdx,
            name: trName,
            startSeconds: Math.round(startSec * 1000) / 1000,
            endSeconds:   Math.round(endSec   * 1000) / 1000,
            durationSeconds: Math.round(durSec * 1000) / 1000,
            cutAtSeconds:   Math.round(cutSec  * 1000) / 1000,
            inferredAlignment: inferredAlignment,
            driftSuspected: driftSuspected,
            outgoingClip: outgoing,
            incomingClip: incoming,
            trackIndex: ${args.track_index},
            trackType: "${trackType}",
            totalTransitionsOnTrack: domTrack.transitions.numItems,
            note: driftSuspected
              ? "Drift suspected: cut is not centered in the transition span. Run force_transition_alignment to fix."
              : "Transition appears correctly placed."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    force_transition_alignment: {
      description:
        "Add a video transition at a cut point with EXPLICIT alignment control. " +
        "Solves the QE DOM drift bug: when a clip has no OUT handle, addTransition(transQE, 1) " +
        "ignores the specified cut_point and drifts to a different cut that has handles on both sides. " +
        "Fix strategy: choose the anchor clip based on alignment, not blindly use the outgoing clip. " +
        "• 'start_at_cut' (default): anchor to INCOMING clip (after the cut), call addTransition(transQE, 0). " +
        "   Use this when the outgoing clip has no OUT handle. The transition begins exactly at the cut. " +
        "• 'end_at_cut': anchor to OUTGOING clip (before the cut), call addTransition(transQE, 1). " +
        "   Use this when the incoming clip has no IN handle. The transition ends at the cut. " +
        "• 'center': anchor to outgoing clip (fallback: incoming), call addTransition(transQE, 1). " +
        "   Premiere QE auto-centers when both clips have handles. " +
        "Also probes the newer QE DOM API addTransitionToInPoint/addTransitionToOutPoint(effect, alignEnum, duration) " +
        "where alignEnum: 0=center, 1=startAtCut, 2=endAtCut — available on some Premiere 26.x builds. " +
        "On Premiere 26.x (version >= 26), also routes to UXP createAddVideoTransitionAction(POS.START/END). " +
        "Response includes which_anchor, which_api, and attempts[] so you can diagnose drift root cause.",
      parameters: {
        type: "object" as const,
        properties: {
          transition_name: {
            type: "string",
            description: "Exact name of the transition (e.g. 'Impact C-Push', 'Cross Dissolve')",
          },
          track_index: {
            type: "number",
            description: "0-based video track index",
          },
          cut_point_seconds: {
            type: "number",
            description: "Sequence-time (seconds) of the cut. The tool finds clips whose end or start matches this time within 2 frames.",
          },
          alignment: {
            type: "string",
            enum: ["center", "start_at_cut", "end_at_cut"],
            description:
              "Transition placement relative to the cut. " +
              "'start_at_cut' (default): transition begins at the cut — anchor to INCOMING clip (before-cut clip has no OUT handle case). " +
              "'end_at_cut': transition ends at the cut — anchor to OUTGOING clip. " +
              "'center': centered on cut (default Premiere behavior when both clips have handles).",
          },
          duration_seconds: {
            type: "number",
            description: "Duration in seconds. Passed to new API if available; ignored by Premiere 25.4+ legacy addTransition.",
          },
        },
        required: ["transition_name", "track_index", "cut_point_seconds"],
      },
      handler: async (args: {
        transition_name: string;
        track_index: number;
        cut_point_seconds: number;
        alignment?: string;
        duration_seconds?: number;
      }): Promise<CommandResult> => {
        const alignment = args.alignment ?? "start_at_cut";
        const duration = args.duration_seconds ?? 1.0;

        // CEP path: probe new API first, fall back to legacy addTransition with strategic anchor
        const cepScript = buildToolScript(`
          var __major = 0;
          try { __major = parseInt(String(app.version).split(".")[0], 10) || 0; } catch (eVer) {}
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var transQE = qe.project.getVideoTransitionByName("${escapeForExtendScript(args.transition_name)}");
          if (!transQE || !transQE.name) return __error("Transition not found: ${escapeForExtendScript(args.transition_name)}");

          var domTrack = seq.videoTracks[${args.track_index}];
          if (!domTrack) return __error("DOM video track not found");

          var cutTicks = __secondsToTicks(${args.cut_point_seconds});
          var fps = __getSequenceFps(seq);
          var frameTicks = TICKS_PER_SECOND / fps;
          var durationFrames = Math.round(${duration} * fps);

          // Find both clips around the cut
          var outgoingIdx = -1;  // clip whose END ≈ cut (before cut)
          var incomingIdx = -1;  // clip whose START ≈ cut (after cut)
          for (var c = 0; c < domTrack.clips.numItems; c++) {
            var cl = domTrack.clips[c];
            if (Math.abs(parseFloat(cl.end.ticks) - cutTicks) < frameTicks * 2) outgoingIdx = c;
            if (Math.abs(parseFloat(cl.start.ticks) - cutTicks) < frameTicks * 2) incomingIdx = c;
          }

          var alignment = "${alignment}";

          // Determine which clip to anchor to + legacy addTransition alignment arg
          // KEY INSIGHT: for start_at_cut, use INCOMING clip (alignment=0) to avoid
          // QE drift when outgoing clip has no OUT handle.
          var anchorIdx = -1;
          var legacyAlign = 1;
          var anchorSide = "";
          if (alignment === "start_at_cut") {
            anchorIdx = incomingIdx >= 0 ? incomingIdx : outgoingIdx;
            legacyAlign = (anchorIdx === incomingIdx) ? 0 : 1;
            anchorSide = anchorIdx === incomingIdx ? "incoming_clip" : "outgoing_clip_fallback";
          } else if (alignment === "end_at_cut") {
            anchorIdx = outgoingIdx >= 0 ? outgoingIdx : incomingIdx;
            legacyAlign = (anchorIdx === outgoingIdx) ? 1 : 0;
            anchorSide = anchorIdx === outgoingIdx ? "outgoing_clip" : "incoming_clip_fallback";
          } else {
            // center: try outgoing first
            anchorIdx = outgoingIdx >= 0 ? outgoingIdx : incomingIdx;
            legacyAlign = (anchorIdx === outgoingIdx) ? 1 : 0;
            anchorSide = anchorIdx === outgoingIdx ? "outgoing_clip" : "incoming_clip_fallback";
          }

          if (anchorIdx < 0) return __error(
            "No clip found at cut_point_seconds=${args.cut_point_seconds} on track ${args.track_index}. " +
            "outgoingIdx=" + outgoingIdx + " incomingIdx=" + incomingIdx
          );

          var fakeResult = { trackIndex: ${args.track_index}, clipIndex: anchorIdx, trackType: "video", clip: domTrack.clips[anchorIdx] };
          var qeClip = __getQEClip(fakeResult);
          if (!qeClip) return __error("QE clip not found for anchor clip index=" + anchorIdx);

          // alignEnum for new API: 0=center, 1=startAtCut, 2=endAtCut
          var newApiAlignEnum = (alignment === "center") ? 0 : (alignment === "start_at_cut") ? 1 : 2;
          var attempts = [];
          var anchorClipName = domTrack.clips[anchorIdx].name || ("clip[" + anchorIdx + "]");

          // Attempt 1: New QE API — addTransitionToInPoint / addTransitionToOutPoint
          // (available on some Premiere 26.x builds — probe before calling)
          if (alignment !== "end_at_cut") {
            if (typeof qeClip.addTransitionToInPoint === "function") {
              try {
                qeClip.addTransitionToInPoint(transQE, newApiAlignEnum, durationFrames);
                return __result({
                  route: "cep", added: true, method: "addTransitionToInPoint",
                  alignEnum: newApiAlignEnum, alignment: alignment,
                  anchor: anchorSide, anchorClip: anchorClipName,
                  trackIndex: ${args.track_index}, atSeconds: ${args.cut_point_seconds}
                });
              } catch(e1) { attempts.push({ method: "addTransitionToInPoint", error: e1.toString() }); }
            } else {
              attempts.push({ method: "addTransitionToInPoint", available: false });
            }
          } else {
            if (typeof qeClip.addTransitionToOutPoint === "function") {
              try {
                qeClip.addTransitionToOutPoint(transQE, newApiAlignEnum, durationFrames);
                return __result({
                  route: "cep", added: true, method: "addTransitionToOutPoint",
                  alignEnum: newApiAlignEnum, alignment: alignment,
                  anchor: anchorSide, anchorClip: anchorClipName,
                  trackIndex: ${args.track_index}, atSeconds: ${args.cut_point_seconds}
                });
              } catch(e1) { attempts.push({ method: "addTransitionToOutPoint", error: e1.toString() }); }
            } else {
              attempts.push({ method: "addTransitionToOutPoint", available: false });
            }
          }

          // Attempt 2: Legacy qeClip.addTransition(effect, legacyAlign)
          // With strategic anchor (incoming for start_at_cut) this avoids QE drift.
          try {
            qeClip.addTransition(transQE, legacyAlign);
            return __result({
              route: "cep", added: true, method: "addTransition (legacy)",
              legacyAlignment: legacyAlign, alignment: alignment,
              anchor: anchorSide, anchorClip: anchorClipName,
              outgoingIdx: outgoingIdx, incomingIdx: incomingIdx,
              trackIndex: ${args.track_index}, atSeconds: ${args.cut_point_seconds},
              attempts: attempts,
              note: "Used legacy 2-arg addTransition with strategic anchor to avoid QE drift. " +
                    "addTransitionToInPoint/OutPoint: " + (attempts.length > 0 ? attempts[0].available === false ? "not available" : "threw error" : "not tried")
            });
          } catch(e2) { attempts.push({ method: "addTransition (legacy)", error: e2.toString() }); }

          // All CEP paths failed — if Premiere 26.x, signal UXP route
          if (__major >= 26) {
            return __result({ route: "uxp", premiereVersion: (function() { try { return app.version; } catch(e) { return null; } })(), attempts: attempts });
          }

          return __error("force_transition_alignment: all approaches failed. attempts=" + JSON.stringify(attempts));
        `);

        const cepRes = await sendCommand(cepScript, bridgeOptions);
        const cepData = (cepRes?.data as Record<string, unknown> | undefined) ?? undefined;
        if (cepRes?.success === false || !cepData || cepData.route !== "uxp") {
          return cepRes;
        }

        // Premiere 26.x — UXP engine
        const POS_MAP: Record<string, string> = {
          "start_at_cut": "POS.START",  // transition at incoming clip's head
          "end_at_cut": "POS.END",      // transition at outgoing clip's tail
          "center": "POS.END",          // default: use outgoing clip's tail (QE centers when handles allow)
        };
        // For start_at_cut we anchor to INCOMING clip (START), for others OUTGOING (END)
        const uxpPos = POS_MAP[alignment] ?? "POS.END";
        // Find which clip to target in UXP: incoming clip (START) or outgoing clip (END)
        const findByCutSide = alignment === "start_at_cut"
          ? `Math.abs(c.start.seconds - targetSec)`   // incoming clip
          : `Math.abs(c.end.seconds   - targetSec)`;  // outgoing clip

        const uxpCode = `
  const TT = ppro.Constants.TrackItemType;
  const POS = ppro.Constants.TransitionPosition;
  const project = await getProject();
  const seq = await getSequence();
  const vCount = await seq.getVideoTrackCount();
  if (${args.track_index} >= vCount) return __error("Video track index out of range");
  const tr = await seq.getVideoTrack(${args.track_index});
  const clips = await tr.getTrackItems(TT.CLIP, false);
  const targetSec = ${args.cut_point_seconds};
  const alignment = ${JSON.stringify(alignment)};
  let bestClip = null, bestDist = Infinity;
  for (const c of clips) {
    const d = ${findByCutSide};
    if (d < bestDist) { bestDist = d; bestClip = c; }
  }
  if (!bestClip || bestDist > 1.0) return __error("No clip near cut_point_seconds=${args.cut_point_seconds} (closest=" + bestDist.toFixed(3) + "s). Check time or track.");
  const transitionsBefore = (await tr.getTrackItems(TT.TRANSITION, false)).length;
  let added = false;
  const addPos = alignment === "start_at_cut" ? POS.START : POS.END;
  try {
    runTransaction(project, "MCP force_transition_alignment", (ca) =>
      ca.addAction(bestClip.createAddVideoTransitionAction(addPos)));
    added = true;
  } catch (eAdd) {
    return __error("createAddVideoTransitionAction failed: " + eAdd.toString());
  }
  const transitionsAfter = (await tr.getTrackItems(TT.TRANSITION, false)).length;
  return __result({
    engine: "uxp", added: added,
    transitionsBefore: transitionsBefore, transitionsAfter: transitionsAfter,
    alignment: alignment, addPos: alignment === "start_at_cut" ? "START" : "END",
    trackIndex: ${args.track_index}, atSeconds: targetSec,
    note: transitionsAfter > transitionsBefore ? "Transition added via UXP." : "createAddVideoTransitionAction ran but transition count did not increase."
  });`;

        const uxpRes = await sendUxpCommand(buildUxpScript(uxpCode), { timeoutMs: bridgeOptions.timeoutMs });
        const uxpData = (uxpRes?.data as Record<string, unknown> | undefined) ?? undefined;
        return {
          ...uxpRes,
          data: {
            routedVia: "uxp (Premiere 26.x)",
            premiereVersion: cepData.premiereVersion,
            cepAttempts: cepData.attempts,
            ...(uxpData ?? {}),
          },
        };
      },
    },

    batch_remove_transitions: {
      description:
        "Bulk-remove transitions from a sequence — the batch counterpart to remove_transition, with AUTOMATIC host routing so one tool works on every Premiere build. " +
        "It first probes app.version, then dispatches: " +
        "• Premiere ≤ 25.x → CEP/DOM engine: walks each track's DOM transitions[] HIGH→LOW and calls track.transitions[i].remove(false,false) " +
        "(ripple=false, clip positions unchanged), read-back verifying transitions.numItems dropped. Handles BOTH video and audio (e.g. Constant Power crossfades), " +
        "and supports the `transition_name` filter and `sequence_id`. " +
        "• Premiere ≥ 26.x → UXP engine: the DOM transitions collection is empty on 26.x, so it routes to ppro TrackItem.createRemoveVideoTransitionAction (live-verified), " +
        "enumerating via getTrackItems(TRANSITION). This engine is VIDEO ONLY — Premiere 26.x exposes no audio-transition removal API, so audio crossfades are reported as unsupported " +
        "(open the project in 25.4.x to clear those). On the 26.x route, `position` ('start'|'end'|'both') and `video_tracks` apply; `transition_name`/`sequence_id` are ignored (UXP active-sequence, no name metadata). " +
        "Set `dry_run:true` on either route to preview without removing. The response includes `routedVia` so you know which engine ran. DESTRUCTIVE when dry_run is false. " +
        "NOTE: the 26.x route needs the UXP Executor panel running.",
      parameters: {
        type: "object" as const,
        properties: {
          track_type: {
            type: "string",
            enum: ["video", "audio"],
            description: "Restrict removal to this track type. Omit to sweep BOTH. NOTE: audio is only removable on the ≤25.x (CEP) route — on the 26.x (UXP) route audio crossfades are unsupported.",
          },
          transition_name: {
            type: "string",
            description:
              "Only remove transitions whose name matches this (case-insensitive, exact), e.g. 'Cross Dissolve', 'Constant Power'. " +
              "Applies on the ≤25.x (CEP) route only; ignored on the 26.x (UXP) route (no name metadata). Omit to remove every transition.",
          },
          sequence_id: {
            type: "string",
            description: "Sequence name or ID (≤25.x route only; the 26.x route uses the active sequence). Default: active sequence.",
          },
          position: {
            type: "string",
            enum: ["start", "end", "both"],
            description: "26.x (UXP) route only: which side of each clip to clear — 'end', 'start', or 'both' (default). Ignored on the ≤25.x route (it removes whole transitions).",
          },
          video_tracks: {
            type: "array",
            items: { type: "number" },
            description: "26.x (UXP) route only: 0-based video track indices to limit the sweep to (e.g. [0,1] = V1+V2). Omit to sweep all video tracks.",
          },
          dry_run: {
            type: "boolean",
            description:
              "If true, do NOT remove anything — preview what WOULD be removed (CEP route: full list; UXP route: per-track counts). Default false.",
          },
        },
      },
      handler: async (args: {
        track_type?: string;
        transition_name?: string;
        sequence_id?: string;
        position?: string;
        video_tracks?: number[];
        dry_run?: boolean;
      }): Promise<CommandResult> => {
        const seqResolve = args.sequence_id
          ? `var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}"); if (!seq) return __error("Sequence not found: ${escapeForExtendScript(args.sequence_id)}");`
          : `var seq = app.project.activeSequence; if (!seq) return __error("No active sequence");`;
        const nameFilter =
          typeof args.transition_name === "string" && args.transition_name.length > 0
            ? `"${escapeForExtendScript(args.transition_name)}".toLowerCase()`
            : "null";
        const sweepVideo = args.track_type !== "audio";
        const sweepAudio = args.track_type !== "video";
        const dryRun = args.dry_run === true;

        // CEP/DOM engine, version-gated: on Premiere 26.x the DOM transitions
        // collection is empty, so bail early with route:"uxp" and let the handler
        // dispatch to the UXP engine below. On ≤25.x, run the full DOM sweep here.
        const script = buildToolScript(`
          var __major = 0;
          try { __major = parseInt(String(app.version).split(".")[0], 10) || 0; } catch (eVer) {}
          if (__major >= 26) {
            return __result({ route: "uxp", premiereVersion: (function () { try { return app.version; } catch (e) { return null; } })() });
          }
          ${seqResolve}
          app.enableQE();

          var wantName = ${nameFilter};
          var dryRun = ${dryRun ? "true" : "false"};
          var removed = [];
          var failed = [];
          var scanned = 0;
          var byType = {};

          function __r3(n) { return Math.round(n * 1000) / 1000; }

          // Walk a track collection, removing matching transitions HIGH->LOW so the
          // live shrink of transitions[] never shifts an index we haven't visited yet.
          function sweep(coll, prefix, kind) {
            for (var t = 0; t < coll.numTracks; t++) {
              var tr = coll[t];
              if (!tr || !tr.transitions) continue;
              for (var x = tr.transitions.numItems - 1; x >= 0; x--) {
                var trn = tr.transitions[x];
                if (!trn) continue;
                var nm = null;
                try { nm = trn.name; } catch (e) {}
                if (nm === null) { try { nm = trn.matchName; } catch (e2) {} }
                if (nm === null) nm = "(unknown)";
                scanned++;
                if (wantName !== null && String(nm).toLowerCase() !== wantName) continue;

                var startSec = null;
                try { startSec = __r3(__ticksToSeconds(trn.start.ticks)); } catch (e3) {}
                var entry = { track: prefix + (t + 1), trackType: kind, name: nm, startSeconds: startSec };

                if (dryRun) {
                  byType[nm] = (byType[nm] || 0) + 1;
                  removed.push(entry);
                  continue;
                }

                if (typeof trn.remove !== "function") {
                  entry.error = "transition has no remove() method on this build";
                  failed.push(entry);
                  continue;
                }
                var cntBefore = tr.transitions.numItems;
                var err = null;
                try { trn.remove(false, false); } catch (eRm) { err = eRm.toString(); }
                if (tr.transitions.numItems < cntBefore) {
                  byType[nm] = (byType[nm] || 0) + 1;
                  removed.push(entry);
                } else {
                  entry.error = err || "remove() did not reduce transitions.numItems (no-op on this build)";
                  failed.push(entry);
                }
              }
            }
          }

          if (${sweepVideo ? "true" : "false"}) sweep(seq.videoTracks, "V", "video");
          if (${sweepAudio ? "true" : "false"}) sweep(seq.audioTracks, "A", "audio");

          // Host-limitation guard: if the DOM exposes ZERO transitions on every scanned
          // track yet the sequence visibly has them, this is the Premiere 26.x scripting
          // regression — track.transitions is empty and the QE transition API returns only
          // blank phantoms (same root cause documented in set_transition_duration /
          // remove_transition). Don't masquerade an empty sweep as "success"; tell the truth.
          var hostLimited = (scanned === 0);

          return __result({
            route: "cep",
            premiereVersion: (function () { try { return app.version; } catch (e) { return null; } })(),
            sequence: seq.name,
            sequenceId: seq.sequenceID,
            dryRun: dryRun,
            hostLimitation: hostLimited,
            trackTypeFilter: ${args.track_type ? `"${args.track_type}"` : "null"},
            transitionNameFilter: ${nameFilter === "null" ? "null" : `"${escapeForExtendScript(args.transition_name as string)}"`},
            transitionsScanned: scanned,
            matched: removed.length + failed.length,
            removedCount: dryRun ? 0 : removed.length,
            wouldRemoveCount: dryRun ? removed.length : 0,
            failedCount: failed.length,
            byType: byType,
            removed: removed,
            failed: failed,
            note: hostLimited
              ? "BLOCKED on this host: ExtendScript sees 0 timeline transitions (DOM track.transitions is empty; QE exposes only blank phantoms). This is the Premiere 26.x scripting regression — if the timeline visibly has transitions, they CANNOT be enumerated or removed via script on this build. Workarounds: (1) open the same project in Premiere 25.4.x, where track.transitions is populated, and re-run this tool; (2) remove them manually in the Timeline (select the transition + Delete)."
              : (dryRun
                ? "DRY RUN — nothing was removed. Re-run with dry_run:false (or omit it) to apply."
                : (failed.length
                    ? "Some transitions could not be removed on this Premiere build — see failed[]. Workaround: select them in the Timeline and press Delete."
                    : "All matching transitions removed (ripple=false, clip positions unchanged)."))
          });
        `);

        const cepRes = await sendCommand(script, bridgeOptions);
        const cepData = (cepRes?.data as Record<string, unknown> | undefined) ?? undefined;
        // ≤25.x host (or a CEP error): the CEP engine already did the work — return as-is.
        if (cepRes?.success === false || !cepData || cepData.route !== "uxp") {
          return cepRes;
        }
        const premiereVersion = cepData.premiereVersion ?? null;

        // --- 26.x host → UXP engine (VIDEO only) ---
        if (args.track_type === "audio") {
          return {
            success: true,
            data: {
              routedVia: "uxp (Premiere 26.x)",
              premiereVersion,
              dryRun,
              scope: "audio-unsupported",
              removedCount: 0,
              note:
                "track_type:'audio' requested, but Premiere 26.x exposes NO audio-transition removal API via UXP (audio crossfades like Constant Power can't be removed by script on 26.x). " +
                "Open the project in Premiere 25.4.x and re-run to clear audio crossfades, or delete them in the Timeline.",
            },
          };
        }

        const position = args.position ?? "both";
        const tracksArg = args.video_tracks ? JSON.stringify(args.video_tracks) : "null";
        const uxpCode = `
    const __position = ${JSON.stringify(position)};
    const __tracksArg = ${tracksArg};
    const __dryRun = ${dryRun ? "true" : "false"};
    const TT = ppro.Constants.TrackItemType;
    const POS = ppro.Constants.TransitionPosition;
    const project = await getProject();
    const seq = await getSequence();
    const vCount = await seq.getVideoTrackCount();
    let tracks = [];
    if (__tracksArg) { tracks = __tracksArg.filter((i) => i >= 0 && i < vCount); }
    else { for (let i = 0; i < vCount; i++) tracks.push(i); }
    if (!tracks.length) return __error("No valid video tracks to scan (sequence has " + vCount + " video tracks).");

    if (__dryRun) {
      const perTrack = [];
      let total = 0;
      for (const ti of tracks) {
        const cnt = (await (await seq.getVideoTrack(ti)).getTrackItems(TT.TRANSITION, false)).length;
        if (cnt) perTrack.push({ track: "V" + (ti + 1), transitions: cnt });
        total += cnt;
      }
      return __result({ engine: "uxp", sequence: seq.name, dryRun: true, scope: "video-only", videoTracksScanned: tracks.map((i) => "V" + (i + 1)), transitionsFound: total, perTrack: perTrack, note: "DRY RUN — nothing removed. Per-track counts are reliable; per-transition metadata is not exposed by UXP TRANSITION getters on 26.x. VIDEO only — audio crossfades need Premiere 25.4.x." });
    }

    const doEnd = __position === "end" || __position === "both";
    const doStart = __position === "start" || __position === "both";
    let attempts = 0;
    const perTrack = [];
    for (const ti of tracks) {
      const tr = await seq.getVideoTrack(ti);
      const clips = await tr.getTrackItems(TT.CLIP, false);
      const before = (await tr.getTrackItems(TT.TRANSITION, false)).length;
      for (const c of clips) {
        if (doEnd) { attempts++; try { runTransaction(project, "MCP remove video transition", (ca) => ca.addAction(c.createRemoveVideoTransitionAction(POS.END))); } catch (e) {} }
        if (doStart) { attempts++; try { runTransaction(project, "MCP remove video transition", (ca) => ca.addAction(c.createRemoveVideoTransitionAction(POS.START))); } catch (e) {} }
      }
      const after = (await tr.getTrackItems(TT.TRANSITION, false)).length;
      perTrack.push({ track: "V" + (ti + 1), before: before, after: after, removed: before - after });
    }
    const removedTotal = perTrack.reduce((s, t) => s + t.removed, 0);
    const remaining = perTrack.reduce((s, t) => s + t.after, 0);
    return __result({ engine: "uxp", sequence: seq.name, dryRun: false, scope: "video-only", position: __position, videoTracksScanned: tracks.map((i) => "V" + (i + 1)), removeAttempts: attempts, transitionsBefore: removedTotal + remaining, removedTotal: removedTotal, remaining: remaining, perTrack: perTrack, note: remaining > 0 ? "Some video transitions remain — re-run or widen 'position' to 'both'." : "All video transitions removed on the scanned tracks." });`;

        const uxpRes = await sendUxpCommand(buildUxpScript(uxpCode), { timeoutMs: bridgeOptions.timeoutMs });
        const uxpData = (uxpRes?.data as Record<string, unknown> | undefined) ?? undefined;
        return {
          ...uxpRes,
          data: {
            routedVia: "uxp (Premiere 26.x)",
            premiereVersion,
            ...(uxpData ?? {}),
            audioNote:
              args.track_type === "video"
                ? undefined
                : "Audio crossfades (if present) were NOT removed — UXP can't touch them on 26.x. Use Premiere 25.4.x for audio crossfades.",
          },
        };
      },
    },
  };
}
