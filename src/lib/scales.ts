import { componentDef } from "./components";
import { clamp } from "./format";
import { knobDiameter, partScale } from "./partGeometry";
import type { Part } from "./types";

/**
 * Shared scale geometry for knob dial scales and fader scales.
 *
 * Coordinates are millimetres relative to the part centre, x right and y down
 * (top view). The Fast view renders these directly as SVG; the Rust core
 * mirrors the same geometry for the CPU preview and Cycles export spec.
 */

export const MAX_DIAL_SCALE_STYLE = 8;
export const MAX_FADER_SCALE_STYLE = 5;
export const SCALE_STEPS_MIN = 2;
export const SCALE_STEPS_MAX = 20;
export const SCALE_SIZE_MIN = 0.7;
export const SCALE_SIZE_MAX = 1.5;

export type ScaleLabelAlign = "left" | "center" | "right";

export interface ScaleLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  major: boolean;
}

export interface ScaleCircle {
  cx: number;
  cy: number;
  r: number;
  width: number;
  fill: boolean;
}

export interface ScaleLabel {
  x: number;
  y: number;
  text: string;
  size: number;
  align: ScaleLabelAlign;
}

export interface ScaleGeometry {
  lines: ScaleLine[];
  circles: ScaleCircle[];
  labels: ScaleLabel[];
}

function emptyGeometry(): ScaleGeometry {
  return { lines: [], circles: [], labels: [] };
}

function clampStyle(value: number | undefined, max: number): number {
  return clamp(Math.round(value ?? 0), 0, max);
}

function clampSteps(value: number | undefined): number {
  return clamp(Math.round(value ?? 10), SCALE_STEPS_MIN, SCALE_STEPS_MAX);
}

function clampSize(value: number | undefined): number {
  return clamp(value ?? 1, SCALE_SIZE_MIN, SCALE_SIZE_MAX);
}

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** 270° knob sweep: MIN bottom-left, top centre, MAX bottom-right. */
function sweepAngle(t: number): number {
  return degToRad(135 + 270 * t);
}

/** 360° decorative ring starting at the top and running clockwise. */
function fullAngle(t: number): number {
  return degToRad(-90 + 360 * t);
}

/** Partial arc across the top of the knob. */
function topArcAngle(t: number): number {
  return degToRad(-155 + 130 * t);
}

function addCircle(geom: ScaleGeometry, r: number, width: number): void {
  if (r > 0) {
    geom.circles.push({ cx: 0, cy: 0, r, width, fill: false });
  }
}

function addDot(geom: ScaleGeometry, x: number, y: number, r: number): void {
  if (r > 0) {
    geom.circles.push({ cx: x, cy: y, r, width: 0, fill: true });
  }
}

/**
 * Adds a radial line at sweep parameter `t`.
 * `fromInner` starts the line at `radius` and grows outward by `length`;
 * otherwise the line is centred on `radius`.
 */
function addRadialLine(
  geom: ScaleGeometry,
  angleFn: (t: number) => number,
  t: number,
  radius: number,
  length: number,
  width: number,
  major: boolean,
  fromInner = false,
): void {
  const a = angleFn(t);
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  const inner = fromInner ? radius : radius - length * 0.5;
  const outer = fromInner ? radius + length : radius + length * 0.5;
  geom.lines.push({
    x1: dx * inner,
    y1: dy * inner,
    x2: dx * outer,
    y2: dy * outer,
    width,
    major,
  });
}

function addLabel(
  geom: ScaleGeometry,
  angleFn: (t: number) => number,
  t: number,
  dist: number,
  text: string,
  size: number,
  align: ScaleLabelAlign = "center",
): void {
  const a = angleFn(t);
  geom.labels.push({
    x: Math.cos(a) * dist,
    y: Math.sin(a) * dist,
    text,
    size,
    align,
  });
}

/** Geometry for the dial scale around a knob. */
export function dialScaleGeometry(
  part: Pick<
    Part,
    | "component"
    | "size"
    | "scale"
    | "dial_scale_style"
    | "dial_scale_steps"
    | "dial_scale_labels"
    | "dial_scale_size"
  >,
): ScaleGeometry {
  const geom = emptyGeometry();
  const style = clampStyle(part.dial_scale_style, MAX_DIAL_SCALE_STYLE);
  if (style === 0) {
    return geom;
  }
  const r = Math.max(knobDiameter(part) * 0.5, 1);
  const steps = clampSteps(part.dial_scale_steps);
  const size = clampSize(part.dial_scale_size);
  const labelsOn = part.dial_scale_labels ?? true;

  const baseLen = Math.max(r * 0.12, 0.7) * size;
  const tickW = Math.max(r * 0.035, 0.25) * size;
  const dotR = Math.max(r * 0.038, 0.34) * size;
  const font = Math.max(r * 0.19, 1.15) * size;
  const ringW = Math.max(0.25, r * 0.025) * size;
  const majorLen = baseLen * 1.5;

  switch (style) {
    case 1: {
      // Classic tick ring with MIN / MAX at the sweep ends.
      const ring = r * 1.26 * size;
      for (let i = 0; i <= steps; i += 1) {
        const major = i === 0 || i === steps;
        addRadialLine(
          geom,
          sweepAngle,
          i / steps,
          ring,
          baseLen * (major ? 1.5 : 1),
          tickW * (major ? 1.4 : 1),
          major,
        );
      }
      if (labelsOn) {
        const dist = ring + majorLen * 0.8 + font * 0.5;
        addLabel(geom, sweepAngle, 0, dist, "MIN", font);
        addLabel(geom, sweepAngle, 1, dist, "MAX", font);
      }
      break;
    }
    case 2: {
      // Numbered ring: thin continuous circle with ticks and 0…N labels.
      const ring = r * 1.16 * size;
      addCircle(geom, ring, ringW);
      for (let i = 0; i <= steps; i += 1) {
        const major = i === 0 || i === steps;
        addRadialLine(
          geom,
          sweepAngle,
          i / steps,
          ring,
          baseLen * (major ? 1.35 : 0.9),
          tickW * (major ? 1.3 : 0.9),
          major,
          true,
        );
      }
      if (labelsOn) {
        const dist = ring + baseLen * 1.35 + font * 0.7;
        for (let i = 0; i <= steps; i += 1) {
          addLabel(geom, sweepAngle, i / steps, dist, String(i), font);
        }
      }
      break;
    }
    case 3: {
      // Dot ring with MIN / MAX at the sweep ends.
      const ring = r * 1.26 * size;
      for (let i = 0; i <= steps; i += 1) {
        const major = i === 0 || i === steps;
        const a = sweepAngle(i / steps);
        const radius = dotR * (major ? 1.55 : 1);
        addDot(geom, Math.cos(a) * ring, Math.sin(a) * ring, radius);
      }
      if (labelsOn) {
        const dist = ring + dotR * 1.55 + font * 0.6;
        addLabel(geom, sweepAngle, 0, dist, "MIN", font);
        addLabel(geom, sweepAngle, 1, dist, "MAX", font);
      }
      break;
    }
    case 4: {
      // Full-circle numbered ring (1…N) starting at the top.
      const ring = r * 1.28 * size;
      const innerRing = r * 1.14 * size;
      addCircle(geom, innerRing, ringW);
      const mid = Math.round(steps / 2) % Math.max(1, steps);
      for (let i = 0; i < steps; i += 1) {
        const major = i === 0 || i === mid;
        addRadialLine(
          geom,
          fullAngle,
          i / steps,
          ring,
          baseLen * (major ? 1.5 : 0.95),
          tickW * (major ? 1.35 : 0.9),
          major,
        );
      }
      if (labelsOn) {
        const dist = ring + majorLen * 0.5 + font * 0.7;
        for (let i = 0; i < steps; i += 1) {
          addLabel(geom, fullAngle, i / steps, dist, String(i + 1), font);
        }
      }
      break;
    }
    case 5: {
      // Double concentric ring with radial spokes.
      const innerRing = r * 1.16 * size;
      const outerRing = r * 1.36 * size;
      addCircle(geom, innerRing, Math.max(0.22, r * 0.022) * size);
      addCircle(geom, outerRing, Math.max(0.22, r * 0.022) * size);
      for (let i = 0; i <= steps; i += 1) {
        const major = i === 0 || i === steps;
        const len = outerRing - innerRing + (major ? baseLen * 0.55 : 0);
        addRadialLine(
          geom,
          sweepAngle,
          i / steps,
          innerRing,
          len,
          tickW * (major ? 1.25 : 0.9),
          major,
          true,
        );
      }
      if (labelsOn) {
        const dist = outerRing + baseLen * 0.55 + font * 0.5;
        addLabel(geom, sweepAngle, 0, dist, "MIN", font);
        addLabel(geom, sweepAngle, 1, dist, "MAX", font);
      }
      break;
    }
    case 6: {
      // Block ring: heavy radial blocks at each step.
      const ring = r * 1.28 * size;
      const blockLen = Math.max(r * 0.22, 1.2) * size;
      const blockW = Math.max(r * 0.1, 0.65) * size;
      for (let i = 0; i <= steps; i += 1) {
        const major = i === 0 || i === steps;
        addRadialLine(
          geom,
          sweepAngle,
          i / steps,
          ring,
          blockLen * (major ? 1.12 : 0.92),
          blockW * (major ? 1.08 : 0.92),
          major,
        );
      }
      if (labelsOn) {
        const dist = ring + blockLen * 0.5 + font * 0.55;
        addLabel(geom, sweepAngle, 0, dist, "MIN", font);
        addLabel(geom, sweepAngle, 1, dist, "MAX", font);
      }
      break;
    }
    case 7: {
      // Rim ring: continuous outer circle with ticks pointing inward.
      const ring = r * 1.26 * size;
      addCircle(geom, ring, Math.max(0.3, r * 0.03) * size);
      for (let i = 0; i <= steps; i += 1) {
        const major = i === 0 || i === steps;
        const len = baseLen * (major ? 1.5 : 0.85);
        const a = sweepAngle(i / steps);
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        geom.lines.push({
          x1: dx * ring,
          y1: dy * ring,
          x2: dx * (ring - len),
          y2: dy * (ring - len),
          width: tickW * (major ? 1.3 : 0.85),
          major,
        });
      }
      if (labelsOn) {
        const dist = ring + font * 0.65;
        addLabel(geom, sweepAngle, 0, dist, "MIN", font);
        addLabel(geom, sweepAngle, 1, dist, "MAX", font);
      }
      break;
    }
    case 8: {
      // Partial arc of ticks across the top of the knob.
      const ring = r * 1.26 * size;
      for (let i = 0; i <= steps; i += 1) {
        const major = i === 0 || i === steps;
        addRadialLine(
          geom,
          topArcAngle,
          i / steps,
          ring,
          baseLen * (major ? 1.4 : 0.85),
          tickW * (major ? 1.25 : 0.85),
          major,
        );
      }
      if (labelsOn) {
        const dist = ring + baseLen * 1.4 * 0.8 + font * 0.5;
        addLabel(geom, topArcAngle, 0, dist, "MIN", font);
        addLabel(geom, topArcAngle, 1, dist, "MAX", font);
      }
      break;
    }
    default:
      break;
  }
  return geom;
}

/** Geometry for the fader scale beside a slider. */
export function faderScaleGeometry(
  part: Pick<
    Part,
    | "component"
    | "scale"
    | "fader_scale_style"
    | "fader_scale_steps"
    | "fader_scale_labels"
    | "fader_scale_size"
  >,
): ScaleGeometry {
  const geom = emptyGeometry();
  const style = clampStyle(part.fader_scale_style, MAX_FADER_SCALE_STYLE);
  if (style === 0) {
    return geom;
  }
  const s = partScale(part);
  const def = componentDef(part.component ?? "");
  const capHalfW = def?.capHalfW ?? 6.5;
  const travel = (def?.slideTravel ?? 46) * s;
  const steps = clampSteps(part.fader_scale_steps);
  const size = clampSize(part.fader_scale_size);
  const labelsOn = part.fader_scale_labels ?? true;

  const sideOffset = capHalfW * s + 1.4;
  const majorLen = Math.max(1.5, capHalfW * s * 0.28) * size;
  const minorLen = majorLen * 0.55;
  const tickW = Math.max(0.22, 0.28 * size);
  const font = Math.max(1.1, 1.55 * size);

  const sides: readonly ("left" | "right")[] = style === 1 ? ["right"] : ["left", "right"];
  const yAt = (t: number): number => travel * 0.5 - travel * t;

  const addTick = (
    t: number,
    length: number,
    width: number,
    side: "left" | "right",
  ): void => {
    const y = yAt(t);
    if (side === "right") {
      geom.lines.push({
        x1: sideOffset,
        y1: y,
        x2: sideOffset + length,
        y2: y,
        width,
        major: length >= majorLen * 0.9,
      });
    } else {
      geom.lines.push({
        x1: -sideOffset,
        y1: y,
        x2: -sideOffset - length,
        y2: y,
        width,
        major: length >= majorLen * 0.9,
      });
    }
  };

  for (const side of sides) {
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const detentBonus = style === 4 && i * 2 === steps ? 1.25 : 1;
      addTick(t, majorLen * detentBonus, tickW, side);
    }
    for (let i = 0; i < steps; i += 1) {
      addTick((i + 0.5) / steps, minorLen, tickW * 0.8, side);
    }
  }

  if (style === 4) {
    // Detent band around the centre position.
    const band = Math.max(0.8, travel * 0.035);
    const edge = sideOffset + majorLen * 1.05;
    for (const sign of [-1, 1]) {
      geom.lines.push({
        x1: -edge,
        y1: sign * band,
        x2: edge,
        y2: sign * band,
        width: tickW * 0.8,
        major: true,
      });
    }
  }

  if (style === 5) {
    // Ruler rails joining the ticks on each side.
    for (const x of [-sideOffset, sideOffset]) {
      geom.lines.push({
        x1: x,
        y1: -travel * 0.5,
        x2: x,
        y2: travel * 0.5,
        width: tickW * 0.7,
        major: true,
      });
    }
  }

  if (labelsOn) {
    const labelDist = sideOffset + majorLen + 0.9;
    const labelSides: readonly ("left" | "right")[] =
      style === 3 ? ["left", "right"] : ["right"];
    for (let i = 0; i <= steps; i += 1) {
      const y = yAt(i / steps);
      for (const side of labelSides) {
        geom.labels.push({
          x: side === "right" ? labelDist : -labelDist,
          y,
          text: String(i),
          size: font,
          align: side === "right" ? "left" : "right",
        });
      }
    }
  }
  return geom;
}
