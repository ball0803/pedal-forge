import { clamp } from "./format";
import { applyLabelTextTransform } from "./labelStyle";
import {
  normalizePartRotation,
  partSelectionTopCorners,
  rotateTopLocal,
  snapPartRotation,
  type Vec2,
} from "./partTransform";
import type {
  AssetMeta,
  CameraMeta,
  Enclosure,
  Label,
  LabelMeta,
  LabelPatch,
  Part,
  TextAlign,
} from "./types";

/**
 * Shared geometry for text labels: the top-face anchor plane, selection
 * rectangle dimensions, resize rules and the projective transform that lays
 * the HTML label overlay onto the pedal's top face in the 3D preview.
 */

/** Labels sit slightly above the faceplate, matching the preview/export. */
export const LABEL_TOP_OFFSET_MM = 0.25;
/** Assets sit on the faceplate at the same plane as the Rust preview overlay. */
export const ASSET_TOP_OFFSET_MM = 0.2;
/** Blender font size multiplier / CSS font-size scale used by the preview. */
export const LABEL_FONT_SCALE = 1.38;
/** Core `updateLabel` size limits, in millimetres. */
export const LABEL_SIZE_MIN = 0.8;
export const LABEL_SIZE_MAX = 8;
/** Extra room around the glyph box so resize handles stay easy to grab. */
export const LABEL_SELECTION_PADDING_MM = 1.2;

type Vec3 = [number, number, number];

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** World height of the label plane (enclosure top face + label offset). */
export function labelTopY(enc: Pick<Enclosure, "h">): number {
  return enc.h + LABEL_TOP_OFFSET_MM;
}

/** World height of the asset plane (enclosure top face + asset offset). */
export function assetTopY(enc: Pick<Enclosure, "h">): number {
  return enc.h + ASSET_TOP_OFFSET_MM;
}

/** Nominal world font size in mm (the em box used by Blender and the preview). */
export function labelFontSizeMm(label: Pick<Label, "size">): number {
  return label.size * LABEL_FONT_SCALE;
}

function glyphAdvanceEm(char: string, condensed: boolean): number {
  if (char === " ") {
    return condensed ? 0.24 : 0.28;
  }
  if ("ilI1!|.,:;'`".includes(char)) {
    return condensed ? 0.21 : 0.28;
  }
  if ("mwMW@%&#".includes(char)) {
    return condensed ? 0.68 : 0.82;
  }
  if (char >= "A" && char <= "Z") {
    return condensed ? 0.43 : 0.57;
  }
  if (char >= "0" && char <= "9") {
    return condensed ? 0.43 : 0.55;
  }
  if (char >= "a" && char <= "z") {
    return condensed ? 0.37 : 0.5;
  }
  return condensed ? 0.38 : 0.5;
}

function isCondensedFont(font: number): boolean {
  return font === 0 || font === 1 || font === 12;
}

/** Approximate advance width of the text in em units for the chosen font. */
export function labelTextWidthEm(text: string, font: number): number {
  const condensed = isCondensedFont(font);
  let width = 0;
  for (const char of text) {
    width += glyphAdvanceEm(char, condensed);
  }
  return width;
}

export interface LabelSelectionBox {
  x0: number;
  x1: number;
  hz: number;
}

/**
 * Alignment-aware text bounds in top-view millimetres, relative to the
 * label's anchor point. Multiline text and letter spacing expand the box.
 */
export function labelSelectionBox(
  label: Pick<Label, "text" | "size" | "font" | "rotation"> & Partial<Label>,
): LabelSelectionBox {
  const em = labelFontSizeMm(label);
  const condensed = isCondensedFont(label.font);
  const text = applyLabelTextTransform(label.text, label.text_transform);
  const lines = text.split("\n");
  const spacing = label.letter_spacing ?? 0;
  const lineHeight = label.line_height ?? 1.2;
  let width = 0;
  for (const line of lines) {
    let advance = 0;
    for (const char of line) {
      advance += glyphAdvanceEm(char, condensed);
    }
    width = Math.max(width, (advance + line.length * spacing) * em);
  }
  width = Math.max(em * 0.5, width);
  const height = em * (1 + (lines.length - 1) * lineHeight);
  const align = label.text_align ?? "Center";
  let x0: number;
  let x1: number;
  if (align === "Left") {
    x0 = 0;
    x1 = width;
  } else if (align === "Right") {
    x0 = -width;
    x1 = 0;
  } else {
    x0 = -width / 2;
    x1 = width / 2;
  }
  return { x0, x1, hz: height / 2 + LABEL_SELECTION_PADDING_MM };
}

/** Oriented half extents of a label's selection rectangle in top-view mm. */
export function labelSelectionHalfExtents(
  label: Pick<Label, "text" | "size" | "font" | "rotation"> & Partial<Label>,
): { hx: number; hz: number } {
  const { x0, x1, hz } = labelSelectionBox(label);
  return { hx: Math.max(Math.abs(x0), Math.abs(x1)), hz };
}

/**
 * Four selection-rectangle corners in top-view millimetres, ordered
 * top-left, top-right, bottom-right, bottom-left before rotation.
 */
export function labelSelectionTopCorners(
  label: Pick<Label, "text" | "size" | "font" | "rotation"> & Partial<Label>,
  x: number,
  z: number,
): { x: number; z: number }[] {
  const { x0, x1, hz } = labelSelectionBox(label);
  const rotation = label.rotation ?? 0;
  const local: [number, number][] = [
    [x0, -hz],
    [x1, -hz],
    [x1, hz],
    [x0, hz],
  ];
  return local.map(([lx, lz]) => {
    const offset = rotateTopLocal(lx, lz, rotation);
    return { x: x + offset.x, z: z + offset.z };
  });
}

/** Selection corners on the label's top-face plane (world millimetres). */
export function labelSelectionWorldCorners(
  label: Pick<Label, "text" | "size" | "font" | "rotation"> & Partial<Label>,
  enc: Pick<Enclosure, "h">,
  x: number,
  z: number,
): Vec3[] {
  const y = labelTopY(enc);
  return labelSelectionTopCorners(label, x, z).map((point) => [point.x, y, point.z]);
}

/** `updateLabel` patch scaling a label's font size by `factor`. */
export function labelResizePatch(
  label: Pick<Label, "size">,
  factor: number,
): LabelPatch {
  const safe = Number.isFinite(factor) ? Math.max(0.05, factor) : 1;
  return {
    size: clamp(label.size * safe, LABEL_SIZE_MIN, LABEL_SIZE_MAX),
  };
}

/** A label snapshot and its top-view anchor at the start of a group transform. */
export interface LabelTransformMember {
  id: number;
  label: Label;
  center: Vec2;
}

/** One label patch produced by a group transform. */
export interface LabelTransformPatch {
  id: number;
  patch: LabelPatch;
}

/** Top-view anchor of a label in millimetres. */
export function labelTopCenter(label: Pick<Label, "x" | "z">): Vec2 {
  return { x: label.x, z: label.z };
}

/** Centre of the combined top-view bounds of parts and labels. */
export function selectionGroupTopCenterWithLabels(
  parts: readonly Part[],
  labels: readonly Label[],
  enclosure: Pick<Enclosure, "w">,
): Vec2 {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const part of parts) {
    for (const corner of partSelectionTopCorners(part, enclosure)) {
      minX = Math.min(minX, corner.x);
      maxX = Math.max(maxX, corner.x);
      minZ = Math.min(minZ, corner.z);
      maxZ = Math.max(maxZ, corner.z);
    }
  }
  for (const label of labels) {
    for (const corner of labelSelectionTopCorners(label, label.x, label.z)) {
      minX = Math.min(minX, corner.x);
      maxX = Math.max(maxX, corner.x);
      minZ = Math.min(minZ, corner.z);
      maxZ = Math.max(maxZ, corner.z);
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minZ)) {
    return { x: 0, z: 0 };
  }
  return { x: (minX + maxX) * 0.5, z: (minZ + maxZ) * 0.5 };
}

/** Shared rotation delta for a group, snapped from one reference rotation. */
export function groupRotationDelta(
  referenceRotation: number,
  deltaDeg: number,
  snap: boolean,
): number {
  return snap
    ? normalizePartRotation(
        snapPartRotation(referenceRotation + deltaDeg, true) - referenceRotation,
      )
    : normalizePartRotation(deltaDeg);
}

/** Uniformly scales every label around the group centre. */
export function resizeLabelsAround(
  members: readonly LabelTransformMember[],
  center: Vec2,
  factor: number,
): LabelTransformPatch[] {
  const safe = Number.isFinite(factor) ? Math.max(0.05, factor) : 1;
  return members.map((member) => {
    const newCenter = {
      x: center.x + (member.center.x - center.x) * safe,
      z: center.z + (member.center.z - center.z) * safe,
    };
    const patch: LabelPatch = { ...labelResizePatch(member.label, safe) };
    if (Math.abs(newCenter.x - member.label.x) > 1e-4) {
      patch.x = newCenter.x;
    }
    if (Math.abs(newCenter.z - member.label.z) > 1e-4) {
      patch.z = newCenter.z;
    }
    return { id: member.id, patch };
  });
}

/** Rotates every label by one shared delta around the group centre. */
export function rotateLabelsAround(
  members: readonly LabelTransformMember[],
  center: Vec2,
  appliedDelta: number,
): LabelTransformPatch[] {
  return members.map((member) => {
    const rotation = normalizePartRotation(
      (member.label.rotation ?? 0) + appliedDelta,
    );
    const offset = rotateTopLocal(
      member.center.x - center.x,
      member.center.z - center.z,
      appliedDelta,
    );
    const newCenter = { x: center.x + offset.x, z: center.z + offset.z };
    const patch: LabelPatch = { rotation };
    if (Math.abs(newCenter.x - member.label.x) > 1e-4) {
      patch.x = newCenter.x;
    }
    if (Math.abs(newCenter.z - member.label.z) > 1e-4) {
      patch.z = newCenter.z;
    }
    return { id: member.id, patch };
  });
}

/** True when a label patch would actually change the label. */
export function labelPatchChanges(
  label: Pick<Label, "x" | "z" | "size" | "rotation">,
  patch: LabelPatch,
): boolean {
  if (patch.x !== undefined && Math.abs(patch.x - label.x) > 1e-4) {
    return true;
  }
  if (patch.z !== undefined && Math.abs(patch.z - label.z) > 1e-4) {
    return true;
  }
  if (patch.size !== undefined && Math.abs(patch.size - label.size) > 1e-4) {
    return true;
  }
  if (
    patch.rotation !== undefined &&
    Math.abs(patch.rotation - (label.rotation ?? 0)) > 1e-4
  ) {
    return true;
  }
  return false;
}

/** Intersects the camera ray through a normalized preview point with a horizontal plane. */
function unprojectToTopPlane(
  cam: CameraMeta,
  u: number,
  v: number,
  planeY: number,
): { x: number; z: number } | null {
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
  if (Math.abs(dir[1]) < 1e-6) {
    return null;
  }
  const t = (planeY - origin[1]) / dir[1];
  if (t <= 0) {
    return null;
  }
  return { x: origin[0] + dir[0] * t, z: origin[2] + dir[2] * t };
}

/**
 * CSS transform for a flat overlay rectangle lying on a horizontal plane of
 * the pedal (top face at `topY`). Local axes are rotated in world space and
 * projected through the active camera, producing the same skew, foreshortening
 * and perspective convergence as geometry built into the pedal.
 */
function overlayTransformOnPlane(
  meta: Pick<LabelMeta, "rotation"> & { u?: number; v?: number },
  cam: CameraMeta | null | undefined,
  topY: number,
  frameW: number,
  frameH: number,
  align: TextAlign = "Center",
): string {
  const tx = align === "Left" ? "0%" : align === "Right" ? "-100%" : "-50%";
  const rotateFallback = `translate(${tx}, -50%) rotate(${meta.rotation}deg)`;
  if (!cam || frameW <= 0 || frameH <= 0) {
    return rotateFallback;
  }
  const anchor = unprojectToTopPlane(cam, meta.u ?? 0.5, meta.v ?? 0.5, topY);
  if (!anchor) {
    return rotateFallback;
  }
  const point: Vec3 = [anchor.x, topY, anchor.z];
  const rel = sub3(point, cam.origin);
  const cx0 = dot3(rel, cam.right);
  const cy0 = dot3(rel, cam.up);
  const cz0 = dot3(rel, cam.fwd);
  if (cz0 <= 1e-3) {
    return rotateFallback;
  }

  const radians = (meta.rotation * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  // Local text-right and text-down axes in world space (top-view clockwise
  // rotation matches CSS rotate() in the flat stage and Blender's label Z).
  const rightAxis: Vec3 = [cos, 0, sin];
  const downAxis: Vec3 = [-sin, 0, cos];
  const aR = dot3(rightAxis, cam.right);
  const aU = dot3(rightAxis, cam.up);
  const aF = dot3(rightAxis, cam.fwd);
  const bR = dot3(downAxis, cam.right);
  const bU = dot3(downAxis, cam.up);
  const bF = dot3(downAxis, cam.fwd);

  let m11: number;
  let m12: number;
  let m21: number;
  let m22: number;
  let m14 = 0;
  let m24 = 0;

  if (cam.orthographic) {
    const halfW = cam.ortho_half_w ?? 0;
    const halfH = cam.ortho_half_h ?? 0;
    if (halfW <= 1e-6 || halfH <= 1e-6) {
      return rotateFallback;
    }
    const sx = (0.5 * frameW) / halfW;
    const sy = (0.5 * frameH) / halfH;
    m11 = aR;
    m21 = bR;
    m12 = -(sy / sx) * aU;
    m22 = -(sy / sx) * bU;
  } else {
    const fx = (0.5 * frameW) / cam.tan_w;
    const fy = (0.5 * frameH) / cam.tan_h;
    if (!Number.isFinite(fx) || !Number.isFinite(fy) || fx <= 1e-6 || fy <= 1e-6) {
      return rotateFallback;
    }
    const nx = cx0 / cz0;
    const ny = cy0 / cz0;
    m11 = aR - nx * aF;
    m21 = bR - nx * bF;
    m12 = -(fy / fx) * (aU - ny * aF);
    m22 = -(fy / fx) * (bU - ny * bF);
    m14 = aF / fx;
    m24 = bF / fx;
  }

  const values = [
    // Column-major CSS matrix3d. The intervening translate(-50%, -50%)
    // centres the element on the projected anchor; the projective w terms
    // (m14/m24) give near-edge growth and far-edge compression.
    m11,
    m12,
    0,
    m14,
    m21,
    m22,
    0,
    m24,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    1,
  ];
  if (!values.every((value) => Number.isFinite(value))) {
    return rotateFallback;
  }
  const formatted = values.map((value) => Number(value.toFixed(6))).join(", ");
  return `translate(${tx}, -50%) matrix3d(${formatted})`;
}

/** CSS transform for a label overlay on the enclosure's top face. */
export function labelOverlayTransform(
  meta: Pick<LabelMeta, "rotation"> & { u?: number; v?: number },
  cam: CameraMeta | null | undefined,
  enc: Pick<Enclosure, "h">,
  frameW: number,
  frameH: number,
  align: TextAlign = "Center",
): string {
  return overlayTransformOnPlane(meta, cam, labelTopY(enc), frameW, frameH, align);
}

/** CSS transform-origin matching a label's horizontal text alignment. */
export function labelTransformOrigin(align: TextAlign = "Center"): string {
  if (align === "Left") {
    return "left center";
  }
  if (align === "Right") {
    return "right center";
  }
  return "center";
}

/** CSS transform for an asset image overlay on the enclosure's top face. */
export function assetOverlayTransform(
  meta: Pick<AssetMeta, "u" | "v" | "rotation">,
  cam: CameraMeta | null | undefined,
  enc: Pick<Enclosure, "h">,
  frameW: number,
  frameH: number,
): string {
  return overlayTransformOnPlane(meta, cam, assetTopY(enc), frameW, frameH);
}
