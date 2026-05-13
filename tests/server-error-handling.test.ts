import { describe, it, expect, vi, beforeEach } from "vitest";

// Bug #117 fix (v1.2.26): unit-level coverage for the central error-extras
// logic in src/server.ts. Pre-v1.2.26 the only verification path for the
// #110 inner-branch (success: false → JSON appendix) and #113 outer-catch
// (sync throw → cause + own-props appendix) and #116 (non-Error throw →
// object own-props appendix) was live retest on Premiere — a future refactor
// could break the key exclusion (`success/error/data`) silently.
//
// Strategy: mock `McpServer` so we capture the handler callback the server
// registers via `server.tool(name, desc, shape, callback)`. The handler is
// the function the MCP SDK invokes when a tool is called. Mock one tool
// (`test_error_tool`) whose handler we control per test, then invoke the
// captured callback directly and inspect the formatted MCP response.

const mockHandler = vi.fn();
let capturedCallback:
  | ((args: Record<string, unknown>) => Promise<{
      content: Array<{ type: string; text: string }>;
      isError?: boolean;
    }>)
  | null = null;

vi.mock("@modelcontextprotocol/sdk/server/mcp.js", () => ({
  McpServer: class {
    tool(
      name: string,
      _desc: string,
      _shape: unknown,
      callback: (args: Record<string, unknown>) => Promise<{
        content: Array<{ type: string; text: string }>;
        isError?: boolean;
      }>
    ) {
      if (name === "test_error_tool") {
        capturedCallback = callback;
      }
    }
    resource() {}
    connect() {}
  },
}));

vi.mock("../src/bridge/file-bridge.js", () => ({
  sendCommand: vi.fn().mockResolvedValue({ success: true, data: {} }),
  sendRawCommand: vi.fn().mockResolvedValue({ success: true, data: {} }),
  getTempDir: vi.fn().mockReturnValue("/tmp/test"),
  cleanupTempDir: vi.fn(),
}));

vi.mock("../src/tools/discovery.js", () => ({
  getDiscoveryTools: () => ({
    test_error_tool: {
      description: "Mock tool for error-handling tests",
      parameters: {},
      handler: mockHandler,
    },
  }),
}));

// Empty mocks for every other tool module so createServer's import graph resolves.
vi.mock("../src/tools/project.js", () => ({ getProjectTools: () => ({}) }));
vi.mock("../src/tools/media.js", () => ({ getMediaTools: () => ({}) }));
vi.mock("../src/tools/sequence.js", () => ({ getSequenceTools: () => ({}) }));
vi.mock("../src/tools/timeline.js", () => ({ getTimelineTools: () => ({}) }));
vi.mock("../src/tools/effects.js", () => ({ getEffectsTools: () => ({}) }));
vi.mock("../src/tools/transitions.js", () => ({ getTransitionsTools: () => ({}) }));
vi.mock("../src/tools/audio.js", () => ({ getAudioTools: () => ({}) }));
vi.mock("../src/tools/text.js", () => ({ getTextTools: () => ({}) }));
vi.mock("../src/tools/markers.js", () => ({ getMarkerTools: () => ({}) }));
vi.mock("../src/tools/tracks.js", () => ({ getTrackTools: () => ({}) }));
vi.mock("../src/tools/playhead.js", () => ({ getPlayheadTools: () => ({}) }));
vi.mock("../src/tools/metadata.js", () => ({ getMetadataTools: () => ({}) }));
vi.mock("../src/tools/export.js", () => ({ getExportTools: () => ({}) }));
vi.mock("../src/tools/advanced.js", () => ({ getAdvancedTools: () => ({}) }));
vi.mock("../src/tools/keyframes.js", () => ({ getKeyframeTools: () => ({}) }));
vi.mock("../src/tools/scripting.js", () => ({ getScriptingTools: () => ({}) }));
vi.mock("../src/tools/inspection.js", () => ({ getInspectionTools: () => ({}) }));
vi.mock("../src/tools/selection.js", () => ({ getSelectionTools: () => ({}) }));
vi.mock("../src/tools/clipboard.js", () => ({ getClipboardTools: () => ({}) }));
vi.mock("../src/tools/source-monitor.js", () => ({ getSourceMonitorTools: () => ({}) }));
vi.mock("../src/tools/track-targeting.js", () => ({ getTrackTargetingTools: () => ({}) }));
vi.mock("../src/tools/utility.js", () => ({ getUtilityTools: () => ({}) }));
vi.mock("../src/tools/health.js", () => ({ getHealthTools: () => ({}) }));
vi.mock("../src/tools/workspace.js", () => ({ getWorkspaceTools: () => ({}) }));
vi.mock("../src/tools/captions.js", () => ({ getCaptionTools: () => ({}) }));
vi.mock("../src/tools/playback.js", () => ({ getPlaybackTools: () => ({}) }));
vi.mock("../src/tools/project-manager.js", () => ({ getProjectManagerTools: () => ({}) }));
vi.mock("../src/tools/generators.js", () => ({ getGeneratorTools: () => ({}) }));
vi.mock("../src/resources/extendscript-reference.js", () => ({
  EXTENDSCRIPT_REFERENCE: "mock reference",
}));

import { createServer } from "../src/server.js";

beforeEach(() => {
  mockHandler.mockReset();
  capturedCallback = null;
  createServer({});
  if (!capturedCallback) {
    throw new Error("test setup: McpServer mock did not capture test_error_tool callback");
  }
});

describe("Server error-handling (Bug #110 / #113 / #116 central fix)", () => {
  describe("Inner branch — `result.success === false` (Bug #110)", () => {
    it("surfaces only the error text when no extras are present", async () => {
      mockHandler.mockResolvedValueOnce({ success: false, error: "simple failure" });

      const result = await capturedCallback!({});

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe("Error: simple failure");
    });

    it("appends JSON appendix when extras are present (`_probe`, `tip`, `attempts`)", async () => {
      mockHandler.mockResolvedValueOnce({
        success: false,
        error: "API unavailable",
        _probe: { typeOfFn: "undefined" },
        tip: "Update Premiere to 25.4+",
        attempts: ["sig1", "sig2"],
      });

      const result = await capturedCallback!({});

      expect(result.isError).toBe(true);
      const text = result.content[0].text;
      expect(text).toContain("Error: API unavailable");
      expect(text).toContain('"_probe"');
      expect(text).toContain('"typeOfFn": "undefined"');
      expect(text).toContain('"tip": "Update Premiere to 25.4+"');
      expect(text).toContain('"attempts"');
    });

    it("excludes `success/error/data` from extras (regression guard for key list)", async () => {
      mockHandler.mockResolvedValueOnce({
        success: false,
        error: "x",
        data: { ignored: true },
        _probe: { kept: true },
      });

      const result = await capturedCallback!({});

      const text = result.content[0].text;
      // success / error / data must not appear in the extras JSON
      const appendix = text.split("\n").slice(1).join("\n");
      expect(appendix).not.toContain('"success"');
      expect(appendix).not.toContain('"error"');
      expect(appendix).not.toContain('"data"');
      // _probe IS an extra and must appear
      expect(appendix).toContain('"_probe"');
    });

    it("surfaces `failed: true` flag (used by sweep #18 / #19 refactored handlers)", async () => {
      mockHandler.mockResolvedValueOnce({
        success: false,
        error: "failure",
        failed: true,
        tool: "undo",
      });

      const result = await capturedCallback!({});

      const text = result.content[0].text;
      expect(text).toContain('"failed": true');
      expect(text).toContain('"tool": "undo"');
    });
  });

  describe("Outer catch — handler throws (Bug #113)", () => {
    it("surfaces `Error.message` when a plain Error is thrown", async () => {
      mockHandler.mockRejectedValueOnce(new Error("sync throw"));

      const result = await capturedCallback!({});

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe("Error: sync throw");
    });

    it("appends `cause` as JSON appendix when Error has a cause", async () => {
      const cause = { code: "ENOENT", path: "/tmp/x" };
      mockHandler.mockRejectedValueOnce(new Error("wrap", { cause }));

      const result = await capturedCallback!({});

      const text = result.content[0].text;
      expect(text).toContain("Error: wrap");
      expect(text).toContain('"cause"');
      expect(text).toContain('"code": "ENOENT"');
      expect(text).toContain('"path": "/tmp/x"');
    });

    it("appends custom own-properties on an Error (e.g. attached diagnostic fields)", async () => {
      const err = new Error("with extras") as Error & { code?: string; detail?: string };
      err.code = "E_CUSTOM";
      err.detail = "more info";
      mockHandler.mockRejectedValueOnce(err);

      const result = await capturedCallback!({});

      const text = result.content[0].text;
      expect(text).toContain("Error: with extras");
      expect(text).toContain('"code": "E_CUSTOM"');
      expect(text).toContain('"detail": "more info"');
    });

    it("excludes `message`/`stack`/`name` from extras when iterating Error own-props", async () => {
      const err = new Error("base") as Error & { custom?: string };
      err.custom = "yes";
      mockHandler.mockRejectedValueOnce(err);

      const result = await capturedCallback!({});

      const text = result.content[0].text;
      const appendix = text.split("\n").slice(1).join("\n");
      expect(appendix).not.toContain('"message"');
      expect(appendix).not.toContain('"stack"');
      expect(appendix).not.toContain('"name"');
      expect(appendix).toContain('"custom": "yes"');
    });
  });

  describe("Outer catch — non-Error throws (Bug #116)", () => {
    it("surfaces string throws via String(err)", async () => {
      mockHandler.mockRejectedValueOnce("bare string error");

      const result = await capturedCallback!({});

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe("Error: bare string error");
    });

    it("appends object own-properties when a plain object is thrown", async () => {
      mockHandler.mockRejectedValueOnce({
        code: "FROM_3RD_PARTY",
        detail: "deeply nested rejection",
      });

      const result = await capturedCallback!({});

      const text = result.content[0].text;
      expect(text).toContain('"code": "FROM_3RD_PARTY"');
      expect(text).toContain('"detail": "deeply nested rejection"');
    });

    it("handles `null` throw without crashing", async () => {
      mockHandler.mockRejectedValueOnce(null);

      const result = await capturedCallback!({});

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe("Error: null");
    });
  });

  describe("Success path", () => {
    it("serializes `data` as JSON, no `isError` flag", async () => {
      mockHandler.mockResolvedValueOnce({ success: true, data: { foo: "bar" } });

      const result = await capturedCallback!({});

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain('"foo": "bar"');
    });
  });
});
