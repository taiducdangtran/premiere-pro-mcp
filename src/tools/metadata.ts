import { buildToolScript, escapeForExtendScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getMetadataTools(bridgeOptions: BridgeOptions) {
  return {
    get_metadata: {
      description: "Get metadata for a project item",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item",
          },
        },
        required: ["item_id"],
      },
      handler: async (args: { item_id: string }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");
          
          var metadata = {};
          try {
            var xmpBlob = item.getProjectMetadata();
            metadata.projectMetadata = xmpBlob;
          } catch(e) {}
          
          try {
            var xmpBlob2 = item.getXMPMetadata();
            metadata.xmpMetadata = xmpBlob2;
          } catch(e) {}
          
          metadata.name = item.name;
          metadata.nodeId = item.nodeId;
          
          try {
            metadata.mediaPath = item.getMediaPath();
          } catch(e) {}
          
          return __result(metadata);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_metadata: {
      description: "Set project metadata on a project item",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item",
          },
          field_name: {
            type: "string",
            description: "Metadata field name (e.g., 'Column.Intrinsic.Description')",
          },
          value: {
            type: "string",
            description: "Value to set",
          },
        },
        required: ["item_id", "field_name", "value"],
      },
      handler: async (args: { item_id: string; field_name: string; value: string }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");
          
          item.setProjectMetadata("${escapeForExtendScript(args.value)}", ["${escapeForExtendScript(args.field_name)}"]);
          
          return __result({ updated: true, item: item.name, field: "${escapeForExtendScript(args.field_name)}" });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_color_label: {
      description: "Set the color label on a project item or clip",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item",
          },
          color_index: {
            type: "number",
            description: "Label color index (0=Violet, 1=Iris, 2=Caribbean, 3=Lavender, 4=Cerulean, 5=Forest, 6=Rose, 7=Mango, 8=Purple, 9=Blue, 10=Teal, 11=Magenta, 12=Tan, 13=Green, 14=Brown, 15=Yellow)",
          },
        },
        required: ["item_id", "color_index"],
      },
      handler: async (args: { item_id: string; color_index: number }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");
          
          item.setColorLabel(${args.color_index});
          return __result({ updated: true, item: item.name, colorIndex: ${args.color_index} });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_color_label: {
      description: "Get the color label of a project item",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item",
          },
        },
        required: ["item_id"],
      },
      handler: async (args: { item_id: string }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");
          
          var colorIndex = item.getColorLabel();
          return __result({ item: item.name, colorIndex: colorIndex });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_footage_interpretation: {
      description: "Get footage interpretation settings for a project item",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item",
          },
        },
        required: ["item_id"],
      },
      handler: async (args: { item_id: string }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");
          
          var interp = item.getFootageInterpretation();
          if (!interp) return __error("No footage interpretation available");
          
          return __result({
            item: item.name,
            alphaUsage: interp.alphaUsage,
            fieldType: interp.fieldType,
            frameRate: interp.frameRate,
            ignoreAlpha: interp.ignoreAlpha,
            invertAlpha: interp.invertAlpha,
            pixelAspectRatio: interp.pixelAspectRatio
          });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_footage_interpretation: {
      description: "Set footage interpretation settings for a project item",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item",
          },
          frame_rate: {
            type: "number",
            description: "Override frame rate",
          },
          pixel_aspect_ratio: {
            type: "number",
            description: "Pixel aspect ratio (1.0 = square pixels)",
          },
        },
        required: ["item_id"],
      },
      handler: async (args: { item_id: string; frame_rate?: number; pixel_aspect_ratio?: number }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");
          
          var interp = item.getFootageInterpretation();
          if (!interp) return __error("No footage interpretation available");
          
          ${args.frame_rate !== undefined ? `interp.frameRate = ${args.frame_rate};` : ""}
          ${args.pixel_aspect_ratio !== undefined ? `interp.pixelAspectRatio = ${args.pixel_aspect_ratio};` : ""}
          
          item.setFootageInterpretation(interp);
          return __result({ updated: true, item: item.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    // ---- WS-3 (v1.2.96): footage interpretation — field order + alpha channel ----
    // (set_footage_interpretation above only covers frame_rate + pixel_aspect_ratio; these
    //  extend it to the field-order and alpha-channel interpretation, with a read-back guard.)

    set_footage_field_order: {
      description: "Set a footage item's FIELD ORDER interpretation (how interlaced fields are read): 'progressive', 'upper' (upper field first), 'lower' (lower field first), or 'default' (let Premiere decide). Uses FootageInterpretation.fieldType with a read-back so a no-op surfaces as verified:false. MUTATES the project item's interpretation (not the file) — affects how the footage renders everywhere it's used.",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: { type: "string", description: "Node ID or name of the footage project item." },
          field_order: { type: "string", description: "'progressive' | 'upper' | 'lower' | 'default'.", enum: ["progressive", "upper", "lower", "default"] },
        },
        required: ["item_id", "field_order"],
      },
      handler: async (args: { item_id: string; field_order: string }) => {
        const map: Record<string, number> = { progressive: 0, upper: 1, lower: 2, default: -1 };
        const ft = map[args.field_order];
        if (ft === undefined) {
          return { success: false, error: `field_order must be one of: progressive, upper, lower, default (got '${args.field_order}')` };
        }
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found: ${escapeForExtendScript(args.item_id)}");
          if (typeof item.getFootageInterpretation !== "function") return __error("'" + item.name + "' is not interpretable footage (no getFootageInterpretation).");
          var interp = item.getFootageInterpretation();
          if (!interp) return __error("No footage interpretation available for '" + item.name + "'");
          var before = interp.fieldType;
          interp.fieldType = ${ft};
          item.setFootageInterpretation(interp);
          var after = item.getFootageInterpretation().fieldType;
          var ok = (after === ${ft});
          return __result({ set: ok, verified: ok, item: item.name, fieldOrder: "${escapeForExtendScript(args.field_order)}", fieldTypeBefore: before, fieldTypeAfter: after });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_footage_alpha_channel: {
      description: "Set a footage item's ALPHA CHANNEL interpretation: 'none' (no alpha), 'straight' (unmatted), 'premultiplied' (matted with black), or 'ignore' (ignore the alpha). Optionally invert the alpha. Uses FootageInterpretation.alphaUsage with a read-back so a no-op surfaces as verified:false. MUTATES the project item's interpretation (not the file).",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: { type: "string", description: "Node ID or name of the footage project item." },
          alpha_type: { type: "string", description: "'none' | 'straight' | 'premultiplied' | 'ignore'.", enum: ["none", "straight", "premultiplied", "ignore"] },
          invert_alpha: { type: "boolean", description: "Optionally set whether the alpha is inverted." },
        },
        required: ["item_id", "alpha_type"],
      },
      handler: async (args: { item_id: string; alpha_type: string; invert_alpha?: boolean }) => {
        const map: Record<string, number> = { none: 0, straight: 1, premultiplied: 2, ignore: 3 };
        const au = map[args.alpha_type];
        if (au === undefined) {
          return { success: false, error: `alpha_type must be one of: none, straight, premultiplied, ignore (got '${args.alpha_type}')` };
        }
        const invertLine = args.invert_alpha === undefined ? "" : `interp.invertAlpha = ${args.invert_alpha === true ? "true" : "false"};`;
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found: ${escapeForExtendScript(args.item_id)}");
          if (typeof item.getFootageInterpretation !== "function") return __error("'" + item.name + "' is not interpretable footage (no getFootageInterpretation).");
          var interp = item.getFootageInterpretation();
          if (!interp) return __error("No footage interpretation available for '" + item.name + "'");
          var before = interp.alphaUsage;
          interp.alphaUsage = ${au};
          ${invertLine}
          item.setFootageInterpretation(interp);
          var ai = item.getFootageInterpretation();
          var ok = (ai.alphaUsage === ${au});
          return __result({ set: ok, verified: ok, item: item.name, alphaType: "${escapeForExtendScript(args.alpha_type)}", alphaUsageBefore: before, alphaUsageAfter: ai.alphaUsage, invertAlpha: ai.invertAlpha });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
    get_xmp_metadata: {
      description: "Get the raw XMP metadata for a project item (includes EXIF, IPTC, Dublin Core, etc.)",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item",
          },
        },
        required: ["item_id"],
      },
      handler: async (args: { item_id: string }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");
          
          var xmp = item.getXMPMetadata();
          return __result({ item: item.name, xmpMetadata: xmp });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    set_xmp_metadata: {
      description: "Set raw XMP metadata on a project item (provide complete XMP XML string)",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item",
          },
          xmp_xml: {
            type: "string",
            description: "Complete XMP metadata XML string to set",
          },
        },
        required: ["item_id", "xmp_xml"],
      },
      handler: async (args: { item_id: string; xmp_xml: string }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");
          
          item.setXMPMetadata("${escapeForExtendScript(args.xmp_xml)}");
          return __result({ updated: true, item: item.name });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },

    get_color_space: {
      description: "Get the color space information for a project item",
      parameters: {
        type: "object" as const,
        properties: {
          item_id: {
            type: "string",
            description: "Node ID or name of the project item",
          },
        },
        required: ["item_id"],
      },
      handler: async (args: { item_id: string }) => {
        const script = buildToolScript(`
          var item = __findProjectItem("${escapeForExtendScript(args.item_id)}");
          if (!item) return __error("Item not found");
          
          var info = { item: item.name };
          try { info.colorSpace = item.getColorSpace(); } catch(e) { info.colorSpace = "unknown"; }
          try { info.originalColorSpace = item.getOriginalColorSpace(); } catch(e) {}
          try { info.embeddedLUT = item.getEmbeddedLUTID(); } catch(e) {}
          try { info.inputLUT = item.getInputLUTID(); } catch(e) {}
          
          return __result(info);
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
  };
}
