import type { ArtFit } from "./types";

/**
 * Geometry and image-placement math for the unfolded enclosure box net.
 *
 * The net is a cross: the lid (top face) sits in the centre and the four walls
 * unfold outward around it — back above, front below, left and right on their
 * sides. Net coordinates are millimetres with the origin at the net's top-left.
 * This mirrors the Rust core (`art::net_*`) and `blender/bake_pedal.py` so the
 * editor, the 3D preview and the Cycles bake agree pixel for pixel.
 */

export interface Point {
  x: number;
  y: number;
}

export interface NetRect extends Point {
  w: number;
  h: number;
}

export type NetFaceKey = "top" | "back" | "front" | "left" | "right";

export interface NetFace extends NetRect {
  key: NetFaceKey;
}

export interface WrapNet {
  w: number;
  d: number;
  h: number;
  netW: number;
  netH: number;
  top: NetRect;
  back: NetRect;
  front: NetRect;
  left: NetRect;
  right: NetRect;
  faces: NetFace[];
  /** Outer cut line of the cross, as one closed path in net millimetres. */
  outlinePath: string;
  /** Creases where the four walls fold away from the lid. */
  foldsPath: string;
  /** The four wall flaps as one path (used to dim them when sides are off). */
  flapsPath: string;
}

export interface ImagePlacement {
  /** Centre of the image in net millimetres. */
  cx: number;
  cy: number;
  showW: number;
  showH: number;
  /** SVG transform that places a showW×showH image centred at (cx, cy). */
  transform: string;
}

/** Largest pan offset accepted by the core, in millimetres. */
export const MAX_WRAP_OFFSET = 600;
/** Smallest resize multiplier accepted by the core. */
export const MIN_WRAP_SCALE = 0.05;
/** Largest resize multiplier accepted by the core. */
export const MAX_WRAP_SCALE = 8;

export function netSize(w: number, d: number, h: number): [number, number] {
  return [w + 2 * h, d + 2 * h];
}

function rectPath(rect: NetRect): string {
  return `M ${rect.x} ${rect.y} h ${rect.w} v ${rect.h} h ${-rect.w} Z`;
}

/** Builds the unfolded box net for an enclosure `w × d × h` (millimetres). */
export function buildWrapNet(w: number, d: number, h: number): WrapNet {
  const [netW, netH] = netSize(w, d, h);
  const top: NetRect = { x: h, y: h, w, h: d };
  const back: NetRect = { x: h, y: 0, w, h };
  const front: NetRect = { x: h, y: h + d, w, h };
  const left: NetRect = { x: 0, y: h, w: h, h: d };
  const right: NetRect = { x: h + w, y: h, w: h, h: d };
  const faces: NetFace[] = [
    { key: "top", ...top },
    { key: "back", ...back },
    { key: "front", ...front },
    { key: "left", ...left },
    { key: "right", ...right },
  ];
  const outline: Point[] = [
    { x: h, y: 0 },
    { x: h + w, y: 0 },
    { x: h + w, y: h },
    { x: h + w + h, y: h },
    { x: h + w + h, y: h + d },
    { x: h + w, y: h + d },
    { x: h + w, y: h + d + h },
    { x: h, y: h + d + h },
    { x: h, y: h + d },
    { x: 0, y: h + d },
    { x: 0, y: h },
    { x: h, y: h },
  ];
  const outlinePath =
    outline
      .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`)
      .join(" ") + " Z";
  const foldsPath = [
    `M ${h} ${h} H ${h + w}`,
    `M ${h + w} ${h} V ${h + d}`,
    `M ${h + w} ${h + d} H ${h}`,
    `M ${h} ${h + d} V ${h}`,
  ].join(" ");
  const flapsPath = [back, front, left, right].map(rectPath).join(" ");
  return {
    w,
    d,
    h,
    netW,
    netH,
    top,
    back,
    front,
    left,
    right,
    faces,
    outlinePath,
    foldsPath,
    flapsPath,
  };
}

/**
 * Displayed image size over the net for a fit mode. Rotated images swap width
 * and height so the fit always targets the net's bounding rectangle.
 */
export function netFitDims(
  netW: number,
  netH: number,
  imgW: number,
  imgH: number,
  fit: ArtFit,
  rotation: number,
): { showW: number; showH: number } {
  const rotated = ((rotation % 360) + 360) % 360 === 90 || ((rotation % 360) + 360) % 360 === 270;
  const aspect = Math.max(1, imgW) / Math.max(1, imgH);
  if (fit === "Stretch") {
    return rotated ? { showW: netH, showH: netW } : { showW: netW, showH: netH };
  }
  const showH =
    fit === "Cover"
      ? rotated
        ? Math.max(netW, netH / aspect)
        : Math.max(netH, netW / aspect)
      : rotated
        ? Math.min(netW, netH / aspect)
        : Math.min(netH, netW / aspect);
  return { showW: showH * aspect, showH };
}

/** Placement of the artwork image over the net (SVG-ready). */
export function placeWrapImage(
  net: { netW: number; netH: number },
  image: { width: number; height: number },
  fit: ArtFit,
  rotation: number,
  offsetX: number,
  offsetY: number,
  scale = 1,
): ImagePlacement {
  const fitDims = netFitDims(net.netW, net.netH, image.width, image.height, fit, rotation);
  const factor = Math.max(1e-4, scale);
  const showW = fitDims.showW * factor;
  const showH = fitDims.showH * factor;
  const cx = net.netW / 2 + offsetX;
  const cy = net.netH / 2 + offsetY;
  const transform = `translate(${cx} ${cy}) rotate(${rotation}) translate(${-showW / 2} ${-showH / 2})`;
  return { cx, cy, showW, showH, transform };
}

/**
 * Maps a net point (millimetres) to image UV (0..1, v down). Mirrors
 * `art::net_image_uv`.
 */
export function netImageUV(
  netU: number,
  netV: number,
  w: number,
  d: number,
  encH: number,
  imgW: number,
  imgH: number,
  fit: ArtFit,
  rotation: number,
  offsetX: number,
  offsetY: number,
  scale = 1,
): [number, number] {
  const [netW, netH] = netSize(w, d, encH);
  const fitDims = netFitDims(netW, netH, imgW, imgH, fit, rotation);
  const factor = Math.max(1e-4, scale);
  const showW = fitDims.showW * factor;
  const showH = fitDims.showH * factor;
  const x = netU - netW / 2 - offsetX;
  const y = netV - netH / 2 - offsetY;
  const r = ((rotation % 360) + 360) % 360;
  let rx = x;
  let ry = y;
  if (r === 90) {
    rx = y;
    ry = -x;
  } else if (r === 180) {
    rx = -x;
    ry = -y;
  } else if (r === 270) {
    rx = -y;
    ry = x;
  }
  return [rx / Math.max(1e-4, showW) + 0.5, ry / Math.max(1e-4, showH) + 0.5];
}

/** Clamps a pan offset to the range the core accepts. */
export function clampWrapOffset(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(-MAX_WRAP_OFFSET, Math.min(MAX_WRAP_OFFSET, value));
}

/** Clamps a resize multiplier to the range the core accepts. */
export function clampWrapScale(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 1;
  }
  return Math.max(MIN_WRAP_SCALE, Math.min(MAX_WRAP_SCALE, value));
}
