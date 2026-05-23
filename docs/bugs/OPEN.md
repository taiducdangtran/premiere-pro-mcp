# OPEN BUGS — Bug chưa fix (cập nhật 2026-05-23 sau v1.2.51)

> **Cách đọc:** đây là bug ACTIONABLE — có thể fix với code-only effort. KHÔNG bao gồm research-blocked (xem [../plans/RESEARCH-BLOCKED.md](../plans/RESEARCH-BLOCKED.md)).
>
> Mỗi bug có (a) reproduction, (b) symptom, (c) suspected root cause, (d) priority (P0/P1/P2).

---

## Trạng thái hiện tại

**Không có open actionable bug nào ở thời điểm 2026-05-23 v1.2.51.**

Mọi bug #86 → #142 đã đóng (xem [RESOLVED.md](RESOLVED.md)). Các API limit còn lại đều thuộc research-blocked category (#96 add_universal_counting_leader, #100 freeze_frame, #39 roll/slide/slip data-corruption family).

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
