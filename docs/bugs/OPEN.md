# OPEN BUGS — Bug chưa fix (cập nhật 2026-05-24 sau v1.2.55)

> **Cách đọc:** đây là bug ACTIONABLE — có thể fix với code-only effort. KHÔNG bao gồm research-blocked (xem [BLOCKED.md](BLOCKED.md)).
>
> Mỗi bug có (a) reproduction, (b) symptom, (c) suspected root cause, (d) priority (P0/P1/P2).

---

### #143 — `__withDialogsSuppressed` silent no-op trên Premiere 26.2.2

- **Reproduction:** run ExtendScript trên Premiere 26.2.2 → `typeof UserInteractionLevel === "undefined"` AND `typeof app.userInteractionLevel === "undefined"`. Helper guard ở [src/bridge/script-builder.ts:448](../../src/bridge/script-builder.ts#L448) fall-through, `hasUI=false`, finally block skipped — helper trở thành identity function chỉ call `fn()`.
- **Symptom:** 4 tool wrap helper (`close_project`, `set_workspace`, `replace_clip`, `four_point_edit`) tin rằng dialog đã được suppress, nhưng thực tế trên 26.2.2 zero protection. Nếu dialog raise (Save Workspace, Replace Media confirmation, etc.) → bridge engine suspend cho đến khi user manually dismiss trong Premiere. Tool response không có warning, không có hint cho user.
- **Suspected:** Adobe removed entire ExtendScript interaction-level subsystem trên 26.x (xem [BLOCKED.md "ExtendScript user-interaction subsystem gone"](BLOCKED.md)). Helper code chưa biết về regression này — đoạn `try { ... } finally { ... }` guard chỉ skip silently, không log.
- **Fix options (actionable, code-only):**
  - (A) **One-time warn:** lần đầu helper được gọi và detect `typeof UserInteractionLevel === "undefined"`, emit warning vào response/log: `"WARN: dialog-suppression unavailable on this host (Premiere 26.x+) — risk of bridge suspend if a modal opens"`. Per-session warn, không spam mỗi call.
  - (B) **Per-call hint trong response:** add field `dialogSuppressActive: false` vào response của 4 tool wrap helper khi guard fail. Caller biết để cảnh báo user trước khi chạy operations có dialog risk.
  - (C) **Best-effort alternative paths:** với `close_project(save_first=false)`, đã có `closeDocument(0, 0)` 2nd-arg suppress (per-call flag, vẫn work). Với 3 tool còn lại, không có alternative — chỉ honest-warn.
- **Priority:** **P1** — silent false-protection. Workflow gãy nếu user chạy batch + 1 tool trong 4 trigger dialog → toàn bộ MCP session hang đến khi user phát hiện và mở Premiere dismiss. Không phải data-loss nên không P0.
- **Discovered:** verify-live spike 2026-05-24 (sau v1.2.55), tester yêu cầu probe modal-dismiss behavior.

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
