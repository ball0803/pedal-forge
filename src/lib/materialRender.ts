import { mixHex } from "./color";
import { clamp, rgbToHex } from "./format";
import type { Rgb } from "./types";

/** Shading recipe for the studio-lit material ball preview. */
export interface MaterialRender {
  /** Radial shading of the ball, from key light to shadow. */
  stops: readonly (readonly [offset: number, color: string])[];
  /** Colour of the studio key-light reflection. */
  specular: string;
  specularOpacity: number;
  /** Radius of the focused highlight, in viewBox units. */
  specularRadius: readonly [number, number];
  /** Colour of the light bouncing off the studio floor. */
  bounce: string;
  bounceOpacity: number;
  /** Strength of the dark horizon reflected across the middle of the ball. */
  bandOpacity: number;
  grainOpacity: number;
}

function scaleRgb(color: Rgb, factor: number): string {
  return rgbToHex([
    clamp(color[0] * factor, 0, 1),
    clamp(color[1] * factor, 0, 1),
    clamp(color[2] * factor, 0, 1),
  ]);
}

/**
 * Derives a metallic or plastic studio render from a PBR surface: base
 * colour, metallic (0..1) and roughness (0..1). Brighter, glossier metals get
 * tighter highlights and stronger reflections; rough dielectrics keep their
 * diffuse body colour with a broad soft sheen.
 */
export function materialRender(
  color: Rgb,
  metallic: number,
  roughness: number,
): MaterialRender {
  const m = clamp(metallic, 0, 1);
  const r = clamp(roughness, 0, 1);
  const sharp = 1 - r;
  const metal = m >= 0.5;
  const base = rgbToHex(color);
  const luma = 0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2];
  const darkness = clamp(1 - luma * 1.2, 0, 1);
  const brightness = clamp(0.6 + 0.4 * Math.min(1, luma * 2.2), 0.6, 1);

  const hot = mixHex(
    scaleRgb(color, metal ? 2.3 + sharp * 0.5 : 1.55 + sharp * 0.3),
    "#ffffff",
    metal ? 0.14 + darkness * 0.32 : 0.08 + darkness * 0.34,
  );
  const light = mixHex(
    scaleRgb(color, metal ? 1.45 + sharp * 0.25 : 1.18 + sharp * 0.12),
    "#ffffff",
    metal ? 0.04 + darkness * 0.22 : 0.04 + darkness * 0.24,
  );
  const mid = mixHex(base, "#000000", 0.22 + r * 0.2);
  const shade = mixHex(base, "#000000", 0.48 + r * 0.16);
  const deep = mixHex(base, "#000000", 0.72 + r * 0.12);
  const bounce = mixHex(base, "#ffffff", 0.35);

  return {
    stops: [
      [0, hot],
      [0.1 + r * 0.08, light],
      [0.38, mixHex(base, "#ffffff", metal ? 0.02 : 0)],
      [0.62, mid],
      [0.84, shade],
      [1, deep],
    ],
    specular: mixHex("#ffffff", base, metal ? 0.14 : 0.06),
    specularOpacity:
      (metal ? 0.55 + 0.45 * sharp : 0.45 + 0.35 * sharp) * brightness,
    specularRadius: [7 + r * 13, 4.5 + r * 8] as const,
    bounce,
    bounceOpacity:
      (metal ? 0.5 : 0.28) *
      (0.55 + 0.45 * sharp) *
      (0.45 + 0.55 * Math.min(1, luma * 1.6)),
    bandOpacity: metal
      ? 0.12 + 0.34 * sharp * (1 - 0.3 * r)
      : 0.08 + 0.14 * m,
    grainOpacity: m * (0.35 + 0.3 * r),
  };
}
