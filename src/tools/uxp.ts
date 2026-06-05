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
 * out with a hint. See docs/uxp-capability-spike.md and
 * docs/uxp-executor-bridge.md. Experimental — verify live on your host (the
 * official @adobe/premierepro types are beta-channel; stable may differ).
 */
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
