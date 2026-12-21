import { clamp } from "./format";
import { clampPartPosition, knobDiameter, ledDiameter, partCenterX, partScale } from "./partGeometry";
import { sliderHalfExtents } from "./components";
import type { Enclosure, Part, PartPatch } from "./types";

/**
 * Shared geometry and editing rules for the part selection rectangle:
 * dashed oriented bounding boxes, corner resize handles and the rotate
 * handle. Every stage uses the same dimensions so the outline always hugs
 * the part the core preview draws.
 */

/** Rotation snap increment in degrees (0°, 15°, 30°, 45°, …). */
export const ROTATION_SNAP_STEP_DEG = 15;
/** Extra breathing room around a part's footprint in the selection box. */
export const SELECTION_PADDING_MM = 2;
/** Screen-space distance from the top edge to the rotate handle (logical px). */
export const ROTATE_HANDLE_OFFSET = 44;
/** Side length of a corner resize handle in logical canvas units. */
export const SELECTION_HANDLE_SIZE = 13;

export interface Vec2 {
  x: number;
  z: number;
}

export interface PartSelectionExtents {
  hx: number;
  hz: number;
}

/** Wraps an angle in degrees into (-180, 180]. */
export function normalizePartRotation(deg: number): number {
  if (!Number.isFinite(deg)) {
    return 0;
  }
  const wrapped = ((((deg + 180) % 360) + 360) % 360) - 180;
  return wrapped === -180 ? 180 : wrapped;
}

/** Snaps an angle to the nearest common angle (15° steps). */
export function snapPartRotation(deg: number, enabled = true): number {
  if (!enabled) {
    return normalizePartRotation(deg);
  }
  return normalizePartRotation(Math.round(deg / ROTATION_SNAP_STEP_DEG) * ROTATION_SNAP_STEP_DEG);
}

/**
 * Unrotated half extents of a part's footprint in top-view millimetres.
 * Unlike `partHalfExtents`, this never folds `rotation` into the extents:
 * the selection box rotates its corners instead, so it stays tight under
 * perspective.
 */
export function partUnrotatedHalfExtents(part: Part): PartSelectionExtents {
  const s = partScale(part);
  switch (part.kind) {
    case "Knob": {
      const r = knobDiameter(part) * 0.5;
      return { hx: r, hz: r };
    }
    case "Footswitch":
      return { hx: 14 * s, hz: 14 * s };
    case "Toggle":
      return { hx: 8 * s, hz: 8 * s };
    case "Led": {
      const r = part.component ? ledDiameter(part) * 0.5 : Math.max(part.size, 8) * 0.6;
      return { hx: r, hz: r };
    }
    case "Jack":
      return { hx: 10 * s, hz: 10 * s };
    case "Asset": {
      const aspect = Math.max(0.05, part.asset_aspect ?? 1);
      return { hx: (part.size * aspect) * 0.5, hz: part.size * 0.5 };
    }
    case "Slider": {
      const ext = sliderHalfExtents(part) ?? { hx: 8, hz: 36 };
      return ext;
    }
  }
}

/** Footprint with the selection outline padding applied. */
export function partSelectionHalfExtents(part: Part): PartSelectionExtents {
  const ext = partUnrotatedHalfExtents(part);
  return {
    hx: ext.hx + SELECTION_PADDING_MM,
    hz: ext.hz + SELECTION_PADDING_MM,
  };
}

/** Rotates a local top-view offset clockwise by `deg` degrees (x right, z down). */
export function rotateTopLocal(lx: number, lz: number, deg: number): Vec2 {
  const radians = (deg * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    x: lx * cos - lz * sin,
    z: lx * sin + lz * cos,
  };
}

/**
 * Four selection-rectangle corners in top-view millimetres, ordered
 * top-left, top-right, bottom-right, bottom-left before rotation.
 */
export function partSelectionTopCorners(
  part: Part,
  enclosure: Pick<Enclosure, "w">,
  x = part.x,
  z = part.z,
): Vec2[] {
  const { hx, hz } = partSelectionHalfExtents(part);
  const cx = part.kind === "Jack" ? partCenterX(part, enclosure) : x;
  const rotation = part.rotation ?? 0;
  const local: [number, number][] = [
    [-hx, -hz],
    [hx, -hz],
    [hx, hz],
    [-hx, hz],
  ];
  return local.map(([lx, lz]) => {
    const offset = rotateTopLocal(lx, lz, rotation);
    return { x: cx + offset.x, z: z + offset.z };
  });
}

/**
 * Four selection corners for a side-mounted jack on its enclosure wall plane
 * (world millimetres, y up). The rectangle lies in the wall plane and follows
 * `part.rotation` around the jack axis.
 */
export function jackSelectionWorldCorners(
  part: Part,
  enclosure: Enclosure,
): [number, number, number][] {
  const { hx } = partSelectionHalfExtents(part);
  const side = part.side < 0 ? -1 : 1;
  const sideX = side * enclosure.w * 0.5;
  const centerY = enclosure.h * 0.55;
  const rotation = part.rotation ?? 0;
  const radians = (rotation * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const local: [number, number][] = [
    [-hx, hx],
    [hx, hx],
    [hx, -hx],
    [-hx, -hx],
  ];
  return local.map(([u, v]) => {
    // u lies along the wall (world z), v points up (world y).
    const ru = u * cos - v * sin;
    const rv = u * sin + v * cos;
    return [sideX, centerY + rv, part.z + ru];
  });
}

/**
 * Computes the rotate handle position from the projected selection corners:
 * the midpoint of the topmost screen edge, pushed outwards from the box.
 */
export function rotateHandleFromCorners(
  corners: { x: number; y: number }[],
  offset = ROTATE_HANDLE_OFFSET,
): { base: { x: number; y: number }; handle: { x: number; y: number } } | null {
  if (corners.length < 4) {
    return null;
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const corner of corners) {
    minX = Math.min(minX, corner.x);
    maxX = Math.max(maxX, corner.x);
    minY = Math.min(minY, corner.y);
    maxY = Math.max(maxY, corner.y);
  }
  const center = {
    x: (minX + maxX) * 0.5,
    y: (minY + maxY) * 0.5,
  };
  // Edge order follows the corner winding of the quad.
  const edgePairs: [number, number][] = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
  ];
  let bestBase: { x: number; y: number } | null = null;
  let bestY = Infinity;
  for (const [a, b] of edgePairs) {
    const base = {
      x: (corners[a].x + corners[b].x) * 0.5,
      y: (corners[a].y + corners[b].y) * 0.5,
    };
    // Prefer the highest edge (smallest y); break ties with the edge whose
    // midpoint is furthest above the box centre.
    const above = center.y - base.y;
    if (base.y < bestY - 1e-4 || (Math.abs(base.y - bestY) <= 1e-4 && above > 0)) {
      bestY = base.y;
      bestBase = base;
    }
  }
  if (!bestBase) {
    return null;
  }
  let dx = bestBase.x - center.x;
  let dy = bestBase.y - center.y;
  // The top edge midpoint can sit left/right of centre when rotated; push
  // straight out from the top edge along the rectangle's local up direction
  // (approximated by the perpendicular from centre to the edge).
  const len = Math.hypot(dx, dy);
  if (len > 1e-4) {
    dx /= len;
    dy /= len;
  } else {
    dx = 0;
    dy = -1;
  }
  return {
    base: bestBase,
    handle: {
      x: bestBase.x + dx * offset,
      y: bestBase.y + dy * offset,
    },
  };
}

/**
 * The `updatePart` patch for dragging a selection corner by `factor`.
 * Each part kind resizes through the field that actually drives its geometry:
 * Size for built-in knobs, LEDs and assets; Scale for components, toggles,
 * footswitches, sliders and jacks.
 */
export function partResizePatch(part: Part, factor: number): PartPatch {
  const safe = Number.isFinite(factor) ? Math.max(0.05, factor) : 1;
  switch (part.kind) {
    case "Asset":
      return { size: clamp(part.size * safe, 2, 40) };
    case "Knob":
      if (!part.component) {
        return { size: clamp(part.size * safe, 10, 28) };
      }
      return { scale: clamp(part.scale * safe, 0.5, 2) };
    case "Led":
      if (!part.component) {
        return { size: clamp(part.size * safe, 4, 12) };
      }
      return { scale: clamp(part.scale * safe, 0.5, 2) };
    default:
      return { scale: clamp(part.scale * safe, 0.5, 2) };
  }
}

/** Merges an optimistic part patch into a part for immediate stage feedback. */
export function applyPartPatch(part: Part, patch: PartPatch): Part {
  return { ...part, ...patch };
}

/** True when a patch would actually change the part. */
export function partPatchChanges(part: Part, patch: PartPatch): boolean {
  if (patch.x !== undefined && Math.abs(patch.x - part.x) > 1e-4) {
    return true;
  }
  if (patch.z !== undefined && Math.abs(patch.z - part.z) > 1e-4) {
    return true;
  }
  if (patch.size !== undefined && Math.abs(patch.size - part.size) > 1e-4) {
    return true;
  }
  if (patch.scale !== undefined && Math.abs(patch.scale - part.scale) > 1e-4) {
    return true;
  }
  if (patch.rotation !== undefined && Math.abs(patch.rotation - (part.rotation ?? 0)) > 1e-4) {
    return true;
  }
  return false;
}

/** Adds the clamped position to a resize/rotate patch so local preview matches the core. */
export function withClampedPosition(
  part: Part,
  patch: PartPatch,
  enclosure: Pick<Enclosure, "w" | "d">,
): PartPatch {
  const next = applyPartPatch(part, patch);
  const clamped = clampPartPosition(next, next.x, next.z, enclosure);
  const out: PartPatch = { ...patch };
  if (next.kind !== "Jack" && Math.abs(clamped.x - next.x) > 1e-4) {
    out.x = clamped.x;
  }
  if (Math.abs(clamped.z - next.z) > 1e-4) {
    out.z = clamped.z;
  }
  return out;
}
