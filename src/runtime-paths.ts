// Single source of truth for "where do bundled assets live" — so the code
// works both in dev/npm (running from dist/) and inside a `bun --compile`
// single-file binary.
//
// In a compiled binary, import.meta.url points into bun's virtual filesystem
// (file:///$bunfs/root/...), so the usual `resolve(dirname(import.meta.url),
// "..")` yields a path that does not exist on disk. In that mode we instead
// anchor to the directory holding the executable, so assets (cep-plugin/,
// scripts/, sidecar/, .env) are shipped *next to* the binary.
// See docs/plans/distribution-packaging.md.

import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

/** True only inside a bun single-file executable. */
export const isCompiled: boolean =
  import.meta.url.includes("$bunfs") || import.meta.url.includes("~BUN");

/**
 * Root directory under which bundled assets are found.
 * - dev / npm: the package root (one level above dist/, where this file lands).
 * - compiled binary: the directory containing the executable.
 */
export const ASSET_ROOT: string = isCompiled
  ? dirname(process.execPath)
  : resolve(dirname(fileURLToPath(import.meta.url)), "..");
