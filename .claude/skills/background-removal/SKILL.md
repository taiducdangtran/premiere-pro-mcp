---
name: background-removal
description: Remove or key out backgrounds in After Effects — green/blue screen Keylight, Rotobrush rotoscope, Content-Aware Fill, Mocha Pro tracking mask. Use when: "remove background", "key out", "keying", "green screen", "chroma key", "blue screen", "xóa nền", "tách nền", "rotobrush", "rotoscope", "content aware fill", "alpha", "transparent", "matte", "mocha". Requires active After Effects project via MCP.
---

# Background Removal — After Effects

## Choose Technique

| Footage type | Technique | Tool |
|-------------|-----------|------|
| Green/blue screen, solid color BG | **Keylight** | `apply_keylight` |
| Complex subject, no solid color BG | **Rotobrush / Mask** | `add_mask` |
| Still background, moving foreground | **Content-Aware Fill** | `apply_content_aware_fill_workflow` |
| Complex tracking shape needed | **Mocha Pro** | `apply_mocha_workflow` |
| Matte from another layer | **Set Matte** | `apply_set_matte` |

---

## 1. Green/Blue Screen — Keylight

```
mcp__ae-mcp__apply_keylight
```

After applying Keylight, clean edges:
```
mcp__ae-mcp__apply_edge_feather_advanced
```

Full workflow:
1. `apply_keylight` — pick the screen color, set Screen Gain
2. `apply_edge_feather_advanced` — feather + choke edges for clean composite
3. `set_track_matte` if needed to contain the key

**Parameters to set via `modify_effect_properties`:**
- Screen Colour (click the BG color to key)
- Screen Gain (increase to pull more of the key)
- Screen Balance (adjust for green vs blue)
- Clip Black / Clip White (in Screen Matte section)

---

## 2. Rotobrush / Manual Mask

For subjects without a solid-color background:

```
mcp__ae-mcp__add_mask
```

Draw mask path → use Rotobrush inside AE UI. MCP applies the mask layer.
After masking, refine edges:
```
mcp__ae-mcp__apply_edge_feather_advanced
```

---

## 3. Content-Aware Fill

Best for: removing a tracked object from a mostly-static or slow-moving shot.

```
mcp__ae-mcp__apply_content_aware_fill_workflow
```

Workflow: mask the unwanted object first (`add_mask`) → run Content-Aware Fill to patch the background behind it.

---

## 4. Mocha Pro (complex shapes)

For tracking a complex shape across motion:

```
mcp__ae-mcp__apply_mocha_workflow
```

Mocha creates a tracked roto shape. MCP applies the workflow and returns the matte layer.

---

## 5. Set Matte (matte from another layer)

When using a pre-made alpha/luma matte from another layer:

```
mcp__ae-mcp__apply_set_matte
mcp__ae-mcp__set_track_matte
```

---

## After Removing the Background

Place the keyed subject over a new background:
- `mcp__ae-mcp__add_av_layer` — import background footage/image
- `mcp__ae-mcp__apply_light_wrap` — blend subject edges with new background lighting
- `mcp__ae-mcp__apply_color_finesse_workflow` — color-match subject to new BG

## Troubleshooting

| Problem | Fix |
|---------|-----|
| Fringing / colored edge | `apply_edge_feather_advanced`, increase Choke |
| Hair / fine detail lost | Use Rotobrush in AE UI, Refine Edge tool |
| Flickering key | Increase Screen Pre-blur in Keylight |
| Semi-transparent areas | Adjust Clip Black in Keylight Screen Matte |
