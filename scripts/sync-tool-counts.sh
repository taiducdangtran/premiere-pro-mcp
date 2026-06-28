#!/usr/bin/env bash
# sync-tool-counts.sh — đếm MCP tools từ source, cập nhật các canonical location
#
# Chạy manual:  bash scripts/sync-tool-counts.sh  (từ premiere-pro-mcp root)
# Hoặc tự gọi từ build-binary.sh của mỗi repo (đã hook sẵn).
#
# Cập nhật:
#   - package.json  (số trong description)
#   - .claude/skills/VIDEO-EDITING-SKILL-LIBRARY.md  (dòng TOOL-COUNTS)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PR_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"                       # premiere-pro-mcp/
AE_DIR="$(cd "$SCRIPT_DIR/../../after-effects-mcp" 2>/dev/null && pwd || echo "")"

# ── Đếm Premiere tools ──────────────────────────────────────────────────────
# Heuristic: `    key: {` block có chứa description/parameters/handler
PR_COUNT="$(node -e '
const fs=require("fs"),path=require("path"),dir=process.argv[1];
let n=0;
for(const f of fs.readdirSync(dir)){
  if(!f.endsWith(".ts")||f.endsWith(".d.ts")||f.endsWith(".bak"))continue;
  const L=fs.readFileSync(path.join(dir,f),"utf-8").split("\n");
  for(let i=0;i<L.length;i++){
    const m=L[i].match(/^    ([a-z_0-9]+): \{$/);
    if(m&&/\b(description|parameters|handler):/.test(L.slice(i+1,i+6).join("\n")))n++;
  }
}
process.stdout.write(String(n));
' "$PR_DIR/src/tools" 2>/dev/null)"

# ── Đếm AE tools (optional — skip nếu repo AE không có cạnh) ───────────────
# Heuristic: `  name: 'tool_name',` trong array tool definitions
if [[ -n "$AE_DIR" && -d "$AE_DIR/src/tools" ]]; then
  AE_COUNT="$(node -e '
const fs=require("fs"),path=require("path"),dir=process.argv[1];
let n=0;
for(const f of fs.readdirSync(dir)){
  if(!f.endsWith(".ts")||f.endsWith(".d.ts")||f==="index.ts"||f==="types.ts")continue;
  const matches=fs.readFileSync(path.join(dir,f),"utf-8").match(/^\s+name:\s+'"'"'[a-z_0-9]+'"'"',/gm)||[];
  n+=matches.length;
}
process.stdout.write(String(n));
' "$AE_DIR/src/tools" 2>/dev/null)"
else
  AE_COUNT="?"
  echo "  ℹ after-effects-mcp not found alongside — AE count skipped"
fi

echo "🔢 Tool count: Premiere=$PR_COUNT | AE=$AE_COUNT"

# ── Cập nhật premiere-pro-mcp/package.json ──────────────────────────────────
node -e '
const fs=require("fs"),p=process.argv[1],count=process.argv[2];
const pkg=JSON.parse(fs.readFileSync(p,"utf-8"));
const before=pkg.description;
pkg.description=pkg.description.replace(/\d+ tools/,count+" tools");
if(pkg.description!==before){
  fs.writeFileSync(p,JSON.stringify(pkg,null,2)+"\n");
  console.log("  ✓ package.json updated →",count,"tools");
} else {
  console.log("  · package.json no change (count already",count,")");
}
' "$PR_DIR/package.json" "$PR_COUNT"

# ── Cập nhật VIDEO-EDITING-SKILL-LIBRARY.md ─────────────────────────────────────────
LIBFILE="$PR_DIR/.claude/skills/VIDEO-EDITING-SKILL-LIBRARY.md"
NEW_LINE="<!-- TOOL-COUNTS: Premiere=$PR_COUNT | AE=$AE_COUNT --> **Tool inventory (auto-sync):** Premiere **$PR_COUNT** tools · AE **$AE_COUNT** tools"

if grep -q "<!-- TOOL-COUNTS:" "$LIBFILE"; then
  node -e '
const fs=require("fs"),p=process.argv[1],line=process.argv[2];
const src=fs.readFileSync(p,"utf-8");
const out=src.replace(/<!-- TOOL-COUNTS:.*/, line);
fs.writeFileSync(p,out);
console.log("  ✓ VIDEO-EDITING-SKILL-LIBRARY.md updated");
' "$LIBFILE" "$NEW_LINE"
else
  echo "  ⚠ TOOL-COUNTS marker not found in VIDEO-EDITING-SKILL-LIBRARY.md — skipping"
fi

echo "✅ sync-tool-counts done"
