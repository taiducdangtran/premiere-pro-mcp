#!/usr/bin/env node
/**
 * Auto-generate docs/MAP.md sections from the filesystem.
 *
 * Run: `node scripts/build-map.mjs`  or  `npm run build:map`
 *
 * Replaces blocks bounded by HTML comment markers:
 *   <!-- AUTOGEN-START:numbers --> ... <!-- AUTOGEN-END:numbers -->
 *   <!-- AUTOGEN-START:modules --> ... <!-- AUTOGEN-END:modules -->
 *   <!-- AUTOGEN-START:skills -->  ... <!-- AUTOGEN-END:skills -->
 *   <!-- AUTOGEN-START:catalog --> ... <!-- AUTOGEN-END:catalog -->
 *
 * Hand-curated sections (cross-repo flow diagram, docs reference, quick pointers,
 * Maintain workflow) are preserved verbatim — only blocks between markers are touched.
 *
 * No external deps; pure Node ESM. Run on Node 18+.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import os from 'os';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SRC_TOOLS = path.join(REPO_ROOT, 'src/tools');
const MAP_FILE = path.join(REPO_ROOT, 'docs/MAP.md');
const SKILLS_DIR = path.join(os.homedir(), '.claude/skills');
// AE tools moved out of stdio-server.ts into tools/*.ts (the thin entry file only
// declares 5 names: server + resources/prompts). Count the real registry instead.
// Resolve the AE repo as a SIBLING of this one first (adobe-mcp/after-effects-mcp),
// falling back to the legacy ~/after-effects-mcp location for older checkouts.
const AE_TOOLS_DIR = [
  path.resolve(REPO_ROOT, '../after-effects-mcp/src/tools'),
  path.join(os.homedir(), 'after-effects-mcp/src/tools'),
].find((p) => fs.existsSync(p)) ?? path.join(os.homedir(), 'after-effects-mcp/src/tools');
const CATALOG_SUMMARY =
  '/Volumes/Hi/EDITOR/Premiere Pro/Premiere MCP Video Editor/1- MOGRT and Library/catalog/summary.json';

// ─── Scanners ────────────────────────────────────────────────────────────────

function scanModules() {
  const files = fs
    .readdirSync(SRC_TOOLS)
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts') && !f.endsWith('.bak'));
  return files
    .map((file) => {
      const full = path.join(SRC_TOOLS, file);
      const content = fs.readFileSync(full, 'utf-8');
      const srcLines = content.split('\n');
      const lines = srcLines.length;
      const bytes = Buffer.byteLength(content);
      // A real tool is a 4-space `key: {` whose body has description/parameters/handler
      // shortly after. The window guard rejects helper-internal objects at the same indent
      // (e.g. a `return { ok, stats: { ... } }` inside a TS helper function).
      const tools = [];
      for (let i = 0; i < srcLines.length; i++) {
        const m = srcLines[i].match(/^    ([a-z_0-9]+): \{$/);
        if (!m) continue;
        const window = srcLines.slice(i + 1, i + 6).join('\n');
        if (/\b(description|parameters|handler):/.test(window)) tools.push(m[1]);
      }
      return { file, name: file.replace('.ts', ''), lines, bytes, tools };
    })
    .sort((a, b) => a.file.localeCompare(b.file));
}

function scanSkills() {
  if (!fs.existsSync(SKILLS_DIR)) return [];
  return fs
    .readdirSync(SKILLS_DIR)
    .filter((d) => {
      const p = path.join(SKILLS_DIR, d);
      try {
        return fs.statSync(p).isDirectory() && fs.existsSync(path.join(p, 'SKILL.md'));
      } catch {
        return false;
      }
    })
    .map((d) => {
      const skillMd = fs.readFileSync(path.join(SKILLS_DIR, d, 'SKILL.md'), 'utf-8');
      const descMatch = skillMd.match(/^description:\s*(.+?)(?=^\w|\Z)/ms);
      let desc = descMatch ? descMatch[1].trim().replace(/\s+/g, ' ') : '';
      desc = desc.replace(/^["']|["']$/g, '').slice(0, 140);
      return { name: d, description: desc };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function readCatalog() {
  if (!fs.existsSync(CATALOG_SUMMARY)) return null;
  try {
    return JSON.parse(fs.readFileSync(CATALOG_SUMMARY, 'utf-8'));
  } catch {
    return null;
  }
}

function countAeTools() {
  if (!fs.existsSync(AE_TOOLS_DIR)) return null;
  let total = 0;
  for (const f of fs.readdirSync(AE_TOOLS_DIR)) {
    if (!f.endsWith('.ts') || f.endsWith('.d.ts')) continue;
    const content = fs.readFileSync(path.join(AE_TOOLS_DIR, f), 'utf-8');
    // Each AE tool definition declares a `name: '<tool_name>'` (lowercase/underscore).
    total += (content.match(/^\s+name: ["'][a-z0-9_]+["']/gim) || []).length;
  }
  return total || null;
}

// ─── Formatters ──────────────────────────────────────────────────────────────

function fmtNumbers({ modules, skills, catalog, aeCount }) {
  const totalTools = modules.reduce((s, m) => s + m.tools.length, 0);
  const totalLOC = modules.reduce((s, m) => s + m.lines, 0);
  const eff = modules.filter((m) => m.name.startsWith('effects')).length;
  const nonEff = modules.length - eff;
  const tglt = skills.filter((s) => s.name.startsWith('tglt')).length;
  const higgs = skills.filter((s) => s.name.startsWith('higgsfield')).length;
  return [
    '',
    '| Hệ thống | Đếm | Chi tiết |',
    '|---|---|---|',
    `| **premiere-pro-mcp** tools | **${totalTools}** | ${modules.length} module trong [\`src/tools/\`](../src/tools/) (${eff} effects-* + ${nonEff} khác) |`,
    `| premiere LOC | ${totalLOC.toLocaleString()} | TypeScript only |`,
    `| **after-effects-mcp** tools | **${aeCount ?? '?'}** | [\`src/tools/\`](file://${AE_TOOLS_DIR}) (counted via name: declarations) |`,
    `| **Skills** | **${skills.length}** | ${higgs} higgsfield-* + ${tglt} tglt-* ở [\`~/.claude/skills/\`](file://${SKILLS_DIR}) |`,
    `| **Asset catalog** | **${(catalog?.totals?.assets ?? 0).toLocaleString()}** | Generated ${catalog?.generatedAt?.split('T')[0] ?? '(not mounted)'} |`,
    '',
  ].join('\n');
}

function fmtModuleRow(m) {
  const first = m.tools[0] || '—';
  const last = m.tools[m.tools.length - 1] || '—';
  return `| [${m.file}](../src/tools/${m.file}) | ${m.lines} | ${m.tools.length} | \`${first}\` → \`${last}\` |`;
}

function fmtModules(modules) {
  const eff = modules
    .filter((m) => m.name.startsWith('effects'))
    .sort((a, b) => b.tools.length - a.tools.length);
  const nonEff = modules
    .filter((m) => !m.name.startsWith('effects'))
    .sort((a, b) => b.tools.length - a.tools.length);
  const effTotal = eff.reduce((s, m) => s + m.tools.length, 0);
  const nonEffTotal = nonEff.reduce((s, m) => s + m.tools.length, 0);
  const out = [];
  out.push('');
  out.push(`### Effects family (${eff.length} modules, ${effTotal} tools)`);
  out.push('');
  out.push('| Module | Lines | Tools | First → Last |');
  out.push('|---|---|---|---|');
  for (const m of eff) out.push(fmtModuleRow(m));
  out.push('');
  out.push(`### Non-effects modules (${nonEff.length} modules, ${nonEffTotal} tools)`);
  out.push('');
  out.push('| Module | Lines | Tools | First → Last |');
  out.push('|---|---|---|---|');
  for (const m of nonEff) out.push(fmtModuleRow(m));
  out.push('');
  return out.join('\n');
}

function fmtSkills(skills) {
  const tglt = skills.filter((s) => s.name.startsWith('tglt'));
  const higgs = skills.filter((s) => s.name.startsWith('higgsfield'));
  const other = skills.filter((s) => !s.name.startsWith('tglt') && !s.name.startsWith('higgsfield'));
  const out = [];
  out.push('');
  out.push(`**${skills.length} skills total** — ${tglt.length} TGLT video editing + ${higgs.length} Higgsfield AI${other.length ? ` + ${other.length} other` : ''}`);
  out.push('');
  const renderGroup = (title, list) => {
    if (!list.length) return;
    out.push(`### ${title}`);
    out.push('');
    out.push('| Skill | Description |');
    out.push('|---|---|');
    for (const s of list) {
      const desc = s.description.replace(/\|/g, '\\|');
      out.push(`| \`${s.name}\` | ${desc} |`);
    }
    out.push('');
  };
  renderGroup('TGLT video editing', tglt);
  renderGroup('Higgsfield AI', higgs);
  if (other.length) renderGroup('Other', other);
  return out.join('\n');
}

function fmtCatalog(catalog) {
  if (!catalog) {
    return '\n_/Volumes/Hi not mounted — re-run when mounted to refresh._\n';
  }
  const cats = Object.entries(catalog.byCategory || {}).sort((a, b) => b[1] - a[1]);
  const top = cats.slice(0, 12).map(([k, v]) => `${k} ${v}`).join(', ');
  return [
    '',
    `**Generated:** ${catalog.generatedAt?.split('T')[0] ?? '?'}`,
    `**Totals:** ${(catalog.totals?.assets ?? 0).toLocaleString()} assets · ${(catalog.totals?.scannedDirs ?? 0).toLocaleString()} dirs · ${(catalog.totals?.scannedFiles ?? 0).toLocaleString()} files scanned`,
    `**Top categories:** ${top}`,
    '',
  ].join('\n');
}

// ─── Block replacement ───────────────────────────────────────────────────────

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceBlock(content, marker, body) {
  const start = `<!-- AUTOGEN-START:${marker} -->`;
  const end = `<!-- AUTOGEN-END:${marker} -->`;
  const re = new RegExp(escapeRegex(start) + '[\\s\\S]*?' + escapeRegex(end));
  if (!re.test(content)) {
    console.warn(`⚠️  marker ${marker} not found in MAP.md — skipping`);
    return content;
  }
  return content.replace(re, `${start}${body}${end}`);
}

// ─── Main ────────────────────────────────────────────────────────────────────

function main() {
  const modules = scanModules();
  const skills = scanSkills();
  const catalog = readCatalog();
  const aeCount = countAeTools();

  let map = fs.readFileSync(MAP_FILE, 'utf-8');

  map = replaceBlock(map, 'numbers', fmtNumbers({ modules, skills, catalog, aeCount }));
  map = replaceBlock(map, 'modules', fmtModules(modules));
  map = replaceBlock(map, 'skills', fmtSkills(skills));
  map = replaceBlock(map, 'catalog', fmtCatalog(catalog));

  const now = new Date().toISOString().split('T')[0];
  map = map.replace(/^> \*\*Updated [^*]+\*\*[^\n]*/m, `> **Updated ${now}** — auto-generated by \`scripts/build-map.mjs\`. Re-run \`npm run build:map\` after adding tools/skills.`);

  fs.writeFileSync(MAP_FILE, map);

  const totalTools = modules.reduce((s, m) => s + m.tools.length, 0);
  console.log('✓ docs/MAP.md regenerated');
  console.log(`  ${modules.length} modules · ${totalTools} premiere tools`);
  console.log(`  ${skills.length} skills · ${aeCount ?? '?'} AE tools`);
  console.log(`  ${catalog?.totals?.assets ?? '0'} catalog assets`);
}

main();
