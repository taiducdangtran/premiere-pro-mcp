# Kế hoạch: Build kỹ năng & tool còn thiếu

> **✅ HOÀN THÀNH 2026-05-25 — HEAD v1.2.63 (465 tools, commit 0e37496)**

**Context:** HEAD v1.2.62 (459 tools). Bug backlog empty. P0 suite exhausted (BLOCKED by Adobe API). Mục tiêu session này: (1) fix symlink skills broken/thiếu, (2) tạo skill mới tglt-effects-palette, (3) update 3 skill cũ, (4) ship 6 compose tools từ B5-B/B4-1, (5) stock expansion Icons8+Pixabay, (6) ghi vào BACKLOG. Không có item nào cần spike API mới — tất cả build trên tool đã verify-live.

## Kết quả thực tế (2026-05-25)

| Phase | Kế hoạch | Kết quả |
|---|---|---|
| 1 — Symlinks | Fix 2 symlink broken | ✅ DONE — tglt-ae-from-idea + tglt-asset-library |
| 2 — tglt-effects-palette | Tạo skill mới | ✅ DONE — 11 recipe nhóm (Mosaic, Echo, Posterize, Basic 3D, Track Matte, Wipe…) |
| 3 — Update 3 skills | tglt-motion-effects + color-grading + transitions | ✅ DONE — Distort group, Quick Grade, Reveal effects |
| 4 — 6 compose tools | rescue_exposure, smooth_judder, shot_match_to_reference, batch_relink_media, auto_create_proxies, extend apply_mc_look | ✅ DONE — 459 → 465 tools |
| 5a — Icons8 adapter | src/lib/stock/icons8.ts | ✅ DONE — source="icons8", type="photo", prefix "3d"/"ios"/"fluent" |
| 5b — Pixabay bypass | curl-impersonate subprocess | ✅ DONE — execFileSync curl, falls back to system curl, re-added sfx/music auto-route |
| 6 — file-bridge retry | pollForResponse retry-on-parse-error | ✅ DONE — 50ms backoff single retry |
| 7 — BACKLOG update | Mark DONE, tool count | ✅ DONE — B4-1, B5-B, B5-E, B6-1/2/3/4, robustness crossed off |

**Phase 7 spikes (deferred, không block):**
- B3-1 Blend Mode enum probe — vẫn pending
- B4-3 Face Detection spike — vẫn pending

---

---

## Phase 1 — Fix skill symlinks (~10 min, zero code)

**Vấn đề phát hiện khi plan:**
| Skill | SKILL.md | Global symlink | Trạng thái |
|---|---|---|---|
| `tglt-ae-from-idea` | ✅ repo | ❌ không có | Không invoke được |
| `tglt-asset-library` | ✅ repo | ❌ broken → /Volumes/Hi | Lỗi khi /Volumes không mount |

**Action:**
```bash
# Fix tglt-ae-from-idea — tạo symlink mới
ln -sf /Users/tai.ddtran/premiere-pro-mcp/.claude/skills/tglt-ae-from-idea \
       /Users/tai.ddtran/.claude/skills/tglt-ae-from-idea

# Fix tglt-asset-library — trỏ lại vào repo thay vì /Volumes/Hi
ln -sf /Users/tai.ddtran/premiere-pro-mcp/.claude/skills/tglt-asset-library \
       /Users/tai.ddtran/.claude/skills/tglt-asset-library
```

**Verify:** `/Users/tai.ddtran/.claude/skills/tglt-ae-from-idea/SKILL.md` readable.

---

## Phase 2 — Tạo skill mới: `tglt-effects-palette` (~1.5h)

**File cần tạo:**
- `premiere-pro-mcp/.claude/skills/tglt-effects-palette/SKILL.md`
- Symlink: `~/.claude/skills/tglt-effects-palette`
- Update: `premiere-pro-mcp/.claude/skills/TGLT-SKILL-LIBRARY.md` (thêm 1 dòng)
- Update: `premiere-pro-mcp/.claude/skills/tglt-video-editing/SKILL.md` (mention tglt-effects-palette)

**Nội dung skill** — 10 recipe nhóm effect từ spreadsheet TGLT:

| Nhóm | Effects | Recipe key |
|---|---|---|
| Generate | Ramp, 4-Color Gradient | Background solid cho text overlay / TVC — áp trên Black Video layer |
| Stylize + Noise | Mosaic, Noise | Mosaic 16×16 che mặt/logo; Noise 5-8% film grain trên adj layer V_top |
| Time | Echo, Posterize Time | Echo ghost trail TVC (echo_time=-0.067s, num=4); Posterize 12fps catwalk |
| Perspective | Basic 3D | Nghiêng màn hình sản phẩm (swivel 15°, tilt 10°) cho product mockup |
| Keying | Track Matte Key | V1=clip, V2=matte content → apply_track_matte_key(matte_track=2) |
| Transform effect | Edge Feather, Flip H/V | Mờ biên 30px; flip ngang B-roll tránh đơn điệu |
| Color quick-grade | Levels, Invert, B&W+Tint | Levels flash; B&W+Tint mono brand; Invert âm bản |
| Transition effects | Gradient Wipe, Linear Wipe | Reveal animation — wipe-in text/product |
| Video | Timecode Burn-in | Áp trên transparent video layer full sequence — QC review |
| Burn-in & Shape | Circle, Clip Name | Circle overlay tròn; Clip Name burn-in QC |

**Triggers:** "che mặt", "mosaic", "nền gradient", "ghost trail", "catwalk", "âm bản", "lật B-roll", "timecode review", "nghiêng 3D", "film grain"

---

## Phase 3 — Update 3 skill cũ (~1h tổng)

### 3a. `tglt-motion-effects` — Distort group + Warp constraint (~30 min)
**File:** `premiere-pro-mcp/.claude/skills/tglt-motion-effects/SKILL.md`

Thêm vào section "Distort":
- `apply_mirror` — gương đối xứng
- `apply_spherize` — gương lồi/fisheye
- `apply_lens_distortion` — undo barrel distortion GoPro
- `apply_sharpen` — lấy lại nét (Amount 30-60)
- **⚠️ Constraint Warp Stabilizer:** không stack effect khác trên cùng clip → pre-comp hoặc nested sequence

### 3b. `tglt-color-grading` — Quick-grade section (~20 min)
**File:** `premiere-pro-mcp/.claude/skills/tglt-color-grading/SKILL.md`

Thêm section "Quick Grade (non-Lumetri)":
- Flash 1-frame: `apply_levels` White Input→180
- Tăng sáng nhanh: `apply_brightness_contrast` +20/+15
- Trắng đen + tone brand: `apply_black_white` → `apply_tint`
- Warm/cool wash nhanh: `apply_tint` (khi deadline tight)
- Midtone lift: `apply_gamma_correction` Gamma 1.2–1.4

### 3c. `tglt-transitions` — Reveal effects + Obsolete note (~15 min)
**File:** `premiere-pro-mcp/.claude/skills/tglt-transitions/SKILL.md`

Thêm:
- Section "Reveal effects (effect, không phải transition type)": Gradient Wipe + Linear Wipe
- Note: Channel Mixer, Color Balance HLS/RGB là Obsolete trên 26.2.2 → BLOCKED.md

---

## Phase 4 — 6 Compose tools từ B5-B + B4-1 (~7h)

Tất cả compose từ tool đã verify-live — không cần spike. Mỗi tool ~1-1.5h code + smoke test.

| Tool | Compose từ | File | Effort |
|---|---|---|---|
| `beautify_presenter_v2` | extend `apply_mc_look` + `apply_unsharp_mask` + `set_lumetri_vignette` + re-apply guard | `src/tools/effects.ts:2472` | ~1.5h |
| `rescue_exposure` | `color_correct` + Lumetri Basic delta (direction: under/over) | `src/tools/effects.ts` | ~1h |
| `smooth_judder` | `set_clip_time_interpolation` + `apply_pixel_motion_blur` | `src/tools/effects.ts` | ~1h |
| `shot_match_to_reference` | `copy_effect_values` từ ref clip (Lumetri Creative) → target_ids[] | `src/tools/effects.ts` | ~1h |
| `batch_relink_media` | loop `find_items_by_media_path` + `relink_media` per item | `src/tools/media.ts` | ~1h |
| `auto_create_proxies` | `manage_proxies` over bin items (bin_id?, preset) | `src/tools/export.ts` | ~1h |

**Verify gate mỗi tool:** smoke test trên Premiere 26.2.2 sandbox sequence.
**Tool count delta:** +6 → 459 → 465.

**`beautify_presenter_v2` spec chi tiết (B4-1):**
```typescript
// params mới thêm vào apply_mc_look:
add_detail_pass?: boolean   // default true — chain Unsharp Mask threshold cao (~20)
add_vignette?: boolean      // default false — set_lumetri_vignette amount=-1.0/midpoint=0.5
// re-apply guard: check clip.components cho Camera Blur tồn tại → mutate Percent Blur
//                instead of applyEffect (tránh stack duplicate)
```

---

## Phase 5 — Stock expansion: Icons8 + Pixabay (~5-6h)

### 5a. Icons8 adapter (~3h)
**File mới:** `src/lib/stock/icons8.ts`
**Modify:** `src/tools/stock.ts` — thêm Icons8 vào provider chain
**API:** `api.icons8.com` (free static tier, attribution required)
**Use case:** icons + 3D illustrations cho UI/infographic Style A
**Triggers in skill:** "icon", "biểu tượng", "3D illustration", "infographic icon"

### 5b. Pixabay bypass (~2-3h)
**File:** `src/lib/stock/pixabay.ts` — switch HTTP stack từ Node fetch → `curl-impersonate` (subprocess)
**Memory:** [pixabay-cloudflare-block](/Users/tai.ddtran/.claude/projects/-Users-tai-ddtran-premiere-pro-mcp/memory/pixabay-cloudflare-block.md) — documented pattern
**Approach:** `execSync("curl-impersonate-chrome ...")` hoặc `curl --impersonate chrome116`
**Verify gate:** stock_search "background music" → Pixabay results (không bị 403).

---

## Phase 6 — Robustness nhỏ (~30 min)

**file-bridge `pollForResponse` retry-on-parse-error**
- **File:** `src/bridge/file-bridge.ts`
- **Pattern:** khi `JSON.parse` throw → single retry sau 50ms backoff → nếu vẫn fail thì rethrow
- **Why:** CEP writer race condition có thể gây partial-read JSON ở file polling
- **Scope:** thêm ~5 dòng vào `pollForResponse`

---

## Phase 7 — Spikes sau code (không block phases trên)

| Spike | Effort | Expected |
|---|---|---|
| B3-1: Blend Mode enum mapping — probe `OptionList` trên 26.2.2 | 30 min | Build lookup table → document vào `set_blend_mode` + memory |
| B4-3: Face Detection API — probe `clip.detectFaces/faceTracker` | 30 min | Likely BLOCKED như B0-1/B0-2; → BLOCKED.md nếu confirm |

---

## BACKLOG.md updates

Sau khi build, update `docs/plans/BACKLOG.md`:

1. **Move to DONE:** B6-1/B6-2/B6-3/B6-4 (skill updates)
2. **Move to DONE:** B5-B (6 compose tools)  
3. **Move to DONE:** B5-E Icons8 + Pixabay (stock expansion)
4. **Move to DONE:** Adjacent robustness (file-bridge retry)
5. **Add B3-1 result** vào inline note hoặc DONE.md
6. **Add B4-3 spike result** → DONE hoặc BLOCKED.md
7. **Tool count update** dòng đầu BACKLOG.md: 459 → 465

---

## Thứ tự build khuyến nghị

```
Phase 1 (symlinks, 10 min)
  → Phase 2 (tglt-effects-palette skill, 1.5h)
  → Phase 3 (update 3 skill cũ, 1h)
  → Phase 4 (6 compose tools, 7h) ← có thể chia làm 2 session
  → Phase 5 (stock expansion, 5-6h)
  → Phase 6 (robustness, 30 min)
  → Phase 7 (spikes, 1h)
```

**Estimated total:** ~16-17h (3-4 session làm việc)

---

## Critical files

| File | Action |
|---|---|
| `~/.claude/skills/tglt-ae-from-idea` | CREATE symlink |
| `~/.claude/skills/tglt-asset-library` | FIX symlink |
| `premiere-pro-mcp/.claude/skills/tglt-effects-palette/SKILL.md` | CREATE |
| `premiere-pro-mcp/.claude/skills/tglt-motion-effects/SKILL.md` | UPDATE |
| `premiere-pro-mcp/.claude/skills/tglt-color-grading/SKILL.md` | UPDATE |
| `premiere-pro-mcp/.claude/skills/tglt-transitions/SKILL.md` | UPDATE |
| `premiere-pro-mcp/.claude/skills/TGLT-SKILL-LIBRARY.md` | UPDATE (+1 skill) |
| `src/tools/effects.ts:2472` | EXTEND `apply_mc_look` |
| `src/tools/effects.ts` | ADD rescue_exposure, smooth_judder, shot_match_to_reference |
| `src/tools/media.ts` | ADD batch_relink_media |
| `src/tools/export.ts` | ADD auto_create_proxies |
| `src/lib/stock/icons8.ts` | CREATE |
| `src/lib/stock/pixabay.ts` | MODIFY (switch HTTP stack) |
| `src/tools/stock.ts` | UPDATE (add Icons8 provider) |
| `src/bridge/file-bridge.ts` | UPDATE (retry-on-parse-error) |
| `docs/plans/BACKLOG.md` | UPDATE (move items to DONE) |
