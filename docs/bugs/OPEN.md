# OPEN BUGS — Bug chưa fix (cập nhật 2026-05-24 sau v1.2.57)

> **Cách đọc:** đây là bug ACTIONABLE — có thể fix với code-only effort. KHÔNG bao gồm research-blocked (xem [BLOCKED.md](BLOCKED.md)).
>
> Mỗi bug có (a) reproduction, (b) symptom, (c) suspected root cause, (d) priority (P0/P1/P2).

---

## Trạng thái hiện tại

**1 open bug: #149 (`move_clip_to_track` data-loss) — phát hiện 2026-06-04 qua P2 verify-live gate trên SANDBOX.**

#143 (`__withDialogsSuppressed` silent no-op trên 26.2.2) → FIXED v1.2.57. Xem [RESOLVED.md](RESOLVED.md).

---

### #149 — `move_clip_to_track` xoá clip rồi không chèn lại được → MẤT CLIP

- **Reproduction:** sequence SANDBOX, clip video C7925 trên V3 (index 2). Gọi `move_clip_to_track(node_id, target_track_index=3)`.
- **Symptom:** response `{failed:true, error:"insertClip succeeded but could not locate the new clip on the destination track via nodeId-diff or startTicks scan", attempts:["clip.remove(false,false): OK","seq.insertClip(target=3): OK"]}`. Đọc lại cấu trúc: clip video **biến mất hoàn toàn** — V3 còn 2 clip, V4 (target) rỗng, không track nào có clip; audio counterpart còn nguyên trên A1. `undo` khôi phục được clip.
- **Suspected:** `seq.insertClip(projItem, startTicks, vTrack, aTrack)` trên Premiere 26.2.2 trả OK nhưng **no-op / đặt sai chỗ** (API-degradation pattern giống các bug 26.2.2 khác). Vì tool gọi `clip.remove()` TRƯỚC rồi mới `insertClip` → khi insert im lặng thất bại, clip mất trắng.
- **Fix direction:** (1) An toàn trước hết — **đảo thứ tự: insert-then-verify-then-remove**, nếu insert không đặt được clip thì abort + KHÔNG remove (zero data-loss kể cả khi API hỏng). (2) Tìm cơ chế move chạy thật trên 26.2.2 (thử `overwriteClip` thay `insertClip`, hoặc QE insert). v1.2.51 "fix" (snapshot+insertClip) KHÔNG chạy trên host hiện tại.
- **Priority:** P1 (data-loss khi tool báo failed — caller có thể không undo kịp).
- **Discovered:** P2 verify-live gate, 2026-06-04, SANDBOX trên 26.2.2.

---

## Quy tắc khi tester báo bug mới

Format add vào file này:

```markdown
### #NNN — `<tool_name>` <one-line symptom>

- **Reproduction:** <bước tester chạy>
- **Symptom:** <response thật vs response expected>
- **Suspected:** <giả thuyết root cause — silent no-op, Adobe API rename, race, etc.>
- **Priority:** P0 (data-loss / blocker) / P1 (workflow gãy) / P2 (edge case)
- **Discovered:** <sweep #X, tester yyyy-mm-dd>
```

Khi fix → move entry sang [RESOLVED.md](RESOLVED.md) + ghi version fix + commit.

---

## Verify gate items (đã code, chờ live test — KHÔNG phải bug)

Các item này code đã ship + smoke-test pass, nhưng happy-path verify-live cần sandbox sạch. Liệt kê ở [../plans/BACKLOG.md](../plans/BACKLOG.md) §P2, KHÔNG ở đây. Khi verify-live PASS → đánh dấu trong CHANGELOG; FAIL → tạo bug entry ở file này.
