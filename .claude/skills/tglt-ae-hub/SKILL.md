---
version: 1.0.0
name: tglt-ae-hub
description: |
  Hub điều hướng cho thư viện kỹ năng After Effects MCP của TGLT — 141 tool
  AE, đúc kết từ pipeline MOGRT factory phục vụ Premiere Pro. Dùng khi người
  dùng muốn "làm đồ hoạ trong AE", "dựng motion graphic", "tạo MOGRT",
  "animate trong After Effects", "export .mogrt", hoặc chưa rõ cần khâu nào.
  Skill này XÁC ĐỊNH loại tác vụ rồi chỉ sang skill con phù hợp
  (tglt-ae-from-idea, tglt-ae-motion, tglt-ae-onboarding, tglt-ae-troubleshoot,
  tglt-ae-glossary). KHÔNG dùng cho: dựng timeline Premiere (→ tglt-video-editing),
  edit ảnh, tạo video AI (→ higgsfield-generate).
argument-hint: "[mô tả tác vụ hoặc loại đồ hoạ] [đường dẫn project AE nếu có]"
allowed-tools: Bash, Read, Write, Edit, TodoWrite, mcp__ae-mcp__get_project_info, mcp__ae-mcp__list_compositions
---

# TGLT — Hub After Effects MCP

Bộ điều hướng cho 141 tool AE-MCP. Không chứa chi tiết thao tác — chọn đúng
**loại tác vụ** rồi gọi **skill con** hoặc thực thi thẳng.

## Bước 0 — Luôn kiểm tra trước

```
mcp__ae-mcp__get_project_info()
```
- Nếu lỗi / timeout → AE không chạy hoặc CEP panel chưa mở.
  Hướng dẫn: mở AE → menu **Window › Extensions › After Effects MCP** → thử lại.
  Lỗi chi tiết → `tglt-ae-troubleshoot`.
- Nếu `projectPath` == "No project" → nhắc user mở / tạo project AE trước.

---

## Bảng quyết định — dùng skill nào?

| Người dùng muốn gì? | Skill con |
|---|---|
| Làm **MOGRT mới** từ ý tưởng mơ hồ ("làm cái lower-third", "outro CTA") | `tglt-ae-from-idea` |
| **Animate** comp/layer: keyframe, easing, text anim, speed ramp, path | `tglt-ae-motion` |
| Lần đầu dùng AE-MCP, không biết bắt đầu từ đâu | `tglt-ae-onboarding` |
| Lỗi tool / không kết nối / treo / font mất dấu | `tglt-ae-troubleshoot` |
| Hỏi định nghĩa thuật ngữ AE ("comp là gì", "keyframe là sao") | `tglt-ae-glossary` |
| Cần xem MOGRT trong library có gì trước khi build mới | `tglt-asset-library` (Premiere skill, tra catalog) |
| Đặt MOGRT lên timeline Premiere sau khi export từ AE | `tglt-graphics-mogrt` (Premiere skill) |

---

## Bản đồ 141 tool — phân nhóm theo tác vụ

### Nhóm 1 — Project & Composition (nền tảng)
| Tác vụ | Tool |
|---|---|
| Tạo project | `create_project` |
| Tạo comp | `create_composition` |
| Khớp settings với Premiere sequence | `match_premiere_sequence_settings` |
| Sao chép comp | `duplicate_composition` |
| Xoá comp | `delete_composition` |
| Sửa comp (duration, fps, size) | `modify_composition` |
| Thông tin comp hiện tại | `get_composition_info` |
| Danh sách comp | `list_compositions` |
| Mở / đóng / lưu project | `open_project`, `close_project`, `save_project` |
| Nhập footage / folder | `import_footage`, `import_folder` |
| Nhập sequence Premiere | `import_premiere_sequence` |
| Roundtrip từ Premiere | `roundtrip_from_premiere` |
| Tổ chức project | `organize_project_items`, `reduce_project`, `collect_files` |

### Nhóm 2 — Layer (tạo & quản lý)
| Layer | Tool |
|---|---|
| Text | `add_text_layer`, `add_text_layer_advanced`, `add_text_on_path` |
| Shape | `add_shape_layer` |
| Solid | `add_solid_layer` |
| Null | `add_null_layer` |
| Adjustment | `add_adjustment_layer` |
| AV (video/audio) | `add_av_layer` |
| Camera | `add_camera_layer` |
| Light | `add_light_layer` |
| Sửa layer | `modify_layer`, `delete_layer` |
| Thông tin layer | `get_layer_info`, `list_layers`, `get_shape_info` |
| Precompose | `precompose_layers` |
| Replace layer bằng comp | `replace_layer_with_comp` |
| Thay footage | `replace_footage` |
| 3D layer | `set_3d_layer` |
| Freeze frame | `freeze_frame` |

### Nhóm 3 — Animation (keyframe & motion)
| Tác vụ | Tool |
|---|---|
| Đặt keyframe | `set_keyframe`, `set_keyframe_advanced` |
| Xem keyframe | `get_keyframes` |
| Easing auto | `apply_easy_ease` |
| Easing tuỳ chỉnh | `set_temporal_ease` |
| Copy / offset / đảo keyframe | `copy_keyframes`, `offset_keyframes`, `reverse_keyframes` |
| Scale timing | `scale_keyframe_timing` |
| Speed ramp | `add_speed_ramp` |
| Time remap | `time_remap_layer` |
| Animate theo path | `animate_along_path` |
| Motion recipe (bounce/spring/slide/fade) | `apply_motion_recipe` |
| Text animator | `create_text_animator`, `set_text_animator_range`, `text_animator_per_character` |
| → **Chi tiết:** `tglt-ae-motion` | |

### Nhóm 4 — Effects (hiệu ứng)
| Tác vụ | Tool |
|---|---|
| Áp effect bất kỳ | `apply_effect`, `apply_effect_template` |
| Danh sách effects đang dùng | `list_effects` |
| Sửa effect properties | `modify_effect_properties` |
| Xoá / reorder effect | `remove_effect`, `reorder_effects` |
| Copy effects | `copy_effects` |
| Lumetri Color | `apply_lumetri` |
| LUT | `apply_lut` |
| Keylight (green screen) | `apply_keylight` |
| Warp Stabilizer | `apply_warp_stabilizer` |
| Light Wrap | `apply_light_wrap` |
| Edge Feather | `apply_edge_feather_advanced` |
| CC Particle World | `apply_cc_particle_world` |
| Particle Systems II | `apply_particle_systems_ii` |
| Set Matte | `apply_set_matte` |
| Color Finesse workflow | `apply_color_finesse_workflow` |
| Mask | `add_mask` |
| Track Matte | `set_track_matte` |
| 3D Camera Tracker | `add_3d_camera_tracker_effect` |

### Nhóm 5 — Expression
| Tác vụ | Tool |
|---|---|
| Xem / đặt expression | `get_expression`, `set_expression` |
| Bật / tắt expression | `enable_expression` |
| Xoá expression | `remove_expression` |
| Expression template | `apply_expression_template` |
| Expression control | `add_expression_control` |
| Link properties | `link_properties` |

### Nhóm 6 — Motion Graphics & MOGRT
| Tác vụ | Tool |
|---|---|
| Lower Third (v2 brand-aware) | `create_lower_third_v2` |
| Callout (v2 brand-aware) | `create_callout_v2` |
| Title Card | `create_title_card` |
| Logo Reveal | `create_logo_reveal`, `create_logo_reveal_mogrt` |
| End Card MOGRT | `create_end_card_mogrt` |
| Infographic Bar | `create_infographic_bar` |
| Transition | `create_transition` |
| Dual Aspect (16:9 + 9:16) | `create_dual_aspect_mogrt` |
| Validate cho MOGRT export | `validate_for_mogrt_export` |
| Inspect Essential Graphics | `inspect_essential_graphics_panel` |
| Add property vào EG | `add_property_to_essential_graphics` |
| Group MOGRT properties | `group_mogrt_properties` |
| Export MOGRT | `export_as_mogrt` |
| Mogrtify file .aep cũ | `mogrtify_existing_aep` |
| MOGRT controls | `add_mogrt_checkbox`, `add_mogrt_color_picker`, `add_mogrt_dropdown_control`, `add_mogrt_slider_range` |
| → **Full workflow:** `tglt-ae-from-idea` | |

### Nhóm 7 — Brand Kit TGLT
| Tác vụ | Tool |
|---|---|
| Xem brand kit | `get_brand_kit` |
| Áp brand kit (màu, font) | `apply_brand_kit_tglt` |
| Đặt font mặc định | `set_default_font_tglt` |
| Font tiếng Việt an toàn | `set_vietnamese_font_safe` |

### Nhóm 8 — Render & Export
| Tác vụ | Tool |
|---|---|
| Render (output tổng quát) | `render_composition` |
| Render H.264 nâng cao | `render_h264_advanced` |
| Render ProRes | `render_prores` |
| Render DPX/EXR | `render_dpx_exr` |
| Render PNG sequence + alpha | `render_png_sequence_alpha` |
| Render queue batch | `render_queue_batch` |
| Gửi sang AME | `send_to_ame` |
| Xem render presets | `list_render_presets`, `get_output_folder` |

### Nhóm 9 — VFX & Tracking
| Tác vụ | Tool |
|---|---|
| Motion tracker | `add_motion_tracker`, `analyze_motion_track`, `apply_tracker_to_layer` |
| Mocha workflow | `apply_mocha_workflow` |
| Content-Aware Fill workflow | `apply_content_aware_fill_workflow` |
| Voice cleanup chain | `apply_voice_cleanup_chain` |
| Audio ducking | `apply_audio_ducking` |
| Audio levels | `set_audio_levels_keyframes` |
| Camera depth of field | `set_camera_depth_of_field` |

### Nhóm 10 — AI / Premium
| Tác vụ | Tool |
|---|---|
| Motion recipe tự động | `apply_motion_recipe` |
| Subtitle từ transcript | `generate_subtitles_from_transcript` |
| Subtitle từ .srt file | `import_srt_as_text_layers` |
| Gợi ý color grade | `suggest_color_grade` |

### Nhóm 11 — Audit & Library
| Tác vụ | Tool |
|---|---|
| Audit project health | `audit_project_health` |
| Audit effects thiếu | `audit_missing_effects` |
| Audit fonts thiếu | `audit_missing_fonts` |
| Audit library coverage | `audit_library_coverage` |
| Tra MOGRT catalog | `query_tglt_asset_library` |
| Tìm footage thiếu | `find_missing_footage` |
| Probe frame video | `probe_video_frame` |

### Nhóm 12 — Marker & Metadata
| Tác vụ | Tool |
|---|---|
| Marker | `add_composition_marker`, `add_layer_marker`, `get_markers`, `delete_marker` |
| Set work area | `set_work_area` |

---

## Pipeline TGLT chuẩn — AE → MOGRT → Premiere

```
1. Tra catalog MOGRT có sẵn        → query_tglt_asset_library
   Có match → tglt-graphics-mogrt (Premiere)
   Không có → bắt đầu bước 2

2. Tạo comp / lấy comp hiện có     → create_composition hoặc list_compositions
   Khớp dimensions Premiere        → match_premiere_sequence_settings

3. Tạo layers                      → add_text_layer + add_shape_layer + …

4. Animate (nếu cần)               → tglt-ae-motion

5. Áp brand kit TGLT               → apply_brand_kit_tglt

6. Validate trước export           → validate_for_mogrt_export
   Lỗi? → xem errors list, fix (3rd-party effect, font)

7. Expose properties → EG panel    → add_property_to_essential_graphics

8. Export MOGRT                    → export_as_mogrt
   → ~/Documents/ae-mcp-output/mogrt/

9. (Tuỳ chọn) Import vào Premiere  → tglt-graphics-mogrt
```

---

## Xử lý nhanh lỗi thường gặp

| Triệu chứng | Nguyên nhân | Hướng xử lý |
|---|---|---|
| Tool timeout / không phản hồi | CEP panel đóng | Window › Extensions › After Effects MCP |
| `validate_for_mogrt_export` báo lỗi 3rd-party effect | Effect không đi kèm MOGRT | Xoá hoặc thay bằng effect native |
| Font mất dấu tiếng Việt | Font không phải TGLT list | `set_vietnamese_font_safe` |
| `apply_brand_kit_tglt` changeCount = 0 | Không có text/shape layer nào | Tạo layer trước |
| Export MOGRT > 5 phút | Comp nhiều layer hoặc .aep nặng | Dùng `mogrtify_existing_aep` với timeout 300000ms+ |

Chi tiết → `tglt-ae-troubleshoot`.
