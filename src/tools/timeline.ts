import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getTimelineTools(bridgeOptions: BridgeOptions) {
  return {
    add_to_timeline: {
      description: "Add a project item (clip) to the timeline at a specific position. " +
        "IMPORTANT: track_index is REQUIRED — do not omit it. Premiere compositing stacks from bottom (V1=index 0) to top; " +
        "a clip on V1 is hidden behind any clip on V2/V3/etc. Omitting track_index previously defaulted to 0 (V1) " +
        "which created invisible clips and ghost empty tracks when main content lives on V3+. " +
        "Call get_active_sequence first to see the current track layout, then specify the correct index. " +
        "v1.2.56: optional `cleanup_auto_linked_audio` (CVP-port) — when `audio_track_index=-1` (video-only intent), Premiere may still auto-create a linked audio clip; pass `true` to scan ±0.15s window and remove any audio TrackItem matching the source's projectItem.nodeId.",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item to add",
          },
          track_index: {
            type: "number",
            description: "Video track index (0-based, REQUIRED). 0=V1 (bottom/background), 1=V2, 2=V3, etc. Higher tracks render ON TOP of lower tracks. Use the same index as your main content track, or +1 for an overlay above it. Call get_active_sequence to confirm track layout before specifying.",
          },
          start_seconds: {
            type: "number",
            description: "Start time in seconds on the timeline (default: 0)",
          },
          audio_track_index: {
            type: "number",
            description: "Audio track index for the audio portion (default: same index as track_index). Pass -1 for video-only insert (no audio track).",
          },
          cleanup_auto_linked_audio: {
            type: "boolean",
            description: "If true AND audio_track_index=-1, scan audio tracks ±0.15s around insert position and remove any auto-linked audio matching the source's projectItem.nodeId (CVP pattern). Default false (preserves prior behaviour).",
          },
        },
        required: ["item_id", "track_index"],
      },
      handler: async (args: { item_id: string; track_index: number; start_seconds?: number; audio_track_index?: number; cleanup_auto_linked_audio?: boolean }) => {
        const trackIndex = args.track_index;
        const startSeconds = args.start_seconds ?? 0;
        const audioTrackIndex = args.audio_track_index ?? trackIndex;
        const cleanup = args.cleanup_auto_linked_audio === true && audioTrackIndex === -1;

        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Project item not found: ${escapeForExtendScript(args.item_id)}");
          var sourceNodeId = item.nodeId;

          // Guard: refuse to insert if track_index >= numTracks — Premiere would
          // silently auto-create tracks up to the index, causing ghost empty tracks.
          var __nVT = seq.videoTracks.numTracks;
          if (${trackIndex} >= __nVT) return __error(
            "track_index " + ${trackIndex} + " would auto-create a new track " +
            "(sequence has " + __nVT + " video tracks, valid indices: 0.." + (__nVT - 1) + "). " +
            "Call get_active_sequence to see the current track layout."
          );

          // Use Time object (not raw JS ticks string) — seq.insertClip on Premiere 26
          // silently drops clips to position 0 when given a raw numeric string; the
          // ExtendScript Time object is the only reliable form across versions.
          var startT = new Time(); startT.seconds = ${startSeconds};
          seq.insertClip(item, startT.ticks, ${trackIndex}, ${audioTrackIndex});

          // Verify clip was actually placed near the requested position.
          var placedOk = false, placedAt = null, placedNote = null;
          var vt = seq.videoTracks[${trackIndex}];
          if (vt) {
            var tolTicks = Math.round(0.5 * 254016000000); // 0.5s tolerance
            for (var pi = 0; pi < vt.clips.numItems; pi++) {
              var pc = vt.clips[pi];
              try {
                var pcStart = parseFloat(pc.start.ticks);
                var wantedStart = parseFloat(startT.ticks);
                if (Math.abs(pcStart - wantedStart) <= tolTicks) {
                  placedOk = true;
                  placedAt = __ticksToSeconds(pc.start.ticks);
                  break;
                }
              } catch(epv) {}
            }
            if (!placedOk) placedNote = "Clip may have landed at 0 or wrong position (Premiere 26 known regression). Verify in timeline.";
          }

          var cleanupResult = ${cleanup ? "__removeAutoLinkedAudio(seq, sourceNodeId, startT.ticks, 0.15)" : "null"};

          return __result({
            added: true,
            item: item.name,
            trackIndex: ${trackIndex},
            startSeconds: ${startSeconds},
            placedAt: placedAt,
            positionVerified: placedOk,
            note: placedNote,
            autoLinkedAudioCleanup: cleanupResult
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    remove_from_timeline: {
      description:
        "Remove a clip from the timeline. " +
        "Bug #137 family (v1.2.37): read-back verifies the clip's nodeId really left the track (previously trusted any non-throw clip.remove). Refuses cross-seq via __findClipForMutation. Surfaces `persistedToDisk` + optional `auto_save`.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip to remove",
          },
          ripple: {
            type: "boolean",
            description: "Whether to ripple delete (close the gap). Default: false",
          },
          auto_save: {
            type: "boolean",
            description: "If true, call app.project.save() after removing. Default false.",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; ripple?: boolean; auto_save?: boolean }) => {
        const autoSave = args.auto_save === true;
        const script = buildToolScript(`
          // Bug #136 cross-seq guard.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;

          var clip = result.clip;
          var clipName = clip.name;
          var clipNodeId = clip.nodeId;
          var track = result.trackType === "video"
            ? app.project.activeSequence.videoTracks[result.trackIndex]
            : app.project.activeSequence.audioTracks[result.trackIndex];
          var beforeCount = track.clips.numItems;

          clip.remove(${args.ripple ? "true" : "false"}, ${args.ripple ? "true" : "false"});

          // Read-back: nodeId must no longer be on the track.
          var afterCount = track.clips.numItems;
          var stillPresent = false;
          for (var i = 0; i < afterCount; i++) {
            if (track.clips[i].nodeId === clipNodeId) { stillPresent = true; break; }
          }
          if (stillPresent || afterCount !== beforeCount - 1) {
            return __error({ reason: "remove_from_timeline: read-back failed — clip still on track", clipName: clipName, clipNodeId: clipNodeId, clipsBefore: beforeCount, clipsAfter: afterCount, stillPresent: stillPresent });
          }

          return __finalizeDestructive({ removed: true, clipName: clipName, clipNodeId: clipNodeId, clipsBefore: beforeCount, clipsAfter: afterCount }, ${autoSave ? "true" : "false"});
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    move_clip: {
      description:
        "Move a clip to a new start position on the timeline (same track), preserving its duration and source. " +
        "Bug #125 redux fix (v1.2.71): the v1.2.31 probe-chain tried `clip.start = Time` FIRST and verified only `clip.start.ticks == target` — but on Premiere 26.2.2 setting `clip.start` RESIZES the clip's left edge (stretches it, corrupts the source range) rather than moving it, so the tool reported `moved:true` on a CORRUPTED clip (verified live: moving a 5.99s clip's start +2s left it 3.99s long). Now uses ONLY `clip.move(Time)`, which TRANSLATES the clip (start+end shift together, in/out preserved), and verifies BOTH the new start AND that duration is unchanged (`durationPreserved`). If `clip.move` is unavailable it honest-fails rather than falling back to the resizing `clip.start=`. " +
        "To move a clip to a DIFFERENT track, use `move_clip_to_track` (TrackItem.moveToTrack is gone on 26.2.2; that tool uses the verified place→verify→remove path) — passing `new_track_index` here honest-fails with that pointer.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip to move",
          },
          new_start_seconds: {
            type: "number",
            description: "New start time in seconds",
          },
          new_track_index: {
            type: "number",
            description: "Optional new track index to move the clip to",
          },
        },
        required: ["node_id", "new_start_seconds"],
      },
      handler: async (args: { node_id: string; new_start_seconds: number; new_track_index?: number }) => {
        const script = buildToolScript(`
          // Bug #125 fix (v1.2.31): the old handler did \`clip.start = ticksStr\`
          // then returned moved:true unconditionally. TrackItem.start is a Time
          // object — assigning a raw string silently no-ops on Premiere 25.4
          // (same read-only-property class as Bug #38 clip.inPoint), so the
          // clip never moved but callers saw success. Probe-chain pattern
          // (#93/#102/#103 style): try each known start-set API, read back
          // clip.start.ticks after each, first one that actually moves the
          // clip wins. Every path fails → moved:false + failed:true + attempts[].
          // Bug #136 (v1.2.37): refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;

          var clip = result.clip;
          var origStartTicks = parseFloat(clip.start.ticks);
          var origEndTicks = parseFloat(clip.end.ticks);
          var origDur = origEndTicks - origStartTicks;
          var targetTicks = __secondsToTicks(${args.new_start_seconds});
          var TOLERANCE = 100; // ticks — sub-frame rounding slack

          function curStart() {
            try { return parseFloat(clip.start.ticks); } catch (eCur) { return origStartTicks; }
          }
          function curDur() {
            try { return parseFloat(clip.end.ticks) - parseFloat(clip.start.ticks); } catch (eD) { return origDur; }
          }
          // A real MOVE lands the start at target AND preserves duration. A RESIZE keeps
          // one edge and changes duration — so checking duration too rejects the
          // clip.start = Time path, which RESIZES (stretches/corrupts source) on 26.2.2
          // instead of moving (Bug #125 redux, verified live 2026-06-04).
          function movedOk() { return Math.abs(curStart() - targetTicks) <= TOLERANCE && Math.abs(curDur() - origDur) <= TOLERANCE; }

          var attempts = [];
          var signature = null;

          if (movedOk()) {
            signature = "no-op (clip already at target start)";
          }
          // ONLY safe path: clip.move(Time) TRANSLATES (start+end shift together, source
          // in/out preserved). clip.start = Time / clip.start.ticks RESIZE the clip — never
          // use them for a move; they corrupt the clip while a start-only read-back would
          // falsely report success.
          if (!signature) {
            if (typeof clip.move === "function") {
              try {
                var d = new Time();
                d.seconds = (targetTicks - curStart()) / TICKS_PER_SECOND;
                clip.move(d);
                if (movedOk()) signature = "clip.move(deltaTime)";
                else attempts.push("clip.move(deltaTime): start=" + clip.start.ticks + " durDelta=" + (curDur() - origDur));
              } catch (eC) { attempts.push("clip.move(deltaTime): " + eC.toString()); }
            } else {
              attempts.push("clip.move unavailable (typeof=" + (typeof clip.move) + "); refusing clip.start= which RESIZES instead of moving on this host");
            }
          }

          var finalStartTicks = curStart();
          var moved = (signature !== null);

          var resp = {
            moved: moved,
            clipName: clip.name,
            requestedStartSeconds: ${args.new_start_seconds},
            startBefore: __ticksToSeconds(origStartTicks),
            startAfter: __ticksToSeconds(finalStartTicks),
            durationBefore: __ticksToSeconds(origDur),
            durationAfter: __ticksToSeconds(curDur()),
            durationPreserved: (Math.abs(curDur() - origDur) <= TOLERANCE),
            signature: signature,
            attempts: attempts
          };
          if (!moved) {
            resp.failed = true;
            resp.tool = "move_clip";
            resp.error = "move_clip: clip was not repositioned. clip.move(Time) is the only translate-safe API and it was unavailable or did not land the clip; clip.start= is deliberately NOT used because it RESIZES (stretches/corrupts) the clip on Premiere 26.x instead of moving it.";
            resp.workaround = "Drag the clip in the Premiere timeline manually, or verify node_id is current.";
          }
          ${args.new_track_index !== undefined ? `
          // Track move + verify: moveToTrack can silently no-op too, so confirm
          // a clip now sits at the target start on the destination track.
          var tm = { requested: ${args.new_track_index} };
          try {
            var mvSeq = app.project.activeSequence;
            var mvTracks = result.trackType === "video" ? mvSeq.videoTracks : mvSeq.audioTracks;
            if (${args.new_track_index} < 0 || ${args.new_track_index} >= mvTracks.numTracks) {
              tm.moved = false;
              tm.error = "track index out of range (numTracks=" + mvTracks.numTracks + ")";
            } else if (typeof clip.moveToTrack !== "function") {
              tm.moved = false;
              tm.error = "clip.moveToTrack is unavailable on this Premiere build (gone on 26.2.2). Use the move_clip_to_track tool instead — it changes a clip's track via the verified place→verify→remove path (#149).";
            } else {
              var destTrack = mvTracks[${args.new_track_index}];
              clip.moveToTrack(destTrack);
              var foundOnDest = false;
              for (var ci = 0; ci < destTrack.clips.numItems; ci++) {
                if (Math.abs(parseFloat(destTrack.clips[ci].start.ticks) - targetTicks) <= TOLERANCE) {
                  foundOnDest = true; break;
                }
              }
              tm.moved = foundOnDest;
              if (!foundOnDest) tm.error = "moveToTrack returned but no clip found at target start on destination track — likely silent no-op. Use move_clip_to_track instead.";
            }
          } catch (eTm) { tm.moved = false; tm.error = eTm.toString(); }
          resp.trackMove = tm;
          if (tm.moved === false) { resp.failed = true; resp.tool = "move_clip"; }
          ` : ""}
          return __result(resp);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    trim_clip: {
      description:
        "Trim a clip's in or out point on the timeline (shorten only). " +
        "PREMIERE 26.x WARNING: setInPoint/setOutPoint were removed from the TrackItem DOM in Premiere 26.x. " +
        "trim_clip falls back to direct property assignment which moves the source-in/out metadata but does NOT resize the clip on the timeline — the result is a silent no-op for timeline geometry. " +
        "The tool detects this and returns timelineUnchangedWarning=true in that case. " +
        "WHEN TO USE INSTEAD: " +
        "(1) To place a clip using only a portion of the source media → use three_point_edit(source_in_seconds, source_out_seconds, sequence_in_seconds) or set_item_in_out + add_to_timeline. " +
        "(2) To shorten a clip that is already on the timeline → use razor_timeline_at_time + ripple_delete, or roll_edit. " +
        "trim_clip is reliable only for SHORTENING clips on Premiere 25.x and earlier. " +
        "Bug #38 fix: uses setInPoint(ticks, mediaType) with fallback to direct assignment, validates by reading back values.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip to trim",
          },
          new_in_seconds: {
            type: "number",
            description: "New in-point in seconds (relative to clip's source media)",
          },
          new_out_seconds: {
            type: "number",
            description: "New out-point in seconds (relative to clip's source media)",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; new_in_seconds?: number; new_out_seconds?: number }) => {
        const setIn = args.new_in_seconds !== undefined;
        const setOut = args.new_out_seconds !== undefined;
        const script = buildToolScript(`
          // Bug #136 (v1.2.37): refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;

          var clip = result.clip;
          // mediaType for setInPoint/setOutPoint: 1=video, 2=audio, 4=any (most common in 25.4)
          var mediaType = result.trackType === "video" ? 1 : 2;
          var origInTicks = parseFloat(clip.inPoint.ticks);
          var origOutTicks = parseFloat(clip.outPoint.ticks);
          var origNodeId = clip.nodeId;
          // Sprint-1 verify fix: capture TIMELINE geometry to detect phantom trims. On 26.2.2
          // 'clip.setOutPoint' is REMOVED, so trim falls back to 'clip.outPoint = ticks' (direct
          // assignment) which moves the source-out PROPERTY to any value WITHOUT resizing the
          // timeline clip — clip.end/clip.duration never move. The property readback lies; the
          // honest signal is clip.end / clip.duration.
          var origEndTicks = 0, origDurTicks = 0, origStartTicks = 0;
          try { origEndTicks = parseFloat(clip.end.ticks); } catch (eOE) {}
          try { origDurTicks = parseFloat(clip.duration.ticks); } catch (eOD) {}
          try { origStartTicks = parseFloat(clip.start.ticks); } catch (eOS) {}

          var setResults = {};
          var errors = [];

          ${setIn ? `
          var inTicks = __secondsToTicks(${args.new_in_seconds}).toString();
          var inSet = false;
          // Probe API variants
          try {
            if (typeof clip.setInPoint === "function") {
              clip.setInPoint(inTicks, mediaType); inSet = true; setResults.inViaMethod = "setInPoint(ticks, mediaType)";
            }
          } catch(eI1) { errors.push("setInPoint(2): " + eI1.toString()); }
          if (!inSet) {
            try { if (typeof clip.setInPoint === "function") { clip.setInPoint(inTicks); inSet = true; setResults.inViaMethod = "setInPoint(ticks)"; } }
            catch(eI2) { errors.push("setInPoint(1): " + eI2.toString()); }
          }
          if (!inSet) {
            try { clip.inPoint = inTicks; inSet = true; setResults.inViaMethod = "direct assignment (may no-op in 25.4)"; }
            catch(eI3) { errors.push("inPoint assign: " + eI3.toString()); }
          }
          setResults.inPointAttempted = ${args.new_in_seconds};
          setResults.inPointBefore = __ticksToSeconds(origInTicks);
          setResults.inPointAfter = __ticksToSeconds(clip.inPoint.ticks);
          setResults.inPointChanged = (Math.abs(parseFloat(clip.inPoint.ticks) - origInTicks) > 1);
          ` : ""}

          ${setOut ? `
          var outTicks = __secondsToTicks(${args.new_out_seconds}).toString();
          var outSet = false;
          try {
            if (typeof clip.setOutPoint === "function") {
              clip.setOutPoint(outTicks, mediaType); outSet = true; setResults.outViaMethod = "setOutPoint(ticks, mediaType)";
            }
          } catch(eO1) { errors.push("setOutPoint(2): " + eO1.toString()); }
          if (!outSet) {
            try { if (typeof clip.setOutPoint === "function") { clip.setOutPoint(outTicks); outSet = true; setResults.outViaMethod = "setOutPoint(ticks)"; } }
            catch(eO2) { errors.push("setOutPoint(1): " + eO2.toString()); }
          }
          if (!outSet) {
            try { clip.outPoint = outTicks; outSet = true; setResults.outViaMethod = "direct assignment (may no-op in 25.4)"; }
            catch(eO3) { errors.push("outPoint assign: " + eO3.toString()); }
          }
          setResults.outPointAttempted = ${args.new_out_seconds};
          setResults.outPointBefore = __ticksToSeconds(origOutTicks);
          setResults.outPointAfter = __ticksToSeconds(clip.outPoint.ticks);
          setResults.outPointChanged = (Math.abs(parseFloat(clip.outPoint.ticks) - origOutTicks) > 1);
          ` : ""}

          ${setOut ? `
          // WS-0 A1 (v1.2.83; Sprint-1 verify fix): extend-guard for bug [SOF-2026-00678].
          // EXTENDING a clip's out-point silently no-ops on Premiere 26.2.2 — 'setOutPoint' is
          // REMOVED so the bridge falls back to 'clip.outPoint = ticks' (direct assignment),
          // which moves the source-out PROPERTY to ANY value (even past source) WITHOUT growing
          // the timeline clip. The old guard verified clip.outPoint.ticks moved — a PHANTOM check
          // that always passes (the property accepts the value) → fake trimmed:true. The honest
          // signal is whether the clip grew on the TIMELINE (clip.end / clip.duration). Gate on
          // that: BLOCKED (didn't grow → honest-fail) vs CLAMPED (grew, but short of request → warn).
          var __reqOut = ${args.new_out_seconds};
          var __origOutSec = __ticksToSeconds(origOutTicks);
          var __isExtend = (__reqOut > __origOutSec + 0.0005);
          if (__isExtend) {
            setResults.extendRequested = true;
            var __endAfterTicks = origEndTicks, __durAfterTicks = origDurTicks;
            try { __endAfterTicks = parseFloat(clip.end.ticks); } catch (eEnd) {}
            try { __durAfterTicks = parseFloat(clip.duration.ticks); } catch (eDur) {}
            try { setResults.timelineStartAfter = clip.start.seconds; } catch (eStart) {}
            setResults.timelineEndBefore = __ticksToSeconds(origEndTicks);
            setResults.timelineEndAfter = __ticksToSeconds(__endAfterTicks);
            // Did the clip actually GROW on the timeline? (end OR duration up > 1 tick.)
            var __grewTicks = Math.max(__endAfterTicks - origEndTicks, __durAfterTicks - origDurTicks);
            var __timelineGrew = (__grewTicks > 1);
            setResults.timelineGrewSeconds = __ticksToSeconds(__grewTicks > 0 ? __grewTicks : 0);
            setResults.outPointVerified = __timelineGrew; // honest: did the CLIP grow, not the property
            if (!__timelineGrew) {
              // BLOCKED extend — the timeline clip did not lengthen. The source-out property may
              // read the new value, but on 26.2.2 that is a phantom (setOutPoint removed; direct
              // assignment doesn't resize the timeline clip). Honest-fail. If an in-point trim
              // landed in THIS SAME call, disclose it (the clip is NOT untouched).
              return __error({
                reason: "trim_clip extend did not lengthen the clip on the timeline: requested new_out_seconds=" + __reqOut + " but clip.end/duration stayed at " + __ticksToSeconds(origEndTicks) + "s. On Premiere 26.2.2 'setOutPoint' is removed from TrackItem, so the bridge can only assign the source-out property (which moves WITHOUT resizing the timeline clip) — a host limitation, not a real trim. The old code reported a fake trimmed:true here." + (${setIn ? "(setResults.inPointChanged === true)" : "false"} ? " NOTE: the in-point trim in this same call moved the in-point property to " + setResults.inPointAfter + "s; this call was NOT fully atomic." : ""),
                extendApplied: false,
                requestedOut: __reqOut,
                originalOut: __origOutSec,
                sourceOutAfter: __ticksToSeconds(clip.outPoint.ticks),
                timelineEndUnchanged: __ticksToSeconds(origEndTicks),
                inPointAlsoApplied: ${setIn ? "(setResults.inPointChanged === true)" : "false"},
                inPointAfter: ${setIn ? "setResults.inPointAfter" : "null"},
                trackType: result.trackType,
                hint: "To LENGTHEN a clip on the timeline, re-place a longer source range with three_point_edit or overwrite_clip (set a later source out, then overwrite), or roll_edit into adjacent space. trim_clip only SHORTENS reliably."
              });
            }
            // Grew — but did it reach the request, or clamp to available source / the gap to the
            // next clip? Compare achieved growth vs requested growth (both timeline seconds).
            var __reqGrowSec = __reqOut - __origOutSec;
            var __gotGrowSec = __ticksToSeconds(__grewTicks);
            if (__gotGrowSec < __reqGrowSec - 0.0005) {
              setResults.extendClamped = true;
              setResults.extendClampedToEnd = __ticksToSeconds(__endAfterTicks);
              setResults.warning = "extend clamped: requested +" + (Math.round(__reqGrowSec * 1000) / 1000) + "s but the clip grew only +" + (Math.round(__gotGrowSec * 1000) / 1000) + "s on the timeline (limited by available source media / the gap to the next clip).";
            }
          }
          ` : ""}

          // Bug #38: re-find clip post-trim in case nodeId stale (rare but documented).
          var nodeIdNow = clip.nodeId;
          if (nodeIdNow !== origNodeId) setResults.nodeIdChanged = { before: origNodeId, after: nodeIdNow };

          // Sprint-1 verify fix: honest disclosure for the SHORTEN / non-extend path too. On
          // 26.2.2 'setOutPoint'/'setInPoint' may be gone → direct-assignment moves only the
          // source-in/out PROPERTY while clip.start/end/duration on the timeline stay put. Report
          // whether the clip ACTUALLY changed on the timeline so callers aren't misled by a
          // property-only 'outPointChanged:true'. (Extend already hard-fails above when it can't grow.)
          var __nowEndTicks = origEndTicks, __nowDurTicks = origDurTicks, __nowStartTicks = origStartTicks;
          try { __nowEndTicks = parseFloat(clip.end.ticks); } catch (eNE) {}
          try { __nowDurTicks = parseFloat(clip.duration.ticks); } catch (eND) {}
          try { __nowStartTicks = parseFloat(clip.start.ticks); } catch (eNS) {}
          var __timelineChanged =
            Math.abs(__nowEndTicks - origEndTicks) > 1 ||
            Math.abs(__nowDurTicks - origDurTicks) > 1 ||
            Math.abs(__nowStartTicks - origStartTicks) > 1;
          setResults.appliedToTimeline = __timelineChanged;
          if (!__timelineChanged && !setResults.nodeIdChanged) {
            setResults.timelineUnchangedWarning = "the in/out PROPERTY moved but the clip did not change on the timeline (clip.start/end/duration unchanged). On Premiere 26.2.2 setInPoint/setOutPoint are removed, so trim_clip can only resize a clip when the host honours direct in/out assignment — which it does NOT for these clips. Treat this trim as a no-op on the timeline; use razor + ripple, three_point_edit, or overwrite_clip to re-cut.";
          }

          return __result({
            trimmed: true,
            clipName: clip.name,
            nodeId: nodeIdNow,
            trackType: result.trackType,
            details: setResults,
            errors: errors.length > 0 ? errors : null
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    split_clip: {
      description:
        "Split (razor) a clip at a specific time position. Requires QE DOM. " +
        "Bug #81 fix: `time_seconds` is ABSOLUTE timeline time (Premiere's own coordinate, not affected by `set_zero_point`). " +
        "Tool now validates the time falls within an actual clip on the target track and verifies the split happened (DOM clip count increased), returning a clear error if not.",
      parameters: {
        type: "object" as const,
        properties: {
          time_seconds: {
            type: "number",
            description: "Absolute timeline time in seconds where to split (NOT relative to zero point)",
          },
          track_index: {
            type: "number",
            description: "Track index (0-based)",
          },
          track_type: {
            type: "string",
            enum: ["video", "audio"],
            description: "Track type (default: video)",
          },
        },
        required: ["time_seconds"],
      },
      handler: async (args: { time_seconds: number; track_index?: number; track_type?: string }) => {
        const trackType = args.track_type || "video";
        const trackIndex = args.track_index ?? 0;

        const script = buildToolScript(`
          var domSeq = app.project.activeSequence;
          if (!domSeq) return __error("No active sequence");

          // Bug #81 validate: find the DOM clip that contains time_seconds on the target track,
          // BEFORE invoking the razor — so we know if the split is even feasible.
          var domTrack = ${trackType === "video" ? "domSeq.videoTracks" : "domSeq.audioTracks"}[${trackIndex}];
          if (!domTrack) return __error("Track not found: ${trackType} index ${trackIndex}");

          var t = ${args.time_seconds};
          var hit = null;
          var beforeClipCount = domTrack.clips.numItems;
          for (var c = 0; c < beforeClipCount; c++) {
            var cc = domTrack.clips[c];
            var s = __ticksToSeconds(cc.start.ticks);
            var e = __ticksToSeconds(cc.end.ticks);
            if (t > s && t < e) { hit = { name: cc.name, start: s, end: e, clipIndex: c }; break; }
          }
          if (!hit) {
            return __error(
              "split_clip: no clip on ${trackType} track ${trackIndex} contains time " + t + "s. " +
              "Note: time_seconds is ABSOLUTE timeline time (Premiere coords), not relative to zero point. " +
              "If you used set_zero_point earlier, add the zero offset back. Track has " + beforeClipCount + " clip(s)."
            );
          }

          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          var qeTrack = ${trackType === "video" ? `qeSeq.getVideoTrackAt(${trackIndex})` : `qeSeq.getAudioTrackAt(${trackIndex})`};
          if (!qeTrack) return __error("QE track not found");

          var timeTicks = __secondsToTicks(t).toString();
          try { qeTrack.razor(timeTicks); } catch(e1) { return __error("razor threw: " + e1.toString()); }

          // Verify split actually happened — DOM clip count should be +1.
          var afterClipCount = domTrack.clips.numItems;
          if (afterClipCount <= beforeClipCount) {
            return __error(
              "split_clip: razor() returned without error but DOM clip count did not increase " +
              "(before=" + beforeClipCount + ", after=" + afterClipCount + "). " +
              "This usually means time fell exactly on a clip boundary, or zero-point offset confused QE coords. " +
              "Target clip: '" + hit.name + "' [" + hit.start + ", " + hit.end + "]"
            );
          }

          return __result({
            split: true,
            atSeconds: t,
            trackIndex: ${trackIndex},
            trackType: "${trackType}",
            targetClip: hit.name,
            clipsBeforeRazor: beforeClipCount,
            clipsAfterRazor: afterClipCount
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    duplicate_clip: {
      description: "Duplicate a clip on the timeline (copy to same position on next available track)",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip to duplicate",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string }) => {
        const script = buildToolScript(`
          // Bug #136 (v1.2.37): refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;

          var clip = result.clip;
          var seq = app.project.activeSequence;
          var projectItem = clip.projectItem;

          if (!projectItem) return __error("Cannot find source project item for clip");

          var newTrackIndex = result.trackIndex + 1;
          var startTicks = clip.start.ticks;

          // Route by trackType: an AUDIO clip must duplicate onto an AUDIO track and
          // an audio insertClip axis (videoTrackIndex=-1), and report the new clip id
          // from the audio track. Previously this used video-track logic for both,
          // dropping audio dupes onto the wrong track and mis-reporting the new id.
          var isVideo = result.trackType === "video";
          var destTrack = isVideo ? seq.videoTracks[newTrackIndex] : seq.audioTracks[newTrackIndex];
          var beforeIds = {};
          if (destTrack) {
            for (var bi = 0; bi < destTrack.clips.numItems; bi++) {
              beforeIds[destTrack.clips[bi].nodeId] = true;
            }
          }

          seq.insertClip(projectItem, startTicks, isVideo ? newTrackIndex : -1, isVideo ? -1 : newTrackIndex);

          var newItemNodeId = null;
          var newItemName = null;
          if (destTrack) {
            for (var ai = 0; ai < destTrack.clips.numItems; ai++) {
              var nc = destTrack.clips[ai];
              if (!beforeIds[nc.nodeId]) {
                newItemNodeId = nc.nodeId;
                newItemName = nc.name;
                break;
              }
            }
          }

          return __result({
            duplicated: true,
            clipName: clip.name,
            trackType: result.trackType,
            newTrackIndex: newTrackIndex,
            newItemNodeId: newItemNodeId,
            newItemName: newItemName
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    enable_disable_clip: {
      description: "Enable or disable a clip on the timeline",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
          enabled: {
            type: "boolean",
            description: "Set to true to enable, false to disable",
          },
        },
        required: ["node_id", "enabled"],
      },
      handler: async (args: { node_id: string; enabled: boolean }) => {
        const script = buildToolScript(`
          // Bug #136: refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;

          var clip = result.clip;
          var disabled = ${args.enabled ? "false" : "true"};

          // 25.4 (Bug #32): clip.setDisabled is undefined. Try DOM property assignment first
          // (supported in some 25.x builds), then QE clip.setEnabled / .disable as fallback.
          if (typeof clip.setDisabled === "function") {
            clip.setDisabled(disabled);
            return __result({ clipName: clip.name, enabled: ${args.enabled}, method: "clip.setDisabled" });
          }
          // DOM property write
          try {
            clip.disabled = disabled;
            if (clip.disabled === disabled) {
              return __result({ clipName: clip.name, enabled: ${args.enabled}, method: "clip.disabled assignment" });
            }
          } catch(ePropWrite) {}

          // QE fallback
          try {
            app.enableQE();
            var qeClip = __getQEClip(result);
            if (qeClip) {
              if (typeof qeClip.setEnabled === "function") {
                qeClip.setEnabled(${args.enabled ? "true" : "false"});
                return __result({ clipName: clip.name, enabled: ${args.enabled}, method: "qeClip.setEnabled" });
              }
              if (typeof qeClip.disable === "function") {
                qeClip.disable(disabled);
                return __result({ clipName: clip.name, enabled: ${args.enabled}, method: "qeClip.disable" });
              }
            }
          } catch(eQE) {}

          return __result({
            available: false,
            clipName: clip.name,
            note: "enable_disable_clip API removed in 25.4 — neither DOM clip.setDisabled, DOM clip.disabled assignment, nor QE qeClip.setEnabled/disable are functional. Workaround: select clip in UI and press Shift+E."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_clip_properties: {
      description: "Set properties on a clip (opacity, speed, etc.)",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
          opacity: {
            type: "number",
            description: "Opacity value (0-100)",
          },
          speed: {
            type: "number",
            description: "Playback speed multiplier (1.0 = normal, 2.0 = double speed)",
          },
          scale: {
            type: "number",
            description: "Scale percentage (100 = original size)",
          },
          position_x: {
            type: "number",
            description: "Horizontal position",
          },
          position_y: {
            type: "number",
            description: "Vertical position",
          },
          rotation: {
            type: "number",
            description: "Rotation in degrees",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: {
        node_id: string;
        opacity?: number;
        speed?: number;
        scale?: number;
        position_x?: number;
        position_y?: number;
        rotation?: number;
      }) => {
        const script = buildToolScript(`
          // Bug #136: refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;

          var clip = result.clip;
          var changes = {};

          ${args.opacity !== undefined ? `
          // Set opacity via Motion component
          for (var i = 0; i < clip.components.numItems; i++) {
            var comp = clip.components[i];
            if (comp.matchName === "AE.ADBE Opacity" || comp.displayName === "Opacity") {
              for (var p = 0; p < comp.properties.numItems; p++) {
                if (comp.properties[p].displayName === "Opacity") {
                  comp.properties[p].setValue(${args.opacity}, true);
                  changes.opacity = ${args.opacity};
                }
              }
            }
          }
          ` : ""}
          
          ${args.speed !== undefined ? `
          // Premiere 25.4: DOM clip.setSpeed removed; use QE clip with 5-arg signature.
          var __qeClipForSpeed = __getQEClip(result);
          if (!__qeClipForSpeed) return __error("QE clip not found for setSpeed");
          __qeClipForSpeed.setSpeed(${args.speed * 100}, "1", false, false, false);
          changes.speed = ${args.speed};
          ` : ""}
          
          ${args.scale !== undefined || args.position_x !== undefined || args.position_y !== undefined || args.rotation !== undefined ? `
          for (var i = 0; i < clip.components.numItems; i++) {
            var comp = clip.components[i];
            if (comp.matchName === "AE.ADBE Motion" || comp.displayName === "Motion") {
              for (var p = 0; p < comp.properties.numItems; p++) {
                var prop = comp.properties[p];
                ${args.scale !== undefined ? `
                if (prop.displayName === "Scale") {
                  prop.setValue(${args.scale}, true);
                  changes.scale = ${args.scale};
                }` : ""}
                ${args.position_x !== undefined || args.position_y !== undefined ? `
                if (prop.displayName === "Position") {
                  var posVal = prop.getValue();
                  var px = posVal && typeof posVal === "object" && posVal.length >= 2 ? posVal[0] : 0;
                  var py = posVal && typeof posVal === "object" && posVal.length >= 2 ? posVal[1] : 0;
                  ${args.position_x !== undefined ? `px = ${args.position_x}; changes.position_x = ${args.position_x};` : ""}
                  ${args.position_y !== undefined ? `py = ${args.position_y}; changes.position_y = ${args.position_y};` : ""}
                  prop.setValue([px, py], true);
                }` : ""}
                ${args.rotation !== undefined ? `
                if (prop.displayName === "Rotation") {
                  prop.setValue(${args.rotation}, true);
                  changes.rotation = ${args.rotation};
                }` : ""}
              }
            }
          }
          ` : ""}
          
          return __result({ updated: true, clipName: clip.name, changes: changes });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    replace_clip: {
      description: "Replace a clip on the timeline with a different project item, preserving position and duration",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip to replace",
          },
          new_item_id: {
            type: "string",
            description: "Node ID or name of the new project item to replace with",
          },
        },
        required: ["node_id", "new_item_id"],
      },
      handler: async (args: { node_id: string; new_item_id: string }) => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          // Bug #136 (v1.2.37): refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;

          var newItem = __findProjectItem("${escapeForExtendScript(args.new_item_id)}");
          if (!newItem) return __error("Replacement project item not found: ${escapeForExtendScript(args.new_item_id)}");
          
          var clip = result.clip;
          var oldName = clip.name;
          var startTicks = clip.start.ticks;
          var trackIndex = result.trackIndex;
          var trackType = result.trackType;
          
          // Remove old clip
          clip.remove(false, false);
          
          // Insert new clip at same position. Route by media type using the
          // -1 sentinel for the unused axis so audio doesn't get mis-routed
          // onto a same-indexed video track (or vice-versa).
          if (trackType === "video") {
            seq.insertClip(newItem, startTicks, trackIndex, -1);
          } else {
            seq.insertClip(newItem, startTicks, -1, trackIndex);
          }
          
          return __result({
            replaced: true,
            oldClip: oldName,
            newClip: newItem.name,
            trackIndex: trackIndex,
            trackType: trackType
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    three_point_edit: {
      description:
        "3-point edit: provide source In/Out + timeline In, Premiere computes timeline Out from source duration. " +
        "Atomic operation that sets source in/out, then insert or overwrite at timeline_in_seconds. " +
        "Use insert mode to shift existing clips; overwrite mode replaces overlapping clips in the target track range.",
      parameters: {
        type: "object" as const,
        properties: {
          source_item_id: {
            type: "string",
            description: "Project item nodeId or name to edit from (must already be a usable source — usually opened in Source Monitor first). Required.",
          },
          source_in_seconds: { type: "number", description: "Source clip in-point in seconds" },
          source_out_seconds: { type: "number", description: "Source clip out-point in seconds" },
          timeline_in_seconds: { type: "number", description: "Timeline insert position in seconds" },
          edit_type: {
            type: "string",
            enum: ["insert", "overwrite"],
            description: "'insert' shifts existing clips right; 'overwrite' replaces (default: overwrite)",
          },
          video_track_index: { type: "number", description: "Target video track index (0-based, REQUIRED). 0=V1 bottom/background — clips on V1 are hidden behind higher tracks. Call get_active_sequence to confirm track layout." },
          audio_track_index: { type: "number", description: "Target audio track index (0-based, defaults to same as video_track_index). Pass -1 to skip audio." },
        },
        required: ["source_item_id", "source_in_seconds", "source_out_seconds", "timeline_in_seconds", "video_track_index"],
      },
      handler: async (args: {
        source_item_id: string;
        source_in_seconds: number;
        source_out_seconds: number;
        timeline_in_seconds: number;
        edit_type?: string;
        video_track_index: number;
        audio_track_index?: number;
      }) => {
        const editType = args.edit_type || "overwrite";
        const vTrack = args.video_track_index;
        const aTrack = args.audio_track_index ?? vTrack;
        const editFn = editType === "insert" ? "insertClip" : "overwriteClip";

        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var item = __findProjectItem("${escapeForExtendScript(args.source_item_id)}");
          if (!item) return __error("Source item not found: ${escapeForExtendScript(args.source_item_id)}");

          var __nVT = seq.videoTracks.numTracks;
          if (${vTrack} >= __nVT) return __error(
            "video_track_index " + ${vTrack} + " would auto-create a new track " +
            "(sequence has " + __nVT + " video tracks, valid: 0.." + (__nVT - 1) + "). " +
            "Call get_active_sequence to see the current track layout."
          );

          // B1-1: snapshot master in/out so the project doesn't get mutated
          // permanently. Same hazard as overwrite_clip per CVP analysis.
          var prevInTicks = null, prevOutTicks = null;
          try { var pIn = item.getInPoint(); if (pIn && pIn.ticks) prevInTicks = String(pIn.ticks); } catch(ePI) {}
          try { var pOut = item.getOutPoint(); if (pOut && pOut.ticks) prevOutTicks = String(pOut.ticks); } catch(ePO) {}

          var inT = new Time(); inT.seconds = ${args.source_in_seconds};
          var outT = new Time(); outT.seconds = ${args.source_out_seconds};
          var tlT = new Time(); tlT.seconds = ${args.timeline_in_seconds};
          var sourceDuration = ${args.source_out_seconds} - ${args.source_in_seconds};

          var editErr = null;
          try {
            item.setInPoint(inT.ticks, 4);
            item.setOutPoint(outT.ticks, 4);
            seq.${editFn}(item, tlT.ticks, ${vTrack}, ${aTrack});
          } catch(eEdit) {
            editErr = eEdit.toString();
          }

          // Always restore master in/out — even on error.
          var restored = { inPoint: false, outPoint: false };
          try { if (prevInTicks !== null) { item.setInPoint(prevInTicks, 4); restored.inPoint = true; } } catch(eRI) {}
          try { if (prevOutTicks !== null) { item.setOutPoint(prevOutTicks, 4); restored.outPoint = true; } } catch(eRO) {}

          if (editErr) return __error("three_point_edit failed: " + editErr + " (master in/out restored: " + restored.inPoint + "/" + restored.outPoint + ")");

          return __result({
            edited: true,
            mode: "${editType}",
            item: item.name,
            sourceIn: ${args.source_in_seconds},
            sourceOut: ${args.source_out_seconds},
            timelineIn: ${args.timeline_in_seconds},
            timelineOut: ${args.timeline_in_seconds} + sourceDuration,
            duration: sourceDuration,
            videoTrack: ${vTrack},
            audioTrack: ${aTrack},
            masterInOutRestored: restored
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    four_point_edit: {
      description:
        "4-point edit (fit-to-fill): provide source In/Out + timeline In/Out, Premiere stretches/compresses source via speed change to fit the timeline range. " +
        "Used when you want to lock both source range and timeline range — e.g. fit a 3s shot into a 2s gap (= 150% speed). " +
        "After the edit, the inserted clip's speed is set so source duration maps to timeline duration.",
      parameters: {
        type: "object" as const,
        properties: {
          source_item_id: { type: "string", description: "Project item nodeId or name. Required." },
          source_in_seconds: { type: "number", description: "Source clip in-point in seconds" },
          source_out_seconds: { type: "number", description: "Source clip out-point in seconds" },
          timeline_in_seconds: { type: "number", description: "Timeline range start in seconds" },
          timeline_out_seconds: { type: "number", description: "Timeline range end in seconds" },
          edit_type: {
            type: "string",
            enum: ["insert", "overwrite"],
            description: "'insert' shifts existing clips; 'overwrite' replaces (default: overwrite)",
          },
          video_track_index: { type: "number", description: "Target video track index (0-based, REQUIRED). 0=V1 bottom/background — clips on V1 are hidden behind higher tracks. Call get_active_sequence to confirm track layout." },
          audio_track_index: { type: "number", description: "Target audio track index (0-based, defaults to same as video_track_index). Pass -1 to skip audio." },
        },
        required: ["source_item_id", "source_in_seconds", "source_out_seconds", "timeline_in_seconds", "timeline_out_seconds", "video_track_index"],
      },
      handler: async (args: {
        source_item_id: string;
        source_in_seconds: number;
        source_out_seconds: number;
        timeline_in_seconds: number;
        timeline_out_seconds: number;
        edit_type?: string;
        video_track_index: number;
        audio_track_index?: number;
      }) => {
        const editType = args.edit_type || "overwrite";
        const vTrack = args.video_track_index;
        const aTrack = args.audio_track_index ?? vTrack;
        const editFn = editType === "insert" ? "insertClip" : "overwriteClip";

        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var item = __findProjectItem("${escapeForExtendScript(args.source_item_id)}");
          if (!item) return __error("Source item not found: ${escapeForExtendScript(args.source_item_id)}");

          var __nVT4 = seq.videoTracks.numTracks;
          if (${vTrack} >= __nVT4) return __error(
            "video_track_index " + ${vTrack} + " would auto-create a new track " +
            "(sequence has " + __nVT4 + " video tracks, valid: 0.." + (__nVT4 - 1) + "). " +
            "Call get_active_sequence to see the current track layout."
          );

          var sourceDur = ${args.source_out_seconds} - ${args.source_in_seconds};
          var timelineDur = ${args.timeline_out_seconds} - ${args.timeline_in_seconds};
          if (sourceDur <= 0) return __error("source_out must be greater than source_in");
          if (timelineDur <= 0) return __error("timeline_out must be greater than timeline_in");
          var speedPercent = (sourceDur / timelineDur) * 100;

          // B1-1: snapshot master in/out so a successful 4-pt edit (or a
          // partway failure) doesn't permanently mutate the bin item.
          var prevInTicks = null, prevOutTicks = null;
          try { var pIn = item.getInPoint(); if (pIn && pIn.ticks) prevInTicks = String(pIn.ticks); } catch(ePI) {}
          try { var pOut = item.getOutPoint(); if (pOut && pOut.ticks) prevOutTicks = String(pOut.ticks); } catch(ePO) {}

          // Suppress any source/timeline mismatch confirmation dialogs (Bug #41 — formerly
          // suspected to crash the bridge but actually a modal-suspend issue).
          var __result4pt = __withDialogsSuppressed(function() {
            try {
              // Apply source in/out
              var inT = new Time(); inT.seconds = ${args.source_in_seconds};
              var outT = new Time(); outT.seconds = ${args.source_out_seconds};
              item.setInPoint(inT.ticks, 4);
              item.setOutPoint(outT.ticks, 4);

              // Edit at timeline_in
              var tlT = new Time(); tlT.seconds = ${args.timeline_in_seconds};
              seq.${editFn}(item, tlT.ticks, ${vTrack}, ${aTrack});

              // Find newly inserted clip via B1-2 binary-search helper.
              var targetTrack = seq.videoTracks[${vTrack}];
              var foundClip = __findClipByStartTicks(targetTrack, tlT.ticks, TICKS_PER_SECOND);
              if (!foundClip) return __error("Newly inserted clip not located on target track");

              var fakeResult = { trackIndex: ${vTrack}, clipIndex: foundClip.index, trackType: "video", clip: foundClip.clip };
              var qeClip = __getQEClip(fakeResult);
              if (!qeClip) return __error("QE clip not found for fit-to-fill speed adjustment");
              qeClip.setSpeed(speedPercent, "1", false, false, false);

              return __result({
                edited: true,
                mode: "${editType}",
                item: item.name,
                sourceIn: ${args.source_in_seconds},
                sourceOut: ${args.source_out_seconds},
                timelineIn: ${args.timeline_in_seconds},
                timelineOut: ${args.timeline_out_seconds},
                sourceDuration: sourceDur,
                timelineDuration: timelineDur,
                speedPercent: speedPercent,
                videoTrack: ${vTrack},
                audioTrack: ${aTrack}
              });
            } catch (ex) {
              return __error("four_point_edit failed: " + ex.toString());
            }
          });

          // Always restore master in/out — even when the edit threw. __result4pt
          // is already a JSON string, so we can't graft a field in; the restore
          // itself is the safeguard (caller cares about ProjectItem state, not a
          // field name).
          try { if (prevInTicks !== null) item.setInPoint(prevInTicks, 4); } catch(eRI) {}
          try { if (prevOutTicks !== null) item.setOutPoint(prevOutTicks, 4); } catch(eRO) {}

          return __result4pt;
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    build_rough_cut_from_script: {
      description:
        "Editor-feedback wrapper (P1 #5 from docs/plans/archive/editor-feedback-2026-05.md): editor ĐỨC's biggest pain — auto-builds a rough cut skeleton by pairing sequence markers (from a script-marked sequence) with b-roll clips (from a bin) in order. Single atomic ExtendScript: lists markers filtered by `script_marker_type` (default 'Comment') and optional `marker_name_prefix`, sorts by time, scans `broll_bin` for clip-type children (skips subbins, sequences, non-media), then pairs N-to-N in order. For each marker, sets the broll's in-point to 0 and out-point to either `next_marker.time - marker.time` (when `auto_duration=true`, the default — matches ĐỨC's preference of VO sentence length) or `default_clip_duration` (fallback for the last marker, or when `auto_duration=false`). Caps each duration to the broll item's available media length (`projItem.getOutPoint() - projItem.getInPoint()` natural range). Uses `seq.overwriteClip` to place. " +
        "B1-1 (v1.2.55): master in/out on each broll bin item are now snapshotted before setInPoint/setOutPoint and restored after overwriteClip, so the project-panel metadata is no longer permanently mutated. Returns `placements[]` (per-marker result), `unusedMarkers` (excess markers beyond broll count), `unusedBrolls` (excess brolls beyond marker count). Sequence-level; the active sequence is the target.",
      parameters: {
        type: "object" as const,
        properties: {
          broll_bin: {
            type: "string",
            description: "Bin's project-item node ID OR name (uses __findProjectItem). The bin's direct children that are clip-type items (have setInPoint) are picked up in order; subbins, sequences, and non-media items are skipped.",
          },
          script_marker_type: {
            type: "string",
            description: "Marker type filter (default 'Comment' — Premiere's standard). Use 'Chapter' / 'Segmentation' etc. for typed marker workflows.",
          },
          marker_name_prefix: {
            type: "string",
            description: "Optional: only use markers whose name starts with this prefix (e.g. 'S' to pick S1, S2, ...). Empty (default) = use all markers of the chosen type.",
          },
          default_clip_duration: {
            type: "number",
            description: "Fallback duration in seconds for the last marker (no next-marker gap), or when `auto_duration=false`. Default 3.",
          },
          auto_duration: {
            type: "boolean",
            description: "If true (default): each broll's duration = gap to next marker. If false: every broll uses `default_clip_duration`. ĐỨC's preference is true (matches VO sentence pacing).",
          },
          video_track: {
            type: "number",
            description: "Target video track index, 0-based (default 0 = V1).",
          },
          audio_track: {
            type: "number",
            description: "Target audio track index, 0-based (defaults to same as video_track). Pass -1 to skip linked audio routing.",
          },
          start_marker_index: {
            type: "number",
            description: "Skip the first N markers (default 0). Useful when the first marker(s) are intro tags that shouldn't pair with broll.",
          },
        },
        required: ["broll_bin"],
      },
      handler: async (args: {
        broll_bin: string;
        script_marker_type?: string;
        marker_name_prefix?: string;
        default_clip_duration?: number;
        auto_duration?: boolean;
        video_track?: number;
        audio_track?: number;
        start_marker_index?: number;
      }) => {
        const markerType = args.script_marker_type ?? "Comment";
        const namePrefix = args.marker_name_prefix ?? "";
        const defaultDur = args.default_clip_duration ?? 3;
        const autoDur = args.auto_duration !== false;
        const vTrack = args.video_track ?? 0;
        const aTrack = args.audio_track ?? vTrack;
        const startIdx = args.start_marker_index ?? 0;

        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var __nVTbrc = seq.videoTracks.numTracks;
          if (${vTrack} >= __nVTbrc) return __error(
            "video_track " + ${vTrack} + " would auto-create a new track " +
            "(sequence has " + __nVTbrc + " video tracks, valid: 0.." + (__nVTbrc - 1) + "). " +
            "Call get_active_sequence to see the current track layout."
          );

          // --- Step 1: collect + filter + sort markers ---
          var allMarkers = [];
          if (seq.markers && typeof seq.markers.getFirstMarker === "function") {
            var m = seq.markers.getFirstMarker();
            while (m) {
              allMarkers.push(m);
              m = seq.markers.getNextMarker(m);
            }
          }
          var filtered = [];
          var typeWant = "${escapeForExtendScript(markerType)}";
          var prefixWant = "${escapeForExtendScript(namePrefix)}";
          for (var fi = 0; fi < allMarkers.length; fi++) {
            var mk = allMarkers[fi];
            var mType = "";
            try { mType = mk.getType(); } catch(eGT) { mType = "Comment"; }
            if (typeWant && mType !== typeWant) continue;
            if (prefixWant !== "" && (!mk.name || mk.name.indexOf(prefixWant) !== 0)) continue;
            var tSec = mk.start && typeof mk.start.seconds !== "undefined" ? mk.start.seconds : (mk.start ? __ticksToSeconds(mk.start.ticks) : 0);
            filtered.push({ time: tSec, name: mk.name || "" });
          }
          filtered.sort(function(a, b){ return a.time - b.time; });
          if (filtered.length === 0) {
            return __result({ placed: [], placements: [], unusedMarkers: 0, unusedBrolls: 0, reason: "no markers match filter", typeFilter: typeWant, prefixFilter: prefixWant, totalMarkersScanned: allMarkers.length });
          }
          var skipN = ${startIdx};
          if (skipN > 0) filtered = filtered.slice(skipN);
          if (filtered.length === 0) {
            return __result({ placed: [], placements: [], unusedMarkers: 0, unusedBrolls: 0, reason: "all markers skipped by start_marker_index", skipN: skipN });
          }

          // --- Step 2: resolve bin + collect clip children in order ---
          var bin = __findProjectItem("${escapeForExtendScript(args.broll_bin)}");
          if (!bin) return __error("Bin not found: ${escapeForExtendScript(args.broll_bin)}");
          if (!bin.children || typeof bin.children.numItems === "undefined") {
            return __error("Resolved item is not a bin (no children collection): " + bin.name);
          }
          var brolls = [];
          for (var bi = 0; bi < bin.children.numItems; bi++) {
            var child = bin.children[bi];
            // Clip-type items expose setInPoint; bins/sequences don't.
            if (child && typeof child.setInPoint === "function" && typeof child.getInPoint === "function") {
              brolls.push(child);
            }
          }
          if (brolls.length === 0) {
            return __result({ placed: [], placements: [], unusedMarkers: filtered.length, unusedBrolls: 0, reason: "bin has no clip-type children", binName: bin.name, totalChildren: bin.children.numItems });
          }

          // --- Step 3: pair markers ↔ brolls in lockstep ---
          var autoDuration = ${autoDur};
          var defaultDur = ${defaultDur};
          var vTrack = ${vTrack};
          var aTrack = ${aTrack};
          var pairs = Math.min(filtered.length, brolls.length);
          var placements = [];
          var placedCount = 0;
          for (var p = 0; p < pairs; p++) {
            var marker = filtered[p];
            var broll = brolls[p];

            // Decide intended duration.
            var wantDur = defaultDur;
            if (autoDuration && p < filtered.length - 1) {
              var gap = filtered[p + 1].time - marker.time;
              if (gap > 0) wantDur = gap;
            }

            // Cap to broll's natural media duration.
            var inTicks = 0, outTicks = 0, mediaDur = 0;
            try {
              var inObj = broll.getInPoint();  // returns Time object
              var outObj = broll.getOutPoint();
              inTicks = inObj && inObj.ticks ? parseFloat(inObj.ticks.toString()) : 0;
              outTicks = outObj && outObj.ticks ? parseFloat(outObj.ticks.toString()) : 0;
              mediaDur = __ticksToSeconds(outTicks - inTicks);
            } catch(eGP) { mediaDur = 0; }
            if (mediaDur <= 0) { mediaDur = wantDur; }  // fallback if probe failed
            var actualDur = Math.min(wantDur, mediaDur);

            var placement = { markerIndex: p + skipN, markerTime: marker.time, markerName: marker.name, brollName: broll.name, requestedDuration: wantDur, mediaAvailable: mediaDur, actualDuration: actualDur };

            // B1-1: snapshot master in/out so the bin item's project-panel
            // metadata isn't permanently rewritten on every rough-cut run.
            var prevBrollIn = null, prevBrollOut = null;
            try { var pBI = broll.getInPoint(); if (pBI && pBI.ticks) prevBrollIn = String(pBI.ticks); } catch(eGBI) {}
            try { var pBO = broll.getOutPoint(); if (pBO && pBO.ticks) prevBrollOut = String(pBO.ticks); } catch(eGBO) {}

            // Set in/out on the broll item — naturally consumed from current media in-point.
            var newIn = new Time(); newIn.seconds = 0;
            var newOut = new Time(); newOut.seconds = actualDur;
            try {
              broll.setInPoint(newIn.ticks, 4);
              broll.setOutPoint(newOut.ticks, 4);
            } catch(eIP) {
              placement.error = "setInPoint/setOutPoint failed: " + eIP.toString();
              placements.push(placement);
              continue;
            }

            // Place on timeline.
            var tlT = new Time(); tlT.seconds = marker.time;
            try {
              seq.overwriteClip(broll, tlT.ticks, vTrack, aTrack);
              placement.placed = true;
              placedCount++;
            } catch(eOC) {
              placement.placed = false;
              placement.error = "overwriteClip failed: " + eOC.toString();
            }

            // Restore master in/out regardless of placement success — both
            // overwriteClip and a thrown error leave master pointing at the
            // rough-cut range, which silently mutates the project on save.
            try { if (prevBrollIn !== null) broll.setInPoint(prevBrollIn, 4); } catch(eRBI) {}
            try { if (prevBrollOut !== null) broll.setOutPoint(prevBrollOut, 4); } catch(eRBO) {}

            placements.push(placement);
          }

          return __result({
            sequence: seq.name,
            binName: bin.name,
            videoTrack: vTrack,
            audioTrack: aTrack,
            autoDuration: autoDuration,
            placedCount: placedCount,
            placements: placements,
            unusedMarkers: Math.max(0, filtered.length - pairs),
            unusedBrolls: Math.max(0, brolls.length - pairs),
            markersTotal: filtered.length,
            brollsTotal: brolls.length
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    speed_change: {
      description: "Change the playback speed of a clip",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
          speed_percent: {
            type: "number",
            description: "Speed as percentage (100 = normal, 200 = double, 50 = half)",
          },
          reverse: {
            type: "boolean",
            description: "Reverse playback direction (default: false)",
          },
        },
        required: ["node_id", "speed_percent"],
      },
      handler: async (args: { node_id: string; speed_percent: number; reverse?: boolean }) => {
        const rev = args.reverse === true;
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");

          // Bug #136 (v1.2.37): refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;

          var clip = result.clip;
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          // Snapshot timing before setSpeed — Premiere 26 can null-out clip timing
          // as a side effect of setSpeed (shifts source in/out instead of changing
          // playback rate). Detect and honest-fail instead of silently corrupting.
          var startTicksBefore = null, endTicksBefore = null;
          try { if (clip.start && clip.start.ticks) startTicksBefore = String(clip.start.ticks); } catch(eSB) {}
          try { if (clip.end && clip.end.ticks) endTicksBefore = String(clip.end.ticks); } catch(eEB) {}

          // Probe multiple setSpeed signatures (25.4 needs 5-arg string-"1" form;
          // Premiere 26 behaviour varies — probe from longest to shortest).
          var spd = ${args.speed_percent};
          var rev = ${rev ? "true" : "false"};
          var sigUsed = null;
          var attempts = [];
          var sigs = [
            { args: [spd, "1", false, rev, false], label: "setSpeed(speed,'1',false,rev,false)" },
            { args: [spd, "1", false, rev],        label: "setSpeed(speed,'1',false,rev)" },
            { args: [spd, "1", false],             label: "setSpeed(speed,'1',false)" },
            { args: [spd, "1"],                    label: "setSpeed(speed,'1')" },
            { args: [spd],                         label: "setSpeed(speed)" }
          ];
          for (var s = 0; s < sigs.length && !sigUsed; s++) {
            var attempt = { signature: sigs[s].label, thrown: false };
            try {
              var a = sigs[s].args;
              if (a.length === 5) qeClip.setSpeed(a[0], a[1], a[2], a[3], a[4]);
              else if (a.length === 4) qeClip.setSpeed(a[0], a[1], a[2], a[3]);
              else if (a.length === 3) qeClip.setSpeed(a[0], a[1], a[2]);
              else if (a.length === 2) qeClip.setSpeed(a[0], a[1]);
              else qeClip.setSpeed(a[0]);
              attempt.ok = true;
              sigUsed = sigs[s].label;
            } catch(eS) {
              attempt.thrown = true;
              attempt.error = eS.toString();
            }
            attempts.push(attempt);
          }
          if (!sigUsed) {
            return __error({ reason: "speed_change: qeClip.setSpeed rejected every signature", _attempts: attempts });
          }

          // Verify timing was not nulled out by setSpeed (Premiere 26 regression).
          var startTicksAfter = null, endTicksAfter = null;
          try { if (clip.start && clip.start.ticks) startTicksAfter = String(clip.start.ticks); } catch(eSA2) {}
          try { if (clip.end && clip.end.ticks) endTicksAfter = String(clip.end.ticks); } catch(eEA2) {}
          var timingNulled = (startTicksBefore !== null && startTicksAfter === null)
                          || (endTicksBefore !== null && endTicksAfter === null);
          if (timingNulled) {
            return __error({
              reason: "speed_change: setSpeed corrupted clip timing (start/end became null). This is a known Premiere 26 regression where qeClip.setSpeed shifts source in/out instead of changing playback rate.",
              signatureUsed: sigUsed,
              startBefore: startTicksBefore,
              endBefore: endTicksBefore,
              startAfter: startTicksAfter,
              endAfter: endTicksAfter,
              workaround: "Use Premiere UI: right-click the clip → Speed/Duration, or Clip menu → Speed/Duration."
            });
          }

          return __result({
            speedChanged: true,
            clipName: clip.name,
            speed: spd,
            reverse: rev,
            signatureUsed: sigUsed
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_clip_time_interpolation: {
      description:
        "Set how Premiere generates intermediate frames when a clip's speed differs from native (e.g., slow-mo). " +
        "Frame Sample (default) drops/duplicates frames; Frame Blend cross-fades adjacent frames; Optical Flow uses motion estimation for smoother results (recommended for slow-mo). " +
        "Note: Premiere 25.4 does NOT expose speed-ramp keyframes via ExtendScript — use this for the clip's flat interpolation method, and combine with `speed_change` for flat speed.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the video clip" },
          interpolation: {
            type: "string",
            enum: ["Frame Sample", "Frame Blend", "Optical Flow"],
            description: "Time interpolation algorithm",
          },
        },
        required: ["node_id", "interpolation"],
      },
      handler: async (args: { node_id: string; interpolation: string }) => {
        const interpMap: Record<string, number> = {
          "Frame Sample": 0,
          "Frame Blend": 1,
          "Optical Flow": 2,
        };
        const v = interpMap[args.interpolation];
        if (v === undefined) throw new Error(`Invalid interpolation: ${args.interpolation}`);

        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          // Bug #136 (v1.2.37): refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;
          if (result.trackType !== "video") return __error("Time interpolation applies only to video clips");

          var qeTrack = qeSeq.getVideoTrackAt(result.trackIndex);
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");
          if (typeof qeClip.setTimeInterpolationType !== "function") return __error("setTimeInterpolationType unavailable in this Premiere build");

          qeClip.setTimeInterpolationType(${v});
          return __result({
            clipName: result.clip.name,
            interpolation: "${escapeForExtendScript(args.interpolation)}",
            interpolationType: ${v}
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    razor_timeline_at_time: {
      description:
        "Razor (cut) across multiple tracks at an absolute timeline time. If no track indices are provided, all video and audio tracks are cut. Uses QE DOM. " +
        "Bug #129 fix: previously `cutVideoTracks`/`cutAudioTracks` listed every track razor() ran on, even when " +
        "QE silently performed no split (Premiere 25.4 QE behaviour). The tool now verifies each track's DOM clip " +
        "count actually increased, tries a ticks-form fallback when the timecode form is a no-op, and returns a " +
        "clear error when 0 clips were actually split.",
      parameters: {
        type: "object" as const,
        properties: {
          time_seconds: {
            type: "number",
            description: "Absolute timeline time in seconds where to cut",
          },
          video_track_indices: {
            type: "array",
            description: "Optional list of video track indices. Defaults to all video tracks.",
          },
          audio_track_indices: {
            type: "array",
            description: "Optional list of audio track indices. Defaults to all audio tracks.",
          },
        },
        required: ["time_seconds"],
      },
      handler: async (args: {
        time_seconds: number;
        video_track_indices?: number[];
        audio_track_indices?: number[];
      }) => {
        const videoIndices = JSON.stringify(args.video_track_indices ?? []);
        const audioIndices = JSON.stringify(args.audio_track_indices ?? []);
        const script = buildToolScript(`
          try {
            app.enableQE();
            var seq = app.project.activeSequence;
            if (!seq) return __error("No active sequence");

            var fps = __getSequenceFps(seq);
            var totalFrames = Math.round(${args.time_seconds} * fps);
            var hours = Math.floor(totalFrames / (fps * 3600));
            var mins = Math.floor((totalFrames % (fps * 3600)) / (fps * 60));
            var secs = Math.floor((totalFrames % (fps * 60)) / fps);
            var frames = Math.round(totalFrames % fps);
            var tc = __pad(hours) + ":" + __pad(mins) + ":" + __pad(secs) + ":" + __pad(frames);

            var qeSeq = qe.project.getActiveSequence();
            if (!qeSeq) return __error("QE active sequence unavailable");

            function buildIndices(count, requested) {
              if (!requested || requested.length === 0) {
                var all = [];
                for (var idx = 0; idx < count; idx++) all.push(idx);
                return all;
              }
              return requested;
            }

            var requestedV = ${videoIndices};
            var requestedA = ${audioIndices};
            var finalV = buildIndices(seq.videoTracks.numTracks, requestedV);
            var finalA = buildIndices(seq.audioTracks.numTracks, requestedA);
            var cutV = [], cutA = [];

            // Ticks-string form — needed as a fallback because on Premiere 25.4 QE razor()
            // can no-op on the timecode form (mirrors razor_all_tracks bug #128 fix).
            var ticksStr = __secondsToTicks(${args.time_seconds}).toString();
            var atSeconds = ${args.time_seconds};

            // Razor one track: try timecode form, verify DOM clip count grew, else retry ticks form.
            // Returns { split: bool, before: n, after: n, atBoundary: bool, error: str }.
            function razorTrack(qeTrack, domTrack) {
              var before = domTrack.clips.numItems;

              // Was the razor time exactly on a clip start/end? Then a no-op is expected, not a bug.
              var atBoundary = false;
              for (var c = 0; c < before; c++) {
                var cs = __ticksToSeconds(domTrack.clips[c].start.ticks);
                var ce = __ticksToSeconds(domTrack.clips[c].end.ticks);
                if (Math.abs(cs - atSeconds) < 1e-6 || Math.abs(ce - atSeconds) < 1e-6) { atBoundary = true; }
              }

              var err = "";
              try { qeTrack.razor(tc); } catch(e1) { err = e1.toString(); }
              var after = domTrack.clips.numItems;
              if (after <= before && !err) {
                try { qeTrack.razor(ticksStr); } catch(e2) { err = e2.toString(); }
                after = domTrack.clips.numItems;
              }
              return { split: after > before, before: before, after: after, atBoundary: atBoundary, error: err };
            }

            var attempted = 0;
            var boundarySkips = 0;
            var trackResults = [];
            var firstError = "";

            for (var i = 0; i < finalV.length; i++) {
              var vi = finalV[i];
              if (vi < 0 || vi >= seq.videoTracks.numTracks) continue;
              var qv = qeSeq.getVideoTrackAt(vi);
              var dv = seq.videoTracks[vi];
              if (!qv || !dv) continue;
              attempted++;
              var rv = razorTrack(qv, dv);
              if (rv.split) cutV.push(vi);
              if (rv.atBoundary && !rv.split) boundarySkips++;
              if (rv.error && !firstError) firstError = rv.error;
              trackResults.push({ type: "video", index: vi, split: rv.split,
                clipsBefore: rv.before, clipsAfter: rv.after, atBoundary: rv.atBoundary });
            }
            for (var j = 0; j < finalA.length; j++) {
              var ai = finalA[j];
              if (ai < 0 || ai >= seq.audioTracks.numTracks) continue;
              var qa = qeSeq.getAudioTrackAt(ai);
              var da = seq.audioTracks[ai];
              if (!qa || !da) continue;
              attempted++;
              var ra = razorTrack(qa, da);
              if (ra.split) cutA.push(ai);
              if (ra.atBoundary && !ra.split) boundarySkips++;
              if (ra.error && !firstError) firstError = ra.error;
              trackResults.push({ type: "audio", index: ai, split: ra.split,
                clipsBefore: ra.before, clipsAfter: ra.after, atBoundary: ra.atBoundary });
            }

            if (cutV.length === 0 && cutA.length === 0) {
              return __error({
                reason: "razor_timeline_at_time: razor() ran on " + attempted + " track(s) but split 0 clips " +
                  "(DOM clip count did not increase on any track).",
                timeSeconds: ${args.time_seconds},
                timecode: tc,
                boundarySkips: boundarySkips,
                firstError: firstError || null,
                tip: boundarySkips === attempted
                  ? "The razor time falls exactly on a clip boundary on every track — nothing to split there. Pick a time inside a clip."
                  : "QE razor() ran without splitting. Both the timecode and ticks argument forms were tried. This may be the Premiere 25.4 QE razor regression.",
                trackResults: trackResults
              });
            }

            return __result({
              timeSeconds: ${args.time_seconds},
              timecode: tc,
              cutVideoTracks: cutV,
              cutAudioTracks: cutA,
              attempted: attempted,
              boundarySkips: boundarySkips,
              trackResults: trackResults
            });
          } catch (e) {
            return __error("Razor failed: " + e.toString());
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    link_audio_video: {
      description:
        "Link or unlink the audio and video components of a clip on the timeline so they move/edit together.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the clip (audio or video portion)" },
          linked: { type: "boolean", description: "true to link (default), false to unlink" },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; linked?: boolean }) => {
        const linked = args.linked !== false;
        const script = buildToolScript(`
          // Bug #136 (v1.2.37): refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;
          var clip = result.clip;
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          try {
            seq.setSelection([clip], true);
            if (${linked}) {
              if (app.project.executeCommand) {
                app.project.executeCommand(7, "Link"); // best-effort
              }
              if (clip.linkedItems) {
                return __result({ linked: true, hasLinkedItems: true });
              }
            } else {
              if (clip.unlink) clip.unlink();
            }
            return __result({ linked: ${linked}, clipName: clip.name });
          } catch (ex) {
            return __error("Link/unlink failed: " + ex.toString());
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
  };
}
