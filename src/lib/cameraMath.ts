import { LOGICAL_HEIGHT, LOGICAL_WIDTH, type CameraMeta, type Enclosure } from "./types";
import { dot3, type Vec3 } from "./vec3";

/** Subtract two world-space vectors. */
export function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

/** Projects a world point (mm, y up, z toward the footswitch) through the preview camera. */
export function projectCamera(
  cam: CameraMeta,
  point: Vec3,
): { u: number; v: number; depth: number } | null {
  const rel: Vec3 = [
    point[0] - cam.origin[0],
    point[1] - cam.origin[1],
    point[2] - cam.origin[2],
  ];
  const depth = dot3(rel, cam.fwd);
  if (depth <= 1e-3) {
    return null;
  }
  const cx = dot3(rel, cam.right);
  const cy = dot3(rel, cam.up);
  if (cam.orthographic) {
    const halfW = cam.ortho_half_w ?? 0;
    const halfH = cam.ortho_half_h ?? 0;
    if (halfW <= 1e-6 || halfH <= 1e-6) {
      return null;
    }
    return {
      u: 0.5 + 0.5 * (cx / halfW),
      v: 0.5 - 0.5 * (cy / halfH),
      depth,
    };
  }
  return {
    u: 0.5 + 0.5 * (cx / depth) / cam.tan_w,
    v: 0.5 - 0.5 * (cy / depth) / cam.tan_h,
    depth,
  };
}

export type CameraPointProjector = (point: Vec3) => { x: number; y: number } | null;

/** Builds a world → logical-canvas projector for the 3D preview camera. */
export function makePointProjector(cam: CameraMeta | null): CameraPointProjector | null {
  if (!cam) {
    return null;
  }
  return (point) => {
    const projected = projectCamera(cam, point);
    return projected
      ? { x: projected.u * LOGICAL_WIDTH, y: projected.v * LOGICAL_HEIGHT }
      : null;
  };
}

/** Builds the world-space pointer ray for a normalized preview coordinate. */
export function pointerRay(
  cam: CameraMeta,
  u: number,
  v: number,
): { origin: Vec3; dir: Vec3 } | null {
  let origin: Vec3 = cam.origin;
  let dir: Vec3;
  if (cam.orthographic) {
    const halfW = cam.ortho_half_w ?? 0;
    const halfH = cam.ortho_half_h ?? 0;
    if (halfW <= 1e-6 || halfH <= 1e-6) {
      return null;
    }
    const xs = (u - 0.5) * 2 * halfW;
    const ys = -(v - 0.5) * 2 * halfH;
    origin = [
      cam.origin[0] + xs * cam.right[0] + ys * cam.up[0],
      cam.origin[1] + xs * cam.right[1] + ys * cam.up[1],
      cam.origin[2] + xs * cam.right[2] + ys * cam.up[2],
    ];
    dir = cam.fwd;
  } else {
    const xs = (u - 0.5) * 2 * cam.tan_w;
    const ys = -(v - 0.5) * 2 * cam.tan_h;
    dir = [
      cam.fwd[0] + xs * cam.right[0] + ys * cam.up[0],
      cam.fwd[1] + xs * cam.right[1] + ys * cam.up[1],
      cam.fwd[2] + xs * cam.right[2] + ys * cam.up[2],
    ];
  }
  return { origin, dir };
}

/** Intersects the pointer ray with a horizontal plane (the enclosure top face). */
export function unprojectToTopPlane(
  cam: CameraMeta,
  u: number,
  v: number,
  planeY: number,
): { x: number; z: number } | null {
  const ray = pointerRay(cam, u, v);
  if (!ray) {
    return null;
  }
  const { origin, dir } = ray;
  if (Math.abs(dir[1]) < 1e-6) {
    return null;
  }
  const t = (planeY - origin[1]) / dir[1];
  if (t <= 0) {
    return null;
  }
  return { x: origin[0] + dir[0] * t, z: origin[2] + dir[2] * t };
}

/** Intersects the pointer ray with a vertical side-wall plane (x = planeX). */
export function unprojectToSidePlane(
  cam: CameraMeta,
  u: number,
  v: number,
  planeX: number,
): { y: number; z: number } | null {
  const ray = pointerRay(cam, u, v);
  if (!ray) {
    return null;
  }
  const { origin, dir } = ray;
  if (Math.abs(dir[0]) < 1e-6) {
    return null;
  }
  const t = (planeX - origin[0]) / dir[0];
  if (t <= 0) {
    return null;
  }
  return { y: origin[1] + dir[1] * t, z: origin[2] + dir[2] * t };
}

/** Intersects the pointer ray with a vertical plane (z = planeZ). */
export function unprojectToDepthPlane(
  cam: CameraMeta,
  u: number,
  v: number,
  planeZ: number,
): { x: number; y: number } | null {
  const ray = pointerRay(cam, u, v);
  if (!ray) {
    return null;
  }
  const { origin, dir } = ray;
  if (Math.abs(dir[2]) < 1e-6) {
    return null;
  }
  const t = (planeZ - origin[2]) / dir[2];
  if (t <= 0) {
    return null;
  }
  return { x: origin[0] + dir[0] * t, y: origin[1] + dir[1] * t };
}

/** Intersects a jack's wall plane; returns the along-wall coordinate and height. */
export function unprojectToWallPlane(
  cam: CameraMeta,
  u: number,
  v: number,
  wall: "left" | "right" | "top" | "bottom",
  enc: Enclosure,
): { along: number; y: number } | null {
  if (wall === "left" || wall === "right") {
    const planeX = (wall === "left" ? -1 : 1) * enc.w * 0.5;
    const hit = unprojectToSidePlane(cam, u, v, planeX);
    return hit ? { along: hit.z, y: hit.y } : null;
  }
  const planeZ = (wall === "top" ? -1 : 1) * enc.d * 0.5;
  const hit = unprojectToDepthPlane(cam, u, v, planeZ);
  return hit ? { along: hit.x, y: hit.y } : null;
}
