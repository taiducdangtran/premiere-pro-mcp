import { BridgeOptions } from "../bridge/file-bridge.js";
import { sendUxpCommand } from "../bridge/uxp-bridge.js";
import { buildUxpScript } from "../bridge/uxp-script-builder.js";

/**
 * UXP tools — run against Premiere's MODERN `premierepro` (UXP) API via the
 * TGLT UXP Executor panel (uxp-executor/). This is a separate runtime from the
 * CEP/ExtendScript bridge that powers the other ~471 tools; it exists to
 * (re)enable surfaces ExtendScript LOST on Premiere 26.x — transcript first.
 *
 * Requires the UXP Executor panel to be loaded + Started (UXP Developer Tool →
 * Add Plugin → uxp-executor/manifest.json → Load). Without it, these tools time
 * out with a hint. See docs/CAPABILITIES.md and
 * docs/uxp-executor-bridge.md. Experimental — verify live on your host (the
 * official @adobe/premierepro types are beta-channel; stable may differ).
 */
// Shared modern-JS helpers (WS-1, v1.2.87) for the audio component-chain tools.
// Embedded into each tool's UXP code. ComponentChain/Component/ComponentParam API
// confirmed against Adobe's official uxp-premiere-samples (premiere-api panel:
// effects.ts createRemoveComponentAction/createInsertComponentAction, keyframe.ts
// component.getParam + createSetValueAction). All component/param READS must run
// inside project.lockedAccess(). getMatchName/getValue are probed (typeof) since
// the stable 26.2.2 surface may differ from the beta types.
const AUDIO_HELPERS_JS = `
  // Bug #150 (v1.2.87): on stable 26.2.2 a Component's NAME is only reachable via
  // ASYNC getters — comp.name/comp.matchName are undefined, and getMatchName()/
  // getDisplayName() return Promises. Calling them sync inside lockedAccess gave
  // String(Promise) = "[object Promise]". getDisplayName() resolves to the human
  // name ("DeNoise"); getMatchName() to a GUID. So: capture comp refs inside
  // lockedAccess, then AWAIT __resolveCompName OUTSIDE it (a ref captured in
  // lockedAccess stays valid to await later — live-verified).
  const __resolveCompName = async (c) => {
    try { const dn = await c.getDisplayName(); if (dn != null) return String(dn); } catch (e) {}
    try { const mn = await c.getMatchName(); if (mn != null) return String(mn); } catch (e) {}
    try { if (c.name != null) return String(c.name); } catch (e) {}
    return null;
  };
  const __safeVal = (v) => (typeof v === "number" || typeof v === "string" || typeof v === "boolean") ? v : (v == null ? null : String(v));
  const __paramInfo = (comp) => {
    const params = [];
    for (let j = 0; j < 64; j++) {
      let p;
      try { p = comp.getParam(j); } catch (e) { break; }
      if (p == null) break;
      let dn = null, mn = null, val = null;
      try { dn = p.displayName; } catch (e) {}
      try { mn = (typeof p.getMatchName === "function") ? p.getMatchName() : null; } catch (e) {}
      try { val = (typeof p.getValue === "function") ? p.getValue() : null; } catch (e) {}
      if (dn == null && mn == null) break; // past the end (no real param here)
      params.push({ index: j, displayName: dn, matchName: mn, value: __safeVal(val) });
    }
    return params;
  };
  // Resolve an audio clip + its component chain (async — call before lockedAccess).
  const __resolveAudioChain = async (trackIndex, clipIndex) => {
    const seq = await getSequence();
    const track = await seq.getAudioTrack(trackIndex);
    if (!track) throw new Error("No audio track at index " + trackIndex);
    const items = await track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);
    if (!items.length) throw new Error("Audio track " + trackIndex + " has no clips");
    if (clipIndex < 0 || clipIndex >= items.length) throw new Error("clip_index out of range (0.." + (items.length - 1) + ")");
    const clip = items[clipIndex];
    const chain = await clip.getComponentChain();
    let clipName = null; try { clipName = await clip.getName(); } catch (e) {}
    return { clip, chain, clipName };
  };
`;

// Shared helpers (WS-1, v1.2.88) for the VIDEO effect-chain + keyframe tools.
// Surface confirmed against Adobe's official uxp-premiere-samples (premiere-api panel:
// effects.ts VideoFilterFactory.createComponent + createInsertComponentAction;
// keyframe.ts createSetTimeVaryingAction → createAddKeyframeAction two-phase,
// getKeyframeListAsTickTimes / getStartValue). Unlike AUDIO ComponentParam (no
// value-read on stable, bug #150 family), VIDEO params expose getStartValue()/
// getKeyframeListAsTickTimes() per Adobe's sample — so keyframe adds ARE verifiable
// via a keyframe-count read-back. All async getters are awaited via __awaitMaybe so
// the same code survives whether stable 26.2.2 returns a value or a Promise.
const VIDEO_HELPERS_JS = `
  const __awaitMaybe = async (v) => (v && typeof v.then === "function") ? await v : v;
  const __safeVal = (v) => (typeof v === "number" || typeof v === "string" || typeof v === "boolean") ? v : (v == null ? null : String(v));
  // Component NAME is async on stable 26.2.2 (bug #150): getDisplayName() = human
  // name, getMatchName() = GUID. AWAIT outside lockedAccess.
  const __resolveCompName = async (c) => {
    try { const dn = await __awaitMaybe(c.getDisplayName()); if (dn != null) return String(dn); } catch (e) {}
    try { const mn = await __awaitMaybe(c.getMatchName()); if (mn != null) return String(mn); } catch (e) {}
    try { if (c.name != null) return String(c.name); } catch (e) {}
    return null;
  };
  // getStartValue() returns a Keyframe OBJECT (not a scalar): live-probed on 26.2.2 a
  // Keyframe has { value, position } and the scalar is kf.value.value (matches Adobe's
  // keyframe.ts: keyframe.value.value). Points/colors expose components on the inner
  // value. Extract a JSON-friendly value (number/string/bool or {x,y,…}), else null —
  // without this, __safeVal stringified it to "[object Keyframe]" (bug found in v1.2.88 gate).
  const __kfScalar = (kf) => {
    if (kf == null) return null;
    let v; try { v = kf.value; } catch (e) { return null; }
    if (v == null) return null;
    let inner = v;
    try { if (typeof v === "object" && v.value !== undefined) inner = v.value; } catch (e) {}
    if (typeof inner === "number" || typeof inner === "string" || typeof inner === "boolean") return inner;
    if (inner != null && typeof inner === "object") {
      const o = {};
      try { for (const k of ["x", "y", "z", "red", "green", "blue", "alpha"]) { if (inner[k] !== undefined) o[k] = inner[k]; } } catch (e) {}
      if (Object.keys(o).length) return o;
    }
    return null;
  };
  // Read a VIDEO ComponentParam (value + keyframe count + time-varying). Read-only:
  // does NOT toggle time-varying (the Adobe sample sets it false before getStartValue,
  // but we never want a list/probe to mutate). Any read may be sync or async → awaitMaybe.
  const __vReadParam = async (p) => {
    let dn = null, val = null, kfCount = null, tv = null;
    try { dn = p.displayName; } catch (e) {}
    try { val = __kfScalar(await __awaitMaybe(p.getStartValue())); } catch (e) {}
    try { const ks = await __awaitMaybe(p.getKeyframeListAsTickTimes()); kfCount = (ks && ks.length != null) ? ks.length : null; } catch (e) {}
    try { tv = (typeof p.isTimeVarying === "function") ? await __awaitMaybe(p.isTimeVarying()) : null; } catch (e) {}
    return { displayName: dn, value: val, keyframeCount: kfCount, timeVarying: (tv == null ? null : !!tv) };
  };
  // Keyframe times (seconds[]) for verification, or null if unreadable on this host.
  const __kfTimes = async (p) => {
    try {
      const ks = await __awaitMaybe(p.getKeyframeListAsTickTimes());
      if (!ks) return null;
      const out = [];
      for (const t of ks) { try { out.push(t && t.seconds != null ? t.seconds : __safeVal(t)); } catch (e) {} }
      return out;
    } catch (e) { return null; }
  };
  const __resolveVideoChain = async (trackIndex, clipIndex) => {
    const seq = await getSequence();
    const track = await seq.getVideoTrack(trackIndex);
    if (!track) throw new Error("No video track at index " + trackIndex);
    const items = await track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);
    if (!items.length) throw new Error("Video track " + trackIndex + " has no clips");
    if (clipIndex < 0 || clipIndex >= items.length) throw new Error("clip_index out of range (0.." + (items.length - 1) + ")");
    const clip = items[clipIndex];
    const chain = await clip.getComponentChain();
    let clipName = null; try { clipName = await clip.getName(); } catch (e) {}
    return { clip, chain, clipName };
  };
  // Map a friendly interpolation key to ppro.Constants.InterpolationMode (probed —
  // only BEZIER is proven present in Adobe's keyframe.ts; others resolved if defined).
  const __interpMode = (key) => {
    const IM = (ppro.Constants && ppro.Constants.InterpolationMode) ? ppro.Constants.InterpolationMode : {};
    const map = { linear: "LINEAR", bezier: "BEZIER", hold: "HOLD", ease_in: "EASE_IN", ease_out: "EASE_OUT", auto: "AUTO_BEZIER" };
    const k = String(key || "").toLowerCase();
    const memberName = map[k];
    const mode = (memberName && IM[memberName] !== undefined) ? IM[memberName] : null;
    return { mode, memberName: memberName || null, resolved: mode != null };
  };
`;

// Shared helpers (WS-1, v1.2.88) for the clip-level MARKER tools. Surface confirmed
// against Adobe's official uxp-premiere-samples markers.ts: ppro.Markers.getMarkers()
// accepts BOTH a Sequence and a ProjectItem (the UXP-only win — markers on a PROJECT
// ITEM, which the CEP marker tools can't reach), owner.getMarkers() returns Marker[],
// owner.createAddMarkerAction(name, type, TickTime pos, TickTime dur, comment).
// Marker reads are SYNC in the sample but awaited via __awaitMaybe in case stable
// drifts them to async (like Component names did — bug #150).
const MARKER_HELPERS_JS = `
  const __awaitMaybe = async (v) => (v && typeof v.then === "function") ? await v : v;
  const __safeVal = (v) => (typeof v === "number" || typeof v === "string" || typeof v === "boolean") ? v : (v == null ? null : String(v));
  // Resolve a marker OWNER for the active sequence (default) or a named project item.
  const __resolveMarkerOwner = async (name) => {
    if (name != null) {
      const item = await findClipProjectItem(name);
      if (!item) throw new Error("Project item not found: " + name);
      const owner = await ppro.Markers.getMarkers(item);
      if (!owner) throw new Error("No Markers owner for project item: " + name);
      return { owner, target: name, scope: "projectItem" };
    }
    const seq = await getSequence();
    const owner = await ppro.Markers.getMarkers(seq);
    if (!owner) throw new Error("No Markers owner for active sequence");
    return { owner, target: seq.name, scope: "sequence" };
  };
  const __markerCount = async (owner) => {
    try { const ms = await __awaitMaybe(owner.getMarkers()); return (ms && ms.length != null) ? ms.length : null; } catch (e) { return null; }
  };
  const __secondsOf = (x) => {
    if (x == null) return null;
    try { if (x.seconds != null) return x.seconds; } catch (e) {}
    return (typeof x === "number") ? x : null;
  };
  const __readMarker = async (m) => {
    let name = null, type = null, comment = null, colorIndex = null, start = null, duration = null;
    try { name = await __awaitMaybe(m.getName()); } catch (e) {}
    try { type = await __awaitMaybe(m.getType()); } catch (e) {}
    try { comment = (typeof m.getComments === "function") ? await __awaitMaybe(m.getComments()) : (m.comments != null ? m.comments : null); } catch (e) {}
    try { colorIndex = (typeof m.getColorIndex === "function") ? await __awaitMaybe(m.getColorIndex()) : null; } catch (e) {}
    try { start = __secondsOf((typeof m.getStart === "function") ? await __awaitMaybe(m.getStart()) : (m.start != null ? m.start : null)); } catch (e) {}
    try { duration = __secondsOf((typeof m.getDuration === "function") ? await __awaitMaybe(m.getDuration()) : (m.duration != null ? m.duration : null)); } catch (e) {}
    return { name: __safeVal(name), type: __safeVal(type), comment: __safeVal(comment), colorIndex: colorIndex, startSeconds: start, durationSeconds: duration };
  };
  // Map a friendly marker-type key to ppro.Marker.MARKER_TYPE_* (probed; defaults to COMMENT).
  const __markerType = (key) => {
    const M = ppro.Marker || {};
    const map = { comment: M.MARKER_TYPE_COMMENT, chapter: M.MARKER_TYPE_CHAPTER, weblink: M.MARKER_TYPE_WEBLINK, flvcuepoint: M.MARKER_TYPE_FLVCUEPOINT, segmentation: M.MARKER_TYPE_SEGMENTATION };
    const k = String(key || "comment").toLowerCase();
    const known = map[k] !== undefined;
    return { value: known ? map[k] : M.MARKER_TYPE_COMMENT, resolved: known ? k : "comment", known };
  };
`;

export function getUxpTools(bridgeOptions: BridgeOptions) {
  const baseTimeout = bridgeOptions.timeoutMs;

  return {
    execute_uxp: {
      description: `Execute custom MODERN JavaScript against Premiere's UXP \`premierepro\` API (NOT ExtendScript — use \`execute_extendscript\` for that). Runs in the TGLT UXP Executor panel.

UNLIKE execute_extendscript, you write MODERN JS: const/let, arrow functions, async/await, template literals, classes — all allowed. The UXP API is async and transactional.

Preloaded helpers (do NOT re-require):
- ppro — the premierepro module (require("premierepro"))
- await getProject() / await getSequence() — active Project / Sequence (throw if none)
- await resolveClip(name) — ClipProjectItem by name; else first selected clip; else first MEDIA clip
- runTransaction(project, label, (compoundAction) => { compoundAction.addAction(action); }) — wraps lockedAccess + executeTransaction, returns boolean
- __result(data) / __error(msg)

Your code MUST end with: return __result({...}) or return __error("message").

Mutations MUST go through a transaction (createXxxAction inside runTransaction). Example — list effect matchNames:
  const names = await ppro.VideoFilterFactory.getMatchNames();
  return __result({ count: names.length, sample: names.slice(0, 20) });

Example — insert an effect on the first clip of V1:
  const seq = await getSequence();
  const track = await seq.getVideoTrack(0);
  const items = await track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);
  if (!items.length) return __error("V1 has no clips");
  const chain = await items[0].getComponentChain();
  const comp = await ppro.VideoFilterFactory.createComponent("AE.ADBE Gaussian Blur 2"); // matchNames are AE.*-prefixed on 26.2.2 — pull the exact name from uxp_list_video_effects
  const project = await getProject();
  const ok = runTransaction(project, "Add Blur", (ca) => ca.addAction(chain.createInsertComponentAction(comp, chain.getComponentCount())));
  return __result({ inserted: ok });

REQUIRES the UXP Executor panel running (else times out). Experimental.`,
      parameters: {
        type: "object" as const,
        properties: {
          code: {
            type: "string",
            description: "Modern JS to run against the UXP premierepro API. Must end with return __result({...}) or return __error('...'). Helpers (ppro, getProject, getSequence, resolveClip, runTransaction) are auto-prepended.",
          },
          timeout_ms: {
            type: "number",
            description: "Custom timeout in milliseconds (default: 30000). Increase for long operations like transcription.",
          },
        },
        required: ["code"],
      },
      handler: async (args: { code: string; timeout_ms?: number }) => {
        return sendUxpCommand(buildUxpScript(args.code), {
          timeoutMs: args.timeout_ms ?? baseTimeout,
        });
      },
    },

    uxp_list_audio_effects: {
      description: `List the audio filter/effect display names available in Premiere (Audition's audio effect set: DeNoise, DeReverb, DeEsser, Vocal Enhancer, Parametric Equalizer, Hard Limiter, Dynamics, etc.). Uses the UXP \`ppro.AudioFilterFactory.getDisplayNames\` API. These display names are the values \`uxp_apply_audio_effect\` accepts. Read-only. Requires the UXP Executor panel.`,
      parameters: {
        type: "object" as const,
        properties: {
          filter: {
            type: "string",
            description: "Optional case-insensitive substring to filter the names (e.g. 'de' → DeNoise/DeReverb/DeEsser/DeHummer).",
          },
        },
      },
      handler: async (args: { filter?: string }) => {
        const code = `
    const __filter = ${JSON.stringify(args.filter ?? null)};
    const names = await ppro.AudioFilterFactory.getDisplayNames();
    const out = __filter ? names.filter(n => n.toLowerCase().indexOf(String(__filter).toLowerCase()) >= 0) : names;
    return __result({ count: out.length, total: names.length, effects: out });`;
        return sendUxpCommand(buildUxpScript(code), { timeoutMs: baseTimeout });
      },
    },

    uxp_apply_audio_effect: {
      description: `Apply an audio effect (by display name) to an audio clip via the UXP \`ppro.AudioFilterFactory\` + component-chain API. This is the WORKING replacement for the CEP \`apply_audio_effect\`, which is a ZOMBIE on Premiere 26.2.2 (its QE \`addAudioEffect\` reports success but adds nothing — verified live; see docs/bugs/BLOCKED.md). Verified live: appends the effect as a real component (chain count +1).

Targets one clip by (track_index, clip_index) by default; set all_clips_on_track:true to apply to every clip on the track (e.g. DeNoise across all of A1). Use uxp_list_audio_effects for valid names. MUTATES — test on a SANDBOX first. Requires the UXP Executor panel.`,
      parameters: {
        type: "object" as const,
        properties: {
          effect_name: {
            type: "string",
            description: "Audio effect display name, e.g. 'DeNoise', 'Parametric Equalizer', 'Hard Limiter'. Must match uxp_list_audio_effects.",
          },
          track_index: {
            type: "number",
            description: "Audio track index (0-based; A1 = 0). Default 0.",
          },
          clip_index: {
            type: "number",
            description: "Clip index on the track (0-based). Default 0. Ignored when all_clips_on_track is true.",
          },
          all_clips_on_track: {
            type: "boolean",
            description: "If true, apply to every clip on the track (ignores clip_index). Default false.",
          },
        },
        required: ["effect_name"],
      },
      handler: async (args: { effect_name: string; track_index?: number; clip_index?: number; all_clips_on_track?: boolean }) => {
        const code = `
    const __effect = ${JSON.stringify(args.effect_name)};
    const __trackIndex = ${args.track_index ?? 0};
    const __clipIndex = ${args.clip_index ?? 0};
    const __all = ${args.all_clips_on_track === true ? "true" : "false"};
    const allNames = await ppro.AudioFilterFactory.getDisplayNames();
    if (allNames.indexOf(__effect) < 0) return __error("Audio effect not found: '" + __effect + "'. Use uxp_list_audio_effects to see the " + allNames.length + " available names.");
    const seq = await getSequence();
    const track = await seq.getAudioTrack(__trackIndex);
    if (!track) return __error("No audio track at index " + __trackIndex);
    const items = await track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);
    if (!items.length) return __error("Audio track " + __trackIndex + " has no clips");
    let targets;
    if (__all) targets = items;
    else { if (__clipIndex < 0 || __clipIndex >= items.length) return __error("clip_index out of range (0.." + (items.length - 1) + ")"); targets = [items[__clipIndex]]; }
    const project = await getProject();
    const results = [];
    for (const clip of targets) {
      const chain = await clip.getComponentChain();
      const before = chain.getComponentCount();
      const comp = await ppro.AudioFilterFactory.createComponentByDisplayName(__effect, clip);
      const ok = runTransaction(project, "Apply Audio Effect: " + __effect, (ca) => ca.addAction(chain.createAppendComponentAction(comp)));
      const after = (await clip.getComponentChain()).getComponentCount();
      results.push({ clip: await clip.getName(), applied: ok, before, after, added: after - before });
    }
    return __result({ effect: __effect, trackIndex: __trackIndex, clipsAffected: results.length, results });`;
        return sendUxpCommand(buildUxpScript(code), { timeoutMs: baseTimeout });
      },
    },

    uxp_list_clip_audio_effects: {
      description: `List the audio effects (components) APPLIED to a specific audio clip, with each effect's parameters (index, displayName, matchName, current value). Read-only. Uses the UXP \`ComponentChain\` API (getComponentCount / getComponentAtIndex / getParam) inside a lockedAccess read.

This is the DISCOVERY + live-probe tool for the audio-chain editors: call it first to get the effect indices/names and param names that \`uxp_remove_audio_effect\` / \`uxp_set_audio_param\` / \`uxp_reorder_audio_chain\` take. (Different from \`uxp_list_audio_effects\`, which lists the AVAILABLE effects in the factory, not the ones on a clip.) Note: low indices are usually built-in components (Volume / Channel Volume / Panner) — user-applied effects come after. Requires the UXP Executor panel.`,
      parameters: {
        type: "object" as const,
        properties: {
          track_index: { type: "number", description: "Audio track index (0-based; A1 = 0). Default 0." },
          clip_index: { type: "number", description: "Clip index on the track (0-based). Default 0." },
        },
      },
      handler: async (args: { track_index?: number; clip_index?: number }) => {
        const code = `
    const __ti = ${args.track_index ?? 0};
    const __ci = ${args.clip_index ?? 0};
    ${AUDIO_HELPERS_JS}
    const { chain, clipName } = await __resolveAudioChain(__ti, __ci);
    const project = await getProject();
    // Phase 1: collect component refs + sync params inside lockedAccess.
    const collected = [];
    project.lockedAccess(() => {
      const count = chain.getComponentCount();
      for (let i = 0; i < count; i++) {
        let comp = null, params = [], err = null;
        try { comp = chain.getComponentAtIndex(i); } catch (e) { err = "getComponentAtIndex threw: " + (e && e.message ? e.message : String(e)); }
        if (comp) { try { params = __paramInfo(comp); } catch (e) {} }
        collected.push({ index: i, comp: comp, params: params, err: err });
      }
    });
    // Phase 2: resolve names async OUTSIDE lockedAccess (getDisplayName is async).
    const effects = [];
    for (const c of collected) {
      if (c.err) { effects.push({ index: c.index, error: c.err }); continue; }
      let name = null;
      try { name = await __resolveCompName(c.comp); } catch (e) {}
      effects.push({ index: c.index, name: name, paramCount: c.params.length, params: c.params });
    }
    return __result({ trackIndex: __ti, clipIndex: __ci, clip: clipName, effectCount: effects.length, effects });`;
        return sendUxpCommand(buildUxpScript(code), { timeoutMs: baseTimeout });
      },
    },

    uxp_remove_audio_effect: {
      description: `Remove an audio effect (component) from an audio clip by INDEX or NAME (discover both via \`uxp_list_clip_audio_effects\`). Uses the UXP \`ComponentChain.createRemoveComponentAction\` API in a transaction, with a component-count read-back so a no-op surfaces as \`removed:false\` (not a fake success).

⚠️ Low indices (0/1…) are usually BUILT-IN components (Volume / Channel Volume / Panner) — removing one can break the clip's audio; the result carries \`builtInWarning:true\` when index < 2. Prefer removing by \`effect_name\` (the user-applied effect, e.g. 'DeNoise'). MUTATES — test on a SANDBOX. Requires the UXP Executor panel.`,
      parameters: {
        type: "object" as const,
        properties: {
          track_index: { type: "number", description: "Audio track index (0-based). Default 0." },
          clip_index: { type: "number", description: "Clip index on the track (0-based). Default 0." },
          effect_index: { type: "number", description: "Index of the effect in the component chain (from uxp_list_clip_audio_effects). Either this or effect_name is required." },
          effect_name: { type: "string", description: "Case-insensitive substring of the effect's name/matchName to remove (e.g. 'DeNoise'). Used if effect_index is omitted." },
        },
      },
      handler: async (args: { track_index?: number; clip_index?: number; effect_index?: number; effect_name?: string }) => {
        const code = `
    const __ti = ${args.track_index ?? 0};
    const __ci = ${args.clip_index ?? 0};
    const __idx = ${args.effect_index ?? "null"};
    const __name = ${JSON.stringify(args.effect_name ?? null)};
    if (__idx == null && __name == null) return __error("Provide effect_index or effect_name (discover via uxp_list_clip_audio_effects).");
    ${AUDIO_HELPERS_JS}
    const { chain, clipName } = await __resolveAudioChain(__ti, __ci);
    const project = await getProject();
    // Phase 1: collect component refs inside lockedAccess.
    const comps = [];
    project.lockedAccess(() => { const count = chain.getComponentCount(); for (let i = 0; i < count; i++) comps.push(chain.getComponentAtIndex(i)); });
    // Phase 2: resolve the target index — by name (async getDisplayName) or by index.
    let targetIdx = __idx, targetName = null;
    if (targetIdx == null) {
      for (let i = 0; i < comps.length; i++) {
        const nm = await __resolveCompName(comps[i]);
        if (nm && nm.toLowerCase().indexOf(String(__name).toLowerCase()) >= 0) { targetIdx = i; targetName = nm; break; }
      }
      if (targetIdx == null) return __error({ reason: "Audio effect not found by name '" + __name + "' — check uxp_list_clip_audio_effects for the resolved names.", effect_name: __name, componentCount: comps.length });
    }
    if (targetIdx < 0 || targetIdx >= comps.length) return __error({ reason: "effect_index " + targetIdx + " out of range (0.." + (comps.length - 1) + ")", componentCount: comps.length });
    if (targetName == null) { try { targetName = await __resolveCompName(comps[targetIdx]); } catch (e) {} }
    // Phase 3: mutate by index inside a fresh lockedAccess/transaction.
    let before = null, after = null, ok = false;
    project.lockedAccess(() => {
      before = chain.getComponentCount();
      const comp = chain.getComponentAtIndex(targetIdx);
      ok = project.executeTransaction((ca) => { ca.addAction(chain.createRemoveComponentAction(comp)); }, "Remove Audio Effect");
      after = chain.getComponentCount();
    });
    const removed = ok && after != null && after < before;
    return __result({ removed: removed, verified: removed, transactionOk: ok, clip: clipName, removedIndex: targetIdx, removedName: targetName, componentCountBefore: before, componentCountAfter: after, builtInWarning: targetIdx < 2 });`;
        return sendUxpCommand(buildUxpScript(code), { timeoutMs: baseTimeout });
      },
    },

    uxp_set_audio_param: {
      description: `Set a numeric parameter of an audio effect on a clip — e.g. DeNoise 'Amount', Hard Limiter 'Maximum Amplitude'. Resolves the effect (by index/name) + param (by name/index from \`uxp_list_clip_audio_effects\`), then commits via the UXP \`ComponentParam.createSetValueAction\` API in a transaction.

⚠️ NOT VERIFIABLE on stable 26.2.2 (platform limit, not a bug): ComponentParam exposes no value-read API (getValue/value all undefined), so this ALWAYS returns \`verified:false\` / \`verifiable:false\` even when the set works — the transaction commits (\`set:true\`) but the landed value can't be read back here; confirm in Premiere's Effect Controls. Numeric values only. MUTATES — SANDBOX first. Requires the UXP Executor panel.`,
      parameters: {
        type: "object" as const,
        properties: {
          track_index: { type: "number", description: "Audio track index (0-based). Default 0." },
          clip_index: { type: "number", description: "Clip index on the track (0-based). Default 0." },
          effect_index: { type: "number", description: "Effect index in the chain (from uxp_list_clip_audio_effects). Either this or effect_name." },
          effect_name: { type: "string", description: "Case-insensitive substring of the effect name (used if effect_index omitted)." },
          param_index: { type: "number", description: "Parameter index within the effect. Either this or param_name." },
          param_name: { type: "string", description: "Parameter displayName or matchName (case-insensitive exact match; used if param_index omitted)." },
          value: { type: "number", description: "The numeric value to set." },
        },
        required: ["value"],
      },
      handler: async (args: { track_index?: number; clip_index?: number; effect_index?: number; effect_name?: string; param_index?: number; param_name?: string; value: number }) => {
        const code = `
    const __ti = ${args.track_index ?? 0};
    const __ci = ${args.clip_index ?? 0};
    const __eidx = ${args.effect_index ?? "null"};
    const __ename = ${JSON.stringify(args.effect_name ?? null)};
    const __pidx = ${args.param_index ?? "null"};
    const __pname = ${JSON.stringify(args.param_name ?? null)};
    const __value = ${typeof args.value === "number" ? args.value : "null"};
    if (__value == null) return __error("value (number) is required.");
    if (__eidx == null && __ename == null) return __error("Provide effect_index or effect_name.");
    if (__pidx == null && __pname == null) return __error("Provide param_index or param_name.");
    ${AUDIO_HELPERS_JS}
    const { chain, clipName } = await __resolveAudioChain(__ti, __ci);
    const project = await getProject();
    // Phase 1: collect refs.
    const comps = [];
    project.lockedAccess(() => { const count = chain.getComponentCount(); for (let i = 0; i < count; i++) comps.push(chain.getComponentAtIndex(i)); });
    // Phase 2: resolve effect index by name (async getDisplayName) or by index.
    let eIdx = __eidx, eName = null;
    if (eIdx == null) {
      for (let i = 0; i < comps.length; i++) { const nm = await __resolveCompName(comps[i]); if (nm && nm.toLowerCase().indexOf(String(__ename).toLowerCase()) >= 0) { eIdx = i; eName = nm; break; } }
      if (eIdx == null) return __error({ reason: "Audio effect not found by name '" + __ename + "' — see uxp_list_clip_audio_effects.", effect_name: __ename });
    }
    if (eIdx < 0 || eIdx >= comps.length) return __error({ reason: "effect_index " + eIdx + " out of range (0.." + (comps.length - 1) + ")", componentCount: comps.length });
    if (eName == null) { try { eName = await __resolveCompName(comps[eIdx]); } catch (e) {} }
    // Phase 3: match the param (displayName is a SYNC read — works) + set, inside lockedAccess.
    let ok = false, pName = null, notFoundParam = false, threw = null;
    const paramNames = [];
    project.lockedAccess(() => {
      const comp = chain.getComponentAtIndex(eIdx);
      let pIdx = __pidx;
      if (pIdx == null) {
        for (let j = 0; j < 64; j++) { let p; try { p = comp.getParam(j); } catch (e) { break; } if (p == null) break; let dn = null; try { dn = p.displayName; } catch (e) {} if (dn != null) paramNames.push(dn); if (dn && String(dn).toLowerCase() === String(__pname).toLowerCase()) { pIdx = j; break; } if (dn == null) break; }
      }
      if (pIdx == null) { notFoundParam = true; return; }
      let param; try { param = comp.getParam(pIdx); } catch (e) { threw = "getParam: " + (e && e.message ? e.message : String(e)); return; }
      try { pName = param.displayName; } catch (e) {}
      try { ok = project.executeTransaction((ca) => { const kf = param.createKeyframe(__value); ca.addAction(param.createSetValueAction(kf, true)); }, "Set Audio Param"); }
      catch (e) { threw = "set transaction: " + (e && e.message ? e.message : String(e)); }
    });
    if (notFoundParam) return __error({ reason: "Parameter '" + __pname + "' not found on effect '" + eName + "'", effect: eName, availableParams: paramNames });
    if (threw) return __error({ reason: threw, effect: eName });
    // VALUE NOT VERIFIABLE on stable 26.2.2 (ComponentParam has no value-read API — platform limit, not a failure).
    return __result({ set: ok, verified: false, verifiable: false, clip: clipName, effect: eName, param: pName, requested: __value, note: "Set transaction committed (set:" + ok + "). VALUE NOT VERIFIABLE on stable 26.2.2 — ComponentParam exposes no value-read API (getValue/value/getValueAtKeyframe all undefined), so the landed value can't be confirmed here. Check Premiere's Effect Controls visually." });`;
        return sendUxpCommand(buildUxpScript(code), { timeoutMs: baseTimeout });
      },
    },

    uxp_reorder_audio_chain: {
      description: `Reorder an audio effect within a clip's component chain by moving the effect at \`from_index\` to \`to_index\` (remove + re-insert in one transaction, via UXP \`createRemoveComponentAction\` + \`createInsertComponentAction\`). Processing order matters for audio (e.g. DeNoise before EQ). Discover indices via \`uxp_list_clip_audio_effects\`. Live-verified working (the effect order actually swaps, component count held).

Returns the full chain order (\`orderAfter\`, names) + \`countHeld\` so you can confirm the move. MUTATES — SANDBOX first. Requires the UXP Executor panel.`,
      parameters: {
        type: "object" as const,
        properties: {
          track_index: { type: "number", description: "Audio track index (0-based). Default 0." },
          clip_index: { type: "number", description: "Clip index on the track (0-based). Default 0." },
          from_index: { type: "number", description: "Current index of the effect to move (from uxp_list_clip_audio_effects)." },
          to_index: { type: "number", description: "Target index to move it to." },
        },
        required: ["from_index", "to_index"],
      },
      handler: async (args: { track_index?: number; clip_index?: number; from_index: number; to_index: number }) => {
        const code = `
    const __ti = ${args.track_index ?? 0};
    const __ci = ${args.clip_index ?? 0};
    const __from = ${typeof args.from_index === "number" ? args.from_index : "null"};
    const __to = ${typeof args.to_index === "number" ? args.to_index : "null"};
    if (__from == null || __to == null) return __error("from_index and to_index are required.");
    ${AUDIO_HELPERS_JS}
    const { chain, clipName } = await __resolveAudioChain(__ti, __ci);
    const project = await getProject();
    let before = null, after = null, ok = false, bad = null, movedComp = null;
    const orderComps = [];
    project.lockedAccess(() => {
      before = chain.getComponentCount();
      if (__from < 0 || __from >= before || __to < 0 || __to >= before) { bad = "from_index/to_index out of range (0.." + (before - 1) + ")"; return; }
      const comp = chain.getComponentAtIndex(__from);
      movedComp = comp;
      ok = project.executeTransaction((ca) => {
        ca.addAction(chain.createRemoveComponentAction(comp));
        ca.addAction(chain.createInsertComponentAction(comp, __to));
      }, "Reorder Audio Chain");
      after = chain.getComponentCount();
      for (let i = 0; i < after; i++) orderComps.push(chain.getComponentAtIndex(i));
    });
    if (bad) return __error({ reason: bad, componentCount: before });
    // Resolve names async OUTSIDE lockedAccess (getDisplayName is async).
    let movedName = null; if (movedComp) { try { movedName = await __resolveCompName(movedComp); } catch (e) {} }
    const orderAfter = [];
    for (const c of orderComps) { let nm = null; try { nm = await __resolveCompName(c); } catch (e) {} orderAfter.push(nm); }
    const countHeld = (after != null && after === before);
    return __result({ reordered: ok && countHeld, transactionOk: ok, clip: clipName, movedName: movedName, fromIndex: __from, toIndex: __to, componentCountBefore: before, componentCountAfter: after, countHeld: countHeld, orderAfter: orderAfter });`;
        return sendUxpCommand(buildUxpScript(code), { timeoutMs: baseTimeout });
      },
    },

    uxp_list_video_effects: {
      description: `List the VIDEO effect matchNames available in Premiere via the UXP \`ppro.VideoFilterFactory.getMatchNames\` API. On 26.2.2 these are AE.*-prefixed (e.g. 'AE.ADBE Gaussian Blur 2', 'AE.ADBE Motion Blur') — NOT 'PR.ADBE …'. These matchNames are the values \`uxp_apply_video_effect\` accepts. Read-only.

This is the UXP twin of the CEP \`list_available_effects\` — use it when working the UXP video path so the name you pass to \`uxp_apply_video_effect\` comes from the SAME factory that will create the component (avoids a CEP-lists-it / UXP-can't-create-it mismatch). Requires the UXP Executor panel.`,
      parameters: {
        type: "object" as const,
        properties: {
          filter: {
            type: "string",
            description: "Optional case-insensitive substring to filter the matchNames (e.g. 'blur' → Gaussian Blur / Camera Blur / Directional Blur).",
          },
        },
      },
      handler: async (args: { filter?: string }) => {
        const code = `
    const __filter = ${JSON.stringify(args.filter ?? null)};
    const matchNames = await ppro.VideoFilterFactory.getMatchNames();
    let displayNames = null;
    try { if (typeof ppro.VideoFilterFactory.getDisplayNames === "function") displayNames = await ppro.VideoFilterFactory.getDisplayNames(); } catch (e) {}
    let out = matchNames;
    if (__filter) { const f = String(__filter).toLowerCase(); out = matchNames.filter(n => String(n).toLowerCase().indexOf(f) >= 0); }
    return __result({ count: out.length, total: matchNames.length, hasDisplayNames: displayNames != null, effects: out });`;
        return sendUxpCommand(buildUxpScript(code), { timeoutMs: baseTimeout });
      },
    },

    uxp_apply_video_effect: {
      description: `Apply a VIDEO effect (by matchName) to a video clip via the UXP \`ppro.VideoFilterFactory.createComponent\` + component-chain API. The UXP/future-proof counterpart of the CEP effect tools (apply_gaussian_blur, apply_effect, …): build it into the UXP path when a CEP effect zombies out on a future host. Verified pattern: appends the effect as a real component (chain count +1), with a component-count read-back so a no-op surfaces as \`applied:false\`.

Pass a matchName from \`uxp_list_video_effects\` (on 26.2.2 these are AE.*-prefixed, e.g. 'AE.ADBE Gaussian Blur 2'). Targets one clip by (track_index, clip_index); set all_clips_on_track:true to apply to every clip on the track. Live-verified on 26.2.2 (chain count +1). MUTATES — test on a SANDBOX first. Requires the UXP Executor panel.`,
      parameters: {
        type: "object" as const,
        properties: {
          effect_match_name: {
            type: "string",
            description: "Video effect matchName from uxp_list_video_effects (AE.*-prefixed on 26.2.2, e.g. 'AE.ADBE Gaussian Blur 2'). Must match the factory list exactly.",
          },
          track_index: { type: "number", description: "Video track index (0-based; V1 = 0). Default 0." },
          clip_index: { type: "number", description: "Clip index on the track (0-based). Default 0. Ignored when all_clips_on_track is true." },
          all_clips_on_track: { type: "boolean", description: "If true, apply to every clip on the track (ignores clip_index). Default false." },
          insert_index: { type: "number", description: "Position in the component chain to insert at. Default = end (append after existing effects). Low indices are built-in components (Motion/Opacity) — appending is safest." },
        },
        required: ["effect_match_name"],
      },
      handler: async (args: { effect_match_name: string; track_index?: number; clip_index?: number; all_clips_on_track?: boolean; insert_index?: number }) => {
        const code = `
    const __match = ${JSON.stringify(args.effect_match_name)};
    const __ti = ${args.track_index ?? 0};
    const __ci = ${args.clip_index ?? 0};
    const __all = ${args.all_clips_on_track === true ? "true" : "false"};
    const __insert = ${typeof args.insert_index === "number" ? args.insert_index : "null"};
    const allNames = await ppro.VideoFilterFactory.getMatchNames();
    if (allNames.indexOf(__match) < 0) return __error({ reason: "Video effect matchName not found: '" + __match + "'. Use uxp_list_video_effects (" + allNames.length + " available).", effect_match_name: __match });
    const seq = await getSequence();
    const track = await seq.getVideoTrack(__ti);
    if (!track) return __error("No video track at index " + __ti);
    const items = await track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);
    if (!items.length) return __error("Video track " + __ti + " has no clips");
    let targets;
    if (__all) targets = items;
    else { if (__ci < 0 || __ci >= items.length) return __error("clip_index out of range (0.." + (items.length - 1) + ")"); targets = [items[__ci]]; }
    const project = await getProject();
    const results = [];
    for (const clip of targets) {
      const chain = await clip.getComponentChain();
      const before = chain.getComponentCount();
      const comp = await ppro.VideoFilterFactory.createComponent(__match);
      const at = (__insert == null) ? before : __insert;
      const ok = runTransaction(project, "Apply Video Effect: " + __match, (ca) => ca.addAction(chain.createInsertComponentAction(comp, at)));
      const after = (await clip.getComponentChain()).getComponentCount();
      let clipName = null; try { clipName = await clip.getName(); } catch (e) {}
      results.push({ clip: clipName, applied: ok && (after - before === 1), transactionOk: ok, insertedAt: at, before, after, added: after - before });
    }
    return __result({ effect: __match, trackIndex: __ti, clipsAffected: results.length, results });`;
        return sendUxpCommand(buildUxpScript(code), { timeoutMs: baseTimeout });
      },
    },

    uxp_list_clip_video_effects: {
      description: `List the VIDEO effects (components) applied to a specific video clip, with each effect's parameters (index, displayName, current value, keyframeCount, timeVarying). Read-only. Uses the UXP \`ComponentChain\` + \`ComponentParam\` API (getStartValue / getKeyframeListAsTickTimes per Adobe's keyframe.ts sample).

This is the DISCOVERY tool for \`uxp_set_effect_keyframe\`: call it first to get the effect index/name and the param index/name to keyframe, plus each param's current \`keyframeCount\` (so you can confirm a keyframe landed). Note: low indices are built-in components (Motion = position/scale/rotation/anchor/opacity, Opacity) — user-applied effects come after. Requires the UXP Executor panel.`,
      parameters: {
        type: "object" as const,
        properties: {
          track_index: { type: "number", description: "Video track index (0-based; V1 = 0). Default 0." },
          clip_index: { type: "number", description: "Clip index on the track (0-based). Default 0." },
        },
      },
      handler: async (args: { track_index?: number; clip_index?: number }) => {
        const code = `
    const __ti = ${args.track_index ?? 0};
    const __ci = ${args.clip_index ?? 0};
    ${VIDEO_HELPERS_JS}
    const { chain, clipName } = await __resolveVideoChain(__ti, __ci);
    const project = await getProject();
    // Phase 1: collect component + param refs inside lockedAccess (getParam/displayName are sync).
    const collected = [];
    project.lockedAccess(() => {
      const count = chain.getComponentCount();
      for (let i = 0; i < count; i++) {
        let comp = null, paramRefs = [], err = null;
        try { comp = chain.getComponentAtIndex(i); } catch (e) { err = "getComponentAtIndex threw: " + (e && e.message ? e.message : String(e)); }
        if (comp) {
          for (let j = 0; j < 64; j++) {
            let p; try { p = comp.getParam(j); } catch (e) { break; }
            if (p == null) break;
            let dn = null; try { dn = p.displayName; } catch (e) {}
            if (dn == null) break;
            paramRefs.push({ index: j, ref: p, displayName: dn });
          }
        }
        collected.push({ index: i, comp, paramRefs, err });
      }
    });
    // Phase 2: resolve names + read param values async OUTSIDE lockedAccess.
    const effects = [];
    for (const c of collected) {
      if (c.err) { effects.push({ index: c.index, error: c.err }); continue; }
      let name = null; try { name = await __resolveCompName(c.comp); } catch (e) {}
      const params = [];
      for (const pr of c.paramRefs) {
        let info = { displayName: pr.displayName };
        try { info = await __vReadParam(pr.ref); } catch (e) {}
        params.push({ index: pr.index, displayName: info.displayName != null ? info.displayName : pr.displayName, value: info.value, keyframeCount: info.keyframeCount, timeVarying: info.timeVarying });
      }
      effects.push({ index: c.index, name: name, paramCount: params.length, params: params });
    }
    return __result({ trackIndex: __ti, clipIndex: __ci, clip: clipName, effectCount: effects.length, effects });`;
        return sendUxpCommand(buildUxpScript(code), { timeoutMs: baseTimeout });
      },
    },

    uxp_set_effect_keyframe: {
      description: `Add an animation KEYFRAME to a video effect parameter on a clip — the UXP two-phase keyframe API: \`createSetTimeVaryingAction(true)\` FIRST (enable keyframing), then \`createAddKeyframeAction\` (mirrors Adobe's official keyframe.ts). Resolves the effect (by index/name) + param (by name/index from \`uxp_list_clip_video_effects\`), sets the keyframe to \`value\` at \`time_seconds\`, with optional interpolation.

MULTI-DIMENSIONAL: \`value\` accepts a number OR an array — pass \`[x, y]\` for Motion > Position, \`[w, h]\` for non-uniform Scale, etc. \`createKeyframe\` on a 2D ComponentParam requires an array; passing a scalar to a 2D param silently writes only one component.

VERIFIABLE on stable 26.2.2 (unlike \`uxp_set_audio_param\`): video ComponentParam exposes \`getKeyframeListAsTickTimes\`, so this reads the keyframe list back and returns \`verified:true\` only when the keyframe actually landed (count grew or the target time appears). If the read isn't available it returns honest \`verified:false\` / \`verifiable:false\` with \`set:true\`. \`time_seconds\` is the keyframe position on the clip's local effect timeline (0 = clip start) — confirm placement in Effect Controls. MUTATES — SANDBOX first. Requires the UXP Executor panel.

USE THIS (not \`add_keyframe\`) for Motion > Position/Scale/Rotation on Premiere 26.x — ExtendScript Motion properties don't support per-time keyframe writes on 26.x.`,
      parameters: {
        type: "object" as const,
        properties: {
          track_index: { type: "number", description: "Video track index (0-based; V1 = 0). Default 0." },
          clip_index: { type: "number", description: "Clip index on the track (0-based). Default 0." },
          effect_index: { type: "number", description: "Effect index in the chain (from uxp_list_clip_video_effects). Either this or effect_name." },
          effect_name: { type: "string", description: "Case-insensitive substring of the effect name (used if effect_index omitted), e.g. 'Gaussian Blur' or 'Motion'." },
          param_index: { type: "number", description: "Parameter index within the effect. Either this or param_name." },
          param_name: { type: "string", description: "Parameter displayName (case-insensitive exact match; used if param_index omitted), e.g. 'Blurriness', 'Position', 'Scale', 'Opacity'." },
          time_seconds: { type: "number", description: "Keyframe position in seconds on the clip's local effect timeline (0 = clip start). Default 0." },
          value: {
            oneOf: [
              { type: "number", description: "Scalar value for 1D parameters (Opacity, Rotation, Scale, Blurriness, etc.)" },
              { type: "array", items: { type: "number" }, description: "Array value for multi-dimensional parameters: [x, y] for Position, [w, h] for non-uniform Scale, etc." },
            ],
            description: "Keyframe value — number for 1D params, [x, y] array for 2D params like Motion > Position.",
          },
          interpolation: { type: "string", description: "Optional keyframe interpolation: 'linear' | 'bezier' | 'hold' | 'ease_in' | 'ease_out' | 'auto'. Only applied if the host exposes that mode (bezier is always present). Omit for the effect's default." },
        },
        required: ["value"],
      },
      handler: async (args: { track_index?: number; clip_index?: number; effect_index?: number; effect_name?: string; param_index?: number; param_name?: string; time_seconds?: number; value: number | number[]; interpolation?: string }) => {
        const isArray = Array.isArray(args.value);
        const valueExpr = isArray
          ? `[${(args.value as number[]).join(", ")}]`
          : (typeof args.value === "number" ? String(args.value) : "null");
        const code = `
    const __ti = ${args.track_index ?? 0};
    const __ci = ${args.clip_index ?? 0};
    const __eidx = ${args.effect_index ?? "null"};
    const __ename = ${JSON.stringify(args.effect_name ?? null)};
    const __pidx = ${args.param_index ?? "null"};
    const __pname = ${JSON.stringify(args.param_name ?? null)};
    const __time = ${typeof args.time_seconds === "number" ? args.time_seconds : 0};
    const __value = ${valueExpr};
    const __interp = ${JSON.stringify(args.interpolation ?? null)};
    if (__value == null) return __error("value is required.");
    if (__eidx == null && __ename == null) return __error("Provide effect_index or effect_name.");
    if (__pidx == null && __pname == null) return __error("Provide param_index or param_name.");
    ${VIDEO_HELPERS_JS}
    const { chain, clipName } = await __resolveVideoChain(__ti, __ci);
    const project = await getProject();
    // Phase 1: collect component refs.
    const comps = [];
    project.lockedAccess(() => { const count = chain.getComponentCount(); for (let i = 0; i < count; i++) comps.push(chain.getComponentAtIndex(i)); });
    if (!comps.length) return __error("Clip has no components (no effects/intrinsics?).");
    // Phase 2: resolve effect index by name (async getDisplayName) or by index.
    let eIdx = __eidx, eName = null;
    if (eIdx == null) {
      for (let i = 0; i < comps.length; i++) { const nm = await __resolveCompName(comps[i]); if (nm && nm.toLowerCase().indexOf(String(__ename).toLowerCase()) >= 0) { eIdx = i; eName = nm; break; } }
      if (eIdx == null) return __error({ reason: "Video effect not found by name '" + __ename + "' — see uxp_list_clip_video_effects.", effect_name: __ename });
    }
    if (eIdx < 0 || eIdx >= comps.length) return __error({ reason: "effect_index " + eIdx + " out of range (0.." + (comps.length - 1) + ")", componentCount: comps.length });
    if (eName == null) { try { eName = await __resolveCompName(comps[eIdx]); } catch (e) {} }
    // Phase 3: resolve the param ref (displayName is a sync read) inside lockedAccess.
    let paramRef = null, pName = null, notFoundParam = false; const paramNames = [];
    project.lockedAccess(() => {
      const comp = chain.getComponentAtIndex(eIdx);
      let pIdx = __pidx;
      if (pIdx == null) {
        for (let j = 0; j < 64; j++) { let p; try { p = comp.getParam(j); } catch (e) { break; } if (p == null) break; let dn = null; try { dn = p.displayName; } catch (e) {} if (dn != null) paramNames.push(dn); if (dn && String(dn).toLowerCase() === String(__pname).toLowerCase()) { pIdx = j; break; } if (dn == null) break; }
      }
      if (pIdx == null) { notFoundParam = true; return; }
      try { paramRef = comp.getParam(pIdx); } catch (e) { return; }
      try { pName = paramRef.displayName; } catch (e) {}
    });
    if (notFoundParam) return __error({ reason: "Parameter '" + __pname + "' not found on effect '" + eName + "'", effect: eName, availableParams: paramNames });
    if (paramRef == null) return __error({ reason: "Could not resolve the parameter ref on effect '" + eName + "'", effect: eName });
    // Phase 4: keyframe count BEFORE (read-back baseline).
    const beforeTimes = await __kfTimes(paramRef);
    const beforeKf = beforeTimes != null ? beforeTimes.length : null;
    // Phase 5: TWO-PHASE mutate — enable time-varying, then add the keyframe, each its own transaction.
    // For 2D/3D array values: UXP __kfScalar shows getStartValue() returns {x,y} objects,
    // so createKeyframe expects {x,y} — not a raw JS array. Convert array → {x,y,z} object.
    // Also probe raw array as fallback and report which format worked.
    let tvOk = false, kfOk = false, interpOk = null, threw = null, valueFormat = "scalar";
    let resolvedValue = __value;
    if (Array.isArray(__value)) {
      if (__value.length === 2) { resolvedValue = { x: __value[0], y: __value[1] }; valueFormat = "xy-object"; }
      else if (__value.length === 3) { resolvedValue = { x: __value[0], y: __value[1], z: __value[2] }; valueFormat = "xyz-object"; }
      else { resolvedValue = __value; valueFormat = "raw-array"; }
    }
    try {
      tvOk = execute(() => [paramRef.createSetTimeVaryingAction(true)], project, "Enable Time-Varying: " + eName);
      const tt = ppro.TickTime.createWithSeconds(__time);
      // Primary attempt with resolved value ({x,y} or scalar)
      let primaryOk = false, primaryThrew = null;
      try {
        primaryOk = execute(() => { const kf = paramRef.createKeyframe(resolvedValue); try { kf.position = tt; } catch (e) {} return [paramRef.createAddKeyframeAction(kf)]; }, project, "Add Effect Keyframe: " + eName);
      } catch (ep) { primaryThrew = (ep && ep.message ? ep.message : String(ep)); }
      // If {x,y} failed and value was an array, retry with raw array as probe
      if (!primaryOk && Array.isArray(__value) && primaryThrew) {
        try {
          primaryOk = execute(() => { const kf = paramRef.createKeyframe(__value); try { kf.position = tt; } catch (e) {} return [paramRef.createAddKeyframeAction(kf)]; }, project, "Add Effect Keyframe (raw-array fallback): " + eName);
          if (primaryOk) valueFormat = "raw-array-fallback";
        } catch (ef) {}
      }
      kfOk = primaryOk;
      if (__interp) {
        const im = __interpMode(__interp);
        if (im.resolved) interpOk = execute(() => [paramRef.createSetInterpolationAtKeyframeAction(tt, im.mode)], project, "Set KF Interpolation");
        else interpOk = false;
      }
    } catch (e) { threw = (e && e.message ? e.message : String(e)); }
    if (threw) return __error({ reason: "Keyframe transaction failed: " + threw, effect: eName, param: pName });
    // Phase 6: keyframe count AFTER → verify.
    const afterTimes = await __kfTimes(paramRef);
    const afterKf = afterTimes != null ? afterTimes.length : null;
    const targetHit = (afterTimes != null) && afterTimes.some(s => typeof s === "number" && Math.abs(s - __time) < 0.01);
    const countUp = (afterKf != null && beforeKf != null && afterKf > beforeKf);
    const verifiable = (afterKf != null);
    const verified = !!(tvOk && kfOk && (countUp || targetHit));
    return __result({ set: (tvOk && kfOk), verified, verifiable, clip: clipName, effect: eName, effectIndex: eIdx, param: pName, requestedValue: __value, resolvedValueFormat: valueFormat, timeSeconds: __time, interpolation: __interp, interpolationApplied: interpOk, timeVaryingEnabled: tvOk, keyframeAdded: kfOk, keyframeCountBefore: beforeKf, keyframeCountAfter: afterKf, targetTimeFound: targetHit, note: verifiable ? "Keyframe count read back via getKeyframeListAsTickTimes. resolvedValueFormat shows how the value was passed to createKeyframe." : "Keyframe list not readable on this host — set committed (set:" + (tvOk && kfOk) + ") but not verifiable here; confirm in Effect Controls." });`;
        return sendUxpCommand(buildUxpScript(code), { timeoutMs: baseTimeout });
      },
    },

    uxp_list_markers: {
      description: `List the markers on a SEQUENCE (default = active sequence) OR a project item (bin clip / sequence) via the UXP \`ppro.Markers.getMarkers\` API. Read-only. Returns each marker's name, type, comment, colorIndex, startSeconds, durationSeconds.

The UXP-only win over the CEP marker tools: \`ppro.Markers.getMarkers\` accepts a PROJECT ITEM, so this can read markers on a clip in the Project panel (not just timeline markers). Pass \`project_item_name\` to target a bin item; omit it for the active sequence. Requires the UXP Executor panel.`,
      parameters: {
        type: "object" as const,
        properties: {
          project_item_name: {
            type: "string",
            description: "Name of a project item (bin clip or sequence) to read clip-level markers from. If omitted, reads the ACTIVE sequence's markers.",
          },
        },
      },
      handler: async (args: { project_item_name?: string }) => {
        const code = `
    const __name = ${JSON.stringify(args.project_item_name ?? null)};
    ${MARKER_HELPERS_JS}
    const { owner, target, scope } = await __resolveMarkerOwner(__name);
    let markers = [];
    try { markers = (await __awaitMaybe(owner.getMarkers())) || []; } catch (e) { return __error("getMarkers() failed: " + (e && e.message ? e.message : String(e))); }
    const out = [];
    for (let i = 0; i < markers.length; i++) { const info = await __readMarker(markers[i]); info.index = i; out.push(info); }
    return __result({ target, scope, markerCount: out.length, markers: out });`;
        return sendUxpCommand(buildUxpScript(code), { timeoutMs: baseTimeout });
      },
    },

    uxp_add_marker: {
      description: `Add a marker to a SEQUENCE (default = active sequence) OR a project item (bin clip) via the UXP \`Markers.createAddMarkerAction\` API in a transaction, with a marker-count read-back so a no-op surfaces as \`verified:false\`. The UXP-only win: it can add a marker to a PROJECT ITEM (a clip in the bin), which the CEP \`add_marker\` can't.

Marker types: 'comment' (default), 'chapter', 'weblink', 'flvcuepoint', 'segmentation' (resolved against \`ppro.Marker.MARKER_TYPE_*\`; unknown → comment, flagged via \`markerTypeKnown:false\`). \`time_seconds\` is the marker position; for a clip-item marker it's relative to the clip's source. MUTATES — SANDBOX first. Requires the UXP Executor panel.`,
      parameters: {
        type: "object" as const,
        properties: {
          project_item_name: { type: "string", description: "Name of a project item (bin clip / sequence) to add the marker to. If omitted, adds to the ACTIVE sequence." },
          name: { type: "string", description: "Marker name. Default 'Marker'." },
          marker_type: { type: "string", description: "One of: comment | chapter | weblink | flvcuepoint | segmentation. Default 'comment'." },
          time_seconds: { type: "number", description: "Marker start position in seconds. Default 0." },
          duration_seconds: { type: "number", description: "Marker duration in seconds (a span marker). Default 0 (a point marker)." },
          comment: { type: "string", description: "Marker comment text. Default empty." },
        },
      },
      handler: async (args: { project_item_name?: string; name?: string; marker_type?: string; time_seconds?: number; duration_seconds?: number; comment?: string }) => {
        const code = `
    const __name = ${JSON.stringify(args.project_item_name ?? null)};
    const __mname = ${JSON.stringify(args.name ?? "Marker")};
    const __type = ${JSON.stringify(args.marker_type ?? "comment")};
    const __time = ${typeof args.time_seconds === "number" ? args.time_seconds : 0};
    const __dur = ${typeof args.duration_seconds === "number" ? args.duration_seconds : 0};
    const __comment = ${JSON.stringify(args.comment ?? "")};
    ${MARKER_HELPERS_JS}
    const { owner, target, scope } = await __resolveMarkerOwner(__name);
    const mt = __markerType(__type);
    const before = await __markerCount(owner);
    const project = await getProject();
    const tt = ppro.TickTime.createWithSeconds(__time);
    const durTT = (__dur > 0) ? ppro.TickTime.createWithSeconds(__dur) : ppro.TickTime.TIME_ZERO;
    let ok = false, threw = null;
    try { ok = execute(() => [owner.createAddMarkerAction(__mname, mt.value, tt, durTT, __comment)], project, "Add Marker"); }
    catch (e) { threw = (e && e.message ? e.message : String(e)); }
    if (threw) return __error({ reason: "createAddMarkerAction failed: " + threw, target, markerType: mt.resolved });
    // Read-back: re-fetch the owner for a fresh count (zombie-guard D6).
    let after = null; try { after = await __markerCount((await __resolveMarkerOwner(__name)).owner); } catch (e) {}
    const verified = !!(ok && before != null && after != null && after > before);
    return __result({ added: ok, verified, transactionOk: ok, target, scope, markerType: mt.resolved, markerTypeKnown: mt.known, name: __mname, timeSeconds: __time, durationSeconds: __dur, markerCountBefore: before, markerCountAfter: after });`;
        return sendUxpCommand(buildUxpScript(code), { timeoutMs: baseTimeout });
      },
    },

    uxp_has_transcript: {
      description: `Check whether a sequence has a transcript (speech-to-text), and how many segments. Uses the UXP \`ppro.Transcript\` API — the ExtendScript transcript surface is gone on Premiere 26.x (see docs/bugs/BLOCKED.md), so this only works via the UXP Executor panel. Read-only.

Transcript is SEQUENCE-level on 26.x: the default target is the ACTIVE sequence. Pass project_item_name to target a named sequence/clip. (Media clips throw "Illegal Parameter type" — they don't carry a transcript at this level.)`,
      parameters: {
        type: "object" as const,
        properties: {
          project_item_name: {
            type: "string",
            description: "Name of the sequence (or clip) project item to check. If omitted, uses the ACTIVE sequence.",
          },
        },
      },
      handler: async (args: { project_item_name?: string }) => {
        const code = `
    const __name = ${JSON.stringify(args.project_item_name ?? null)};
    const clip = await resolveTranscriptItem(__name);
    let segs = 0, lang = null, has = false, note = null;
    try {
      const j = await ppro.Transcript.exportToJSON(clip);
      const p = JSON.parse(j);
      segs = (p.segments || []).length;
      lang = p.language;
      has = segs > 0;
    } catch (e) {
      note = "exportToJSON failed (target may be a media clip without a transcript; transcript is sequence-level on 26.x): " + (e && e.message ? e.message : String(e));
    }
    return __result({ projectItem: clip.name, hasTranscript: has, segmentCount: segs, language: lang, note });`;
        return sendUxpCommand(buildUxpScript(code), { timeoutMs: baseTimeout });
      },
    },

    uxp_export_transcript: {
      description: `Export a sequence's transcript as Adobe Transcript JSON via the UXP \`ppro.Transcript.exportToJSON\` API. Returns the JSON inline (with segmentCount), or writes it to \`output_path\` (recommended for long transcripts). Read-only.

Transcript is SEQUENCE-level on 26.x: the default target is the ACTIVE sequence. The sequence must already have a transcript (generate one in Premiere: Window > Text > Transcript). Requires the UXP Executor panel.`,
      parameters: {
        type: "object" as const,
        properties: {
          project_item_name: {
            type: "string",
            description: "Name of the sequence (or clip) project item. If omitted, uses the ACTIVE sequence.",
          },
          output_path: {
            type: "string",
            description: "Absolute path to write the transcript JSON to (e.g. /tmp/transcript.json). If omitted, the JSON is returned inline as transcriptJson.",
          },
        },
      },
      handler: async (args: { project_item_name?: string; output_path?: string }) => {
        const code = `
    const __name = ${JSON.stringify(args.project_item_name ?? null)};
    const __out = ${JSON.stringify(args.output_path ?? null)};
    const clip = await resolveTranscriptItem(__name);
    let json;
    try { json = await ppro.Transcript.exportToJSON(clip); }
    catch (e) {
      return __error("exportToJSON failed for '" + clip.name + "': " + (e && e.message ? e.message : String(e)) + ". Transcript is sequence-level on 26.x — target a sequence (default = active sequence) with a generated transcript (Window > Text > Transcript).");
    }
    let segs = null;
    try { segs = (JSON.parse(json).segments || []).length; } catch (e) {}
    if (__out) {
      const lfs = require("uxp").storage.localFileSystem;
      const slash = __out.lastIndexOf("/");
      const dir = __out.substring(0, slash);
      const fname = __out.substring(slash + 1);
      const folder = await lfs.getEntryWithUrl("file://" + dir);
      const file = await folder.createFile(fname, { overwrite: true });
      await file.write(json);
      return __result({ projectItem: clip.name, outputPath: __out, byteLength: json.length, segmentCount: segs });
    }
    return __result({ projectItem: clip.name, byteLength: json.length, segmentCount: segs, transcriptJson: json });`;
        return sendUxpCommand(buildUxpScript(code), { timeoutMs: baseTimeout });
      },
    },

    uxp_import_transcript: {
      description: `⚠️ ZOMBIE on Premiere 26.2.2 — GATED, do not rely on it. Imports Adobe Transcript JSON via the UXP \`ppro.Transcript\` API (importFromJSON + createImportTextSegmentsAction in a transaction, mirroring Adobe's own sample). Fully investigated live (v1.2.81): \`importFromJSON\` returns a valid TextSegments handle and the transaction returns \`imported:true\`, but it produces NO re-exportable transcript on a MEDIA clip (export still throws "Illegal Parameter type") AND CORRUPTS an existing transcript on a SEQUENCE (export breaks afterward). Not a format issue (export JSON matches Adobe's import schema field-for-field) and not a target issue (tested both media and sequence). Same "API present but no-op/destructive" pattern as createCaptionTrack / exportFramePNG — see docs/bugs/BLOCKED.md.

Because it commits a no-op/destructive transaction, this tool REFUSES to run unless you pass \`confirm_experimental: true\`, and only ever on a throwaway SANDBOX. The export read path (uxp_export_transcript) is verified and safe; prefer it. Requires the UXP Executor panel.`,
      parameters: {
        type: "object" as const,
        properties: {
          transcript_json: {
            type: "string",
            description: "Adobe Transcript JSON as a string. Either this or input_path is required.",
          },
          input_path: {
            type: "string",
            description: "Absolute path to a JSON file to read the transcript from (e.g. /tmp/transcript.json). Used if transcript_json is omitted.",
          },
          project_item_name: {
            type: "string",
            description: "Name of the target sequence (or clip) project item. If omitted, uses the ACTIVE sequence.",
          },
          confirm_experimental: {
            type: "boolean",
            description: "REQUIRED safety gate. Must be true to run. This tool is known to corrupt sequence transcripts on 26.2.2 — only set true on a throwaway SANDBOX sequence.",
          },
        },
      },
      handler: async (args: { transcript_json?: string; input_path?: string; project_item_name?: string; confirm_experimental?: boolean }) => {
        if (args.confirm_experimental !== true) {
          return {
            success: false,
            error: "uxp_import_transcript is gated: ZOMBIE on Premiere 26.2.2 — returns imported:true but writes no re-exportable transcript on media and corrupts an existing one on sequences (fully investigated v1.2.81; see docs/bugs/BLOCKED.md). Pass confirm_experimental:true to run anyway, and ONLY on a throwaway SANDBOX. The export path (uxp_export_transcript) is verified safe.",
          };
        }
        const code = `
    const __name = ${JSON.stringify(args.project_item_name ?? null)};
    const __json = ${JSON.stringify(args.transcript_json ?? null)};
    const __in = ${JSON.stringify(args.input_path ?? null)};
    let jsonStr = __json;
    if (!jsonStr && __in) {
      const lfs = require("uxp").storage.localFileSystem;
      const entry = await lfs.getEntryWithUrl("file://" + __in);
      jsonStr = await entry.read();
    }
    if (!jsonStr) return __error("Provide transcript_json or input_path");
    const clip = await resolveTranscriptItem(__name);
    const project = await getProject();
    const segments = ppro.Transcript.importFromJSON(jsonStr);
    const ok = runTransaction(project, "MCP Import Transcript", (ca) => {
      ca.addAction(ppro.Transcript.createImportTextSegmentsAction(segments, clip));
    });
    return __result({ projectItem: clip.name, imported: ok });`;
        return sendUxpCommand(buildUxpScript(code), { timeoutMs: baseTimeout });
      },
    },

    uxp_add_tracks: {
      description: `Add video and/or audio tracks to the active sequence via UXP transaction API.

This is the WORKING replacement for \`add_tracks\` (QE DOM path) which silently no-ops on Premiere 26.x.
Uses \`Sequence.createAddVideoTrackAction()\` and \`Sequence.createAddAudioTrackAction(channelType)\`
inside a proper UXP transaction. Verifies track count before/after to confirm the mutation.

Audio channel types:
- \`stereo\` (default) — standard stereo track
- \`mono\` — mono track
- \`51\` — 5.1 surround track
- \`adaptive\` — adaptive track

Requires the UXP Executor panel.`,
      parameters: {
        type: "object" as const,
        properties: {
          video_tracks: {
            type: "number",
            description: "Number of video tracks to add (default: 0)",
          },
          audio_tracks: {
            type: "number",
            description: "Number of audio tracks to add (default: 0)",
          },
          audio_channel_type: {
            type: "string",
            enum: ["stereo", "mono", "51", "adaptive"],
            description: "Channel type for added audio tracks (default: stereo). All added audio tracks use the same type — call twice to mix types.",
          },
        },
      },
      handler: async (args: {
        video_tracks?: number;
        audio_tracks?: number;
        audio_channel_type?: string;
      }) => {
        const v = args.video_tracks ?? 0;
        const a = args.audio_tracks ?? 0;
        const chanType = args.audio_channel_type ?? "stereo";
        const code = `
    const __v = ${v};
    const __a = ${a};
    const __chanType = ${JSON.stringify(chanType)};

    const seq = await getSequence();
    const project = await getProject();

    // Probe available create*Action methods on the sequence
    const seqMethods = [];
    for (const k in seq) { try { if (typeof seq[k] === "function") seqMethods.push(k); } catch(e) {} }
    const hasAddVideo = seqMethods.includes("createAddVideoTrackAction");
    const hasAddAudio = seqMethods.includes("createAddAudioTrackAction");

    if (!hasAddVideo && !hasAddAudio) {
      return __error({ reason: "UXP Sequence has no createAddVideoTrackAction or createAddAudioTrackAction — API not available on this Premiere build.", availableMethods: seqMethods.filter(m => m.startsWith("create")).slice(0, 30) });
    }

    // Count tracks by iterating until null (UXP has no getVideoTrackCount/getAudioTrackCount)
    const countTracks = async (getter) => {
      let n = 0;
      for (;;) {
        try { const t = await getter(n); if (!t) break; n++; } catch(e) { break; }
      }
      return n;
    };
    const vBefore = await countTracks(i => seq.getVideoTrack(i));
    const aBefore = await countTracks(i => seq.getAudioTrack(i));

    // Resolve audio channel type constant
    const CT = ppro.Constants.AudioChannelType;
    let channelTypeConst;
    if (__chanType === "mono") channelTypeConst = CT.MONO;
    else if (__chanType === "51") channelTypeConst = CT.FIVEPOINTONE;
    else if (__chanType === "adaptive") channelTypeConst = CT.ADAPTIVE;
    else channelTypeConst = CT.STEREO;

    const errors = [];

    // Add video tracks one at a time (each is a separate transaction)
    if (__v > 0 && hasAddVideo) {
      for (let i = 0; i < __v; i++) {
        const ok = runTransaction(project, "MCP Add Video Track", (ca) => {
          ca.addAction(seq.createAddVideoTrackAction());
        });
        if (!ok) errors.push("video track " + (i + 1) + ": transaction returned false");
      }
    } else if (__v > 0) {
      errors.push("createAddVideoTrackAction not available on this sequence");
    }

    // Add audio tracks one at a time
    if (__a > 0 && hasAddAudio) {
      for (let i = 0; i < __a; i++) {
        const ok = runTransaction(project, "MCP Add Audio Track", (ca) => {
          ca.addAction(seq.createAddAudioTrackAction(channelTypeConst));
        });
        if (!ok) errors.push("audio track " + (i + 1) + ": transaction returned false");
      }
    } else if (__a > 0) {
      errors.push("createAddAudioTrackAction not available on this sequence");
    }

    // Verify via count after
    const vAfter = await countTracks(i => seq.getVideoTrack(i));
    const aAfter = await countTracks(i => seq.getAudioTrack(i));
    const vAdded = vAfter - vBefore;
    const aAdded = aAfter - aBefore;

    return __result({
      verified: vAdded >= __v && aAdded >= __a && errors.length === 0,
      videoTracksAdded: vAdded,
      audioTracksAdded: aAdded,
      totalVideoTracks: vAfter,
      totalAudioTracks: aAfter,
      audioChannelType: __chanType,
      errors: errors.length > 0 ? errors : undefined,
      apiProbe: { hasAddVideo, hasAddAudio, createMethods: seqMethods.filter(m => m.startsWith("create")).slice(0, 30) }
    });`;
        return sendUxpCommand(buildUxpScript(code), { timeoutMs: 30000 });
      },
    },
  };
}
