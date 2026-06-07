import { describe, it, expect, vi, beforeEach } from "vitest";

// UXP tool handlers emit MODERN-JS code as strings (run in the UXP Executor panel).
// TypeScript can't syntax-check code inside template strings, so a stray brace /
// backtick / arrow would only surface at runtime on the host. This test compiles
// each generated script with `new Function` (parses, does NOT execute) to catch
// syntax errors before they reach the panel.
vi.mock("../../src/bridge/file-bridge.js", () => ({
  sendCommand: vi.fn().mockResolvedValue({ success: true, data: {} }),
  sendRawCommand: vi.fn().mockResolvedValue({ success: true, data: {} }),
  getTempDir: vi.fn().mockReturnValue("/tmp/test"),
  cleanupTempDir: vi.fn(),
}));

import { sendRawCommand } from "../../src/bridge/file-bridge.js";
import { getUxpTools } from "../../src/tools/uxp.js";

const mockedSendRaw = vi.mocked(sendRawCommand);
const tools = getUxpTools({ timeoutMs: 5000 }) as Record<string, { handler: (a: any) => Promise<unknown> }>;

// Representative args per tool (cover the WS-1 audio-chain tools + the originals).
const SAMPLE_ARGS: Record<string, Record<string, unknown>> = {
  execute_uxp: { code: "return __result({ ok: true });" },
  uxp_list_audio_effects: { filter: "de" },
  uxp_apply_audio_effect: { effect_name: "DeNoise", track_index: 0, clip_index: 0 },
  uxp_list_clip_audio_effects: { track_index: 0, clip_index: 0 },
  uxp_remove_audio_effect: { effect_name: "DeNoise", track_index: 1, clip_index: 2 },
  uxp_set_audio_param: { effect_name: "DeNoise", param_name: "Amount", value: 42.5 },
  uxp_reorder_audio_chain: { from_index: 2, to_index: 3 },
  // WS-1 (v1.2.88) video effect + keyframe + clip-level markers.
  uxp_list_video_effects: { filter: "blur" },
  uxp_apply_video_effect: { effect_match_name: "AE.ADBE Gaussian Blur 2", track_index: 0, clip_index: 0 },
  uxp_list_clip_video_effects: { track_index: 0, clip_index: 0 },
  uxp_set_effect_keyframe: { effect_name: "Gaussian Blur", param_name: "Blurriness", time_seconds: 1.5, value: 20, interpolation: "bezier" },
  uxp_list_markers: { project_item_name: "MyClip" },
  uxp_add_marker: { name: "Cut", marker_type: "chapter", time_seconds: 2, comment: "scene 2" },
  uxp_has_transcript: {},
  uxp_export_transcript: { output_path: "/tmp/t.json" },
};

describe("UXP generated scripts are syntactically valid JS", () => {
  beforeEach(() => mockedSendRaw.mockClear());

  for (const [name, args] of Object.entries(SAMPLE_ARGS)) {
    it(`${name} emits parseable UXP code`, async () => {
      await tools[name].handler(args);
      expect(mockedSendRaw).toHaveBeenCalledTimes(1);
      const script = mockedSendRaw.mock.calls[0][0] as string;
      expect(typeof script).toBe("string");
      // Parses the async IIFE without executing it (require/await are not run).
      expect(() => new Function(script)).not.toThrow();
    });
  }

  it("the 4 WS-1 audio-chain tools exist", () => {
    for (const n of ["uxp_list_clip_audio_effects", "uxp_remove_audio_effect", "uxp_set_audio_param", "uxp_reorder_audio_chain"]) {
      expect(tools[n], n).toBeDefined();
    }
  });

  it("the 6 WS-1 video-effect/keyframe + clip-marker tools exist", () => {
    for (const n of ["uxp_list_video_effects", "uxp_apply_video_effect", "uxp_list_clip_video_effects", "uxp_set_effect_keyframe", "uxp_list_markers", "uxp_add_marker"]) {
      expect(tools[n], n).toBeDefined();
    }
  });
});
