import type { PresetInfo } from "./types";

/**
 * Blueprint line art for the enclosure size presets.
 *
 * Every preset is projected from the same 3/4 studio angle and drawn at one
 * shared millimetre-to-viewBox scale, so the cards show the real size of each
 * enclosure relative to the others (a 1590A reads smaller than a 1590BB, and
 * the landscape 1590B lies on its side).
 */

export const ENCLOSURE_ART_VIEWBOX = "0 0 160 120";

const VIEW_WIDTH = 160;
const VIEW_HEIGHT = 120;
const PADDING = 8;

const YAW = (32 * Math.PI) / 180;
const PITCH = (27 * Math.PI) / 180;
const SIN_YAW = Math.sin(YAW);
const COS_YAW = Math.cos(YAW);
const SIN_PITCH = Math.sin(PITCH);
const COS_PITCH = Math.cos(PITCH);

const CORNER_STEPS = 8;
const SCREW_RADIUS = 2.35;
const SCREW_INSET = 2.6;
const SCREW_STEPS = 12;
const SEAM_FRACTION = 0.7;

export interface EnclosureArt {
  /** SVG path data for the enclosure drawing. */
  path: string;
  /** Bounding box of the drawing in the shared 160×120 viewBox. */
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

interface Point2 {
  x: number;
  y: number;
}

interface Point3 {
  x: number;
  y: number;
  z: number;
}

interface BoundaryPoint {
  x: number;
  z: number;
  /** Outward horizontal normal of the rounded-rectangle perimeter. */
  nx: number;
  nz: number;
}

function project(point: Point3): Point2 {
  return {
    x: point.x * COS_YAW + point.z * SIN_YAW,
    y:
      point.x * SIN_PITCH * SIN_YAW -
      point.y * COS_PITCH -
      point.z * SIN_PITCH * COS_YAW,
  };
}

/** Rounded rectangle perimeter in the XZ plane with outward corner normals. */
function roundedRect(width: number, depth: number, corner: number): BoundaryPoint[] {
  const hw = width / 2;
  const hd = depth / 2;
  const r = Math.max(0, Math.min(corner, hw, hd));
  const corners = [
    { cx: hw - r, cz: -hd + r, start: -Math.PI / 2 }, // front-right
    { cx: hw - r, cz: hd - r, start: 0 }, // back-right
    { cx: -hw + r, cz: hd - r, start: Math.PI / 2 }, // back-left
    { cx: -hw + r, cz: -hd + r, start: Math.PI }, // front-left
  ];
  const points: BoundaryPoint[] = [];
  for (const c of corners) {
    for (let i = 0; i <= CORNER_STEPS; i++) {
      const angle = c.start + (Math.PI / 2) * (i / CORNER_STEPS);
      const nx = Math.cos(angle);
      const nz = Math.sin(angle);
      points.push({ x: c.cx + r * nx, z: c.cz + r * nz, nx, nz });
    }
  }
  return points;
}

function cross(o: Point2, a: Point2, b: Point2): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function convexHull(points: Point2[]): Point2[] {
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  if (sorted.length <= 2) {
    return sorted;
  }
  const lower: Point2[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Point2[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return [...lower, ...upper];
}

function projectLoop(boundary: BoundaryPoint[], y: number, scale: number, ox: number, oy: number): Point2[] {
  return boundary.map((bp) => {
    const p = project({ x: bp.x, y, z: bp.z });
    return { x: p.x * scale + ox, y: p.y * scale + oy };
  });
}

/** Visible portion of the perimeter when viewed from the 3/4 camera. */
function visibleRuns(
  boundary: BoundaryPoint[],
  y: number,
  scale: number,
  ox: number,
  oy: number,
): Point2[][] {
  const visible = boundary.map((bp) => bp.nx * SIN_YAW - bp.nz * COS_YAW > 0);
  const start = visible.findIndex((v) => !v);
  if (start < 0) {
    return [projectLoop(boundary, y, scale, ox, oy)];
  }
  const runs: Point2[][] = [];
  let current: Point2[] = [];
  for (let step = 1; step <= boundary.length; step++) {
    const index = (start + step) % boundary.length;
    if (visible[index]) {
      const bp = boundary[index];
      const p = project({ x: bp.x, y, z: bp.z });
      current.push({ x: p.x * scale + ox, y: p.y * scale + oy });
    } else if (current.length > 0) {
      runs.push(current);
      current = [];
    }
  }
  if (current.length > 0) {
    runs.push(current);
  }
  return runs.filter((run) => run.length > 1);
}

function formatNumber(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

function subpath(points: Point2[], closed: boolean): string {
  const body = points
    .map((p, index) => `${index === 0 ? "M" : "L"} ${formatNumber(p.x)} ${formatNumber(p.y)}`)
    .join("");
  return closed ? `${body}Z` : body;
}

interface RawShape {
  boundary: BoundaryPoint[];
  hull: Point2[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function rawShape(preset: PresetInfo): RawShape {
  const boundary = roundedRect(preset.w, preset.d, preset.corner);
  const top = boundary.map((bp) => project({ x: bp.x, y: preset.h, z: bp.z }));
  const bottom = boundary.map((bp) => project({ x: bp.x, y: 0, z: bp.z }));
  const hull = convexHull([...top, ...bottom]);
  const xs = hull.map((p) => p.x);
  const ys = hull.map((p) => p.y);
  return {
    boundary,
    hull,
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

/**
 * Builds true-scale blueprint art for every preset in the list. All drawings
 * share one millimetre-to-viewBox scale and are centred in the same 160×120
 * frame, so their rendered sizes can be compared directly across cards.
 */
export function buildEnclosureArt(
  presets: readonly PresetInfo[],
): Readonly<Record<string, EnclosureArt>> {
  if (presets.length === 0) {
    return {};
  }
  const shapes = new Map<string, RawShape>();
  let maxWidth = 0;
  let maxHeight = 0;
  for (const preset of presets) {
    const shape = rawShape(preset);
    shapes.set(preset.name, shape);
    maxWidth = Math.max(maxWidth, shape.maxX - shape.minX);
    maxHeight = Math.max(maxHeight, shape.maxY - shape.minY);
  }
  const scale = Math.min(
    (VIEW_WIDTH - PADDING * 2) / maxWidth,
    (VIEW_HEIGHT - PADDING * 2) / maxHeight,
  );

  const art: Record<string, EnclosureArt> = {};
  for (const preset of presets) {
    const shape = shapes.get(preset.name);
    if (!shape) {
      continue;
    }
    const ox = VIEW_WIDTH / 2 - ((shape.minX + shape.maxX) / 2) * scale;
    const oy = VIEW_HEIGHT / 2 - ((shape.minY + shape.maxY) / 2) * scale;

    const hull = shape.hull.map((p) => ({ x: p.x * scale + ox, y: p.y * scale + oy }));
    const top = projectLoop(shape.boundary, preset.h, scale, ox, oy);
    const seam = visibleRuns(shape.boundary, preset.h * SEAM_FRACTION, scale, ox, oy);

    const screwX = Math.max(2, preset.w / 2 - (preset.corner + SCREW_INSET));
    const screwZ = Math.max(2, preset.d / 2 - (preset.corner + SCREW_INSET));
    const screws: Point2[][] = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const loop: Point2[] = [];
        for (let i = 0; i < SCREW_STEPS; i++) {
          const angle = (Math.PI * 2 * i) / SCREW_STEPS;
          const p = project({
            x: sx * screwX + Math.cos(angle) * SCREW_RADIUS,
            y: preset.h,
            z: sz * screwZ + Math.sin(angle) * SCREW_RADIUS,
          });
          loop.push({ x: p.x * scale + ox, y: p.y * scale + oy });
        }
        screws.push(loop);
      }
    }

    const subpaths: string[] = [subpath(hull, true), subpath(top, true)];
    for (const run of seam) {
      subpaths.push(subpath(run, false));
    }
    for (const loop of screws) {
      subpaths.push(subpath(loop, true));
    }

    const xs = hull.map((p) => p.x);
    const ys = hull.map((p) => p.y);
    art[preset.name] = {
      path: subpaths.join(""),
      bounds: {
        minX: Math.min(...xs),
        minY: Math.min(...ys),
        maxX: Math.max(...xs),
        maxY: Math.max(...ys),
      },
    };
  }
  return art;
}
