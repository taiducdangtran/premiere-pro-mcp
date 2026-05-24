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

function __findSequence(idOrName) {
  var project = app.project;
  for (var i = 0; i < project.sequences.numSequences; i++) {
    var seq = project.sequences[i];
    if (seq.sequenceID === idOrName || seq.name === idOrName) {
      return seq;
    }
  }
  // Bug #134: active sequence may not be enumerated in project.sequences[]
  // (nested sub-sequences opened from within a mainline, cross-project active tabs).
  // Fall back to activeSequence before giving up.
  try {
    var active = project.activeSequence;
    if (active && (active.sequenceID === idOrName || active.name === idOrName)) {
      return active;
    }
  } catch (e134) {}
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

function __result(data) {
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
  return __jsonStringify(payload);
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
