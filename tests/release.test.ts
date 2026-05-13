import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// Bug #115 fix (v1.2.25): release-hygiene guard. Sweep #20 caught that the
// v1.2.24 commit shipped without bumping package.json — get_version_info /
// `npm publish` would have used the stale 1.2.23. The existing
// `--version matches package.json` test passes through any value, so a stale
// package.json relative to CHANGELOG isn't surfaced. This test pins
// package.json to the most-recent CHANGELOG entry to catch the gap at CI time.
describe("Release hygiene", () => {
  it("package.json version matches CHANGELOG.md latest entry", () => {
    const pkg = JSON.parse(
      readFileSync(join(process.cwd(), "package.json"), "utf-8")
    ) as { version: string };

    const changelog = readFileSync(
      join(process.cwd(), "CHANGELOG.md"),
      "utf-8"
    );

    // Match the first `## [x.y.z]` heading — Keep-a-Changelog format.
    const match = changelog.match(/^## \[(\d+\.\d+\.\d+)\]/m);
    expect(match, "CHANGELOG.md must contain a `## [x.y.z]` heading").not.toBeNull();
    const latestChangelogVersion = match![1];

    expect(pkg.version).toBe(latestChangelogVersion);
  });
});
