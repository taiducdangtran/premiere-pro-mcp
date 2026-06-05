/*
 * UXP bridge — sends UXP (modern-JS) commands to the TGLT UXP Executor panel
 * (uxp-executor/) and waits for a response.
 *
 * It deliberately reuses the CEP file-bridge transport (sendRawCommand): write
 * cmd_<id>.jsx → poll res_<id>.json. The ONLY differences are (a) a separate
 * temp dir so the CEP plugin and the UXP panel never pick up each other's
 * commands, and (b) a clearer timeout hint. The cmd file keeps the .jsx
 * extension purely so the proven Node transport is reused unchanged; its
 * contents are modern JS, and the UXP panel evals them as such.
 *
 * Pair `sendUxpCommand` with buildUxpScript() from uxp-script-builder.ts.
 */
import { sendRawCommand, BridgeOptions, CommandResult } from "./file-bridge.js";

const DEFAULT_UXP_TEMP_DIR = "/tmp/premiere-mcp-uxp-bridge";

export interface UxpBridgeOptions {
  timeoutMs?: number;
}

export function getUxpTempDir(): string {
  return process.env.PREMIERE_UXP_TEMP_DIR || DEFAULT_UXP_TEMP_DIR;
}

export async function sendUxpCommand(
  script: string,
  options?: UxpBridgeOptions
): Promise<CommandResult> {
  const opts: BridgeOptions = { tempDir: getUxpTempDir() };
  if (options?.timeoutMs) opts.timeoutMs = options.timeoutMs;

  const result = await sendRawCommand(script, opts);

  // Rewrite the CEP-flavoured timeout hint for UXP callers.
  if (
    !result.success &&
    typeof result.error === "string" &&
    result.error.indexOf("Is the CEP plugin running in Premiere Pro?") >= 0
  ) {
    result.error = result.error.replace(
      "Is the CEP plugin running in Premiere Pro?",
      "Is the UXP Executor panel running? Load uxp-executor/ via the UXP Developer Tool and click Start (Window > UXP Plugins)."
    );
  }
  return result;
}
