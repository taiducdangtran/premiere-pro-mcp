---
version: 1.0.0
name: premiere-multicam
description: |
  Dựng multicam — sync nhiều camera, cut chuyển góc, flatten. Dùng khi:
  "dựng multicam", "nhiều camera", "sync camera", "chuyển góc camera",
  "A-cam B-cam", "phỏng vấn 2 góc", "flatten multicam", "camera switch".
  Một phần thư viện dựng video TGLT (hub: premiere-video-editing).
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# premiere-multicam — Multi-Camera Editing

## Quy trình tổng quan

1. Import tất cả camera → cùng bin
2. Sync bằng marker (clap/flash) hoặc audio waveform
3. Tạo subsequence chứa tất cả camera
4. Cut chuyển góc bằng razor + target track
5. Flatten khi dựng xong

---

## 1. Sync Camera bằng Marker

```
# Mỗi camera: đặt marker tại điểm clap/đèn flash
add_marker_to_project_item(projectItemName="cam_a.mp4",
  time=3.2, name="sync", color="red")
add_marker_to_project_item(projectItemName="cam_b.mp4",
  time=2.8, name="sync", color="red")
```

Sau đó align thủ công trên timeline theo marker, hoặc dùng `match_frame` để snap.

---

## 2. Tạo Multicam Sequence

```
# Đặt tất cả camera vào timeline trên các track riêng
# V1 = A-cam (main), V2 = B-cam (cutaway), V3 = C-cam (wide)

create_sequence(name="MULTICAM_RAW", preset="1080p30")
add_to_timeline(sequenceName="MULTICAM_RAW",
  projectItemName="cam_a.mp4", trackIndex=1, startTime=0)
add_to_timeline(sequenceName="MULTICAM_RAW",
  projectItemName="cam_b.mp4", trackIndex=2, startTime=syncOffset)
```

```
# Nest toàn bộ thành 1 subsequence để cut
nest_clips(sequenceName="MULTICAM_RAW",
  clipNames=["cam_a.mp4", "cam_b.mp4"],
  nestedName="MULTICAM_NEST")
```

---

## 3. Cut Chuyển Góc

Kỹ thuật: **mute track không dùng, razor tại điểm chuyển, toggle target track**.

```
# Ví dụ: lúc 00:00:05 chuyển từ V1 sang V2
razor_timeline_at_time(sequenceName, time=5.0)

# Tắt V1 từ giây 5, bật V2
set_target_track(sequenceName, trackIndex=1, targeted=False)
set_target_track(sequenceName, trackIndex=2, targeted=True)
```

Thực tế hay dùng color label để phân biệt camera nhanh:
```
set_color_label(sequenceName, clipName="cam_a_clip", color="Violet")  # A-cam
set_color_label(sequenceName, clipName="cam_b_clip", color="Iris")    # B-cam
```

---

## 4. Duplicate Sequence trước khi Flatten

```
# Luôn giữ bản gốc multicam, flatten sang bản copy
duplicate_sequence(sourceName="MULTICAM_EDIT", newName="MULTICAM_FLAT")
```

---

## 5. Flatten Sequence

Sau khi flatten, mỗi cut là 1 clip riêng — không còn layer track ẩn:

```
# Flatten = remove các track bị ẩn, giữ lại clip hiển thị trên mỗi track
# Dùng select + ripple delete các đoạn track không cần:
select_clips_in_range(sequenceName, trackIndex=2, startTime=0, endTime=total)
batch_ripple_delete(sequenceName)  # xóa phần V2 bị overlap bởi V1
```

---

## 6. Workflow: Phỏng Vấn 2 Camera

```
# Cấu trúc TGLT chuẩn cho interview:
# V1 = Wide shot (A-cam) — dùng mặc định
# V2 = Close-up (B-cam) — cut vào khi nhấn mạnh
# A1 = Audio A-cam (mic chính)

# Sync
add_marker_to_project_item("wide.mp4", time=clap_time_a, name="sync")
add_marker_to_project_item("closeup.mp4", time=clap_time_b, name="sync")

# Import và layout
create_sequence("INTERVIEW_MULTICAM", preset="1080p30")
add_to_timeline("INTERVIEW_MULTICAM", "wide.mp4", trackIndex=1, startTime=0)
add_to_timeline("INTERVIEW_MULTICAM", "closeup.mp4", trackIndex=2,
  startTime=clap_time_a - clap_time_b)   # align theo sync point

# Cut: mỗi lần muốn show close-up
razor_timeline_at_time("INTERVIEW_MULTICAM", time=in_point)
razor_timeline_at_time("INTERVIEW_MULTICAM", time=out_point)
toggle_track_visibility("INTERVIEW_MULTICAM", trackIndex=1,
  startTime=in_point, endTime=out_point, visible=False)
```

## Lưu ý

- Audio: chỉ dùng audio từ 1 track (thường A-cam có mic tốt hơn). Mute audio track B-cam.
- Nếu 2 camera khác frame rate (24 vs 30fps) → cần interpret footage trước khi sync.
- Luôn duplicate sequence trước khi flatten — không undo được flatten.
