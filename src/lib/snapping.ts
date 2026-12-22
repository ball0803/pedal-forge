import { labelSelectionTopCorners } from "./labelTransform";
import { partBoundsAt, type PartBounds } from "./partGeometry";
import { LOGICAL_WIDTH, type Label, type Project } from "./types";

/**
 * Smart alignment snapping for dragging parts on the faceplate.
 *
 * Pure geometry in top-view millimetres — the stages feed it a raw drag
 * position and draw the returned guides. Three families of snaps are
 * evaluated against every other part (and the enclosure centre):
 *
 *  - alignment: the moving part's edges and centre snap to another part's
 *    edges and centre (and to the enclosure centre line),
 *  - equal spacing: the moving part snaps to equal gaps between its left /
 *    right (or top / bottom) neighbours, or to a gap already used by two
 *    neighbouring parts,
 *  - angle: the direction from another part's centre snaps to 45° diagonal
 *    rays (orthogonal directions are already covered by alignment),
 *  - intersections: two guides from different references (alignment lines,
 *    angle rays, or one of each) crossing near the drag snap the centre to
 *    their shared point.
 *
 * The closest snap wins; x and z alignment can combine, while an angle snap
 * is exclusive because it moves both axes at once.
 */

/**
 * Diagonal angle snapping uses 45° rays; finer steps (for example 15°) are
 * supported through `angleStepDeg`, but 15° rays sit close enough to the
 * orthogonal axes that they would steal ordinary alignments.
 */
export const DEFAULT_ANGLE_STEP_DEG = 45;
/** Capture radius in logical frame pixels; stages convert it to millimetres. */
export const SNAP_RADIUS_PX = 9;
const MIN_ANGLE_REFERENCE_MM = 3;
const EPS = 1e-6;

export interface AlignGuide {
  kind: "align";
  /** Coordinate held constant: "x" is a vertical guide at `at`, "z" horizontal. */
  axis: "x" | "z";
  at: number;
  /** Extent of the guide along the perpendicular axis (world mm). */
  from: number;
  to: number;
}

export interface SpacingGuide {
  kind: "spacing";
  /** Axis the measured gap runs along. */
  axis: "x" | "z";
  /** Gap start and end along `axis` (world mm). */
  from: number;
  to: number;
  /** Position of the dimension line on the perpendicular axis. */
  at: number;
  gap: number;
  /** "new" is the gap next to the dragged part; "reference" the matched gap. */
  role: "new" | "reference";
}

export interface AngleGuide {
  kind: "angle";
  originX: number;
  originZ: number;
  x: number;
  z: number;
  /** Ray direction in degrees, (-180, 180] (0° points along +x, +90° down). */
  angle: number;
}

export type SnapGuide = AlignGuide | SpacingGuide | AngleGuide;

export interface SnapOptions {
  /** Capture radius in millimetres. */
  thresholdMm?: number;
  /** Angular increment of the reference rays; 0 disables angle snapping. */
  angleStepDeg?: number;
  /** False bypasses every snap (for example while Alt is held). */
  enabled?: boolean;
  /** Holds one axis constant during the drag (Shift axis lock). */
  lockAxis?: "x" | "z" | null;
  /** Position clamp; snap candidates that the clamp would move are rejected. */
  clampPosition?: (x: number, z: number) => { x: number; z: number };
}

export interface SnapResult {
  x: number;
  z: number;
  guides: SnapGuide[];
  snappedX: boolean;
  snappedZ: boolean;
  angleSnapped: boolean;
}

type Axis = "x" | "z";

type AxisGuide = AlignGuide | SpacingGuide;

interface AxisCandidate {
  /** Resulting centre coordinate along the snapped axis. */
  center: number;
  /** Offset from the raw centre coordinate along the snapped axis. */
  delta: number;
  guides: AxisGuide[];
  /** Tie-breaker: align centre < align edge < equal spacing < enclosure centre. */
  bias: number;
}

interface Rect {
  min: number;
  max: number;
  center: number;
}

/** An alignment constraint: the moving part's centre is held at `center`. */
interface AlignmentLine {
  axis: Axis;
  center: number;
  /** Reference item key that owns the anchor line; null for the enclosure centre. */
  refId: string | null;
  guides: AxisGuide[];
}

/** One angular reference ray, already known to pass within capture range. */
interface AngleRay {
  refId: string;
  originX: number;
  originZ: number;
  angle: number;
  dirX: number;
  dirZ: number;
  /** Distance along the ray to the projection of the raw centre. */
  along: number;
  perpDistance: number;
}

interface PointCandidate {
  x: number;
  z: number;
  distance: number;
  guides: SnapGuide[];
}

interface SnapReference {
  key: string;
  bounds: PartBounds;
  skipAngle: boolean;
}

type SnapProject = Pick<Project, "enclosure" | "parts"> &
  Partial<Pick<Project, "labels">>;

/** Axis-aligned bounds of a label's selection rectangle at `(x, z)`. */
function labelBoundsAt(label: Label, x: number, z: number): PartBounds {
  const corners = labelSelectionTopCorners(label, x, z);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const corner of corners) {
    minX = Math.min(minX, corner.x);
    maxX = Math.max(maxX, corner.x);
    minZ = Math.min(minZ, corner.z);
    maxZ = Math.max(maxZ, corner.z);
  }
  return {
    cx: (minX + maxX) / 2,
    cz: (minZ + maxZ) / 2,
    minX,
    maxX,
    minZ,
    maxZ,
  };
}

function collectReferences(
  project: SnapProject,
  movingKey: string,
): SnapReference[] {
  const refs: SnapReference[] = [];
  for (const part of project.parts) {
    const key = `part:${part.id}`;
    if (key === movingKey) {
      continue;
    }
    refs.push({
      key,
      bounds: partBoundsAt(part, project.enclosure, part.x, part.z),
      skipAngle: part.kind === "Jack",
    });
  }
  if (movingKey.startsWith("label:")) {
    for (const label of project.labels ?? []) {
      const key = `label:${label.id}`;
      if (key === movingKey) {
        continue;
      }
      refs.push({
        key,
        bounds: labelBoundsAt(label, label.x, label.z),
        skipAngle: false,
      });
    }
  }
  return refs;
}

function anchorsOf(bounds: PartBounds, axis: Axis): [number, number, number] {
  return axis === "x"
    ? [bounds.minX, bounds.cx, bounds.maxX]
    : [bounds.minZ, bounds.cz, bounds.maxZ];
}

function alongOf(bounds: PartBounds, axis: Axis): Rect {
  return axis === "x"
    ? { min: bounds.minX, max: bounds.maxX, center: bounds.cx }
    : { min: bounds.minZ, max: bounds.maxZ, center: bounds.cz };
}

function perpIntervalOf(bounds: PartBounds, axis: Axis): { lo: number; hi: number } {
  return axis === "x"
    ? { lo: bounds.minZ, hi: bounds.maxZ }
    : { lo: bounds.minX, hi: bounds.maxX };
}

function perpCenterOf(bounds: PartBounds, axis: Axis): number {
  return axis === "x" ? bounds.cz : bounds.cx;
}

function isAllowed(
  clampPosition: SnapOptions["clampPosition"],
  x: number,
  z: number,
): boolean {
  if (!clampPosition) {
    return true;
  }
  const clamped = clampPosition(x, z);
  return Math.abs(clamped.x - x) <= EPS && Math.abs(clamped.z - z) <= EPS;
}

function isBetter(candidate: AxisCandidate, current: AxisCandidate | null): boolean {
  if (!current) {
    return true;
  }
  const a = Math.abs(candidate.delta);
  const b = Math.abs(current.delta);
  if (Math.abs(a - b) > EPS) {
    return a < b;
  }
  return candidate.bias < current.bias - EPS;
}

/**
 * Snaps a dragged part to nearby alignments, equal gaps and angle rays.
 * Returns the final position (including the clamp) plus the guides to draw.
 */
export function snapPartMove(
  project: SnapProject,
  movingId: number,
  raw: { x: number; z: number },
  options: SnapOptions = {},
): SnapResult {
  const part = project.parts.find((candidate) => candidate.id === movingId);
  if (!part) {
    return {
      x: raw.x,
      z: raw.z,
      guides: [],
      snappedX: false,
      snappedZ: false,
      angleSnapped: false,
    };
  }
  const isJack = part.kind === "Jack";
  const clampPosition = options.clampPosition ?? ((x: number, z: number) => ({ x, z }));
  const clampedRaw = clampPosition(isJack ? 0 : raw.x, raw.z);
  const base = isJack ? { x: 0, z: clampedRaw.z } : clampedRaw;
  const moving = partBoundsAt(part, project.enclosure, base.x, base.z);
  return snapBoundsMove(
    project,
    `part:${part.id}`,
    moving,
    base,
    isJack,
    options,
  );
}

/**
 * Snaps a dragged label to nearby alignments, equal gaps and angle rays
 * against parts, other labels and the enclosure centre.
 */
export function snapLabelMove(
  project: SnapProject & Pick<Project, "labels">,
  movingId: number,
  raw: { x: number; z: number },
  options: SnapOptions = {},
): SnapResult {
  const label = project.labels.find((candidate) => candidate.id === movingId);
  if (!label) {
    return {
      x: raw.x,
      z: raw.z,
      guides: [],
      snappedX: false,
      snappedZ: false,
      angleSnapped: false,
    };
  }
  const clampPosition = options.clampPosition ?? ((x: number, z: number) => ({ x, z }));
  const base = clampPosition(raw.x, raw.z);
  const moving = labelBoundsAt(label, base.x, base.z);
  return snapBoundsMove(
    project,
    `label:${label.id}`,
    moving,
    base,
    false,
    options,
  );
}

function snapBoundsMove(
  project: SnapProject,
  movingKey: string,
  moving: PartBounds,
  base: { x: number; z: number },
  isJack: boolean,
  options: SnapOptions,
): SnapResult {
  const threshold = Math.max(0, options.thresholdMm ?? 2.5);
  const angleStep = options.angleStepDeg ?? DEFAULT_ANGLE_STEP_DEG;
  const clampPosition = options.clampPosition ?? ((x: number, z: number) => ({ x, z }));
  const lockAxis = options.lockAxis ?? null;
  const unsnapped: SnapResult = {
    x: base.x,
    z: base.z,
    guides: [],
    snappedX: false,
    snappedZ: false,
    angleSnapped: false,
  };
  if (options.enabled === false || threshold <= 0) {
    return unsnapped;
  }

  const refEntries = collectReferences(project, movingKey);
  const refs = refEntries.map((entry) => entry.bounds);
  const anchorOffsetX = base.x - moving.cx;
  const anchorOffsetZ = base.z - moving.cz;

  const axisResult: Record<Axis, AxisCandidate | null> = { x: null, z: null };
  const alignmentLines: Record<Axis, AlignmentLine[]> = { x: [], z: [] };

  for (const axis of ["x", "z"] as const) {
    if ((axis === "x" && isJack) || axis === lockAxis) {
      continue;
    }
    const rawAlong = axis === "x" ? base.x : base.z;
    const movingAlong = alongOf(moving, axis);
    const movingAnchors = anchorsOf(moving, axis);
    const movingHalf = (movingAlong.max - movingAlong.min) / 2;
    const movingPerp = perpCenterOf(moving, axis);
    let best: AxisCandidate | null = null;

    const consider = (candidate: AxisCandidate): void => {
      if (isBetter(candidate, best)) {
        best = candidate;
      }
    };

    /* ---- 1. Alignment: centre / edge anchors against other parts ---- */
    for (const entry of refEntries) {
      const ref = entry.bounds;
      const refAnchors = anchorsOf(ref, axis);
      for (let mi = 0; mi < 3; mi += 1) {
        for (let ri = 0; ri < 3; ri += 1) {
          const delta = refAnchors[ri] - movingAnchors[mi];
          if (Math.abs(delta) > threshold + EPS) {
            continue;
          }
          const center = rawAlong + delta;
          const px = axis === "x" ? center : base.x;
          const pz = axis === "x" ? base.z : center;
          if (!isAllowed(clampPosition, px, pz)) {
            continue;
          }
          const guide: AlignGuide =
            axis === "x"
              ? {
                  kind: "align",
                  axis,
                  at: refAnchors[ri],
                  from: Math.min(moving.minZ, ref.minZ),
                  to: Math.max(moving.maxZ, ref.maxZ),
                }
              : {
                  kind: "align",
                  axis,
                  at: refAnchors[ri],
                  from: Math.min(moving.minX, ref.minX),
                  to: Math.max(moving.maxX, ref.maxX),
                };
          alignmentLines[axis].push({
            axis,
            center,
            refId: entry.key,
            guides: [guide],
          });
          consider({
            center,
            delta,
            guides: [guide],
            // Centre-to-centre wins ties over edge-to-edge.
            bias: mi === 1 && ri === 1 ? 0 : 0.001,
          });
        }
      }
    }

    /* ---- 2. Enclosure centre line ---- */
    const centerDelta = -movingAlong.center;
    if (Math.abs(centerDelta) <= threshold + EPS) {
      const center = rawAlong + centerDelta;
      const px = axis === "x" ? center : base.x;
      const pz = axis === "x" ? base.z : center;
      if (isAllowed(clampPosition, px, pz)) {
        const guide: AlignGuide =
          axis === "x"
            ? { kind: "align", axis, at: 0, from: moving.minZ, to: moving.maxZ }
            : { kind: "align", axis, at: 0, from: moving.minX, to: moving.maxX };
        alignmentLines[axis].push({
          axis,
          center,
          refId: null,
          guides: [guide],
        });
        consider({ center, delta: centerDelta, guides: [guide], bias: 0.004 });
      }
    }

    /* ---- 3. Equal spacing among parts sharing this row / column ---- */
    const movingPerpInterval = perpIntervalOf(moving, axis);
    const rowRefs = refs.filter((ref) => {
      const interval = perpIntervalOf(ref, axis);
      return (
        Math.min(movingPerpInterval.hi, interval.hi) -
          Math.max(movingPerpInterval.lo, interval.lo) >
        EPS
      );
    });

    if (rowRefs.length >= 2) {
      const sortedByCenter = [...rowRefs].sort(
        (a, b) => alongOf(a, axis).center - alongOf(b, axis).center,
      );
      let left: PartBounds | null = null;
      let right: PartBounds | null = null;
      for (const ref of sortedByCenter) {
        if (alongOf(ref, axis).center < movingAlong.center) {
          left = ref;
        }
      }
      for (const ref of sortedByCenter) {
        if (alongOf(ref, axis).center > movingAlong.center) {
          right = ref;
          break;
        }
      }

      const nonOverlapping = (center: number): boolean =>
        rowRefs.every((ref) => {
          const interval = alongOf(ref, axis);
          return (
            center + movingHalf <= interval.min + EPS ||
            center - movingHalf >= interval.max - EPS
          );
        });

      const spacingGuide = (
        from: number,
        to: number,
        gap: number,
        role: SpacingGuide["role"],
        perpA: number,
        perpB: number,
      ): SpacingGuide => ({
        kind: "spacing",
        axis,
        from,
        to,
        at: (perpA + perpB) / 2,
        gap,
        role,
      });

      /* 3a. Centred between its two neighbours: both gaps become equal. */
      if (left && right) {
        const l = alongOf(left, axis);
        const r = alongOf(right, axis);
        const gap = (r.min - l.max - movingHalf * 2) / 2;
        if (gap >= -EPS && r.min - l.max >= 0) {
          const targetCenter = (l.max + r.min) / 2;
          const delta = targetCenter - movingAlong.center;
          if (Math.abs(delta) <= threshold + EPS && nonOverlapping(targetCenter)) {
            const center = rawAlong + delta;
            const px = axis === "x" ? center : base.x;
            const pz = axis === "x" ? base.z : center;
            if (isAllowed(clampPosition, px, pz)) {
              const safeGap = Math.max(0, gap);
              consider({
                center,
                delta,
                guides: [
                  spacingGuide(
                    l.max,
                    targetCenter - movingHalf,
                    safeGap,
                    "new",
                    perpCenterOf(left, axis),
                    movingPerp,
                  ),
                  spacingGuide(
                    targetCenter + movingHalf,
                    r.min,
                    safeGap,
                    "new",
                    movingPerp,
                    perpCenterOf(right, axis),
                  ),
                ],
                bias: 0.002,
              });
            }
          }
        }
      }

      /* 3b. Match a gap already used by consecutive parts in the row. */
      const sortedByMin = [...rowRefs].sort(
        (a, b) => alongOf(a, axis).min - alongOf(b, axis).min,
      );
      for (let i = 0; i < sortedByMin.length - 1; i += 1) {
        const a = sortedByMin[i];
        const b = sortedByMin[i + 1];
        const ia = alongOf(a, axis);
        const ib = alongOf(b, axis);
        const gap = ib.min - ia.max;
        if (gap <= EPS) {
          continue;
        }
        const placements: { neighbor: PartBounds; side: "left" | "right" }[] = [];
        if (left) {
          placements.push({ neighbor: left, side: "right" });
        }
        if (right) {
          placements.push({ neighbor: right, side: "left" });
        }
        for (const { neighbor, side } of placements) {
          const n = alongOf(neighbor, axis);
          const targetCenter =
            side === "right" ? n.max + gap + movingHalf : n.min - gap - movingHalf;
          const delta = targetCenter - movingAlong.center;
          if (Math.abs(delta) > threshold + EPS || !nonOverlapping(targetCenter)) {
            continue;
          }
          const center = rawAlong + delta;
          const px = axis === "x" ? center : base.x;
          const pz = axis === "x" ? base.z : center;
          if (!isAllowed(clampPosition, px, pz)) {
            continue;
          }
          const newGuide =
            side === "right"
              ? spacingGuide(
                  n.max,
                  targetCenter - movingHalf,
                  gap,
                  "new",
                  perpCenterOf(neighbor, axis),
                  movingPerp,
                )
              : spacingGuide(
                  targetCenter + movingHalf,
                  n.min,
                  gap,
                  "new",
                  movingPerp,
                  perpCenterOf(neighbor, axis),
                );
          const referenceGuide = spacingGuide(
            ia.max,
            ib.min,
            gap,
            "reference",
            perpCenterOf(a, axis),
            perpCenterOf(b, axis),
          );
          consider({
            center,
            delta,
            guides: [newGuide, referenceGuide],
            bias: 0.003,
          });
        }
      }
    }

    if (best) {
      /* Extend an alignment guide across every part anchored on the line. */
      for (const guide of (best as AxisCandidate).guides) {
        if (guide.kind !== "align") {
          continue;
        }
        for (const ref of refs) {
          const refAnchors = anchorsOf(ref, axis);
          if (refAnchors.some((value) => Math.abs(value - guide.at) <= EPS)) {
            if (axis === "x") {
              guide.from = Math.min(guide.from, ref.minZ);
              guide.to = Math.max(guide.to, ref.maxZ);
            } else {
              guide.from = Math.min(guide.from, ref.minX);
              guide.to = Math.max(guide.to, ref.maxX);
            }
          }
        }
      }
      axisResult[axis] = best;
    }
  }

  /* ---- 4. Angle snaps: rays from another part's centre ---- */
  let angleSnap: {
    x: number;
    z: number;
    distance: number;
    guide: AngleGuide;
  } | null = null;
  const angleRays: AngleRay[] = [];

  if (angleStep > 0 && !isJack && lockAxis === null) {
    const firstRay = Math.floor(-180 / angleStep) + 1;
    const lastRay = Math.floor(180 / angleStep);
    for (const entry of refEntries) {
      if (entry.skipAngle) {
        continue;
      }
      const ref = entry.bounds;
      const dx = moving.cx - ref.cx;
      const dz = moving.cz - ref.cz;
      const distance = Math.hypot(dx, dz);
      if (distance < MIN_ANGLE_REFERENCE_MM) {
        continue;
      }
      for (let k = firstRay; k <= lastRay; k += 1) {
        const rawAngle = k * angleStep;
        const mod90 = ((rawAngle % 90) + 90) % 90;
        // 0 / 90 / 180 / 270 are already handled by axis alignment.
        if (mod90 <= EPS || 90 - mod90 <= EPS) {
          // (45° rays keep mod90 == 45 and pass.)
          continue;
        }
        const radians = (rawAngle * Math.PI) / 180;
        const dirX = Math.cos(radians);
        const dirZ = Math.sin(radians);
        const along = dx * dirX + dz * dirZ;
        if (along <= EPS) {
          continue;
        }
        const perpDistance = Math.abs(dx * dirZ - dz * dirX);
        if (perpDistance > threshold + EPS) {
          continue;
        }
        const angle = rawAngle === -180 ? 180 : rawAngle;
        angleRays.push({
          refId: entry.key,
          originX: ref.cx,
          originZ: ref.cz,
          angle,
          dirX,
          dirZ,
          along,
          perpDistance,
        });
        const candX = ref.cx + dirX * along;
        const candZ = ref.cz + dirZ * along;
        const anchorX = candX + anchorOffsetX;
        const anchorZ = candZ + anchorOffsetZ;
        if (!isAllowed(clampPosition, anchorX, anchorZ)) {
          continue;
        }
        if (!angleSnap || perpDistance < angleSnap.distance - EPS) {
          angleSnap = {
            x: anchorX,
            z: anchorZ,
            distance: perpDistance,
            guide: {
              kind: "angle",
              originX: ref.cx,
              originZ: ref.cz,
              x: candX,
              z: candZ,
              angle,
            },
          };
        }
      }
    }
  }

  /* ---- 5. Guide intersections: snap where two guides from different
     references cross ---- */
  const intersectionSnap: { best: PointCandidate | null } = { best: null };
  const considerIntersection = (
    x: number,
    z: number,
    guides: SnapGuide[],
  ): void => {
    const distance = Math.hypot(x - moving.cx, z - moving.cz);
    if (distance > threshold + EPS) {
      return;
    }
    const anchorX = x + anchorOffsetX;
    const anchorZ = z + anchorOffsetZ;
    if (!isAllowed(clampPosition, anchorX, anchorZ)) {
      return;
    }
    if (
      !intersectionSnap.best ||
      distance < intersectionSnap.best.distance - EPS
    ) {
      intersectionSnap.best = { x: anchorX, z: anchorZ, distance, guides };
    }
  };
  const angleGuideTo = (ray: AngleRay, x: number, z: number): AngleGuide => ({
    kind: "angle",
    originX: ray.originX,
    originZ: ray.originZ,
    x,
    z,
    angle: ray.angle,
  });

  if (angleRays.length >= 2) {
    for (let i = 0; i < angleRays.length; i += 1) {
      for (let j = i + 1; j < angleRays.length; j += 1) {
        const a = angleRays[i];
        const b = angleRays[j];
        if (a.refId === b.refId) {
          continue;
        }
        const denom = a.dirX * b.dirZ - a.dirZ * b.dirX;
        if (Math.abs(denom) <= EPS) {
          continue;
        }
        const ox = b.originX - a.originX;
        const oz = b.originZ - a.originZ;
        const t = (ox * b.dirZ - oz * b.dirX) / denom;
        const s = (ox * a.dirZ - oz * a.dirX) / denom;
        if (t <= EPS || s <= EPS) {
          continue;
        }
        const x = a.originX + t * a.dirX;
        const z = a.originZ + t * a.dirZ;
        considerIntersection(x, z, [
          angleGuideTo(a, x, z),
          angleGuideTo(b, x, z),
        ]);
      }
    }
  }

  if (angleRays.length > 0) {
    for (const axis of ["x", "z"] as const) {
      for (const line of alignmentLines[axis]) {
        for (const ray of angleRays) {
          if (line.refId !== null && line.refId === ray.refId) {
            continue;
          }
          const dir = axis === "x" ? ray.dirX : ray.dirZ;
          if (Math.abs(dir) <= EPS) {
            continue;
          }
          const origin = axis === "x" ? ray.originX : ray.originZ;
          const t = (line.center - origin) / dir;
          if (t <= EPS) {
            continue;
          }
          const x = ray.originX + t * ray.dirX;
          const z = ray.originZ + t * ray.dirZ;
          considerIntersection(x, z, [
            ...line.guides,
            angleGuideTo(ray, x, z),
          ]);
        }
      }
    }
  }

  const axisX = axisResult.x;
  const axisZ = axisResult.z;
  const axisDistance = Math.hypot(
    axisX ? axisX.delta : 0,
    axisZ ? axisZ.delta : 0,
  );
  const axisIntersection = axisX !== null && axisZ !== null;

  if (
    intersectionSnap.best &&
    (!axisIntersection ||
      intersectionSnap.best.distance < axisDistance - EPS)
  ) {
    return {
      x: intersectionSnap.best.x,
      z: intersectionSnap.best.z,
      guides: intersectionSnap.best.guides,
      snappedX: true,
      snappedZ: true,
      angleSnapped: true,
    };
  }

  if (
    !axisIntersection &&
    angleSnap &&
    (axisDistance <= EPS || angleSnap.distance < axisDistance - EPS)
  ) {
    return {
      x: angleSnap.x,
      z: angleSnap.z,
      guides: [angleSnap.guide],
      snappedX: true,
      snappedZ: true,
      angleSnapped: true,
    };
  }

  const snappedX = axisX !== null;
  const snappedZ = axisZ !== null;
  const x = axisX ? axisX.center : base.x;
  const z = axisZ ? axisZ.center : base.z;
  const final = clampPosition(isJack ? 0 : x, z);
  if (
    Math.abs(final.x - (isJack ? 0 : x)) > EPS ||
    Math.abs(final.z - z) > EPS
  ) {
    return unsnapped;
  }
  return {
    x: isJack ? 0 : final.x,
    z: final.z,
    guides: [
      ...(axisX ? axisX.guides : []),
      ...(axisZ ? axisZ.guides : []),
    ],
    snappedX,
    snappedZ,
    angleSnapped: false,
  };
}

/**
 * Converts the screen-pixel capture radius into millimetres for a top-view
 * frame `frameWidthPx` wide showing `ppm` logical pixels per millimetre.
 */
export function snapThresholdMm(
  frameWidthPx: number,
  ppm: number,
  radiusPx = SNAP_RADIUS_PX,
): number {
  const pixelsPerMm = (ppm * frameWidthPx) / LOGICAL_WIDTH;
  if (!(pixelsPerMm > 0)) {
    return 2.5;
  }
  return radiusPx / pixelsPerMm;
}
