import { clamp, hexToRgb, rgbToHex } from "./format";
import type { Rgb } from "./types";

/** Hue/saturation/value colour, with hue in degrees and S/V in 0..1. */
export interface Hsv {
  h: number;
  s: number;
  v: number;
}

export interface Point {
  x: number;
  y: number;
}

/** The three corners of the hue-compatible saturation/value triangle. */
export interface HueTriangle {
  /** Pure hue corner. */
  apex: Point;
  /** White corner. */
  white: Point;
  /** Black corner. */
  black: Point;
}

/** A point sampled in the triangle, with its clamped colour and point. */
export interface TriangleSample {
  s: number;
  v: number;
  point: Point;
  inside: boolean;
}

export const RECENT_COLOR_LIMIT = 8;
const RECENT_COLORS_KEY = "pedal-forge.recent-colours";

/** Wraps any hue angle into the half-open range [0, 360). */
export function normalizeHue(hue: number): number {
  if (!Number.isFinite(hue)) {
    return 0;
  }
  return ((hue % 360) + 360) % 360;
}

/** Converts HSV (hue degrees, saturation and value 0..1) to sRGB 0..1. */
export function hsvToRgb(hue: number, saturation: number, value: number): Rgb {
  const h = normalizeHue(hue);
  const s = clamp(saturation, 0, 1);
  const v = clamp(value, 0, 1);
  const chroma = v * s;
  const segment = h / 60;
  const second = chroma * (1 - Math.abs((segment % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (segment < 1) {
    r = chroma;
    g = second;
  } else if (segment < 2) {
    r = second;
    g = chroma;
  } else if (segment < 3) {
    g = chroma;
    b = second;
  } else if (segment < 4) {
    g = second;
    b = chroma;
  } else if (segment < 5) {
    r = second;
    b = chroma;
  } else {
    r = chroma;
    b = second;
  }
  const match = v - chroma;
  return [r + match, g + match, b + match];
}

/** Converts an sRGB colour (0..1 channels) to HSV. */
export function rgbToHsv(rgb: Rgb): Hsv {
  const r = clamp(rgb[0], 0, 1);
  const g = clamp(rgb[1], 0, 1);
  const b = clamp(rgb[2], 0, 1);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let h = 0;
  if (delta > 0) {
    if (max === r) {
      h = ((g - b) / delta) % 6;
    } else if (max === g) {
      h = (b - r) / delta + 2;
    } else {
      h = (r - g) / delta + 4;
    }
    h *= 60;
  }
  return {
    h: normalizeHue(h),
    s: max === 0 ? 0 : delta / max,
    v: max,
  };
}

/**
 * The triangle's apex points at the current hue on the wheel. Rotating with the
 * hue keeps the pure colour under the apex while white and black stay on the
 * two opposite corners.
 */
export function hueTriangle(cx: number, cy: number, radius: number, hue: number): HueTriangle {
  const apexAngle = ((normalizeHue(hue) - 90) * Math.PI) / 180;
  const offset = (Math.PI * 2) / 3;
  const at = (angle: number): Point => ({
    x: cx + Math.cos(angle) * radius,
    y: cy + Math.sin(angle) * radius,
  });
  return {
    apex: at(apexAngle),
    white: at(apexAngle - offset),
    black: at(apexAngle + offset),
  };
}

/** Point on the hue wheel at `hue` (0° is at the top, clockwise). */
export function huePoint(hue: number, cx: number, cy: number, radius: number): Point {
  const angle = ((normalizeHue(hue) - 90) * Math.PI) / 180;
  return {
    x: cx + Math.cos(angle) * radius,
    y: cy + Math.sin(angle) * radius,
  };
}

/** Hue under a wheel point; 0° at the top, increasing clockwise. */
export function pointToHue(point: Point, cx: number, cy: number): number {
  const degrees = (Math.atan2(point.y - cy, point.x - cx) * 180) / Math.PI + 90;
  return normalizeHue(degrees);
}

/** Barycentric weights for (apex, white, black), or null for a degenerate triangle. */
export function triangleBarycentric(
  triangle: HueTriangle,
  point: Point,
): [number, number, number] | null {
  const { apex: a, white: w, black: k } = triangle;
  const denominator = (w.y - k.y) * (a.x - k.x) + (k.x - w.x) * (a.y - k.y);
  if (Math.abs(denominator) < 1e-9) {
    return null;
  }
  const alpha =
    ((w.y - k.y) * (point.x - k.x) + (k.x - w.x) * (point.y - k.y)) / denominator;
  const beta =
    ((k.y - a.y) * (point.x - k.x) + (a.x - k.x) * (point.y - k.y)) / denominator;
  return [alpha, beta, 1 - alpha - beta];
}

/** Maps S/V (both 0..1) into the hue triangle. */
export function svToTrianglePoint(
  triangle: HueTriangle,
  saturation: number,
  value: number,
): Point {
  const s = clamp(saturation, 0, 1);
  const v = clamp(value, 0, 1);
  const alpha = v * s;
  const beta = v * (1 - s);
  const gamma = 1 - v;
  return {
    x: alpha * triangle.apex.x + beta * triangle.white.x + gamma * triangle.black.x,
    y: alpha * triangle.apex.y + beta * triangle.white.y + gamma * triangle.black.y,
  };
}

/**
 * Samples a point in the triangle. Points outside the triangle are projected
 * onto its nearest edge (in barycentric space), so dragging past an edge still
 * follows the pointer smoothly without leaving the gamut.
 */
export function sampleHueTriangle(triangle: HueTriangle, point: Point): TriangleSample {
  const raw = triangleBarycentric(triangle, point);
  if (!raw) {
    return { s: 0, v: 1, point: triangle.white, inside: false };
  }
  const inside = raw[0] >= -1e-6 && raw[1] >= -1e-6 && raw[2] >= -1e-6;
  const clamped = raw.map((weight) => clamp(weight, 0, 1)) as [number, number, number];
  const total = clamped[0] + clamped[1] + clamped[2];
  let alpha = 0;
  let beta = 1;
  let gamma = 0;
  if (total > 1e-9) {
    alpha = clamped[0] / total;
    beta = clamped[1] / total;
    gamma = clamped[2] / total;
  }
  const value = alpha + beta;
  const saturation = value > 1e-9 ? alpha / value : 0;
  return {
    s: clamp(saturation, 0, 1),
    v: clamp(value, 0, 1),
    point: {
      x: alpha * triangle.apex.x + beta * triangle.white.x + gamma * triangle.black.x,
      y: alpha * triangle.apex.y + beta * triangle.white.y + gamma * triangle.black.y,
    },
    inside,
  };
}

/* Gradients ---------------------------------------------------------------- */

export type PaintMode = "solid" | "linear" | "radial";

/** A stop shared by the editable gradient state and the preset definitions. */
export interface GradientColorStop {
  position: number;
  color: string;
}

/** Editable gradient paint exchanged between the picker and its hosts. */
export interface GradientPaint {
  mode: Exclude<PaintMode, "solid">;
  angle: number;
  stops: GradientColorStop[];
}

export interface GradientPreset {
  id: string;
  name: string;
  stops: readonly GradientColorStop[];
}

export const MAX_GRADIENT_STOPS = 8;

/** Presets use the studio's brass/copper palette plus a few vivid pairings. */
export const GRADIENT_PRESETS: readonly GradientPreset[] = [
  {
    id: "brass",
    name: "Brass",
    stops: [
      { position: 0, color: "#f2ba57" },
      { position: 50, color: "#e3a640" },
      { position: 100, color: "#5f3f12" },
    ],
  },
  {
    id: "dusk",
    name: "Dusk",
    stops: [
      { position: 0, color: "#ffb36b" },
      { position: 50, color: "#d9557a" },
      { position: 100, color: "#35286e" },
    ],
  },
  {
    id: "mint",
    name: "Mint",
    stops: [
      { position: 0, color: "#c9f5d4" },
      { position: 50, color: "#36a59d" },
      { position: 100, color: "#0d3b45" },
    ],
  },
  {
    id: "ocean",
    name: "Ocean",
    stops: [
      { position: 0, color: "#a6ecff" },
      { position: 50, color: "#3b82d6" },
      { position: 100, color: "#111b4a" },
    ],
  },
  {
    id: "ember",
    name: "Ember",
    stops: [
      { position: 0, color: "#ffe18a" },
      { position: 50, color: "#e9663f" },
      { position: 100, color: "#45101c" },
    ],
  },
];

/** Returns a new stop list sorted from 0% to 100%, keeping ids intact. */
export function sortGradientStops<T extends GradientColorStop>(stops: readonly T[]): T[] {
  return stops
    .map((stop, index) => ({ stop, index }))
    .sort((a, b) => {
      const delta = clamp(a.stop.position, 0, 100) - clamp(b.stop.position, 0, 100);
      return delta !== 0 ? delta : a.index - b.index;
    })
    .map((entry) => entry.stop);
}

/** Mixes two hex colours; amount 0 returns `from` and 1 returns `to`. */
export function mixHex(from: string, to: string, amount: number): string {
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  if (!a || !b) {
    return normalizeHex(from) ?? "#000000";
  }
  const t = clamp(amount, 0, 1);
  return rgbToHex([
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ]);
}

/** Builds a two-stop starter gradient anchored on the current colour. */
export function makeDefaultGradient(hex: string): GradientColorStop[] {
  const base = normalizeHex(hex) ?? "#000000";
  const rgb = hexToRgb(base) ?? [0, 0, 0];
  const luma = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const end = luma > 0.55 ? "#000000" : "#ffffff";
  return [
    { position: 0, color: base },
    { position: 100, color: mixHex(base, end, 0.48) },
  ];
}

/**
 * CSS for a gradient preview. Linear gradients use CSS degrees (180° is
 * top-to-bottom, 90° is left-to-right); radial gradients ignore the angle.
 */
export function gradientCss(
  stops: readonly GradientColorStop[],
  mode: Exclude<PaintMode, "solid">,
  angle = 180,
): string {
  const sorted = sortGradientStops(stops);
  if (sorted.length === 0) {
    return "none";
  }
  const list = sorted
    .map((stop) => {
      const color = normalizeHex(stop.color) ?? "#000000";
      const position = Math.round(clamp(stop.position, 0, 100));
      return `${color} ${position}%`;
    })
    .join(", ");
  if (mode === "radial") {
    return `radial-gradient(ellipse at 50% 50%, ${list})`;
  }
  const direction = Math.round(normalizeHue(angle)) % 360;
  return `linear-gradient(${direction}deg, ${list})`;
}

/** Samples the gradient at `position` (0..100), interpolating in sRGB. */
export function sampleGradient(stops: readonly GradientColorStop[], position: number): string {
  const sorted = sortGradientStops(stops);
  if (sorted.length === 0) {
    return "#000000";
  }
  const p = clamp(position, 0, 100);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (p <= first.position) {
    return normalizeHex(first.color) ?? "#000000";
  }
  if (p >= last.position) {
    return normalizeHex(last.color) ?? "#000000";
  }
  for (let index = 1; index < sorted.length; index += 1) {
    const right = sorted[index];
    if (p <= right.position) {
      const left = sorted[index - 1];
      const span = right.position - left.position;
      const t = span > 1e-9 ? (p - left.position) / span : 1;
      return mixHex(left.color, right.color, t);
    }
  }
  return normalizeHex(last.color) ?? "#000000";
}

/** True when the editable stops match a preset's colours and positions. */
export function gradientMatchesPreset(
  stops: readonly GradientColorStop[],
  preset: GradientPreset,
): boolean {
  const a = sortGradientStops(stops);
  const b = sortGradientStops(preset.stops);
  if (a.length !== b.length) {
    return false;
  }
  return a.every((stop, index) => {
    const other = b[index];
    return (
      Math.abs(clamp(stop.position, 0, 100) - clamp(other.position, 0, 100)) < 0.5 &&
      normalizeHex(stop.color) === normalizeHex(other.color)
    );
  });
}

/* Recent colours ----------------------------------------------------------- */

function browserStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Normalises a hex string to lowercase `#rrggbb`, or null when invalid. */
export function normalizeHex(hex: string): string | null {
  const rgb = hexToRgb(hex);
  return rgb ? rgbToHex(rgb) : null;
}

/** Returns a new recent list with `hex` first, de-duplicated and capped. */
export function pushRecentColor(
  list: readonly string[],
  hex: string,
  limit = RECENT_COLOR_LIMIT,
): string[] {
  const normalized = normalizeHex(hex);
  if (!normalized) {
    return [...list];
  }
  const rest = list
    .map((item) => normalizeHex(item))
    .filter((item): item is string => item !== null && item !== normalized);
  return [normalized, ...rest].slice(0, Math.max(0, limit));
}

function sanitizeRecentList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") {
      continue;
    }
    const normalized = normalizeHex(item);
    if (normalized && !result.includes(normalized) && result.length < RECENT_COLOR_LIMIT) {
      result.push(normalized);
    }
  }
  return result;
}

/** Reads and validates the saved recent colours. Never throws. */
export function readRecentColors(storage: Storage | null = browserStorage()): string[] {
  if (!storage) {
    return [];
  }
  try {
    const raw = storage.getItem(RECENT_COLORS_KEY);
    if (!raw) {
      return [];
    }
    return sanitizeRecentList(JSON.parse(raw));
  } catch {
    return [];
  }
}

/** Saves the recent colours. Storage failures are ignored. */
export function writeRecentColors(
  colors: readonly string[],
  storage: Storage | null = browserStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(RECENT_COLORS_KEY, JSON.stringify(sanitizeRecentList(colors)));
  } catch {
    // Private browsing or a full quota: the in-memory history still works.
  }
}

/** Test helper: removes the persisted recent colours. */
export function clearStoredRecentColors(storage: Storage | null = browserStorage()): void {
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(RECENT_COLORS_KEY);
  } catch {
    // Ignore unavailable storage.
  }
}
