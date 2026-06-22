// Skills map page — served at GET /skills
// Tự động sinh từ SKILLS data, render markdown đơn giản inline.

import { SKILLS } from "./skills-data.js";

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function mdToHtml(md: string): string {
  const lines = md.split("\n");
  const out: string[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let inTable = false;
  let inUl = false;
  let codeIdx = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Code fences — thu gọn thành <details> để không choáng màn hình
    if (line.startsWith("```")) {
      if (!inCode) {
        if (inUl) { out.push("</ul>"); inUl = false; }
        if (inTable) { out.push("</tbody></table>"); inTable = false; }
        inCode = true;
        codeLines = [];
      } else {
        const id = `code-${codeIdx++}`;
        const preview = codeLines[0]?.trim().slice(0, 60) || "xem code";
        out.push(
          `<details class="code-block"><summary>🔧 ${escHtml(preview)}…</summary>` +
          `<pre><code>${escHtml(codeLines.join("\n"))}</code></pre></details>`
        );
        inCode = false;
      }
      continue;
    }
    if (inCode) { codeLines.push(line); continue; }

    // Tables
    if (line.startsWith("|")) {
      if (!inTable) {
        if (inUl) { out.push("</ul>"); inUl = false; }
        out.push('<table><thead>');
        const cells = line.split("|").slice(1, -1).map(c => `<th>${inlineHtml(c.trim())}</th>`).join("");
        out.push(`<tr>${cells}</tr></thead><tbody>`);
        inTable = true;
        i++; // skip separator row
        continue;
      } else {
        const cells = line.split("|").slice(1, -1).map(c => `<td>${inlineHtml(c.trim())}</td>`).join("");
        out.push(`<tr>${cells}</tr>`);
        continue;
      }
    } else if (inTable) {
      out.push("</tbody></table>");
      inTable = false;
    }

    // Headings
    const h3 = line.match(/^### (.+)/);
    const h2 = line.match(/^## (.+)/);
    const h1 = line.match(/^# (.+)/);
    if (h3) { if (inUl) { out.push("</ul>"); inUl = false; } out.push(`<h3>${inlineHtml(h3[1])}</h3>`); continue; }
    if (h2) { if (inUl) { out.push("</ul>"); inUl = false; } out.push(`<h2>${inlineHtml(h2[1])}</h2>`); continue; }
    if (h1) { if (inUl) { out.push("</ul>"); inUl = false; } out.push(`<h1>${inlineHtml(h1[1])}</h1>`); continue; }

    // Numbered list (1. 2. 3.)
    const oli = line.match(/^\d+\.\s+(.+)/);
    if (oli) {
      if (inUl) { out.push("</ul>"); inUl = false; }
      out.push(`<li class="step">${inlineHtml(oli[1])}</li>`);
      continue;
    }

    // Bullet list
    const li = line.match(/^[-*] (.+)/);
    if (li) {
      if (!inUl) { out.push("<ul>"); inUl = true; }
      out.push(`<li>${inlineHtml(li[1])}</li>`);
      continue;
    } else if (inUl && line.trim() === "") {
      out.push("</ul>"); inUl = false;
    } else if (inUl) {
      out.push("</ul>"); inUl = false;
    }

    // Horizontal rule
    if (line.match(/^---+$/)) { out.push("<hr>"); continue; }

    // Blank line
    if (line.trim() === "") { out.push(""); continue; }

    // Paragraph
    out.push(`<p>${inlineHtml(line)}</p>`);
  }
  if (inCode) out.push("</code></pre>");
  if (inTable) out.push("</tbody></table>");
  if (inUl) out.push("</ul>");
  return out.join("\n");
}

function inlineHtml(s: string): string {
  return escHtml(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
}

function buildSkillsJson(): string {
  const data: Record<string, { name: string; description: string; tools: string; body: string; category: string }> = {};
  for (const s of SKILLS) {
    data[s.name] = {
      name: s.skillName,
      description: s.description,
      tools: s.tools,
      body: s.body,
      category: s.category,
    };
  }
  return JSON.stringify(data);
}

// Thứ tự theo quy trình dựng video thực tế
const PREMIERE_ORDER = [
  // --- Setup ---
  "premiere-project-setup",
  "premiere-asset-library",
  "premiere-stock-fetch",
  "premiere-offline-proxy-workflow",
  // --- Style & Hub ---
  "premiere-video-editing",
  "premiere-style-showcase",
  "premiere-style-presenter",
  "premiere-style-tvc",
  // --- Dựng thô ---
  "premiere-cut-rhythm",
  "premiere-multicam",
  "premiere-speed-ramp",
  "premiere-transitions",
  // --- Hiệu ứng & Motion ---
  "premiere-motion-effects",
  "premiere-effects-palette",
  "premiere-captions",
  // --- Color ---
  "premiere-color-grading",
  "premiere-exposure-rescue",
  "premiere-shot-matching-advanced",
  // --- Audio ---
  "premiere-audio-post",
  "premiere-sound-design",
  // --- Graphics ---
  "premiere-graphics-mogrt",
  // --- QC & Xuất ---
  "premiere-stabilization-qc",
  "premiere-quality-gates",
  "premiere-export-delivery",
  // --- Rescue & Reference ---
  "premiere-rescue-footage",
  "premiere-decision-support",
];

const AE_ORDER = [
  "ae-hub",
  "ae-onboarding",
  "ae-from-idea",
  "ae-motion",
  "ae-expressions",
  "ae-compositing",
  "ae-3d",
  "ae-color",
  "ae-render",
  "ae-troubleshoot",
  "ae-glossary",
];

const CROSS_ORDER = [
  "speech-to-text",
  "background-removal",
];

function sortByOrder(skills: typeof SKILLS, order: string[]): typeof SKILLS {
  const map = new Map(skills.map(s => [s.name, s]));
  const sorted = order.map(n => map.get(n)).filter((s): s is typeof SKILLS[0] => !!s);
  // Append bất kỳ skill nào chưa có trong order list
  const inOrder = new Set(order);
  skills.filter(s => !inOrder.has(s.name)).forEach(s => sorted.push(s));
  return sorted;
}

export function buildSkillsPage(): string {
  const premiere = sortByOrder(SKILLS.filter(s => s.category === "premiere"), PREMIERE_ORDER);
  const ae = sortByOrder(SKILLS.filter(s => s.category === "ae"), AE_ORDER);
  const cross = sortByOrder(SKILLS.filter(s => s.category === "cross-app"), CROSS_ORDER);

  // Tên hiển thị tiếng Việt cho từng skill
  const DISPLAY_NAMES: Record<string, string> = {
    "premiere-project-setup":          "1. Tạo project",
    "premiere-asset-library":          "2. Kho tài nguyên",
    "premiere-stock-fetch":            "3. Tìm stock footage",
    "premiere-offline-proxy-workflow": "4. Proxy & offline media",
    "premiere-video-editing":          "5. Hub dựng video",
    "premiere-style-showcase":         "6. Style A — Showcase/Unboxing",
    "premiere-style-presenter":        "7. Style B — Review có MC",
    "premiere-style-tvc":              "8. Style C — TVC/Branding",
    "premiere-cut-rhythm":             "9. Cắt ghép theo nhịp",
    "premiere-multicam":               "10. Multicam — nhiều camera",
    "premiere-speed-ramp":             "11. Speed ramp & slow-motion",
    "premiere-transitions":            "12. Hiệu ứng chuyển cảnh",
    "premiere-motion-effects":         "13. Motion & hiệu ứng hình ảnh",
    "premiere-effects-palette":        "14. Bảng hiệu ứng nâng cao",
    "premiere-captions":               "15. Phụ đề & caption",
    "premiere-color-grading":          "16. Chỉnh màu",
    "premiere-exposure-rescue":        "17. Cứu footage cháy/tối",
    "premiere-shot-matching-advanced": "18. Đồng bộ màu giữa camera",
    "premiere-audio-post":             "19. Xử lý âm thanh",
    "premiere-sound-design":           "20. Sound design & mix",
    "premiere-graphics-mogrt":         "21. Đồ hoạ & MOGRT",
    "premiere-stabilization-qc":       "22. Chống rung & QC",
    "premiere-quality-gates":          "23. Kiểm tra trước xuất",
    "premiere-export-delivery":        "24. Xuất file & giao hàng",
    "premiere-rescue-footage":         "⚠ Cứu footage hỏng",
    "premiere-decision-support":       "📋 Bảng tham chiếu",
    "ae-hub":                          "1. Hub After Effects",
    "ae-onboarding":                   "2. Bắt đầu với AE",
    "ae-from-idea":                    "3. Từ ý tưởng → MOGRT",
    "ae-motion":                       "4. Keyframe & chuyển động",
    "ae-expressions":                  "5. Expressions (code động)",
    "ae-compositing":                  "6. Ghép lớp & Track Matte",
    "ae-3d":                           "7. Camera 3D & đèn",
    "ae-color":                        "8. Chỉnh màu trong AE",
    "ae-render":                       "9. Xuất file từ AE",
    "ae-troubleshoot":                 "🔧 Xử lý sự cố AE",
    "ae-glossary":                     "📖 Từ điển thuật ngữ AE",
    "speech-to-text":                  "🎙 Chuyển giọng nói → văn bản",
    "background-removal":              "✂ Tách nền video",
  };

  function skillItem(s: typeof SKILLS[0]): string {
    const label = DISPLAY_NAMES[s.name] || s.name;
    return `<div class="skill-item" data-name="${escHtml(s.name)}" onclick="selectSkill('${escHtml(s.name)}')">${escHtml(label)}</div>`;
  }

  function section(title: string, badge: string, items: typeof SKILLS): string {
    if (!items.length) return "";
    return `
      <div class="section-label"><span class="badge ${badge}">${escHtml(title)}</span></div>
      ${items.map(skillItem).join("\n")}`;
  }

  // Pre-render all skill bodies server-side
  const rendered: Record<string, string> = {};
  for (const s of SKILLS) {
    rendered[s.name] = mdToHtml(s.body);
  }

  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>TGLT Skills — Bản đồ kỹ năng AI Video Editing</title>
<style>
:root{
  --ink:#1b1f24; --muted:#6b7280; --line:#e5e7eb; --bg:#f5f6f8; --card:#fff;
  --accent:#5b5bd6; --green:#0a7d33; --red:#d33; --sidebar:#fff;
  --pre-bg:#1e1e2e; --pre-fg:#cdd6f4;
}
*{box-sizing:border-box;margin:0;padding:0}
body{font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--ink);height:100vh;display:flex;flex-direction:column}
.topbar{background:var(--accent);color:#fff;padding:12px 20px;display:flex;align-items:center;gap:12px;flex-shrink:0}
.topbar h1{font-size:16px;font-weight:700}
.topbar span{font-size:12px;opacity:.75}
.main{display:flex;flex:1;overflow:hidden}
.sidebar{width:260px;flex-shrink:0;background:var(--sidebar);border-right:1px solid var(--line);overflow-y:auto;padding:12px 0}
.search-wrap{padding:0 12px 10px}
.search-wrap input{width:100%;padding:7px 10px;border:1px solid var(--line);border-radius:8px;font:inherit;background:var(--bg)}
.search-wrap input:focus{outline:2px solid var(--accent);outline-offset:-1px}
.section-label{padding:14px 14px 4px;font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.05em}
.badge{display:inline-block;padding:2px 8px;border-radius:6px;font-size:11px;font-weight:600}
.b-premiere{background:#eef0ff;color:#4040c0}
.b-ae{background:#e7f3ff;color:#1a6fb0}
.b-cross{background:#f0fdf4;color:#166534}
.skill-item{padding:7px 16px;cursor:pointer;font-size:13px;border-left:3px solid transparent;transition:all .1s}
.skill-item:hover{background:#f3f4f6}
.skill-item.active{background:#eef0ff;border-left-color:var(--accent);color:var(--accent);font-weight:600}
.content{flex:1;overflow-y:auto;padding:28px 32px}
.welcome{max-width:640px;margin:40px auto;text-align:center;color:var(--muted)}
.welcome h2{font-size:22px;color:var(--ink);margin-bottom:8px}
.skill-header{margin-bottom:20px;padding-bottom:16px;border-bottom:1px solid var(--line)}
.skill-header h2{font-size:20px;font-weight:700;margin-bottom:6px}
.skill-meta{display:flex;gap:10px;flex-wrap:wrap;align-items:center;font-size:12px;color:var(--muted)}
.skill-desc{background:#f8f9ff;border:1px solid #e0e3ff;border-radius:10px;padding:14px 16px;margin-bottom:20px;font-size:13px;line-height:1.6;white-space:pre-wrap}
.skill-body h1{font-size:18px;font-weight:700;margin:24px 0 10px;color:var(--ink)}
.skill-body h2{font-size:15px;font-weight:700;margin:20px 0 8px;color:var(--ink);padding-bottom:4px;border-bottom:1px solid var(--line)}
.skill-body h3{font-size:13px;font-weight:700;margin:16px 0 6px;color:var(--ink)}
.skill-body p{margin:4px 0 8px;line-height:1.6}
.skill-body ul{margin:6px 0 10px 20px}
.skill-body li{margin:3px 0}
.skill-body pre{background:var(--pre-bg);color:var(--pre-fg);border-radius:10px;padding:14px 16px;overflow-x:auto;font-size:12.5px;line-height:1.5;margin:10px 0}
.skill-body code{background:#f0f1f5;padding:1px 5px;border-radius:4px;font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.skill-body pre code{background:none;padding:0;font-size:12.5px;color:inherit}
.skill-body table{width:100%;border-collapse:collapse;margin:10px 0;font-size:13px}
.skill-body th{text-align:left;padding:8px 10px;background:#f5f6f8;border:1px solid var(--line);font-weight:600;font-size:12px;color:var(--muted)}
.skill-body td{padding:7px 10px;border:1px solid var(--line);vertical-align:top}
.skill-body strong{font-weight:700}
.skill-body a{color:var(--accent)}
.skill-body hr{border:none;border-top:1px solid var(--line);margin:16px 0}
.skill-body br{display:block;height:4px;content:""}
.skill-body li.step{list-style:decimal;margin:4px 0}
.code-block{border:1px solid var(--line);border-radius:8px;margin:10px 0;overflow:hidden}
.code-block summary{padding:8px 12px;cursor:pointer;font-size:12px;color:var(--muted);background:#f8f9fa;user-select:none}
.code-block summary:hover{background:#f0f1f5}
.code-block pre{margin:0;border-radius:0;border-top:1px solid var(--line)}
.skill-vname{font-size:13px;color:var(--muted);font-weight:400;margin-top:2px}
@media(max-width:640px){
  .sidebar{width:200px}
  .content{padding:16px}
}
</style>
</head>
<body>
<div class="topbar">
  <div>
    <h1>TGLT Skills</h1>
  </div>
  <span>Bản đồ kỹ năng AI Video Editing — ${SKILLS.length} skills</span>
</div>
<div class="main">
  <div class="sidebar">
    <div class="search-wrap">
      <input type="search" id="search" placeholder="Tìm skill…" oninput="filterSkills(this.value)">
    </div>
    <div id="sidebar-content">
      ${section("Premiere Pro", "b-premiere", premiere)}
      ${section("After Effects", "b-ae", ae)}
      ${section("Cross-app", "b-cross", cross)}
    </div>
  </div>
  <div class="content" id="content">
    <div class="welcome">
      <h2>Chọn một skill để xem chi tiết</h2>
      <p>Thư viện gồm <strong>${SKILLS.length} skills</strong> cho Premiere Pro, After Effects và các công cụ hỗ trợ.<br>Dùng thanh tìm kiếm hoặc click vào tên skill bên trái.</p>
    </div>
  </div>
</div>
<script>
const SKILLS_DATA = ${buildSkillsJson()};
const RENDERED = ${JSON.stringify(rendered)};
const DISPLAY_NAMES = ${JSON.stringify(Object.fromEntries(
  Object.entries({
    "premiere-project-setup":"1. Tạo project","premiere-asset-library":"2. Kho tài nguyên",
    "premiere-stock-fetch":"3. Tìm stock footage","premiere-offline-proxy-workflow":"4. Proxy & offline media",
    "premiere-video-editing":"5. Hub dựng video","premiere-style-showcase":"6. Style A — Showcase/Unboxing",
    "premiere-style-presenter":"7. Style B — Review có MC","premiere-style-tvc":"8. Style C — TVC/Branding",
    "premiere-cut-rhythm":"9. Cắt ghép theo nhịp","premiere-multicam":"10. Multicam — nhiều camera",
    "premiere-speed-ramp":"11. Speed ramp & slow-motion","premiere-transitions":"12. Hiệu ứng chuyển cảnh",
    "premiere-motion-effects":"13. Motion & hiệu ứng hình ảnh","premiere-effects-palette":"14. Bảng hiệu ứng nâng cao",
    "premiere-captions":"15. Phụ đề & caption","premiere-color-grading":"16. Chỉnh màu",
    "premiere-exposure-rescue":"17. Cứu footage cháy/tối","premiere-shot-matching-advanced":"18. Đồng bộ màu giữa camera",
    "premiere-audio-post":"19. Xử lý âm thanh","premiere-sound-design":"20. Sound design & mix",
    "premiere-graphics-mogrt":"21. Đồ hoạ & MOGRT","premiere-stabilization-qc":"22. Chống rung & QC",
    "premiere-quality-gates":"23. Kiểm tra trước xuất","premiere-export-delivery":"24. Xuất file & giao hàng",
    "premiere-rescue-footage":"⚠ Cứu footage hỏng","premiere-decision-support":"📋 Bảng tham chiếu",
    "ae-hub":"1. Hub After Effects","ae-onboarding":"2. Bắt đầu với AE",
    "ae-from-idea":"3. Từ ý tưởng → MOGRT","ae-motion":"4. Keyframe & chuyển động",
    "ae-expressions":"5. Expressions (code động)","ae-compositing":"6. Ghép lớp & Track Matte",
    "ae-3d":"7. Camera 3D & đèn","ae-color":"8. Chỉnh màu trong AE",
    "ae-render":"9. Xuất file từ AE","ae-troubleshoot":"🔧 Xử lý sự cố AE",
    "ae-glossary":"📖 Từ điển thuật ngữ AE","speech-to-text":"🎙 Chuyển giọng nói → văn bản",
    "background-removal":"✂ Tách nền video",
  })
))};

function selectSkill(name) {
  document.querySelectorAll('.skill-item').forEach(el => el.classList.remove('active'));
  const item = document.querySelector(\`.skill-item[data-name="\${name}"]\`);
  if (item) { item.classList.add('active'); item.scrollIntoView({block:'nearest'}); }

  const s = SKILLS_DATA[name];
  if (!s) return;
  const catLabel = {premiere:'Premiere Pro',ae:'After Effects','cross-app':'Cross-app'}[s.category] || s.category;
  const catBadge = {premiere:'b-premiere',ae:'b-ae','cross-app':'b-cross'}[s.category] || '';
  const vname = DISPLAY_NAMES[name] || '';

  document.getElementById('content').innerHTML = \`
    <div class="skill-header">
      <h2>\${esc(vname || name)}</h2>
      \${vname ? \`<div class="skill-vname">\${esc(name)}</div>\` : ''}
      <div class="skill-meta" style="margin-top:8px">
        <span class="badge \${catBadge}">\${esc(catLabel)}</span>
      </div>
    </div>
    <div class="skill-desc">\${esc(s.description)}</div>
    <div class="skill-body">\${RENDERED[name] || ''}</div>
  \`;
  window.scrollTo && document.getElementById('content').scrollTo(0,0);
}

function esc(s){ const d=document.createElement('div'); d.textContent=s; return d.innerHTML; }

function filterSkills(q) {
  q = q.toLowerCase();
  document.querySelectorAll('.skill-item').forEach(el => {
    const name = el.dataset.name || '';
    const desc = (SKILLS_DATA[name]?.description || '').toLowerCase();
    el.style.display = (!q || name.includes(q) || desc.includes(q)) ? '' : 'none';
  });
}

// Auto-select đầu tiên nếu load xong
window.addEventListener('DOMContentLoaded', () => {
  const first = document.querySelector('.skill-item');
  if (first) selectSkill(first.dataset.name);
});
</script>
</body>
</html>`;
}
