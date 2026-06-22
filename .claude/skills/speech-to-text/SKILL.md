---
name: speech-to-text
description: Transcribe audio/video in Premiere Pro — generate auto-captions, export SRT, create caption track, cut filler words. In After Effects — import SRT as text layers, generate subtitles from transcript. Use when: "transcribe", "transcription", "subtitles", "captions", "SRT", "caption track", "speech to text", "tạo phụ đề", "transcript", "cắt filler words", "ừm à". Requires active Premiere Pro or After Effects project via MCP.
---

# Speech to Text — Premiere Pro & After Effects

## Workflow: Premiere Pro

### 1. Check transcript status
```
mcp__premiere-pro__uxp_has_transcript
```
Returns whether the active sequence already has a transcript.

### 2. Generate transcript (choose one)
| Situation | Tool |
|-----------|------|
| Active sequence with media on timeline | `mcp__premiere-pro__transcribe_sequence` |
| Specific audio/video file path | `mcp__premiere-pro__transcribe_local` |
| Import existing transcript file | `mcp__premiere-pro__uxp_import_transcript` |

### 3. After transcription — next steps

| Goal | Tool |
|------|------|
| Add caption track to sequence | `mcp__premiere-pro__create_caption_track` |
| Export as SRT file | `mcp__premiere-pro__export_captions` |
| View/edit captions | `mcp__premiere-pro__get_captions` |
| Edit single caption | `mcp__premiere-pro__update_caption` |
| Add caption manually | `mcp__premiere-pro__add_caption` |
| Remove caption | `mcp__premiere-pro__remove_caption` |
| Export full transcript text | `mcp__premiere-pro__uxp_export_transcript` |
| Find silence/gaps | `mcp__premiere-pro__analyze_transcript_gaps` |
| Remove filler words (ừm, à, uh) | `mcp__premiere-pro__cut_filler_words_local` |
| Batch export subtitles | `mcp__premiere-pro__batch_autosub_export` |
| Generate chapter markers | `mcp__premiere-pro__generate_chapters_from_markers` |

### Common: Export SRT for YouTube/social
1. `transcribe_sequence` (or `uxp_has_transcript` if already done)
2. `export_captions` → specify output path + format (SRT/VTT)

### Common: Cut filler words from spoken content
1. `transcribe_local` on the audio file
2. `cut_filler_words_local` → removes ừm, à, uh, er automatically
3. Review result in timeline

## Workflow: After Effects

### Import SRT as animated text layers
```
mcp__ae-mcp__import_srt_as_text_layers
```
Converts an SRT file into time-synced text layers on an AE composition.

### Generate subtitles from existing Premiere transcript
```
mcp__ae-mcp__generate_subtitles_from_transcript
```
Reads transcript from Premiere and creates subtitle layers in AE.

## Language Support

Premiere's transcription supports Vietnamese, English, and other languages.
Specify language explicitly when calling `transcribe_sequence` if auto-detect fails.

## Tips

- Transcription works best on isolated dialogue tracks (A1/A2) with minimal background noise
- For multi-speaker content, use `analyze_transcript_gaps` to find natural speaker boundaries
- `cut_filler_words_local` is destructive — ripple-deletes the filler clips from the timeline
- SRT export via `export_captions` can target Captions track or Transcript
