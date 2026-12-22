import { componentDef, sliderHalfExtents } from "./components";
import { clamp } from "./format";
import { jackMode, jackPlacement, projectJackPosition } from "./jackPlacement";
import type { Enclosure, Part } from "./types";

/**
 * Shared part geometry in top-view millimetres.
 *
 * The stages, hit testing, drag clamping and the snapping engine all measure
 * parts with these helpers so an alignment guide never disagrees with the
 * outline that was picked or the bounds the core enforces.
 */

/** Visual scale factor of a part, clamped to the inspector's 50–200% range. */
export function partScale(part: Pick<Part, "scale">): number {
  return clamp(part.scale ?? 1, 0.5, 2);
}

/** Outer diameter of a knob: component model diameter × scale, or built-in size. */
export function knobDiameter(
  part: Pick<Part, "component" | "size" | "scale">,
): number {
  if (part.component) {
    const diameter = componentDef(part.component)?.diameter ?? part.size;
    return diameter * partScale(part);
  }
  return part.size;
}

/** Outer diameter of a component LED housing; the built-in LED uses its Size. */
export function ledDiameter(
  part: Pick<Part, "component" | "size" | "scale">,
): number {
  if (part.component) {
    const diameter = componentDef(part.component)?.diameter ?? part.size;
    return diameter * partScale(part);
  }
  return part.size;
}

/** Top-view centre in millimetres; jacks resolve to their wall position. */
export function partCenter(
  part: Pick<Part, "kind" | "x" | "z" | "side">,
  enclosure: Pick<Enclosure, "w" | "d">,
): { x: number; z: number } {
  if (part.kind === "Jack") {
    const { x, z } = jackPlacement(part, enclosure);
    return { x, z };
  }
  return { x: part.x, z: part.z };
}

/** Horizontal centre in millimetres: jacks sit on the enclosure perimeter. */
export function partCenterX(
  part: Pick<Part, "kind" | "x" | "z" | "side">,
  enclosure: Pick<Enclosure, "w" | "d">,
): number {
  return partCenter(part, enclosure).x;
}

function segmentClamp(value: number, lo: number, hi: number): number {
  return lo > hi ? 0 : clamp(value, lo, hi);
}

/** Mirrors the core's `clamp_part` rules in `src-tauri/src/actions.rs`. */
export function clampPartPosition(
  part: Part,
  x: number,
  z: number,
  enc: Pick<Enclosure, "w" | "d">,
): { x: number; z: number } {
  const ew = enc.w;
  const ed = enc.d;
  switch (part.kind) {
    case "Knob": {
      const m = knobDiameter(part) * 0.5;
      return {
        x: segmentClamp(x, -ew * 0.5 + m + 1, ew * 0.5 - m - 1),
        z: segmentClamp(z, -ed * 0.5 + m + 1, ed * 0.5 - m - 1),
      };
    }
    case "Toggle": {
      const s = partScale(part);
      return {
        x: segmentClamp(x, -ew * 0.5 + 9 * s, ew * 0.5 - 9 * s),
        z: segmentClamp(z, -ed * 0.5 + 10 * s, ed * 0.5 - 10 * s),
      };
    }
    case "Led": {
      const m = part.component ? Math.max((ledDiameter(part) * 0.5) + 1, 6) : 6;
      return {
        x: segmentClamp(x, -ew * 0.5 + m, ew * 0.5 - m),
        z: segmentClamp(z, -ed * 0.5 + m, ed * 0.5 - m),
      };
    }
    case "Footswitch": {
      const s = partScale(part);
      return {
        x: segmentClamp(x, -ew * 0.5 + 16 * s, ew * 0.5 - 16 * s),
        z: segmentClamp(z, -ed * 0.5 + 24 * s, ed * 0.5 - 16 * s),
      };
    }
    case "Jack": {
      const mode = jackMode(part.side);
      let rawX = x;
      let rawZ = z;
      // Legacy projects stored jacks as x = 0 with only a side sign.
      if (mode !== 0 && Math.abs(rawX) < 1e-4 && Math.abs(rawZ) < ed * 0.5 - 1e-4) {
        rawX = mode < 0 ? -ew * 0.5 : ew * 0.5;
      }
      const projected = projectJackPosition(mode, rawX, rawZ, ew, ed);
      return { x: projected.x, z: projected.z };
    }
    case "Asset": {
      const m = Math.max(part.size * (part.asset_aspect ?? 1), part.size) * 0.5 + 1;
      return {
        x: segmentClamp(x, -ew * 0.5 + m, ew * 0.5 - m),
        z: segmentClamp(z, -ed * 0.5 + m, ed * 0.5 - m),
      };
    }
    case "Slider": {
      const { hx, hz } = sliderHalfExtents(part) ?? { hx: 8, hz: 36 };
      return {
        x: segmentClamp(x, -ew * 0.5 + hx + 1, ew * 0.5 - hx - 1),
        z: segmentClamp(z, -ed * 0.5 + hz + 1, ed * 0.5 - hz - 1),
      };
    }
  }
}

/** Axis-aligned bounds of a part in top-view millimetres. */
export interface PartBounds {
  cx: number;
  cz: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Half extents of a part's drawn footprint around its centre. */
export function partHalfExtents(part: Part): { hx: number; hz: number } {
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
      // Side-mounted jacks only take part in alignment along the wall.
      return { hx: 0, hz: 0 };
    case "Asset": {
      const w = part.size * (part.asset_aspect ?? 1);
      const h = part.size;
      const radians = ((part.rotation ?? 0) * Math.PI) / 180;
      const cos = Math.abs(Math.cos(radians));
      const sin = Math.abs(Math.sin(radians));
      return { hx: (w * cos + h * sin) / 2, hz: (w * sin + h * cos) / 2 };
    }
    case "Slider": {
      const ext = sliderHalfExtents(part) ?? { hx: 8, hz: 36 };
      const radians = ((part.rotation ?? 0) * Math.PI) / 180;
      const cos = Math.abs(Math.cos(radians));
      const sin = Math.abs(Math.sin(radians));
      return {
        hx: ext.hx * cos + ext.hz * sin,
        hz: ext.hx * sin + ext.hz * cos,
      };
    }
  }
}

/** Bounds of a part placed at `(x, z)`. */
export function partBoundsAt(
  part: Part,
  _enclosure: Pick<Enclosure, "w" | "d">,
  x: number,
  z: number,
): PartBounds {
  const { hx, hz } = partHalfExtents(part);
  return {
    cx: x,
    cz: z,
    minX: x - hx,
    maxX: x + hx,
    minZ: z - hz,
    maxZ: z + hz,
  };
}
