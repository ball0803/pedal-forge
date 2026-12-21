import { normalizeYaw } from "./format";

/** Three-component vector in the preview's world space (mm, y up, z toward the footswitch). */
export type Vec3 = readonly [number, number, number];

/** One direction of the Blender-style axis gizmo, written in Blender's axis convention. */
export type AxisDir = "+x" | "-x" | "+y" | "-y" | "+z" | "-z";

export type GizmoAxisId = "x" | "y" | "z";

export interface OrbitView {
  yaw: number;
  pitch: number;
}

/**
 * Standard views expressed as preview orbit angles.
 *
 * The gizmo mirrors Blender's axes: Z is up, X runs across the pedal and +Y
 * points away from the footswitch (front) side. The app's world is y-up, so
 * Blender X maps to app +X, Blender Z to app +Y and Blender Y to app -Z.
 */
export const AXIS_VIEWS: Record<AxisDir, OrbitView> = {
  "+x": { yaw: 90, pitch: 0 },
  "-x": { yaw: -90, pitch: 0 },
  "+y": { yaw: 180, pitch: 0 },
  "-y": { yaw: 0, pitch: 0 },
  "+z": { yaw: 0, pitch: 90 },
  "-z": { yaw: 0, pitch: -90 },
};

export const AXIS_DIRECTIONS: readonly AxisDir[] = [
  "+x",
  "-x",
  "+y",
  "-y",
  "+z",
  "-z",
];

export const AXIS_VIEW_LABELS: Record<AxisDir, string> = {
  "+x": "Right view (X+)",
  "-x": "Left view (X-)",
  "+y": "Back view (Y+)",
  "-y": "Front view (Y-)",
  "+z": "Top view (Z+)",
  "-z": "Bottom view (Z-)",
};

/** The opposite end of the same axis, e.g. "+z" → "-z". */
export function oppositeAxis(dir: AxisDir): AxisDir {
  return `${dir[0] === "+" ? "-" : "+"}${dir[1]}` as AxisDir;
}

export interface GizmoAxisDef {
  id: GizmoAxisId;
  color: string;
  /** Direction of the positive Blender axis in the app's world space. */
  world: Vec3;
}

export const GIZMO_AXES: readonly GizmoAxisDef[] = [
  { id: "x", color: "#ff3f52", world: [1, 0, 0] },
  { id: "y", color: "#8bc34a", world: [0, 0, -1] },
  { id: "z", color: "#3d94f0", world: [0, 1, 0] },
];

export interface OrbitBasis {
  /** Screen-right vector in world space. */
  right: Vec3;
  /** Screen-up vector in world space. */
  up: Vec3;
  /** Viewing direction (from the camera into the scene). */
  fwd: Vec3;
}

const DEG = Math.PI / 180;

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

/**
 * Camera basis for the orbit camera. Matches the Rust preview camera: the
 * camera sits at `target + dir * dist` and looks back along `fwd`. The right
 * vector follows yaw directly, so the basis stays finite at the top/bottom
 * poles where `cross(fwd, up)` would collapse.
 */
export function orbitBasis(yawDeg: number, pitchDeg: number): OrbitBasis {
  const yaw = yawDeg * DEG;
  const pitch = pitchDeg * DEG;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const sy = Math.sin(yaw);
  const cy = Math.cos(yaw);
  const fwd: Vec3 = [-cp * sy, -sp, -cp * cy];
  const right: Vec3 = [cy, 0, -sy];
  return { right, up: cross3(right, fwd), fwd };
}

export interface ProjectedAxis {
  dir: AxisDir;
  axis: GizmoAxisId;
  sign: 1 | -1;
  color: string;
  /** Screen-right offset from the gizmo centre, normalized to the arm length. */
  x: number;
  /** Screen-down offset from the gizmo centre, normalized to the arm length. */
  y: number;
  /** Positive when the direction points away from the viewer. */
  depth: number;
}

/**
 * Projects all six gizmo directions into screen space for the current orbit.
 * The result is sorted far-to-near so nearer bubbles paint on top.
 */
export function projectAxes(yawDeg: number, pitchDeg: number): ProjectedAxis[] {
  const basis = orbitBasis(yawDeg, pitchDeg);
  const projected: ProjectedAxis[] = [];
  for (const axis of GIZMO_AXES) {
    for (const sign of [1, -1] as const) {
      const world: Vec3 = [
        axis.world[0] * sign,
        axis.world[1] * sign,
        axis.world[2] * sign,
      ];
      projected.push({
        dir: `${sign > 0 ? "+" : "-"}${axis.id}` as AxisDir,
        axis: axis.id,
        sign,
        color: axis.color,
        x: dot3(world, basis.right),
        y: -dot3(world, basis.up),
        depth: dot3(world, basis.fwd),
      });
    }
  }
  projected.sort((a, b) => b.depth - a.depth);
  return projected;
}

/** The snapped axis view the current orbit sits on, or null for a free orbit. */
export function axisDirForOrbit(
  yawDeg: number,
  pitchDeg: number,
  tolerance = 0.25,
): AxisDir | null {
  for (const dir of AXIS_DIRECTIONS) {
    const view = AXIS_VIEWS[dir];
    if (
      Math.abs(pitchDeg - view.pitch) <= tolerance &&
      Math.abs(normalizeYaw(yawDeg - view.yaw)) <= tolerance
    ) {
      return dir;
    }
  }
  return null;
}
