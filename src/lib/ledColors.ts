import { hexToRgb } from "./format";
import type { Rgb } from "./types";

/** A named LED light colour plus the dark unlit lens colour that pairs with it. */
export interface LedColorPreset {
  id: string;
  label: string;
  /** Emissive colour when the LED is lit (sRGB 0..1). */
  color: Rgb;
  /** Dark lens colour when the LED is off (sRGB 0..1). */
  offColor: Rgb;
}

function rgb(hex: string): Rgb {
  const parsed = hexToRgb(hex);
  if (!parsed) {
    throw new Error(`Invalid LED preset colour: ${hex}`);
  }
  return parsed;
}

/** Classic indicator-light colours; Red matches the Rust core's default LED. */
export const LED_COLOR_PRESETS: readonly LedColorPreset[] = [
  { id: "red", label: "Red", color: rgb("#ff3b2f"), offColor: rgb("#4a0b08") },
  { id: "orange", label: "Orange", color: rgb("#ff7a1a"), offColor: rgb("#4a2008") },
  { id: "amber", label: "Amber", color: rgb("#ffb020"), offColor: rgb("#4a2f06") },
  { id: "yellow", label: "Yellow", color: rgb("#ffe14a"), offColor: rgb("#4a3f0d") },
  { id: "green", label: "Green", color: rgb("#35d96b"), offColor: rgb("#0b3a1b") },
  { id: "cyan", label: "Cyan", color: rgb("#2fd9e0"), offColor: rgb("#073a3c") },
  { id: "blue", label: "Blue", color: rgb("#3d7bff"), offColor: rgb("#0a1e52") },
  { id: "violet", label: "Violet", color: rgb("#9b5cff"), offColor: rgb("#28114a") },
  { id: "pink", label: "Pink", color: rgb("#ff5fa8"), offColor: rgb("#4a1130") },
  { id: "white", label: "White", color: rgb("#f2f7ff"), offColor: rgb("#3c424c") },
];

/** Returned by `matchLedColorPreset` when the lit colour is hand-edited. */
export const LED_COLOR_CUSTOM = "custom";

const COLOR_TOLERANCE = 0.02;

export function ledColorPreset(id: string): LedColorPreset | undefined {
  return LED_COLOR_PRESETS.find((preset) => preset.id === id);
}

/** Matches an sRGB lit colour to a preset id, or `LED_COLOR_CUSTOM`. */
export function matchLedColorPreset(color: Rgb): string {
  for (const preset of LED_COLOR_PRESETS) {
    if (
      Math.abs(preset.color[0] - color[0]) < COLOR_TOLERANCE &&
      Math.abs(preset.color[1] - color[1]) < COLOR_TOLERANCE &&
      Math.abs(preset.color[2] - color[2]) < COLOR_TOLERANCE
    ) {
      return preset.id;
    }
  }
  return LED_COLOR_CUSTOM;
}
