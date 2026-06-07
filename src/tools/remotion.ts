import { BridgeOptions } from "../bridge/file-bridge.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, mkdirSync, statSync, writeFileSync, unlinkSync } from "node:fs";
import { join, isAbsolute, dirname } from "node:path";

/**
 * Remotion tools — WS-5, Hybrid layer 4 (Headless render). These render a
 * Remotion composition (React → headless Chromium → ffmpeg) into a video file
 * WITHOUT opening Premiere. For templated / data-driven / batch graphics
 * (lower-thirds, end-cards, product cards) where a real editor is wasteful.
 *
 * Architecture: the MCP tool (in-repo) shells out to the Remotion project's own
 * CLI (`node_modules/.bin/remotion`), in the project's cwd. The Remotion project
 * itself lives OUTSIDE this repo (default the user's "AI Studio/Remotion"); we
 * only EXECUTE it (read-only) and write the output file. Remotion bundles its own
 * ffmpeg, so the system ffmpeg's missing libass is irrelevant here.
 */

const execFileP = promisify(execFile);

// Default Remotion project (overridable per-call or via $REMOTION_PROJECT_DIR).
const DEFAULT_PROJECT_DIR = "/Volumes/Hi/AI Studio/Remotion";
// Remotion writes large temp frame files; pin TMPDIR to a stable local dir
// (Claude Code overrides $TMPDIR; an external-volume TMPDIR is also risky).
const RENDER_TMPDIR = "/tmp/remotion-cache";

interface ResolvedProject {
  ok: true;
  projectDir: string;
  bin: string;
  binArgs: string[]; // leading args before the subcommand (e.g. ["remotion"] for npx)
  entry: string;
}
type ProjectOutcome = ResolvedProject | { ok: false; error: string };

function resolveProject(projectDirArg: string | undefined, entryArg: string | undefined): ProjectOutcome {
  const projectDir = projectDirArg || process.env.REMOTION_PROJECT_DIR || DEFAULT_PROJECT_DIR;
  if (!existsSync(projectDir)) {
    return { ok: false, error: `Remotion project not found at "${projectDir}" — is the volume mounted? Pass project_dir to point elsewhere (or set $REMOTION_PROJECT_DIR).` };
  }
  try {
    if (!statSync(projectDir).isDirectory()) return { ok: false, error: `project_dir is not a directory: "${projectDir}"` };
  } catch (e) {
    return { ok: false, error: `cannot stat project_dir "${projectDir}": ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!existsSync(join(projectDir, "package.json"))) {
    return { ok: false, error: `"${projectDir}" has no package.json — not a Remotion project root.` };
  }
  // Prefer the project's local Remotion binary (deterministic, no npx network/version resolution).
  const localBin = join(projectDir, "node_modules", ".bin", "remotion");
  let bin: string;
  let binArgs: string[];
  if (existsSync(localBin)) {
    bin = localBin;
    binArgs = [];
  } else {
    bin = "npx";
    binArgs = ["remotion"];
  }
  // Entry point: caller override, else the conventional src/index.ts (then index.tsx).
  let entry = entryArg || "";
  if (!entry) {
    for (const cand of ["src/index.ts", "src/index.tsx", "src/Root.tsx", "remotion/index.ts"]) {
      if (existsSync(join(projectDir, cand))) { entry = cand; break; }
    }
    if (!entry) entry = "src/index.ts"; // let Remotion error clearly if absent
  }
  return { ok: true, projectDir, bin, binArgs, entry };
}

function tailLines(s: string | undefined, n: number): string {
  return (s || "").trim().split("\n").slice(-n).join(" | ");
}

async function probeDuration(outputPath: string): Promise<number | null> {
  for (const ff of ["/opt/homebrew/bin/ffprobe", "/usr/local/bin/ffprobe", "/usr/bin/ffprobe", "ffprobe"]) {
    try {
      const { stdout } = await execFileP(ff, ["-v", "error", "-show_entries", "format=duration", "-of", "default=nk=1:nw=1", outputPath], { timeout: 30000 });
      const v = parseFloat((stdout || "").trim());
      return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null;
    } catch { /* try next candidate */ }
  }
  return null;
}

export function getRemotionTools(_bridgeOptions: BridgeOptions) {
  return {
    list_remotion_compositions: {
      description:
        "List the compositions in a Remotion project (WS-5, headless — does NOT open Premiere): runs the project's `remotion compositions` and returns each composition's id, dimensions, fps, and durationInFrames. Use this to discover valid `composition_id` values (and their sizes) before `render_templated_clip`. Defaults to the user's Remotion project (`/Volumes/Hi/AI Studio/Remotion`); pass `project_dir` to point elsewhere. Bundles + launches headless Chrome, so first call may be slow (one-time Chrome download).",
      parameters: {
        type: "object" as const,
        properties: {
          project_dir: { type: "string", description: "Remotion project root (default the user's AI Studio/Remotion, or $REMOTION_PROJECT_DIR)." },
          entry: { type: "string", description: "Entry point relative to project_dir (default auto: src/index.ts)." },
          timeout_ms: { type: "number", description: "Max time to wait (default 300000 = 5 min; first run downloads Chrome)." },
        },
      },
      handler: async (args: { project_dir?: string; entry?: string; timeout_ms?: number }) => {
        const proj = resolveProject(args.project_dir, args.entry);
        if (!proj.ok) return { success: false, error: proj.error };
        mkdirSync(RENDER_TMPDIR, { recursive: true });
        const cmdArgs = [...proj.binArgs, "compositions", proj.entry, "--quiet"];
        try {
          const { stdout } = await execFileP(proj.bin, cmdArgs, {
            cwd: proj.projectDir, env: { ...process.env, TMPDIR: RENDER_TMPDIR, CI: "1" },
            timeout: args.timeout_ms ?? 300000, maxBuffer: 10 * 1024 * 1024,
          });
          // `remotion compositions --quiet` prints one composition id per line.
          const ids = (stdout || "").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("("));
          return {
            success: true,
            data: {
              projectDir: proj.projectDir, entry: proj.entry, count: ids.length, compositions: ids,
              note: `${ids.length} composition(s) in ${proj.projectDir}. Render one with render_templated_clip(composition_id, output_path). Headless — Premiere not opened.`,
            },
          };
        } catch (e) {
          const err = e as { stderr?: string; stdout?: string; killed?: boolean; message?: string };
          if (err.killed) return { success: false, error: `remotion compositions timed out (>${args.timeout_ms ?? 300000}ms).` };
          return { success: false, error: `remotion compositions failed: ${tailLines(err.stderr || err.stdout || err.message, 6)}` };
        }
      },
    },

    render_templated_clip: {
      description:
        "Headless render (WS-5, Hybrid layer 4 — does NOT open Premiere): render a Remotion composition (React → headless Chromium → ffmpeg) to a video file, optionally injecting data via input props. For templated / data-driven / batch graphics (lower-thirds, end-cards, product cards, animated screens) where opening Premiere per variant is wasteful. " +
        "Shells out to the Remotion project's own CLI; the project lives OUTSIDE this repo (default `/Volumes/Hi/AI Studio/Remotion`, overridable via `project_dir` / $REMOTION_PROJECT_DIR). Remotion bundles its own ffmpeg (the system ffmpeg's missing libass is irrelevant). Read-only w.r.t. the project (writes only the output file). " +
        "DATA-DRIVEN: pass `props` (a JSON object) to vary text/values per render — BUT only takes effect if the composition reads its inputProps. List IDs first with list_remotion_compositions. First call may download headless Chrome (one-time).",
      parameters: {
        type: "object" as const,
        properties: {
          composition_id: { type: "string", description: "The Remotion composition id to render (from list_remotion_compositions, e.g. 'FujiSmartOvenScreen')." },
          output_path: { type: "string", description: "Absolute output file path (e.g. /tmp/clip.mp4). Codec inferred from extension unless `codec` is set." },
          project_dir: { type: "string", description: "Remotion project root (default the user's AI Studio/Remotion, or $REMOTION_PROJECT_DIR)." },
          entry: { type: "string", description: "Entry point relative to project_dir (default auto: src/index.ts)." },
          props: { type: "object", description: "Input props JSON injected into the composition (--props). Only affects output if the composition reads inputProps." },
          frames: { type: "string", description: "Frame range to render, e.g. '0-90' or '30' (--frames). Omit to render the full duration." },
          codec: { type: "string", description: "Output codec, e.g. 'h264' (default), 'h265', 'vp8', 'vp9', 'prores', 'gif' (--codec)." },
          concurrency: { type: "number", description: "Parallel rendering threads (--concurrency). Default lets Remotion decide." },
          scale: { type: "number", description: "Render scale multiplier (--scale, e.g. 0.5 for half-res preview)." },
          timeout_ms: { type: "number", description: "Max render time (default 600000 = 10 min; first run also downloads Chrome)." },
        },
        required: ["composition_id", "output_path"],
      },
      handler: async (args: { composition_id: string; output_path: string; project_dir?: string; entry?: string; props?: Record<string, unknown>; frames?: string; codec?: string; concurrency?: number; scale?: number; timeout_ms?: number }) => {
        if (!args.composition_id) return { success: false, error: "composition_id is required (get it from list_remotion_compositions)." };
        if (!args.output_path) return { success: false, error: "output_path is required (absolute path, e.g. /tmp/clip.mp4)." };
        if (!isAbsolute(args.output_path)) return { success: false, error: `output_path must be absolute: "${args.output_path}"` };

        const proj = resolveProject(args.project_dir, args.entry);
        if (!proj.ok) return { success: false, error: proj.error };

        // Ensure output + temp dirs exist.
        try { mkdirSync(dirname(args.output_path), { recursive: true }); } catch (e) { return { success: false, error: `cannot create output dir: ${e instanceof Error ? e.message : String(e)}` }; }
        mkdirSync(RENDER_TMPDIR, { recursive: true });

        // Write props to a temp JSON file (avoids shell-escaping; --props accepts a file path).
        let propsFile: string | undefined;
        if (args.props && typeof args.props === "object") {
          propsFile = join(RENDER_TMPDIR, `props-${process.pid}-${Date.now()}.json`);
          try { writeFileSync(propsFile, JSON.stringify(args.props), "utf-8"); }
          catch (e) { return { success: false, error: `failed to write props file: ${e instanceof Error ? e.message : String(e)}` }; }
        }

        const cmdArgs = [...proj.binArgs, "render", proj.entry, args.composition_id, args.output_path];
        if (propsFile) cmdArgs.push(`--props=${propsFile}`);
        if (args.frames) cmdArgs.push(`--frames=${args.frames}`);
        if (args.codec) cmdArgs.push(`--codec=${args.codec}`);
        if (args.concurrency) cmdArgs.push(`--concurrency=${args.concurrency}`);
        if (args.scale) cmdArgs.push(`--scale=${args.scale}`);

        const started = Date.now();
        try {
          const { stderr } = await execFileP(proj.bin, cmdArgs, {
            cwd: proj.projectDir, env: { ...process.env, TMPDIR: RENDER_TMPDIR, CI: "1" },
            timeout: args.timeout_ms ?? 600000, maxBuffer: 20 * 1024 * 1024,
          });
          const exists = existsSync(args.output_path);
          const size = exists ? statSync(args.output_path).size : 0;
          if (!exists || !size) {
            return { success: false, error: `remotion render returned 0 but the output is missing/empty: ${args.output_path}. ${tailLines(stderr, 4)}` };
          }
          const duration = await probeDuration(args.output_path);
          return {
            success: true,
            data: {
              outputPath: args.output_path, outputBytes: size, durationSeconds: duration,
              compositionId: args.composition_id, projectDir: proj.projectDir,
              propsApplied: !!propsFile, frames: args.frames ?? "full", renderMs: Date.now() - started,
              note: `Rendered '${args.composition_id}' → ${args.output_path} (${size} bytes${duration != null ? `, ${duration}s` : ""}) in ${Math.round((Date.now() - started) / 1000)}s. Headless — Premiere not opened.${args.props && !propsFile ? "" : ""}`,
            },
          };
        } catch (e) {
          const err = e as { stderr?: string; stdout?: string; killed?: boolean; message?: string };
          if (err.killed) return { success: false, error: `remotion render timed out (>${args.timeout_ms ?? 600000}ms). Increase timeout_ms or narrow with frames.` };
          return { success: false, error: `remotion render failed: ${tailLines(err.stderr || err.stdout || err.message, 8)}` };
        } finally {
          if (propsFile) { try { unlinkSync(propsFile); } catch { /* ignore */ } }
        }
      },
    },
  };
}
