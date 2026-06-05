# UXP Executor bridge — running tools on Premiere's modern `premierepro` API

The MCP's ~471 tools run on **CEP/ExtendScript**. Adobe is migrating Premiere
scripting to **UXP** and has been deleting ExtendScript surfaces on 26.x
(transcript/captions, time-remap, track mixer — see [bugs/BLOCKED.md](bugs/BLOCKED.md)).
This bridge adds a **second runtime** so the blocked-but-now-possible surfaces
work again. First target: **transcript** (the v1.2.52 caption orchestrators were
reverted in v1.2.53 because `seq.captionTracks` is gone — but `ppro.Transcript`
exists in UXP). See [uxp-capability-spike.md](uxp-capability-spike.md) for the
full BLOCKED→UXP map.

Shipped in **v1.2.78**: `execute_uxp`, `uxp_has_transcript`,
`uxp_export_transcript`, `uxp_import_transcript`.

## How it works

Same file-bridge as CEP, different runtime — so the Node transport is reused verbatim.

```
MCP tool (src/tools/uxp.ts)
  → buildUxpScript()  wraps code in an async IIFE (ppro, getProject, resolveClip,
                      runTransaction, __result/__error preloaded)
  → sendUxpCommand()  writes  /tmp/premiere-mcp-uxp-bridge/cmd_<id>.jsx
                      (separate dir from CEP's /tmp/premiere-mcp-bridge)
UXP Executor panel (uxp-executor/) polls that dir
  → reads cmd, eval()s it as MODERN JS against require("premierepro")
  → writes res_<id>.json
sendUxpCommand polls res_<id>.json → returns {success, data|error}
```

The cmd file keeps the `.jsx` extension only so `sendRawCommand` is reused
unchanged; its contents are modern JS (async/await, const/let — NOT ES3).

## One-time setup (≈5 min)

1. **Premiere 26.x** → Settings → Plugins → **Enable developer mode**, restart.
2. Install **UXP Developer Tool** (UDT) from Creative Cloud Desktop.
3. UDT → **Add Plugin** → pick [`uxp-executor/manifest.json`](../uxp-executor/manifest.json).
4. UDT → **Load** (or **Load & Watch**). The **UXP Executor** panel opens
   (Window > UXP Plugins). It **auto-starts** and shows `Host: PremierePro 26.x`
   and `premierepro module: OK`. If it shows `premierepro module FAIL`, this build
   has no UXP scripting API — stop here and report it.
5. First run may prompt to allow filesystem access to `/tmp/premiere-mcp-uxp-bridge` — allow it.
6. In your MCP client, **Reconnect MCP** so it picks up v1.2.78 (the Node MCP
   process does NOT hot-reload — see the `mcp-stale-process` note). Confirm with
   `ping` → `mcpServerVersion` 1.2.78.

Both panels run side by side: keep **MCP Bridge** (CEP) AND **UXP Executor** (UXP) Started.

## Verify (live)

Status: `execute_uxp` and `uxp_export_transcript` are **verified live on 26.2.2**
(active sequence → 14 segments, en-us). `uxp_import_transcript` is mutating and
**not yet** verified — test on a SANDBOX/copy.

```
# 1. smoke-test the runtime (read-only, proves the panel is wired)
execute_uxp  code: "const n = await ppro.VideoFilterFactory.getMatchNames(); return __result({count: n.length, sample: n.slice(0,5)});"

# 2. transcript is SEQUENCE-level on 26.x — default target is the ACTIVE sequence
uxp_has_transcript                                    # → {hasTranscript, segmentCount, language}
uxp_export_transcript  output_path: "/tmp/transcript.json"
# (edit the JSON, then, on a SANDBOX sequence:)
uxp_import_transcript  input_path: "/tmp/transcript.json"
```

Notes from live probing (stable 26.2.2 vs the beta types):
- `exportToJSON` needs a **cast ClipProjectItem of content type SEQUENCE**; MEDIA
  clips throw `"Illegal Parameter type"`. The tools default to the active sequence.
- `ppro.Transcript.hasTranscript` / `querySupportedLanguages` are **beta-only**
  (undefined on stable) — don't call them; presence is derived from `segments.length`.

If a call hangs ~30s then errors with "Is the UXP Executor panel running?", the
panel isn't loaded/Started or is pointed at a different dir.

## Caveats

- **Experimental, not by-name verified.** Built against `@adobe/premierepro@beta`
  (`26.3.0-beta.85`); the **stable** surface on 26.2.2 may differ. Use step 2
  above to confirm before trusting. `execute_uxp` is the live-probe tool for this.
- `uxp_import_transcript` **mutates** the clip's transcript — test on a copy
  (per the SANDBOX-sequence rule).
- The other 471 tools are unchanged — this is additive, not a migration.

## Extending

Add a UXP tool by appending to [`src/tools/uxp.ts`](../src/tools/uxp.ts): build a
modern-JS string, wrap with `buildUxpScript`, send with `sendUxpCommand`. No
plugin reload needed (the panel evals whatever it receives). Good next candidates
from the spike: audio clip effects (`ppro.AudioFilterFactory.createComponentByDisplayName`)
and caption track-level ops (`sequence.getCaptionTrack`).
