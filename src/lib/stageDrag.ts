import type { PointerEvent as ReactPointerEvent } from "react";
import { clamp } from "@/lib/format";
import { partCenter } from "@/lib/partGeometry";
import {
  partPatchChanges,
  partTopCenter,
  resizePartsAround,
  rotatePartsAround,
  snapPartRotation,
  type PartTransformMember,
} from "@/lib/partTransform";
import {
  groupRotationDelta,
  labelResizePatch,
  labelTopCenter,
  resizeLabelsAround,
  rotateLabelsAround,
  selectionGroupTopCenterWithLabels,
  type LabelTransformMember,
  type LabelTransformPatch,
} from "@/lib/labelTransform";
import {
  effectiveLayerFlags,
  findGroup,
  layerTargetKey,
  layerUnitRef,
  selectionFromTargets,
  selectionLeafRefs,
  toggleLayerTargetSelection,
  type LayerFlags,
} from "@/lib/layers";
import type { SnapGuide } from "@/lib/snapping";
import {
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  type Action,
  type Enclosure,
  type Label,
  type LabelPatch,
  type LayerRef,
  type Light,
  type LightPatch,
  type Part,
  type PartKind,
  type PartUpdate,
  type Project,
  type Selection,
} from "@/lib/types";
import { useAppStore } from "@/state/store";

export const WHEEL_ZOOM_STEP = 0.1;
export const VIEWPORT_MARGIN = 48;
export const MIN_FRAME_WIDTH = 160;
/** Pointer travel below this many pixels counts as a click, not a box drag. */
export const MARQUEE_CLICK_THRESHOLD_PX = 4;

export interface OrbitDragInfo {
  pointerId: number;
  startX: number;
  startY: number;
  startYaw: number;
  startPitch: number;
}

export interface MarqueeDragInfo {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  /** Start corner in logical preview coordinates. */
  startX: number;
  startY: number;
  /** Shift-held drag adds the enclosed parts to the current selection. */
  additive: boolean;
}

export interface DragMember {
  id: number;
  kind: PartKind;
  startPart: Part;
  startX: number;
  startZ: number;
  /** Centre at drag start, used by the Shift axis lock. */
  centerX: number;
  centerZ: number;
}

export interface DragLabelMember {
  id: number;
  startLabel: Label;
  startX: number;
  startZ: number;
}

/** Shared fields of a part/label move drag. */
export interface DragInfo {
  id: number;
  kind: PartKind | "Label";
  pointerId: number;
  /** Selected parts moving together; the grabbed part is always first. */
  members: DragMember[];
  /** Selected labels moving together; the grabbed label is always first. */
  labelMembers: DragLabelMember[];
  /** Pointer position in top-view millimetres when the drag began. */
  startWorld: { x: number; z: number };
  /** A click without movement collapses a multi-selection to the grabbed item. */
  collapseToIdOnClick: boolean;
}

/** Raster-stage move drag also carries 3D grab offsets for single-part moves. */
export interface RasterDragInfo
  extends Omit<DragInfo, "startWorld" | "collapseToIdOnClick"> {
  offX: number;
  offZ: number;
  /** Centre at drag start, used by the Shift axis lock. */
  origCx: number;
  origCz: number;
  startWorld?: { x: number; z: number };
  collapseToIdOnClick?: boolean;
}

export interface DragPosition {
  id: number;
  x: number;
  z: number;
}

export type PendingLabelMove = DragPosition;

export interface PendingMove {
  guides: SnapGuide[];
}

export interface LightDragInfo {
  id: number;
  mode: "move" | "aim";
  pointerId: number;
  /** Grab offset from the light centre on the drag plane (move mode). */
  offX: number;
  offZ: number;
  startX: number;
  startY: number;
  startYaw: number;
  startPitch: number;
}

export interface PendingLightPatch {
  id: number;
  patch: LightPatch;
}

export interface GroupTransformDragInfo {
  mode: "resize" | "rotate";
  pointerId: number;
  corner: number;
  members: PartTransformMember[];
  labelMembers: LabelTransformMember[];
  center: { x: number; z: number };
  startDistance: number;
  startAngle: number;
}

export interface MarqueeBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function releasePointerCapture(element: HTMLElement | null, pointerId: number): void {
  if (!element) {
    return;
  }
  try {
    if (element.hasPointerCapture(pointerId)) {
      element.releasePointerCapture(pointerId);
    }
  } catch {
    // The pointer was already released.
  }
}

/** Best-effort pointer capture; jsdom and synthetic events may not support it. */
export function capturePointer(element: HTMLElement | null, pointerId: number): void {
  if (!element) {
    return;
  }
  try {
    element.setPointerCapture(pointerId);
  } catch {
    // Pointer capture is best-effort.
  }
}

export function visibleFrameRect(frame: HTMLElement | null): DOMRect | null {
  if (!frame) {
    return null;
  }
  const rect = frame.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? rect : null;
}

export function isPointInsideRect(
  rect: DOMRect,
  clientX: number,
  clientY: number,
): boolean {
  return (
    clientX >= rect.left &&
    clientX <= rect.right &&
    clientY >= rect.top &&
    clientY <= rect.bottom
  );
}

/** Convert a client-space point into clamped normalized frame coordinates. */
export function frameStagePoint(
  rect: DOMRect,
  clientX: number,
  clientY: number,
): { u: number; v: number } {
  return {
    u: clamp((clientX - rect.left) / rect.width, 0, 1),
    v: clamp((clientY - rect.top) / rect.height, 0, 1),
  };
}

/** Convert a client-space point into unclamped normalized frame coordinates. */
export function rawFrameStagePoint(
  rect: DOMRect,
  clientX: number,
  clientY: number,
): { u: number; v: number } {
  return {
    u: (clientX - rect.left) / rect.width,
    v: (clientY - rect.top) / rect.height,
  };
}

/** Enter the active drag UI state shared by both stage flavors. */
export function beginDragUi(
  setGuides: (guides: SnapGuide[]) => void,
  setDragging: (dragging: boolean) => void,
): void {
  setGuides([]);
  setDragging(true);
}

/** Leave the active drag UI state shared by both stage flavors. */
export function endDragUi(
  setGuides: (guides: SnapGuide[]) => void,
  setDragging: (dragging: boolean) => void,
): void {
  setDragging(false);
  setGuides([]);
}

/** Client point inside the frame as normalized coordinates, or null outside it. */
export function clientPointToFrameUnit(
  frame: HTMLElement | null,
  clientX: number,
  clientY: number,
): { u: number; v: number } | null {
  const rect = visibleFrameRect(frame);
  if (!rect || !isPointInsideRect(rect, clientX, clientY)) {
    return null;
  }
  return frameStagePoint(rect, clientX, clientY);
}

/** Resize the canvas backing store to the frame and return its 2D context. */
export function prepareCanvasContext(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): CanvasRenderingContext2D | null {
  if (canvas.width !== width) {
    canvas.width = width;
  }
  if (canvas.height !== height) {
    canvas.height = height;
  }
  return canvas.getContext("2d");
}

/** Draw a raw RGBA preview frame into a canvas. */
export function drawPixelsToCanvas(
  canvas: HTMLCanvasElement | null,
  width: number,
  height: number,
  pixels: Uint8ClampedArray<ArrayBuffer>,
  fallbackWhenImageDataMissing: boolean,
): boolean {
  if (!canvas) {
    return false;
  }
  const context = prepareCanvasContext(canvas, width, height);
  if (!context) {
    return false;
  }
  const image =
    fallbackWhenImageDataMissing && typeof ImageData === "undefined"
      ? ({ data: pixels, width, height } as ImageData)
      : new ImageData(pixels, width, height);
  context.putImageData(image, 0, 0);
  return true;
}

/** Cancel a pending animation frame tracked by a ref. */
export function cancelPendingFrame(rafRef: { current: number | null }): void {
  if (rafRef.current !== null) {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }
}

/** Schedule work on the next animation frame unless one is already pending. */
export function queueAnimationFrame(
  rafRef: { current: number | null },
  work: () => void,
): void {
  if (rafRef.current !== null) {
    return;
  }
  rafRef.current = window.requestAnimationFrame(() => {
    rafRef.current = null;
    work();
  });
}

/** Schedule the latest pending move payload and apply it while the drag lives. */
export function queueMoveFrame<TMove, TActive>(
  rafRef: { current: number | null },
  pendingRef: { current: TMove | null },
  activeRef: { current: TActive | null },
  apply: (move: TMove, active: TActive) => void,
): void {
  queueAnimationFrame(rafRef, () => {
    const move = pendingRef.current;
    const active = activeRef.current;
    pendingRef.current = null;
    if (!move || !active) {
      return;
    }
    apply(move, active);
  });
}

export function findEditablePart(project: Project, id: number): Part | null {
  const part = project.parts.find((candidate) => candidate.id === id);
  if (!part) {
    return null;
  }
  const flags = effectiveLayerFlags(project);
  if (flags.hiddenParts.has(id) || flags.lockedParts.has(id)) {
    return null;
  }
  return part;
}

export function findEditableLabel(project: Project, id: number): Label | null {
  const label = project.labels.find((candidate) => candidate.id === id);
  if (!label) {
    return null;
  }
  const flags = effectiveLayerFlags(project);
  if (flags.hiddenLabels.has(id) || flags.lockedLabels.has(id)) {
    return null;
  }
  return label;
}

export interface FrameTarget {
  frame: HTMLElement;
  project: Project;
  rect: DOMRect;
}

/** Return a drag state object only when it owns the current pointer id. */
export function activePointerDrag<T extends { pointerId: number }>(
  drag: T | null,
  event: { pointerId: number },
): T | null {
  return drag && drag.pointerId === event.pointerId ? drag : null;
}

export interface StagePointerDownContext extends FrameTarget {
  u: number;
  v: number;
  flags: LayerFlags;
}

/** Resolve the frame, project, pointer point and layer flags for pointer-down. */
export function beginStagePointerDown(
  frame: HTMLElement | null,
  event: ReactPointerEvent<Element>,
): StagePointerDownContext | null {
  const target = currentFrameTarget(frame);
  if (!target) {
    return null;
  }
  const { u, v } = frameStagePoint(target.rect, event.clientX, event.clientY);
  return {
    ...target,
    u,
    v,
    flags: effectiveLayerFlags(target.project),
  };
}

/** Resolve the live frame element, project and non-empty client rect. */
export function currentFrameTarget(frame: HTMLElement | null): FrameTarget | null {
  const project = useAppStore.getState().project;
  if (!frame || !project) {
    return null;
  }
  const rect = visibleFrameRect(frame);
  if (!rect) {
    return null;
  }
  return { frame, project, rect };
}

export interface PartFrameTarget extends FrameTarget {
  part: Part;
}

export function currentPartTarget(
  frame: HTMLElement | null,
  id: number,
): PartFrameTarget | null {
  const target = currentFrameTarget(frame);
  if (!target) {
    return null;
  }
  const part = findEditablePart(target.project, id);
  if (!part) {
    return null;
  }
  return { ...target, part };
}

export interface LabelFrameTarget extends FrameTarget {
  label: Label;
}

export function currentLabelTarget(
  frame: HTMLElement | null,
  id: number,
): LabelFrameTarget | null {
  const target = currentFrameTarget(frame);
  if (!target) {
    return null;
  }
  const label = findEditableLabel(target.project, id);
  if (!label) {
    return null;
  }
  return { ...target, label };
}

/** Visible, unlocked parts and labels selected by the current selection. */
export function collectSelectedPartsAndLabels(
  project: Project,
  selection: Selection,
): { parts: Part[]; labels: Label[] } {
  const flags = effectiveLayerFlags(project);
  const parts: Part[] = [];
  const labels: Label[] = [];
  for (const ref of selectionLeafRefs(project, selection)) {
    if (ref.kind === "part") {
      const part = project.parts.find((candidate) => candidate.id === ref.id);
      if (
        !part ||
        flags.hiddenParts.has(ref.id) ||
        flags.lockedParts.has(ref.id)
      ) {
        continue;
      }
      parts.push(part);
    } else if (ref.kind === "label") {
      const label = project.labels.find((candidate) => candidate.id === ref.id);
      if (
        !label ||
        flags.hiddenLabels.has(ref.id) ||
        flags.lockedLabels.has(ref.id)
      ) {
        continue;
      }
      labels.push(label);
    }
  }
  return { parts, labels };
}

export function buildTransformMembers(
  parts: readonly Part[],
  labels: readonly Label[],
  enclosure: Pick<Enclosure, "w" | "d">,
): { members: PartTransformMember[]; labelMembers: LabelTransformMember[] } {
  const members: PartTransformMember[] = parts.map((part) => ({
    id: part.id,
    part,
    center: partTopCenter(part, enclosure),
  }));
  const labelMembers: LabelTransformMember[] = labels.map((label) => ({
    id: label.id,
    label,
    center: labelTopCenter(label),
  }));
  return { members, labelMembers };
}

export interface GroupTransformSelection {
  parts: Part[];
  labels: Label[];
  members: PartTransformMember[];
  labelMembers: LabelTransformMember[];
  center: { x: number; z: number };
}

/** Resolve the selected parts/labels and their initial group-transform snapshot. */
export function resolveGroupTransformSelection(
  project: Project,
  selection: Selection,
): GroupTransformSelection | null {
  const { parts, labels } = collectSelectedPartsAndLabels(project, selection);
  if (parts.length + labels.length < 1) {
    return null;
  }
  const enc = project.enclosure;
  const { members, labelMembers } = buildTransformMembers(parts, labels, enc);
  const center = selectionGroupTopCenterWithLabels(parts, labels, enc);
  return { parts, labels, members, labelMembers, center };
}

export type TransformMode = "resize" | "rotate";
export type TransformStartHandler = (
  event: ReactPointerEvent<Element>,
  mode: TransformMode,
  corner?: number,
) => void;
export type PartLabelTransformStartHandler = (
  event: ReactPointerEvent<Element>,
  id: number,
  mode: TransformMode,
  corner?: number,
) => void;

export interface GroupTransformStart {
  target: FrameTarget;
  selection: GroupTransformSelection;
}

/** Resolve the current frame target and selected group-transform items. */
export function currentGroupTransformSelection(
  frame: HTMLElement | null,
): GroupTransformStart | null {
  const target = currentFrameTarget(frame);
  if (!target) {
    return null;
  }
  const selection = resolveGroupTransformSelection(
    target.project,
    useAppStore.getState().selection,
  );
  return selection ? { target, selection } : null;
}

/** Distance and angle from a centre to the pointer at drag start. */
export function pointerDragMetrics(
  da: number,
  db: number,
): { startDistance: number; startAngle: number } {
  return {
    startDistance: Math.max(Math.hypot(da, db), 1e-3),
    startAngle: Math.atan2(db, da),
  };
}

export function createTransformDragInfo(
  event: ReactPointerEvent<Element>,
  mode: "resize" | "rotate",
  corner: number,
  members: PartTransformMember[],
  labelMembers: LabelTransformMember[],
  center: { x: number; z: number },
  point: { x: number; z: number },
): GroupTransformDragInfo {
  return {
    mode,
    pointerId: event.pointerId,
    corner,
    members,
    labelMembers,
    center,
    ...pointerDragMetrics(point.x - center.x, point.z - center.z),
  };
}

export function createGroupTransformDragInfo(
  event: ReactPointerEvent<Element>,
  mode: "resize" | "rotate",
  corner: number,
  selection: GroupTransformSelection,
  center: { x: number; z: number },
  point: { x: number; z: number },
): GroupTransformDragInfo {
  return createTransformDragInfo(
    event,
    mode,
    corner,
    selection.members,
    selection.labelMembers,
    center,
    point,
  );
}

export interface LabelTransformDragInfo {
  id: number;
  mode: "resize" | "rotate";
  pointerId: number;
  corner: number;
  startLabel: Label;
  startCenter: { x: number; z: number };
  startDistance: number;
  startAngle: number;
}

export function createLabelTransformDragStart(
  event: ReactPointerEvent<Element>,
  id: number,
  mode: "resize" | "rotate",
  corner: number,
  label: Label,
  da: number,
  db: number,
): LabelTransformDragInfo {
  return {
    id,
    mode,
    pointerId: event.pointerId,
    corner,
    startLabel: label,
    startCenter: { x: label.x, z: label.z },
    ...pointerDragMetrics(da, db),
  };
}

/** Create a stage transform handler that resolves a label target and starts. */
export function createBeginLabelTransformHandler(
  frameRef: { current: HTMLElement | null },
  dragRef: { current: LabelTransformDragInfo | null },
  resolveWorld: (
    project: Project,
    label: Label,
    u: number,
    v: number,
  ) => { x: number; z: number } | null,
  preventDefault: boolean,
  onStarted: () => void,
): PartLabelTransformStartHandler {
  return (event, id, mode, corner = 0) => {
    if (
      !beginLabelTransformFromFrame(
        event,
        id,
        mode,
        corner,
        frameRef.current,
        resolveWorld,
        preventDefault,
        dragRef,
      )
    ) {
      return;
    }
    onStarted();
  };
}

export interface MoveDragResolution {
  primaryId: number;
  partGroupSelected: boolean;
  isGroup: boolean;
  parts: Part[];
  labels: Label[];
  members: DragMember[];
  labelMembers: DragLabelMember[];
}

/**
 * Resolve the movable parts/labels for a pointer drag, keeping multi-item
 * selections together while a plain drag only grabs the clicked item.
 */
export function resolveMoveDragMembers(
  project: Project,
  selection: Selection,
  primary: { kind: "part"; part: Part } | { kind: "label"; label: Label },
  allowMulti: boolean,
): MoveDragResolution {
  const flags = effectiveLayerFlags(project);
  const selectedRefs = selectionLeafRefs(project, selection);
  const primaryId = primary.kind === "part" ? primary.part.id : primary.label.id;
  const partGroupSelected =
    selection.kind === "group" &&
    findGroup(project.layers, selection.id)?.group_type === "part";
  const inMulti =
    allowMulti &&
    (selectedRefs.length > 1 || partGroupSelected) &&
    selectedRefs.some(
      (ref) => ref.kind === primary.kind && ref.id === primaryId,
    );

  const parts: Part[] = [];
  const labels: Label[] = [];
  if (!inMulti) {
    if (primary.kind === "part") {
      parts.push(primary.part);
    } else {
      labels.push(primary.label);
    }
  } else {
    if (primary.kind === "part") {
      parts.push(primary.part);
    } else {
      labels.push(primary.label);
    }
    for (const ref of selectedRefs) {
      if (ref.kind === "part") {
        if (
          flags.hiddenParts.has(ref.id) ||
          flags.lockedParts.has(ref.id) ||
          parts.some((part) => part.id === ref.id)
        ) {
          continue;
        }
        const candidate = project.parts.find((part) => part.id === ref.id);
        if (candidate) {
          parts.push(candidate);
        }
      } else if (ref.kind === "label") {
        if (
          flags.hiddenLabels.has(ref.id) ||
          flags.lockedLabels.has(ref.id) ||
          labels.some((label) => label.id === ref.id)
        ) {
          continue;
        }
        const candidate = project.labels.find((label) => label.id === ref.id);
        if (candidate) {
          labels.push(candidate);
        }
      }
    }
  }

  const isGroup = partGroupSelected || parts.length + labels.length > 1;
  const members: DragMember[] = parts.map((part) => {
    const center = partCenter(part, project.enclosure);
    return {
      id: part.id,
      kind: part.kind,
      startPart: part,
      startX: center.x,
      startZ: center.z,
      centerX: center.x,
      centerZ: center.z,
    };
  });
  const labelMembers: DragLabelMember[] = labels.map((label) => ({
    id: label.id,
    startLabel: label,
    startX: label.x,
    startZ: label.z,
  }));

  return {
    primaryId,
    partGroupSelected,
    isGroup,
    parts,
    labels,
    members,
    labelMembers,
  };
}

export function selectMovePrimary(
  primary: { kind: "part"; part: Part } | { kind: "label"; label: Label },
  isGroup: boolean,
): void {
  if (isGroup) {
    return;
  }
  const selection: Selection =
    primary.kind === "part"
      ? { kind: "part", id: primary.part.id }
      : { kind: "label", id: primary.label.id };
  useAppStore.getState().select(selection);
}

/** Resolve move-drag membership and update the selection for a plain grab. */
export function prepareMoveDrag(
  current: Project,
  selection: Selection,
  primary: { kind: "part"; part: Part } | { kind: "label"; label: Label },
  allowMulti: boolean,
): MoveDragResolution {
  const resolved = resolveMoveDragMembers(
    current,
    selection,
    primary,
    allowMulti,
  );
  selectMovePrimary(primary, resolved.isGroup);
  return resolved;
}

type MoveDragPrimary =
  | { kind: "part"; part: Part }
  | { kind: "label"; label: Label };

/** Fields shared by both stage flavors' move-drag state. */
export function baseMoveDragFields(
  primary: MoveDragPrimary,
  pointerId: number,
  resolved: MoveDragResolution,
): Pick<
  DragInfo,
  | "id"
  | "kind"
  | "pointerId"
  | "members"
  | "labelMembers"
  | "collapseToIdOnClick"
> {
  return {
    id: resolved.primaryId,
    kind: primary.kind === "part" ? primary.part.kind : "Label",
    pointerId,
    members: resolved.members,
    labelMembers: resolved.labelMembers,
    collapseToIdOnClick: resolved.isGroup && !resolved.partGroupSelected,
  };
}

/** Keep only visible, unlocked part updates that actually change the part. */
export function filterApplicablePartUpdates(
  project: Project,
  updates: readonly PartUpdate[],
): PartUpdate[] {
  const flags = effectiveLayerFlags(project);
  const applicable: PartUpdate[] = [];
  for (const update of updates) {
    const part = project.parts.find((candidate) => candidate.id === update.id);
    if (
      !part ||
      flags.hiddenParts.has(update.id) ||
      flags.lockedParts.has(update.id) ||
      !partPatchChanges(part, update.patch)
    ) {
      continue;
    }
    applicable.push(update);
  }
  return applicable;
}

export function buildPartUpdatesAction(
  updates: readonly PartUpdate[],
): Action | null {
  if (updates.length === 0) {
    return null;
  }
  if (updates.length === 1) {
    return { type: "updatePart", id: updates[0].id, patch: updates[0].patch };
  }
  return { type: "updateParts", updates: [...updates] };
}

export function togglePartStateUpdates(
  project: Project,
  ids: readonly number[],
): PartUpdate[] | null {
  const primary = project.parts.find((candidate) => candidate.id === ids[0]);
  if (!primary) {
    return null;
  }
  const on = !primary.on;
  return ids.map((id) => ({ id, patch: { on } }));
}

export function partValueUpdates(
  ids: readonly number[],
  value: number,
): PartUpdate[] {
  const clamped = clamp(value, 0, 1);
  return ids.map((id) => ({ id, patch: { value: clamped } }));
}

export function samePartIds(
  a: readonly number[],
  b: readonly number[],
): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

/** Resolve an element data attribute holding a numeric item id. */
export function eventTargetId(
  event: { target: EventTarget | null },
  selector: string,
  attribute: string,
): number | null {
  const target =
    event.target instanceof Element ? event.target.closest(selector) : null;
  if (!target) {
    return null;
  }
  const raw = target.getAttribute(attribute);
  const id = raw === null ? Number.NaN : Number(raw);
  return Number.isFinite(id) ? id : null;
}

/** Resolve the visible, unlocked label span under the pointer, if any. */
export function resolvePointerLabelTarget(
  event: { target: EventTarget | null },
  project: Project,
  flags: LayerFlags,
): Label | null {
  const labelId = eventTargetId(event, "[data-label-id]", "data-label-id");
  if (labelId === null) {
    return null;
  }
  const label = project.labels.find((candidate) => candidate.id === labelId);
  if (
    !label ||
    flags.hiddenLabels.has(label.id) ||
    flags.lockedLabels.has(label.id)
  ) {
    return null;
  }
  return label;
}

export type PointerLabelDrag =
  | { label: Label }
  | "stop"
  | null;

/**
 * Resolve a pointer label hit and apply its selection modifiers. Returns
 * `"stop"` when Ctrl/Cmd-click toggled membership and no drag should start.
 */
export function beginPointerLabelDrag(
  event: ReactPointerEvent<Element>,
  frame: HTMLElement,
  project: Project,
  flags: LayerFlags,
): PointerLabelDrag {
  const label = resolvePointerLabelTarget(event, project, flags);
  if (!label) {
    return null;
  }
  if (!primeLabelTargetDrag(event, frame, project, label.id)) {
    return "stop";
  }
  return { label };
}

/**
 * Start a label pointer drag, or report true when a label/selection was
 * touched and the pointer-down handler should stop.
 */
export function startLabelPointerDrag(
  event: ReactPointerEvent<Element>,
  frame: HTMLElement,
  project: Project,
  flags: LayerFlags,
  moveLabel: (label: Label) => void,
): boolean {
  const labelDrag = beginPointerLabelDrag(event, frame, project, flags);
  if (labelDrag === "stop") {
    return true;
  }
  if (!labelDrag) {
    return false;
  }
  moveLabel(labelDrag.label);
  return true;
}

/**
 * Apply the shared click modifiers for a label/part target and capture the
 * pointer. Returns false when Ctrl/Cmd-click toggled membership and no drag
 * should start.
 */
export function primeLayerTargetDrag(
  event: ReactPointerEvent<Element>,
  frame: HTMLElement,
  project: Project,
  target: { kind: "part" | "label"; id: number },
): boolean {
  event.preventDefault();
  const store = useAppStore.getState();
  const unitRef = layerUnitRef(project.layers, target, event.altKey);
  if (event.ctrlKey || event.metaKey) {
    store.select(toggleLayerTargetSelection(store.selection, unitRef));
    return false;
  }
  capturePointer(frame, event.pointerId);
  if (unitRef.kind === "group" || event.altKey) {
    store.select(unitRef);
  }
  return true;
}

export function primePartTargetDrag(
  event: ReactPointerEvent<Element>,
  frame: HTMLElement,
  project: Project,
  partId: number,
): boolean {
  return primeLayerTargetDrag(event, frame, project, {
    kind: "part",
    id: partId,
  });
}

export function primeLabelTargetDrag(
  event: ReactPointerEvent<Element>,
  frame: HTMLElement,
  project: Project,
  labelId: number,
): boolean {
  return primeLayerTargetDrag(event, frame, project, {
    kind: "label",
    id: labelId,
  });
}

export function createLightDragInfo(
  light: Pick<Light, "id" | "yaw" | "pitch">,
  mode: "move" | "aim",
  pointerId: number,
  startX: number,
  startY: number,
  offX: number,
  offZ: number,
): LightDragInfo {
  return {
    id: light.id,
    mode,
    pointerId,
    offX,
    offZ,
    startX,
    startY,
    startYaw: light.yaw,
    startPitch: light.pitch,
  };
}

/** Select a light and begin its drag gesture. */
export function startLightDrag(
  event: ReactPointerEvent<Element>,
  frame: HTMLElement,
  light: Light,
  mode: "move" | "aim",
  offX: number,
  offZ: number,
): LightDragInfo {
  event.preventDefault();
  capturePointer(frame, event.pointerId);
  const store = useAppStore.getState();
  store.select({ kind: "light", id: light.id });
  store.beginGesture();
  return createLightDragInfo(
    light,
    mode,
    event.pointerId,
    event.clientX,
    event.clientY,
    offX,
    offZ,
  );
}

/** Begin a light drag and enter the active drag UI state. */
export function startLightDragUi(
  event: ReactPointerEvent<Element>,
  frame: HTMLElement,
  lightDragRef: { current: LightDragInfo | null },
  light: Light,
  mode: "move" | "aim",
  offX: number,
  offZ: number,
  setGuides: (guides: SnapGuide[]) => void,
  setDragging: (dragging: boolean) => void,
): void {
  lightDragRef.current = startLightDrag(
    event,
    frame,
    light,
    mode,
    offX,
    offZ,
  );
  beginDragUi(setGuides, setDragging);
}

/** Capture, select and remember the starting snapshot for a label transform. */
export function beginLabelTransformDrag(
  event: ReactPointerEvent<Element>,
  frame: HTMLElement,
  id: number,
  mode: "resize" | "rotate",
  corner: number,
  label: Label,
  world: { x: number; z: number },
): LabelTransformDragInfo {
  capturePointer(frame, event.pointerId);
  useAppStore.getState().select({ kind: "label", id });
  return createLabelTransformDragStart(
    event,
    id,
    mode,
    corner,
    label,
    world.x - label.x,
    world.z - label.z,
  );
}

/** Resolve a label transform pointer target and start the transform drag. */
export function beginLabelTransformFromFrame(
  event: ReactPointerEvent<Element>,
  id: number,
  mode: "resize" | "rotate",
  corner: number,
  frame: HTMLElement | null,
  resolveWorld: (
    project: Project,
    label: Label,
    u: number,
    v: number,
  ) => { x: number; z: number } | null,
  preventDefault: boolean,
  dragRef: { current: LabelTransformDragInfo | null },
): boolean {
  const target = currentLabelTarget(frame, id);
  if (!target) {
    return false;
  }
  const { frame: frameEl, project: current, rect, label } = target;
  const { u, v } = frameStagePoint(rect, event.clientX, event.clientY);
  const world = resolveWorld(current, label, u, v);
  if (!world) {
    return false;
  }
  if (preventDefault) {
    event.preventDefault();
  }
  dragRef.current = beginLabelTransformDrag(
    event,
    frameEl,
    id,
    mode,
    corner,
    label,
    world,
  );
  return true;
}

/** Compute the next light patch for a pointer move. */
export function resolveLightDragPatch(
  project: Project,
  lightDrag: LightDragInfo,
  clientX: number,
  clientY: number,
  movePatch: (light: Light, drag: LightDragInfo) => LightPatch | null,
): LightPatch | null {
  const light = (project.lights ?? []).find(
    (candidate) => candidate.id === lightDrag.id,
  );
  if (!light) {
    return null;
  }
  if (lightDrag.mode === "aim") {
    return lightAimPatch(lightDrag, clientX, clientY);
  }
  return movePatch(light, lightDrag);
}

/** Queue an optimistic light patch on the next animation frame. */
export function queueLightDragPatch(
  pendingLightRef: { current: PendingLightPatch | null },
  rafRef: { current: number | null },
  id: number,
  patch: LightPatch,
  activeLightRef?: { current: LightDragInfo | null },
): void {
  pendingLightRef.current = { id, patch };
  queueAnimationFrame(rafRef, () => {
    const pending = pendingLightRef.current;
    pendingLightRef.current = null;
    if (!pending || (activeLightRef && !activeLightRef.current)) {
      return;
    }
    void useAppStore
      .getState()
      .gestureAction({ type: "updateLight", id: pending.id, patch: pending.patch });
  });
}

/** Commit the last pending light patch and close its gesture. */
export function flushPendingLightGesture(
  pendingLight: PendingLightPatch | null,
): void {
  if (pendingLight) {
    void useAppStore
      .getState()
      .gestureAction({
        type: "updateLight",
        id: pendingLight.id,
        patch: pendingLight.patch,
      });
  }
  void useAppStore.getState().endGesture();
}

/**
 * Handle marquee or light overlay pointer movement. Returns `"none"` when no
 * overlay drag owns the pointer, `"stop"` when the projection produced no
 * patch, and `"handled"` after updating the overlay state.
 */
export function handleStageOverlayPointerMove(
  event: ReactPointerEvent<Element>,
  project: Project,
  rect: DOMRect,
  marqueeDragRef: { current: MarqueeDragInfo | null },
  setMarquee: (box: MarqueeBox | null) => void,
  lightDragRef: { current: LightDragInfo | null },
  pendingLightRef: { current: PendingLightPatch | null },
  rafRef: { current: number | null },
  movePatch: (light: Light, drag: LightDragInfo) => LightPatch | null,
  activeLightRef?: { current: LightDragInfo | null },
): boolean {
  if (updateMarqueeDrag(event, marqueeDragRef, rect, setMarquee)) {
    return true;
  }
  const lightDrag = activePointerDrag(lightDragRef.current, event);
  if (!lightDrag) {
    return false;
  }
  const patch = resolveLightDragPatch(
    project,
    lightDrag,
    event.clientX,
    event.clientY,
    movePatch,
  );
  if (!patch) {
    return true;
  }
  queueLightDragPatch(
    pendingLightRef,
    rafRef,
    lightDrag.id,
    patch,
    activeLightRef,
  );
  return true;
}

export function lightAimPatch(
  drag: Pick<
    LightDragInfo,
    "startX" | "startY" | "startYaw" | "startPitch"
  >,
  clientX: number,
  clientY: number,
): LightPatch {
  const dx = clientX - drag.startX;
  const dy = clientY - drag.startY;
  const yaw =
    Math.round(clamp(drag.startYaw + dx * 0.5, -360, 360) * 10) / 10;
  const pitch =
    Math.round(clamp(drag.startPitch + dy * 0.5, -89, 89) * 10) / 10;
  return { yaw, pitch };
}

export function lightMovePatch(
  drag: Pick<LightDragInfo, "offX" | "offZ">,
  worldX: number,
  worldZ: number,
): LightPatch {
  const x = Math.round(clamp(worldX - drag.offX, -500, 500) * 10) / 10;
  const z = Math.round(clamp(worldZ - drag.offZ, -500, 500) * 10) / 10;
  return { x, z };
}

export function createMarqueeDragInfo(
  pointerId: number,
  clientX: number,
  clientY: number,
  startX: number,
  startY: number,
  additive: boolean,
): MarqueeDragInfo {
  return {
    pointerId,
    startClientX: clientX,
    startClientY: clientY,
    startX,
    startY,
    additive,
  };
}

/** Start a background box-selection drag from the current pointer position. */
export function beginMarqueeDrag(
  event: ReactPointerEvent<Element>,
  frame: HTMLElement,
  u: number,
  v: number,
): { drag: MarqueeDragInfo; box: MarqueeBox } {
  event.preventDefault();
  capturePointer(frame, event.pointerId);
  const startX = u * LOGICAL_WIDTH;
  const startY = v * LOGICAL_HEIGHT;
  return {
    drag: createMarqueeDragInfo(
      event.pointerId,
      event.clientX,
      event.clientY,
      startX,
      startY,
      event.shiftKey,
    ),
    box: { x0: startX, y0: startY, x1: startX, y1: startY },
  };
}

/** Begin a marquee drag and store its state through the component callbacks. */
export function startMarqueeDrag(
  event: ReactPointerEvent<Element>,
  frame: HTMLElement,
  u: number,
  v: number,
  marqueeDragRef: { current: MarqueeDragInfo | null },
  setMarquee: (box: MarqueeBox | null) => void,
): void {
  const next = beginMarqueeDrag(event, frame, u, v);
  marqueeDragRef.current = next.drag;
  setMarquee(next.box);
}

export function marqueeBoxFromDrag(
  drag: Pick<MarqueeDragInfo, "startX" | "startY">,
  u: number,
  v: number,
): MarqueeBox {
  return {
    x0: drag.startX,
    y0: drag.startY,
    x1: u * LOGICAL_WIDTH,
    y1: v * LOGICAL_HEIGHT,
  };
}

/** Update the marquee preview box for an active marquee pointer move. */
export function updateMarqueeDrag(
  event: ReactPointerEvent<Element>,
  marqueeDragRef: { current: MarqueeDragInfo | null },
  rect: DOMRect,
  setMarquee: (box: MarqueeBox | null) => void,
): boolean {
  const marqueeDrag = marqueeDragRef.current;
  if (!marqueeDrag || marqueeDrag.pointerId !== event.pointerId) {
    return false;
  }
  const { u, v } = frameStagePoint(rect, event.clientX, event.clientY);
  setMarquee(marqueeBoxFromDrag(marqueeDrag, u, v));
  return true;
}

export function marqueeDragMoved(
  drag: Pick<MarqueeDragInfo, "startClientX" | "startClientY">,
  clientX: number,
  clientY: number,
): boolean {
  return (
    Math.hypot(clientX - drag.startClientX, clientY - drag.startClientY) >=
    MARQUEE_CLICK_THRESHOLD_PX
  );
}

/**
 * Finish a marquee drag: a click clears the selection, a drag selects items in
 * the box (additively when Shift was held).
 */
export function completeMarqueeSelection(
  project: Project,
  drag: MarqueeDragInfo,
  clientX: number,
  clientY: number,
  rect: DOMRect,
  hitsForBox: (box: MarqueeBox) => LayerRef[],
): void {
  const store = useAppStore.getState();
  if (!marqueeDragMoved(drag, clientX, clientY)) {
    if (!drag.additive) {
      store.select({ kind: "enclosure" });
    }
    return;
  }
  const { u, v } = frameStagePoint(rect, clientX, clientY);
  const box = marqueeBoxFromDrag(drag, u, v);
  const hits = hitsForBox(box);
  if (drag.additive) {
    const merged: LayerRef[] = [];
    for (const target of selectionLeafRefs(project, store.selection)) {
      if (target.kind === "part" || target.kind === "label") {
        merged.push(target);
      }
    }
    const seen = new Set(merged.map(layerTargetKey));
    for (const target of hits) {
      const key = layerTargetKey(target);
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(target);
      }
    }
    if (merged.length > 0) {
      store.select(selectionFromTargets(merged));
    }
  } else {
    store.select(selectionFromTargets(hits));
  }
}

/** Selection target represented by a move-drag's primary item. */
export function draggedTargetSelection(
  drag: Pick<DragInfo, "kind" | "id">,
): Selection {
  return drag.kind === "Label"
    ? { kind: "label", id: drag.id }
    : { kind: "part", id: drag.id };
}

/** Handle a pointer-end event for an active marquee drag. */
export function finishMarqueeDrag(
  event: ReactPointerEvent<Element>,
  marqueeDragRef: { current: MarqueeDragInfo | null },
  frameRef: { current: HTMLElement | null },
  setMarquee: (box: MarqueeBox | null) => void,
  hitsForBox: (project: Project, box: MarqueeBox) => LayerRef[],
): boolean {
  const marqueeDrag = marqueeDragRef.current;
  if (!marqueeDrag || marqueeDrag.pointerId !== event.pointerId) {
    return false;
  }
  marqueeDragRef.current = null;
  setMarquee(null);
  releasePointerCapture(frameRef.current, event.pointerId);
  const current = useAppStore.getState().project;
  const rect = visibleFrameRect(frameRef.current);
  if (current && rect) {
    completeMarqueeSelection(
      current,
      marqueeDrag,
      event.clientX,
      event.clientY,
      rect,
      (box) => hitsForBox(current, box),
    );
  }
  return true;
}

/** Whether snapping is currently enabled for a pointer event. */
export function snapEnabledForEvent(event: { altKey: boolean }): boolean {
  return useAppStore.getState().snapEnabled && !event.altKey;
}

/** Normalize an angular delta to [-180, 180) degrees. */
export function rotationDeltaDeg(angle: number, startAngle: number): number {
  const deltaDeg = ((angle - startAngle) * 180) / Math.PI;
  return ((((deltaDeg + 180) % 360) + 360) % 360) - 180;
}

/** Handle an active label transform pointer move. */
export function handleLabelTransformPointerMove(
  event: ReactPointerEvent<Element>,
  dragRef: { current: LabelTransformDragInfo | null },
  resolvePoint: () => { x: number; z: number } | null,
  snap: boolean,
  onPatch: (drag: LabelTransformDragInfo, patch: LabelPatch) => void,
): boolean {
  const drag = activePointerDrag(dragRef.current, event);
  if (!drag) {
    return false;
  }
  const point = resolvePoint();
  if (!point) {
    return true;
  }
  onPatch(drag, labelTransformPatchForPoint(drag, point, snap));
  return true;
}

/** Handle an active group transform pointer move. */
export function handleGroupTransformPointerMove(
  event: ReactPointerEvent<Element>,
  dragRef: { current: GroupTransformDragInfo | null },
  resolvePoint: () => { x: number; z: number } | null,
  snap: boolean,
  enclosure: Pick<Enclosure, "w" | "d">,
  onUpdates: (
    updates: PartUpdate[],
    labelUpdates: LabelTransformPatch[],
  ) => void,
): boolean {
  const drag = activePointerDrag(dragRef.current, event);
  if (!drag) {
    return false;
  }
  const point = resolvePoint();
  if (!point) {
    return true;
  }
  const { partUpdates, labelUpdates } = groupTransformPatches(
    drag,
    point,
    snap,
    enclosure,
  );
  onUpdates(partUpdates, labelUpdates);
  return true;
}

export interface StagePointerMoveOptions {
  event: ReactPointerEvent<Element>;
  project: Project;
  rect: DOMRect;
  labelDragRef: { current: LabelTransformDragInfo | null };
  groupDragRef: { current: GroupTransformDragInfo | null };
  snap: boolean;
  resolveLabelPoint: () => { x: number; z: number } | null;
  resolveGroupPoint: () => { x: number; z: number } | null;
  onLabelPatch: (drag: LabelTransformDragInfo, patch: LabelPatch) => void;
  onBetweenLabelAndGroup?: () => boolean;
  onGroupUpdates: (
    updates: PartUpdate[],
    labelUpdates: LabelTransformPatch[],
  ) => void;
  enclosure: Pick<Enclosure, "w" | "d">;
  marqueeDragRef: { current: MarqueeDragInfo | null };
  setMarquee: (box: MarqueeBox | null) => void;
  lightDragRef: { current: LightDragInfo | null };
  pendingLightRef: { current: PendingLightPatch | null };
  rafRef: { current: number | null };
  lightMovePatch: (light: Light, drag: LightDragInfo) => LightPatch | null;
  activeLightRef?: { current: LightDragInfo | null };
}

/** Process label, group-transform, marquee and light pointer movement. */
export function handleStagePointerMove(options: StagePointerMoveOptions): boolean {
  if (
    handleLabelTransformPointerMove(
      options.event,
      options.labelDragRef,
      options.resolveLabelPoint,
      options.snap,
      options.onLabelPatch,
    )
  ) {
    return true;
  }
  if (options.onBetweenLabelAndGroup?.()) {
    return true;
  }
  if (
    handleGroupTransformPointerMove(
      options.event,
      options.groupDragRef,
      options.resolveGroupPoint,
      options.snap,
      options.enclosure,
      options.onGroupUpdates,
    )
  ) {
    return true;
  }
  return handleStageOverlayPointerMove(
    options.event,
    options.project,
    options.rect,
    options.marqueeDragRef,
    options.setMarquee,
    options.lightDragRef,
    options.pendingLightRef,
    options.rafRef,
    options.lightMovePatch,
    options.activeLightRef,
  );
}

export function labelTransformPatchForPoint(
  drag: {
    mode: "resize" | "rotate";
    startLabel: Label;
    startCenter: { x: number; z: number };
    startDistance: number;
    startAngle: number;
  },
  point: { x: number; z: number },
  snap: boolean,
): LabelPatch {
  if (drag.mode === "rotate") {
    const angle = Math.atan2(
      point.z - drag.startCenter.z,
      point.x - drag.startCenter.x,
    );
    const deltaDeg = rotationDeltaDeg(angle, drag.startAngle);
    return {
      rotation: snapPartRotation((drag.startLabel.rotation ?? 0) + deltaDeg, snap),
    };
  }
  const distance = Math.hypot(
    point.x - drag.startCenter.x,
    point.z - drag.startCenter.z,
  );
  const factor = distance / drag.startDistance;
  return labelResizePatch(drag.startLabel, factor);
}

export function groupTransformPatches(
  drag: GroupTransformDragInfo,
  point: { x: number; z: number },
  snap: boolean,
  enclosure: Pick<Enclosure, "w" | "d">,
): { partUpdates: PartUpdate[]; labelUpdates: LabelTransformPatch[] } {
  let partUpdates: PartUpdate[] = [];
  let labelUpdates: LabelTransformPatch[] = [];
  if (drag.mode === "rotate") {
    const angle = Math.atan2(
      point.z - drag.center.z,
      point.x - drag.center.x,
    );
    const deltaDeg = rotationDeltaDeg(angle, drag.startAngle);
    const referenceRotation =
      drag.members[0]?.part.rotation ??
      drag.labelMembers[0]?.label.rotation ??
      0;
    const appliedDelta = groupRotationDelta(referenceRotation, deltaDeg, snap);
    if (drag.members.length > 0) {
      partUpdates = rotatePartsAround(
        drag.members,
        drag.center,
        deltaDeg,
        snap,
        enclosure,
      );
    }
    if (drag.labelMembers.length > 0) {
      labelUpdates = rotateLabelsAround(
        drag.labelMembers,
        drag.center,
        appliedDelta,
      );
    }
  } else {
    const distance = Math.hypot(
      point.x - drag.center.x,
      point.z - drag.center.z,
    );
    const factor = distance / drag.startDistance;
    if (drag.members.length > 0) {
      partUpdates = resizePartsAround(
        drag.members,
        drag.center,
        factor,
        enclosure,
      );
    }
    if (drag.labelMembers.length > 0) {
      labelUpdates = resizeLabelsAround(
        drag.labelMembers,
        drag.center,
        factor,
      );
    }
  }
  return { partUpdates, labelUpdates };
}
