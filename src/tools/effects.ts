import { BridgeOptions } from "../bridge/file-bridge.js";
import { getEffectsCoreTools } from "./effects-core.js";
import { getEffectsBlurShadowTools } from "./effects-blur-shadow.js";
import { getEffectsKeyStabilizeLumetriTools } from "./effects-key-stabilize-lumetri.js";
import { getEffectsStylizeTools } from "./effects-stylize.js";
import { getEffectsVrTools } from "./effects-vr.js";
import { getEffectsPerspectiveFlipTools } from "./effects-perspective-flip.js";
import { getEffectsGenerateTools } from "./effects-generate.js";
import { getEffectsExtendedTools } from "./effects-extended.js";
import { getEffectsFilmImpactTools } from "./effects-film-impact.js";
import { getEffectsLookPresetsTools } from "./effects-look-presets.js";

export function getEffectsTools(bridgeOptions: BridgeOptions) {
  return {
    ...getEffectsCoreTools(bridgeOptions),
    ...getEffectsBlurShadowTools(bridgeOptions),
    ...getEffectsKeyStabilizeLumetriTools(bridgeOptions),
    ...getEffectsStylizeTools(bridgeOptions),
    ...getEffectsVrTools(bridgeOptions),
    ...getEffectsPerspectiveFlipTools(bridgeOptions),
    ...getEffectsGenerateTools(bridgeOptions),
    ...getEffectsExtendedTools(bridgeOptions),
    ...getEffectsFilmImpactTools(bridgeOptions),
    ...getEffectsLookPresetsTools(bridgeOptions),
  };
}
