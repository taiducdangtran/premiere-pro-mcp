# Premiere MCP — Smoke-Test Checklist (1 lượt/máy)

Mục đích: mỗi máy đồng nghiệp chạy **1 lượt** để in ra **đúng version Premiere** + **nhóm tool/API nào sống/chết** trên host đó, rồi đối chiếu với baseline đã verify (**26.2.2**).

Bao trùm cả 3 transport: **CEP** (~471 tool), **UXP** (`uxp_*`), **sidecar** (headless). `ping` + `execute_extendscript` chạy được ⇒ bridge CEP khỏe; `bridge_status` cho biết UXP/sidecar.

---

## Cách dùng — dán 1 đoạn này vào Claude Desktop / Antigravity

> Chạy smoke-test Premiere giúp tôi, làm đúng 4 bước rồi tóm tắt kết quả:
> 1. Gọi tool `ping` — báo `premiereVersion` + `connected`.
> 2. Gọi tool `bridge_status` — báo CEP / UXP / sidecar bridge nào đang sống.
> 3. Gọi tool `execute_extendscript` với đúng đoạn code ES3 bên dưới, in nguyên JSON trả về.
> 4. So `version` + `advancedAlive` + `verdict` với baseline 26.2.2 (0/6, "OK - khop baseline").
>
> *(Mở sẵn 1 project có ít nhất 1 clip video trên track V1 để probe đủ phần clip-level.)*
>
> ```javascript
> function ex(o, name){ try { return (o != null) && (typeof o[name] === 'function'); } catch(e){ return false; } }
> function has(o, name){ try { return (o != null) && (typeof o[name] !== 'undefined'); } catch(e){ return false; } }
> var ver = ''; try { ver = String(app.version); } catch(e){}
> var build = ''; try { if (typeof app.build !== 'undefined') build = String(app.build); } catch(e){}
> var qeOk = false;
> try { if (typeof app.enableQE === 'function') app.enableQE(); } catch(e){}
> try { qeOk = (typeof qe !== 'undefined' && qe != null); } catch(e){ qeOk = false; }
> var proj = null, seq = null, projName='(none)', seqName='(none)';
> try { proj = app.project; if (proj) projName = String(proj.name); } catch(e){}
> try { seq = proj ? proj.activeSequence : null; if (seq) seqName = String(seq.name); } catch(e){}
> var fUserInteract = has(app,'userInteractionLevel') || (typeof UserInteractionLevel !== 'undefined');
> var fMenuCmd = ex(app,'executeMenuCommand') || ex(app,'executeCommand') || (qeOk && (ex(qe,'executeMenuCommand') || ex(qe,'executeCommand')));
> var fMulticam = ex(proj,'createNewMulticamSource') || ex(proj,'newMulticamSource');
> var fCaption = has(seq,'captionTracks');
> var clip = null;
> try { if (seq && seq.videoTracks && seq.videoTracks.numTracks > 0) { var tr = seq.videoTracks[0]; if (tr.clips && tr.clips.numItems > 0) clip = tr.clips[0]; } } catch(e){}
> var fMask = null, fTimeRemap = null;
> if (clip) { fMask = ex(clip,'addMask') || ex(clip,'addBezierMask') || ex(clip,'addMaskShape'); fTimeRemap = has(clip,'timeRemapEnabled') || ex(clip,'enableTimeRemap'); }
> var fams = [fUserInteract, fMenuCmd, fMulticam, fCaption, fMask, fTimeRemap];
> var alive=0, tested=0;
> for (var i=0;i<fams.length;i++){ if (fams[i]===null) continue; tested++; if (fams[i]) alive++; }
> var zombies = [];
> if (ex(seq,'createCaptionTrack')) zombies.push('createCaptionTrack');
> if (ex(seq,'exportFramePNG')) zombies.push('exportFramePNG');
> var major = parseInt(ver,10);
> var verdict;
> if (isNaN(major)) verdict='Khong doc duoc version.';
> else if (major>=27) verdict='Version MOI HON 26.2.2 - chua probe. Bao lai truoc khi tin.';
> else if (major===26) verdict = (alive===0) ? 'OK - khop baseline 26.x da verify. Core tools chay; nhom nang cao blocked (dung AE/UXP/UI).' : 'Version 26 nhung co '+alive+' family nang cao ALIVE bat thuong - bao lai de soi.';
> else if (major===25) verdict='Premiere 25.x - CHUA verify. Workaround 26 co the chay sai. TRANH roll/slip/slide.';
> else if (major===24) verdict='Premiere 24.x - cu, Title Designer da mat, chua test. Than trong.';
> else verdict='Premiere <=23 - chua test. Khuyen nghi nang len 26.x.';
> return __result({ version: ver, build: build, qe: qeOk, project: projName, activeSequence: seqName, clipTested: (clip!=null), families: { userInteraction_dialogSuppress: fUserInteract, menuCommandAutomation: fMenuCmd, multicamCreate: fMulticam, captionTracks: fCaption, maskBezier: fMask, timeRemapSpeedRamp: fTimeRemap }, zombieMethodsPresent: zombies, advancedAlive: alive, advancedTested: tested, verdict: verdict });
> ```

---

## Output CHUẨN trên 26.2.2 (baseline đã verify)

```json
{
  "version": "26.2.2",
  "build": "3",
  "qe": true,
  "clipTested": true,
  "families": {
    "userInteraction_dialogSuppress": false,
    "menuCommandAutomation": false,
    "multicamCreate": false,
    "captionTracks": false,
    "maskBezier": false,
    "timeRemapSpeedRamp": false
  },
  "zombieMethodsPresent": ["createCaptionTrack"],
  "advancedAlive": 0,
  "advancedTested": 6,
  "verdict": "OK - khop baseline 26.x da verify..."
}
```

Máy nào ra **giống hệt khối này** = chuẩn, dùng yên tâm.

---

## Đọc kết quả

| Trường | Ý nghĩa |
|---|---|
| `version` / `build` | Phiên bản Premiere thật của máy đó. |
| `qe: true` | QE DOM bật được (cần cho nhiều tool). `false` = bất thường. |
| `clipTested: false` | Chưa mở project/clip → phần mask + time-remap bị SKIP. Mở 1 clip rồi chạy lại. |
| `families.*: false` | Nhóm API đó **chết** (Adobe đã gỡ) → tool tương ứng honest-fail. **Trên 26.x đây là bình thường.** |
| `families.*: true` | Nhóm đó còn sống. Trên 26.x mà `true` = lạ → báo lại để soi (có thể là version cũ hoặc zombie). |
| `zombieMethodsPresent` | Hàm *tồn tại nhưng không chạy* (vd `createCaptionTrack`). **Đừng tin là dùng được.** |
| `advancedAlive` | Số nhóm nâng cao còn sống. Baseline 26.x = **0/6**. |
| `verdict` | Kết luận tự động theo version. |

**Lưu ý quan trọng:** probe chỉ kiểm tra *sự tồn tại* của API, không đảm bảo *chạy đúng* (xem `createCaptionTrack` là zombie). Vì vậy `true` chỉ là "đáng để thử", không phải "chắc chắn dùng được".

### Verdict theo version
- **26.x** → khớp baseline đã verify. ~471 CEP tool + core dùng tốt; nhóm nâng cao (mask/caption/multicam/time-remap) blocked → đi đường AE round-trip / UXP / làm trong UI.
- **25.x** → CHƯA verify. Workaround tune cho 26 có thể sai. **Tránh roll/slip/slide** (nguy cơ phá timeline ~69.600s trên 25.4).
- **24.x** → cũ, Title Designer đã mất; chưa test → thận trọng.
- **≤23** → không hỗ trợ/chưa test → nâng lên 26.x.
- **≥27** → mới hơn baseline, Adobe hay đổi API → chạy test này + báo lại trước khi tin.

---

## Khi nào coi là PASS
1. `ping` → `connected: true` + version hiện ra.
2. `bridge_status` → ít nhất **CEP bridge live** (UXP/sidecar tùy nhu cầu).
3. `execute_extendscript` → trả JSON, `verdict` bắt đầu bằng `OK` (với 26.x).

Lệch bất cứ đâu (version ≠ 26.x, `advancedAlive > 0` trên 26, `qe: false`, CEP bridge chết) → gửi nguyên JSON về cho dev.
