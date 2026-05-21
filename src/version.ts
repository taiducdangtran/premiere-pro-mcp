import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version: string };

export const MCP_SERVER_VERSION: string = pkg.version;
