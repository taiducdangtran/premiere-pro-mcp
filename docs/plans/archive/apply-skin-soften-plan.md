# Plan — `apply_skin_soften` MCP tool

## Context

User vừa gỡ Beauty Box plugin (~$199 USD/license) để tiết kiệm chi phí cho workflow video TGLT (Thế Giới Lọc Tổng / Điện Giải). Nhu cầu mịn da MC trong các video Style B (Presenter Review) và Style A (TVC/Showcase có MC dẫn ngắn) vẫn còn — cần giải pháp **native Premiere effects only**, 0 đồng, MCP automation đầy đủ, không phải vẽ mask thủ công.

Reconnaissance cho thấy mục tiêu ban đầu (auto-elliptical mask trên Gaussian Blur) **không khả thi** trên Premiere 26.2.2: toàn bộ mask API (`addMask`, `setMaskPath`, `setMaskFeather`) đã bị Adobe gỡ — verified spike 2026-05-23, document tại [docs/bugs/BLOCKED.md:18-29](../../premiere-pro-mcp/docs/bugs/BLOCKED.md#L18). Workaround duy nhất khả thi là `apply_crop_mask` (rectangular) hoặc `apply_track_matte_key` (referencing matte trên track khác). Cả 2 đều không auto-track mặt MC khi MC di chuyển → vùng mask cố định hở patch.

Quyết định pivot (user confirm): **không mask gì cả**, dùng Gaussian Blur full-frame trên clip duplicate ở V+1 với opacity thấp 25–50%. Đây là kỹ thuật **frequency separation lite**: lớp blur làm da mịn (vùng tone đồng nhất), clip gốc V1 giữ chi tiết mắt-môi-tóc qua opacity gap. Phông cũng được softlight nhẹ — phù hợp aesthetic "sạch hiện đại" của TGLT (depth-of-field giả).

## Scope

Thêm 1 MCP tool `apply_skin_soften(node_id, intensity?)` vào premiere-pro-mcp. Pure orchestration của 3 primitive có sẵn: `insertClip` + Gaussian Blur + Opacity. Không dependency mới, không hook external. Bump version 1.2.60 → 1.2.61.

## Files to modify

| File | Change |
|---|---|
| [src/tools/effects.ts](../../premiere-pro-mcp/src/tools/effects.ts) | Thêm `apply_skin_soften` ngay sau `apply_skin_tone_smoothing` (line ~1123) |
| [package.json](../../premiere-pro-mcp/package.json) | Bump `version` từ `1.2.60` → `1.2.61` |
| [.claude/skills/tglt-motion-effects/SKILL.md](../../premiere-pro-mcp/.claude/skills/tglt-motion-effects/SKILL.md) | Thay đoạn "Beauty Box (mịn da)" → "`apply_skin_soften` (native Premiere, 0 đồng) — preset light/normal/heavy" |
| [docs/plans/BACKLOG.md](../../premiere-pro-mcp/docs/plans/BACKLOG.md) | Thêm entry verify gate v1.2.61 |

## Reusable existing patterns (KHÔNG viết lại)

- **Idempotency check** + **effect add** + **property iterate setValue**: [src/tools/effects.ts:1093-1112](../../premiere-pro-mcp/src/tools/effects.ts#L1093) (`apply_skin_tone_smoothing` — copy gần như nguyên xi cho Gaussian Blur)
- **Duplicate clip to V+1 with new-nodeId capture**: [src/tools/timeline.ts:482-509](../../premiere-pro-mcp/src/tools/timeline.ts#L482) (`duplicate_clip` — inline cùng pattern: snapshot `beforeIds` → `seq.insertClip` → diff)
- **buildToolScript + sendCommand + bridgeOptions**: pattern chung của mọi handler trong effects.ts
- **Opacity intrinsic component**: tồn tại sẵn trên clip.components, tìm `displayName === "Opacity"` (1 trong số properties default cùng với Motion / Time Remapping). Đã có `set_clip_opacity` chứng minh API workable.
- **`__findClipForMutation` + `__findClip` + `__getQEClip` helpers**: chuẩn pattern bridge — [src/tools/timeline.ts:472](../../premiere-pro-mcp/src/tools/timeline.ts#L472), [src/tools/effects.ts:1084-1089](../../premiere-pro-mcp/src/tools/effects.ts#L1084)

## Implementation outline

```ts
apply_skin_soften: {
  description:
    "Native Premiere skin softening — frequency-separation lite. Duplicates clip to V+1, applies Gaussian Blur, blends via Opacity. " +
    "Replacement cho Beauty Box plugin (paid), 100% native effects, 0 đồng. " +
    "Preset: light (radius 12, opacity 25%), normal (radius 20, opacity 35%), heavy (radius 30, opacity 50%). " +
    "KHÔNG mask (Premiere 26.2.2 mask API gone, see BLOCKED.md). Background nhận softlight nhẹ — desirable depth-of-field. " +
    "Precondition: V+1 cần trống ở khoảng thời gian của clip nguồn, hoặc add_track thêm 1 track trước (giống `duplicate_clip` semantics).",
  parameters: {
    type: "object",
    properties: {
      node_id: { type: "string", description: "Node ID of the source video clip on V1 (or any lower track)" },
      intensity: {
        type: "string",
        enum: ["light", "normal", "heavy"],
        description: "Preset cường độ. Default 'normal'. light=mịn rất nhẹ; normal=mịn vừa cho review; heavy=closeup beauty.",
      },
    },
    required: ["node_id"],
  },
  handler: async (args) => {
    const presets = {
      light:  { blur: 12, opacity: 25 },
      normal: { blur: 20, opacity: 35 },
      heavy:  { blur: 30, opacity: 50 },
    };
    const p = presets[args.intensity ?? "normal"];

    const script = buildToolScript(`
      app.enableQE();
      var qeSeq = qe.project.getActiveSequence();
      if (!qeSeq) return __error("No active sequence (QE)");
      var __fc = __findClipForMutation("${escapeForExtendScript(args.node_id)}");
      if (!__fc.ok) return __fc.error;
      var src = __fc.result;
      if (src.trackType !== "video") return __error("Skin soften is video-only");

      // ---- Step 1: duplicate clip to V+1 (mirror duplicate_clip:482-509) ----
      var seq = app.project.activeSequence;
      var projectItem = src.clip.projectItem;
      if (!projectItem) return __error("Cannot find source project item");

      var newTrackIndex = src.trackIndex + 1;
      var destTrack = seq.videoTracks[newTrackIndex];
      if (!destTrack) return __error("Track V" + (newTrackIndex+1) + " doesn't exist. Call add_track first.");

      var beforeIds = {};
      for (var bi = 0; bi < destTrack.clips.numItems; bi++) beforeIds[destTrack.clips[bi].nodeId] = true;
      seq.insertClip(projectItem, src.clip.start.ticks, newTrackIndex, newTrackIndex);

      var newClipNodeId = null;
      var newClip = null;
      for (var ai = 0; ai < destTrack.clips.numItems; ai++) {
        var nc = destTrack.clips[ai];
        if (!beforeIds[nc.nodeId]) { newClipNodeId = nc.nodeId; newClip = nc; break; }
      }
      if (!newClip) return __error("Duplicate insertClip succeeded but new clip not found in track");

      // ---- Step 2: apply Gaussian Blur to the new (top) clip ----
      var qeNewTrack = qeSeq.getVideoTrackAt(newTrackIndex);
      // map newClip to qeClip via index
      var qeNewClip = null;
      for (var qi = 0; qi < qeNewTrack.numItems; qi++) {
        // QE track item .name + .start tick match
        // (reuse __getQEClip pattern if exposed for this purpose — see effects.ts:1088)
      }
      if (!qeNewClip) return __error("Could not resolve QE wrapper for new clip");

      var eff = qe.project.getVideoEffectByName("Gaussian Blur");
      if (!eff || !eff.name) return __error("Gaussian Blur effect not found");
      qeNewClip.addVideoEffect(eff);

      // ---- Step 3: set Blurriness + Repeat Edge Pixels ----
      for (var j = 0; j < newClip.components.numItems; j++) {
        var comp = newClip.components[j];
        if (comp.displayName === "Gaussian Blur") {
          for (var pp = 0; pp < comp.properties.numItems; pp++) {
            var pr = comp.properties[pp];
            if (pr.displayName === "Blurriness") pr.setValue(${p.blur}, true);
            if (pr.displayName === "Repeat Edge Pixels") pr.setValue(true, true);
          }
        }
        if (comp.displayName === "Opacity") {
          for (var pp2 = 0; pp2 < comp.properties.numItems; pp2++) {
            var pr2 = comp.properties[pp2];
            if (pr2.displayName === "Opacity") pr2.setValue(${p.opacity}, true);
          }
        }
      }

      return __result({
        applied: true,
        originalClipName: src.clip.name,
        newClipNodeId: newClipNodeId,
        newTrackIndex: newTrackIndex,
        intensity: "${args.intensity ?? "normal"}",
        blurriness: ${p.blur},
        opacity: ${p.opacity},
        note: "Render preview để xác nhận tone. Adjust intensity nếu da quá mịn / không đủ mịn."
      });
    `);
    return sendCommand(script, bridgeOptions);
  },
}
```

**Lưu ý implementation:** Pseudo-code trên có 1 chỗ TODO — resolve `qeNewClip` từ vừa-mới-insert. Đây là known pattern, kiểm tra cách `duplicate_clip` không cần QE clip (nó chỉ insertClip rồi return). Trong khi `apply_skin_tone_smoothing` cần QE clip để gọi `addVideoEffect`. Nên: SAU khi insertClip → re-run `__findClip(newClipNodeId)` → `__getQEClip(result)` để resolve. Trick này codebase đã làm ở chỗ khác — confirm trong implementation phase.

## Live probe BEFORE building (mandatory per [[spike-must-include-live-probe]])

Chạy qua `execute_extendscript` trên Premiere 26.2.2 đang live, KHÔNG ship code cho tới khi 4 assertion sau pass:

1. **Gaussian Blur effect resolvable**: `qe.project.getVideoEffectByName("Gaussian Blur")` → object với `.name === "Gaussian Blur"`, không undefined.
2. **Property names verified**: Apply Gaussian Blur lên sandbox clip → loop `comp.properties` → assert có property với `displayName === "Blurriness"` và `displayName === "Repeat Edge Pixels"`.
3. **Opacity intrinsic settable**: Loop `clip.components` → tìm `displayName === "Opacity"` → loop `properties` → set property tên `"Opacity"` → read-back giá trị → match.
4. **insertClip V+1 không tồn tại behavior**: Tạo sequence test với 1 track V1, gọi `seq.insertClip(item, 0, 1, 1)` → assert behavior (throws? auto-creates track? silently no-ops?) → document trong tool error message.

Nếu bất kỳ assertion fail → cập nhật plan trước khi viết code (đặc biệt nếu property names khác).

## Verify gate (sau khi build, trước khi commit)

Test workflow trên project user đang mở ("Sequence dựng official", 4K UHD, Premiere 26.2.2):

1. Duplicate sequence ra "Test_skin_soften_v1261" (giữ sequence gốc nguyên).
2. Trên duplicate, target clip C7958.MP4 (presenter shot dài nhất 23.4s, nodeId mới qua `get_sequence_structure`).
3. Confirm V+1 trống ở khoảng thời gian đó qua `get_sequence_structure`.
4. Run `apply_skin_soften(node_id=<C7958 nodeId>, intensity="normal")`.
5. Assert response: `{applied: true, newClipNodeId: <id>, blurriness: 20, opacity: 35}`.
6. `list_clip_effects(newClipNodeId)` → assert có Gaussian Blur với Blurriness=20, Repeat Edge Pixels=true; Opacity=35.
7. Visual check: `extract_frame_from_source(<newClipNodeId>, time=10s)` → Read tool multimodal → confirm bằng mắt da mịn rõ hơn clip gốc.
8. Idempotency: chạy lại `apply_skin_soften` lần 2 trên cùng clip nguồn → quan sát behavior (sẽ tạo 1 duplicate NỮA trên V+2 — đây là hành vi expected; document trong description).
9. Test 3 preset light / normal / heavy → match blur+opacity values.
10. Cleanup: xoá test sequence + 3 duplicate clips.

Verify pass → commit + push. Memory `sprint-status-post-v1255` cần update bump version v1.2.61.

## Out of scope (defer hoặc reject)

| Out-of-scope item | Lý do |
|---|---|
| Track Matte Key ellipse variant | Build phức tạp (4 effect, 2 track mới); ellipse không auto-track mặt → fixed mask ugly hơn no-mask. Reject. |
| Lumetri HSL Secondary keyed on skin | HSL Secondary key-range picker không expose ES — BLOCKED.md §"Other limitations". |
| Animation opacity over time | Advanced ergonomics, không thuộc v1. Editor có thể keyframe manual qua `add_keyframe` sau apply. |
| AI-based face tracking | Cần ML model, vượt scope ExtendScript bridge. Khuyến nghị user mua Cosmo II nếu cần auto-tracking. |
| Color correction pass kèm theo | Beauty Box có nhưng TGLT workflow tách rời qua `tglt-color-grading` skill. |
| Per-clip auto add_track nếu V+1 đầy | v1 yêu cầu V+1 trống (honest-fail message); auto-add_track logic nâng tool complexity quá cao cho v1. Add-on cho v1.2.62 nếu user phản hồi cần. |

## Risk register

| Risk | Mitigation |
|---|---|
| `Blurriness` displayName khác trên 26.2.2 | Live probe step #2 verify trước build |
| V+1 đã có clip overlap → insertClip overwrite hoặc ripple | Honest-fail check trong handler: nếu destTrack có clip phủ khoảng `[src.start, src.end]` → return `__error` rõ ràng. Hoặc fallback: tự `addVideoTrack` rồi insert vào track mới (cao cấp hơn — quyết định trong implementation). |
| `seq.insertClip` failed silently on V+1 non-existent | Step "if (!destTrack) return __error" đã handle |
| Opacity property name conflict (component name "Opacity" có property cũng tên "Opacity") | Đã thấy pattern xử lý ở apply_skin_tone_smoothing — match cả component lẫn property displayName |
| Memory `sprint-status-post-v1255` ghi v1.2.55 nhưng package.json đã v1.2.60 | Update sprint memory sau khi bump v1.2.61 |

## Out-of-band tasks sau khi merge

- Update memory `sprint-status-post-v1255` → rename `sprint-status-post-v1261`, ghi v1.2.61 ship apply_skin_soften
- Cập nhật `tglt-motion-effects/SKILL.md` recipe section: "Mịn da MC" giờ là 1-call `apply_skin_soften(intensity=...)` không còn cần Beauty Box plugin
- (Optional v1.2.62) auto-add-track variant nếu user phản hồi muốn

---

## Pre-flight checklist (trước khi gõ phím code)

| Check | Cách verify | Expected |
|---|---|---|
| Repo clean state | `git status` | Chỉ có 6 modified file đã biết từ session (BACKLOG, BLOCKED, SKILL.md, package.json, server.ts, TGLT-SKILL-LIBRARY) + 8 untracked skill folders. Không có file lạ. |
| Premiere 26.2.2 đang chạy | `ps aux \| grep "Adobe Premiere Pro"` | 1 process Premiere Pro 2026 |
| MCP bridge alive | `mcp__premiere-pro__ping` | Pong với `mcpServerVersion: 1.2.59` (kế tiếp sẽ bump 60→61) |
| User project mở | `get_active_sequence` | "Sequence dựng official" — 4K UHD, 7 video tracks |
| Test sandbox sequence ready | `list_sequences` | Có "Sequence source gốc" (3 track V) — dùng làm sandbox cho live probe, không đụng vào "Sequence dựng official" |
| Branch | `git branch --show-current` | `main` (không có feature branch convention trong repo này) |

---

## Phase-by-phase execution timeline

### Phase 0 — Live probe (read-only on Premiere, 5 min)

Chạy 4 ExtendScript probe qua `execute_extendscript`. KHÔNG ship code cho tới khi tất cả pass. Code đầy đủ ở §"Live probe scripts" dưới.

**Decision gate:** Nếu `Blurriness` property name khác → cập nhật plan + presets mapping. Nếu mask API "bất ngờ restored" trên 26.2.2 → vẫn không pivot, vì user đã chọn no-mask path.

### Phase 1 — Code (~30 min)

1. Edit [src/tools/effects.ts](../../premiere-pro-mcp/src/tools/effects.ts) — chèn `apply_skin_soften` ngay sau handler `apply_skin_tone_smoothing` (sau dòng 1123).
2. Edit [package.json](../../premiere-pro-mcp/package.json) — `"version": "1.2.60"` → `"1.2.61"`.
3. `npm run build` trong `premiere-pro-mcp/` — TS compile → dist/.
4. User reconnects MCP trong Premiere bridge panel (memory [[mcp-stale-process-pattern]]: build không tự reload).
5. `ping` lại → confirm `mcpServerVersion: 1.2.61`.

### Phase 2 — Verify gate (~15 min)

Thực hiện 10 step ở §"Verify gate" trên. Mỗi step có pass/fail rõ ràng — nếu fail → quay lại Phase 1.

### Phase 3 — Skill + doc updates (~10 min)

1. Edit [.claude/skills/tglt-motion-effects/SKILL.md](../../premiere-pro-mcp/.claude/skills/tglt-motion-effects/SKILL.md) — xem §"Skill SKILL.md diff" dưới.
2. Edit [docs/plans/BACKLOG.md](../../premiere-pro-mcp/docs/plans/BACKLOG.md) — xem §"BACKLOG entry" dưới.
3. Update memory file — xem §"Memory update" dưới.

### Phase 4 — Commit + push (~5 min)

Single commit, format theo precedent commit `93ff1c5` / `bb233b5`:
```
v1.2.61: apply_skin_soften — native Beauty Box replacement

- Add `apply_skin_soften(node_id, intensity)` orchestrator: dup-to-V+1 +
  Gaussian Blur (Blurriness, Repeat Edge Pixels=true) + Opacity blend.
- Presets light/normal/heavy mapping to (12,25%) / (20,35%) / (30,50%).
- No mask (Premiere 26.2.2 mask API BLOCKED — full-frame blur intentional
  for frequency-separation skin smoothing + DOF-feel background softlight).
- Update tglt-motion-effects skill to recommend native tool over paid plugin.

Co-Authored-By: Claude Opus 4.7 <noreply@anthropic.com>
```

Push to `origin/main` chỉ KHI user confirm. NEVER auto-push (per CLAUDE.md guidance).

---

## Live probe scripts (full code, copy-paste ready)

### Probe #1 — Gaussian Blur resolvable

```javascript
app.enableQE();
var eff = qe.project.getVideoEffectByName("Gaussian Blur");
if (!eff) return __error("Gaussian Blur not found in effect catalog");
return __result({
  found: true,
  effectName: eff.name,
  effectType: typeof eff,
  hasAddVideoEffect: typeof eff.name === "string"
});
```

**Pass criteria:** `{ found: true, effectName: "Gaussian Blur" }`.

### Probe #2 — Apply Gaussian Blur on sandbox clip + enumerate properties

```javascript
app.enableQE();
var qeSeq = qe.project.getActiveSequence();
if (!qeSeq) return __error("No active sequence");

// Pick FIRST video clip on V1 in current sequence as sandbox target
var seq = app.project.activeSequence;
if (!seq || !seq.videoTracks[0] || seq.videoTracks[0].clips.numItems === 0) {
  return __error("Need at least 1 clip on V1 of active sequence");
}
var clip = seq.videoTracks[0].clips[0];
var qeTrack = qeSeq.getVideoTrackAt(0);
var qeClip = qeTrack.getItemAt(0);

// Add Gaussian Blur
var eff = qe.project.getVideoEffectByName("Gaussian Blur");
qeClip.addVideoEffect(eff);

// Enumerate properties
var found = null;
var propNames = [];
for (var j = 0; j < clip.components.numItems; j++) {
  var c = clip.components[j];
  if (c.displayName === "Gaussian Blur") {
    found = c;
    for (var p = 0; p < c.properties.numItems; p++) {
      propNames.push(c.properties[p].displayName);
    }
    break;
  }
}

// Cleanup probe artifact
if (found && qeClip.removeEffects) qeClip.removeEffects();

return __result({
  componentFound: !!found,
  propertyNames: propNames,
  expectedBlurriness: propNames.indexOf("Blurriness") !== -1,
  expectedRepeatEdge: propNames.indexOf("Repeat Edge Pixels") !== -1,
  hint: "Run on 'Sequence source gốc' sandbox, NOT 'Sequence dựng official'"
});
```

**Pass criteria:** `{ expectedBlurriness: true, expectedRepeatEdge: true }`. Sai một trong hai → update preset code dùng exact name.

⚠️ **Cleanup risk:** `qeClip.removeEffects()` xoá TẤT CẢ effect — chỉ chạy trên sandbox sequence không có effect đáng giá. An toàn nhất: chạy trên duplicate của "Sequence source gốc". Probe chỉ probe, user sẽ Cmd+Z nếu cleanup không complete.

### Probe #3 — Opacity intrinsic settable

```javascript
app.enableQE();
var seq = app.project.activeSequence;
if (!seq || !seq.videoTracks[0] || seq.videoTracks[0].clips.numItems === 0) {
  return __error("Need at least 1 clip on V1");
}
var clip = seq.videoTracks[0].clips[0];

var beforeValue = null;
var afterValue = null;
for (var j = 0; j < clip.components.numItems; j++) {
  var c = clip.components[j];
  if (c.displayName === "Opacity") {
    for (var p = 0; p < c.properties.numItems; p++) {
      if (c.properties[p].displayName === "Opacity") {
        beforeValue = c.properties[p].getValue();
        c.properties[p].setValue(42, true);  // test value
        afterValue = c.properties[p].getValue();
        c.properties[p].setValue(beforeValue, true);  // restore
        break;
      }
    }
    break;
  }
}

return __result({
  beforeValue: beforeValue,
  testValue: 42,
  afterValue: afterValue,
  settable: afterValue === 42,
  restored: true
});
```

**Pass criteria:** `{ settable: true, afterValue: 42 }`.

### Probe #4 — insertClip on non-existent V+1 behavior

```javascript
app.enableQE();
var seq = app.project.activeSequence;
if (!seq) return __error("No active sequence");

var v1 = seq.videoTracks[0];
if (!v1 || v1.clips.numItems === 0) return __error("Need clip on V1");
var clip = v1.clips[0];
var item = clip.projectItem;
if (!item) return __error("No projectItem");

var trackCount = seq.videoTracks.numTracks;
var nonExistentIdx = trackCount + 5;  // far past last track
var destTrack = seq.videoTracks[nonExistentIdx];

var threwError = false;
var errorMsg = null;
try {
  seq.insertClip(item, clip.start.ticks, nonExistentIdx, nonExistentIdx);
} catch (e) {
  threwError = true;
  errorMsg = e.toString();
}

var trackCountAfter = seq.videoTracks.numTracks;

return __result({
  destTrackExistedBefore: !!destTrack,
  threwError: threwError,
  errorMessage: errorMsg,
  trackAutoCreated: trackCountAfter > trackCount,
  trackCountBefore: trackCount,
  trackCountAfter: trackCountAfter
});
```

**Pass criteria:** Determine behavior. Cập nhật error message trong handler tương ứng. Có 3 outcomes có thể:
- (a) throws → handler check `destTrack` trước rồi `return __error`.
- (b) auto-creates track → handler có thể an tâm gọi và tin tưởng V+1 sẽ có.
- (c) silently no-ops → handler PHẢI check trước (option a code path).

---

## qeNewClip resolution pattern (giải TODO trong pseudocode)

Sau `seq.insertClip`, lookup QE clip wrapper cho new clip. Pattern chuẩn từ codebase:

```javascript
// Resolve qe clip wrapper for the freshly-inserted clip.
// After insertClip, newClip is the DOM TrackItem; we need its QE counterpart
// to call addVideoEffect. Use __findClip(newClipNodeId) → __getQEClip(result).
var resolved = __findClip(newClipNodeId);
if (!resolved) return __error("Newly-inserted clip not findable by nodeId");
var qeNewClip = __getQEClip(resolved);
if (!qeNewClip) return __error("QE wrapper not resolvable for new clip");
// Now qeNewClip.addVideoEffect(eff) works.
```

`__findClip` re-scans cả sequence cho nodeId → trả `{clip, trackIndex, clipIndex, trackType}`. `__getQEClip` map sang `qeSeq.getVideoTrackAt(trackIndex).getItemAt(clipIndex)`. Pattern này dùng ở [src/tools/effects.ts:1084-1089](../../premiere-pro-mcp/src/tools/effects.ts#L1084) — copy nguyên xi.

---

## Sample API calls & response shapes

### Default call (normal preset)

**Request:**
```json
{
  "node_id": "000f46ca"
}
```

**Success response:**
```json
{
  "applied": true,
  "originalClipName": "C7958.MP4",
  "newClipNodeId": "000f4730",
  "newTrackIndex": 1,
  "intensity": "normal",
  "blurriness": 20,
  "opacity": 35,
  "note": "Render preview để xác nhận tone. Adjust intensity nếu da quá mịn / không đủ mịn.",
  "dialogSuppression": { ... }
}
```

### Heavy preset (closeup)

**Request:**
```json
{
  "node_id": "000f4453",
  "intensity": "heavy"
}
```

**Success response:** identical shape, `intensity: "heavy"`, `blurriness: 30`, `opacity: 50`.

### Error: source not on video track

```json
{
  "error": "Skin soften is video-only"
}
```

### Error: V+1 doesn't exist

```json
{
  "error": "Track V2 doesn't exist. Call add_track first."
}
```

(Indices in error message are 1-based UI numbering for user friendliness, internal 0-based.)

---

## Preset values — calibration rationale

| Preset | Blurriness | Opacity | Use case | Rationale |
|---|---|---|---|---|
| `light` | 12 | 25% | TVC ngắn, presenter xuất hiện 5–10s | Da nhuần nhẹ, nhìn không thấy hiệu ứng. Phông gần như giữ nguyên. |
| `normal` | 20 | 35% | Review/explainer dài, talking-head trung-cận | Mức "Smooth Skin Normal" tương đương Beauty Box default. Đa số editor TGLT đẩy đây. |
| `heavy` | 30 | 50% | Closeup mặt (Style B presenter), beauty/cosmetic | Da rõ ràng mịn, phông softlight rõ. Style B HuyDuong chuộng cường độ này. |

Cơ sở: Beauty Box 6.0.3 default "Smoothing Amount" = 20 (đã verify từ session trước). Chuyển sang Gaussian Blur radius cần lớn hơn vì:
- Beauty Box dùng frequency-separation tinh vi + skin-tone matching → 20 đủ rất mịn
- Gaussian Blur blur cả frame → cần opacity gap để giữ chi tiết → radius 12–30 + opacity 25–50% mới đạt độ mịn tương đương

Verify-gate visual check (step #7) sẽ xác nhận. Nếu Heavy quá mạnh / Light không thấy → adjust trong follow-up commit (không phải bug).

---

## Skill SKILL.md diff (chính xác)

File: [.claude/skills/tglt-motion-effects/SKILL.md](../../premiere-pro-mcp/.claude/skills/tglt-motion-effects/SKILL.md)

Tìm dòng có "Beauty Box (mịn da)" hoặc tương tự — thay bằng:

```markdown
### Mịn da MC (skin soften) — KHÔNG cần plugin

**Tool:** `apply_skin_soften(node_id, intensity?)` — native Premiere, 0 đồng,
thay thế Beauty Box ($199 USD). MCP tool có sẵn từ v1.2.61.

**Preset cường độ:**
- `light` (radius 12, opacity 25%) — TVC ngắn presenter xuất hiện vài giây
- `normal` (radius 20, opacity 35%) — review/explainer dài (default)
- `heavy` (radius 30, opacity 50%) — closeup beauty/cosmetic (Style B HuyDuong)

**Cơ chế:** Frequency-separation lite. Duplicate clip lên V+1, áp Gaussian Blur
full-frame, opacity 25–50%. Da mịn (vùng tone đồng nhất), mắt-môi-tóc giữ chi
tiết qua opacity gap. Phông nhận softlight nhẹ → depth-of-field giả, hợp aesthetic
"sạch hiện đại" TGLT.

**Precondition:** Track V+1 cần trống ở khoảng thời gian của clip nguồn. Nếu
đầy → `add_track` thêm 1 track trước.

**KHÔNG mask:** Premiere 26.2.2 đã gỡ mask API (xem BLOCKED.md). Auto-mask
không tracking mặt MC khi MC di chuyển → patch lệch xấu hơn no-mask. Nếu cần
mask elliptical chính xác bám mặt → mua Magic Bullet Cosmo II (Apple Silicon
native, ~$199) hoặc vẽ mask thủ công trong Premiere UI.
```

(Cập nhật cũng search-replace "Beauty Box (mịn da)" trong description frontmatter
để skill triggers vẫn match khi user nói "làm mịn da".)

---

## BACKLOG entry (chính xác)

File: [docs/plans/BACKLOG.md](../../premiere-pro-mcp/docs/plans/BACKLOG.md)

Thêm vào section "Verify gates" hoặc tương đương:

```markdown
### v1.2.61 — apply_skin_soften (verify gate)

- **Ship:** `apply_skin_soften(node_id, intensity?)` orchestrator — dup-V+1 +
  Gaussian Blur (Blurriness preset, Repeat Edge Pixels) + Opacity blend.
- **Presets:** light (12/25%), normal (20/35%), heavy (30/50%).
- **No mask** (Premiere 26.2.2 mask API BLOCKED — full-frame intentional).
- **Verify on host 26.2.2:**
  - [ ] Live probe Phase 0 (4 assertions) pass
  - [ ] apply with `intensity="normal"` returns `{applied: true, newClipNodeId, blurriness: 20, opacity: 35}`
  - [ ] `list_clip_effects` confirms Gaussian Blur present on V+1 clip
  - [ ] Visual frame-extract confirms da softer than V1 source
  - [ ] 3 presets light/normal/heavy match documented values
  - [ ] Honest-fail message khi V+1 không tồn tại
- **Out-of-scope:** Track Matte ellipse, HSL Secondary, animation, AI face track.
  Auto-add-track defer v1.2.62.
- **Driver:** Replace Beauty Box plugin uninstalled by user 2026-05-24.
```

---

## Memory update (sau khi ship + verify)

File: `~/.claude/projects/-Users-tai-ddtran-premiere-pro-mcp/memory/sprint-status-post-v1255.md`

Rename → `sprint-status-post-v1261.md`. Replace nội dung:

```markdown
---
name: sprint-status-post-v1261
description: Session-continuity snapshot post-v1.2.61. HEAD = apply_skin_soften shipped. Read first on resume.
metadata:
  type: project
---

**Date:** 2026-05-24
**HEAD:** v1.2.61

**Just shipped:** `apply_skin_soften` — native Beauty Box replacement.
Duplicate-to-V+1 + Gaussian Blur + Opacity. 3 presets (light/normal/heavy).
No mask (Premiere 26.2.2 mask API BLOCKED). Verify gate passed on
"Sequence dựng official" with C7958 presenter clip.

**Context:** User uninstalled paid Beauty Box plugin earlier session. Built
free MCP-native alternative. Driver: TGLT video workflow cost savings.

**How to apply:** When user mentions "mịn da", "skin soften", "beauty",
"thay thế Beauty Box" — use `apply_skin_soften(node_id, intensity)`. Default
intensity "normal" works for most review video. Use "heavy" for closeup.

**Next actionable:** None on this sprint. v1.2.62 candidates:
auto-add-track variant if V+1 occupied, intensity as 0-100 number,
clip-range mask via Premiere UI manual workflow doc.

Related: [[spike-must-include-live-probe]], [[mcp-stale-process-pattern]].
```

Đồng thời update `MEMORY.md` index line: `[Sprint status post v1.2.55](sprint-status-post-v1255.md)` → `[Sprint status post v1.2.61](sprint-status-post-v1261.md)` — version number + filename + description.

---

## Rollback procedure (nếu verify gate fail)

Nếu Phase 2 verify gate fail trên 1 assertion → root-cause + fix forward, KHÔNG rollback. Nếu fail nghiêm trọng (clip mất, sequence corrupt):

```bash
cd /Users/tai.ddtran/premiere-pro-mcp
git diff src/tools/effects.ts            # confirm scope of change
git checkout src/tools/effects.ts         # revert handler add
git checkout package.json                 # revert version bump
npm run build                             # rebuild dist
# User reconnects MCP → ping confirms back to 1.2.60
```

Premiere project rollback: trong Premiere UI, Cmd+Z liên tục cho đến khi duplicate clip biến mất, hoặc xoá test sequence ("Test_skin_soften_v1261") qua MCP `delete_sequence`.

---

## Future v1.2.62 candidates (DEFER, không build sprint này)

1. **`auto_add_track: boolean`** — nếu V+1 không trống/không tồn tại, tự `addVideoTrack` rồi insert.
2. **`intensity: number 0-100`** thay vì enum — flexible mapping `blur = floor(intensity * 0.3) + 5`, `opacity = floor(intensity * 0.5) + 10`. Backward-compat: vẫn accept "light"/"normal"/"heavy".
3. **`color_correction: boolean`** — chain Lumetri Color → đẩy "Faded Film" + slight saturation gain cho tone "glow" Beauty Box-style.
4. **`copy_audio: boolean`** — duplicate audio channel kèm theo (mặc định không, vì skin soften thuần video).
5. **Companion `remove_skin_soften(node_id)`** — tìm Gaussian Blur trên V+1 và unlink, hoặc xoá clip duplicate hoàn toàn.
