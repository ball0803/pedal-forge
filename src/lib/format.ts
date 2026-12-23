import { componentDef } from "./components";
import { jackPlacement } from "./jackPlacement";
import type { Enclosure, Part, Project, Rgb } from "./types";
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from "./types";

/**
 * Clamps a number into the inclusive range. Non-finite values fall back to
 * `min` so NaN or infinities cannot leak into model data.
 */
export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}
/** Orbit angles of the 3D preview, in degrees. */
export interface Orbit {
  /** Horizontal angle around the enclosure; 0 looks at the front face. */
  yaw: number;
  /** Camera elevation above the panel. */
  pitch: number;
}
/** Default 3D preview orbit; matches the core's 3/4 camera direction [0.66, 0.82, 1.24]. */
export const DEFAULT_ORBIT: Readonly<Orbit> = { yaw: 0, pitch: 72 };
/** Lowest and highest camera elevation of the 3D preview, in degrees. */
export const ORBIT_PITCH_MIN = -90;
export const ORBIT_PITCH_MAX = 90;
/** Wraps a yaw angle into (-180, 180]; a non-finite value falls back to the default. */
export function normalizeYaw(yaw: number): number {
  if (!Number.isFinite(yaw)) {
    return DEFAULT_ORBIT.yaw;
  }
  const wrapped = ((((yaw + 180) % 360) + 360) % 360) - 180;
  return wrapped === -180 ? 180 : wrapped;
}
/** Sanitizes orbit angles: yaw wrapped to (-180, 180], pitch clamped to the camera limits. */
export function clampOrbit(yaw: number, pitch: number): Orbit {
  const safePitch = Number.isFinite(pitch)
    ? clamp(pitch, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX)
    : DEFAULT_ORBIT.pitch;
  return { yaw: normalizeYaw(yaw), pitch: safePitch };
}

function channelToHex(channel: number): string {
  const byte = Math.round(clamp(channel, 0, 1) * 255);
  return byte.toString(16).padStart(2, "0");
}

/** Converts an sRGB colour (channels 0..1) into a lowercase `#rrggbb` string. */
export function rgbToHex(rgb: Rgb): string {
  return `#${channelToHex(rgb[0])}${channelToHex(rgb[1])}${channelToHex(rgb[2])}`;
}

/** Parses `#rgb` or `#rrggbb` (with or without the hash) into sRGB channels. */
export function hexToRgb(hex: string): Rgb | null {
  let text = hex.trim().toLowerCase();
  if (text.startsWith("#")) {
    text = text.slice(1);
  }
  if (/^[0-9a-f]{3}$/.test(text)) {
    text = text
      .split("")
      .map((char) => char + char)
      .join("");
  }
  if (!/^[0-9a-f]{6}$/.test(text)) {
    return null;
  }
  const value = Number.parseInt(text, 16);
  return [
    ((value >> 16) & 0xff) / 255,
    ((value >> 8) & 0xff) / 255,
    (value & 0xff) / 255,
  ];
}

/** Formats an sRGB colour as a CSS `rgb(...)` string. */
export function rgbCss(rgb: Rgb): string {
  const r = Math.round(clamp(rgb[0], 0, 1) * 255);
  const g = Math.round(clamp(rgb[1], 0, 1) * 255);
  const b = Math.round(clamp(rgb[2], 0, 1) * 255);
  return `rgb(${r}, ${g}, ${b})`;
}

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/** Formats a byte count as a short human-readable size (binary units). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  if (unit === 0) {
    return `${Math.round(value)} B`;
  }
  const text = value >= 100 ? value.toFixed(0) : value.toFixed(1);
  return `${text.replace(/\.0$/, "")} ${BYTE_UNITS[unit]}`;
}

/**
 * Formats a number with up to `decimals` fractional digits, trimming trailing
 * zeros so 112.0 reads as "112" and 60.50 as "60.5".
 */
export function formatNumber(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) {
    return "0";
  }
  const digits = Math.max(0, Math.min(6, Math.trunc(decimals)));
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  if (rounded === 0) {
    return "0";
  }
  if (digits === 0) {
    return rounded.toFixed(0);
  }
  return rounded.toFixed(digits).replace(/\.?0+$/, "");
}

/** Joins shortcut tokens into a display accelerator, e.g. "Ctrl+Shift+Z". */
export function formatAccelerator(keys: readonly string[]): string {
  return keys.join("+");
}

/** Normalises an unknown thrown value into a readable message. */
export function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.length > 0) {
      return message;
    }
  }
  try {
    const text = JSON.stringify(error);
    if (text && text !== "{}") {
      return text;
    }
  } catch {
    // Fall through to String().
  }
  return String(error);
}

/** Formats seconds as mm:ss for the export elapsed timer. */
export function formatElapsed(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, totalSeconds) : 0;
  const whole = Math.floor(safe);
  const minutes = Math.floor(whole / 60);
  const seconds = whole % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/** Formats an approximate export duration, e.g. "~4 min 30 s". */
export function formatEstimate(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, totalSeconds) : 0;
  if (safe < 60) {
    const rounded = Math.max(5, Math.round(safe / 5) * 5);
    if (rounded < 60) {
      return `~${rounded} s`;
    }
  }
  if (safe < 3600) {
    const total = Math.max(60, Math.round(safe / 10) * 10);
    if (total < 3600) {
      const minutes = Math.floor(total / 60);
      const seconds = total % 60;
      return seconds === 0 ? `~${minutes} min` : `~${minutes} min ${seconds} s`;
    }
  }
  const totalMinutes = Math.round(safe / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `~${hours} h` : `~${hours} h ${minutes} min`;
}

/** Joins a directory and a child name without doubling separators. */
export function joinPath(dir: string, name: string): string {
  if (!dir) {
    return name;
  }
  const separator = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
  const trimmed = dir.replace(/[\\/]+$/, "");
  return trimmed ? `${trimmed}${separator}${name}` : `${separator}${name}`;
}

/** Splits a bundle-relative path into its directory and base name. */
export function splitFilePath(path: string): { dir: string; base: string } {
  const normalized = path.replace(/\\/g, "/").replace(/^\.?\//, "");
  const index = normalized.lastIndexOf("/");
  if (index < 0) {
    return { dir: "", base: normalized };
  }
  return { dir: normalized.slice(0, index), base: normalized.slice(index + 1) };
}

/**
 * Pixels per millimetre the core uses for the top view's 1024 × 750 frame.
 * Mirrors the raster layout so pointer math works before the first frame.
 */
export function topPpm(enclosure: Pick<Enclosure, "w" | "d">): number {
  const across = (LOGICAL_WIDTH - 90) / (Math.max(1, enclosure.w) + 36);
  const down = (LOGICAL_HEIGHT - 84) / (Math.max(1, enclosure.d) + 36);
  return Math.max(0.1, Math.min(across, down));
}

export interface PartOverlay {
  /** Normalised horizontal centre on the preview image, 0..1. */
  u: number;
  /** Normalised vertical centre on the preview image, 0..1. */
  v: number;
  /** Ring radius as a fraction of the preview width. */
  r_rel: number;
}

export interface PartCenter {
  x: number;
  z: number;
}

/** Centre of a part in top-view millimetres; jacks sit on the enclosure perimeter. */
export function partCenterMm(
  part: Pick<Part, "kind" | "x" | "z" | "side">,
  enclosure: Pick<Enclosure, "w" | "d">,
): PartCenter {
  if (part.kind === "Jack") {
    const { x, z } = jackPlacement(part, enclosure);
    return { x, z };
  }
  return { x: part.x, z: part.z };
}

/**
 * Read-only overlay geometry for the selection ring. Mirrors the core's top
 * view: Knob centre (x, z) with radius size × 0.55; Footswitch 15 mm; Toggle
 * 9 mm; LED max(size, 8) × 0.6 mm; Jack on the enclosure perimeter with radius 9 mm.
 */
export function partOverlay(
  part: Pick<Part, "kind" | "x" | "z" | "size" | "side"> &
    Partial<Pick<Part, "asset_aspect" | "component" | "scale">>,
  enclosure: Pick<Enclosure, "w" | "d">,
  ppm: number,
): PartOverlay {
  const center = partCenterMm(part, enclosure);
  let radiusMm: number;
  switch (part.kind) {
    case "Knob": {
      const def = part.component ? componentDef(part.component) : undefined;
      radiusMm = def
        ? def.diameter * clamp(part.scale ?? 1, 0.5, 2) * 0.5
        : part.size * 0.55;
      break;
    }
    case "Footswitch":
      radiusMm = 15;
      break;
    case "Toggle":
      radiusMm = 9;
      break;
    case "Led":
      radiusMm = Math.max(part.size, 8) * 0.6;
      break;
    case "Jack":
      radiusMm = 9;
      break;
    case "Asset":
      radiusMm = Math.max(part.size * (part.asset_aspect ?? 1), part.size) * 0.55;
      break;
    case "Slider": {
      const def = part.component ? componentDef(part.component) : undefined;
      radiusMm = Math.max(6, def?.grooveHalfW ?? 8);
      break;
    }
  }
  return {
    u: 0.5 + (center.x * ppm) / LOGICAL_WIDTH,
    v: 0.5 + (center.z * ppm) / LOGICAL_HEIGHT,
    r_rel: (radiusMm * ppm) / LOGICAL_WIDTH,
  };
}

/** Enclosure dimensions as a compact "60.5 × 112 × 31 mm" summary. */
export function formatEnclosureDims(enclosure: Pick<Enclosure, "w" | "d" | "h">): string {
  return `${formatNumber(enclosure.w, 1)} × ${formatNumber(enclosure.d, 1)} × ${formatNumber(enclosure.h, 1)} mm`;
}
/**
 * The short enclosure name for compact chrome: the preset's leading name
 * ("1590B" from "1590B · 60.5 × 112 × 31"), or "Custom" as-is.
 */
export function shortPresetName(preset: string): string {
  const separator = preset.indexOf(" · ");
  return separator > 0 ? preset.slice(0, separator) : preset;
}

/** A one-line position and size summary for a layer row. */
export function formatLabelSummary(label: Pick<Project["labels"][number], "x" | "z" | "size">): string {
  return `x ${formatNumber(label.x, 1)} · z ${formatNumber(label.z, 1)} · ${formatNumber(label.size, 1)} mm`;
}
