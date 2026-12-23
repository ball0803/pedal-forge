import { pickLightGizmo, type PointProjector } from "@/components/LightGizmo";
import { sliderHalfExtents } from "@/lib/components";
import {
  effectiveLayerFlags,
  type LayerFlags,
} from "@/lib/layers";
import {
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  type Label,
  type LayerRef,
  type Light,
  type Part,
  type Project,
  type Selection,
} from "@/lib/types";
import type { MarqueeBox } from "./stageDrag";

export interface PartHit {
  id: number;
  score: number;
}

/** Top-view point in a part's rotated local frame, relative to `center`. */
export function partLocalPoint(
  part: Pick<Part, "rotation">,
  worldX: number,
  worldZ: number,
  center: { x: number; z: number },
): { lx: number; lz: number } {
  const dx = worldX - center.x;
  const dz = worldZ - center.z;
  const rotationRad = ((part.rotation ?? 0) * Math.PI) / 180;
  const cosR = Math.cos(rotationRad);
  const sinR = Math.sin(rotationRad);
  return {
    lx: dx * cosR + dz * sinR,
    lz: -dx * sinR + dz * cosR,
  };
}

/** Score a rotated-rectangle hit in local part space, or null when outside. */
export function localRectHitScore(
  part: Pick<Part, "rotation">,
  worldX: number,
  worldZ: number,
  center: { x: number; z: number },
  halfW: number,
  halfL: number,
): number | null {
  const { lx, lz } = partLocalPoint(part, worldX, worldZ, center);
  if (Math.abs(lx) > halfW || Math.abs(lz) > halfL) {
    return null;
  }
  return Math.max(Math.abs(lx) / halfW, Math.abs(lz) / halfL);
}

/** Hit score for a slider handle in top-view millimetres. */
export function sliderHitScore(
  part: Part,
  worldX: number,
  worldZ: number,
  center: { x: number; z: number },
): number | null {
  const ext = sliderHalfExtents(part) ?? { hx: 8, hz: 36 };
  return localRectHitScore(
    part,
    worldX,
    worldZ,
    center,
    ext.hx + 2,
    ext.hz + 2,
  );
}

/** Hit score for an asset image rectangle in top-view millimetres. */
export function assetHitScore(
  part: Part,
  worldX: number,
  worldZ: number,
  center: { x: number; z: number },
): number | null {
  const halfW = part.size * Math.max(0.05, part.asset_aspect ?? 1) * 0.5 + 2;
  const halfL = part.size * 0.5 + 2;
  return localRectHitScore(part, worldX, worldZ, center, halfW, halfL);
}

/** Pick the visible, unlocked part with the lowest hit score. */
export function pickPartByScore(
  project: Project,
  flags: LayerFlags,
  scorePart: (part: Part) => number | null,
): PartHit | null {
  let best: PartHit | null = null;
  for (const part of project.parts) {
    if (flags.hiddenParts.has(part.id) || flags.lockedParts.has(part.id)) {
      continue;
    }
    const score = scorePart(part);
    if (score === null) {
      continue;
    }
    if (!best || score < best.score) {
      best = { id: part.id, score };
    }
  }
  return best;
}

/** Visible, unlocked lights that can be picked on the stage. */
export function pickableLights(
  project: Project,
  flags: LayerFlags,
): Light[] {
  return (project.lights ?? []).filter(
    (light) =>
      !flags.hiddenLights.has(light.id) && !flags.lockedLights.has(light.id),
  );
}

export interface PointerLightHit {
  light: Light;
  mode: "move" | "aim";
}

/** Hit test the light gizmos at a normalized stage pointer position. */
export function pickPointerLight(
  project: Project,
  flags: LayerFlags,
  projector: PointProjector,
  u: number,
  v: number,
  selection: Selection,
): PointerLightHit | null {
  const lights = pickableLights(project, flags);
  const selectedId = selection.kind === "light" ? selection.id : null;
  const hit = pickLightGizmo(
    lights,
    projector,
    u * LOGICAL_WIDTH,
    v * LOGICAL_HEIGHT,
    selectedId,
  );
  if (!hit) {
    return null;
  }
  const light = lights.find((candidate) => candidate.id === hit.id);
  return light ? { light, mode: hit.mode } : null;
}

/** Visible, unlocked parts and labels whose projected centre lies inside a box. */
export function marqueeHitTargets(
  project: Project,
  box: MarqueeBox,
  projectPart: (part: Part) => { x: number; y: number } | null,
  projectLabel: (label: Label) => { x: number; y: number } | null,
): LayerRef[] {
  const flags = effectiveLayerFlags(project);
  const minX = Math.min(box.x0, box.x1);
  const maxX = Math.max(box.x0, box.x1);
  const minY = Math.min(box.y0, box.y1);
  const maxY = Math.max(box.y0, box.y1);
  const inside = (px: number, py: number): boolean =>
    px >= minX && px <= maxX && py >= minY && py <= maxY;
  const targets: LayerRef[] = [];
  for (const part of project.parts) {
    if (flags.hiddenParts.has(part.id) || flags.lockedParts.has(part.id)) {
      continue;
    }
    const point = projectPart(part);
    if (point && inside(point.x, point.y)) {
      targets.push({ kind: "part", id: part.id });
    }
  }
  for (const label of project.labels) {
    if (flags.hiddenLabels.has(label.id) || flags.lockedLabels.has(label.id)) {
      continue;
    }
    const point = projectLabel(label);
    if (point && inside(point.x, point.y)) {
      targets.push({ kind: "label", id: label.id });
    }
  }
  return targets;
}
