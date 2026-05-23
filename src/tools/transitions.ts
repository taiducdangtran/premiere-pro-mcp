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
                  try {
                    addK(t0, 0);
                    addK(t1, ${duckDb});
                    addK(t2, 0);
                    duckResult = { applied: true, clipName: bgmClip.name, keyframes: [{ time: t0, level: 0 }, { time: t1, level: ${duckDb} }, { time: t2, level: 0 }] };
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
              var frameTicks = seq.timebase ? parseFloat(seq.timebase) : (TICKS_PER_SECOND / 30);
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
