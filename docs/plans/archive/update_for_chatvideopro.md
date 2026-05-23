# Notes triển khai — học từ Chat Video Pro V3.1.8

> Nguồn: phân tích `chatvideopro-V3.1.8.zxp` (CEP panel, ~400MB) ngày 2026-05-17.
> CVP = CEP panel (React 19 + ExtendScript tĩnh). Project mình = MCP server sinh ExtendScript động.
> File này ghi lại những gì đáng port vào `premiere-pro-mcp`.

---

## 🔴 ƯU TIÊN CAO — Bug tiềm ẩn

### 1. `overwriteClip` mutate master ProjectItem → phải save/restore in/out
`overwriteClip()` bắt buộc gọi `setInPoint/setOutPoint` trên **master ProjectItem trong bin**.
Đây là **mutation toàn cục** — không restore thì project hỏng vĩnh viễn.

- [ ] Audit mọi tool insert (`add_to_timeline`, `overwrite_clip`, `insert_from_source`,
      `three_point_edit`, `four_point_edit`...) xem có dùng `setInPoint/setOutPoint` không.
- [ ] Pattern CVP dùng (main_v2.jsx:6722–6756, 7502–7526):
  - Lưu `getInPoint()/getOutPoint()` theo `projectItem.nodeId` TRƯỚC khi chèn.
  - Khôi phục trong `finally` (chạy cả success lẫn exception), mediaType 4.

### 2. mediaType 2 vs 4 khi chèn
- type 4 = video+audio, type 2 = video-only.
- Nếu chèn type 4 nhưng không muốn audio → Premiere tự đặt audio linked.
- Giải pháp CVP: dùng type 2, rồi quét dọn auto-linked clip trong cửa sổ ±0.15s theo `nodeId`
  (`cvpRemoveAutoLinkedAudioNearInsert` / `...Video...`).
- [ ] Cân nhắc cho tool insert một tham số `mediaType` rõ ràng.

---

## 🟡 ƯU TIÊN TRUNG BÌNH — Helper ExtendScript đáng port

Thêm vào `src/bridge/script-builder.ts` (đã có `TICKS_PER_SECOND`, `__sanitizeForJson`):

- [ ] **`cvpSafeStringify` nhiều tầng fallback** — khi `JSON.stringify` chết, dựng lại JSON
      thủ công từ các field quan trọng thay vì trả lỗi rỗng (main_v2.jsx:241–304).
- [ ] **`findSequenceByName` fuzzy có chấm điểm** — exact → case-insensitive → prefix →
      contains, normalize `_`/`-` thành space (main_v2.jsx:117–135).
- [ ] **`findQeClipByTrackItem`** — match QE clip theo start-time + name (xử lý clip xếp
      chồng), fallback `ticks`; KHÔNG fallback sang track khác khi đã chỉ định track
      (tránh sửa nhầm clip) (main_v2.jsx:3973–4061).
- [ ] **Binary search clip theo `start.ticks`** — Premiere giữ `track.clips` sorted.
      `EXACT_TOL=1000 ticks` (~4µs hấp thụ rounding), fallback tuyến tính nếu entry hỏng
      (`cvpFindInsertedClip`, main_v2.jsx:6069–6123). Dùng cho mọi tool quét timeline lớn.
- [ ] **`_cvpComputeTrackTopologySig`** — chữ ký topology timeline (số clip + ticks
      đầu/cuối mỗi track) để invalidate cache (main_v2.jsx:33–58).
- [ ] **`computeLumetriValue`** — phân biệt tham số tuyệt đối (saturation) vs tương đối
      (cộng dồn) + clamp theo range. Áp cho ~100 `apply_*` wrapper cho nhất quán
      (main_v2.jsx:4153–4187).
- [ ] **`addLumetriViaQE`** — thử nhiều cách lookup effect (`Lumetri Color`,
      `AE.ADBE Lumetri`, exact/non-exact) — bài học bền với matchName khác版本.

---

## 🟢 Ý TƯỞNG LỚN — RAG local cho skill `tglt-video-editing`

CVP có 2 tầng RAG. Đáng nhân bản **Tầng A** (static, đóng gói sẵn):

### Kiến trúc Tầng A
- 89 docs → 912 chunk → 3 file: `training-index.json` (text) +
  `training-embeddings.bin` (Float32 phẳng) + `training-embeddings-meta.json`.
- Chunker `section-aware-v2`: `maxChunkWords:280, minChunkWords:40`,
  features: section-headers, keep-together-blocks, table-pinning.
- Embedding: model `Xenova/all-MiniLM-L6-v2`, **384 chiều**.
  `.bin` = `N × 384 float32` phẳng, index theo thứ tự `chunkIds`. Nhẹ (~1.4MB/912 chunk).

### Hybrid retrieval (quan trọng — không chỉ semantic)
`relevanceScore = semantic×alphaS + keyword×alphaK`, cộng `+0.05` bonus khi chunk
xuất hiện ở cả hai. Cosine viết tay (1 vòng for: dot + 2 magnitude).
Sau đó `expandToWindows(radius)` mở rộng ±k chunk lân cận, lọc ngưỡng `score >= 0.3`.

### TODO
- [ ] Chunk lại kho 73 dự án TGLT theo section-aware (~280 từ/chunk).
- [ ] Build script sinh `index.json` + `.bin` bằng `@huggingface/transformers` (all-MiniLM-L6-v2).
- [ ] Implement hybrid search (semantic + keyword) + `expandToWindows`.
- [ ] Embedding chạy trong Web Worker, đừng block thread chính.

---

## 📌 Tham khảo khác (chưa ưu tiên)

- Bundle Node binary + ffmpeg/ffprobe theo nền tảng → backend tự chứa; fallback sang
  bản hệ thống. Dùng `ffprobe` lấy framerate chính xác (`30000/1001`) thay vì tính gần đúng.
- Storage repair trước khi React mount: validate schema, backup snapshot, sửa từng field
  hỏng thay vì reset sạch (panel.html của CVP).
- Local Express service + health-check polling + retry backoff khi spawn process AI gen.
- `CVP_DEBUG_MODE` được build script tự lật `false` ở bản release trước khi obfuscate.
- Head/tail padding cho soundbite: `HEAD=0.25s`, `TAIL=0.75s`; suppress head-pad khi 2 clip
  kề nhau cùng file (tránh lặp từ).
- `$.sleep(50–100)` sau insert để Premiere kịp register clip trước khi đọc lại / play.

---

---

# PHỤ LỤC — đọc sâu vòng 2 (cvpAudioExport, veo-worker, api/, bundle.js)

> Bổ sung 2026-05-17 sau khi đọc tiếp 4 phần còn lại từ bản cài
> `/Library/Application Support/Adobe/CEP/extensions/Chat Video Pro`.

## A. `jsx/cvpAudioExport.jsx` (227 dòng) — export audio để transcribe
Load on-demand qua `$.evalFile()` để giữ `main_v2.jsx` không quá lớn. Đáng học:
- [ ] **`_cvp_getSequenceFps` 2 tầng**: thử `seq.timebase` (>120 = ticks/frame, ≤120 = fps
      trực tiếp), fallback `seq.getSettings().videoFrameRate` (đọc cả `.ticks` lẫn
      `.seconds`), cuối cùng fallback 30. Tin cậy hơn cách mình đang làm.
- [ ] **`getSequenceFingerprint`** — vân tay layout audio = `name@startTicks` của mọi
      audio clip, sort lại (CỐ Ý bỏ track index — đổi track không đổi audio export).
      Dùng làm cache key: chỉ transcribe lại khi fingerprint đổi. Pattern cache tốt.
- Export audio: `app.encoder.encodeSequence(seq, path, presetPath, workAreaType=0, 0)`
  với preset `.epr` bundled; `launchEncoder()` + `$.sleep(800)` trước, `startBatch()` sau.

## B. `jsx/veo-worker.jsx` (513 dòng) — ⚠️ LÀ STUB/DEAD CODE
**Cảnh báo**: file này phần lớn là **mock cho dev** — `makeHttpRequest` trả response giả
("Mock response for development - replace with actual HTTP client") vì ExtendScript Socket
không làm được HTTPS. VEO thật chạy qua Node backend (`api/`). Bài học: **đừng cố gọi
HTTPS từ ExtendScript** — không khả thi, phải qua Node/CEP. Pattern lưu job vào file JSON
ở `Folder.userData/ChatVideoPro/veo-jobs.json` + structured logging thì có thể tham khảo.

## C. `api/*.cjs` — backend AI (Express, port 3737) — NHIỀU BÀI HỌC ĐỘ BỀN

`generation-service.cjs` = Express trên `localhost:3737`, proxy tới FAL.ai/Google/OpenAI.
UI **không gọi thẳng** provider mà luôn qua backend này (giữ API key, tránh CORS).

Pattern đáng port (kể cả cho `http-server.ts` của mình):
- [ ] **`resilientFetch`** — wrapper `fetch` chèn vào SDK qua `createFalClient({fetch})`:
      retry 3 lần, **backoff mũ + jitter ±25%** (`min(2000·2^n,10000)`), phát hiện lỗi
      retry-được qua `error.cause.code` (không chỉ message), **endpoint failover** khi
      gặp 403, KHÔNG áp timeout cho upload/long-poll (`PUT`, `queue.fal.run`).
- [ ] **`dns.setDefaultResultOrder('ipv4first')`** — 1 dòng, fix lớp lỗi treo do IPv6.
- [ ] **Retry khi `EADDRINUSE`**: tự `lsof -ti:PORT | xargs kill -9` rồi thử lại — hữu
      ích cho `http-server.ts` khi port bị chiếm.
- [ ] **`falErrorParser`** — parser lỗi đa schema (`body.detail` string/array kiểu
      FastAPI, webhook format, `error`, `message`, rồi map HTTP status), tách 2 tầng
      `technicalDetails` (log) vs `message` (user) + enrich theo từ khóa thành hướng
      dẫn hành động. `sanitizeErrorForUser` chặn rò rỉ stack trace.
- [ ] **Hủy job remote khi client disconnect** — `AsyncLocalStorage` tracker +
      `req.on('close')` → `fal.queue.cancel`, có deferred-cancel khi abort xảy ra trước
      khi có `request_id`. Tránh job mồ côi tốn tiền.
- [ ] **`validateApiKeyFormat`** — kiểm format key offline (openai `sk-`, gemini `AIza`,
      fal `id:secret`) trước khi gọi mạng → fail nhanh.
- Tham khảo: `imageMetadataStripper` (strip EXIF/ICC bằng parse chunk PNG/JPEG để giảm
  size, không re-encode), `colorPipeline` (inject ICC sRGB cho ảnh AI thiếu profile),
  `rleDecoder` (giải mask SAM3 RLE → PGM → FFmpeg alphamerge ra ProRes 4444 nền trong).

## D. `bundle.js` — UI React (kiến trúc 3 tầng)
- Kiến trúc: **UI React (CEP webview) ↔ ExtendScript (`main_v2.jsx`) ↔ Node backend
  (port 3737)**. Khác mình: mình là MCP server, không có UI — nhưng tầng "ExtendScript
  bridge" thì tương đương `script-builder.ts` + `file-bridge.ts`.
- [ ] **Truyền nhị phân lớn qua CSXS event chunk 256KB** — `sendBytesAsEvent` chia file
      thành chunk, dispatch event `com.chat-premiere-pro.veo.videoChunk`. Workaround cho
      giới hạn `evalScript`. Nếu tool mình cần đẩy data lớn vào Premiere thì cần pattern này.
- **`MEDIA_MODEL_REGISTRY` + `LEGACY_VIDEO_MODEL_MIGRATIONS`** — registry tập trung mọi
  model AI + bảng di trú id cũ. Pattern hay nếu mình có registry effect/preset.
- RAG: embedding chạy hoàn toàn local qua `@huggingface/transformers` (WASM/ONNX) trong
  Web Worker `whisper/embeddings-worker-cep.js`; RAG chỉ bật khi prompt vượt
  `RAG_ACTIVATION_THRESHOLD` để tiết kiệm token. Hybrid search: `calculateHybridScore`,
  `calculateKeywordRelevance`, `expandQueryWithSynonyms`, `retrieveTopKRawSnippets`.
- License: Cloudflare Worker proxy + LemonSqueezy, có OfflineActivation (`CVP-OFFLINE-*`).

## Đã đọc hết chưa?
- ✅ `main_v2.jsx`, `cvpAudioExport.jsx`, `veo-worker.jsx` — đọc đầy đủ.
- ✅ `api/*.cjs` — de-obfuscate đủ hiểu logic.
- ✅ `bundle.js` — phân tích bằng trích xuất (string/registry/endpoint), không đọc 8.8MB tuần tự.
- Không "dính license": ZXP chỉ là zip, giải nén bình thường. Cản trở duy nhất là
  obfuscation chủ ý ở `bundle.js`/một phần `api/` — nhưng string vẫn nguyên nên dựng lại
  được toàn bộ kiến trúc.

---

## Trạng thái
- [ ] Chưa bắt đầu — file này chỉ là note để triển khai sau.
