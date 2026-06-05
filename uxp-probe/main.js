/*
 * TGLT UXP Capability Probe — discovers whether Premiere's MODERN (UXP) scripting API
 * exposes the surfaces the legacy ExtendScript/QE API lost on 26.2.2 (see
 * docs/bugs/BLOCKED.md). It does NOT assume method names — it walks the reachable API
 * graph (bounded depth) and buckets every member name by feature keyword, then writes a
 * JSON report. Run it, read the report, decide whether a UXP migration unblocks anything.
 */

// Feature buckets — the lost ExtendScript surfaces we want to know UXP's status on.
const BUCKETS = {
  caption_transcript: /caption|subtitle|transcri|speechtotext|stt/i,
  mask_bezier:        /\bmask|bezier|maskpath|maskshape/i,
  multicam:           /multicam|multi[_-]?cam/i,
  time_remap:         /timeremap|time[_-]?remap|retime|speedramp|remap/i,
  audio_mixer:        /mixer|submix|\bpan\b|trackvolume|sendvolume|ducking|loudness|essentialsound|lufs/i,
  tracking_face:      /\btrack(er|ing)?\b|mocha|\bface\b|detect/i,
};

const seen = new Set();
const found = []; // { path, type }

function safeNames(obj) {
  const names = new Set();
  try { Object.getOwnPropertyNames(obj).forEach((n) => names.add(n)); } catch (e) {}
  try { for (const k in obj) names.add(k); } catch (e) {}
  try {
    const proto = Object.getPrototypeOf(obj);
    if (proto && proto !== Object.prototype) Object.getOwnPropertyNames(proto).forEach((n) => names.add(n));
  } catch (e) {}
  return [...names].filter((n) => n && n !== "constructor" && !n.startsWith("__"));
}

// Bounded recursive walk: record every member name + try to descend into plain
// objects/classes (NOT into functions we'd have to call, NOT past depth).
function walk(obj, path, depth) {
  if (obj == null || depth < 0) return;
  let id;
  try { id = path; } catch (e) { return; }
  if (seen.has(id)) return;
  seen.add(id);
  const names = safeNames(obj);
  for (const name of names) {
    let val, type = "?";
    try { val = obj[name]; type = typeof val; } catch (e) { type = "throws"; }
    const childPath = path + "." + name;
    found.push({ path: childPath, type });
    // Descend into namespaces / class statics (objects + functions-as-classes), depth-limited.
    if (depth > 0 && (type === "object" || type === "function")) {
      // skip obvious leaves to keep it bounded
      if (type === "function" && name[0] === name[0].toLowerCase()) continue; // instance method, don't descend
      try { walk(val, childPath, depth - 1); } catch (e) {}
    }
  }
}

function bucketize() {
  const out = {};
  for (const key of Object.keys(BUCKETS)) out[key] = [];
  for (const item of found) {
    const leaf = item.path.split(".").pop();
    for (const key of Object.keys(BUCKETS)) {
      if (BUCKETS[key].test(leaf)) out[key].push(item.path + " (" + item.type + ")");
    }
  }
  return out;
}

async function runProbe() {
  const out = document.getElementById("out");
  out.textContent = "Running…";
  const report = { startedAt: new Date().toISOString(), host: {}, modules: {}, buckets: {}, topLevel: [], notes: [] };

  // 1. uxp + premierepro module availability
  let uxp = null, ppro = null;
  try { uxp = require("uxp"); report.modules.uxp = true; } catch (e) { report.modules.uxp = "FAIL: " + e.message; }
  try { ppro = require("premierepro"); report.modules.premierepro = true; }
  catch (e) { report.modules.premierepro = "FAIL: " + e.message; report.notes.push("premierepro module not requireable — this Premiere build has no UXP scripting API, or the host id/minVersion is wrong."); }

  try { if (uxp && uxp.host) report.host = { name: uxp.host.name, version: uxp.host.version, uxpVersion: uxp.versions && uxp.versions.uxp }; } catch (e) {}

  // 2. walk the premierepro module surface
  if (ppro) {
    report.topLevel = safeNames(ppro).sort();
    walk(ppro, "ppro", 2);

    // 3. try to reach a live project + active sequence (API shape unknown → defensive)
    const tryAsync = async (label, fn) => { try { const v = await fn(); report.notes.push(label + ": OK"); return v; } catch (e) { report.notes.push(label + ": " + e.message); return null; } };
    let project = null, seq = null;
    // common candidate entry points across UXP API revisions
    project = await tryAsync("Project.getActiveProject()", async () => ppro.Project.getActiveProject());
    if (!project) project = await tryAsync("app.getActiveProject()", async () => ppro.app && ppro.app.getActiveProject());
    if (project) { walk(project, "project", 1); try { seq = await (project.getActiveSequence ? project.getActiveSequence() : null); } catch (e) {} }
    if (!seq) seq = await tryAsync("Project.getActiveSequence()", async () => ppro.Project.getActiveSequence && ppro.Project.getActiveSequence());
    if (seq) walk(seq, "sequence", 1);
  }

  // 4. bucket by feature
  report.buckets = bucketize();
  report.totalMembersDiscovered = found.length;

  // 5. write report to the plugin data folder
  let savedPath = "(not written)";
  try {
    const fs = require("uxp").storage.localFileSystem;
    const folder = await fs.getDataFolder();
    const file = await folder.createFile("uxp-probe-report.json", { overwrite: true });
    await file.write(JSON.stringify(report, null, 2));
    savedPath = file.nativePath || file.name;
  } catch (e) { savedPath = "write FAILED: " + e.message; }

  // 6. render a summary in the panel
  const lines = [];
  lines.push("premierepro module: " + report.modules.premierepro);
  lines.push("uxp module: " + report.modules.uxp);
  if (report.host.version) lines.push("host: " + report.host.name + " " + report.host.version);
  lines.push("members discovered: " + report.totalMembersDiscovered);
  lines.push("");
  lines.push("=== lost-feature surfaces ===");
  for (const key of Object.keys(BUCKETS)) {
    const hits = report.buckets[key];
    lines.push((hits.length ? "✓ " : "✗ ") + key + ": " + hits.length + " match(es)");
    hits.slice(0, 8).forEach((h) => lines.push("    " + h));
  }
  lines.push("");
  lines.push("report: " + savedPath);
  out.textContent = lines.join("\n");
}

document.getElementById("run").addEventListener("click", () => {
  runProbe().catch((e) => { document.getElementById("out").textContent = "Probe crashed: " + (e && e.message) + "\n" + (e && e.stack); });
});
