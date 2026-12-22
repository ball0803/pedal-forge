import { clamp, hexToRgb, rgbToHex } from "./format";
import { gradientCss, type GradientPaint } from "./color";
import type { Gradient, GradientStop, Rgb } from "./types";

/**
 * Shared bridge between the stored sRGB gradients on project entities and the
 * editable hex-stop paint the colour picker works with.
 */
export function gradientPaintFromGradient(
  gradient?: Gradient | null,
): GradientPaint | null {
  if (!gradient) {
    return null;
  }
  return {
    mode: gradient.kind,
    angle: gradient.angle,
    stops: gradient.stops.map((stop) => ({
      position: clamp(stop.position, 0, 100),
      color: rgbToHex(stop.color),
    })),
  };
}

export function gradientFromPaint(paint: GradientPaint | null): Gradient | null {
  if (!paint) {
    return null;
  }
  const stops: GradientStop[] = paint.stops
    .map((stop) => ({
      position: clamp(stop.position, 0, 100),
      color: hexToRgb(stop.color) ?? ([0, 0, 0] as Rgb),
    }))
    .sort((a, b) => a.position - b.position);
  return {
    kind: paint.mode,
    angle: paint.angle,
    stops,
  };
}

/** Maps every stop colour through `map`, keeping positions and gradient kind. */
export function mapGradientColors(
  gradient: Gradient,
  map: (color: Rgb) => Rgb,
): Gradient {
  return {
    ...gradient,
    stops: gradient.stops.map((stop) => ({
      position: stop.position,
      color: map(stop.color),
    })),
  };
}

/** CSS properties that paint an element's text with the stored gradient. */
export function gradientTextStyle(
  gradient?: Gradient | null,
): Record<string, string> | null {
  const paint = gradientPaintFromGradient(gradient);
  if (!paint) {
    return null;
  }
  return {
    backgroundImage: gradientCss(paint.stops, paint.mode, paint.angle),
    WebkitBackgroundClip: "text",
    backgroundClip: "text",
    color: "transparent",
  };
}

/** A rectangle in SVG/screen coordinates used as the gradient's object box. */
export interface GradientFrame {
  cx: number;
  cy: number;
  hx: number;
  hy: number;
}

export interface GradientLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function roundSvg(value: number): number {
  return Number(value.toFixed(3));
}

/** CSS linear-gradient endpoints mapped across an arbitrary object frame. */
export function gradientLineForFrame(frame: GradientFrame, angle: number): GradientLine {
  const radians = (angle * Math.PI) / 180;
  const sin = Math.sin(radians);
  const cos = Math.cos(radians);
  const denom = Math.max(Math.abs(sin) + Math.abs(cos), 1e-6);
  const dx = sin / (2 * denom);
  const dy = cos / (2 * denom);
  return {
    x1: roundSvg(frame.cx - dx * frame.hx * 2),
    y1: roundSvg(frame.cy + dy * frame.hy * 2),
    x2: roundSvg(frame.cx + dx * frame.hx * 2),
    y2: roundSvg(frame.cy - dy * frame.hy * 2),
  };
}

export interface RadialGeometry {
  cx: number;
  cy: number;
  r: number;
  transform: string;
}

/** CSS radial-gradient ellipse (farthest corner) across an object frame. */
export function radialGradientForFrame(frame: GradientFrame): RadialGeometry {
  const cx = roundSvg(frame.cx);
  const cy = roundSvg(frame.cy);
  const r = roundSvg(frame.hx * Math.SQRT2);
  const scaleY = frame.hx !== 0 ? frame.hy / frame.hx : 1;
  return {
    cx,
    cy,
    r,
    transform: `translate(${cx} ${cy}) scale(1 ${scaleY.toFixed(4)}) translate(${-cx} ${-cy})`,
  };
}
