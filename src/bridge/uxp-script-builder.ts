/*
 * UXP script builder — the UXP counterpart of script-builder.ts (which targets
 * ExtendScript/ES3). UXP runs MODERN JS (V8: async/await, const/let, classes),
 * so the wrapper is an async IIFE rather than an ES3 function.
 *
 * The wrapped code runs inside the TGLT UXP Executor panel (uxp-executor/),
 * which `eval`s this string and awaits the returned Promise. The user/tool code
 * is dropped into the try-block and MUST end with `return __result({...})` or
 * `return __error("...")`.
 *
 * Preloaded for the code body:
 *   ppro                       — require("premierepro")
 *   __result(data)/__error(msg)
 *   await getProject()         — active Project (throws if none)
 *   await getSequence()        — active Sequence (throws if none)
 *   await resolveClip(name)    — ClipProjectItem by name; else first selected
 *                                clip; else first MEDIA clip (throws if none)
 *   await findClipProjectItem(name|null)
 *   await getActiveSequenceItem() — the active sequence's ClipProjectItem (cast)
 *   await resolveTranscriptItem(name) — by name; else the active sequence's item.
 *                                Transcript is SEQUENCE-level on Premiere 26.x —
 *                                exportToJSON throws "Illegal Parameter type" on
 *                                MEDIA items, so transcript tools target sequences.
 *   runTransaction(project, label, (compoundAction) => { ... })  — lockedAccess
 *                                + executeTransaction wrapper, returns boolean
 *   execute(getActions, project, label) — adb-mcp-style array form: getActions()
 *                                runs inside the transaction and returns an
 *                                Action[]; each is added. Returns boolean. Use
 *                                when you build the action(s) lazily / in steps.
 */
export function buildUxpScript(code: string): string {
  return `(async () => {
  const ppro = require("premierepro");
  const __result = (data) => ({ success: true, data: (data === undefined ? null : data) });
  // Bug #151 (v1.2.87): accept a string OR an object { reason, ... } and surface the
  // extra fields, mirroring the CEP __error. Previously String(obj) => "[object Object]".
  const __error = (arg) => {
    if (arg && typeof arg === "object") {
      const payload = { success: false, error: String(arg.reason || arg.error || arg.message || "unknown error") };
      for (const k in arg) {
        if (Object.prototype.hasOwnProperty.call(arg, k) && k !== "reason" && k !== "error" && k !== "message") payload[k] = arg[k];
      }
      return payload;
    }
    return { success: false, error: String(arg) };
  };
  const getProject = async () => {
    const p = await ppro.Project.getActiveProject();
    if (!p) throw new Error("No active project open in Premiere Pro");
    return p;
  };
  const getSequence = async () => {
    const p = await getProject();
    const s = await p.getActiveSequence();
    if (!s) throw new Error("No active sequence");
    return s;
  };
  const findClipProjectItem = async (name) => {
    const project = await getProject();
    const root = await project.getRootItem();
    const queue = await root.getItems();
    while (queue.length) {
      const item = queue.shift();
      const clip = ppro.ClipProjectItem.cast(item);
      if (clip) {
        if (name == null) {
          let ct = null;
          try { ct = await clip.getContentType(); } catch (e) {}
          if (ct === ppro.Constants.ContentType.MEDIA) return clip;
        } else if (item.name === name) {
          return clip;
        }
      } else {
        const folder = ppro.FolderItem.cast(item);
        if (folder) {
          const sub = await folder.getItems();
          for (const s of sub) queue.push(s);
        }
      }
    }
    return null;
  };
  const resolveClip = async (name) => {
    if (name != null) {
      const c = await findClipProjectItem(name);
      if (!c) throw new Error("Project item not found (or not a clip): " + name);
      return c;
    }
    try {
      const project = await getProject();
      const sel = await ppro.ProjectUtils.getSelection(project);
      const items = await sel.getItems();
      for (const it of items) { const c = ppro.ClipProjectItem.cast(it); if (c) return c; }
    } catch (e) {}
    const c = await findClipProjectItem(null);
    if (!c) throw new Error("No clip project item found in the project");
    return c;
  };
  const getActiveSequenceItem = async () => {
    const seq = await getSequence();
    const pi = await seq.getProjectItem();
    const c = ppro.ClipProjectItem.cast(pi);
    if (!c) throw new Error("Active sequence '" + seq.name + "' has no castable project item");
    return c;
  };
  const resolveTranscriptItem = async (name) => {
    // Transcript is SEQUENCE-level on Premiere 26.x — exportToJSON throws on MEDIA
    // items. Default to the active sequence; allow targeting a named item.
    if (name != null) {
      const c = await findClipProjectItem(name);
      if (!c) throw new Error("Project item not found: " + name);
      return c;
    }
    return await getActiveSequenceItem();
  };
  const runTransaction = (project, label, build) => {
    let ok = false;
    project.lockedAccess(() => {
      ok = project.executeTransaction((compoundAction) => { build(compoundAction); }, label);
    });
    return ok;
  };
  // WS-1 (v1.2.88): adb-mcp-style execute(getActions, project, label) — the
  // ARRAY-returning sibling of runTransaction (mirrors adb-mcp utils.js:166).
  // getActions() runs INSIDE the transaction and returns an array of pre-built
  // actions, each added to one compound transaction. Used by the two-phase
  // effect-keyframe tool (it runs createSetTimeVaryingAction + createAddKeyframeAction
  // as SEPARATE transactions) and the marker tools. Returns boolean.
  const execute = (getActions, project, label) => {
    let ok = false;
    project.lockedAccess(() => {
      ok = project.executeTransaction((compoundAction) => {
        const actions = getActions() || [];
        for (const a of actions) compoundAction.addAction(a);
      }, label || "MCP Transaction");
    });
    return ok;
  };
  // WS-0 A4 (v1.2.83): UXP twin of the ES3 __verifyMutation zombie-guard (D6).
  // UXP transactions report ok:true even when the action no-ops (the transcript-
  // import zombie is the canonical case). Snapshot a signal before, read it after,
  // and assert the predicate so a no-op surfaces as verified:false. Never throws.
  const __verifyMutation = (before, after, predicate) => {
    let ok = false;
    try { ok = !!predicate(before, after); } catch (e) { ok = false; }
    const delta = (typeof before === "number" && typeof after === "number") ? after - before : null;
    return { verified: ok, before, after, delta };
  };
  try {
${code}
  } catch (e) {
    return { success: false, error: (e && e.message ? e.message : String(e)) + (e && e.stack ? "\\n" + e.stack : "") };
  }
})()`;
}
