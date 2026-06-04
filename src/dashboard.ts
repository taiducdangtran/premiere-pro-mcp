import http from "http";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DashboardOp {
  id: number;
  timestamp: number;
  tool: string;
  label: string;
  detail: string;
  category: "read" | "write" | "export" | "script";
  status: "pending" | "success" | "error";
  resultSummary?: string;
  durationMs?: number;
}

export interface Dashboard {
  start(port: number): Promise<void>;
  startOp(tool: string, params: Record<string, unknown>): number;
  finishOp(id: number, success: boolean, resultSummary?: string, durationMs?: number): void;
}

// ---------------------------------------------------------------------------
// Humanize: tool name + params → Vietnamese readable label + detail
// ---------------------------------------------------------------------------

function humanize(
  tool: string,
  params: Record<string, unknown>
): { label: string; detail: string; category: DashboardOp["category"] } {
  const s = (k: string): string => (params[k] != null ? String(params[k]) : "");
  const n = (k: string): number | null => (params[k] != null ? Number(params[k]) : null);
  const fname = (p: string): string => (p ? p.split(/[/\\]/).pop() ?? p : "");
  const f1 = (v: number | null): string => (v != null ? v.toFixed(1) : "");

  // ── Read-only tools (dim display) ──────────────────────────────────────
  const READ_LABELS: Record<string, string> = {
    ping: "Kiểm tra kết nối",
    get_premiere_state: "Đọc trạng thái Premiere",
    get_project_info: "Đọc thông tin project",
    get_active_sequence: "Đọc sequence hiện tại",
    get_sequence_structure: "Đọc cấu trúc timeline",
    get_timeline_summary: "Tóm tắt timeline",
    list_sequences: "Liệt kê sequences",
    list_sequence_tracks: "Liệt kê tracks",
    get_clip_properties: "Đọc thuộc tính clip",
    get_clip_at_position: "Tìm clip tại vị trí",
    get_selected_clips: "Đọc clips được chọn",
    get_full_project_overview: "Tổng quan project",
    get_full_sequence_info: "Chi tiết sequence",
    get_version_info: "Đọc phiên bản",
    get_effect_properties: "Đọc thuộc tính effect",
    list_available_effects: "Liệt kê effects",
    list_available_transitions: "Liệt kê transitions",
    list_available_audio_effects: "Liệt kê audio effects",
    get_clip_volume: "Đọc âm lượng clip",
    get_keyframes: "Đọc keyframes",
    get_markers: "Đọc markers",
    get_sequence_settings: "Đọc cài đặt sequence",
    get_track_info: "Đọc thông tin track",
    get_timeline_gaps: "Kiểm tra khoảng trống timeline",
    get_playhead_position: "Đọc vị trí playhead",
    get_clip_at_playhead: "Clip tại playhead",
    get_encoder_presets: "Đọc preset xuất",
    list_project_items: "Liệt kê media trong project",
    get_bin_contents: "Nội dung bin",
    get_unused_media: "Tìm media không dùng",
    get_offline_media: "Tìm media offline",
    check_offline_media: "Kiểm tra media offline",
    get_duplicate_media: "Tìm media trùng lặp",
    get_used_media_report: "Báo cáo media đang dùng",
    get_clip_speed: "Đọc tốc độ clip",
    get_clip_transform: "Đọc transform clip",
    get_color_label: "Đọc màu nhãn",
    get_full_clip_info: "Chi tiết clip",
    get_export_file_extension: "Đọc đuôi file xuất",
    get_source_monitor_info: "Đọc source monitor",
    get_target_tracks: "Đọc target tracks",
    get_sequence_in_out_points: "Đọc in/out points",
    get_work_area: "Đọc work area",
    get_workspaces: "Liệt kê workspaces",
    get_all_project_paths: "Đọc đường dẫn project",
    get_render_queue_status: "Trạng thái hàng đợi render",
    get_total_clip_count: "Đếm tổng số clips",
    get_sequence_count: "Đếm sequences",
    get_qe_clip_info: "Đọc QE clip info",
    get_audio_channel_mapping: "Đọc mapping kênh âm",
    list_clip_effects: "Liệt kê effects của clip",
    get_available_mogrts: "Liệt kê MOGRTs",
    get_mogrt_properties: "Đọc thuộc tính MOGRT",
    get_project_scratch_disks: "Đọc scratch disks",
    get_graphics_white_luminance: "Đọc white luminance",
    get_next_edit_point: "Edit point kế tiếp",
    get_linked_items: "Đọc items liên kết",
    get_footage_interpretation: "Đọc interpretation footage",
    get_project_panel_metadata: "Metadata project panel",
    is_work_area_enabled: "Kiểm tra work area",
    has_proxy: "Kiểm tra proxy",
    run_diagnostics: "Chạy chẩn đoán",
    match_frame: "Match frame",
    play_timeline: "Phát timeline",
    stop_playback: "Dừng phát",
    go_to_start: "Về đầu timeline",
    go_to_end: "Đến cuối timeline",
    go_to_in_point: "Đến in point",
    go_to_out_point: "Đến out point",
    go_to_next_edit: "Edit kế tiếp",
    go_to_previous_edit: "Edit trước đó",
    step_forward: "Tiến 1 frame",
    step_backward: "Lùi 1 frame",
    get_clip_markers: "Đọc markers của clip",
    get_sequence_vr_settings: "Đọc VR settings",
    list_sequence_color_spaces: "Liệt kê color spaces",
    list_vr_effects_and_transitions: "Liệt kê VR effects",
    get_color_space: "Đọc color space",
    get_clip_links: "Đọc liên kết clip",
    list_clip_color_space_overrides: "Đọc color space overrides",
    get_item_info: "Đọc thông tin item",
    get_project_item_info: "Đọc thông tin project item",
    get_insertion_bin: "Đọc insertion bin",
    get_mogrt_component: "Đọc MOGRT component",
    get_metadata: "Đọc metadata",
    get_xmp_metadata: "Đọc XMP metadata",
    get_clip_adjustment_layer: "Đọc adjustment layer",
    find_project_item_by_name: "Tìm project item",
    find_items_by_media_path: "Tìm item theo đường dẫn",
    search_project_items: "Tìm kiếm project items",
    get_sequence_markers_by_type: "Markers theo loại",
    get_sequence_hdr_options: "HDR options",
    get_value_at_time: "Giá trị tại thời điểm",
    list_markers: "Liệt kê markers",
    get_clip_pan: "Đọc pan âm thanh",
    inspect_dom_object: "Kiểm tra DOM object",
    get_source_monitor_position: "Vị trí source monitor",
    get_anti_alias_quality: "Đọc anti-alias",
    deselect_all_clips: "Bỏ chọn tất cả",
    select_all_clips: "Chọn tất cả clips",
    invert_selection: "Đảo ngược chọn",
    select_disabled_clips: "Chọn clips bị tắt",
    open_in_source: "Mở trong source monitor",
    close_source_monitor: "Đóng source monitor",
    close_all_source_clips: "Đóng source clips",
    play_source_monitor: "Phát source monitor",
    get_sequence_audio_settings: "Đọc audio settings",
    move_playhead_to_edit: "Di chuyển playhead đến edit",
    get_caption_tracks: "Đọc caption tracks",
    get_captions: "Đọc captions",
    analyze_transcript_gaps: "Phân tích khoảng lặng transcript",
  };

  if (READ_LABELS[tool]) {
    return { label: READ_LABELS[tool], detail: "", category: "read" };
  }

  // ── Script tools ────────────────────────────────────────────────────────
  if (tool === "execute_extendscript") {
    const code = s("script") || s("code");
    return { label: "Chạy ExtendScript", detail: code.slice(0, 50) + (code.length > 50 ? "…" : ""), category: "script" };
  }
  if (tool === "evaluate_expression") {
    const expr = s("expression");
    return { label: "Đánh giá expression", detail: expr.slice(0, 50), category: "script" };
  }

  // ── Export tools ────────────────────────────────────────────────────────
  const EXPORT_LABELS: Record<string, string> = {
    export_sequence: "Xuất video", encode_file: "Encode file",
    encode_project_item: "Encode project item", export_direct: "Xuất trực tiếp",
    export_aaf: "Xuất AAF", export_edl: "Xuất EDL", export_omf: "Xuất OMF",
    export_as_fcp_xml: "Xuất FCP XML", export_as_project: "Xuất dạng project",
    export_captions: "Xuất phụ đề", export_frame: "Xuất khung hình",
    capture_frame: "Chụp khung hình", extract_frame_from_source: "Trích khung từ source",
    start_batch_encode: "Bắt đầu batch encode", add_to_render_queue: "Thêm vào hàng đợi render",
    render_sequence_preview: "Render preview", render_sequence_range: "Render vùng",
    render_clip_in_place: "Render clip tại chỗ",
  };
  if (EXPORT_LABELS[tool]) {
    const out = s("outputFilePath") || s("outputPath") || s("filePath");
    const preset = s("presetName") || s("preset");
    return { label: EXPORT_LABELS[tool], detail: out ? fname(out) : preset, category: "export" };
  }

  // ── Write tools ─────────────────────────────────────────────────────────

  // Transform
  if (tool === "set_clip_opacity") {
    const v = n("opacity"); return { label: "Đặt opacity clip", detail: v != null ? `→ ${v}%` : "", category: "write" };
  }
  if (tool === "set_clip_scale") {
    const v = n("scale") ?? n("scaleX"); return { label: "Đặt tỉ lệ (scale)", detail: v != null ? `→ ${v}%` : "", category: "write" };
  }
  if (tool === "set_uniform_scale") {
    return { label: "Uniform scale", detail: s("scale") ? `→ ${s("scale")}%` : "", category: "write" };
  }
  if (tool === "set_clip_position") {
    const x = n("positionX") ?? n("x"), y = n("positionY") ?? n("y");
    return { label: "Đặt vị trí clip", detail: x != null && y != null ? `→ (${x}, ${y})` : "", category: "write" };
  }
  if (tool === "set_clip_rotation") {
    const v = n("rotation"); return { label: "Xoay clip", detail: v != null ? `→ ${v}°` : "", category: "write" };
  }
  if (tool === "set_clip_transform") { return { label: "Transform clip", detail: "", category: "write" }; }
  if (tool === "set_clip_properties") { return { label: "Đặt thuộc tính clip", detail: "", category: "write" }; }
  if (tool === "set_scale_to_frame_size") { return { label: "Scale vừa khung hình", detail: "", category: "write" }; }
  if (tool === "set_scale_width_height") {
    const w = n("width"), h = n("height");
    return { label: "Đặt kích thước", detail: w && h ? `${w}×${h}` : "", category: "write" };
  }
  if (tool === "set_blend_mode") { return { label: "Blend mode", detail: s("blendMode"), category: "write" }; }
  if (tool === "set_clip_anchor_point") { return { label: "Đặt anchor point", detail: "", category: "write" }; }
  if (tool === "apply_transform") { return { label: "Transform", detail: "", category: "write" }; }
  if (tool === "apply_vector_motion") { return { label: "Vector Motion", detail: "", category: "write" }; }

  // Blur / Sharpen
  if (tool === "apply_gaussian_blur") {
    const v = n("blurriness") ?? n("radius") ?? n("strength");
    return { label: "Gaussian Blur", detail: v != null ? `mờ: ${v}` : "", category: "write" };
  }
  if (tool === "apply_fast_blur") {
    const v = n("blurriness") ?? n("radius");
    return { label: "Fast Blur", detail: v != null ? `mờ: ${v}` : "", category: "write" };
  }
  if (tool === "apply_directional_blur") {
    const parts: string[] = [];
    const a = n("direction"), l = n("blurLength");
    if (a != null) parts.push(`góc: ${a}°`); if (l != null) parts.push(`độ: ${l}`);
    return { label: "Directional Blur", detail: parts.join(", "), category: "write" };
  }
  if (tool === "apply_channel_blur") { return { label: "Channel Blur", detail: "", category: "write" }; }
  if (tool === "apply_compound_blur") { return { label: "Compound Blur", detail: s("maximumBlur") ? `max: ${s("maximumBlur")}` : "", category: "write" }; }
  if (tool === "apply_camera_blur") { return { label: "Camera Blur", detail: "", category: "write" }; }
  if (tool === "apply_pixel_motion_blur") { return { label: "Pixel Motion Blur", detail: "", category: "write" }; }
  if (tool === "apply_sharpen") {
    const v = n("amount") ?? n("sharpness");
    return { label: "Sharpen (làm nét)", detail: v != null ? `độ: ${v}` : "", category: "write" };
  }
  if (tool === "apply_unsharp_mask") { return { label: "Unsharp Mask", detail: n("amount") != null ? `amount: ${n("amount")}` : "", category: "write" }; }

  // Drop shadow / glow
  if (tool === "apply_drop_shadow") {
    const parts: string[] = [];
    const o = n("opacity"), d = n("distance");
    if (o != null) parts.push(`opacity: ${o}%`); if (d != null) parts.push(`khoảng: ${d}`);
    return { label: "Drop Shadow (đổ bóng)", detail: parts.join(", "), category: "write" };
  }
  if (tool === "apply_radial_shadow") { return { label: "Radial Shadow", detail: "", category: "write" }; }
  if (tool === "apply_alpha_glow") { return { label: "Alpha Glow (viền phát sáng)", detail: "", category: "write" }; }
  if (tool === "apply_bevel_alpha") { return { label: "Bevel Alpha", detail: "", category: "write" }; }
  if (tool === "apply_bevel_edges") { return { label: "Bevel Edges (vát cạnh)", detail: "", category: "write" }; }

  // Color
  if (tool === "color_correct") { return { label: "Chỉnh màu (Lumetri)", detail: "", category: "write" }; }
  if (tool === "apply_lut") {
    const v = s("lutName") || s("lutPath") || s("preset");
    return { label: "Áp dụng LUT", detail: v ? fname(v) : "", category: "write" };
  }
  if (tool === "apply_brightness_contrast") {
    const parts: string[] = [];
    const b = n("brightness"), c = n("contrast");
    if (b != null) parts.push(`sáng: ${b}`); if (c != null) parts.push(`contrast: ${c}`);
    return { label: "Brightness & Contrast", detail: parts.join(", "), category: "write" };
  }
  if (tool === "apply_levels") { return { label: "Levels (mức sáng)", detail: "", category: "write" }; }
  if (tool === "apply_tint") { return { label: "Tint (màu sắc)", detail: s("amount") ? `${s("amount")}%` : "", category: "write" }; }
  if (tool === "apply_invert") { return { label: "Đảo màu (Invert)", detail: "", category: "write" }; }
  if (tool === "apply_black_white") { return { label: "Đen trắng", detail: "", category: "write" }; }
  if (tool === "apply_color_replace") { return { label: "Thay màu", detail: "", category: "write" }; }
  if (tool === "apply_color_key") { return { label: "Color Key", detail: "", category: "write" }; }
  if (tool === "apply_luma_key") { return { label: "Luma Key", detail: "", category: "write" }; }
  if (tool === "apply_ultra_key") { return { label: "Ultra Key (green screen)", detail: "", category: "write" }; }
  if (tool === "set_ultra_key_settings") { return { label: "Cài đặt Ultra Key", detail: "", category: "write" }; }
  if (tool === "apply_non_red_key") { return { label: "Non Red Key", detail: "", category: "write" }; }
  if (tool === "set_lumetri_creative") { return { label: "Lumetri Creative", detail: s("look") || "", category: "write" }; }
  if (tool === "set_lumetri_vignette") {
    const v = n("amount"); return { label: "Vignette (viền tối)", detail: v != null ? `lượng: ${f1(v)}` : "", category: "write" };
  }
  if (tool === "set_lumetri_hsl_secondary") { return { label: "Lumetri HSL Secondary", detail: "", category: "write" }; }
  if (tool === "apply_gamma_correction") { return { label: "Gamma Correction", detail: n("gamma") != null ? `gamma: ${f1(n("gamma"))}` : "", category: "write" }; }
  if (tool === "apply_posterize") { return { label: "Posterize", detail: "", category: "write" }; }
  if (tool === "apply_threshold") { return { label: "Threshold", detail: s("level") ? `level: ${s("level")}` : "", category: "write" }; }
  if (tool === "apply_solarize") { return { label: "Solarize", detail: "", category: "write" }; }
  if (tool === "apply_color_emboss") { return { label: "Color Emboss", detail: "", category: "write" }; }
  if (tool === "apply_emboss") { return { label: "Emboss", detail: "", category: "write" }; }
  if (tool === "apply_find_edges") { return { label: "Find Edges", detail: "", category: "write" }; }
  if (tool === "apply_extract") { return { label: "Extract", detail: "", category: "write" }; }
  if (tool === "apply_color_pass") { return { label: "Color Pass", detail: "", category: "write" }; }
  if (tool === "apply_proc_amp") { return { label: "Proc Amp (chỉnh tín hiệu)", detail: "", category: "write" }; }
  if (tool === "apply_asc_cdl") { return { label: "ASC CDL (color grade)", detail: "", category: "write" }; }
  if (tool === "apply_color_space_transform") { return { label: "Chuyển đổi color space", detail: "", category: "write" }; }
  if (tool === "apply_cineon_converter") { return { label: "Cineon Converter", detail: "", category: "write" }; }
  if (tool === "apply_mc_look") { return { label: "Magic Color Look", detail: s("preset") || "", category: "write" }; }
  if (tool === "apply_sdr_conform") { return { label: "SDR Conform", detail: "", category: "write" }; }
  if (tool === "apply_video_limiter") { return { label: "Video Limiter", detail: "", category: "write" }; }
  if (tool === "apply_arithmetic") { return { label: "Arithmetic (toán học màu)", detail: "", category: "write" }; }
  if (tool === "apply_compound_arithmetic") { return { label: "Compound Arithmetic", detail: "", category: "write" }; }
  if (tool === "apply_calculations") { return { label: "Calculations (blend kênh)", detail: "", category: "write" }; }
  if (tool === "shot_match_to_reference") { return { label: "Shot match màu sắc", detail: "", category: "write" }; }
  if (tool === "rescue_exposure") { return { label: "Phục hồi độ phơi sáng", detail: "", category: "write" }; }

  // Distort / Warp
  if (tool === "apply_warp_stabilizer" || tool === "stabilize_clip" || tool === "configure_warp_stabilizer") {
    return { label: "Warp Stabilizer (ổn định)", detail: "", category: "write" };
  }
  if (tool === "stabilize_with_freeze_fallback") { return { label: "Stabilize + freeze fallback", detail: "", category: "write" }; }
  if (tool === "apply_rolling_shutter_repair") { return { label: "Rolling Shutter Repair", detail: "", category: "write" }; }
  if (tool === "apply_lens_distortion" || tool === "apply_lens_distortion_correction") {
    return { label: "Lens Distortion", detail: "", category: "write" };
  }
  if (tool === "apply_corner_pin") { return { label: "Corner Pin (ghim góc)", detail: "", category: "write" }; }
  if (tool === "apply_spherize") { return { label: "Spherize (cầu hóa)", detail: s("amount") ? `${s("amount")}%` : "", category: "write" }; }
  if (tool === "apply_mirror") { return { label: "Mirror (lật gương)", detail: "", category: "write" }; }
  if (tool === "apply_horizontal_flip") { return { label: "Lật ngang", detail: "", category: "write" }; }
  if (tool === "apply_vertical_flip") { return { label: "Lật dọc", detail: "", category: "write" }; }
  if (tool === "apply_offset") { return { label: "Offset (dịch chuyển)", detail: "", category: "write" }; }
  if (tool === "apply_turbulent_displace") { return { label: "Turbulent Displace (méo loạn)", detail: s("amount") ? `lượng: ${s("amount")}` : "", category: "write" }; }
  if (tool === "apply_twirl") { return { label: "Twirl (xoáy)", detail: s("angle") ? `góc: ${s("angle")}°` : "", category: "write" }; }
  if (tool === "apply_wave_warp") { return { label: "Wave Warp (sóng)", detail: "", category: "write" }; }
  if (tool === "apply_magnify") { return { label: "Magnify (phóng to vùng)", detail: s("magnification") ? `×${s("magnification")}` : "", category: "write" }; }
  if (tool === "apply_replicate") { return { label: "Replicate (nhân bản lưới)", detail: "", category: "write" }; }
  if (tool === "apply_basic_3d") { return { label: "Basic 3D", detail: "", category: "write" }; }
  if (tool === "apply_alpha_adjust") { return { label: "Alpha Adjust", detail: "", category: "write" }; }
  if (tool === "apply_remove_matte") { return { label: "Remove Matte", detail: "", category: "write" }; }
  if (tool === "apply_track_matte_key") { return { label: "Track Matte Key", detail: "", category: "write" }; }
  if (tool === "apply_set_matte") { return { label: "Set Matte", detail: "", category: "write" }; }
  if (tool === "apply_solid_composite") { return { label: "Solid Composite", detail: "", category: "write" }; }

  // Generate / Stylize
  if (tool === "apply_lens_flare") { return { label: "Lens Flare (ánh sáng ống kính)", detail: "", category: "write" }; }
  if (tool === "apply_lightning") { return { label: "Lightning (tia sét)", detail: "", category: "write" }; }
  if (tool === "apply_4color_gradient") { return { label: "4-Color Gradient", detail: "", category: "write" }; }
  if (tool === "apply_ramp") { return { label: "Ramp (dải màu)", detail: "", category: "write" }; }
  if (tool === "apply_grid") { return { label: "Grid (lưới)", detail: "", category: "write" }; }
  if (tool === "apply_cell_pattern") { return { label: "Cell Pattern", detail: "", category: "write" }; }
  if (tool === "apply_checkerboard") { return { label: "Checkerboard (bàn cờ)", detail: "", category: "write" }; }
  if (tool === "apply_circle") { return { label: "Circle (hình tròn)", detail: "", category: "write" }; }
  if (tool === "apply_ellipse") { return { label: "Ellipse (hình elip)", detail: "", category: "write" }; }
  if (tool === "apply_paint_bucket") { return { label: "Paint Bucket (đổ màu)", detail: "", category: "write" }; }
  if (tool === "apply_eyedropper_fill") { return { label: "Eyedropper Fill", detail: "", category: "write" }; }
  if (tool === "apply_lighting_effects") { return { label: "Lighting Effects (ánh đèn)", detail: "", category: "write" }; }
  if (tool === "apply_write_on") { return { label: "Write On (vẽ lên)", detail: "", category: "write" }; }
  if (tool === "apply_strobe_light") { return { label: "Strobe Light (đèn nhấp nháy)", detail: n("strobeDuration") != null ? `${f1(n("strobeDuration"))}s` : "", category: "write" }; }
  if (tool === "apply_posterize_time") { return { label: "Posterize Time (giảm FPS)", detail: n("frameRate") != null ? `${n("frameRate")} fps` : "", category: "write" }; }
  if (tool === "apply_mosaic") {
    const h2 = n("horizontalBlocks"), v2 = n("verticalBlocks");
    return { label: "Mosaic (pixel hóa)", detail: h2 && v2 ? `${h2}×${v2}` : "", category: "write" };
  }
  if (tool === "apply_brush_strokes") { return { label: "Brush Strokes (nét cọ)", detail: "", category: "write" }; }
  if (tool === "apply_texturize") { return { label: "Texturize", detail: "", category: "write" }; }
  if (tool === "apply_roughen_edges") { return { label: "Roughen Edges (viền thô)", detail: s("border") ? `viền: ${s("border")}` : "", category: "write" }; }
  if (tool === "apply_echo") { return { label: "Echo (vệt đuôi)", detail: s("numberOfEchoes") ? `${s("numberOfEchoes")} vệt` : "", category: "write" }; }
  if (tool === "apply_noise") {
    const v = n("amount") ?? n("noiseAmount");
    return { label: "Noise (hạt nhiễu)", detail: v != null ? `${v}%` : "", category: "write" };
  }
  if (tool === "apply_noise_hls") { return { label: "Noise HLS", detail: "", category: "write" }; }
  if (tool === "apply_noise_hls_auto") { return { label: "Noise HLS Auto", detail: "", category: "write" }; }
  if (tool === "apply_noise_alpha") { return { label: "Noise Alpha", detail: "", category: "write" }; }
  if (tool === "apply_dust_and_scratches") { return { label: "Dust & Scratches", detail: "", category: "write" }; }
  if (tool === "apply_median_legacy") { return { label: "Median (khử nhiễu)", detail: "", category: "write" }; }
  if (tool === "apply_timecode_burn_in" || tool === "burn_in_timecode") { return { label: "Burn-in timecode", detail: "", category: "write" }; }
  if (tool === "apply_clip_name_burn_in" || tool === "burn_in_metadata") { return { label: "Burn-in thông tin", detail: "", category: "write" }; }
  if (tool === "apply_reduce_interlace_flicker") { return { label: "Giảm nhấp nháy interlace", detail: "", category: "write" }; }
  if (tool === "apply_skin_tone_smoothing") { return { label: "Làm mịn da", detail: "", category: "write" }; }

  // Generic effect
  if (tool === "apply_effect" || tool === "apply_effect_with_properties") {
    return { label: "Áp dụng hiệu ứng", detail: s("effectName") || s("name") || s("effect"), category: "write" };
  }
  if (tool === "remove_effect" || tool === "remove_effect_by_name") {
    return { label: "Xóa hiệu ứng", detail: s("effectName") || s("name") || s("effect"), category: "write" };
  }
  if (tool === "remove_all_effects") { return { label: "Xóa tất cả hiệu ứng", detail: "", category: "write" }; }
  if (tool === "set_effect_enabled" || tool === "batch_enable_disable") {
    return { label: params["enabled"] ? "Bật hiệu ứng" : "Tắt hiệu ứng", detail: s("effectName"), category: "write" };
  }
  if (tool === "set_effect_property" || tool === "modify_effect_properties") {
    const effect = s("effectName") || s("effect");
    const prop = s("propertyName") || s("property");
    const val = s("value");
    return { label: `Chỉnh: ${effect || prop || "effect"}`, detail: val ? `→ ${val}` : "", category: "write" };
  }
  if (tool === "copy_effects" || tool === "copy_effects_between_clips") { return { label: "Sao chép hiệu ứng", detail: "", category: "write" }; }
  if (tool === "copy_effect_values") { return { label: "Sao chép giá trị hiệu ứng", detail: "", category: "write" }; }
  if (tool === "batch_apply_effect") { return { label: "Áp dụng hiệu ứng hàng loạt", detail: s("effectName") || s("name"), category: "write" }; }
  if (tool === "reorder_effects") { return { label: "Sắp xếp lại hiệu ứng", detail: "", category: "write" }; }
  if (tool === "apply_crop_mask") { return { label: "Crop (cắt viền)", detail: "", category: "write" }; }
  if (tool === "apply_edge_feather") {
    const v = n("amount") ?? n("featherAmount");
    return { label: "Edge Feather (làm mờ viền)", detail: v != null ? `${v}px` : "", category: "write" };
  }
  if (tool === "apply_auto_reframe" || tool === "auto_reframe_sequence") {
    return { label: "Auto Reframe (cắt lại tỉ lệ)", detail: s("motionPreset") || s("aspectRatio") || "", category: "write" };
  }
  if (tool === "apply_timewarp") {
    const v = n("speed"); return { label: "Timewarp (biến tốc)", detail: v != null ? `${v}%` : "", category: "write" };
  }
  if (tool === "apply_magnify_callout") { return { label: "Callout phóng to", detail: "", category: "write" }; }
  if (tool === "apply_product_callout") { return { label: "Product callout", detail: "", category: "write" }; }
  if (tool === "apply_punch_in_with_blur") { return { label: "Punch-in với blur", detail: "", category: "write" }; }

  // Transitions
  if (tool === "add_transition" || tool === "add_transition_to_clip") {
    const name = s("transitionName") || s("transitionType") || s("type") || "Transition";
    const dur = n("duration") ?? n("transitionDuration");
    return { label: "Thêm chuyển cảnh", detail: `${name}${dur != null ? ` (${f1(dur)}s)` : ""}`, category: "write" };
  }
  if (tool === "batch_add_transitions") {
    return { label: "Thêm chuyển cảnh hàng loạt", detail: s("transitionName") || s("type"), category: "write" };
  }
  if (tool === "apply_gradient_wipe") { return { label: "Gradient Wipe transition", detail: "", category: "write" }; }
  if (tool === "apply_radial_wipe") { return { label: "Radial Wipe transition", detail: "", category: "write" }; }
  if (tool === "apply_linear_wipe") { return { label: "Linear Wipe transition", detail: "", category: "write" }; }
  if (tool === "apply_block_dissolve") { return { label: "Block Dissolve transition", detail: "", category: "write" }; }
  if (tool === "apply_venetian_blinds") { return { label: "Venetian Blinds transition", detail: "", category: "write" }; }
  if (tool === "apply_chapter_transition") { return { label: "Chapter transition", detail: "", category: "write" }; }
  if (tool === "apply_audio_crossfade") {
    const d = n("duration"); return { label: "Crossfade âm thanh", detail: d != null ? `${f1(d)}s` : "", category: "write" };
  }
  if (tool === "remove_transition") { return { label: "Xóa chuyển cảnh", detail: "", category: "write" }; }
  if (tool === "set_default_transition") { return { label: "Transition mặc định", detail: s("transitionName") || "", category: "write" }; }

  // Timeline
  if (tool === "add_to_timeline") {
    const name = s("clipName") || s("mediaPath") || s("projectItemName");
    return { label: "Thêm clip vào timeline", detail: name ? fname(name) : "", category: "write" };
  }
  if (tool === "overwrite_clip") {
    return { label: "Ghi đè clip (overwrite)", detail: fname(s("mediaPath") || s("clipName")), category: "write" };
  }
  if (tool === "insert_from_source") { return { label: "Insert từ source monitor", detail: "", category: "write" }; }
  if (tool === "overwrite_from_source") { return { label: "Overwrite từ source monitor", detail: "", category: "write" }; }
  if (tool === "remove_from_timeline") { return { label: "Xóa clip khỏi timeline", detail: "", category: "write" }; }
  if (tool === "remove_selected_clips") { return { label: "Xóa clips được chọn", detail: "", category: "write" }; }
  if (tool === "move_clip" || tool === "move_clip_to_track") { return { label: "Di chuyển clip", detail: "", category: "write" }; }
  if (tool === "split_clip") {
    const t = n("time") ?? n("position"); return { label: "Cắt đôi clip", detail: t != null ? `tại ${f1(t)}s` : "", category: "write" };
  }
  if (tool === "razor_timeline_at_time") {
    const t = n("time"); return { label: "Cắt timeline (razor)", detail: t != null ? `tại ${f1(t)}s` : "", category: "write" };
  }
  if (tool === "razor_all_tracks") {
    const t = n("time"); return { label: "Cắt tất cả track", detail: t != null ? `tại ${f1(t)}s` : "", category: "write" };
  }
  if (tool === "trim_clip") { return { label: "Trim clip", detail: "", category: "write" }; }
  if (tool === "ripple_delete") { return { label: "Ripple delete", detail: "", category: "write" }; }
  if (tool === "ripple_delete_range") { return { label: "Ripple delete khoảng (giữ sync)", detail: "", category: "write" }; }
  if (tool === "roll_edit") { return { label: "Roll edit", detail: "", category: "write" }; }
  if (tool === "slide_edit") { return { label: "Slide edit", detail: "", category: "write" }; }
  if (tool === "slip_edit") { return { label: "Slip edit", detail: "", category: "write" }; }
  if (tool === "four_point_edit") { return { label: "4-point edit", detail: "", category: "write" }; }
  if (tool === "three_point_edit") { return { label: "3-point edit", detail: "", category: "write" }; }
  if (tool === "lift_selection") { return { label: "Lift selection", detail: "", category: "write" }; }
  if (tool === "extract_selection") { return { label: "Extract selection", detail: "", category: "write" }; }
  if (tool === "nest_clips") { return { label: "Nest clips", detail: s("nestName") || s("name"), category: "write" }; }
  if (tool === "unnest_sequence") { return { label: "Unnest sequence", detail: "", category: "write" }; }
  if (tool === "duplicate_clip") { return { label: "Nhân đôi clip", detail: "", category: "write" }; }
  if (tool === "replace_clip" || tool === "replace_clip_media" || tool === "replace_clip_with_file") {
    return { label: "Thay thế clip", detail: fname(s("newMediaPath")), category: "write" };
  }
  if (tool === "enable_disable_clip") { return { label: params["enabled"] ? "Bật clip" : "Tắt clip", detail: "", category: "write" }; }
  if (tool === "set_color_label") { return { label: "Đặt màu nhãn clip", detail: s("label") || s("color") || "", category: "write" }; }
  if (tool === "rename_clip") { return { label: "Đổi tên clip", detail: s("newName") || "", category: "write" }; }
  if (tool === "freeze_frame") { return { label: "Đóng băng khung hình", detail: "", category: "write" }; }

  // Speed
  if (tool === "speed_change" || tool === "set_clip_speed_qe") {
    const v = n("speed") ?? n("newSpeed");
    return { label: "Thay đổi tốc độ", detail: v != null ? `→ ${v}%` : "", category: "write" };
  }
  if (tool === "reverse_clip") { return { label: "Đảo ngược clip", detail: "", category: "write" }; }
  if (tool === "set_time_interpolation" || tool === "set_clip_time_interpolation") {
    return { label: "Time interpolation", detail: s("interpolationType") || "", category: "write" };
  }
  if (tool === "set_frame_blend") { return { label: "Frame blending", detail: s("type") || "", category: "write" }; }

  // Keyframes
  if (tool === "add_keyframe" || tool === "set_keyframe") {
    const prop = s("property") || s("propertyName");
    const val = s("value");
    return { label: "Thêm keyframe", detail: prop ? `${prop}${val ? ` → ${val}` : ""}` : "", category: "write" };
  }
  if (tool === "set_keyframe_advanced") { return { label: "Thêm keyframe (nâng cao)", detail: s("property") || s("propertyName"), category: "write" }; }
  if (tool === "remove_keyframe") { return { label: "Xóa keyframe", detail: s("property") || "", category: "write" }; }
  if (tool === "remove_keyframe_range") { return { label: "Xóa keyframes trong vùng", detail: s("property") || "", category: "write" }; }
  if (tool === "set_keyframe_interpolation") { return { label: "Kiểu nội suy keyframe", detail: s("interpolationType") || s("type"), category: "write" }; }

  // Audio
  if (tool === "adjust_audio_levels") {
    const v = n("adjustLevel") ?? n("level");
    return { label: "Điều chỉnh âm lượng", detail: v != null ? `${v > 0 ? "+" : ""}${v}dB` : "", category: "write" };
  }
  if (tool === "set_clip_volume") {
    const v = n("volume") ?? n("level");
    return { label: "Âm lượng clip", detail: v != null ? `→ ${v}dB` : "", category: "write" };
  }
  if (tool === "set_clip_pan") {
    const v = n("pan"); return { label: "Pan âm thanh", detail: v != null ? `→ ${v}` : "", category: "write" };
  }
  if (tool === "add_audio_keyframes") { return { label: "Keyframe âm thanh", detail: s("property") || "", category: "write" }; }
  if (tool === "set_audio_channel_mapping") { return { label: "Mapping kênh âm thanh", detail: "", category: "write" }; }
  if (tool === "apply_audio_effect") { return { label: "Hiệu ứng âm thanh", detail: s("effectName") || "", category: "write" }; }
  if (tool === "finalize_audio_chain") { return { label: "Hoàn thiện chuỗi âm thanh", detail: "", category: "write" }; }

  // Text / Captions
  if (tool === "add_text_overlay" || tool === "add_text_with_sfx") {
    const t = s("text") || s("content");
    return { label: "Thêm văn bản", detail: t ? `"${t.slice(0, 30)}${t.length > 30 ? "…" : ""}"` : "", category: "write" };
  }
  if (tool === "add_caption") {
    const t = s("text") || s("content");
    return { label: "Thêm phụ đề", detail: t ? `"${t.slice(0, 25)}"` : "", category: "write" };
  }
  if (tool === "update_caption") { return { label: "Cập nhật phụ đề", detail: "", category: "write" }; }
  if (tool === "remove_caption") { return { label: "Xóa phụ đề", detail: "", category: "write" }; }
  if (tool === "import_captions") { return { label: "Import phụ đề", detail: fname(s("filePath")), category: "write" }; }
  if (tool === "transcribe_sequence") { return { label: "Phiên âm sequence (Speech to Text)", detail: "", category: "write" }; }
  if (tool === "create_caption_track") { return { label: "Tạo caption track", detail: "", category: "write" }; }
  if (tool === "export_captions") { return { label: "Xuất phụ đề", detail: "", category: "export" }; }

  // Markers
  if (tool === "add_marker") {
    const name = s("name") || s("comment");
    const t = n("time") ?? n("startTime");
    return { label: "Thêm marker", detail: `${name || ""}${t != null ? ` tại ${f1(t)}s` : ""}`, category: "write" };
  }
  if (tool === "add_markers_from_beat_list") { return { label: "Thêm marker theo nhịp nhạc", detail: "", category: "write" }; }
  if (tool === "delete_marker") { return { label: "Xóa marker", detail: "", category: "write" }; }
  if (tool === "update_marker") { return { label: "Cập nhật marker", detail: s("name") || "", category: "write" }; }
  if (tool === "clear_all_markers") { return { label: "Xóa tất cả markers", detail: "", category: "write" }; }
  if (tool === "cut_to_markers") { return { label: "Cắt theo markers", detail: "", category: "write" }; }
  if (tool === "add_marker_to_project_item") { return { label: "Thêm marker vào project item", detail: "", category: "write" }; }

  // Tracks
  if (tool === "add_track" || tool === "add_tracks") {
    return { label: "Thêm track", detail: s("trackType") || s("type"), category: "write" };
  }
  if (tool === "delete_track") { return { label: "Xóa track", detail: "", category: "write" }; }
  if (tool === "rename_track") { return { label: "Đổi tên track", detail: s("name") || s("newName") || "", category: "write" }; }
  if (tool === "lock_track") { return { label: params["locked"] ? "Khóa track" : "Mở khóa track", detail: "", category: "write" }; }
  if (tool === "mute_track") { return { label: params["muted"] ? "Tắt tiếng track" : "Bật tiếng track", detail: "", category: "write" }; }
  if (tool === "toggle_track_visibility") { return { label: "Ẩn/hiện track", detail: "", category: "write" }; }
  if (tool === "set_target_track" || tool === "set_all_tracks_targeted") { return { label: "Chọn track mục tiêu", detail: "", category: "write" }; }

  // Sequences
  if (tool === "create_sequence") { return { label: "Tạo sequence mới", detail: s("name") || s("sequenceName"), category: "write" }; }
  if (tool === "create_sequence_from_clips") { return { label: "Tạo sequence từ clips", detail: "", category: "write" }; }
  if (tool === "create_sequence_from_preset") { return { label: "Tạo sequence từ preset", detail: s("presetName") || "", category: "write" }; }
  if (tool === "duplicate_sequence") { return { label: "Nhân đôi sequence", detail: s("newName") || "", category: "write" }; }
  if (tool === "delete_sequence") { return { label: "Xóa sequence", detail: "", category: "write" }; }
  if (tool === "set_active_sequence") { return { label: "Chọn sequence hiện tại", detail: s("sequenceName") || "", category: "write" }; }
  if (tool === "set_sequence_settings") { return { label: "Đặt cài đặt sequence", detail: "", category: "write" }; }
  if (tool === "set_sequence_resolution") {
    const w = n("width"), h = n("height");
    return { label: "Đặt độ phân giải", detail: w && h ? `${w}×${h}` : "", category: "write" };
  }
  if (tool === "set_sequence_frame_rate") {
    const fps = n("frameRate") ?? n("fps");
    return { label: "Đặt tốc độ khung hình", detail: fps != null ? `${fps} fps` : "", category: "write" };
  }
  if (tool === "set_sequence_color_space") { return { label: "Đặt color space sequence", detail: s("colorSpace") || "", category: "write" }; }
  if (tool === "close_sequence") { return { label: "Đóng sequence", detail: "", category: "write" }; }
  if (tool === "set_work_area") { return { label: "Đặt work area", detail: "", category: "write" }; }
  if (tool === "set_sequence_in_out_points") { return { label: "Đặt in/out points sequence", detail: "", category: "write" }; }
  if (tool === "clear_sequence_in_out") { return { label: "Xóa in/out points", detail: "", category: "write" }; }
  if (tool === "create_subclip") { return { label: "Tạo subclip", detail: s("name") || "", category: "write" }; }
  if (tool === "create_subsequence") { return { label: "Tạo subsequence", detail: s("name") || "", category: "write" }; }

  // Project
  if (tool === "create_project") { return { label: "Tạo project mới", detail: s("name") || "", category: "write" }; }
  if (tool === "open_project") { return { label: "Mở project", detail: fname(s("filePath")), category: "write" }; }
  if (tool === "save_project") { return { label: "Lưu project", detail: "", category: "write" }; }
  if (tool === "save_project_as") { return { label: "Lưu project thành", detail: fname(s("filePath")), category: "write" }; }
  if (tool === "close_project") { return { label: "Đóng project", detail: "", category: "write" }; }

  // Import
  if (tool === "import_media") {
    return { label: "Import media", detail: fname(s("filePath") || s("file") || s("mediaPath")), category: "write" };
  }
  if (tool === "import_folder") { return { label: "Import thư mục", detail: fname(s("folderPath") || s("path")), category: "write" }; }
  if (tool === "import_sequences") { return { label: "Import sequences", detail: "", category: "write" }; }
  if (tool === "import_ae_comps") { return { label: "Import AE compositions", detail: fname(s("filePath")), category: "write" }; }
  if (tool === "import_mogrt") { return { label: "Import MOGRT", detail: fname(s("filePath")), category: "write" }; }
  if (tool === "import_mogrt_from_library") { return { label: "Import MOGRT từ thư viện", detail: s("name") || "", category: "write" }; }
  if (tool === "import_image_sequence") { return { label: "Import image sequence", detail: fname(s("folderPath")), category: "write" }; }
  if (tool === "stock_search") { return { label: "Tìm stock media", detail: s("query") || s("keyword") ? `"${s("query") || s("keyword")}"` : "", category: "write" }; }
  if (tool === "stock_download") { return { label: "Tải stock media", detail: s("title") || s("name") || "", category: "write" }; }
  if (tool === "relink_media") { return { label: "Relink media", detail: "", category: "write" }; }
  if (tool === "batch_relink_media") { return { label: "Relink media hàng loạt", detail: "", category: "write" }; }
  if (tool === "refresh_media") { return { label: "Làm mới media", detail: "", category: "write" }; }

  // Bins
  if (tool === "create_bin") { return { label: "Tạo bin", detail: s("name") || "", category: "write" }; }
  if (tool === "delete_bin") { return { label: "Xóa bin", detail: "", category: "write" }; }
  if (tool === "rename_bin") { return { label: "Đổi tên bin", detail: s("newName") || "", category: "write" }; }
  if (tool === "move_item_to_bin" || tool === "move_items_to_bin") { return { label: "Chuyển vào bin", detail: s("binName") || "", category: "write" }; }
  if (tool === "create_smart_bin") { return { label: "Tạo smart bin", detail: s("name") || "", category: "write" }; }

  // Generators
  if (tool === "add_adjustment_layer") { return { label: "Thêm Adjustment Layer", detail: "", category: "write" }; }
  if (tool === "add_color_matte") { return { label: "Thêm Color Matte", detail: "", category: "write" }; }
  if (tool === "add_black_video") { return { label: "Thêm Black Video", detail: "", category: "write" }; }
  if (tool === "create_bars_and_tone") { return { label: "Tạo Bars & Tone", detail: "", category: "write" }; }
  if (tool === "add_universal_counting_leader") { return { label: "Thêm Counting Leader", detail: "", category: "write" }; }

  // Misc write
  if (tool === "set_playhead_position") {
    const t = n("time") ?? n("position");
    return { label: "Di chuyển playhead", detail: t != null ? `→ ${f1(t)}s` : "", category: "write" };
  }
  if (tool === "scene_edit_detection") { return { label: "Phát hiện điểm cắt tự động", detail: "", category: "write" }; }
  if (tool === "undo") { return { label: "Hoàn tác (Undo)", detail: "", category: "write" }; }
  if (tool === "redo") { return { label: "Làm lại (Redo)", detail: "", category: "write" }; }
  if (tool === "multiple_undo") { return { label: "Hoàn tác nhiều bước", detail: n("steps") != null ? `${n("steps")} bước` : "", category: "write" }; }
  if (tool === "link_selection" || tool === "link_audio_video") { return { label: "Liên kết audio/video", detail: "", category: "write" }; }
  if (tool === "unlink_selection") { return { label: "Tách audio/video", detail: "", category: "write" }; }
  if (tool === "batch_rename_clips") { return { label: "Đổi tên clips hàng loạt", detail: "", category: "write" }; }
  if (tool === "set_metadata" || tool === "set_xmp_metadata") { return { label: "Đặt metadata", detail: s("property") || "", category: "write" }; }
  if (tool === "set_poster_frame") { return { label: "Đặt poster frame", detail: "", category: "write" }; }
  if (tool === "set_workspace") { return { label: "Chọn workspace", detail: s("name") || "", category: "write" }; }
  if (tool === "set_zero_point") { return { label: "Đặt zero point", detail: s("time") || "", category: "write" }; }
  if (tool === "split_for_vertical_delivery") { return { label: "Tách cho vertical delivery", detail: "", category: "write" }; }
  if (tool === "build_intro_sequence") { return { label: "Tạo sequence intro", detail: "", category: "write" }; }
  if (tool === "build_rough_cut_from_script") { return { label: "Dựng rough cut từ script", detail: "", category: "write" }; }
  if (tool === "auto_create_proxies") { return { label: "Tạo proxy tự động", detail: "", category: "write" }; }
  if (tool === "consolidate_and_transfer") { return { label: "Consolidate & Transfer", detail: "", category: "write" }; }
  if (tool === "flush_cache") { return { label: "Xóa cache", detail: "", category: "write" }; }
  if (tool === "delete_preview_files") { return { label: "Xóa file preview", detail: "", category: "write" }; }
  if (tool === "smooth_judder") { return { label: "Smooth Judder", detail: "", category: "write" }; }
  if (tool === "set_sequence_display_format") { return { label: "Định dạng timecode", detail: s("format") || "", category: "write" }; }
  if (tool === "set_clip_selection" || tool === "select_item") { return { label: "Chọn clip", detail: "", category: "write" }; }
  if (tool === "select_clips_by_name") { return { label: "Chọn clips theo tên", detail: s("name") || "", category: "write" }; }
  if (tool === "select_clips_by_color") { return { label: "Chọn clips theo màu", detail: s("color") || "", category: "write" }; }
  if (tool === "set_clip_start_time" || tool === "set_start_time") {
    const t = n("startTime") ?? n("time");
    return { label: "Đặt điểm bắt đầu clip", detail: t != null ? `${f1(t)}s` : "", category: "write" };
  }
  if (tool === "rename_project_item") { return { label: "Đổi tên project item", detail: s("newName") || "", category: "write" }; }
  if (tool === "delete_project_item" || tool === "delete_multiple_project_items") { return { label: "Xóa project item", detail: "", category: "write" }; }
  if (tool === "set_anti_alias_quality") { return { label: "Chất lượng anti-alias", detail: "", category: "write" }; }
  if (tool === "set_footage_interpretation") { return { label: "Diễn giải footage", detail: "", category: "write" }; }
  if (tool === "set_clip_color_space_override") { return { label: "Override color space clip", detail: s("colorSpace") || "", category: "write" }; }
  if (tool === "set_sequence_field_type") { return { label: "Loại field sequence", detail: s("fieldType") || "", category: "write" }; }
  if (tool === "set_sequence_pixel_aspect_ratio") { return { label: "Pixel aspect ratio", detail: "", category: "write" }; }
  if (tool === "set_graphics_white_luminance") { return { label: "White luminance đồ họa", detail: "", category: "write" }; }
  if (tool === "set_override_frame_rate") { return { label: "Override frame rate", detail: s("frameRate") ? `${s("frameRate")} fps` : "", category: "write" }; }
  if (tool === "set_override_pixel_aspect_ratio") { return { label: "Override pixel aspect ratio", detail: "", category: "write" }; }
  if (tool === "manage_proxies" || tool === "detach_proxy") { return { label: "Quản lý proxy", detail: "", category: "write" }; }
  if (tool === "set_transcode_on_ingest") { return { label: "Transcode khi ingest", detail: "", category: "write" }; }
  if (tool === "set_project_scratch_disk" || tool === "set_scratch_disk_path") { return { label: "Đặt scratch disk", detail: "", category: "write" }; }
  if (tool === "organize_project_items" || tool === "consolidate_duplicates") { return { label: "Sắp xếp project", detail: "", category: "write" }; }
  if (tool === "attach_custom_property" || tool === "add_custom_metadata_field") { return { label: "Thêm thuộc tính tùy chỉnh", detail: "", category: "write" }; }
  if (tool === "set_project_panel_metadata") { return { label: "Metadata project panel", detail: "", category: "write" }; }
  if (tool === "set_item_in_out" || tool === "clear_item_in_out") { return { label: "In/out point item", detail: "", category: "write" }; }
  if (tool === "select_clips_in_range") { return { label: "Chọn clips trong vùng", detail: "", category: "write" }; }
  if (tool === "batch_set_clip_property") { return { label: "Đặt thuộc tính clips hàng loạt", detail: "", category: "write" }; }
  if (tool === "set_color_value") { return { label: "Đặt giá trị màu", detail: "", category: "write" }; }
  if (tool === "import_fcp_xml") { return { label: "Import FCP XML", detail: "", category: "write" }; }
  if (tool === "import_premiere_sequence") { return { label: "Import Premiere sequence", detail: "", category: "write" }; }
  if (tool === "import_sequences_from_project") { return { label: "Import sequences từ project", detail: "", category: "write" }; }
  if (tool === "set_sequence_audio_settings") { return { label: "Audio settings sequence", detail: "", category: "write" }; }
  if (tool === "set_sequence_hdr_options") { return { label: "HDR options sequence", detail: "", category: "write" }; }
  if (tool === "set_sequence_vr_settings") { return { label: "VR settings sequence", detail: "", category: "write" }; }

  // Smart fallback by prefix
  if (tool.startsWith("get_") || tool.startsWith("list_") || tool.startsWith("check_") || tool.startsWith("find_") || tool.startsWith("search_")) {
    return { label: tool.replace(/_/g, " "), detail: "", category: "read" };
  }

  // Generic fallback
  const anyDetail = [params["name"], params["effectName"], params["transitionName"], params["text"]]
    .filter(Boolean).map(String).join(", ").slice(0, 50);
  return { label: tool.replace(/_/g, " "), detail: anyDetail, category: "write" };
}

// ---------------------------------------------------------------------------
// Dashboard factory
// ---------------------------------------------------------------------------

export function createDashboard(): Dashboard {
  let nextId = 0;
  const ops: DashboardOp[] = [];
  const clients: Array<{ res: http.ServerResponse; id: number }> = [];
  let nextClientId = 0;

  function pushAll(data: unknown): void {
    const str = `data: ${JSON.stringify(data)}\n\n`;
    for (let i = clients.length - 1; i >= 0; i--) {
      try { clients[i].res.write(str); } catch { clients.splice(i, 1); }
    }
  }

  function startOp(tool: string, params: Record<string, unknown>): number {
    const id = ++nextId;
    const { label, detail, category } = humanize(tool, params);
    const op: DashboardOp = { id, timestamp: Date.now(), tool, label, detail, category, status: "pending" };
    ops.push(op);
    if (ops.length > 500) ops.shift();
    pushAll({ type: "op", op });
    return id;
  }

  function finishOp(id: number, success: boolean, resultSummary?: string, durationMs?: number): void {
    const op = ops.find(o => o.id === id);
    if (!op) return;
    op.status = success ? "success" : "error";
    op.resultSummary = resultSummary;
    op.durationMs = durationMs;
    pushAll({ type: "update", id, status: op.status, resultSummary, durationMs });
  }

  const httpServer = http.createServer((req, res) => {
    const url = req.url ?? "/";

    if (url === "/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
        "Access-Control-Allow-Origin": "*",
      });
      const cid = ++nextClientId;
      clients.push({ res, id: cid });
      res.write(`data: ${JSON.stringify({ type: "init", ops: ops.slice(-100) })}\n\n`);
      req.on("close", () => {
        const idx = clients.findIndex(c => c.id === cid);
        if (idx >= 0) clients.splice(idx, 1);
      });
      return;
    }

    if (url === "/api/ops") {
      res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
      res.end(JSON.stringify(ops));
      return;
    }

    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(DASHBOARD_HTML);
  });

  async function start(port: number): Promise<void> {
    return new Promise((resolve, reject) => {
      httpServer.listen(port, "127.0.0.1", () => resolve());
      httpServer.on("error", reject);
    });
  }

  return { start, startOp, finishOp };
}

// ---------------------------------------------------------------------------
// Dashboard HTML (self-contained, no external deps)
// ---------------------------------------------------------------------------

const DASHBOARD_HTML = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Premiere AI Monitor</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{background:#161616;color:#d4d4d4;font-family:'SF Mono',Menlo,'Cascadia Code','Consolas',monospace;font-size:12.5px;height:100vh;display:flex;flex-direction:column;overflow:hidden}

/* ── Header ── */
.hdr{background:#1e1e1e;border-bottom:1px solid #2d2d2d;padding:10px 16px;display:flex;align-items:center;gap:12px;flex-shrink:0;user-select:none}
.hdr-title{font-size:13px;font-weight:600;color:#fff;letter-spacing:-.2px}
.hdr-ver{color:#555;font-size:10px;margin-top:1px}
.live{width:7px;height:7px;border-radius:50%;background:#22c55e;flex-shrink:0}
.live.off{background:#444;animation:none!important}
.live{animation:pulse 2s ease-in-out infinite}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.35}}
.stats{display:flex;gap:20px;margin-left:auto;align-items:center}
.stat{display:flex;flex-direction:column;align-items:flex-end;line-height:1.2}
.stat-v{font-size:15px;font-weight:600;color:#e0e0e0;font-variant-numeric:tabular-nums}
.stat-l{font-size:9px;color:#555;text-transform:uppercase;letter-spacing:.6px}
.stat-v.err{color:#ef4444}
.btn{background:#2a2a2a;border:1px solid #383838;color:#888;padding:3px 10px;border-radius:3px;cursor:pointer;font-size:11px;font-family:inherit}
.btn:hover{background:#333;color:#ccc}

/* ── Legend ── */
.legend{background:#1a1a1a;border-bottom:1px solid #252525;padding:5px 16px;display:flex;gap:14px;flex-shrink:0;align-items:center}
.leg{display:flex;align-items:center;gap:5px;font-size:10px;color:#555}
.leg-dot{width:6px;height:6px;border-radius:50%}
.leg-dot.write{background:#3b82f6}
.leg-dot.read{background:#3d3d3d}
.leg-dot.export{background:#a855f7}
.leg-dot.script{background:#f59e0b}
.leg-dot.pending{background:#f59e0b;animation:pulse 1s linear infinite}
.leg-dot.ok{background:#22c55e}
.leg-dot.err{background:#ef4444}

/* ── Feed ── */
.feed{flex:1;overflow-y:auto;padding:4px 0}
.feed::-webkit-scrollbar{width:6px}
.feed::-webkit-scrollbar-track{background:#1a1a1a}
.feed::-webkit-scrollbar-thumb{background:#333;border-radius:3px}
.feed::-webkit-scrollbar-thumb:hover{background:#444}

/* ── Op row ── */
.row{display:grid;grid-template-columns:62px 8px 1fr auto 50px;gap:10px;align-items:center;padding:6px 16px;border-bottom:1px solid #1f1f1f;transition:background .1s}
.row:hover{background:#1e1e1e}
.row.read{opacity:.45}
.row.read:hover{opacity:.75}
.row.export .lbl::before{content:"↑ ";color:#a855f7}
.row.script .lbl::before{content:"⌨ ";color:#f59e0b}

.ts{color:#444;font-size:10px;font-variant-numeric:tabular-nums}

.dot{width:7px;height:7px;border-radius:50%;flex-shrink:0;transition:background .2s}
.row.pending .dot{background:#f59e0b;animation:blink 1s step-end infinite}
@keyframes blink{0%,100%{opacity:1}50%{opacity:.25}}
.row.success .dot{background:#22c55e}
.row.error .dot{background:#ef4444}
.row.read.success .dot{background:#374151}

.main{min-width:0}
.lbl{color:#e2e2e2;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12.5px}
.row.read .lbl{color:#9ca3af;font-weight:400}
.row.error .lbl{color:#fca5a5}
.det{color:#5b8fbe;font-size:11px;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row.error .det{color:#f87171}
.row.read .det{color:#4b6475}

.res{color:#444;font-size:10.5px;text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:140px}
.row.error .res{color:#f87171}

.dur{color:#3a3a3a;font-size:10px;text-align:right;font-variant-numeric:tabular-nums}
.row.success .dur{color:#374151}

/* ── Empty ── */
.empty{display:flex;flex-direction:column;align-items:center;justify-content:center;height:180px;gap:8px;color:#333;pointer-events:none}
.empty-icon{font-size:28px;opacity:.4}
.empty-txt{font-size:12px}
</style>
</head>
<body>
<div class="hdr">
  <div class="live" id="dot"></div>
  <div>
    <div class="hdr-title">🎬 Premiere AI Monitor</div>
    <div class="hdr-ver" id="ver">kết nối...</div>
  </div>
  <div class="stats">
    <div class="stat"><span class="stat-v" id="sTotal">0</span><span class="stat-l">Thao tác</span></div>
    <div class="stat"><span class="stat-v err" id="sErr">0</span><span class="stat-l">Lỗi</span></div>
    <div class="stat"><span class="stat-v" id="sAvg">—</span><span class="stat-l">TB ms</span></div>
  </div>
  <button class="btn" onclick="doClear()">Xóa</button>
</div>
<div class="legend">
  <span class="leg"><span class="leg-dot write"></span>Thay đổi</span>
  <span class="leg"><span class="leg-dot read"></span>Đọc</span>
  <span class="leg"><span class="leg-dot export"></span>Xuất</span>
  <span class="leg"><span class="leg-dot script"></span>Script</span>
  <span style="margin-left:8px;border-left:1px solid #2a2a2a;padding-left:14px" class="leg"><span class="leg-dot pending"></span>Đang xử lý</span>
  <span class="leg"><span class="leg-dot ok"></span>Thành công</span>
  <span class="leg"><span class="leg-dot err"></span>Lỗi</span>
</div>
<div class="feed" id="feed">
  <div class="empty" id="empty"><div class="empty-icon">🎬</div><div class="empty-txt">Chờ AI thao tác Premiere...</div></div>
</div>

<script>
const feed=document.getElementById('feed');
const dotEl=document.getElementById('dot');
const verEl=document.getElementById('ver');
let total=0,errs=0,durSum=0,durCnt=0;

function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
function fmt(ts){const d=new Date(ts);return d.toLocaleTimeString('vi-VN',{hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'})}
function stats(){
  document.getElementById('sTotal').textContent=total;
  document.getElementById('sErr').textContent=errs;
  document.getElementById('sAvg').textContent=durCnt>0?Math.round(durSum/durCnt):'—';
}

function makeRow(op){
  const row=document.createElement('div');
  row.className='row '+op.category+' '+op.status;
  row.id='r'+op.id;
  row.innerHTML=
    '<span class="ts">'+fmt(op.timestamp)+'</span>'+
    '<span class="dot"></span>'+
    '<div class="main"><div class="lbl">'+esc(op.label)+'</div>'+
    (op.detail?'<div class="det">'+esc(op.detail)+'</div>':'')+
    '</div>'+
    '<span class="res" id="res'+op.id+'"></span>'+
    '<span class="dur" id="dur'+op.id+'"></span>';
  return row;
}

function addOp(op){
  total++;
  document.getElementById('empty')&&document.getElementById('empty').remove();
  feed.appendChild(makeRow(op));
  feed.scrollTop=feed.scrollHeight;
  stats();
}

function updateOp(msg){
  const row=document.getElementById('r'+msg.id);
  if(!row)return;
  row.className=row.className.replace(/pending|success|error/,'').trim()+' '+msg.status;
  if(msg.status==='error'){errs++;}
  if(msg.durationMs!=null){durSum+=msg.durationMs;durCnt++;}
  const res=document.getElementById('res'+msg.id);
  const dur=document.getElementById('dur'+msg.id);
  if(res&&msg.resultSummary)res.textContent=msg.resultSummary;
  if(dur&&msg.durationMs!=null)dur.textContent=msg.durationMs+'ms';
  stats();
}

function doClear(){
  total=0;errs=0;durSum=0;durCnt=0;
  feed.innerHTML='<div class="empty" id="empty"><div class="empty-icon">🎬</div><div class="empty-txt">Chờ AI thao tác Premiere...</div></div>';
  stats();
}

let es;
function connect(){
  es=new EventSource('/events');
  es.onopen=()=>{dotEl.classList.remove('off');verEl.textContent='● LIVE';};
  es.onmessage=e=>{
    const msg=JSON.parse(e.data);
    if(msg.type==='init'){doClear();msg.ops.forEach(addOp);}
    else if(msg.type==='op'){addOp(msg.op);}
    else if(msg.type==='update'){updateOp(msg);}
  };
  es.onerror=()=>{
    dotEl.classList.add('off');
    verEl.textContent='offline — đang kết nối lại...';
    setTimeout(connect,3000);
  };
}
connect();
</script>
</body>
</html>`;
