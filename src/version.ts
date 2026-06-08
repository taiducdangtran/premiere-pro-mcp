import { createRequire } from "node:module";

// __MCP_VERSION__ is injected at compile time by `bun build --define`
// (see scripts/build-binary.sh). The `typeof` guard means plain Node never
// references an undeclared global — in dev/npm it is "undefined" and we fall
// back to reading the sibling package.json. In the compiled binary the define
// short-circuits before createRequire runs, which is what avoids the
// `Cannot find module '../package.json' from /$bunfs/root` boot crash
// (createRequire is opaque to bun's bundler, so it can't inline the JSON).
// See docs/plans/distribution-packaging.md.
declare const __MCP_VERSION__: string | undefined;

function readVersion(): string {
  if (typeof __MCP_VERSION__ !== "undefined" && __MCP_VERSION__) {
    return __MCP_VERSION__;
  }
  try {
    const require = createRequire(import.meta.url);
    return (require("../package.json") as { version: string }).version;
  } catch {
    return "unknown";
  }
}

export const MCP_SERVER_VERSION: string = readVersion();
