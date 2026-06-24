import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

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
  };
}
