import type { Light, LightKind } from "./types";

/**
 * Shared geometry for Blender-style scene lights.
 *
 * World coordinates are millimetres: x across the pedal, y up from the pedal
 * base, z toward the footswitch. `yaw` turns around the vertical axis (0° looks
 * along −Z, toward the back of the pedal) and `pitch` tilts the beam down from
 * horizontal (90° points straight down). The Rust core (`model::Light::direction`)
 * and the Cycles bake script use the exact same formula.
 */

export type Vec3 = [number, number, number];

/** Length in mm of the drawn direction ray / aim handle. */
export const LIGHT_AIM_LENGTH = 46;
/** Screen-space gizmo dimensions in logical 1024 × 750 canvas units. */
export const LIGHT_ICON_RADIUS = 15;
export const LIGHT_HIT_RADIUS = 26;
export const LIGHT_HANDLE_RADIUS = 8;
export const LIGHT_HANDLE_HIT_RADIUS = 20;

export function lightDirection(light: Pick<Light, "yaw" | "pitch">): Vec3 {
  const yaw = (light.yaw * Math.PI) / 180;
  const pitch = (light.pitch * Math.PI) / 180;
  const cp = Math.cos(pitch);
  return [cp * Math.sin(yaw), -Math.sin(pitch), -cp * Math.cos(yaw)];
}

export function lightPosition(light: Pick<Light, "x" | "y" | "z">): Vec3 {
  return [light.x, light.y, light.z];
}

/** World point at the end of the drawn direction ray (the aim handle). */
export function lightAimPoint(light: Light): Vec3 {
  const d = lightDirection(light);
  return [
    light.x + d[0] * LIGHT_AIM_LENGTH,
    light.y + d[1] * LIGHT_AIM_LENGTH,
    light.z + d[2] * LIGHT_AIM_LENGTH,
  ];
}

/** Point lights are omnidirectional; Sun, Spot and Area lights aim along yaw/pitch. */
export function lightHasDirection(kind: LightKind): boolean {
  return kind !== "Point";
}

/** Spot cone edge directions at half-angle, used by the gizmo. */
export function spotConeEdges(light: Light): [Vec3, Vec3] {
  const dir = lightDirection(light);
  // Pick a stable perpendicular basis (avoid collapsing when the beam is vertical).
  let rx = dir[1];
  let ry = -dir[0];
  let rz = 0;
  if (Math.hypot(rx, ry, rz) < 1e-4) {
    rx = 1;
    ry = 0;
    rz = 0;
  }
  const rl = Math.hypot(rx, ry, rz) || 1;
  rx /= rl;
  ry /= rl;
  rz /= rl;
  // up = dir × right
  const ux = dir[1] * rz - dir[2] * ry;
  const uy = dir[2] * rx - dir[0] * rz;
  const uz = dir[0] * ry - dir[1] * rx;
  const half = (Math.max(5, Math.min(170, light.spot_angle)) * Math.PI) / 360;
  const c = Math.cos(half);
  const s = Math.sin(half);
  return [
    [dir[0] * c + ux * s, dir[1] * c + uy * s, dir[2] * c + uz * s],
    [dir[0] * c - ux * s, dir[1] * c - uy * s, dir[2] * c - uz * s],
  ];
}
