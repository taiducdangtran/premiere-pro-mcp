/**
 * Builds ExtendScript strings with helper functions prepended.
 * All generated code must be ES3-compatible (var, no arrow functions, no let/const).
 */

const HELPERS = `
// === MCP Bridge Helpers (auto-prepended) ===

var TICKS_PER_SECOND = 254016000000;

function __ticksToSeconds(ticks) {
  return parseFloat(ticks) / TICKS_PER_SECOND;
}

function __secondsToTicks(seconds) {
  return Math.round(parseFloat(seconds) * TICKS_PER_SECOND);
}

function __ticksToTimecode(ticks, fps) {
  var totalSeconds = __ticksToSeconds(ticks);
  var hours = Math.floor(totalSeconds / 3600);
  var minutes = Math.floor((totalSeconds % 3600) / 60);
  var secs = Math.floor(totalSeconds % 60);
  var frames = Math.floor((totalSeconds % 1) * fps);
  return __pad(hours) + ":" + __pad(minutes) + ":" + __pad(secs) + ":" + __pad(frames);
}

function __pad(n) {
  return n < 10 ? "0" + n : "" + n;
}

// CVP-port (v1.2.56): normalize a sequence name for fuzzy compare —
// case-insensitive + treat _/- as spaces + collapse whitespace. Reduces
// the most common LLM-typed-it-wrong cases (Title Case vs lower, "my_seq"
// vs "my seq", "Seq-1" vs "Seq 1").
function __normSeqName(s) {
  if (s === null || s === undefined) return "";
  var lower = String(s).toLowerCase();
  var out = "";
  for (var i = 0; i < lower.length; i++) {
    var c = lower.charAt(i);
    if (c === "_" || c === "-" || c === "\\t") c = " ";
    out += c;
  }
  // Collapse runs of spaces.
  while (out.indexOf("  ") >= 0) out = out.replace("  ", " ");
  return out.replace(/^\\s+|\\s+$/g, "");
}

// Score a sequence-name candidate against the query. 100=exact (preserved
// for ID matches too, before this is even called), 90=case-insensitive
// exact after normalize, 70=prefix, 50=contains, 0=miss. Returning 0
// means "do not consider"; only positives are kept.
function __scoreSeqName(candidate, queryNorm) {
  var cand = __normSeqName(candidate);
  if (!cand || !queryNorm) return 0;
  if (cand === queryNorm) return 90;
  if (cand.indexOf(queryNorm) === 0) return 70;
  if (cand.indexOf(queryNorm) > 0) return 50;
  return 0;
}

function __findSequence(idOrName) {
  var project = app.project;
  // Pass 1: exact match on sequenceID (UUID — never fuzzy) or name. Cheap,
  // preserves existing caller behavior for tools that pass exact IDs.
  for (var i = 0; i < project.sequences.numSequences; i++) {
    var seq = project.sequences[i];
    if (seq.sequenceID === idOrName || seq.name === idOrName) {
      return seq;
    }
  }
  // Bug #134: active sequence may not be enumerated in project.sequences[]
  // (nested sub-sequences opened from within a mainline, cross-project active tabs).
  try {
    var active = project.activeSequence;
    if (active && (active.sequenceID === idOrName || active.name === idOrName)) {
      return active;
    }
  } catch (e134) {}

  // Pass 2: fuzzy name match (CVP-port v1.2.56). Skip if idOrName looks
  // like a UUID — sequenceIDs must be exact, never fuzzy. UUID heuristic:
  // contains hyphen + length >= 32. (Premiere IDs are typically much
  // shorter, but the rule still applies — fuzzy matching an ID is wrong.)
  var queryStr = String(idOrName);
  if (queryStr.length >= 16 && queryStr.indexOf("-") >= 0 && /^[A-Fa-f0-9-]+$/.test(queryStr)) {
    return null;
  }
  var queryNorm = __normSeqName(idOrName);
  if (!queryNorm) return null;
  var bestSeq = null, bestScore = 0;
  for (var j = 0; j < project.sequences.numSequences; j++) {
    var seq2 = project.sequences[j];
    var nameStr = null;
    try { nameStr = seq2.name; } catch (eN) { continue; }
    var score = __scoreSeqName(nameStr, queryNorm);
    if (score > bestScore) { bestScore = score; bestSeq = seq2; }
  }
  // Threshold: only return on prefix-or-better (score >= 70). Below that
  // (substring-only) is too noisy and risks matching e.g. "v1" inside
  // "intro_v1_alt" when user meant a different "v1".
  if (bestScore >= 70) return bestSeq;
  return null;
}

function __findProjectItem(nodeIdOrName, rootItem) {
  if (!rootItem) rootItem = app.project.rootItem;
  for (var i = 0; i < rootItem.children.numItems; i++) {
    var item = rootItem.children[i];
    if (item.nodeId === nodeIdOrName || item.name === nodeIdOrName) {
      return item;
    }
    if (item.type === 2) { // Bin
      var found = __findProjectItem(nodeIdOrName, item);
      if (found) return found;
    }
  }
  return null;
}

// __findClip(nodeId, sequenceIdOrName?)
// Bug #132 fix: previously hard-coded app.project.activeSequence — nodeIds from
// get_full_sequence_info on a non-active sequence would always fail with
// "Clip not found". Now:
//   - If sequenceIdOrName is passed, resolve via __findSequence and search there.
//   - Otherwise search active first (cheap, common case), then fall back to
//     every sequence in the project so cross-sequence nodeIds resolve.
//   - Returned record includes sequenceId + sequenceName so callers know where
//     the clip was actually found (helps with diagnostic messages).
function __findClip(nodeId, sequenceIdOrName) {
  function __scanSeq(seq) {
    if (!seq) return null;
    var vCount = 0, aCount = 0;
    try { vCount = seq.videoTracks.numTracks; } catch (eSV) {}
    for (var t = 0; t < vCount; t++) {
      var vt = seq.videoTracks[t];
      var vClipCount = 0;
      try { vClipCount = vt.clips.numItems; } catch (eVCN) {}
      for (var c = 0; c < vClipCount; c++) {
        var vc = vt.clips[c];
        if (vc && vc.nodeId === nodeId) {
          return {
            clip: vc, trackIndex: t, clipIndex: c, trackType: "video",
            sequenceId: seq.sequenceID, sequenceName: seq.name
          };
        }
      }
    }
    try { aCount = seq.audioTracks.numTracks; } catch (eSA) {}
    for (var t2 = 0; t2 < aCount; t2++) {
      var at = seq.audioTracks[t2];
      var aClipCount = 0;
      try { aClipCount = at.clips.numItems; } catch (eACN) {}
      for (var c2 = 0; c2 < aClipCount; c2++) {
        var ac = at.clips[c2];
        if (ac && ac.nodeId === nodeId) {
          return {
            clip: ac, trackIndex: t2, clipIndex: c2, trackType: "audio",
            sequenceId: seq.sequenceID, sequenceName: seq.name
          };
        }
      }
    }
    return null;
  }

  if (sequenceIdOrName) {
    return __scanSeq(__findSequence(sequenceIdOrName));
  }

  var active = null;
  try { active = app.project.activeSequence; } catch (eA) {}
  var hit = __scanSeq(active);
  if (hit) return hit;

  // Fallback: scan every project sequence (covers cross-sequence nodeIds).
  var project = app.project;
  var seqCount = 0;
  try { seqCount = project.sequences.numSequences; } catch (eSC) {}
  for (var si = 0; si < seqCount; si++) {
    var s = project.sequences[si];
    if (active && s.sequenceID === active.sequenceID) continue; // already scanned
    var fallbackHit = __scanSeq(s);
    if (fallbackHit) return fallbackHit;
  }
  return null;
}

// Translate __findClip result (DOM-indexed) to a QE clip object.
// Critical in Premiere 25.4: QE tracks include "Empty" placeholders between/around clips,
// so DOM clipIndex (e.g. 2) does NOT match QE getItemAt index (which would return an Empty).
// This helper walks the QE track skipping Empty items to find the Nth real clip,
// where N matches DOM clip ordinal.
//
// Bug #132 guard: __findClip can now resolve clips in non-active sequences (cross-
// sequence fallback). QE only exposes the active sequence — operating on a non-
// active result would silently target the wrong clip at the same track/index in
// the active sequence. If sequenceId mismatch, refuse and return null so the
// caller's "QE clip not found" error fires instead of silent corruption.
function __getQEClip(result) {
  if (!result) return null;
  app.enableQE();
  var qeSeq = qe.project.getActiveSequence();
  if (!qeSeq) return null;
  if (result.sequenceId) {
    var activeDomSeq = null;
    try { activeDomSeq = app.project.activeSequence; } catch (eAS) {}
    if (activeDomSeq && activeDomSeq.sequenceID !== result.sequenceId) return null;
  }
  var qeTrack = result.trackType === "video"
    ? qeSeq.getVideoTrackAt(result.trackIndex)
    : qeSeq.getAudioTrackAt(result.trackIndex);
  if (!qeTrack) return null;

  var nonEmptyOrdinal = 0;
  for (var i = 0; i < qeTrack.numItems; i++) {
    var qc = qeTrack.getItemAt(i);
    if (qc && qc.type !== "Empty") {
      if (nonEmptyOrdinal === result.clipIndex) return qc;
      nonEmptyOrdinal++;
    }
  }
  return null;
}

// Bug #136 fix (v1.2.36): __findClip's cross-seq fallback (added in #132) lets
// DOM-only mutation tools — set_clip_volume, set_clip_position, set_effect_property,
// add_keyframe, etc. — silently corrupt clips in non-active sequences because
// they bypass __getQEClip's guard. This wrapper refuses any cross-seq match and
// returns a structured rejection so callers surface a clear error instead of
// writing to the wrong sequence.
// Usage pattern in tool ExtendScript:
//   var __fc = __findClipForMutation("<nodeId>");
//   if (!__fc.ok) return __fc.error;
//   var result = __fc.result;
function __findClipForMutation(nodeId) {
  var result = __findClip(nodeId);
  if (!result) return { ok: false, error: __error("Clip not found: " + nodeId) };
  var active = null;
  try { active = app.project.activeSequence; } catch (eAFM) {}
  if (active && result.sequenceId && result.sequenceId !== active.sequenceID) {
    return {
      ok: false,
      error: __error({
        reason: "Refusing cross-sequence mutation: clip " + nodeId + " resolved to non-active sequence '" + result.sequenceName + "' (id " + result.sequenceId + "). DOM mutation in a non-active sequence is silent and impossible to undo from outside. Call set_active_sequence to switch first, then retry.",
        crossSeq: true,
        foundInSequenceId: result.sequenceId,
        foundInSequenceName: result.sequenceName,
        activeSequenceId: active.sequenceID,
        activeSequenceName: active.name
      })
    };
  }
  return { ok: true, result: result };
}

// Same as __getQEClip but also returns the QE track for callers that need it
// (e.g. transition tools that read qeTrack.numTransitions).
function __getQEClipAndTrack(result) {
  if (!result) return null;
  app.enableQE();
  var qeSeq = qe.project.getActiveSequence();
  if (!qeSeq) return null;
  if (result.sequenceId) {
    var activeDomSeq = null;
    try { activeDomSeq = app.project.activeSequence; } catch (eAS2) {}
    if (activeDomSeq && activeDomSeq.sequenceID !== result.sequenceId) return null;
  }
  var qeTrack = result.trackType === "video"
    ? qeSeq.getVideoTrackAt(result.trackIndex)
    : qeSeq.getAudioTrackAt(result.trackIndex);
  if (!qeTrack) return null;

  var nonEmptyOrdinal = 0;
  for (var i = 0; i < qeTrack.numItems; i++) {
    var qc = qeTrack.getItemAt(i);
    if (qc && qc.type !== "Empty") {
      if (nonEmptyOrdinal === result.clipIndex) return { qeClip: qc, qeTrack: qeTrack, qeSeq: qeSeq };
      nonEmptyOrdinal++;
    }
  }
  return null;
}

function __getAllClips(seq) {
  if (!seq) seq = app.project.activeSequence;
  if (!seq) return [];
  var clips = [];

  for (var t = 0; t < seq.videoTracks.numTracks; t++) {
    var track = seq.videoTracks[t];
    for (var c = 0; c < track.clips.numItems; c++) {
      var clip = track.clips[c];
      clips.push({
        nodeId: clip.nodeId,
        name: clip.name,
        trackIndex: t,
        trackType: "video",
        inPoint: __ticksToSeconds(clip.inPoint.ticks),
        outPoint: __ticksToSeconds(clip.outPoint.ticks),
        start: __ticksToSeconds(clip.start.ticks),
        end: __ticksToSeconds(clip.end.ticks),
        duration: __ticksToSeconds(clip.duration.ticks),
        mediaType: clip.mediaType
      });
    }
  }

  for (var t = 0; t < seq.audioTracks.numTracks; t++) {
    var track = seq.audioTracks[t];
    for (var c = 0; c < track.clips.numItems; c++) {
      var clip = track.clips[c];
      clips.push({
        nodeId: clip.nodeId,
        name: clip.name,
        trackIndex: t,
        trackType: "audio",
        inPoint: __ticksToSeconds(clip.inPoint.ticks),
        outPoint: __ticksToSeconds(clip.outPoint.ticks),
        start: __ticksToSeconds(clip.start.ticks),
        end: __ticksToSeconds(clip.end.ticks),
        duration: __ticksToSeconds(clip.duration.ticks),
        mediaType: clip.mediaType
      });
    }
  }

  return clips;
}

// B1-3 (v1.2.55): centralized sequence FPS resolver. Replaces inline
// \`seq.timebase ? (TPS/parseInt(seq.timebase,10)) : 30\` patterns scattered
// across tools. Tries seq.timebase (ticks-per-frame, the cheap path), falls
// back to seq.getSettings().videoFrameRate (returns fps directly or a Time
// object on some hosts), final fallback 30. Modelled after CVP's
// _cvp_getSequenceFps. Returns a plain number.
function __getSequenceFps(seq) {
  if (!seq) return 30;
  try {
    var tb = seq.timebase;
    if (tb) {
      var tbNum = parseFloat(tb);
      if (tbNum > 0) {
        // CVP heuristic: a value >120 is ticks-per-frame; ≤120 is fps directly.
        var fps = tbNum > 120 ? (TICKS_PER_SECOND / tbNum) : tbNum;
        if (fps > 0 && fps < 1000) return fps;
      }
    }
  } catch (eTB) {}
  try {
    if (typeof seq.getSettings === "function") {
      var s = seq.getSettings();
      if (s && s.videoFrameRate) {
        var vfr = s.videoFrameRate;
        if (typeof vfr === "number" && vfr > 0) return vfr;
        // Some hosts return Time-like: { ticks, seconds }
        if (vfr.ticks) {
          var tps = parseFloat(vfr.ticks);
          if (tps > 0) return TICKS_PER_SECOND / tps;
        }
        if (typeof vfr.seconds === "number" && vfr.seconds > 0) return 1 / vfr.seconds;
      }
    }
  } catch (eGS) {}
  return 30;
}

// B1-2 (v1.2.55): locate a clip on a track by its start ticks with
// frame-level tolerance. Used after seq.insertClip/overwriteClip to find
// the newly-placed clip so we can take it from DOM into QE. Binary search
// because track.clips is start-sorted; falls back to linear when an entry
// throws on .start access. \`toleranceTicks\` defaults to TICKS_PER_SECOND
// (~1s) to absorb sub-frame snapping. Returns { clip, index } or null.
function __findClipByStartTicks(track, targetTicks, toleranceTicks) {
  if (!track || !track.clips) return null;
  var count = 0;
  try { count = track.clips.numItems; } catch (eN) { return null; }
  if (count === 0) return null;
  var tol = (typeof toleranceTicks === "number" && toleranceTicks >= 0) ? toleranceTicks : TICKS_PER_SECOND;
  var target = parseFloat(targetTicks);

  // Binary search — clips is sorted by start ticks.
  var lo = 0, hi = count - 1;
  while (lo <= hi) {
    var mid = (lo + hi) >> 1;
    var cc = null;
    try { cc = track.clips[mid]; } catch (eCB) { break; }
    var s = null;
    try { s = parseFloat(cc.start.ticks); } catch (eSB) { break; }
    if (s === null) break;
    if (Math.abs(s - target) <= tol) return { clip: cc, index: mid };
    if (s < target) lo = mid + 1; else hi = mid - 1;
  }

  // Linear fallback (entry threw, or near-tolerance neighbours).
  for (var i = 0; i < count; i++) {
    var ci = null;
    try { ci = track.clips[i]; } catch (eCL) { continue; }
    var si = null;
    try { si = parseFloat(ci.start.ticks); } catch (eSL) { continue; }
    if (si !== null && Math.abs(si - target) <= tol) return { clip: ci, index: i };
  }
  return null;
}

// CVP-port (v1.2.56): when a clip is inserted with audioTrackIndex=-1
// (video-only intent), Premiere can still auto-create a linked audio
// clip on the nearest available audio track. CVP scans a ±toleranceSec
// window around the insert tick and removes any audio TrackItem whose
// projectItem.nodeId matches \`sourceProjItemNodeId\`. Returns the count
// removed. Conservative defaults: ±0.15s (matches CVP), only audio
// tracks scanned, only nodeId match (no name fallback to avoid
// collateral damage on duplicate-named sources).
//
// USAGE: call AFTER a seq.insertClip/overwriteClip with audioTrackIndex=-1
// to clean up any auto-linked audio. Idempotent (zero matches = zero
// removes). Returns { removed: n, scanned: m } so caller can surface
// diagnostic.
function __removeAutoLinkedAudio(seq, sourceProjItemNodeId, atTicks, toleranceSec) {
  if (!seq || !sourceProjItemNodeId) return { removed: 0, scanned: 0 };
  var tolTicks = (typeof toleranceSec === "number" && toleranceSec > 0)
    ? Math.round(toleranceSec * TICKS_PER_SECOND)
    : Math.round(0.15 * TICKS_PER_SECOND);
  var target = parseFloat(atTicks);
  if (isNaN(target)) return { removed: 0, scanned: 0 };
  var removed = 0, scanned = 0;
  var aCount = 0;
  try { aCount = seq.audioTracks.numTracks; } catch (eA) { return { removed: 0, scanned: 0 }; }
  for (var t = 0; t < aCount; t++) {
    var aTrack = null;
    try { aTrack = seq.audioTracks[t]; } catch (eT) { continue; }
    if (!aTrack || !aTrack.clips) continue;
    var ccCount = 0;
    try { ccCount = aTrack.clips.numItems; } catch (eC) { continue; }
    // Iterate descending so remove() doesn't shift the indices we still
    // need to check.
    for (var c = ccCount - 1; c >= 0; c--) {
      var clip = null;
      try { clip = aTrack.clips[c]; } catch (eCC) { continue; }
      if (!clip) continue;
      scanned++;
      var startTicks = null;
      try { startTicks = parseFloat(clip.start.ticks); } catch (eS) { continue; }
      if (startTicks === null || Math.abs(startTicks - target) > tolTicks) continue;
      // Match by source projItem nodeId. clip.projectItem.nodeId is the
      // bin entry the TrackItem was instantiated from.
      var srcNodeId = null;
      try { srcNodeId = clip.projectItem ? clip.projectItem.nodeId : null; } catch (eP) {}
      if (srcNodeId === sourceProjItemNodeId) {
        try { clip.remove(false, false); removed++; } catch (eR) {}
      }
    }
  }
  return { removed: removed, scanned: scanned };
}

// WS-0 A2 (v1.2.83): mirror of __removeAutoLinkedAudio for the inverse hazard.
// When a clip is overwritten with videoTrackIndex=-1 (AUDIO-ONLY intent), Premiere
// can still auto-create a linked VIDEO clip on the nearest available video track
// (field-note #3, bug [SOF-2026-00678] family). This scans a ±toleranceSec window
// around the insert tick across ALL video tracks and removes any video TrackItem
// whose projectItem.nodeId matches \`sourceProjItemNodeId\`. Same conservative
// contract as the audio sibling: nodeId match only (no name fallback), descending
// iteration so remove() doesn't shift indices we still need, idempotent (0 match =
// 0 remove). Returns { removed, scanned }.
function __removeAutoLinkedVideo(seq, sourceProjItemNodeId, atTicks, toleranceSec) {
  if (!seq || !sourceProjItemNodeId) return { removed: 0, scanned: 0 };
  var tolTicks = (typeof toleranceSec === "number" && toleranceSec > 0)
    ? Math.round(toleranceSec * TICKS_PER_SECOND)
    : Math.round(0.15 * TICKS_PER_SECOND);
  var target = parseFloat(atTicks);
  if (isNaN(target)) return { removed: 0, scanned: 0 };
  var removed = 0, scanned = 0;
  var vCount = 0;
  try { vCount = seq.videoTracks.numTracks; } catch (eV) { return { removed: 0, scanned: 0 }; }
  for (var t = 0; t < vCount; t++) {
    var vTrack = null;
    try { vTrack = seq.videoTracks[t]; } catch (eT) { continue; }
    if (!vTrack || !vTrack.clips) continue;
    var ccCount = 0;
    try { ccCount = vTrack.clips.numItems; } catch (eC) { continue; }
    for (var c = ccCount - 1; c >= 0; c--) {
      var clip = null;
      try { clip = vTrack.clips[c]; } catch (eCC) { continue; }
      if (!clip) continue;
      scanned++;
      var startTicks = null;
      try { startTicks = parseFloat(clip.start.ticks); } catch (eS) { continue; }
      if (startTicks === null || Math.abs(startTicks - target) > tolTicks) continue;
      var srcNodeId = null;
      try { srcNodeId = clip.projectItem ? clip.projectItem.nodeId : null; } catch (eP) {}
      if (srcNodeId === sourceProjItemNodeId) {
        try { clip.remove(false, false); removed++; } catch (eR) {}
      }
    }
  }
  return { removed: removed, scanned: scanned };
}

// Map a Premiere ProjectItemType numeric value to a string label.
// CLIP=1, BIN=2, ROOT=3, FILE=4. A type-1 item that isSequence() returns "sequence".
function __projectItemType(item) {
  if (!item) return "unknown";
  var t = item.type;
  if (t === 1) {
    try { if (typeof item.isSequence === "function" && item.isSequence()) return "sequence"; } catch(e) {}
    return "footage";
  }
  if (t === 2) return "bin";
  if (t === 3) return "root";
  if (t === 4) return "file";
  return "unknown";
}

// Sanitize a value for JSON: convert NaN/Infinity/undefined to null so output is valid JSON.
function __safeJsonValue(v) {
  if (v === undefined) return null;
  if (typeof v === "number") {
    // ES3: NaN is the only value that fails self-equality
    if (v !== v) return null; // NaN
    if (v === Infinity || v === -Infinity) return null;
  }
  return v;
}

// Recursively replace NaN/undefined/Infinity in nested data with null.
// Functions are coerced to null. NOTE: in some ExtendScript hosts typeof on a host
// method returns "object" not "function", so we use instanceof Function as a second probe.
function __sanitizeForJson(obj) {
  if (obj === undefined || obj === null) return null;
  if (typeof obj === "function") return null;
  if (typeof obj === "number") {
    if (obj !== obj) return null;
    if (obj === Infinity || obj === -Infinity) return null;
    return obj;
  }
  if (typeof obj === "string" || typeof obj === "boolean") return obj;
  if (obj instanceof Array) {
    var arr = [];
    for (var i = 0; i < obj.length; i++) arr.push(__sanitizeForJson(obj[i]));
    return arr;
  }
  if (typeof obj === "object") {
    // Detect ExtendScript host methods that report typeof === "object" (Bug #19 retest).
    try { if (obj instanceof Function) return null; } catch(e) {}
    var out = {};
    for (var k in obj) {
      if (obj.hasOwnProperty(k)) {
        var sanitized = __sanitizeForJson(obj[k]);
        // Drop properties with non-finite original values? No — keep as null so caller knows the key existed.
        out[k] = sanitized;
      }
    }
    return out;
  }
  // any other type — coerce to null (don't leak "[object]")
  return null;
}

function __jsonStringify(obj) {
  // ES3-compatible JSON stringify with NaN/undefined/Infinity sanitization.
  var safe = __sanitizeForJson(obj);
  if (typeof JSON !== "undefined" && JSON.stringify) {
    return JSON.stringify(safe);
  }
  // Fallback for very old ExtendScript
  if (safe === null) return "null";
  if (typeof safe === "string") return '"' + safe.replace(/\\\\/g, "\\\\\\\\").replace(/"/g, '\\\\"').replace(/\\n/g, "\\\\n") + '"';
  if (typeof safe === "number" || typeof safe === "boolean") return String(safe);
  if (safe instanceof Array) {
    var arr = [];
    for (var i = 0; i < safe.length; i++) {
      arr.push(__jsonStringify(safe[i]));
    }
    return "[" + arr.join(",") + "]";
  }
  if (typeof safe === "object") {
    var parts = [];
    for (var k in safe) {
      if (safe.hasOwnProperty(k)) {
        parts.push(__jsonStringify(k) + ":" + __jsonStringify(safe[k]));
      }
    }
    return "{" + parts.join(",") + "}";
  }
  return "null";
}

// Wrap a tool body that may trigger a Premiere modal dialog (Color Picker, Save Workspace,
// Replace Media confirmation, Save Title, etc.). Sets userInteractionLevel to NEVER_INTERACT
// for the duration of the call so dialogs are auto-suppressed instead of blocking the engine.
//
// Bug #143 (v1.2.57 → v1.2.58): on Premiere 26.x+ Adobe removed the entire
// ExtendScript user-interaction subsystem (\`app.userInteractionLevel\` and the
// \`UserInteractionLevel\` enum are both \`undefined\`). When that's the case the
// helper falls through to \`fn()\` directly — no suppression actually happens.
// v1.2.58: the per-response \`dialogSuppression\` warning is now injected
// universally by \`__result\` / \`__error\`, so this helper no longer needs to
// rewrite the payload itself — it just attempts the (25.4-era) suppression
// when possible, runs \`fn\`, and restores. Cleaner separation of concerns.
function __withDialogsSuppressed(fn) {
  var prev = null;
  var hasUI = false;
  try {
    if (typeof UserInteractionLevel !== "undefined" && app && typeof app.userInteractionLevel !== "undefined") {
      hasUI = true;
      prev = app.userInteractionLevel;
      app.userInteractionLevel = UserInteractionLevel.NEVER_INTERACT;
    }
    return fn();
  } finally {
    if (hasUI && prev !== null) {
      try { app.userInteractionLevel = prev; } catch(e) {}
    }
  }
}

// Universal dialog-suppression status probe — cheap, no side effects.
// On Premiere 26.x+ Adobe removed the ExtendScript user-interaction subsystem
// (\`UserInteractionLevel\` enum + \`app.userInteractionLevel\` both undefined).
// Any tool call that triggers a modal (Save Workspace, Replace Media, Source/
// Timeline Mismatch, Save Title, Color Picker, Missing Font, ...) hangs the
// bridge until the user manually dismisses it. This helper detects the
// subsystem state so every \`__result\` / \`__error\` response can carry an
// honest warning — not just the 4 tools wrapped with \`__withDialogsSuppressed\`.
function __dialogSuppressStatus() {
  var available = false;
  try {
    if (typeof UserInteractionLevel !== "undefined"
        && typeof app !== "undefined"
        && typeof app.userInteractionLevel !== "undefined") {
      available = true;
    }
  } catch (eDS) {}
  return available;
}

function __result(data) {
  // v1.2.58 (#143 follow-up): inject dialog-suppression warning into EVERY
  // successful response when subsystem is unavailable. User asked: "Tất cả
  // mở ra phải tự động đóng lại, còn nếu không tự động đóng được phải hiện
  // cảnh báo hoặc thông báo lại cho người dùng." Auto-close is impossible
  // on 26.x+ (Adobe removed the API). So we warn — every response, every
  // tool, not just the 4 wrappers.
  if (data && typeof data === "object" && !__dialogSuppressStatus()) {
    data.dialogSuppression = {
      available: false,
      warning: "Premiere 26.x+ no longer exposes the ExtendScript user-interaction subsystem. If a modal dialog opens during ANY tool call (Save Workspace, Replace Media, Source/Timeline Mismatch, Save Title, Color Picker, Missing Font, etc.), the bridge will wait for manual dismissal in Premiere. If a tool appears to hang, check Premiere for an open dialog and click it away."
    };
  }
  return __jsonStringify({ success: true, data: data });
}

// Bug #140 (v1.2.38): Premiere 26.x migrated some effects to the GPU "Impact"
// family, renaming property displayNames (Direction→Angle, Blurriness→Amount, …).
// apply_* wrappers that matched a single legacy displayName silently dropped the
// param on a migrated effect and still returned applied:true.
// __setEffectParams matches each requested param by ANY of its alias displayNames
// (legacy + known Impact name), sets it, then reads back to confirm the value
// landed. Returns paramsApplied + paramsSkipped so the wrapper surfaces an honest
// result regardless of which build / family the effect resolved to.
//   comp:  effect component (clip.components[i])
//   specs: array of { aliases:[String], value:Number|Boolean, label:String }
function __setEffectParams(comp, specs) {
  var applied = [];
  var skipped = [];
  for (var s = 0; s < specs.length; s++) {
    var spec = specs[s];
    var matchedProp = null;
    var matchedName = null;
    for (var p = 0; p < comp.properties.numItems && !matchedProp; p++) {
      var dn = comp.properties[p].displayName;
      for (var a = 0; a < spec.aliases.length; a++) {
        if (dn === spec.aliases[a]) { matchedProp = comp.properties[p]; matchedName = dn; break; }
      }
    }
    if (!matchedProp) {
      skipped.push({ param: spec.label, reason: "no property matched displayName aliases [" + spec.aliases.join(", ") + "]" });
      continue;
    }
    var threw = null;
    try { matchedProp.setValue(spec.value, true); } catch (eSV) { threw = eSV.toString(); }
    if (threw) {
      skipped.push({ param: spec.label, property: matchedName, reason: "setValue threw: " + threw });
      continue;
    }
    var after = null;
    try { after = matchedProp.getValue(); } catch (eGV) {}
    var landed;
    if (typeof spec.value === "number" && typeof after === "number") {
      landed = Math.abs(after - spec.value) < 0.01;
    } else if (typeof spec.value === "boolean") {
      var av = (after === true || after === 1) ? true : ((after === false || after === 0) ? false : null);
      landed = (av === null) ? true : (av === spec.value);
    } else {
      landed = true; // non-scalar (array/color) — setValue didn't throw, can't strict-verify
    }
    if (landed) applied.push({ param: spec.label, property: matchedName, value: after });
    else skipped.push({ param: spec.label, property: matchedName, reason: "value did not persist (after=" + after + ", target=" + spec.value + ")" });
  }
  return { paramsApplied: applied, paramsSkipped: skipped };
}

function __effectPropNames(comp) {
  var names = [];
  for (var p = 0; p < comp.properties.numItems; p++) {
    try { names.push(comp.properties[p].displayName); } catch (e) {}
  }
  return names;
}

// B2-1 (v1.2.74): effect-LEVEL multi-alias lookup. The #140 family showed Adobe
// renames PROPERTY displayNames between builds (Direction→Angle, …); __setEffectParams
// guards that. This guards the layer above it — the EFFECT lookup itself. A wrapper
// that calls qe.project.getVideoEffectByName("Gaussian Blur") single-shot silently
// fails (and may still report applied:true) if Adobe renames the effect-level
// matchName/displayName. __findEffectByAliases tries each candidate in order and
// returns the first that resolves.
//
// Validity signal (verified live, 26.2.2): getVideoEffectByName ALWAYS returns a
// QEVideoEffect object; for an unknown name its .name is "" (empty string). So
// truthy .name is the only existence check — a bogus name does NOT return null.
//   names: array of display-name / matchName candidates, tried in order.
// Returns { effect, matchedName, resolvedName } or null when none resolve.
function __findEffectByAliases(names) {
  if (!names) return null;
  app.enableQE();
  for (var i = 0; i < names.length; i++) {
    var nm = names[i];
    if (!nm) continue;
    var e = null;
    try { e = qe.project.getVideoEffectByName(nm); } catch (eF) { continue; }
    if (e && e.name) return { effect: e, matchedName: nm, resolvedName: String(e.name) };
  }
  return null;
}

// Audio sibling of __findEffectByAliases — same contract via getAudioEffectByName.
function __findAudioEffectByAliases(names) {
  if (!names) return null;
  app.enableQE();
  for (var i = 0; i < names.length; i++) {
    var nm = names[i];
    if (!nm) continue;
    var e = null;
    try { e = qe.project.getAudioEffectByName(nm); } catch (eF) { continue; }
    if (e && e.name) return { effect: e, matchedName: nm, resolvedName: String(e.name) };
  }
  return null;
}

// B2-2 (v1.2.75): Lumetri value computation with absolute/relative modes + optional clamp.
// Lumetri props are absolute (setValue overwrites) and Premiere clamps internally, but a
// composite / brand-kit orchestrator often wants delta-only ("nudge Exposure +0.3 from
// wherever it currently is") or to pre-clamp to a documented UI range before writing.
// This centralizes that so the 4 Lumetri entry points don't each re-implement it.
//   prop:      the property object (must support getValue) — pass null to skip the read.
//   requested: the number the caller passed.
//   mode:      "relative" → current + requested; anything else → "absolute" (requested as-is).
//   min/max:   optional clamp bounds (non-number = no clamp on that side).
// Returns { value, mode, current, clamped }. Does NOT call setValue — caller sets value.
function __computeLumetriValue(prop, requested, mode, min, max) {
  var current = null;
  if (prop) { try { current = prop.getValue(); } catch (e) {} }
  if (typeof current !== "number") current = null;
  var isRel = (mode === "relative");
  var v = (isRel && current !== null) ? (current + requested) : requested;
  var clamped = false;
  if (typeof min === "number" && v < min) { v = min; clamped = true; }
  if (typeof max === "number" && v > max) { v = max; clamped = true; }
  return { value: v, mode: (isRel ? "relative" : "absolute"), current: current, clamped: clamped };
}

// B2-3 (v1.2.75): djb2 string hash → unsigned hex. ES3-safe (no >>> issues handled below).
function __djb2(str) {
  var h = 5381;
  for (var i = 0; i < str.length; i++) {
    h = (((h << 5) + h) + str.charCodeAt(i)) & 0xFFFFFFFF;
  }
  // Force unsigned 32-bit before hex (ES3: h can be negative after & 0xFFFFFFFF).
  if (h < 0) h = h + 4294967296;
  return h.toString(16);
}

// B2-3 (v1.2.75): deterministic STRUCTURAL fingerprint of a sequence — a sorted list of
// "V|name@startTicks@durTicks" / "A|..." across all video+audio tracks (track INDEX dropped,
// matching CVP's getSequenceFingerprint), djb2-hashed. Same layout => same fingerprint; any
// add / move / trim / rename / ripple ⇒ different. Cheap change-detection: an agent can
// fingerprint, do work, fingerprint again, and compare to know whether the timeline shifted
// underneath it WITHOUT re-fetching full sequence info. Also the cache key for opt-in result
// caching (get_full_sequence_info use_cache). Returns null if seq missing.
function __getSequenceFingerprint(seq) {
  if (!seq) return null;
  var parts = [];
  var vCount = 0, aCount = 0;
  try { vCount = seq.videoTracks.numTracks; } catch (e) {}
  for (var t = 0; t < vCount; t++) {
    var vt = seq.videoTracks[t];
    var n = 0; try { n = vt.clips.numItems; } catch (e2) {}
    for (var c = 0; c < n; c++) {
      try { var cl = vt.clips[c]; parts.push("V|" + cl.name + "@" + cl.start.ticks + "@" + cl.duration.ticks); } catch (e3) {}
    }
  }
  try { aCount = seq.audioTracks.numTracks; } catch (e4) {}
  for (var t2 = 0; t2 < aCount; t2++) {
    var at = seq.audioTracks[t2];
    var n2 = 0; try { n2 = at.clips.numItems; } catch (e5) {}
    for (var c2 = 0; c2 < n2; c2++) {
      try { var ac = at.clips[c2]; parts.push("A|" + ac.name + "@" + ac.start.ticks + "@" + ac.duration.ticks); } catch (e6) {}
    }
  }
  parts.sort();
  return {
    seqId: seq.sequenceID,
    seqName: seq.name,
    clipCount: parts.length,
    fingerprint: __djb2(parts.join(";"))
  };
}

// Bug #137 family (v1.2.37): every destructive op should call this with the
// payload it would have returned. The helper appends persistedToDisk + warning
// + saveError fields, and (when autoSave is true) calls app.project.save()
// right away so the change survives a host/bridge restart. Returns the
// __result JSON string directly so callers can: return __finalizeDestructive(...)
function __finalizeDestructive(payload, autoSave) {
  var persisted = false;
  var saveError = null;
  if (autoSave === true) {
    try { app.project.save(); persisted = true; }
    catch (eSv) { saveError = eSv.toString(); }
  }
  payload.persistedToDisk = persisted;
  if (saveError) payload.saveError = saveError;
  if (!persisted) {
    payload.warning = "Delete/mutation is in-memory only. Call save_project before any bridge/host restart, or pass auto_save:true, otherwise the change may revive on reload.";
  }
  return __result(payload);
}

// Shared probe-state slot a tool can populate while running. If an exception escapes
// the inner try/catch and the outer wrapper catches it, this state gets surfaced in
// the error response so the tester sees what API surface was actually exposed.
// Tools should: __probeState = { tool: "name", probe: {...}, attempts: [] } at start.
var __probeState = null;

// __error accepts either a plain string OR an object { reason, _probe, tip, ... }.
// The object form lets tools surface probe data inside the error response. If
// __probeState is set (by an in-progress probe loop), it is merged in automatically
// so even an uncaught exception still carries debug context.
function __error(arg) {
  var payload = { success: false };
  if (arg && typeof arg === "object") {
    payload.error = String(arg.reason || arg.error || arg.message || "unknown error");
    for (var k in arg) {
      if (arg.hasOwnProperty(k) && k !== "reason" && k !== "error" && k !== "message") {
        payload[k] = arg[k];
      }
    }
  } else {
    payload.error = String(arg);
  }
  // Auto-merge in-progress probe state if the caller didn't pass _probe explicitly.
  if (__probeState && !payload._probe) {
    payload._probe = __probeState;
  }
  // v1.2.58 (#143 follow-up): same dialog-suppression warning on error
  // responses. A modal can hang on success-path OR failure-path equally;
  // both need to surface the host's state.
  if (!__dialogSuppressStatus()) {
    payload.dialogSuppression = {
      available: false,
      warning: "Premiere 26.x+ no longer exposes the ExtendScript user-interaction subsystem. If a modal dialog opens during ANY tool call, the bridge will wait for manual dismissal in Premiere."
    };
  }
  return __jsonStringify(payload);
}

// WS-0 A4 (v1.2.83): shared zombie-guard primitive (D6). Adobe APIs routinely
// return success while doing nothing (apply_audio_effect, createCaptionTrack,
// exportFramePNG, transcript-import…). Every mutating tool should snapshot a
// cheap signal BEFORE the mutation, the same signal AFTER, and pass both here
// with a predicate that asserts the change actually landed. The helper never
// throws (a predicate that errors counts as "not verified") and returns a small
// record the tool can fold straight into its __result/__error payload — so a
// no-op surfaces as verified:false instead of a fake success.
//
//   predicate(before, after) -> truthy when the mutation is real.
// Canonical predicates (pass inline):
//   component-count : function(b, a){ return a > b; }                  // chain grew
//   property-delta  : function(b, a){ return Math.abs(a - b) > 0.001; } // value moved
//   file-exists     : function(b, a){ return a === true; }             // wrote a file
// Returns { verified: Boolean, before: <b>, after: <a>, delta: <a-b|null> }.
function __verifyMutation(before, after, predicate) {
  var ok = false;
  try { ok = !!predicate(before, after); } catch (eVM) { ok = false; }
  var delta = null;
  if (typeof before === "number" && typeof after === "number") delta = after - before;
  return { verified: ok, before: before, after: after, delta: delta };
}

// === End MCP Bridge Helpers ===
`;

/**
 * Build a complete ExtendScript by wrapping user code in an IIFE with helpers.
 */
export function buildScript(code: string): string {
  return `${HELPERS}
(function() {
  try {
    ${code}
  } catch(e) {
    // Outer safety net — inner code should normally return __error(...) explicitly.
    // If an uncaught exception lands here, merge __probeState if a tool set it.
    return __error({ reason: e.toString(), _outerCatch: true });
  }
})();`;
}

/**
 * Escape a string for safe embedding in ExtendScript.
 */
export function escapeForExtendScript(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/'/g, "\\'")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
}

/**
 * Build a script that wraps code returning a value.
 * The code should use `return __result(...)` or `return __error(...)`.
 * @deprecated Use buildScript() directly. This is an alias kept for backward compatibility.
 */
export const buildToolScript = buildScript;
