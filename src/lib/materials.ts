import type { Rgb } from "./types";

/** A named surface preset: base colour plus PBR metallic/roughness values. */
export interface MaterialPreset {
  id: string;
  label: string;
  color: Rgb;
  metallic: number;
  roughness: number;
}

export const MATERIAL_PRESETS: readonly MaterialPreset[] = [
  { id: "gold", label: "Gold", color: [0.95, 0.78, 0.33], metallic: 1.0, roughness: 0.15 },
  { id: "brass", label: "Brass", color: [0.789, 0.655, 0.416], metallic: 1.0, roughness: 0.22 },
  { id: "nickel", label: "Nickel", color: [0.85, 0.87, 0.88], metallic: 1.0, roughness: 0.12 },
  { id: "chrome", label: "Chrome", color: [0.95, 0.96, 0.97], metallic: 1.0, roughness: 0.05 },
  { id: "copper", label: "Copper", color: [0.85, 0.48, 0.28], metallic: 1.0, roughness: 0.2 },
  { id: "satin-aluminium", label: "Satin aluminium", color: [0.72, 0.74, 0.76], metallic: 0.85, roughness: 0.35 },
  { id: "black-oxide", label: "Black oxide", color: [0.08, 0.083, 0.09], metallic: 0.85, roughness: 0.36 },
  { id: "black-plastic", label: "Black plastic", color: [0.06, 0.065, 0.075], metallic: 0.0, roughness: 0.4 },
  { id: "ivory-paint", label: "Ivory paint", color: [0.85, 0.82, 0.74], metallic: 0.0, roughness: 0.42 },
  { id: "enamel-teal", label: "Enamel teal", color: [0.208, 0.376, 0.365], metallic: 0.0, roughness: 0.35 },
  { id: "anodized-red", label: "Anodized red", color: [0.62, 0.16, 0.12], metallic: 0.7, roughness: 0.28 },
];

export const MATERIAL_CUSTOM = "custom";

export function materialPreset(id: string): MaterialPreset | undefined {
  return MATERIAL_PRESETS.find((p) => p.id === id);
}

/** Matches a colour + metallic + roughness triple to a preset id, or "custom". */
export function matchMaterialPreset(color: Rgb, metallic: number, roughness: number): string {
  for (const preset of MATERIAL_PRESETS) {
    if (
      Math.abs(preset.metallic - metallic) < 0.02 &&
      Math.abs(preset.roughness - roughness) < 0.02 &&
      Math.abs(preset.color[0] - color[0]) < 0.02 &&
      Math.abs(preset.color[1] - color[1]) < 0.02 &&
      Math.abs(preset.color[2] - color[2]) < 0.02
    ) {
      return preset.id;
    }
  }
  return MATERIAL_CUSTOM;
}
