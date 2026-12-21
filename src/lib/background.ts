import type {
  ArtFit,
  Background,
  BackgroundGradient,
  BackgroundPatch,
  GradientStop,
  Rgb,
} from "./types";
import type { GradientPaint } from "./color";
import { hexToRgb, rgbToHex } from "./format";
import {
  BACKGROUND_SUMMARY_COLOR,
  BACKGROUND_SUMMARY_FLOOR,
  BACKGROUND_SUMMARY_GRADIENT,
  BACKGROUND_SUMMARY_IMAGE,
  BACKGROUND_SUMMARY_NO_FLOOR,
} from "./labels";

/**
 * Default studio backdrop matching the Rust core's `Background::default()`.
 * Fixtures and older project files may omit the field, so read it through
 * `resolveBackground` / `project.background ?? DEFAULT_BACKGROUND`.
 */
export const DEFAULT_BACKGROUND: Background = {
  color: [22 / 255, 26 / 255, 34 / 255],
  gradient: null,
  image: null,
  floor: true,
  shadow: 0.65,
};

export function resolveBackground(background?: Background | null): Background {
  return background ?? DEFAULT_BACKGROUND;
}

/** Compact subtitle used by the Layers panel and inspector header. */
export function backgroundSummary(background: Background): string {
  const surface = background.image
    ? BACKGROUND_SUMMARY_IMAGE
    : background.gradient
      ? BACKGROUND_SUMMARY_GRADIENT
      : BACKGROUND_SUMMARY_COLOR;
  const floor = background.floor ? BACKGROUND_SUMMARY_FLOOR : BACKGROUND_SUMMARY_NO_FLOOR;
  return `${surface} · ${floor}`;
}

/** Converts the stored sRGB gradient into the picker's hex-stop paint. */
export function backgroundPaintGradient(background: Background): GradientPaint | null {
  const gradient = background.gradient;
  if (!gradient) {
    return null;
  }
  return {
    mode: gradient.kind,
    angle: gradient.angle,
    stops: gradient.stops.map((stop) => ({
      position: stop.position,
      color: rgbToHex(stop.color),
    })),
  };
}

/** Converts editable picker paint back into a stored sRGB background gradient. */
export function paintToBackgroundGradient(
  paint: GradientPaint | null,
): BackgroundGradient | null {
  if (!paint) {
    return null;
  }
  const stops: GradientStop[] = paint.stops
    .map((stop) => ({
      position: stop.position,
      color: hexToRgb(stop.color) ?? ([0, 0, 0] as Rgb),
    }))
    .sort((a, b) => a.position - b.position);
  return {
    kind: paint.mode,
    angle: paint.angle,
    stops,
  };
}

/** SVG `preserveAspectRatio` for a background image fit mode. */
export function backgroundImagePreserveAspect(fit?: ArtFit | null): string {
  switch (fit) {
    case "Contain":
      return "xMidYMid meet";
    case "Stretch":
      return "none";
    case "Cover":
    default:
      return "xMidYMid slice";
  }
}

export interface BackgroundPreset {
  id: string;
  label: string;
  patch: BackgroundPatch;
}

/** Quick studio looks; they change only the shared colour, not floor/shadow prefs. */
export const BACKGROUND_PRESETS: readonly BackgroundPreset[] = [
  {
    id: "dark-studio",
    label: "Dark studio",
    patch: { color: [...DEFAULT_BACKGROUND.color] as Rgb },
  },
  {
    id: "charcoal",
    label: "Charcoal",
    patch: { color: [0.12, 0.13, 0.15] },
  },
  {
    id: "paper",
    label: "Paper white",
    patch: { color: [0.9, 0.9, 0.88] },
  },
  {
    id: "warm-sand",
    label: "Warm sand",
    patch: { color: [0.78, 0.67, 0.52] },
  },
];
