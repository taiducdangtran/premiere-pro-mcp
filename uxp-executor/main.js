/*
 * TGLT UXP Executor — MCP bridge (the UXP counterpart of cep-plugin/main.js).
 *
 * Polls a shared temp dir for command files (cmd_<id>.jsx) written by the
 * premiere-pro-mcp Node server's UXP bridge (src/bridge/uxp-bridge.ts), runs
 * each as MODERN JS (async/await, const/let — NOT ES3) against the UXP
 * `premierepro` module, and writes the result back as res_<id>.json.
 *
 * Why this exists: Adobe is migrating Premiere scripting from ExtendScript
 * (which the CEP bridge uses, and which has lost captions/transcript/effects
 * surfaces on 26.x) to UXP. This executor gives the MCP a UXP runtime so the
 * blocked-but-now-possible tools (transcript first) work again. See
 * docs/uxp-capability-spike.md.
 *
 * Transport is intentionally identical to the CEP file-bridge so the Node side
 * is reused verbatim — only the in-app runtime differs (UXP async vs ES3 sync).
 */

const uxp = require("uxp");
const lfs = uxp.storage.localFileSystem;

const DEFAULT_DIR = "/tmp/premiere-mcp-uxp-bridge";
const POLL_MS = 200;

let bridgeDir = DEFAULT_DIR;
let running = false;
let timer = null;
let count = 0;
const processing = new Set(); // command filenames currently being awaited (UXP is async)

// ---- UI helpers ----
function log(msg, cls) {
  const el = document.getElementById("log");
  if (!el) return;
  const entry = document.createElement("div");
  entry.className = "le " + (cls || "");
  const ts = new Date().toLocaleTimeString();
  entry.textContent = "[" + ts + "] " + msg;
  el.appendChild(entry);
  el.scrollTop = el.scrollHeight;
  while (el.children.length > 120) el.removeChild(el.firstChild);
}

function setBridge(text, cls) {
  const dot = document.getElementById("bridgeDot");
  if (dot) dot.className = "dot " + (cls || "");
  const t = document.getElementById("bridgeText");
  if (t) t.textContent = text;
}

function setHost(text, cls) {
  const dot = document.getElementById("hostDot");
  if (dot) dot.className = "dot " + (cls || "");
  const t = document.getElementById("hostText");
  if (t) t.textContent = text;
}

// ---- Filesystem (shared native path via fullAccess) ----
async function getFolder() {
  // The Node side creates this dir on first command, so it may not exist yet.
  try {
    return await lfs.getEntryWithUrl("file://" + bridgeDir);
  } catch (e) {
    return null;
  }
}

async function processOne(folder, entry) {
  const name = entry.name;
  if (processing.has(name)) return;
  processing.add(name);
  const id = name.replace("cmd_", "").replace(".jsx", "");
  try {
    const script = await entry.read();
    // Delete immediately so the next poll won't re-run it.
    try { await entry.delete(); } catch (e) {}

    let resultObj;
    try {
      // eslint-disable-next-line no-eval
      const ret = eval(script); // script is an async IIFE expression → returns a Promise
      resultObj = await ret;
    } catch (e) {
      resultObj = {
        success: false,
        error: (e && e.message ? e.message : String(e)) + (e && e.stack ? "\n" + e.stack : ""),
      };
    }
    if (resultObj === undefined || resultObj === null) {
      resultObj = { success: false, error: "UXP script returned no result (use return __result(...) / return __error(...))" };
    }

    const resFile = await folder.createFile("res_" + id + ".json", { overwrite: true });
    await resFile.write(JSON.stringify(resultObj));

    count++;
    const c = document.getElementById("count");
    if (c) c.textContent = String(count);
    log("ran cmd_" + id + " → " + (resultObj.success ? "OK" : "ERR"), resultObj.success ? "ok" : "err");
  } catch (e) {
    log("failed cmd_" + id + ": " + (e && e.message ? e.message : String(e)), "err");
  } finally {
    processing.delete(name);
  }
}

async function poll() {
  if (!running) return;
  const folder = await getFolder();
  if (!folder) return; // dir not created yet (no command sent)
  let entries;
  try { entries = await folder.getEntries(); } catch (e) { return; }
  const cmds = entries
    .filter((e) => e.isFile && e.name.indexOf("cmd_") === 0 && e.name.indexOf(".jsx") > 0)
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const e of cmds) processOne(folder, e); // fire async; processing-set guards overlap
}

// ---- Controls ----
function start() {
  if (running) return;
  const input = document.getElementById("dir");
  if (input && input.value.trim()) bridgeDir = input.value.trim();
  try { localStorage.setItem("uxp_bridge_dir", bridgeDir); } catch (e) {}
  running = true;
  setBridge("Running — polling " + bridgeDir, "ok");
  log("bridge started: " + bridgeDir, "cmd");
  document.getElementById("btnStart").disabled = true;
  document.getElementById("btnStop").disabled = false;
  timer = setInterval(poll, POLL_MS);
}

function stop() {
  running = false;
  if (timer) clearInterval(timer);
  timer = null;
  setBridge("Stopped", "wait");
  log("bridge stopped");
  document.getElementById("btnStart").disabled = false;
  document.getElementById("btnStop").disabled = true;
}

function clearLog() {
  const el = document.getElementById("log");
  if (el) el.innerHTML = "";
}

function checkHost() {
  try {
    setHost("Host: " + uxp.host.name + " " + uxp.host.version, "ok");
  } catch (e) {
    setHost("UXP host unknown", "err");
  }
  try {
    require("premierepro");
    log("premierepro module: OK", "ok");
  } catch (e) {
    setHost("premierepro module FAIL — UXP scripting unavailable on this build", "err");
    log("premierepro require FAILED: " + (e && e.message), "err");
  }
}

function init() {
  let saved = null;
  try { saved = localStorage.getItem("uxp_bridge_dir"); } catch (e) {}
  if (saved) { bridgeDir = saved; const i = document.getElementById("dir"); if (i) i.value = saved; }

  document.getElementById("btnStart").addEventListener("click", start);
  document.getElementById("btnStop").addEventListener("click", stop);
  document.getElementById("btnClear").addEventListener("click", clearLog);

  checkHost();
  setBridge("Ready — click Start", "wait");
  log("UXP Executor loaded");
  // Auto-start so the bridge is live as soon as the panel opens.
  setTimeout(start, 400);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
