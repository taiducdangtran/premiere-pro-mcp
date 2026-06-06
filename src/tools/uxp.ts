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
  const comp = await ppro.VideoFilterFactory.createComponent("PR.ADBE Gamma Correction");
  const project = await getProject();
  const ok = runTransaction(project, "Add Gamma", (ca) => ca.addAction(chain.createInsertComponentAction(comp, chain.getComponentCount())));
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
  };
}
