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

// ---- License (shared with CEP: writes ~/.premiere-mcp/license.key) ----
// Same key/file as the CEP bridge and the MCP server (see src/license.ts).
// Saves the key offline; the server validates online itself on next start.
// UXP is sandboxed, so we resolve files via localFileSystem (fullAccess).
async function resolveHomeDir() {
  // Node-style os module if this UXP build exposes it…
  try {
    const os = require("os");
    if (os && typeof os.homedir === "function") {
      const h = os.homedir();
      if (h) return h;
    }
  } catch (e) {}
  // …otherwise derive home from the plugin data folder's native path.
  try {
    const data = await lfs.getDataFolder();
    const p = data && data.nativePath ? data.nativePath : "";
    let idx = p.indexOf("/Library/"); // macOS: /Users/<u>/Library/…
    if (idx > 0) return p.slice(0, idx);
    idx = p.indexOf("\\AppData\\"); // Windows: C:\Users\<u>\AppData\…
    if (idx > 0) return p.slice(0, idx);
  } catch (e) {}
  return null;
}

function fileUrl(nativePath) {
  return "file://" + String(nativePath).replace(/\\/g, "/");
}

async function getLicenseFolder(create) {
  const home = await resolveHomeDir();
  if (!home) throw new Error("could not resolve home directory");
  const homeFolder = await lfs.getEntryWithUrl(fileUrl(home));
  try {
    return await homeFolder.getEntry(".premiere-mcp");
  } catch (e) {
    if (!create) throw e;
    return await homeFolder.createFolder(".premiere-mcp");
  }
}

function maskKey(k) {
  if (!k) return "";
  return k.length <= 8 ? k : k.slice(0, 4) + "…" + k.slice(-4);
}

function setLicState(text, active) {
  const el = document.getElementById("licState");
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("active", !!active);
}

async function refreshLicenseState() {
  try {
    const dir = await getLicenseFolder(false);
    const file = await dir.getEntry("license.key");
    const key = (await file.read()).trim();
    if (key) {
      setLicState("Active · " + maskKey(key), true);
      licenseActive = true;
      setActivateBtn(true);
      const input = document.getElementById("licKey");
      if (input) { if (!input.value) input.value = key; input.disabled = true; }
      return;
    }
    setLicState("Not activated", false);
    licenseActive = false;
    setActivateBtn(false);
  } catch (e) {
    setLicState("Not activated", false);
    licenseActive = false;
    setActivateBtn(false);
  }
}

async function saveKeyFile(key) {
  const dir = await getLicenseFolder(true);
  const file = await dir.createFile("license.key", { overwrite: true });
  await file.write(key + "\n");
}

function setActivateBtn(active) {
  const btn = document.getElementById("btnActivate");
  if (!btn) return;
  if (active) {
    btn.textContent = "Deactivate License";
    btn.className = "btn btn-danger";
  } else {
    btn.textContent = "Activate License";
    btn.className = "btn btn-primary";
  }
}

let licenseActive = false;

async function activateLicense() {
  const input = document.getElementById("licKey");
  if (licenseActive) {
    try {
      const dir = await getLicenseFolder(false);
      const file = await dir.getEntry("license.key");
      await file.delete();
    } catch (e) {}
    licenseActive = false;
    setLicState("Not activated", false);
    setActivateBtn(false);
    if (input) { input.value = ""; input.disabled = false; }
    log("license deactivated", "ok");
    return;
  }
  const key = input ? input.value.trim() : "";
  if (!key) { log("enter a license key first", "err"); return; }
  try {
    await saveKeyFile(key);
    licenseActive = true;
    setActivateBtn(true);
    if (input) input.disabled = true;
    log("license key saved to ~/.premiere-mcp/license.key", "ok");
    log("reconnect the MCP client (or restart Premiere) to apply it.", "ok");
    refreshLicenseState();
  } catch (e) {
    log("could not save license key: " + (e && e.message ? e.message : e), "err");
  }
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
  timer = setInterval(poll, POLL_MS);
}

function stop() {
  running = false;
  if (timer) clearInterval(timer);
  timer = null;
  setBridge("Stopped", "wait");
  log("bridge stopped");
}

function clearLog() {
  const el = document.getElementById("log");
  if (el) el.innerHTML = "";
}

function checkHost() {
  // Plugin version from manifest
  try {
    const pluginVer = (uxp.manifest && uxp.manifest.version) ? String(uxp.manifest.version) : "1.0.3";
    const el = document.getElementById("uxpVersion");
    if (el) el.textContent = pluginVer;
  } catch (e) {
    const el = document.getElementById("uxpVersion");
    if (el) el.textContent = "1.0.3";
  }

  // Host app (Premiere)
  try {
    const appVer = (uxp.host && uxp.host.version) ? String(uxp.host.version) : "?";
    setHost("Premiere " + appVer, "ok");
  } catch (e) {
    setHost("Host unknown", "err");
  }

  // premierepro module
  try {
    require("premierepro");
    log("premierepro module: OK", "ok");
  } catch (e) {
    setHost("premierepro FAIL", "err");
    log("premierepro require FAILED: " + (e && e.message), "err");
  }
}

function init() {
  let saved = null;
  try { saved = localStorage.getItem("uxp_bridge_dir"); } catch (e) {}
  if (saved) {
    bridgeDir = saved;
    const i = document.getElementById("dir");
    if (i) { i.value = saved; i.disabled = true; }
    const btn = document.getElementById("btnSave");
    if (btn) { btn.textContent = "Stop Configuration"; btn.className = "btn btn-danger"; }
  }

  document.getElementById("btnRestart").addEventListener("click", function() {
    stop();
    setTimeout(start, 200);
  });
  document.getElementById("btnClear").addEventListener("click", clearLog);
  document.getElementById("btnActivate").addEventListener("click", activateLicense);
  let configLocked = false;
  document.getElementById("btnSave").addEventListener("click", function() {
    const btn = document.getElementById("btnSave");
    const input = document.getElementById("dir");
    if (!configLocked) {
      if (!input || !input.value.trim()) return;
      bridgeDir = input.value.trim();
      try { localStorage.setItem("uxp_bridge_dir", bridgeDir); } catch (e) {}
      log("configuration saved: " + bridgeDir, "ok");
      configLocked = true;
      if (input) input.disabled = true;
      if (btn) { btn.textContent = "Stop Configuration"; btn.className = "btn btn-danger"; }
    } else {
      configLocked = false;
      if (input) input.disabled = false;
      if (btn) { btn.textContent = "Save Configuration"; btn.className = "btn btn-primary"; }
    }
  });
  refreshLicenseState();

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
