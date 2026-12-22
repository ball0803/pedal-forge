import type { Enclosure, Part } from "./types";

/**
 * Shared jack placement rules in top-view millimetres.
 *
 * A jack's `side` field is its placement mode:
 *  -1 = input / left half of the enclosure perimeter,
 *   0 = any wall (free placement for swapped or extra jacks),
 *   1 = output / right half.
 *
 * The left half is the left wall plus the left halves of the top and bottom
 * walls; the right half mirrors it. These rules mirror `project_jack_position`
 * and `jack_placement` in `src-tauri/src/model.rs`.
 */

export const JACK_WALL_MARGIN = 20;

export type JackMode = -1 | 0 | 1;
export type JackWall = "left" | "right" | "top" | "bottom";

export interface JackPoint {
  x: number;
  z: number;
}

export interface JackPlacement extends JackPoint {
  wall: JackWall;
  mode: JackMode;
}

export function jackMode(side: number): JackMode {
  return side < 0 ? -1 : side > 0 ? 1 : 0;
}

function segmentRange(lo: number, hi: number): [number, number] {
  return lo > hi ? [0, 0] : [lo, hi];
}

function clampRange(value: number, lo: number, hi: number): number {
  return lo > hi ? 0 : Math.min(hi, Math.max(lo, value));
}

interface JackSegmentCandidate {
  dist2: number;
  x: number;
  z: number;
  wall: JackWall;
}

/**
 * Projects a top-view point onto the allowed enclosure perimeter for a jack.
 * Returns the projected centre and which wall it sits on.
 */
export function projectJackPosition(
  mode: JackMode,
  px: number,
  pz: number,
  w: number,
  d: number,
): JackPlacement {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const m = JACK_WALL_MARGIN;
  const [zlo, zhi] = segmentRange(-hd + m, hd - m);
  const [xlo, xhi] = segmentRange(-hw + m, hw - m);
  const [sideLo, sideHi] =
    mode < 0
      ? segmentRange(xlo, Math.min(0, xhi))
      : mode > 0
        ? segmentRange(Math.max(0, xlo), xhi)
        : [xlo, xhi];
  let best: JackSegmentCandidate | null = null;
  const consider = (wall: JackWall, qx: number, qz: number): void => {
    const dx = px - qx;
    const dz = pz - qz;
    const dist2 = dx * dx + dz * dz;
    if (!best || dist2 < best.dist2 - 1e-6) {
      best = { dist2, x: qx, z: qz, wall };
    }
  };
  if (mode <= 0) {
    const qz = clampRange(pz, zlo, zhi);
    consider("left", -hw, qz);
  }
  if (mode >= 0) {
    const qz = clampRange(pz, zlo, zhi);
    consider("right", hw, qz);
  }
  const qx = clampRange(px, sideLo, sideHi);
  consider("top", qx, -hd);
  consider("bottom", qx, hd);
  const chosen = best ?? { x: px, z: pz, wall: "right" as const };
  return {
    x: chosen.x,
    z: chosen.z,
    wall: chosen.wall,
    mode,
  };
}

/**
 * Effective placement of a jack, including a fallback for legacy projects
 * that stored `x = 0` and only a side sign.
 */
export function jackPlacement(
  part: Pick<Part, "kind" | "x" | "z" | "side">,
  enclosure: Pick<Enclosure, "w" | "d">,
): JackPlacement {
  const mode = jackMode(part.side);
  if (part.kind !== "Jack") {
    return { x: part.x, z: part.z, wall: "right", mode };
  }
  const hw = enclosure.w * 0.5;
  const hd = enclosure.d * 0.5;
  const tol = 1e-3;
  const onX = Math.abs(Math.abs(part.x) - hw) <= tol;
  const onZ = Math.abs(Math.abs(part.z) - hd) <= tol;
  if (onX && !onZ) {
    return {
      x: part.x,
      z: part.z,
      wall: part.x < 0 ? "left" : "right",
      mode,
    };
  }
  if (onZ && !onX) {
    return {
      x: part.x,
      z: part.z,
      wall: part.z < 0 ? "top" : "bottom",
      mode,
    };
  }
  if (onX && onZ) {
    return {
      x: part.x,
      z: part.z,
      wall: part.x < 0 ? "left" : "right",
      mode,
    };
  }
  if (mode !== 0) {
    const [zlo, zhi] = segmentRange(-hd + JACK_WALL_MARGIN, hd - JACK_WALL_MARGIN);
    const z = clampRange(part.z, zlo, zhi);
    return mode < 0
      ? { x: -hw, z, wall: "left", mode }
      : { x: hw, z, wall: "right", mode };
  }
  return projectJackPosition(0, part.x, part.z, enclosure.w, enclosure.d);
}

export function jackCenter(
  part: Pick<Part, "kind" | "x" | "z" | "side">,
  enclosure: Pick<Enclosure, "w" | "d">,
): JackPoint {
  const { x, z } = jackPlacement(part, enclosure);
  return { x, z };
}

export function jackWall(
  part: Pick<Part, "kind" | "x" | "z" | "side">,
  enclosure: Pick<Enclosure, "w" | "d">,
): JackWall {
  return jackPlacement(part, enclosure).wall;
}

/** Clockwise SVG rotation that points local +X outwards from a wall. */
export function jackWallRotationDeg(wall: JackWall): number {
  switch (wall) {
    case "right":
      return 0;
    case "left":
      return 180;
    case "bottom":
      return 90;
    case "top":
      return -90;
  }
}
