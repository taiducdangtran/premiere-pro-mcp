import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getAdvancedTools(bridgeOptions: BridgeOptions) {
  const tools = {
    ripple_delete: {
      description: "Ripple delete a clip (removes clip and closes the gap). Uses QE DOM.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip to ripple delete",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string }) => {
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");

          // Bug #136 (v1.2.37): refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;

          var qeTrack = result.trackType === "video"
            ? qeSeq.getVideoTrackAt(result.trackIndex)
            : qeSeq.getAudioTrackAt(result.trackIndex);
          if (!qeTrack) return __error("QE track not found");
          
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");
          
          qeClip.rippleDelete();
          return __result({ rippleDeleted: true, clipName: result.clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    ripple_delete_range: {
      description:
        "Remove a time range [start, end] from the active sequence and ripple-close the gap across ALL targeted tracks UNIFORMLY (keeps audio/video in sync). " +
        "This is the missing primitive for auto rough-cut: `ripple_delete` only closes one clip's gap per track, which DESYNCS tracks whose content differs across the range. This tool instead razors every targeted track at `start` and `end`, lifts the isolated middle segments, then translates every downstream clip LEFT by exactly (end - start) on every track — so all tracks shift by the same amount regardless of their per-track structure. " +
        "Verified-live mechanism (Premiere 26.2.2, 2026-06-04): the downstream shift uses `clip.move(Time)`, which TRANSLATES the clip (start AND end shift, source in/out preserved). It does NOT use `clip.start = Time` — that RESIZES the left edge (stretches the clip and corrupts its source range), a real bug caught during SANDBOX verification. `clip.remove(false,false)` is a true LIFT here (leaves a gap, no ripple). Each razor is DOM-clip-count read-back verified (reuses the #128 `razor_all_tracks` mechanism); downstream clips are re-found by nodeId after the lift (refs go stale across a collection-mutating remove) and each move is read-back verified to sub-frame tolerance. The frame grid is computed as an INTEGER tick value so NTSC (29.97/23.976) boundaries land on Premiere's true grid. " +
        "TWO-PHASE / ABORT-SAFE: it first razors + validates every targeted track, then mutates only if ALL are safe. If a targeted track is LOCKED with clips in the range, or a clip still straddles a boundary after razoring (a silent razor no-op), the whole op ABORTS before any lift/move — `removed:false, aborted:true, abortReasons[]` — so no track is left desynced and no content is lost (the only thing done is harmless razor cuts, Ctrl+Z to revert). Locked tracks that are EMPTY in the range are skipped harmlessly. With `ripple_markers=true` (default) sequence markers after `start` shift left by the removed duration and markers inside the range are deleted. " +
        "CAVEATS: (a) for multiple ranges, call latest-range-first (end→start, descending time) so earlier timecodes don't shift under you — the orchestrator must order them; (b) if any single downstream move fails read-back the response carries `syncIntegrity:false` + the offending clip so the caller can undo.",
      parameters: {
        type: "object" as const,
        properties: {
          start_seconds: { type: "number", description: "Range start in seconds (>= 0)." },
          end_seconds: { type: "number", description: "Range end in seconds (must be > start_seconds)." },
          track_type: {
            type: "string",
            enum: ["video", "audio", "both"],
            description: "Which track types to ripple (default 'both'). Use 'both' to keep linked V+A in sync.",
          },
          ripple_markers: {
            type: "boolean",
            description: "Also shift sequence markers after `start` left by the removed duration (markers inside the range are deleted). Default true.",
          },
        },
        required: ["start_seconds", "end_seconds"],
      },
      handler: async (args: { start_seconds: number; end_seconds: number; track_type?: string; ripple_markers?: boolean }) => {
        const trackType = (args.track_type === "video" || args.track_type === "audio") ? args.track_type : "both";
        const rippleMarkers = args.ripple_markers !== false;
        const script = buildToolScript(`
          // ripple_delete_range (auto rough-cut primitive). Building blocks are all
          // host-verified: QE razor + DOM clip-count read-back (#128 razor_all_tracks),
          // DOM lift (clip.remove(false,false)), DOM start-set probe-chain (#125 move_clip).
          app.enableQE();
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("QE active sequence unavailable");

          // Frame grid as an INTEGER tick value. TICKS_PER_SECOND/fps can be fractional on
          // NTSC (29.97/23.976) when fps is the rounded decimal; a fractional ticksPerFrame
          // would push snapped boundaries off Premiere's true grid (razor snaps to the real
          // frame) and mis-classify clips → data loss. Round to the nearest integer tick.
          var fps = __getSequenceFps(seq);
          var ticksPerFrame = (typeof fps === "number" && fps > 0) ? Math.round(TICKS_PER_SECOND / fps) : 0;
          function snapTicks(tk) {
            if (ticksPerFrame <= 0) return Math.round(tk);
            return Math.round(tk / ticksPerFrame) * ticksPerFrame; // integer (tk/int*int)
          }

          var startTicks = snapTicks(__secondsToTicks(${args.start_seconds}));
          var endTicks = snapTicks(__secondsToTicks(${args.end_seconds}));
          var delta = endTicks - startTicks;
          if (delta <= 0) {
            return __error("ripple_delete_range: end_seconds (" + ${args.end_seconds} + ") must be > start_seconds (" + ${args.start_seconds} + ") and at least one frame apart.");
          }
          if (startTicks < 0) {
            return __error("ripple_delete_range: start_seconds must be >= 0.");
          }

          var startSec = __ticksToSeconds(String(startTicks));
          var endSec = __ticksToSeconds(String(endTicks));
          var startTc = __ticksToTimecode(String(startTicks), fps);
          var endTc = __ticksToTimecode(String(endTicks), fps);
          // Bucketing uses a HALF-FRAME slack (sub-frame grid drift must not mis-classify);
          // the move read-back uses a QUARTER-FRAME slack (tight enough to flag a 1-frame
          // desync, loose enough for clip.move float rounding).
          var htol = (ticksPerFrame > 0) ? Math.round(ticksPerFrame / 2) : 2500000;
          var shiftTol = (ticksPerFrame > 0) ? Math.round(ticksPerFrame / 4) : 1250000;

          function findByNodeId(domTrack, nodeId) {
            for (var i = 0; i < domTrack.clips.numItems; i++) {
              if (String(domTrack.clips[i].nodeId) === nodeId) return domTrack.clips[i];
            }
            return null;
          }

          // QE razor (mirrors razor_all_tracks #128): try ticks, verify DOM clip count grew,
          // else retry timecode form. boundary=true => a cut already exists there (not a fail).
          function razorAt(qeTrack, domTrack, tk) {
            var before = domTrack.clips.numItems;
            var onBoundary = false;
            for (var c = 0; c < before; c++) {
              if (Math.abs(parseFloat(domTrack.clips[c].start.ticks) - tk) < htol ||
                  Math.abs(parseFloat(domTrack.clips[c].end.ticks) - tk) < htol) { onBoundary = true; break; }
            }
            if (onBoundary) return { split: false, boundary: true };
            try { qeTrack.razor(String(tk)); } catch (e1) {}
            if (domTrack.clips.numItems <= before) {
              try { qeTrack.razor(__ticksToTimecode(String(tk), fps)); } catch (e2) {}
            }
            return { split: domTrack.clips.numItems > before, boundary: false };
          }

          // Translate a clip LEFT by deltaTicks, preserving duration AND source in/out.
          // Verified live (2026-06-04, 26.2.2): clip.move(Time) TRANSLATES (start+end shift,
          // inPoint/outPoint unchanged). clip.start = Time instead RESIZES the left edge
          // (stretches the clip, corrupts source) — never use it for a move.
          function shiftLeftVerified(clip, deltaTicks) {
            if (typeof clip.move !== "function") return null;
            var startBefore;
            try { startBefore = parseFloat(clip.start.ticks); } catch (eSB) { return null; }
            var target = startBefore - deltaTicks;
            try { var d = new Time(); d.seconds = -(deltaTicks / TICKS_PER_SECOND); clip.move(d); }
            catch (eMv) { return null; }
            var startAfter;
            try { startAfter = parseFloat(clip.start.ticks); } catch (eSA) { return null; }
            return (Math.abs(startAfter - target) <= shiftTol) ? "move" : null;
          }

          function isLocked(domTrack) {
            try {
              if (typeof domTrack.isLocked === "function") return domTrack.isLocked();
              if (typeof domTrack.isLocked !== "undefined") return domTrack.isLocked === true;
            } catch (eL) {}
            return false;
          }
          // Does the track have any clip overlapping [startTicks, endTicks)?
          function overlapsRange(domTrack) {
            for (var i = 0; i < domTrack.clips.numItems; i++) {
              var cs = parseFloat(domTrack.clips[i].start.ticks);
              var ce = parseFloat(domTrack.clips[i].end.ticks);
              if (cs < endTicks - htol && ce > startTicks + htol) return true;
            }
            return false;
          }

          // Collect targeted DOM/QE track pairs.
          var pairs = [];
          if ("${trackType}" !== "audio") {
            for (var vt = 0; vt < seq.videoTracks.numTracks; vt++) {
              pairs.push({ type: "video", index: vt, dom: seq.videoTracks[vt], qe: qeSeq.getVideoTrackAt(vt) });
            }
          }
          if ("${trackType}" !== "video") {
            for (var at = 0; at < seq.audioTracks.numTracks; at++) {
              pairs.push({ type: "audio", index: at, dom: seq.audioTracks[at], qe: qeSeq.getAudioTrackAt(at) });
            }
          }

          // ===== PHASE A: razor + validate (NO lift/move yet) =====
          // A locked or un-cleanly-razored track that has content in the range would desync
          // the others, so we plan every track first and ABORT (before any destructive edit)
          // if any targeted track can't be rippled cleanly. The only mutation in this phase
          // is razoring (adds cut points — no data loss, undoable).
          var plan = [], abortReasons = [], lockedSkipped = 0, trackResults = [];
          var effDelta = null; // actual lifted span (the QE razor may land ~1 frame off the request)

          for (var p = 0; p < pairs.length; p++) {
            var pr = pairs[p];
            if (!pr.dom || !pr.qe) continue;

            if (isLocked(pr.dom)) {
              if (overlapsRange(pr.dom)) {
                abortReasons.push((pr.type) + " track " + pr.index + " is LOCKED but has clips in the range — rippling the others would desync it. Unlock it or exclude it (track_type).");
              } else {
                lockedSkipped++;
                trackResults.push({ type: pr.type, index: pr.index, skipped: "locked (empty in range)" });
              }
              continue;
            }

            var rS = razorAt(pr.qe, pr.dom, startTicks);
            var rE = razorAt(pr.qe, pr.dom, endTicks);

            // Re-anchor to where the razor ACTUALLY cut. The QE razor snaps the cut to the
            // CLIP's frame grid, which can differ from the requested tick by ~1+ frame (most
            // visibly when the clip's fps ≠ the sequence fps — e.g. a 30fps insert on a 59.94
            // timeline). Classifying against the REQUESTED startTicks/endTicks with only a
            // half-frame slack then mis-reads the real (clean) cut as a "straddle" and aborts
            // the whole ripple (Sprint-1 verify bug). Snap to the clip edges nearest the
            // requested boundaries (within a few-frame window) and classify against THOSE.
            var wtol = (ticksPerFrame > 0) ? ticksPerFrame * 3 : 15000000; // ~3-frame search window
            var aStart = startTicks, aEnd = endTicks, dS = wtol + 1, dE = wtol + 1;
            for (var bi = 0; bi < pr.dom.clips.numItems; bi++) {
              var be = [parseFloat(pr.dom.clips[bi].start.ticks), parseFloat(pr.dom.clips[bi].end.ticks)];
              for (var ek = 0; ek < 2; ek++) {
                var d1 = Math.abs(be[ek] - startTicks);
                if (d1 <= wtol && d1 < dS) { dS = d1; aStart = be[ek]; }
                var d2 = Math.abs(be[ek] - endTicks);
                if (d2 <= wtol && d2 < dE) { dE = d2; aEnd = be[ek]; }
              }
            }

            // Classify by half-open membership against the ACTUAL cut edges (half-frame slack).
            // A clip neither fully-inside nor purely upstream/downstream STRADDLES => the razor
            // genuinely no-opped (the clip spans well past the range) => unsafe (would delete
            // wanted content) => abort.
            var middles = [], downs = [], straddle = null;
            for (var ci = 0; ci < pr.dom.clips.numItems; ci++) {
              var cl = pr.dom.clips[ci];
              var cs = parseFloat(cl.start.ticks);
              var ce = parseFloat(cl.end.ticks);
              var fullyInside = (cs >= aStart - htol && ce <= aEnd + htol);
              var isUpstream = (ce <= aStart + htol);
              var isDownstream = (cs >= aEnd - htol);
              if (fullyInside) middles.push({ nodeId: String(cl.nodeId) });
              else if (isUpstream) { /* untouched */ }
              else if (isDownstream) downs.push({ nodeId: String(cl.nodeId), os: cs });
              else { straddle = { name: cl.name, startSeconds: __ticksToSeconds(String(cs)), endSeconds: __ticksToSeconds(String(ce)) }; break; }
            }
            if (straddle) {
              abortReasons.push((pr.type) + " track " + pr.index + " has a clip straddling a boundary after razor (razor no-op?) — '" + straddle.name + "' [" + straddle.startSeconds + "," + straddle.endSeconds + "]. Aborted to avoid deleting wanted content.");
              continue;
            }
            // Record the actual lifted span (the QE razor may land ~1 frame off the request, so
            // the real gap can differ from endTicks-startTicks by a frame). For linked A/V from
            // the same source every track's span is identical → all tracks ripple by the same
            // amount → stays in sync. Use the first content track's span as the global delta.
            if (middles.length > 0 && (aEnd - aStart) > 0 && effDelta === null) effDelta = aEnd - aStart;
            downs.sort(function (a, b) { return a.os - b.os; }); // left-to-right
            plan.push({ pr: pr, middles: middles, downs: downs, rS: rS, rE: rE });
          }

          // ABORT before any lift/move if any track is unsafe (zero data loss; the razor
          // cuts added above are harmless and can be undone with Ctrl+Z).
          if (abortReasons.length > 0) {
            return __result({
              removed: false, aborted: true, syncIntegrity: false,
              tool: "ripple_delete_range",
              start: startSec, end: endSec, durationRemoved: __ticksToSeconds(String(delta)),
              abortReasons: abortReasons,
              note: "Aborted before any lift/move to keep tracks in sync — no clips were deleted or shifted. Razor cut-points may have been added (harmless; Ctrl+Z to revert)."
            });
          }

          // Ripple by the ACTUAL lifted span, not the requested width — the QE razor can land
          // ~1 frame off the request (clip-fps grid), making the real gap differ by a frame.
          // effDelta is uniform across tracks (same-source linked A/V razor identically) so all
          // tracks still shift by the same amount → no desync.
          if (effDelta !== null && effDelta > 0) delta = Math.round(effDelta);

          // ===== PHASE B: mutate (all targeted tracks validated clean) =====
          var clipsDeleted = 0, clipsShifted = 0, shiftFailures = [];
          for (var pl = 0; pl < plan.length; pl++) {
            var tp = plan[pl];
            // lift middles — re-find by nodeId each time (the collection re-indexes on remove)
            var deletedHere = 0;
            for (var m = 0; m < tp.middles.length; m++) {
              var mc = findByNodeId(tp.pr.dom, tp.middles[m].nodeId);
              if (mc) { try { mc.remove(false, false); deletedHere++; } catch (eRm) {} }
            }
            // move downstream — re-find by nodeId AFTER the lifts (refs can go stale across
            // a collection-mutating remove; mirrors move_clip_to_track's nodeId re-find).
            var shiftedHere = 0;
            for (var dn = 0; dn < tp.downs.length; dn++) {
              var dc = findByNodeId(tp.pr.dom, tp.downs[dn].nodeId);
              if (!dc) { shiftFailures.push({ type: tp.pr.type, index: tp.pr.index, nodeId: tp.downs[dn].nodeId, reason: "clip not found after lift" }); continue; }
              var sig = shiftLeftVerified(dc, delta);
              if (sig === "move") shiftedHere++;
              else {
                var nm = ""; try { nm = dc.name; } catch (eN) {}
                shiftFailures.push({ type: tp.pr.type, index: tp.pr.index, clip: nm, fromSeconds: __ticksToSeconds(String(tp.downs[dn].os)) });
              }
            }
            clipsDeleted += deletedHere;
            clipsShifted += shiftedHere;
            trackResults.push({
              type: tp.pr.type, index: tp.pr.index,
              razorStart: tp.rS.split, razorStartBoundary: tp.rS.boundary,
              razorEnd: tp.rE.split, razorEndBoundary: tp.rE.boundary,
              clipsDeleted: deletedHere, clipsShifted: shiftedHere
            });
          }

          // markers — integer-safe shift; surface failures instead of swallowing them.
          var markersShifted = 0, markersDeleted = 0, markerFailures = 0;
          if (${rippleMarkers ? "true" : "false"}) {
            try {
              var mk = seq.markers;
              if (mk && mk.numMarkers > 0) {
                var toDelete = [], toShift = [];
                var cur = mk.getFirstMarker();
                while (cur) {
                  var mt = parseFloat(cur.start.ticks);
                  if (mt >= startTicks - htol && mt < endTicks - htol) toDelete.push(cur);
                  else if (mt >= endTicks - htol) toShift.push(cur);
                  cur = mk.getNextMarker(cur);
                }
                for (var sM = 0; sM < toShift.length; sM++) {
                  try {
                    var newT = Math.round(parseFloat(toShift[sM].start.ticks) - delta);
                    var tt = new Time(); tt.ticks = String(newT);
                    toShift[sM].start = tt; markersShifted++;
                  } catch (eMs) { markerFailures++; }
                }
                for (var dM = 0; dM < toDelete.length; dM++) {
                  try { mk.deleteMarker(toDelete[dM]); markersDeleted++; } catch (eMd) { markerFailures++; }
                }
              }
            } catch (eMk) {}
          }

          // new duration: scan ALL tracks (an untargeted track may be the longest).
          var newEnd = 0;
          try {
            for (var qv = 0; qv < seq.videoTracks.numTracks; qv++) {
              var dtv = seq.videoTracks[qv];
              for (var qvc = 0; qvc < dtv.clips.numItems; qvc++) { var cev = parseFloat(dtv.clips[qvc].end.ticks); if (cev > newEnd) newEnd = cev; }
            }
            for (var qa = 0; qa < seq.audioTracks.numTracks; qa++) {
              var dta = seq.audioTracks[qa];
              for (var qac = 0; qac < dta.clips.numItems; qac++) { var cea = parseFloat(dta.clips[qac].end.ticks); if (cea > newEnd) newEnd = cea; }
            }
          } catch (eDur) {}

          var videoAffected = 0, audioAffected = 0;
          for (var pl2 = 0; pl2 < plan.length; pl2++) {
            if (plan[pl2].pr.type === "video") videoAffected++; else audioAffected++;
          }

          return __result({
            removed: (clipsDeleted > 0 || clipsShifted > 0),
            start: startSec, end: endSec, durationRemoved: __ticksToSeconds(String(delta)),
            startTimecode: startTc, endTimecode: endTc,
            tracksAffected: { video: videoAffected, audio: audioAffected },
            clipsDeleted: clipsDeleted, clipsShifted: clipsShifted,
            markersShifted: markersShifted, markersDeleted: markersDeleted, markerFailures: markerFailures,
            lockedSkipped: lockedSkipped,
            newSequenceDuration: __ticksToSeconds(String(newEnd)),
            syncIntegrity: (shiftFailures.length === 0),
            shiftFailures: shiftFailures,
            trackResults: trackResults,
            note: (shiftFailures.length > 0)
              ? "One or more downstream clips could not be shifted/verified — sync may be broken on those tracks. Undo and retry."
              : "Range ripple-deleted uniformly across targeted tracks. For multiple ranges call latest-first (end→start) to avoid timecode drift."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    // ⚠️ DATA-CORRUPTION SAFETY: roll/slide/slip in 25.4 QE have a unit-conversion regression
    // that causes massive clip displacement (~69,600s for a 0.5s offset) when called with
    // ticks-string. The exact correct signature is unknown without controlled testing
    // (test reproduction caused real data loss). These tools are DISABLED until verified.
    // Workaround: use the Premiere UI keyboard shortcuts Y (slip), U (slide), N (rolling edit).
    roll_edit: {
      description: "⚠️ DISABLED in 25.4 due to data-corruption bug (clip displaced ~69k seconds). Use UI rolling-edit tool (N) instead. See docs/bugs/archive/notebug.md Bug #39.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the clip" },
          offset_seconds: { type: "number", description: "Offset in seconds" },
        },
        required: ["node_id", "offset_seconds"],
      },
      handler: async (_args: { node_id: string; offset_seconds: number }) => {
        return {
          success: false,
          error:
            "roll_edit is temporarily disabled in Premiere 25.4 due to a data-corruption bug — the QE.roll API has a unit-conversion regression that displaces clips by tens of thousands of seconds. Use the Premiere UI rolling-edit tool (keyboard 'N') until the correct ticks/seconds signature is verified. Tracked in docs/bugs/archive/notebug.md Bug #39.",
        };
      },
    },

    slide_edit: {
      description: "⚠️ DISABLED in 25.4 due to data-corruption bug. Use UI slide tool (U) instead. See docs/bugs/archive/notebug.md Bug #39.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the clip" },
          offset_seconds: { type: "number", description: "Offset in seconds" },
        },
        required: ["node_id", "offset_seconds"],
      },
      handler: async (_args: { node_id: string; offset_seconds: number }) => {
        return {
          success: false,
          error:
            "slide_edit is temporarily disabled in Premiere 25.4 due to a data-corruption bug — QE.slide API has a unit-conversion regression. Use the Premiere UI slide tool (keyboard 'U'). Tracked in docs/bugs/archive/notebug.md Bug #39.",
        };
      },
    },

    slip_edit: {
      description: "⚠️ DISABLED in 25.4 due to data-corruption bug. Use UI slip tool (Y) instead. See docs/bugs/archive/notebug.md Bug #39.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: { type: "string", description: "Node ID of the clip" },
          offset_seconds: { type: "number", description: "Offset in seconds" },
        },
        required: ["node_id", "offset_seconds"],
      },
      handler: async (_args: { node_id: string; offset_seconds: number }) => {
        return {
          success: false,
          error:
            "slip_edit is temporarily disabled in Premiere 25.4 due to a data-corruption bug — QE.slip API has a unit-conversion regression. Use the Premiere UI slip tool (keyboard 'Y'). Tracked in docs/bugs/archive/notebug.md Bug #39.",
        };
      },
    },

    move_clip_to_track: {
      description:
        "Move a clip to a different track on the same sequence, preserving start time and trim. " +
        "Bug #149 rewrite (v1.2.66): ZERO-DATA-LOSS ordering — the v1.2.51 path called `clip.remove()` FIRST then `seq.insertClip()`, but on Premiere 26.2.2 `insertClip` silently no-ops, so the clip vanished entirely (the tool returned `failed` AFTER the source was already gone; only undo recovered it). The new flow is **place → verify → remove**: snapshot the projectItem + start/in/out + non-intrinsic effect names, place a copy on the target track via `seq.overwriteClip` (the mechanism that actually works on 26.2.2), VERIFY the new clip landed, and only then remove the source. If the placement cannot be verified, the tool ABORTS WITHOUT REMOVING the source — the original clip is left untouched (no data loss even when the API is degraded). " +
        "TARGET SAFETY: `overwriteClip` overwrites whatever occupies the destination range. By default the tool refuses to clobber occupied target-track content — set `allow_overwrite=true` to permit it (occupying clips are reported either way). The source clip's in/out are stamped onto the master projectItem (snapshot+restored) before placement so the copy lands at the exact trimmed length, never over-extending past the intended range. " +
        "CAVEATS surfaced in the response so callers know what was lost: " +
        "(a) effects are presence-only — parameter VALUES and keyframes are NOT cloned (QE addVideoEffect/addAudioEffect re-adds at defaults); " +
        "(b) intrinsic Motion/Opacity/Volume keyframes are NOT preserved; " +
        "(c) transitions on the source clip's boundaries are dropped with the clip removal; " +
        "(d) only the targeted track is moved — a linked V+A counterpart stays on its original track (caller can unlink first or call this tool twice); " +
        "(e) speed-changed clips re-land at native speed (the source in/out span differs from the timeline span). " +
        "If `force_qe_first=true`, the tool still probes the legacy in-place `qeClip.moveToTrack` first (in case a future Adobe build restores it) and only falls back to the place→verify→remove path when QE genuinely fails — default is false.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip to move",
          },
          target_track_index: {
            type: "number",
            description: "Target track index (0-based) — same track-type as the source clip (audio→audio, video→video)",
          },
          force_qe_first: {
            type: "boolean",
            description: "If true, try legacy in-place qeClip.moveToTrack first and only fall back to the place→verify→remove path on failure. Default false (moveToTrack is confirmed broken on 26.2.2).",
          },
          allow_overwrite: {
            type: "boolean",
            description: "If true, allow the move to overwrite clips already occupying the destination range on the target track. Default false → the tool aborts (no mutation) when the target range is occupied, reporting the occupying clips.",
          },
        },
        required: ["node_id", "target_track_index"],
      },
      handler: async (args: { node_id: string; target_track_index: number; force_qe_first?: boolean; allow_overwrite?: boolean }) => {
        const forceQeFirst = args.force_qe_first === true;
        const allowOverwrite = args.allow_overwrite === true;
        const script = buildToolScript(`
          // Bug #149 rewrite (v1.2.66): ZERO-DATA-LOSS place->verify->remove.
          // The v1.2.51 path removed the source FIRST then seq.insertClip()'d, but
          // insertClip silently no-ops on Premiere 26.2.2 -> the clip vanished and the
          // tool returned "failed" only AFTER the source was already gone (undo-only
          // recovery). The legacy in-place qeClip.moveToTrack is also broken on 26.2.2
          // (Sweep #40: "Not Enough Parameters" / "Illegal type" for every signature).
          // New flow: snapshot -> overwriteClip a copy onto the target -> VERIFY it
          // landed -> only THEN remove the source. If the copy can't be verified, abort
          // WITHOUT removing the source (no data loss even when the API is degraded).
          // seq.overwriteClip is the placement mechanism that actually works on 26.2.2
          // (used by overwrite_clip / add_to_timeline).

          // Big-integer (ticks string) comparison — Number() can lose precision on long
          // sequences, so compare non-negative integer strings by length then lexically.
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

          // Bug #136 (v1.2.37): refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;

          var clip = result.clip;
          var seq = app.project.activeSequence;
          var target = ${args.target_track_index};
          var isAudio = (result.trackType === "audio");
          var tracks = isAudio ? seq.audioTracks : seq.videoTracks;
          if (target < 0 || target >= tracks.numTracks) {
            return __result({
              failed: true,
              tool: "move_clip_to_track",
              error: "target_track_index out of range (numTracks=" + tracks.numTracks + ", trackType=" + result.trackType + ")"
            });
          }
          if (target === result.trackIndex) {
            return __result({
              moved: false,
              noop: true,
              note: "Clip is already on the target track (index " + target + "). Nothing to do.",
              clipName: clip.name,
              trackIndex: result.trackIndex,
              trackType: result.trackType
            });
          }

          var attempts = [];
          var forceQeFirst = ${forceQeFirst ? "true" : "false"};
          var sig = null;
          var fnLength = null;

          // Path 1 (optional, default OFF): legacy qeClip.moveToTrack — only attempted
          // if caller sets force_qe_first=true, in case a future Adobe build restores it.
          if (forceQeFirst) {
            var qeClipLegacy = __getQEClip(result);
            if (qeClipLegacy) {
              fnLength = (typeof qeClipLegacy.moveToTrack === "function") ? qeClipLegacy.moveToTrack.length : null;
              function trySig(label, fn) {
                try { fn(); attempts.push("qe " + label + ": OK"); return label; }
                catch(e) { attempts.push("qe " + label + ": " + e.toString()); return null; }
              }
              if (!sig) sig = trySig("1-arg(target)", function() { qeClipLegacy.moveToTrack(target); });
              if (!sig) sig = trySig("2-arg(target,isAudio)", function() { qeClipLegacy.moveToTrack(target, isAudio ? 1 : 0); });
              if (!sig) sig = trySig("5-arg-legacy", function() {
                if (isAudio) { qeClipLegacy.moveToTrack(-1, target, -1, -1, -1); }
                else { qeClipLegacy.moveToTrack(target, -1, -1, -1, -1); }
              });
              if (sig) {
                // Verify QE path actually moved the clip — Adobe might silently no-op.
                var qeOk = false;
                var qeTargetTrack = tracks[target];
                var startStr = clip.start.ticks;
                for (var qi = 0; qi < qeTargetTrack.clips.numItems; qi++) {
                  if (String(qeTargetTrack.clips[qi].start.ticks) === String(startStr)) { qeOk = true; break; }
                }
                if (!qeOk) {
                  attempts.push("qe " + sig + ": returned OK but read-back missed clip at target start — falling back to snapshot path");
                  sig = null;
                }
              }
            }
            if (sig) {
              return __result({
                moved: true,
                method: "qe.moveToTrack",
                signature: sig,
                fnLength: fnLength,
                clipName: clip.name,
                newTrackIndex: target,
                trackType: result.trackType,
                attempts: attempts
              });
            }
          }

          // Path 2 (default): PLACE -> VERIFY -> REMOVE (zero data loss, Bug #149).
          var allowOverwrite = ${allowOverwrite ? "true" : "false"};
          var projItem = clip.projectItem;
          if (!projItem) {
            return __result({
              failed: true,
              tool: "move_clip_to_track",
              error: "Cannot read clip.projectItem — the place path needs a project-item reference. Source clip left untouched.",
              attempts: attempts
            });
          }

          var startTicks = String(clip.start.ticks);
          var endTicks = String(clip.end.ticks);
          var srcNodeId = String(clip.nodeId);
          var srcProjItemNodeId = null;
          try { srcProjItemNodeId = String(projItem.nodeId); } catch (ePI) {}

          var snapshot = {
            name: clip.name,
            startTicks: startTicks,
            endTicks: endTicks,
            inPointTicks: null,
            outPointTicks: null,
            disabled: null,
            effects: []
          };
          try { snapshot.inPointTicks = String(clip.inPoint.ticks); } catch (eIn) {}
          try { snapshot.outPointTicks = String(clip.outPoint.ticks); } catch (eOut) {}
          try { snapshot.disabled = (clip.disabled === true); } catch (eD) {}

          // Snapshot non-intrinsic effects by displayName — re-applied via QE post-place.
          var intrinsic = { "Motion":1, "Opacity":1, "Time Remapping":1, "Volume":1, "Channel Volume":1, "Panner":1 };
          try {
            for (var ci = 0; ci < clip.components.numItems; ci++) {
              var compName = clip.components[ci].displayName;
              if (intrinsic[compName]) continue;
              snapshot.effects.push(compName);
            }
          } catch (eC) { attempts.push("effect snapshot: " + eC.toString()); }

          var destTrack = tracks[target];

          // TARGET SAFETY: refuse to clobber occupied destination range unless allowed.
          // The copy lands at exactly [startTicks,endTicks) (we stamp the projItem in/out
          // below), so this overlap check is the true footprint of the overwrite.
          var occupying = [];
          for (var oi = 0; oi < destTrack.clips.numItems; oi++) {
            var oc = destTrack.clips[oi];
            var ocS = String(oc.start.ticks), ocE = String(oc.end.ticks);
            if (__ticksOverlap(startTicks, endTicks, ocS, ocE)) {
              occupying.push({ name: oc.name, nodeId: String(oc.nodeId), startTicks: ocS, endTicks: ocE });
            }
          }
          if (occupying.length > 0 && !allowOverwrite) {
            return __result({
              failed: true,
              aborted: true,
              dataLossPrevented: true,
              tool: "move_clip_to_track",
              error: "Target track index " + target + " is occupied across the clip's range — refusing to overwrite. Move to an empty track or pass allow_overwrite=true. Source clip left untouched.",
              targetOccupied: occupying,
              snapshot: snapshot,
              attempts: attempts
            });
          }

          // Snapshot dest nodeIds (to find the NEW clip after placement).
          var beforeIds = {};
          for (var bi = 0; bi < destTrack.clips.numItems; bi++) {
            beforeIds[String(destTrack.clips[bi].nodeId)] = true;
          }

          // Stamp the source clip's in/out onto the master projItem so overwriteClip
          // places a copy of the exact trimmed length (never over-extends past endTicks).
          // Snapshot+restore the shared bin entry — see master-projectitem-mutation-pattern.
          var prevInTicks = null, prevOutTicks = null;
          try { var pIn = projItem.getInPoint(); if (pIn && pIn.ticks) prevInTicks = String(pIn.ticks); } catch (ePin) {}
          try { var pOut = projItem.getOutPoint(); if (pOut && pOut.ticks) prevOutTicks = String(pOut.ticks); } catch (ePout) {}

          var boundedPlacement = true;
          if (snapshot.inPointTicks !== null && snapshot.outPointTicks !== null) {
            var stampOk = true;
            try {
              projItem.setInPoint(snapshot.inPointTicks, 4);
              projItem.setOutPoint(snapshot.outPointTicks, 4);
            } catch (eStamp) { stampOk = false; attempts.push("projItem stamp in/out: " + eStamp.toString()); }
            if (!stampOk) {
              // Could not bound the placement length — abort BEFORE placing so we never
              // over-extend an overwrite into target content the check didn't cover.
              try { if (prevInTicks !== null) projItem.setInPoint(prevInTicks, 4); } catch (eR1) {}
              try { if (prevOutTicks !== null) projItem.setOutPoint(prevOutTicks, 4); } catch (eR2) {}
              return __result({
                failed: true,
                aborted: true,
                dataLossPrevented: true,
                tool: "move_clip_to_track",
                error: "Could not stamp source in/out onto the master projectItem; aborting before placement to avoid an unbounded overwrite. Source clip is intact.",
                snapshot: snapshot,
                attempts: attempts
              });
            }
          } else {
            // Synthetic clip (title/matte/bars) with no readable source in/out — placement
            // length falls back to the projItem default; surface that it wasn't bounded.
            boundedPlacement = false;
          }

          // PLACE a copy on the target track via overwriteClip (works on 26.2.2). Source
          // is NOT removed yet — if this no-ops we must leave the original intact.
          var placeErr = null;
          try {
            if (isAudio) { seq.overwriteClip(projItem, startTicks, -1, target); }
            else { seq.overwriteClip(projItem, startTicks, target, -1); }
            attempts.push("seq.overwriteClip(target=" + target + "): OK");
          } catch (eO) {
            placeErr = eO.toString();
            attempts.push("seq.overwriteClip threw: " + placeErr);
          }

          // Restore the master projItem in/out — ALWAYS, even if placement threw.
          try { if (prevInTicks !== null) projItem.setInPoint(prevInTicks, 4); } catch (eRr1) {}
          try { if (prevOutTicks !== null) projItem.setOutPoint(prevOutTicks, 4); } catch (eRr2) {}

          // Locate the new clip: a NEW nodeId at startTicks, ideally from our source projItem.
          var newClip = null;
          for (var ai = 0; ai < destTrack.clips.numItems; ai++) {
            var nc = destTrack.clips[ai];
            if (beforeIds[String(nc.nodeId)]) continue;
            if (String(nc.start.ticks) !== startTicks) continue;
            var ncPI = null;
            try { ncPI = (nc.projectItem ? String(nc.projectItem.nodeId) : null); } catch (eNc) {}
            if (srcProjItemNodeId === null || ncPI === null || ncPI === srcProjItemNodeId) { newClip = nc; break; }
          }
          if (!newClip) {
            // Looser fallback: any new nodeId sitting at startTicks.
            for (var aj = 0; aj < destTrack.clips.numItems; aj++) {
              var nc2 = destTrack.clips[aj];
              if (!beforeIds[String(nc2.nodeId)] && String(nc2.start.ticks) === startTicks) { newClip = nc2; break; }
            }
          }

          // VERIFY: if the copy can't be found, the placement no-op'd. ABORT WITHOUT
          // REMOVING the source — the original clip is still on its track (no data loss).
          if (!newClip) {
            return __result({
              failed: true,
              aborted: true,
              dataLossPrevented: true,
              tool: "move_clip_to_track",
              error: "Placement could not be verified on target track " + target + " (overwriteClip no-op / degraded API). Source clip was NOT removed and is intact." + (placeErr ? " overwriteClip error: " + placeErr : ""),
              snapshot: snapshot,
              attempts: attempts
            });
          }

          // Placement verified -> NOW remove the source. Re-find it by nodeId on its own
          // track (the held reference may be stale after the edit).
          var srcTrack = tracks[result.trackIndex];
          var srcClip = null;
          for (var si = 0; si < srcTrack.clips.numItems; si++) {
            if (String(srcTrack.clips[si].nodeId) === srcNodeId) { srcClip = srcTrack.clips[si]; break; }
          }
          if (!srcClip) { srcClip = clip; }
          var sourceRemoved = false;
          var duplicateWarning = null;
          try {
            srcClip.remove(false, false);
            sourceRemoved = true;
            attempts.push("source clip.remove(false,false): OK");
          } catch (eR) {
            duplicateWarning = "Copy placed on target but source removal FAILED — the clip now exists on BOTH the source and target tracks (NO data loss; delete the source manually). Error: " + eR.toString();
            attempts.push("source remove threw: " + eR.toString());
          }

          // Restore trim on the new clip (idempotent — projItem stamping already landed it
          // at the right length; this is a belt-and-suspenders correction).
          var trimRestored = { inPoint: false, outPoint: false };
          var mediaType = isAudio ? 2 : 1;
          if (snapshot.inPointTicks !== null && typeof newClip.setInPoint === "function") {
            try { newClip.setInPoint(snapshot.inPointTicks, mediaType); trimRestored.inPoint = true; }
            catch (eTi) { attempts.push("setInPoint: " + eTi.toString()); }
          }
          if (snapshot.outPointTicks !== null && typeof newClip.setOutPoint === "function") {
            try { newClip.setOutPoint(snapshot.outPointTicks, mediaType); trimRestored.outPoint = true; }
            catch (eTo) { attempts.push("setOutPoint: " + eTo.toString()); }
          }

          // Restore disabled state (best-effort).
          var disabledRestored = false;
          if (snapshot.disabled === true) {
            try {
              if (typeof newClip.setDisabled === "function") { newClip.setDisabled(true); disabledRestored = true; }
              else { newClip.disabled = true; disabledRestored = (newClip.disabled === true); }
            } catch (eDis) { attempts.push("restore disabled: " + eDis.toString()); }
          }

          // Re-apply non-intrinsic effects by name via QE (values NOT preserved — presence-only).
          var qeTargetTrack = isAudio ? qeSeq.getAudioTrackAt(target) : qeSeq.getVideoTrackAt(target);
          var qeNewClip = null;
          if (qeTargetTrack) {
            for (var qi2 = 0; qi2 < qeTargetTrack.numItems; qi2++) {
              var qti = qeTargetTrack.getItemAt(qi2);
              if (qti && String(qti.start.ticks) === startTicks) { qeNewClip = qti; break; }
            }
          }
          var effectsReapplied = 0;
          var effectsFailed = [];
          if (qeNewClip && snapshot.effects.length > 0) {
            for (var ei = 0; ei < snapshot.effects.length; ei++) {
              var effName = snapshot.effects[ei];
              try {
                var qeFx = isAudio ? qe.project.getAudioEffectByName(effName) : qe.project.getVideoEffectByName(effName);
                if (qeFx) {
                  if (isAudio) { qeNewClip.addAudioEffect(qeFx); } else { qeNewClip.addVideoEffect(qeFx); }
                  effectsReapplied++;
                } else {
                  effectsFailed.push(effName + " (effect not resolvable by name)");
                }
              } catch (eFx) { effectsFailed.push(effName + ": " + eFx.toString()); }
            }
          }

          return __result({
            moved: sourceRemoved,
            partial: !sourceRemoved,
            dataLossPrevented: true,
            method: "overwrite+verify+remove",
            sourceRemoved: sourceRemoved,
            duplicateWarning: duplicateWarning,
            clipName: snapshot.name,
            newItemNodeId: String(newClip.nodeId),
            newItemName: newClip.name,
            sourceTrackIndex: result.trackIndex,
            newTrackIndex: target,
            trackType: result.trackType,
            startTicks: startTicks,
            boundedPlacement: boundedPlacement,
            targetOverwrote: occupying,
            trim: {
              inPointSnapshot: snapshot.inPointTicks,
              outPointSnapshot: snapshot.outPointTicks,
              restored: trimRestored
            },
            disabled: { snapshotted: snapshot.disabled, restored: disabledRestored },
            effects: {
              snapshotted: snapshot.effects,
              reappliedCount: effectsReapplied,
              failed: effectsFailed,
              note: "Presence-only re-apply via QE addEffect-by-name. Parameter VALUES and keyframes are NOT cloned. Use copy_effect_values per-effect post-move if needed."
            },
            attempts: attempts,
            caveats: [
              "Intrinsic Motion/Opacity/Volume keyframes are NOT preserved.",
              "Transitions on source-clip boundaries were dropped with the source removal.",
              "Linked V+A counterpart (if any) stays on its original track — move it separately.",
              "Speed-changed clips re-land at native speed (source in/out span != timeline span)."
            ]
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    remove_all_effects: {
      description:
        "Remove ALL effects from a clip. Uses QE DOM. " +
        "Bug #137 family (v1.2.37): read-back verifies the component count dropped (to the fixed-effects baseline) and refuses cross-seq via __findClipForMutation. Surfaces `persistedToDisk` + optional `auto_save`. " +
        "Bug #141 (v1.2.42): `qeClip.removeEffects()` leaves Lumetri Color (and some GPU components) behind — handler now falls back to per-component QE removal for any non-intrinsic component still present, mirroring `remove_effect_by_name`.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
          auto_save: {
            type: "boolean",
            description: "If true, call app.project.save() after removing effects. Default false.",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; auto_save?: boolean }) => {
        const autoSave = args.auto_save === true;
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");

          // Bug #136 cross-seq guard.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");

          var beforeCount = 0;
          try { beforeCount = result.clip.components.numItems; } catch (eBC) {}
          qeClip.removeEffects();
          var afterCount = 0;
          try { afterCount = result.clip.components.numItems; } catch (eAC) {}

          // Bug #141: qeClip.removeEffects() leaves some components behind (confirmed:
          // Lumetri Color [AE.ADBE Lumetri]). Fall back to the per-component QE removal
          // mechanism (same path remove_effect_by_name uses successfully) for every
          // non-intrinsic component still present. Intrinsic/fixed effects (Motion,
          // Opacity, Time Remapping, Volume, ...) are not removable and must be kept.
          var INTRINSIC = {
            "Motion": 1, "Opacity": 1, "Time Remapping": 1,
            "Volume": 1, "Channel Volume": 1, "Panner": 1
          };
          var fallbackRemoved = 0;
          var fallbackStuck = [];
          for (var i = afterCount - 1; i >= 0; i--) {
            var dn = "";
            try { dn = result.clip.components[i].displayName; } catch (eDN) {}
            if (!dn || INTRINSIC[dn]) continue;
            try {
              var qeComp = qeClip.getComponentAt(i);
              if (qeComp) {
                var cBefore = result.clip.components.numItems;
                qeComp.remove();
                if (result.clip.components.numItems < cBefore) {
                  fallbackRemoved++;
                } else {
                  fallbackStuck.push(dn);
                }
              }
            } catch (eRm) { fallbackStuck.push(dn); }
          }
          var finalCount = afterCount;
          try { finalCount = result.clip.components.numItems; } catch (eFC) {}

          if (finalCount >= beforeCount) {
            return __error({ reason: "remove_all_effects: read-back failed — component count did not drop", clipName: result.clip.name, componentCountBefore: beforeCount, componentCountAfter: finalCount, fallbackStuck: fallbackStuck });
          }

          return __finalizeDestructive({
            removed: true,
            clipName: result.clip.name,
            componentCountBefore: beforeCount,
            componentCountAfter: finalCount,
            fallbackRemoved: fallbackRemoved,
            fallbackStuck: fallbackStuck
          }, ${autoSave ? "true" : "false"});
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_clip_speed_qe: {
      description: "Set clip playback speed using QE DOM (more reliable than ExtendScript). Supports reverse.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
          speed_percent: {
            type: "number",
            description: "Speed as percentage (100 = normal, 200 = 2x, 50 = half speed)",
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
          __probeState = { tool: "set_clip_speed_qe", attempts: [] };

          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error({ reason: "No active sequence (QE)", _probe: __probeState });

          // Bug #136 (v1.2.37): refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error({ reason: "QE clip not found", _probe: __probeState });

          __probeState.qeSetSpeedType = (typeof qeClip.setSpeed);

          var spd = ${args.speed_percent};
          var rev = ${rev ? "true" : "false"};
          var ok = false;
          var sigUsed = null;

          // Probe variants. Each wrapped — error CAN'T escape this loop.
          var sigs = [
            { args: [spd, "1", false, rev, false], label: "setSpeed(speed,'1',false,rev,false)" },
            { args: [spd, "1", false, rev], label: "setSpeed(speed,'1',false,rev)" },
            { args: [spd, "1", false], label: "setSpeed(speed,'1',false)" },
            { args: [spd, "1"], label: "setSpeed(speed,'1')" },
            { args: [spd], label: "setSpeed(speed)" }
          ];
          for (var s = 0; s < sigs.length && !ok; s++) {
            var attempt = { signature: sigs[s].label, thrown: false };
            try {
              var a = sigs[s].args;
              if (a.length === 5) qeClip.setSpeed(a[0], a[1], a[2], a[3], a[4]);
              else if (a.length === 4) qeClip.setSpeed(a[0], a[1], a[2], a[3]);
              else if (a.length === 3) qeClip.setSpeed(a[0], a[1], a[2]);
              else if (a.length === 2) qeClip.setSpeed(a[0], a[1]);
              else qeClip.setSpeed(a[0]);
              ok = true; sigUsed = sigs[s].label;
            } catch(eS) {
              attempt.thrown = true;
              attempt.error = eS.toString();
            }
            __probeState.attempts.push(attempt);
          }
          if (!ok) {
            return __error({
              reason: "set_clip_speed_qe: no signature variant worked",
              _probe: __probeState
            });
          }
          __probeState = null;
          return __result({
            speedSet: true,
            clipName: result.clip.name,
            speed: spd,
            reverse: rev,
            signatureUsed: sigUsed
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    reverse_clip: {
      description:
        "Reverse a clip's playback direction. Uses QE DOM. " +
        "Bug #31 fix: `qeClip.setReverse(bool)` throws 'Unknown error exception' in Premiere 25.4. " +
        "Falls back to `qeClip.setSpeed(currentSpeed, '1', false, reverse, false)` (the 5-arg form that ships in 25.4), preserving current speed.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
          reverse: {
            type: "boolean",
            description: "True to reverse, false for normal (default: true)",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string; reverse?: boolean }) => {
        const rev = args.reverse !== false;
        const script = buildToolScript(`
          __probeState = { tool: "reverse_clip", attempts: [] };

          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error({ reason: "No active sequence (QE)", _probe: __probeState });

          // Bug #136 (v1.2.37): refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;

          var qeClip = __getQEClip(result);
          if (!qeClip) return __error({ reason: "QE clip not found", _probe: __probeState });

          __probeState.qeSetReverseType = (typeof qeClip.setReverse);
          __probeState.qeSetSpeedType = (typeof qeClip.setSpeed);
          __probeState.qeSpeed = (typeof qeClip.speed !== "undefined") ? qeClip.speed : null;

          var rev = ${rev ? "true" : "false"};
          var ok = false;
          var via = null;

          function tryPath(label, fn) {
            var a = { signature: label, thrown: false };
            try { fn(); ok = true; via = label; }
            catch(eP) { a.thrown = true; a.error = eP.toString(); }
            __probeState.attempts.push(a);
          }

          // Path 1: legacy setReverse(bool)
          if (typeof qeClip.setReverse === "function") {
            tryPath("qeClip.setReverse(rev)", function() { qeClip.setReverse(rev); });
          } else {
            __probeState.attempts.push({ signature: "qeClip.setReverse", skipped: "not a function" });
          }

          // Path 2: setSpeed 5-arg with reverse flag — preserve current speed.
          if (!ok) {
            var curSpeed = 100;
            try {
              if (typeof qeClip.speed !== "undefined" && !isNaN(qeClip.speed)) curSpeed = qeClip.speed;
              else if (typeof result.clip.getSpeed === "function") curSpeed = result.clip.getSpeed() * 100;
            } catch(eRS) {}
            __probeState.currentSpeed = curSpeed;
            tryPath("qeClip.setSpeed(curSpeed,'1',false,rev,false)",
                    function() { qeClip.setSpeed(curSpeed, "1", false, rev, false); });
          }

          // Path 3: DOM clip.setSpeed(ratio, rev)
          if (!ok && typeof result.clip.setSpeed === "function") {
            tryPath("clip.setSpeed(1.0, rev)", function() { result.clip.setSpeed(1.0, rev); });
          }

          if (!ok) {
            return __error({
              reason: "reverse_clip: no working path",
              _probe: __probeState
            });
          }
          __probeState = null;
          return __result({ reversed: rev, clipName: result.clip.name, via: via });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_frame_blend: {
      description: "Enable or disable frame blending on a clip. Uses QE DOM.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
          enabled: {
            type: "boolean",
            description: "True to enable frame blending, false to disable",
          },
        },
        required: ["node_id", "enabled"],
      },
      handler: async (args: { node_id: string; enabled: boolean }) => {
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          
          var qeTrack = result.trackType === "video"
            ? qeSeq.getVideoTrackAt(result.trackIndex)
            : qeSeq.getAudioTrackAt(result.trackIndex);
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");
          
          qeClip.setFrameBlend(${args.enabled});
          return __result({ frameBlend: ${args.enabled}, clipName: result.clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_time_interpolation: {
      description: "Set time interpolation type for a clip (Frame Sampling, Frame Blending, Optical Flow). Uses QE DOM.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
          interpolation_type: {
            type: "number",
            description: "0 = Frame Sampling, 1 = Frame Blending, 2 = Optical Flow",
          },
        },
        required: ["node_id", "interpolation_type"],
      },
      handler: async (args: { node_id: string; interpolation_type: number }) => {
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          
          var qeTrack = result.trackType === "video"
            ? qeSeq.getVideoTrackAt(result.trackIndex)
            : qeSeq.getAudioTrackAt(result.trackIndex);
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");
          
          qeClip.setTimeInterpolationType(${args.interpolation_type});
          var typeNames = ["Frame Sampling", "Frame Blending", "Optical Flow"];
          return __result({
            set: true,
            clipName: result.clip.name,
            interpolationType: typeNames[${args.interpolation_type}] || "Unknown"
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    rename_clip: {
      description: "Rename a clip on the timeline. Uses QE DOM.",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
          new_name: {
            type: "string",
            description: "New name for the clip",
          },
        },
        required: ["node_id", "new_name"],
      },
      handler: async (args: { node_id: string; new_name: string }) => {
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");
          
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          
          var qeTrack = result.trackType === "video"
            ? qeSeq.getVideoTrackAt(result.trackIndex)
            : qeSeq.getAudioTrackAt(result.trackIndex);
          var qeClip = __getQEClip(result);
          if (!qeClip) return __error("QE clip not found");
          
          var oldName = result.clip.name;
          qeClip.setName("${escapeForExtendScript(args.new_name)}");
          return __result({ renamed: true, oldName: oldName, newName: "${escapeForExtendScript(args.new_name)}" });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_clip_speed: {
      description: "Get the playback speed and reverse state of a clip",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string }) => {
        const script = buildToolScript(`
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found: ${escapeForExtendScript(args.node_id)}");

          var clip = result.clip;
          // Bug #73: clip.getSpeed() on the DOM clip often returns 1.0 even after
          // speed_change (which uses QE setSpeed). Probe multiple sources:
          //   - DOM clip.getSpeed() (preferred, returns ratio 1.0 = 100%)
          //   - QE clip.speed (returns 100 = 100%)
          //   - Compute from source vs timeline duration
          var domSpeed = null;
          var qeSpeed = null;
          var computed = null;
          var reversed = false;

          try { domSpeed = clip.getSpeed(); } catch(eDS) {}
          try { reversed = !!(clip.isSpeedReversed && clip.isSpeedReversed()); } catch(eRev) {}

          try {
            var qeClip = __getQEClip(result);
            if (qeClip && qeClip.speed !== undefined) { qeSpeed = qeClip.speed; }
          } catch(eQE) {}

          // Bug #85: computed ratio = source_duration / timeline_duration. NOTE: this
          // does NOT directly equal the speed multiplier — it ignores trim points and
          // gives a rough sanity check only. Keep but clearly mark as informational.
          try {
            var sourceDurTicks = parseFloat(clip.projectItem.getOutPoint().ticks) - parseFloat(clip.projectItem.getInPoint().ticks);
            var timelineDurTicks = parseFloat(clip.duration.ticks);
            if (timelineDurTicks > 0) {
              computed = (sourceDurTicks / timelineDurTicks);
            }
          } catch(eComp) {}

          // Pick best representative:
          // - Prefer QE percent (most reliable after setSpeed)
          // - Else DOM ratio * 100
          // - Else computed ratio * 100
          var speedPercent = null;
          var sourceLabel = null;
          if (qeSpeed !== null && !isNaN(qeSpeed)) { speedPercent = qeSpeed; sourceLabel = "qe.speed"; }
          else if (domSpeed !== null && !isNaN(domSpeed)) { speedPercent = domSpeed * 100; sourceLabel = "dom.getSpeed*100"; }
          else if (computed !== null && !isNaN(computed)) { speedPercent = computed * 100; sourceLabel = "computed*100"; }

          return __result({
            clipName: clip.name,
            speedPercent: speedPercent,
            speed: speedPercent !== null ? speedPercent / 100 : null,
            reversed: reversed,
            _source: sourceLabel,
            _probe: {
              domSpeed: domSpeed,
              qeSpeed: qeSpeed,
              qeTickInverse: computed,
              _note: "qeTickInverse is QE-DOM internal (ticks-per-frame inverse, source_dur/timeline_dur); rely on speedPercent for user-facing values"
            }
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_clip_selection: {
      description: "Select or deselect a clip in the active sequence",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
          selected: {
            type: "boolean",
            description: "True to select, false to deselect",
          },
        },
        required: ["node_id", "selected"],
      },
      handler: async (args: { node_id: string; selected: boolean }) => {
        const script = buildToolScript(`
          // Bug #136 (v1.2.37): refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
          if (!__fc.ok) return __fc.error;
          var result = __fc.result;

          result.clip.setSelected(${args.selected ? 1 : 0}, true);
          return __result({ selected: ${args.selected}, clipName: result.clip.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    link_selection: {
      description: "Link the currently selected video and audio clips in the active sequence",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          seq.linkSelection();
          return __result({ linked: true });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    unlink_selection: {
      description: "Unlink the currently selected video and audio clips in the active sequence",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");
          seq.unlinkSelection();
          return __result({ unlinked: true });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    overwrite_clip: {
      description: "Overwrite a project item onto the timeline (replaces existing clips at the insertion point). " +
        "v1.2.56: optional `cleanup_auto_linked_audio` (CVP-port) — when `audio_track_index=-1` (video-only intent), Premiere may still auto-create a linked audio clip; pass `true` to scan ±0.15s window and remove auto-linked audio matching the source's projectItem.nodeId. " +
        "v1.2.83 (WS-0 A2): the inverse guard `cleanup_auto_linked_video` — when `track_index=-1` (AUDIO-ONLY intent, e.g. dropping a music/VO bed without its video) Premiere may auto-create a linked VIDEO clip on V1; pass `true` to scan ±0.15s and remove the spurious video clip matching the source nodeId (field-note #3, bug SOF-2026-00678).",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item to add",
          },
          start_seconds: {
            type: "number",
            description: "Start time in seconds on the timeline (default: 0)",
          },
          track_index: {
            type: "number",
            description: "Video track index (0-based, REQUIRED). 0=V1 (bottom/background). Higher tracks render on top. Pass -1 for audio-only overwrite. Call get_active_sequence to confirm track layout before specifying.",
          },
          audio_track_index: {
            type: "number",
            description: "Audio track index (0-based, defaults to same as track_index). Pass -1 for video-only overwrite.",
          },
          cleanup_auto_linked_audio: {
            type: "boolean",
            description: "If true AND audio_track_index=-1, scan ±0.15s window and remove auto-linked audio matching source nodeId (CVP pattern). Default false.",
          },
          cleanup_auto_linked_video: {
            type: "boolean",
            description: "If true AND track_index=-1 (audio-only overwrite), scan ±0.15s window across all video tracks and remove any auto-linked video clip matching the source nodeId (WS-0 A2). Default false.",
          },
        },
        required: ["item_id", "track_index"],
      },
      handler: async (args: { item_id: string; start_seconds?: number; track_index: number; audio_track_index?: number; cleanup_auto_linked_audio?: boolean; cleanup_auto_linked_video?: boolean }) => {
        const startSeconds = args.start_seconds ?? 0;
        const trackIndex = args.track_index;
        const audioTrackIndex = args.audio_track_index ?? (trackIndex === -1 ? 0 : trackIndex);
        const cleanup = args.cleanup_auto_linked_audio === true && audioTrackIndex === -1;
        const cleanupVideo = args.cleanup_auto_linked_video === true && trackIndex === -1;

        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Project item not found: ${escapeForExtendScript(args.item_id)}");
          var sourceNodeId = item.nodeId;

          // Guard: only block if placing video (trackIndex >= 0) AND would exceed track count
          if (${trackIndex} >= 0) {
            var __nVTow = seq.videoTracks.numTracks;
            if (${trackIndex} >= __nVTow) return __error(
              "track_index " + ${trackIndex} + " would auto-create a new track " +
              "(sequence has " + __nVTow + " video tracks, valid: 0.." + (__nVTow - 1) + "). " +
              "Call get_active_sequence to see the current track layout."
            );
          }

          var startTicks = __secondsToTicks(${startSeconds}).toString();
          seq.overwriteClip(item, startTicks, ${trackIndex}, ${audioTrackIndex});

          var cleanupResult = ${cleanup ? "__removeAutoLinkedAudio(seq, sourceNodeId, startTicks, 0.15)" : "null"};
          var cleanupVideoResult = ${cleanupVideo ? "__removeAutoLinkedVideo(seq, sourceNodeId, startTicks, 0.15)" : "null"};

          return __result({
            overwritten: true,
            item: item.name,
            trackIndex: ${trackIndex},
            audioTrackIndex: ${audioTrackIndex},
            startSeconds: ${startSeconds},
            autoLinkedAudioCleanup: cleanupResult,
            autoLinkedVideoCleanup: cleanupVideoResult
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    create_sequence_from_clips: {
      description: "Create a new sequence by automatically placing project items in order",
      parameters: {
        type: "object" as const,
        properties: {
          name: {
            type: "string",
            description: "Name for the new sequence",
          },
          item_ids: {
            type: "array",
            description: "Array of project item names or node IDs to include in order",
          },
        },
        required: ["name", "item_ids"],
      },
      handler: async (args: { name: string; item_ids: string[] }) => {
        const itemLookups = args.item_ids
          .map((id, i) => `var item${i} = __findProjectItem("${escapeForExtendScript(id)}"); if (!item${i}) return __error("Item not found: ${escapeForExtendScript(id)}"); items.push(item${i});`)
          .join("\n          ");

        const script = buildToolScript(`
          var items = [];
          ${itemLookups}
          
          var seq = app.project.createNewSequenceFromClips("${escapeForExtendScript(args.name)}", items);
          if (!seq) return __error("Failed to create sequence from clips");
          return __result({ created: true, name: seq.name, id: seq.sequenceID, clipCount: items.length });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    // ---- WS-3 (v1.2.97): assembly — folder-order + CSV manifest ----

    assemble_from_folder_order: {
      description: "One-call rough assembly: import a folder of media and build a new sequence with the clips placed end-to-end in sorted order. Imports into a dedicated bin (so the items are identifiable), sorts by filename, then uses createNewSequenceFromClips. Read-back verifies the new sequence's clip count. Great for a quick assembly from a shot folder.",
      parameters: {
        type: "object" as const,
        properties: {
          folder_path: { type: "string", description: "Path to the folder of media to import + assemble." },
          sequence_name: { type: "string", description: "Name for the new sequence. Default: '<folder> - assembled'." },
          recursive: { type: "boolean", description: "Walk subfolders too. Default false." },
          sort: { type: "string", description: "Clip order: 'name' (default, A→Z) or 'name_desc' (Z→A).", enum: ["name", "name_desc"] },
          extensions: { type: "array", description: "Optional file extensions to include (default: common video/audio/image)." },
        },
        required: ["folder_path"],
      },
      handler: async (args: { folder_path: string; sequence_name?: string; recursive?: boolean; sort?: string; extensions?: string[] }) => {
        const recursive = args.recursive === true;
        const sortDesc = args.sort === "name_desc";
        const defaultExts = ["mp4","mov","m4v","avi","mkv","wmv","flv","webm","mxf","mts","m2ts","mp3","wav","aif","aiff","aac","m4a","flac","ogg","jpg","jpeg","png","tif","tiff","bmp","psd","ai","r3d","braw","arri","ari","dpx","exr"];
        const exts = (args.extensions && args.extensions.length > 0) ? args.extensions.map((e) => e.toLowerCase().replace(/^\./, "")) : defaultExts;
        const script = buildToolScript(`
          var folder = new Folder("${escapeForExtendScript(args.folder_path)}");
          if (!folder.exists) return __error("Folder not found: ${escapeForExtendScript(args.folder_path)}");
          var allowExts = ${JSON.stringify(exts)};
          var extMap = {}; for (var ex = 0; ex < allowExts.length; ex++) extMap[allowExts[ex]] = true;
          var filePaths = [];
          function collect(folderObj) {
            var entries = folderObj.getFiles(); if (!entries) return;
            for (var i = 0; i < entries.length; i++) {
              var entry = entries[i]; var nm = entry.name;
              if (nm.charAt(0) === ".") continue;
              if (entry instanceof Folder) { if (${recursive ? "true" : "false"}) collect(entry); continue; }
              if (entry instanceof File) { var d = nm.lastIndexOf("."); var ext = (d >= 0) ? nm.substring(d + 1).toLowerCase() : ""; if (extMap[ext]) filePaths.push(entry.fsName); }
            }
          }
          collect(folder);
          if (filePaths.length === 0) return __error("assemble_from_folder_order: no media files matched in '" + folder.fsName + "'. Use the 'extensions' param to widen the filter.");
          var seqName = ${JSON.stringify(args.sequence_name ?? null)} || (folder.name + " - assembled");
          var binName = seqName + " (source)";
          var bin = app.project.rootItem.createBin(binName);
          if (!bin) return __error("Failed to create import bin");
          var ok = app.project.importFiles(filePaths, true, bin, false);
          if (!ok) return __error("importFiles() returned false for " + filePaths.length + " path(s)");
          var items = [];
          for (var c = 0; c < bin.children.numItems; c++) items.push(bin.children[c]);
          if (items.length === 0) return __error("No items appeared in the import bin after importFiles");
          items.sort(function(a, b) { var an = String(a.name).toLowerCase(), bn = String(b.name).toLowerCase(); return an < bn ? -1 : (an > bn ? 1 : 0); });
          if (${sortDesc ? "true" : "false"}) items.reverse();
          var seq = app.project.createNewSequenceFromClips(seqName, items);
          if (!seq) return __error("createNewSequenceFromClips returned null");
          var placed = 0; try { for (var t = 0; t < seq.videoTracks.numTracks; t++) placed += seq.videoTracks[t].clips.numItems; } catch (e) {}
          return __result({ created: true, sequence: seq.name, id: seq.sequenceID, importedCount: filePaths.length, itemCount: items.length, placedVideoClips: placed, bin: binName, verified: placed >= items.length });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    assemble_from_csv: {
      description: "Build a new sequence from a CSV manifest (a portable shot list from a spreadsheet). Resolves each row's clip by name (or node ID) against the project's items and places them in CSV order via createNewSequenceFromClips; unmatched rows are reported (not fatal). The clip column auto-detects from a header named clip / name / clip_name / file. NOTE: places whole clips in order — for per-clip in/out trimming, use the timeline trim tools afterward (transitions are not added — that QE path is dead on 26.2.2). Items must already be imported (use import_folder / assemble_from_folder_order first).",
      parameters: {
        type: "object" as const,
        properties: {
          csv_path: { type: "string", description: "Path to the CSV manifest. First column (or a 'clip'/'name'/'clip_name'/'file' header) = clip name or node ID, one per row, in assembly order." },
          sequence_name: { type: "string", description: "Name for the new sequence. Default: 'Assembled from CSV'." },
        },
        required: ["csv_path"],
      },
      handler: async (args: { csv_path: string; sequence_name?: string }) => {
        const seqName = args.sequence_name ?? "Assembled from CSV";
        const script = buildToolScript(`
          function __parseCsvLine(line){ var out=[]; var cur=""; var inQ=false; for(var i=0;i<line.length;i++){ var ch=line.charAt(i); if(inQ){ if(ch==='"'){ if(i+1<line.length && line.charAt(i+1)==='"'){ cur+='"'; i++; } else { inQ=false; } } else { cur+=ch; } } else { if(ch===','){ out.push(cur); cur=""; } else if(ch==='"'){ inQ=true; } else { cur+=ch; } } } out.push(cur); return out; }
          function __lc(s){ return String(s==null?"":s).toLowerCase(); }
          var f = new File("${escapeForExtendScript(args.csv_path)}"); f.encoding = "UTF-8";
          if (!f.exists) return __error("CSV not found: ${escapeForExtendScript(args.csv_path)}");
          if (!f.open("r")) return __error("cannot open CSV for read");
          var raw = f.read(); f.close();
          var allLines = raw.split(/\\r\\n|\\r|\\n/); var lines = [];
          for (var li = 0; li < allLines.length; li++) { if (allLines[li] !== "") lines.push(allLines[li]); }
          if (lines.length < 2) return __error("CSV has no data rows (need a header + >=1 row)");
          var header = __parseCsvLine(lines[0]); var clipCol = -1;
          for (var h = 0; h < header.length; h++) { var hn = __lc(header[h]); if (hn === "clip" || hn === "name" || hn === "clip_name" || hn === "file") { clipCol = h; break; } }
          if (clipCol < 0) clipCol = 0; // fall back to the first column
          var items = []; var matched = []; var unmatched = [];
          for (var r = 1; r < lines.length; r++) {
            var cells = __parseCsvLine(lines[r]);
            var key = cells[clipCol]; if (key == null || key === "") continue;
            var item = __findProjectItem(key);
            if (item) { items.push(item); matched.push(key); }
            else unmatched.push({ row: r, clip: key });
          }
          if (items.length === 0) return __error({ reason: "No CSV rows matched any project item by name/ID. Import the media first (import_folder / assemble_from_folder_order).", rowsTotal: lines.length - 1, unmatched: unmatched.slice(0, 20) });
          var seq = app.project.createNewSequenceFromClips("${escapeForExtendScript(seqName)}", items);
          if (!seq) return __error("createNewSequenceFromClips returned null");
          var placed = 0; try { for (var t = 0; t < seq.videoTracks.numTracks; t++) placed += seq.videoTracks[t].clips.numItems; } catch (e) {}
          return __result({ created: true, sequence: seq.name, id: seq.sequenceID, rowsTotal: lines.length - 1, matchedCount: items.length, unmatchedCount: unmatched.length, placedVideoClips: placed, clipColumn: header[clipCol] || ("col" + clipCol), unmatched: unmatched.slice(0, 20), verified: placed >= items.length });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    close_sequence: {
      description: "Close a sequence tab in the timeline",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: {
            type: "string",
            description: "Sequence name or ID. Uses active sequence if omitted.",
          },
        },
      },
      handler: async (args: { sequence_id?: string }) => {
        const seqLookup = args.sequence_id
          ? `var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}"); if (!seq) return __error("Sequence not found");`
          : `var seq = app.project.activeSequence; if (!seq) return __error("No active sequence");`;

        const script = buildToolScript(`
          ${seqLookup}
          var name = seq.name;
          seq.close();
          return __result({ closed: true, name: name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    export_as_project: {
      description: "Export a sequence as a standalone Premiere Pro project file",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: {
            type: "string",
            description: "Sequence name or ID. Uses active sequence if omitted.",
          },
          output_path: {
            type: "string",
            description: "Full path for the exported .prproj file",
          },
        },
        required: ["output_path"],
      },
      handler: async (args: { sequence_id?: string; output_path: string }) => {
        const seqLookup = args.sequence_id
          ? `var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}"); if (!seq) return __error("Sequence not found");`
          : `var seq = app.project.activeSequence; if (!seq) return __error("No active sequence");`;

        const script = buildToolScript(`
          ${seqLookup}
          seq.exportAsProject("${escapeForExtendScript(args.output_path)}");
          return __result({ exported: true, path: "${escapeForExtendScript(args.output_path)}" });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_zero_point: {
      description: "Set the starting timecode (zero point) of a sequence",
      parameters: {
        type: "object" as const,
        properties: {
          sequence_id: {
            type: "string",
            description: "Sequence name or ID. Uses active sequence if omitted.",
          },
          start_seconds: {
            type: "number",
            description: "Start time in seconds for the timecode origin",
          },
        },
        required: ["start_seconds"],
      },
      handler: async (args: { sequence_id?: string; start_seconds: number }) => {
        const seqLookup = args.sequence_id
          ? `var seq = __findSequence("${escapeForExtendScript(args.sequence_id)}"); if (!seq) return __error("Sequence not found");`
          : `var seq = app.project.activeSequence; if (!seq) return __error("No active sequence");`;

        const script = buildToolScript(`
          ${seqLookup}
          var ticks = __secondsToTicks(${args.start_seconds}).toString();
          seq.setZeroPoint(ticks);
          return __result({ set: true, startSeconds: ${args.start_seconds} });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    scene_edit_detection: {
      description:
        "Perform scene edit detection on the selected clips in the active sequence. " +
        "Bug #61 v3 (v1.2.12): correct signature confirmed via Adobe ExtendScript docs — " +
        "`performSceneEditDetectionOnSelection(actionDesired, applyCutsToLinkedAudio, sensitivity)` where " +
        "actionDesired is the String 'CreateMarkers' or 'ApplyCuts', and sensitivity is the String " +
        "'LowSensitivity' | 'MediumSensitivity' | 'HighSensitivity'. " +
        "Previous probes failed because they passed bool flags or numeric sensitivity values.",
      parameters: {
        type: "object" as const,
        properties: {
          action: {
            type: "string",
            enum: ["ApplyCuts", "CreateMarkers"],
            description: "What to do at each detected edit: 'ApplyCuts' (default) or 'CreateMarkers'.",
          },
          apply_to_linked_audio: {
            type: "boolean",
            description: "Apply cuts to audio linked to selected video clips (default: true).",
          },
          sensitivity: {
            type: "string",
            enum: ["LowSensitivity", "MediumSensitivity", "HighSensitivity"],
            description: "Detection sensitivity (default: 'MediumSensitivity').",
          },
        },
      },
      handler: async (args: { action?: string; apply_to_linked_audio?: boolean; sensitivity?: string }) => {
        const action = args.action === "CreateMarkers" ? "CreateMarkers" : "ApplyCuts";
        const applyLinked = args.apply_to_linked_audio !== false;
        const sensitivity = (args.sensitivity === "LowSensitivity" || args.sensitivity === "HighSensitivity")
          ? args.sensitivity
          : "MediumSensitivity";

        const script = buildToolScript(`
          __probeState = { tool: "scene_edit_detection" };

          var seq = app.project.activeSequence;
          if (!seq) return __error({ reason: "No active sequence", _probe: __probeState });

          if (typeof seq.performSceneEditDetectionOnSelection !== "function") {
            return __error({ reason: "scene_edit_detection: API not exposed in this Premiere build", _probe: __probeState });
          }

          try {
            var sel = seq.getSelection();
            __probeState.selectionCount = sel ? sel.length : 0;
          } catch(eSel) { __probeState.selectionError = eSel.toString(); }

          var action = "${action}";
          var applyLinked = ${applyLinked ? "true" : "false"};
          var sensitivity = "${sensitivity}";
          __probeState.params = { action: action, applyLinked: applyLinked, sensitivity: sensitivity };

          // Bug #61 v3 (v1.2.12): correct signature per Adobe docs
          try {
            seq.performSceneEditDetectionOnSelection(action, applyLinked, sensitivity);
          } catch(eSE) {
            __probeState.error = eSE.toString();
            return __error({
              reason: "scene_edit_detection: " + eSE.toString(),
              _probe: __probeState
            });
          }

          __probeState = null;
          return __result({
            sceneDetection: true,
            action: action,
            applyToLinkedAudio: applyLinked,
            sensitivity: sensitivity
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    delete_preview_files: {
      description: "Delete all preview/render cache files for the project. Uses QE DOM.",
      parameters: {
        type: "object" as const,
        properties: {
          media_type: {
            type: "string",
            description: "Type of preview files to delete: 'video', 'audio', or 'all' (default: 'all')",
          },
        },
      },
      handler: async (args: { media_type?: string }) => {
        const typeMap: Record<string, string> = {
          video: '"228CDA18-3625-4d2d-951E-348879E4ED93"',
          audio: '"80B8E3D5-6DCA-4195-AEFB-CB5F407AB009"',
          all: '"FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF"',
        };
        // Bug #123 fix (v1.2.27): previously an invalid media_type silently
        // fell through to "all" (`typeMap[bad] || typeMap.all`) — user asked
        // for "foo", got "all", different operation. Reject up-front to
        // match #108 (sweep #19's no-args validation pattern).
        if (args.media_type !== undefined && !(args.media_type in typeMap)) {
          return {
            success: false,
            error: `delete_preview_files: media_type must be 'video', 'audio', or 'all'; got '${args.media_type}'.`,
          };
        }
        const resolvedType = args.media_type || "all";
        const mediaType = typeMap[resolvedType];

        const script = buildToolScript(`
          // Bug #123 fix (v1.2.27): typeof guard so a future Adobe build that
          // removes qe.project.deletePreviewFiles surfaces structured failure
          // data instead of a raw throw — same defensive pattern as #121
          // (redo) and the v1.2.23 undo/multiple_undo pins.
          app.enableQE();
          if (!qe || !qe.project || typeof qe.project.deletePreviewFiles !== "function") {
            return __result({
              failed: true,
              tool: "delete_preview_files",
              error: "qe.project.deletePreviewFiles is missing in this Premiere build.",
              probe: { qeProjectDeletePreviewFiles: qe && qe.project ? typeof qe.project.deletePreviewFiles : "qe.project missing" }
            });
          }
          qe.project.deletePreviewFiles(${mediaType});
          return __result({ deleted: true, mediaType: "${resolvedType}" });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    add_tracks: {
      description: "Add video and/or audio tracks to the active sequence. Uses QE DOM.",
      parameters: {
        type: "object" as const,
        properties: {
          video_tracks: {
            type: "number",
            description: "Number of video tracks to add (default: 0)",
          },
          audio_tracks: {
            type: "number",
            description: "Number of standard stereo audio tracks to add (default: 0)",
          },
          audio_mono_tracks: {
            type: "number",
            description: "Number of mono audio tracks to add (default: 0)",
          },
          audio_51_tracks: {
            type: "number",
            description: "Number of 5.1 audio tracks to add (default: 0)",
          },
        },
      },
      handler: async (args: {
        video_tracks?: number;
        audio_tracks?: number;
        audio_mono_tracks?: number;
        audio_51_tracks?: number;
      }) => {
        const v = args.video_tracks ?? 0;
        const a = args.audio_tracks ?? 0;
        const aMono = args.audio_mono_tracks ?? 0;
        const a51 = args.audio_51_tracks ?? 0;

        // QE DOM signature: addTracks(numVideo, numAudio, numSubmix, channelType)
        // channelType: 0=Mono, 1=Stereo, 2=5.1, 4=Adaptive
        // Must call once per audio channel type — cannot combine stereo+mono in one call.
        const script = buildToolScript(`
          app.enableQE();
          var qeSeq = qe.project.getActiveSequence();
          if (!qeSeq) return __error("No active sequence (QE)");

          var seq = app.project.activeSequence;
          var vBefore = seq ? seq.videoTracks.numTracks : -1;
          var aBefore = seq ? seq.audioTracks.numTracks : -1;

          var errors = [];
          if (${v} > 0) {
            try { qeSeq.addTracks(${v}, 0, 0, 1); } catch(e) { errors.push("video: " + e.message); }
          }
          if (${a} > 0) {
            try { qeSeq.addTracks(0, ${a}, 0, 1); } catch(e) { errors.push("stereo: " + e.message); }
          }
          if (${aMono} > 0) {
            try { qeSeq.addTracks(0, ${aMono}, 0, 0); } catch(e) { errors.push("mono: " + e.message); }
          }
          if (${a51} > 0) {
            try { qeSeq.addTracks(0, ${a51}, 0, 2); } catch(e) { errors.push("5.1: " + e.message); }
          }

          var vAfter = seq ? seq.videoTracks.numTracks : -1;
          var aAfter = seq ? seq.audioTracks.numTracks : -1;

          if (errors.length > 0) return __error("addTracks failed: " + errors.join("; "));

          return __result({
            added: true,
            videoTracksAdded: vAfter - vBefore,
            audioTracksAdded: aAfter - aBefore,
            videoTracks: ${v},
            audioTracks: ${a},
            audioMonoTracks: ${aMono},
            audio51Tracks: ${a51},
            totalVideoTracks: vAfter,
            totalAudioTracks: aAfter
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_color_value: {
      description: "Set a color value on an effect property (e.g., tint color, fill color)",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
          component_name: {
            type: "string",
            description: "Name of the component/effect",
          },
          property_name: {
            type: "string",
            description: "Name of the color property",
          },
          alpha: {
            type: "number",
            description: "Alpha (0-255)",
          },
          red: {
            type: "number",
            description: "Red (0-255)",
          },
          green: {
            type: "number",
            description: "Green (0-255)",
          },
          blue: {
            type: "number",
            description: "Blue (0-255)",
          },
        },
        required: ["node_id", "component_name", "property_name", "alpha", "red", "green", "blue"],
      },
      handler: async (args: {
        node_id: string;
        component_name: string;
        property_name: string;
        alpha: number;
        red: number;
        green: number;
        blue: number;
      }) => {
        const script = buildToolScript(`
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          
          var clip = result.clip;
          var components = clip.components;
          var targetComp = null;
          for (var i = 0; i < components.numItems; i++) {
            if (components[i].displayName === "${escapeForExtendScript(args.component_name)}") {
              targetComp = components[i];
              break;
            }
          }
          if (!targetComp) return __error("Component not found");
          
          var targetProp = null;
          for (var j = 0; j < targetComp.properties.numItems; j++) {
            if (targetComp.properties[j].displayName === "${escapeForExtendScript(args.property_name)}") {
              targetProp = targetComp.properties[j];
              break;
            }
          }
          if (!targetProp) return __error("Property not found");
          
          targetProp.setColorValue(${args.alpha}, ${args.red}, ${args.green}, ${args.blue}, true);
          return __result({
            set: true,
            color: { alpha: ${args.alpha}, red: ${args.red}, green: ${args.green}, blue: ${args.blue} }
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_clip_adjustment_layer: {
      description: "Check if a clip is an adjustment layer",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string }) => {
        const script = buildToolScript(`
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          
          var clip = result.clip;
          var isAdj = false;
          try { isAdj = clip.isAdjustmentLayer(); } catch(e) {}
          
          return __result({ clipName: clip.name, isAdjustmentLayer: isAdj });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_linked_items: {
      description: "Get all clips in the sequence that are linked to the same source as a given clip",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the clip",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string }) => {
        const script = buildToolScript(`
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          
          var linked = result.clip.getLinkedItems();
          var items = [];
          if (linked) {
            for (var i = 0; i < linked.numItems; i++) {
              items.push({
                name: linked[i].name,
                nodeId: linked[i].nodeId,
                startSeconds: __ticksToSeconds(linked[i].start.ticks)
              });
            }
          }
          
          return __result({ clipName: result.clip.name, linkedItems: items, count: items.length });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_mogrt_component: {
      description: "Get MOGRT (Motion Graphics Template) component parameters from a clip",
      parameters: {
        type: "object" as const,
        properties: {
          node_id: {
            type: "string",
            description: "Node ID of the MOGRT clip on the timeline",
          },
        },
        required: ["node_id"],
      },
      handler: async (args: { node_id: string }) => {
        const script = buildToolScript(`
          var result = __findClip("${escapeForExtendScript(args.node_id)}");
          if (!result) return __error("Clip not found");
          
          var mgtComp = result.clip.getMGTComponent();
          if (!mgtComp) return __error("Not a MOGRT clip or no MGT component found");
          
          var params = [];
          for (var i = 0; i < mgtComp.properties.numItems; i++) {
            var p = mgtComp.properties[i];
            params.push({
              displayName: p.displayName,
              value: p.getValue()
            });
          }
          
          return __result({ clipName: result.clip.name, parameters: params });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    render_clip_in_place: {
      description: "Render a single timeline clip's range to a media file via Adobe Media Encoder, baking effects/transforms. Fire-and-forget — AME runs in background. After AME finishes, call replace_clip_with_file to swap the clip's source. Restores sequence in/out points after kicking off the job.",
      parameters: {
        type: "object" as const,
        properties: {
          clip_node_id: {
            type: "string",
            description: "Node ID of the timeline clip to render",
          },
          output_path: {
            type: "string",
            description: "Full output file path (e.g., '/Users/me/baked-clip.mp4'). Parent directory must exist.",
          },
          preset_path: {
            type: "string",
            description: "Path to an AME preset file (.epr). Uses sequence-match settings if omitted.",
          },
          remove_on_completion: {
            type: "boolean",
            description: "Remove the job from AME queue after completion (default: true)",
          },
        },
        required: ["clip_node_id", "output_path"],
      },
      handler: async (args: {
        clip_node_id: string;
        output_path: string;
        preset_path?: string;
        remove_on_completion?: boolean;
      }) => {
        const removeOnDone = args.remove_on_completion === false ? "0" : "1";
        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var found = __findClip("${escapeForExtendScript(args.clip_node_id)}");
          if (!found) return __error("Clip not found: ${escapeForExtendScript(args.clip_node_id)}");

          var clip = found.clip;
          var clipStart = clip.start;
          var clipEnd = clip.end;
          if (!clipStart || !clipEnd) return __error("Clip has no start/end time");

          // getInPoint/getOutPoint return seconds as a string in 25.4
          var prevInSec = parseFloat(seq.getInPoint());
          var prevOutSec = parseFloat(seq.getOutPoint());

          seq.setInPoint(clipStart.ticks);
          seq.setOutPoint(clipEnd.ticks);

          var enc = app.encoder;
          if (!enc) return __error("Adobe Media Encoder not available");
          enc.launchEncoder();

          var outputPath = "${escapeForExtendScript(args.output_path)}";
          var presetPath = ${args.preset_path
            ? `"${escapeForExtendScript(args.preset_path)}"`
            : `""`
          };

          var queued = enc.encodeSequence(
            seq,
            outputPath,
            presetPath,
            enc.ENCODE_IN_TO_OUT,
            ${removeOnDone}
          );
          enc.startBatch();

          // Restore sequence in/out — 25.4 has no clearInPoint/clearOutPoint
          // so we always set back via __secondsToTicks
          if (!isNaN(prevInSec)) seq.setInPoint(__secondsToTicks(prevInSec).toString());
          if (!isNaN(prevOutSec)) seq.setOutPoint(__secondsToTicks(prevOutSec).toString());

          var durSec = (clipEnd.seconds - clipStart.seconds);
          return __result({
            queued: true,
            clipNodeId: "${escapeForExtendScript(args.clip_node_id)}",
            clipName: clip.name,
            outputPath: outputPath,
            startSeconds: clipStart.seconds,
            endSeconds: clipEnd.seconds,
            durationSeconds: durSec,
            note: "AME running in background. Poll output file existence, then call replace_clip_with_file to swap."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    render_sequence_range: {
      description: "Render a custom in/out range of the active sequence to a media file via Adobe Media Encoder. Fire-and-forget. Use range_type='in_to_out' to use existing seq in/out, or pass explicit in/out seconds to override.",
      parameters: {
        type: "object" as const,
        properties: {
          output_path: {
            type: "string",
            description: "Full output file path",
          },
          preset_path: {
            type: "string",
            description: "Path to an AME preset file (.epr). Uses sequence-match settings if omitted.",
          },
          range_type: {
            type: "string",
            enum: ["entire", "in_to_out", "work_area"],
            description: "Which range to render (default: 'in_to_out')",
          },
          in_seconds: {
            type: "number",
            description: "Override in-point in seconds. Only honored when range_type is 'in_to_out'.",
          },
          out_seconds: {
            type: "number",
            description: "Override out-point in seconds. Only honored when range_type is 'in_to_out'.",
          },
          remove_on_completion: {
            type: "boolean",
            description: "Remove job from AME queue after completion (default: true)",
          },
        },
        required: ["output_path"],
      },
      handler: async (args: {
        output_path: string;
        preset_path?: string;
        range_type?: "entire" | "in_to_out" | "work_area";
        in_seconds?: number;
        out_seconds?: number;
        remove_on_completion?: boolean;
      }) => {
        const rangeType = args.range_type || "in_to_out";
        const rangeConst =
          rangeType === "entire" ? "ENCODE_ENTIRE" :
          rangeType === "work_area" ? "ENCODE_WORKAREA" :
          "ENCODE_IN_TO_OUT";
        const removeOnDone = args.remove_on_completion === false ? "0" : "1";
        const overrideIn = args.in_seconds !== undefined && rangeType === "in_to_out";
        const overrideOut = args.out_seconds !== undefined && rangeType === "in_to_out";

        const script = buildToolScript(`
          var seq = app.project.activeSequence;
          if (!seq) return __error("No active sequence");

          var prevInSec = NaN, prevOutSec = NaN;
          ${overrideIn || overrideOut ? `
            prevInSec = parseFloat(seq.getInPoint());
            prevOutSec = parseFloat(seq.getOutPoint());
          ` : ""}
          ${overrideIn ? `seq.setInPoint(__secondsToTicks(${args.in_seconds}).toString());` : ""}
          ${overrideOut ? `seq.setOutPoint(__secondsToTicks(${args.out_seconds}).toString());` : ""}

          var enc = app.encoder;
          if (!enc) return __error("Adobe Media Encoder not available");
          enc.launchEncoder();

          var outputPath = "${escapeForExtendScript(args.output_path)}";
          var presetPath = ${args.preset_path
            ? `"${escapeForExtendScript(args.preset_path)}"`
            : `""`
          };

          enc.encodeSequence(
            seq,
            outputPath,
            presetPath,
            enc.${rangeConst},
            ${removeOnDone}
          );
          enc.startBatch();

          ${overrideIn || overrideOut ? `
            if (!isNaN(prevInSec)) seq.setInPoint(__secondsToTicks(prevInSec).toString());
            if (!isNaN(prevOutSec)) seq.setOutPoint(__secondsToTicks(prevOutSec).toString());
          ` : ""}

          return __result({
            queued: true,
            outputPath: outputPath,
            rangeType: "${rangeType}",
            note: "AME running in background. Job will appear in Adobe Media Encoder queue."
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    replace_clip_with_file: {
      description: "Import a media file into the project and replace a timeline clip's source media with it. Keeps clip position and duration. Useful as the second step after render_clip_in_place once AME finishes.",
      parameters: {
        type: "object" as const,
        properties: {
          clip_node_id: {
            type: "string",
            description: "Node ID of the timeline clip to replace media on",
          },
          file_path: {
            type: "string",
            description: "Path to the media file to import and use as new source",
          },
          target_bin: {
            type: "string",
            description: "Optional bin name or node ID to import into. Imports to root if omitted.",
          },
        },
        required: ["clip_node_id", "file_path"],
      },
      handler: async (args: {
        clip_node_id: string;
        file_path: string;
        target_bin?: string;
      }) => {
        const binLookup = args.target_bin
          ? `var targetBin = __findProjectItem("${escapeForExtendScript(args.target_bin)}");
             if (!targetBin) return __error("Bin not found: ${escapeForExtendScript(args.target_bin)}");`
          : `var targetBin = app.project.rootItem;`;

        const script = buildToolScript(`
          var filePath = "${escapeForExtendScript(args.file_path)}";
          var f = new File(filePath);
          if (!f.exists) return __error("File does not exist: " + filePath);

          // Bug #136 (v1.2.37): refuse cross-seq DOM mutation.
          var __fc = __findClipForMutation("${escapeForExtendScript(args.clip_node_id)}");
          if (!__fc.ok) return __fc.error;
          var clipResult = __fc.result;

          ${binLookup}

          // Snapshot bin children before import to identify the new item
          var beforeIds = {};
          var binChildren = targetBin.children;
          for (var i = 0; i < binChildren.numItems; i++) {
            beforeIds[binChildren[i].nodeId] = true;
          }

          var importOk = app.project.importFiles([filePath], true, targetBin, false);
          if (!importOk) return __error("Import failed");

          // Find the newly imported item by diffing children
          var newItem = null;
          binChildren = targetBin.children;
          for (var j = 0; j < binChildren.numItems; j++) {
            if (!beforeIds[binChildren[j].nodeId]) {
              newItem = binChildren[j];
              break;
            }
          }
          if (!newItem) return __error("Could not locate imported item");

          var clip = clipResult.clip;
          var seq = app.project.activeSequence;
          var startTicks = clip.start.ticks;
          var trackType = clipResult.trackType;
          var trackIndex = clipResult.trackIndex;

          if (trackType === "video") {
            seq.overwriteClip(newItem, startTicks, trackIndex, -1);
          } else {
            seq.overwriteClip(newItem, startTicks, -1, trackIndex);
          }

          return __result({
            replaced: true,
            clipName: clip.name,
            newSource: newItem.name,
            newItemNodeId: newItem.nodeId,
            filePath: filePath
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    batch_ripple_delete: {
      description:
        "Batch auto-rough-cut executor — take a list of [start,end] ranges (chosen by Claude from analyze_transcript_gaps: silence by gap, filler 'ờ/à/ừm', off-topic by meaning) and either PREVIEW them as markers (default) or APPLY them as ripple deletes. " +
        "Encodes the two safety rules the rough-cut workflow needs so the caller can't get them wrong: (1) PREVIEW-FIRST — `mode:'preview'` (default) only drops a 'CUT' marker per range and cuts NOTHING, so the user approves before any destructive edit; (2) REVERSE-ORDER APPLY — `mode:'apply'` ripple-deletes the ranges in DESCENDING start time (latest first) so earlier timecodes don't drift under the cuts. Overlapping ranges are rejected up front. " +
        "It calls ripple_delete_range per range (the verified, abort-safe, sync-preserving primitive). The SEMANTIC choice of which ranges to cut stays with Claude — this tool only executes a chosen list. Typical flow: analyze_transcript_gaps → Claude picks ranges → batch_ripple_delete(mode:'preview') → user okays → batch_ripple_delete(mode:'apply').",
      parameters: {
        type: "object" as const,
        properties: {
          ranges: {
            type: "array",
            description: "Ranges to cut. Each { start_seconds, end_seconds, label? }. Order does not matter (the tool sorts). Ranges must NOT overlap.",
            items: {
              type: "object",
              properties: {
                start_seconds: { type: "number", description: "Range start (seconds, >= 0)." },
                end_seconds: { type: "number", description: "Range end (seconds, > start)." },
                label: { type: "string", description: "Optional reason shown on the preview marker (e.g. 'silence', 'filler ờ', 'off-topic')." },
              },
              required: ["start_seconds", "end_seconds"],
            },
          },
          mode: {
            type: "string",
            enum: ["preview", "apply"],
            description: "preview (DEFAULT): add a 'CUT' marker per range, cut nothing — for user approval. apply: ripple-delete each range, latest-first.",
          },
          track_type: {
            type: "string",
            enum: ["video", "audio", "both"],
            description: "Passed to ripple_delete_range in apply mode (default 'both' — keeps linked V+A in sync).",
          },
          ripple_markers: {
            type: "boolean",
            description: "Passed to ripple_delete_range in apply mode: shift sequence markers after each cut. Default true.",
          },
          marker_color: {
            type: "number",
            description: "Preview 'CUT' marker color index (0-7, default 1 = red).",
          },
        },
        required: ["ranges"],
      },
      handler: async (args: {
        ranges: Array<{ start_seconds: number; end_seconds: number; label?: string }>;
        mode?: "preview" | "apply";
        track_type?: string;
        ripple_markers?: boolean;
        marker_color?: number;
      }) => {
        if (!Array.isArray(args.ranges) || args.ranges.length === 0) {
          return { success: false, error: "batch_ripple_delete: `ranges` must be a non-empty array of { start_seconds, end_seconds }." };
        }
        // Validate + normalize each range.
        const norm: Array<{ start: number; end: number; label: string }> = [];
        for (let i = 0; i < args.ranges.length; i++) {
          const r = args.ranges[i];
          if (!r || typeof r.start_seconds !== "number" || typeof r.end_seconds !== "number") {
            return { success: false, error: `batch_ripple_delete: range[${i}] needs numeric start_seconds + end_seconds.` };
          }
          if (r.end_seconds <= r.start_seconds) {
            return { success: false, error: `batch_ripple_delete: range[${i}] end (${r.end_seconds}) must be > start (${r.start_seconds}).` };
          }
          if (r.start_seconds < 0) {
            return { success: false, error: `batch_ripple_delete: range[${i}] start must be >= 0.` };
          }
          norm.push({ start: r.start_seconds, end: r.end_seconds, label: typeof r.label === "string" ? r.label : "" });
        }
        // Overlap check (ascending order). Overlapping ranges would double-shift / corrupt.
        const asc = [...norm].sort((a, b) => a.start - b.start);
        for (let i = 1; i < asc.length; i++) {
          if (asc[i].start < asc[i - 1].end - 1e-6) {
            return { success: false, error: `batch_ripple_delete: ranges overlap — [${asc[i - 1].start},${asc[i - 1].end}] and [${asc[i].start},${asc[i].end}]. Merge or fix before cutting.` };
          }
        }
        const totalDuration = norm.reduce((s, r) => s + (r.end - r.start), 0);
        const mode = args.mode === "apply" ? "apply" : "preview";

        if (mode === "preview") {
          const color = typeof args.marker_color === "number" ? args.marker_color : 1;
          const markerSpecs = asc.map((r) => ({
            s: r.start,
            e: r.end,
            n: "CUT" + (r.label ? " — " + r.label : ""),
            cm: `batch_ripple_delete candidate [${r.start.toFixed(3)}s → ${r.end.toFixed(3)}s · ${(r.end - r.start).toFixed(3)}s]` + (r.label ? " · " + r.label : ""),
            c: color,
          }));
          const script = buildToolScript(`
            var seq = app.project.activeSequence;
            if (!seq) return __error("No active sequence");
            var markers = seq.markers;
            if (!markers) return __error("Sequence has no markers collection");
            var ranges = ${JSON.stringify(markerSpecs)};
            var added = 0;
            for (var i = 0; i < ranges.length; i++) {
              var r = ranges[i]; var m = null;
              try { m = markers.createMarker(r.s); }
              catch (e1) { try { m = markers.createMarker(parseFloat(__secondsToTicks(r.s).toString())); } catch (e2) {} }
              if (m) {
                try { m.name = r.n; } catch (eN) {}
                try { m.comments = r.cm; } catch (eC) {}
                try { m.setColorByIndex(r.c); } catch (eCol) {}
                try { m.end = r.e; } catch (eD) {}
                added++;
              }
            }
            return __result({ mode: "preview", markersAdded: added, rangeCount: ranges.length });
          `);
          const res = await sendCommand(script, bridgeOptions);
          if (!res.success) return res;
          return {
            success: true,
            data: {
              mode: "preview",
              rangeCount: norm.length,
              markersAdded: (res as { data: { markersAdded: number } }).data.markersAdded,
              totalDurationToRemove: Math.round(totalDuration * 1000) / 1000,
              ranges: asc.map((r) => ({ start: r.start, end: r.end, duration: Math.round((r.end - r.start) * 1000) / 1000, label: r.label || undefined })),
              note: "PREVIEW only — nothing was cut. Review the red 'CUT' markers in the timeline, then call again with mode:'apply' to ripple-delete these ranges (applied latest-first automatically so timecodes don't drift).",
            },
          };
        }

        // mode === "apply": ripple-delete latest-first (descending start) so earlier
        // timecodes don't shift under not-yet-processed ranges.
        const desc = [...norm].sort((a, b) => b.start - a.start);
        const trackType = (args.track_type === "video" || args.track_type === "audio") ? args.track_type : "both";
        const rippleMarkers = args.ripple_markers !== false;
        const results: Array<Record<string, unknown>> = [];
        for (const r of desc) {
          const res = await tools.ripple_delete_range.handler({
            start_seconds: r.start,
            end_seconds: r.end,
            track_type: trackType,
            ripple_markers: rippleMarkers,
          });
          if (res.success) {
            const d = (res as { data: Record<string, unknown> }).data;
            const entry: Record<string, unknown> = {
              start: r.start, end: r.end, label: r.label || undefined, ok: true,
              removed: d.removed, aborted: d.aborted ?? false, syncIntegrity: d.syncIntegrity,
              clipsDeleted: d.clipsDeleted, clipsShifted: d.clipsShifted, newSequenceDuration: d.newSequenceDuration,
            };
            // Surface WHY a range aborted / desynced so the caller can act on it
            // (e.g. a range whose razor no-op'd straddles a boundary → nudge it to a
            // clean frame, or unlock a track). Passed through from ripple_delete_range.
            if (d.aborted && d.abortReasons) entry.abortReasons = d.abortReasons;
            if (d.syncIntegrity === false && d.shiftFailures) entry.shiftFailures = d.shiftFailures;
            results.push(entry);
          } else {
            results.push({ start: r.start, end: r.end, label: r.label || undefined, ok: false, error: (res as { error?: string }).error });
          }
        }
        const applied = results.filter((r) => r.ok && r.removed).length;
        const abortedN = results.filter((r) => r.ok && r.aborted).length;
        const failedN = results.filter((r) => !r.ok).length;
        const syncBroken = results.filter((r) => r.ok && r.syncIntegrity === false).length;
        return {
          success: true,
          data: {
            mode: "apply",
            rangeCount: norm.length,
            applied, aborted: abortedN, failed: failedN, syncBroken,
            appliedLatestFirst: true,
            results,
            note: (syncBroken > 0)
              ? `${syncBroken} range(s) reported syncIntegrity:false — a downstream clip may not have shifted. Inspect those ranges and undo if needed.`
              : (abortedN > 0 || failedN > 0)
                ? `${applied} applied, ${abortedN} aborted (locked/straddle — safe, no data loss), ${failedN} failed. See results[].`
                : `All ${applied} ranges ripple-deleted latest-first; tracks kept in sync. ~${Math.round(totalDuration * 1000) / 1000}s removed total.`,
          },
        };
      },
    },
  };

  return tools;
}
