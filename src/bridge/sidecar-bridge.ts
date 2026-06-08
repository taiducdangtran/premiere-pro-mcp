/*
 * Sidecar bridge — HTTP client + lifecycle manager for the WS-2 Engine Sidecar
 * (sidecar/, a local FastAPI service). This is Layer 2 of the Hybrid Plugin: the
 * sidecar computes things Premiere's API can't (waveform/silence, later
 * transcription) OUTSIDE Premiere, and the MCP tool writes the RESULT back via
 * already-verified tools. The sidecar never touches the timeline.
 *
 * Responsibilities:
 *   - ensureSidecar(): find a running sidecar (via /tmp/premiere-mcp-sidecar/
 *     sidecar.json + /health), else spawn one from sidecar/.venv/bin/python3 and
 *     wait until /health is ready. Caches the child and kills it on process exit.
 *   - runJob(): POST /jobs, poll /jobs/<id> until terminal, return the result.
 *
 * Fixed state dir (NOT os.tmpdir-derived — Claude Code overrides $TMPDIR, which
 * would desync this from the Python side that writes sidecar.json).
 */
import { spawn, ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ASSET_ROOT } from "../runtime-paths.js";

const STATE_DIR = "/tmp/premiere-mcp-sidecar";
const SIDECAR_JSON = join(STATE_DIR, "sidecar.json");

// sidecar/ ships under ASSET_ROOT — package root in dev/npm, beside the
// executable in a compiled binary. See src/runtime-paths.ts.
const SIDECAR_DIR = join(ASSET_ROOT, "sidecar");
const APP_PY = join(SIDECAR_DIR, "app.py");
// A PyInstaller-frozen sidecar shipped beside the binary needs no Python on the
// target machine. Preferred over the dev venv when present (the packaged build
// ships this instead of app.py). See scripts/build-sidecar-macos.sh.
const FROZEN_BIN = join(
  SIDECAR_DIR,
  process.platform === "win32" ? "premiere-sidecar.exe" : "premiere-sidecar",
);

export interface SidecarInfo {
  port: number;
  pid?: number;
  version?: string;
}

export interface EnsureResult {
  ok: boolean;
  port?: number;
  spawned?: boolean;
  version?: string;
  error?: string;
}

interface JobResult {
  job_id: string;
  status: "queued" | "running" | "done" | "error";
  result: Record<string, unknown> | null;
  error: string | null;
}

let child: ChildProcess | null = null;
let exitHandlersInstalled = false;
let lastStderr = "";
let childExited = false;
let childExitCode: number | null = null;

const PORT_LO = 5679;
const PORT_HI = 5689;

function pythonBin(): string | null {
  const candidates = [
    join(SIDECAR_DIR, ".venv", "bin", "python3"),
    join(SIDECAR_DIR, ".venv", "bin", "python"),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null; // caller falls back to system python3 (with a setup hint)
}

/**
 * Decide how to launch the sidecar: a bundled frozen binary if present (no
 * Python needed — the packaged distribution), otherwise the dev venv python
 * running app.py. Returns the command + args, or an actionable error.
 */
function sidecarLauncher(): { cmd: string; args: string[] } | { error: string } {
  if (existsSync(FROZEN_BIN)) {
    return { cmd: FROZEN_BIN, args: [] };
  }
  if (!existsSync(APP_PY)) {
    return {
      error: `sidecar not found: no frozen binary at ${FROZEN_BIN} and no app.py at ${APP_PY}. Is the sidecar present beside the executable?`,
    };
  }
  const py = pythonBin();
  if (!py) {
    return {
      error: `sidecar virtualenv not found (${join(SIDECAR_DIR, ".venv")}). One-time setup: cd sidecar && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt (see sidecar/README.md). ffmpeg also required: brew install ffmpeg.`,
    };
  }
  return { cmd: py, args: [APP_PY] };
}

async function fetchJson(url: string, opts: RequestInit & { timeoutMs?: number } = {}): Promise<unknown> {
  const { timeoutMs = 5000, ...rest } = opts;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...rest, signal: ctrl.signal });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status}: ${body.slice(0, 200)}`);
    }
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

function readSidecarJson(): SidecarInfo | null {
  if (!existsSync(SIDECAR_JSON)) return null;
  try {
    const j = JSON.parse(readFileSync(SIDECAR_JSON, "utf-8")) as SidecarInfo;
    if (typeof j.port === "number") return j;
  } catch {
    /* stale/partial file */
  }
  return null;
}

async function probeHealth(port: number, timeoutMs = 1500): Promise<Record<string, unknown> | null> {
  try {
    return (await fetchJson(`http://127.0.0.1:${port}/health`, { timeoutMs })) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Probe the whole discovery range CONCURRENTLY for a live sidecar. Used only when
 * sidecar.json exists-but-is-dead (a stale/orphan situation) so we reuse a live
 * orphan instead of spawning a duplicate. Concurrent + short timeout → ~0.5s.
 */
async function scanRangeForHealth(): Promise<SidecarInfo | null> {
  const ports: number[] = [];
  for (let p = PORT_LO; p <= PORT_HI; p++) ports.push(p);
  const results = await Promise.all(
    ports.map(async (port) => {
      const h = await probeHealth(port, 500);
      return h ? { port, version: typeof h.version === "string" ? h.version : undefined } : null;
    }),
  );
  for (const r of results) if (r) return r;
  return null;
}

function installExitHandlers(): void {
  if (exitHandlersInstalled) return;
  exitHandlersInstalled = true;
  const kill = () => {
    if (child && !child.killed) {
      try { child.kill("SIGTERM"); } catch { /* ignore */ }
    }
  };
  process.on("exit", kill);
  process.on("SIGINT", () => { kill(); process.exit(130); });
  process.on("SIGTERM", () => { kill(); process.exit(143); });
}

/**
 * Ensure a sidecar is reachable. Reuses an externally-running one if /health is
 * green; otherwise spawns sidecar/app.py and waits up to ~20s for readiness.
 */
export async function ensureSidecar(): Promise<EnsureResult> {
  // 1) Reuse a running sidecar (this process's child, or one started elsewhere).
  const existing = readSidecarJson();
  if (existing) {
    const h = await probeHealth(existing.port);
    if (h) return { ok: true, port: existing.port, spawned: false, version: existing.version };
    // File existed but its recorded port is dead → a stale/orphan situation is
    // plausible. Quick parallel scan of the discovery range before spawning a
    // duplicate (skipped on a truly cold start where no file exists at all).
    const scanned = await scanRangeForHealth();
    if (scanned) return { ok: true, port: scanned.port, spawned: false, version: scanned.version };
  }
  if (child && !child.killed) {
    // We spawned one but sidecar.json may be momentarily absent — re-poll briefly.
    const info = await waitForReady(15000);
    if (info.ok) return info;
  }

  // 2) Spawn — frozen binary if packaged, else dev venv python on app.py.
  const launcher = sidecarLauncher();
  if ("error" in launcher) {
    return { ok: false, error: launcher.error };
  }

  try {
    lastStderr = "";
    childExited = false;
    childExitCode = null;
    child = spawn(launcher.cmd, launcher.args, {
      cwd: SIDECAR_DIR,
      // Capture stderr so a Python crash (missing dep, ImportError, busy ports)
      // is surfaced to the operator instead of vanishing into a 20s opaque timeout.
      stdio: ["ignore", "ignore", "pipe"],
      detached: false,
      env: { ...process.env },
    });
  } catch (e) {
    return { ok: false, error: `failed to spawn sidecar: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (child.stderr) {
    child.stderr.on("data", (chunk: Buffer) => {
      lastStderr = (lastStderr + chunk.toString()).slice(-4096); // keep last ~4KB
    });
  }
  child.on("exit", (code) => { childExited = true; childExitCode = code; child = null; });
  installExitHandlers();

  return waitForReady(20000);
}

async function waitForReady(timeoutMs: number): Promise<EnsureResult> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const info = readSidecarJson();
    if (info) {
      const h = await probeHealth(info.port);
      if (h) return { ok: true, port: info.port, spawned: true, version: info.version };
    }
    // Fail FAST if the spawned process already died — surface its stderr instead
    // of burning the whole timeout on a crash.
    if (childExited) {
      return {
        ok: false,
        error: `sidecar process exited (code ${childExitCode}) before becoming ready.${lastStderr ? ` Last stderr:\n${lastStderr.trim()}` : " No stderr captured."} Setup: cd sidecar && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt (see sidecar/README.md).`,
      };
    }
    await sleep(250);
  }
  return {
    ok: false,
    error: `sidecar did not become ready within ${timeoutMs}ms (no /health on the discovered port).${lastStderr ? ` Last stderr:\n${lastStderr.trim()}` : ""} Check it runs standalone: cd sidecar && .venv/bin/python app.py`,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export interface SidecarProbe {
  alive: boolean;
  port?: number;
  version?: string;
  stateFile: string;
  note?: string;
  error?: string;
}

/**
 * Liveness probe for the sidecar WITHOUT spawning one (for bridge_status). Returns
 * alive:false (not running) when there's no state file — the sidecar is spawned on
 * demand by remove_silence_local, so "not running" is normal, not an error.
 */
export async function probeSidecar(): Promise<SidecarProbe> {
  const info = readSidecarJson();
  if (info) {
    const h = await probeHealth(info.port, 1500);
    if (h) return { alive: true, port: info.port, version: typeof h.version === "string" ? h.version : info.version, stateFile: SIDECAR_JSON };
    const scanned = await scanRangeForHealth();
    if (scanned) return { alive: true, port: scanned.port, version: scanned.version, stateFile: SIDECAR_JSON };
    return { alive: false, stateFile: SIDECAR_JSON, error: `sidecar.json points at port ${info.port} but /health did not respond, and no live sidecar found on ${PORT_LO}-${PORT_HI}.` };
  }
  return { alive: false, stateFile: SIDECAR_JSON, note: "not running — the sidecar is spawned on demand by remove_silence_local." };
}

export interface RunJobOptions {
  pollIntervalMs?: number;
  timeoutMs?: number;
}

/**
 * Submit a job and poll until terminal. Returns the engine result object on
 * success, or throws with the sidecar's error. Caller is responsible for
 * ensureSidecar() having succeeded (port is required).
 */
export async function runJob(
  port: number,
  engine: string,
  params: Record<string, unknown>,
  opts: RunJobOptions = {},
): Promise<Record<string, unknown>> {
  const pollIntervalMs = opts.pollIntervalMs ?? 250;
  const timeoutMs = opts.timeoutMs ?? 120000;

  const submitted = (await fetchJson(`http://127.0.0.1:${port}/jobs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ engine, params }),
    timeoutMs: 10000,
  })) as { job_id: string; status: string };

  const start = Date.now();
  let consecutiveErrors = 0;
  while (Date.now() - start < timeoutMs) {
    let job: JobResult;
    try {
      job = (await fetchJson(`http://127.0.0.1:${port}/jobs/${submitted.job_id}`, { timeoutMs: 10000 })) as JobResult;
      consecutiveErrors = 0;
    } catch (e) {
      // Tolerate transient poll failures (busy sidecar, dropped connection) — the
      // job itself is fine and will be readable on a later poll. Abort only after
      // several consecutive failures.
      if (++consecutiveErrors >= 5) {
        throw new Error(`sidecar ${engine} job polling failed ${consecutiveErrors}x consecutively: ${e instanceof Error ? e.message : String(e)}`);
      }
      await sleep(pollIntervalMs);
      continue;
    }
    if (job.status === "done") {
      if (!job.result) throw new Error("sidecar job done but returned no result");
      return job.result;
    }
    if (job.status === "error") {
      throw new Error(`sidecar ${engine} job failed: ${job.error ?? "unknown error"}`);
    }
    await sleep(pollIntervalMs);
  }
  throw new Error(`sidecar ${engine} job timed out after ${timeoutMs}ms`);
}
