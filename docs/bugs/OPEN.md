# OPEN BUGS — Bug chưa fix (cập nhật 2026-06-06 sau v1.2.87)

> **Cách đọc:** đây là bug ACTIONABLE — có thể fix với code-only effort. KHÔNG bao gồm research-blocked (xem [BLOCKED.md](BLOCKED.md)).
>
> Mỗi bug có (a) reproduction, (b) symptom, (c) suspected root cause, (d) priority (P0/P1/P2).

---

## Trạng thái hiện tại

**0 open bug.**

- #150/#151 (WS-1 UXP audio-chain: component name `"[object Promise]"` + error `"[object Object]"`) → **FIXED + RE-VERIFIED LIVE v1.2.87** (2026-06-06). Xem [RESOLVED.md](RESOLVED.md).
- #149 (`move_clip_to_track` data-loss) → **FIXED + VERIFIED LIVE v1.2.66**. Xem [RESOLVED.md](RESOLVED.md).
- #143 (`__withDialogsSuppressed` silent no-op trên 26.2.2) → FIXED v1.2.57. Xem [RESOLVED.md](RESOLVED.md).

> **Giới hạn nền tảng (KHÔNG phải bug — đã ghi [CAPABILITIES.md](../CAPABILITIES.md)):** `uxp_set_audio_param` luôn `verified:false`/`verifiable:false` — ComponentParam trên stable 26.2.2 chỉ phơi `displayName`, không có `getValue`/`value`/`getValueAtKeyframe`. Set-transaction commit (`set:true`) nhưng không có API đọc value để verify. Honest, không fix được bằng code.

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

Các item này code đã ship + smoke-test pass, nhưng happy-path verify-live cần sandbox sạch. Trạng thái verify-gate hiện ở [../STATUS.md](../STATUS.md), KHÔNG ở đây. Khi verify-live PASS → đánh dấu trong CHANGELOG; FAIL → tạo bug entry ở file này.
