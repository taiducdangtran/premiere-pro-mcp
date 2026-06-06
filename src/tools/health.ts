import { buildToolScript } from "../bridge/script-builder.js";
import { sendCommand, getTempDir, BridgeOptions, CommandResult } from "../bridge/file-bridge.js";
import { sendUxpCommand, getUxpTempDir } from "../bridge/uxp-bridge.js";
import { buildUxpScript } from "../bridge/uxp-script-builder.js";
import { probeSidecar } from "../bridge/sidecar-bridge.js";
import { MCP_SERVER_VERSION } from "../version.js";

// Sweep #31 follow-up: surface the MCP server build version on health-check
// responses so testers / agents can spot the case where dist/ is fresh but the
// host process is still running an older build (the cause of the false-FAIL on
// sweep #31 retest, where new fields like newItemNodeId / effectCountRaw never
// showed up because the loaded module didn't have them).
function withServerVersion(result: CommandResult): CommandResult {
  if (result && result.success && result.data && typeof result.data === "object") {
    (result.data as Record<string, unknown>).mcpServerVersion = MCP_SERVER_VERSION;
  } else {
    result.mcpServerVersion = MCP_SERVER_VERSION;
  }
  return result;
}

export function getHealthTools(bridgeOptions: BridgeOptions) {
  return {
    ping: {
      description:
        "Health check — verify the CEP plugin is running and connected to Premiere Pro. Call this before other tools to confirm connectivity. " +
        "Response includes `mcpServerVersion` (MCP server build) and `premiereVersion` so you can verify the host loaded the expected build after a deploy.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var version = app.version;
          var projectName = app.project && app.project.name ? app.project.name : "No project open";
          var activeSeq = app.project && app.project.activeSequence ? app.project.activeSequence.name : "None";
          return __result({
            connected: true,
            premiereVersion: version,
            projectName: projectName,
            activeSequence: activeSeq
          });
        `);
        return withServerVersion(await sendCommand(script, { ...bridgeOptions, timeoutMs: 5000 }));
      },
    },

    run_diagnostics: {
      description:
        "Run a comprehensive diagnostic check: ExtendScript, project state, active sequence, QE DOM availability, and Premiere version.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          var diag = {
            extendscript: true,
            projectOpen: !!app.project,
            activeSequence: false,
            qeDomAvailable: false,
            sequenceCount: 0,
            version: app.version || "unknown",
            os: $.os || "unknown",
            locale: $.locale || "unknown"
          };

          if (app.project) {
            diag.sequenceCount = app.project.sequences.numSequences;
            diag.activeSequence = !!app.project.activeSequence;
            if (diag.activeSequence) {
              diag.activeSequenceName = app.project.activeSequence.name;
            }
            diag.projectName = app.project.name;
            diag.projectPath = app.project.path;
          }

          try {
            app.enableQE();
            if (qe && qe.project) {
              diag.qeDomAvailable = true;
            }
          } catch (ex) {
            diag.qeDomAvailable = false;
            diag.qeError = ex.toString();
          }

          return __result(diag);
        `);
        return withServerVersion(await sendCommand(script, { ...bridgeOptions, timeoutMs: 10000 }));
      },
    },

    bridge_status: {
      description:
        "WS-0 A3 (v1.2.83): probe ALL THREE Hybrid-Plugin runtime bridges at once and report which are live — the CEP/ExtendScript bridge (powers ~471 tools), the UXP Executor panel (powers the uxp_* tools: audio-fx, transcript), and the Python engine sidecar (powers remove_silence_local). " +
        "The CEP+UXP probes use a SHORT timeout (default 4000ms) and run in PARALLEL, so this answers in a few seconds instead of hanging the full 30s when a panel isn't Started; the sidecar probe is read-only and never spawns one (so 'not running' is normal — it's spawned on demand). Use it FIRST when a uxp_* tool or remove_silence_local times out — it tells you whether the UXP Executor panel needs loading/Starting (UXP Developer Tool → Add Plugin → uxp-executor/manifest.json → Load → Start), the CEP panel is down, or the sidecar isn't up. Read-only.",
      parameters: {
        type: "object" as const,
        properties: {
          timeout_ms: {
            type: "number",
            description: "Per-bridge probe timeout in milliseconds (default 4000). Kept short so a dead panel doesn't block the response.",
          },
        },
      },
      handler: async (args: { timeout_ms?: number }) => {
        const probeTimeout = args.timeout_ms && args.timeout_ms > 0 ? args.timeout_ms : 4000;

        const cepScript = buildToolScript(`
          return __result({
            ok: true,
            premiereVersion: app.version,
            projectName: app.project && app.project.name ? app.project.name : null,
            activeSequence: app.project && app.project.activeSequence ? app.project.activeSequence.name : null
          });
        `);
        const uxpScript = buildUxpScript(`
    const p = await ppro.Project.getActiveProject();
    let seqName = null;
    if (p) { try { const s = await p.getActiveSequence(); seqName = s ? s.name : null; } catch (e) {} }
    return __result({ ok: true, hasProject: !!p, activeSequence: seqName });`);

        const [cepSettled, uxpSettled, sidecarSettled] = await Promise.allSettled([
          sendCommand(cepScript, { ...bridgeOptions, timeoutMs: probeTimeout }),
          sendUxpCommand(uxpScript, { timeoutMs: probeTimeout }),
          probeSidecar(),
        ]);

        const summarize = (settled: PromiseSettledResult<CommandResult>) => {
          if (settled.status !== "fulfilled") {
            return { alive: false, error: settled.reason instanceof Error ? settled.reason.message : String(settled.reason) };
          }
          const r = settled.value;
          if (r.success) {
            return { alive: true, ...(r.data && typeof r.data === "object" ? (r.data as Record<string, unknown>) : {}) };
          }
          return { alive: false, error: r.error };
        };

        const cep = { tempDir: getTempDir(bridgeOptions), ...summarize(cepSettled) };
        const uxp = { tempDir: getUxpTempDir(), ...summarize(uxpSettled) };
        const sidecar = sidecarSettled.status === "fulfilled"
          ? sidecarSettled.value
          : { alive: false, stateFile: "/tmp/premiere-mcp-sidecar/sidecar.json", error: sidecarSettled.reason instanceof Error ? sidecarSettled.reason.message : String(sidecarSettled.reason) };

        return {
          success: true,
          data: {
            mcpServerVersion: MCP_SERVER_VERSION,
            probeTimeoutMs: probeTimeout,
            cep,
            uxp,
            sidecar,
            summary: `CEP ${cep.alive ? "LIVE" : "DOWN"} · UXP ${uxp.alive ? "LIVE" : "DOWN"} · Sidecar ${sidecar.alive ? "LIVE" : "DOWN"}`,
          },
        };
      },
    },

    flush_cache: {
      description:
        "Flush Premiere Pro's media cache. Useful after making cache-affecting changes externally or for troubleshooting playback issues.",
      parameters: {},
      handler: async () => {
        const script = buildToolScript(`
          try {
            if (app.flushCache) {
              app.flushCache();
              return __result({ flushed: true });
            }
            if (app.project && app.project.flushCache) {
              app.project.flushCache();
              return __result({ flushed: true, scope: "project" });
            }
            return __result({ flushed: false, note: "flushCache API not available in this Premiere Pro version" });
          } catch (ex) {
            return __error("Flush cache failed: " + ex.toString());
          }
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
  };
}
