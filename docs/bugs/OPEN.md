# OPEN BUGS — Bug chưa fix (cập nhật 2026-05-24 sau v1.2.57)

> **Cách đọc:** đây là bug ACTIONABLE — có thể fix với code-only effort. KHÔNG bao gồm research-blocked (xem [BLOCKED.md](BLOCKED.md)).
>
> Mỗi bug có (a) reproduction, (b) symptom, (c) suspected root cause, (d) priority (P0/P1/P2).

---

## Trạng thái hiện tại

**Không có open actionable bug ở thời điểm 2026-05-24 v1.2.57.**

#143 (`__withDialogsSuppressed` silent no-op trên 26.2.2) → FIXED v1.2.57 (Path B: helper auto-injects `dialogSuppressActive:false` + warning vào response payload). Xem [RESOLVED.md](RESOLVED.md). Bridge subsystem vẫn gone (upstream Adobe), nhưng caller giờ có hint visibility nên không còn silent false-protection.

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
