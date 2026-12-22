import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import clsx from "clsx";
import { ipc } from "@/lib/ipc";
import { resolveBackground } from "@/lib/background";
import { commandHint, runCommand } from "@/lib/commands";
import { clamp, partCenterMm, rgbCss, toErrorMessage } from "@/lib/format";
import { registerStagePointResolver } from "@/lib/stagePoint";
import { gradientTextStyle } from "@/lib/gradient";
import { stageHintsFor } from "@/lib/hints";
import {
  CANVAS_RENDERING,
  PREVIEW_TITLE,
  STAGE_GRID_RULER,
  STAGE_GRID_RULER_HINT,
  STAGE_ORTHO,
  STAGE_ORTHO_HINT,
  STAGE_RESET_VIEW,
  STAGE_RESET_VIEW_HINT,
  STAGE_SNAP,
  STAGE_SNAP_HINT,
} from "@/lib/labels";
import {
  labelTextAlign,
  labelTypographyStyle,
} from "@/lib/labelStyle";
import { AXIS_VIEWS, type AxisDir } from "@/lib/viewAxes";
import { clampPartPosition } from "@/lib/partGeometry";
import { jackPlacement, jackWall } from "@/lib/jackPlacement";
import {
  SLIDER_VALUE_COARSE_STEP,
  SLIDER_VALUE_STEP,
  boundingCorners,
  jackSelectionWorldCorners,
  partPatchChanges,
  partResizePatch,
  partSelectionTopCorners,
  partStateDescriptor,
  partTopCenter,
  resizePartsAround,
  rotatePartsAround,
  snapPartRotation,
  stepPartValuePatch,
  withClampedPosition,
  type PartTransformMember,
} from "@/lib/partTransform";
import {
  assetOverlayTransform,
  groupRotationDelta,
  labelOverlayTransform,
  labelResizePatch,
  labelSelectionWorldCorners,
  labelTopCenter,
  labelTopY,
  labelTransformOrigin,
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
} from "@/lib/layers";
import { snapLabelMove, snapPartMove, type SnapGuide } from "@/lib/snapping";
import {
  DRAFT_SIZE,
  FULL_SIZE,
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  PREVIEW_ASPECT,
  type CameraMeta,
  type Enclosure,
  type Label,
  type LabelPatch,
  type Light,
  type LightPatch,
  type Part,
  type PartKind,
  type PartPatch,
  type PartUpdate,
  type PreviewFrame,
  type PreviewMeta,
  type Project,
  type LayerRef,
} from "@/lib/types";
import { componentDef, sliderHalfExtents } from "@/lib/components";
import { useAppStore } from "@/state/store";
import { IconButton } from "./ui";
import {
  IconCube,
  IconFit,
  IconGrid,
  IconMagnet,
  IconMinus,
  IconOrtho,
  IconPlus,
  IconReset,
  IconSpinner,
} from "./icons";
import { AxisGizmo } from "./AxisGizmo";
import { FastStage } from "./FastStage";
import { GridRuler } from "./GridRuler";
import { StageHintBar } from "./StageHint";
import { LightGizmo, pickLightGizmo, type PointProjector } from "./LightGizmo";
import {
  PartSelectionOverlay,
  type SelectionBox,
} from "./PartSelectionOverlay";
import { SelectionMarquee, type MarqueeBox } from "./SelectionMarquee";
import { SnapGuides } from "./SnapGuides";

const DRAFT_DEBOUNCE_MS = 220;
const WHEEL_ZOOM_STEP = 0.1;
const VIEWPORT_MARGIN = 48;
const MIN_FRAME_WIDTH = 160;
/** Degrees of orbit per pixel dragged in the 3D preview. */
const ORBIT_DEG_PER_PX = 0.45;
/** Pointer travel below this many pixels counts as a click, not a box drag. */
const MARQUEE_CLICK_THRESHOLD_PX = 4;

interface RenderJob {
  project: Project;
  draft: boolean;
  /** Orbit angles in degrees. */
  yaw: number;
  pitch: number;
  /** Orthographic projection for the 3D view. */
  orthographic: boolean;
  /** Generation of the debounced full render this job belongs to. */
  gen?: number;
}

interface OrbitDragInfo {
  pointerId: number;
  startX: number;
  startY: number;
  startYaw: number;
  startPitch: number;
}

interface MarqueeDragInfo {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  /** Start corner in logical preview coordinates. */
  startX: number;
  startY: number;
  /** Shift-held drag adds the enclosed parts to the current selection. */
  additive: boolean;
}

interface DragMember {
  id: number;
  kind: PartKind;
  startPart: Part;
  startX: number;
  startZ: number;
  /** Centre at drag start, used by the Shift axis lock. */
  centerX: number;
  centerZ: number;
}

interface DragLabelMember {
  id: number;
  startLabel: Label;
  startX: number;
  startZ: number;
}

interface DragInfo {
  id: number;
  kind: PartKind | "Label";
  pointerId: number;
  offX: number;
  offZ: number;
  /** Centre at drag start, used by the Shift axis lock. */
  origCx: number;
  origCz: number;
  /** Selected parts moving together; the grabbed part is always first. */
  members: DragMember[];
  /** Selected labels moving together; the grabbed label is always first. */
  labelMembers: DragLabelMember[];
  /** Pointer position in top-view millimetres when the drag began. */
  startWorld?: { x: number; z: number };
  /** A click without movement collapses a multi-selection to the grabbed item. */
  collapseToIdOnClick?: boolean;
}

interface PendingLabelMove {
  id: number;
  x: number;
  z: number;
}

interface PendingMove {
  x: number;
  z: number;
  guides: SnapGuide[];
  /** Absolute positions for a multi-part move. */
  updates?: PartUpdate[];
  /** Absolute positions for labels moving with the selection. */
  labelUpdates?: PendingLabelMove[];
}

interface LightDragInfo {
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

interface PendingLightPatch {
  id: number;
  patch: LightPatch;
}

interface RasterTransformDragInfo {
  id: number;
  mode: "resize" | "rotate";
  pointerId: number;
  corner: number;
  startPart: Part;
  plane: "top" | "side";
  startCenter: { a: number; b: number };
  startPoint: { a: number; b: number };
  startDistance: number;
  startAngle: number;
}

interface RasterGroupTransformDragInfo {
  mode: "resize" | "rotate";
  pointerId: number;
  corner: number;
  members: PartTransformMember[];
  labelMembers: LabelTransformMember[];
  center: { x: number; z: number };
  startDistance: number;
  startAngle: number;
}

interface RasterLabelTransformDragInfo {
  id: number;
  mode: "resize" | "rotate";
  pointerId: number;
  corner: number;
  startLabel: Label;
  startCenter: { a: number; b: number };
  startPoint: { a: number; b: number };
  startDistance: number;
  startAngle: number;
}

function releasePointerCapture(element: HTMLElement | null, pointerId: number): void {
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

type Vec3 = [number, number, number];

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Projects a world point (mm, y up, z toward the footswitch) through the preview camera. */
function projectCamera(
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

/** Builds a world → logical-canvas projector for the 3D preview camera. */
function makePointProjector(cam: CameraMeta | null): PointProjector | null {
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
function pointerRay(cam: CameraMeta, u: number, v: number): { origin: Vec3; dir: Vec3 } | null {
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
function unprojectToTopPlane(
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
function unprojectToSidePlane(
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
function unprojectToDepthPlane(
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
function unprojectToWallPlane(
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

/** World-space anchor and pick radius of a part, matching the core's hit testing. */
function partAnchorWorld(part: Part, enc: Enclosure): { center: Vec3; radius: number } {
  const scale = clamp(part.scale ?? 1, 0.5, 2);
  if (part.kind === "Jack") {
    const { x, z } = jackPlacement(part, enc);
    return {
      center: [x, enc.h * 0.55, z],
      radius: 11,
    };
  }
  let radius = 8;
  if (part.kind === "Knob") {
    const def = part.component ? componentDef(part.component) : undefined;
    radius = def ? (def.diameter * scale) / 2 : part.size / 2;
  } else if (part.kind === "Footswitch") {
    radius = 14 * scale;
  } else if (part.kind === "Toggle") {
    radius = 8 * scale;
  } else if (part.kind === "Led") {
    const def = part.component ? componentDef(part.component) : undefined;
    radius = def ? Math.max(8, (def.diameter * scale) / 2) : 8;
  } else if (part.kind === "Asset") {
    radius = (Math.max(part.size * (part.asset_aspect ?? 1), part.size) * 0.5) + 2;
  } else if (part.kind === "Slider") {
    const ext = sliderHalfExtents(part) ?? { hx: 8, hz: 36 };
    radius = Math.max(8, ext.hx);
  }
  return { center: [part.x, enc.h, part.z], radius };
}

interface Pick3dHit {
  id: number;
  x: number;
  z: number;
}

/** Screen-space hit test for the angled 3D view using the projected part anchors. */
function pick3d(
  project: Project,
  cam: CameraMeta,
  u: number,
  v: number,
  rect: { width: number; height: number },
): Pick3dHit | null {
  const flags = effectiveLayerFlags(project);
  let best: (Pick3dHit & { score: number }) | null = null;
  const worldTop = unprojectToTopPlane(cam, u, v, project.enclosure.h);
  for (const part of project.parts) {
    if (flags.hiddenParts.has(part.id) || flags.lockedParts.has(part.id)) {
      continue;
    }
    if (part.kind === "Slider") {
      if (!worldTop) {
        continue;
      }
      const ext = sliderHalfExtents(part) ?? { hx: 8, hz: 36 };
      const halfW = ext.hx + 2;
      const halfL = ext.hz + 2;
      const dx = worldTop.x - part.x;
      const dz = worldTop.z - part.z;
      const rot = ((part.rotation ?? 0) * Math.PI) / 180;
      const lx = dx * Math.cos(rot) + dz * Math.sin(rot);
      const lz = -dx * Math.sin(rot) + dz * Math.cos(rot);
      if (Math.abs(lx) > halfW || Math.abs(lz) > halfL) {
        continue;
      }
      const score = Math.max(Math.abs(lx) / halfW, Math.abs(lz) / halfL);
      if (!best || score < best.score) {
        best = { id: part.id, x: worldTop.x, z: worldTop.z, score };
      }
      continue;
    }
    const { center, radius } = partAnchorWorld(part, project.enclosure);
    const projected = projectCamera(cam, center);
    if (!projected) {
      continue;
    }
    const edge = projectCamera(cam, [
      center[0] + cam.right[0] * radius,
      center[1] + cam.right[1] * radius,
      center[2] + cam.right[2] * radius,
    ]);
    let radiusPx = 10;
    if (edge) {
      const du = (edge.u - projected.u) * rect.width;
      const dv = (edge.v - projected.v) * rect.height;
      radiusPx = Math.max(6, Math.hypot(du, dv));
    }
    const distPx = Math.hypot((u - projected.u) * rect.width, (v - projected.v) * rect.height);
    if (distPx > radiusPx + 4) {
      continue;
    }
    const score = distPx / radiusPx;
    if (best && score >= best.score) {
      continue;
    }
    if (worldTop) {
      best = { id: part.id, x: worldTop.x, z: worldTop.z, score };
    }
  }
  if (!best) {
    return null;
  }
  return { id: best.id, x: best.x, z: best.z };
}

/** Visible, unlocked parts and labels whose projected centre falls inside a box-selection rectangle. */
function marqueeTargets(
  project: Project,
  cam: CameraMeta,
  box: MarqueeBox,
): LayerRef[] {
  const flags = effectiveLayerFlags(project);
  const minX = Math.min(box.x0, box.x1);
  const maxX = Math.max(box.x0, box.x1);
  const minY = Math.min(box.y0, box.y1);
  const maxY = Math.max(box.y0, box.y1);
  const inside = (u: number, v: number): boolean => {
    const x = u * LOGICAL_WIDTH;
    const y = v * LOGICAL_HEIGHT;
    return x >= minX && x <= maxX && y >= minY && y <= maxY;
  };
  const targets: LayerRef[] = [];
  for (const part of project.parts) {
    if (flags.hiddenParts.has(part.id) || flags.lockedParts.has(part.id)) {
      continue;
    }
    const { center } = partAnchorWorld(part, project.enclosure);
    const projected = projectCamera(cam, center);
    if (projected && inside(projected.u, projected.v)) {
      targets.push({ kind: "part", id: part.id });
    }
  }
  const labelY = labelTopY(project.enclosure);
  for (const label of project.labels) {
    if (flags.hiddenLabels.has(label.id) || flags.lockedLabels.has(label.id)) {
      continue;
    }
    const projected = projectCamera(cam, [label.x, labelY, label.z]);
    if (projected && inside(projected.u, projected.v)) {
      targets.push({ kind: "label", id: label.id });
    }
  }
  return targets;
}

/** Projected selection rectangle corners for a part in the 3D preview. */
function partSelectionScreenCorners(
  part: Part,
  enclosure: Enclosure,
  cam: CameraMeta,
): { x: number; y: number }[] | null {
  const worldCorners: Vec3[] =
    part.kind === "Jack"
      ? jackSelectionWorldCorners(part, enclosure)
      : partSelectionTopCorners(part, enclosure).map((point) => [
          point.x,
          enclosure.h,
          point.z,
        ]);
  const projected = worldCorners.map((point) => projectCamera(cam, point));
  if (projected.some((point) => point === null)) {
    return null;
  }
  return projected.map((point) => ({
    x: point!.u * LOGICAL_WIDTH,
    y: point!.v * LOGICAL_HEIGHT,
  }));
}

function RasterStage() {
  const project = useAppStore((s) => s.project);
  const showBackground = resolveBackground(project?.background).visible !== false;
  const projection = useAppStore((s) => s.projection);
  const orthographic = projection === "orthographic";
  const zoom = useAppStore((s) => s.zoom);
  const selection = useAppStore((s) => s.selection);
  const snapEnabled = useAppStore((s) => s.snapEnabled);
  const gridRulerEnabled = useAppStore((s) => s.gridRulerEnabled);
  const orbitYaw = useAppStore((s) => s.orbit.yaw);
  const orbitPitch = useAppStore((s) => s.orbit.pitch);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [fitW, setFitW] = useState(0);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [meta, setMeta] = useState<PreviewMeta | null>(null);
  const [hasFrame, setHasFrame] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [orbiting, setOrbiting] = useState(false);
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);
  const [guides, setGuides] = useState<SnapGuide[]>([]);

  /* Preview render pipeline (single-flight, latest wins) */
  const metaRef = useRef<PreviewMeta | null>(null);
  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const pendingRef = useRef<RenderJob | null>(null);
  const fullPendingRef = useRef(false);
  const fullGenRef = useRef(0);
  const issuedRevRef = useRef(0);
  const appliedRevRef = useRef(0);
  const errorShownRef = useRef(false);

  /* Pointer drag state */
  const dragRef = useRef<DragInfo | null>(null);
  const lightDragRef = useRef<LightDragInfo | null>(null);
  const orbitDragRef = useRef<OrbitDragInfo | null>(null);
  const marqueeDragRef = useRef<MarqueeDragInfo | null>(null);
  const transformDragRef = useRef<RasterTransformDragInfo | null>(null);
  const groupTransformDragRef = useRef<RasterGroupTransformDragInfo | null>(null);
  const labelTransformDragRef = useRef<RasterLabelTransformDragInfo | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingMoveRef = useRef<PendingMove | null>(null);
  const pendingLightRef = useRef<PendingLightPatch | null>(null);
  const pendingTransformRef = useRef<{ id: number; patch: PartPatch } | null>(null);
  const pendingGroupTransformRef = useRef<PartUpdate[] | null>(null);
  const pendingGroupLabelTransformRef = useRef<LabelTransformPatch[] | null>(null);
  const pendingLabelTransformRef = useRef<{ id: number; patch: LabelPatch } | null>(null);
  const valueDragIdsRef = useRef<number[] | null>(null);
  const pendingStateValueRef = useRef<{ ids: number[]; value: number } | null>(null);
  const stateRafRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  /* Fit the pedal frame inside the viewport; zoom scales only the CSS size. */
  useLayoutEffect(() => {
    const element = viewportRef.current;
    if (!element) {
      return;
    }
    const measure = (): void => {
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return;
      }
      const base = Math.max(
        MIN_FRAME_WIDTH,
        Math.min(rect.width - VIEWPORT_MARGIN, (rect.height - VIEWPORT_MARGIN) * PREVIEW_ASPECT),
      );
      setFitW((current) => (Math.abs(current - base) < 0.5 ? current : base));
      setViewportSize((current) =>
        Math.abs(current.width - rect.width) < 0.5 &&
        Math.abs(current.height - rect.height) < 0.5
          ? current
          : { width: rect.width, height: rect.height },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /* Ctrl/Cmd + wheel over the viewport zooms the frame (no raster work). */
  useEffect(() => {
    const element = viewportRef.current;
    if (!element) {
      return;
    }
    const onWheel = (event: WheelEvent): void => {
      const store = useAppStore.getState();
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const direction = event.deltaY < 0 ? 1 : -1;
        store.setZoom(store.zoom + direction * WHEEL_ZOOM_STEP);
        return;
      }
      const project = store.project;
      const selection = store.selection;
      if (!project || selection.kind !== "part") {
        return;
      }
      const part = project.parts.find(
        (candidate) => candidate.id === selection.id,
      );
      if (!part || (part.kind !== "Slider" && part.kind !== "Knob")) {
        return;
      }
      const raw = event.deltaY !== 0 ? event.deltaY : event.deltaX;
      if (raw === 0) {
        return;
      }
      event.preventDefault();
      const step = event.shiftKey ? SLIDER_VALUE_COARSE_STEP : SLIDER_VALUE_STEP;
      const delta = raw < 0 ? step : -step;
      const id = part.id;
      void store.applyLatest(
        (latest) => {
          const target = latest.parts.find((candidate) => candidate.id === id);
          if (!target || (target.kind !== "Slider" && target.kind !== "Knob")) {
            return null;
          }
          const patch = stepPartValuePatch(target, delta);
          return patch ? { type: "updatePart", id, patch } : null;
        },
        { coalesce: `value-part:${id}` },
      );
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  /* Map screen points on the preview frame onto the enclosure top face. */
  useEffect(
    () =>
      registerStagePointResolver((clientX, clientY) => {
        const frame = frameRef.current;
        const current = useAppStore.getState().project;
        const cam = metaRef.current?.camera ?? null;
        if (!frame || !current || !cam) {
          return null;
        }
        const rect = frame.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          return null;
        }
        if (
          clientX < rect.left ||
          clientX > rect.right ||
          clientY < rect.top ||
          clientY > rect.bottom
        ) {
          return null;
        }
        const u = clamp((clientX - rect.left) / rect.width, 0, 1);
        const v = clamp((clientY - rect.top) / rect.height, 0, 1);
        return unprojectToTopPlane(cam, u, v, current.enclosure.h);
      }),
    [],
  );

  const drawFrame = useCallback((frame: PreviewFrame, rev: number): void => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const nextMeta = frame.meta;
    try {
      if (canvas.width !== nextMeta.width) {
        canvas.width = nextMeta.width;
      }
      if (canvas.height !== nextMeta.height) {
        canvas.height = nextMeta.height;
      }
      const context = canvas.getContext("2d");
      if (!context) {
        return;
      }
      const image = new ImageData(frame.pixels, nextMeta.width, nextMeta.height);
      context.putImageData(image, 0, 0);
    } catch (error) {
      if (!errorShownRef.current) {
        errorShownRef.current = true;
        useAppStore
          .getState()
          .setStatus("error", `Preview failed: ${toErrorMessage(error)}`);
      }
      return;
    }
    errorShownRef.current = false;
    appliedRevRef.current = rev;
    metaRef.current = nextMeta;
    setMeta(nextMeta);
    setHasFrame(true);
    useAppStore.getState().setPreviewMs(nextMeta.render_ms);
  }, []);

  const pump = useCallback((): void => {
    if (inFlightRef.current || !mountedRef.current) {
      return;
    }
    const job = pendingRef.current;
    if (!job) {
      return;
    }
    pendingRef.current = null;
    inFlightRef.current = true;
    const rev = ++issuedRevRef.current;
    setRendering(true);
    const size = job.draft ? DRAFT_SIZE : FULL_SIZE;
    ipc
      .renderPreview({
        project: job.project,
        view3d: true,
        width: size.width,
        height: size.height,
        yaw: job.yaw,
        pitch: job.pitch,
        orthographic: job.orthographic,
      })
      .then((frame) => {
        if (!mountedRef.current) {
          return;
        }
        if (!job.draft && job.gen === fullGenRef.current) {
          fullPendingRef.current = false;
        }
        if (rev < appliedRevRef.current) {
          return;
        }
        drawFrame(frame, rev);
      })
      .catch((error: unknown) => {
        if (!job.draft && job.gen === fullGenRef.current) {
          fullPendingRef.current = false;
        }
        if (!mountedRef.current || errorShownRef.current) {
          return;
        }
        errorShownRef.current = true;
        useAppStore
          .getState()
          .setStatus("error", `Preview failed: ${toErrorMessage(error)}`);
      })
      .finally(() => {
        inFlightRef.current = false;
        if (!mountedRef.current) {
          return;
        }
        if (pendingRef.current) {
          pump();
        } else {
          setRendering(fullPendingRef.current);
        }
      });
  }, [drawFrame]);

  const requestRender = useCallback(
    (job: RenderJob): void => {
      pendingRef.current = job;
      pump();
    },
    [pump],
  );

  /* Any project, projection or orbit change: a fast draft now, a full render once quiet. */
  useEffect(() => {
    if (!project) {
      return;
    }
    const gen = ++fullGenRef.current;
    fullPendingRef.current = true;
    const job = {
      project,
      yaw: orbitYaw,
      pitch: orbitPitch,
      orthographic,
    };
    requestRender({ ...job, draft: true });
    const timer = window.setTimeout(() => {
      requestRender({ ...job, draft: false, gen });
    }, DRAFT_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [project, orbitYaw, orbitPitch, orthographic, requestRender]);

  /* Pointer handling: part pick/drag, light gizmos and background orbit. */

  const abortDrag = useCallback((): void => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    pendingMoveRef.current = null;
    pendingLightRef.current = null;
    pendingTransformRef.current = null;
    pendingGroupTransformRef.current = null;
    pendingGroupLabelTransformRef.current = null;
    pendingLabelTransformRef.current = null;
    if (stateRafRef.current !== null) {
      cancelAnimationFrame(stateRafRef.current);
      stateRafRef.current = null;
    }
    pendingStateValueRef.current = null;
    const valueDragIds = valueDragIdsRef.current;
    valueDragIdsRef.current = null;
    const drag = dragRef.current;
    dragRef.current = null;
    const lightDrag = lightDragRef.current;
    lightDragRef.current = null;
    const transformDrag = transformDragRef.current;
    transformDragRef.current = null;
    const groupTransformDrag = groupTransformDragRef.current;
    groupTransformDragRef.current = null;
    const labelTransformDrag = labelTransformDragRef.current;
    labelTransformDragRef.current = null;
    setDragging(false);
    setGuides([]);
    if (drag) {
      releasePointerCapture(frameRef.current, drag.pointerId);
      void useAppStore.getState().endGesture();
    }
    if (lightDrag) {
      releasePointerCapture(frameRef.current, lightDrag.pointerId);
      void useAppStore.getState().endGesture();
    }
    if (transformDrag) {
      releasePointerCapture(frameRef.current, transformDrag.pointerId);
      void useAppStore.getState().endGesture();
    }
    if (groupTransformDrag) {
      releasePointerCapture(frameRef.current, groupTransformDrag.pointerId);
      void useAppStore.getState().endGesture();
    }
    if (valueDragIds !== null) {
      void useAppStore.getState().endGesture();
    }
    if (labelTransformDrag) {
      releasePointerCapture(frameRef.current, labelTransformDrag.pointerId);
      void useAppStore.getState().endGesture();
    }
    const orbit = orbitDragRef.current;
    orbitDragRef.current = null;
    setOrbiting(false);
    if (orbit) {
      releasePointerCapture(frameRef.current, orbit.pointerId);
    }
    const marqueeDrag = marqueeDragRef.current;
    marqueeDragRef.current = null;
    setMarquee(null);
    if (marqueeDrag) {
      releasePointerCapture(frameRef.current, marqueeDrag.pointerId);
    }
  }, []);

  const beginPartTransform = (
    event: ReactPointerEvent<Element>,
    id: number,
    mode: "resize" | "rotate",
    corner = 0,
  ): void => {
    const frame = frameRef.current;
    const current = useAppStore.getState().project;
    const cam = metaRef.current?.camera ?? null;
    if (!frame || !current || !cam) {
      return;
    }
    const rect = frame.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    const part = current.parts.find((candidate) => candidate.id === id);
    if (!part) {
      return;
    }
    const flags = effectiveLayerFlags(current);
    if (flags.hiddenParts.has(id) || flags.lockedParts.has(id)) {
      return;
    }
    const u = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const v = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    let plane: "top" | "side" = "top";
    let center: { a: number; b: number };
    let point: { a: number; b: number } | null;
    if (part.kind === "Jack") {
      const wall = jackWall(part, current.enclosure);
      const placement = jackPlacement(part, current.enclosure);
      const centerY = current.enclosure.h * 0.55;
      const hit = unprojectToWallPlane(cam, u, v, wall, current.enclosure);
      center = {
        a: wall === "left" || wall === "right" ? placement.z : placement.x,
        b: centerY,
      };
      point = hit ? { a: hit.along, b: hit.y } : null;
      plane = "side";
    } else {
      const hit = unprojectToTopPlane(cam, u, v, current.enclosure.h);
      center = { a: part.x, b: part.z };
      point = hit ? { a: hit.x, b: hit.z } : null;
    }
    if (!point) {
      return;
    }
    event.preventDefault();
    try {
      frame.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    const store = useAppStore.getState();
    store.select({ kind: "part", id });
    const da = point.a - center.a;
    const db = point.b - center.b;
    transformDragRef.current = {
      id,
      mode,
      pointerId: event.pointerId,
      corner,
      startPart: part,
      plane,
      startCenter: center,
      startPoint: point,
      startDistance: Math.max(Math.hypot(da, db), 1e-3),
      startAngle: Math.atan2(db, da),
    };
    pendingTransformRef.current = null;
    store.beginGesture();
    setGuides([]);
    setDragging(true);
  };

  const beginGroupTransform = (
    event: ReactPointerEvent<Element>,
    mode: "resize" | "rotate",
    corner = 0,
  ): void => {
    const frame = frameRef.current;
    const store = useAppStore.getState();
    const current = store.project;
    const cam = metaRef.current?.camera ?? null;
    if (!frame || !current || !cam) {
      return;
    }
    const rect = frame.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    const flags = effectiveLayerFlags(current);
    const parts: Part[] = [];
    const labels: Label[] = [];
    for (const ref of selectionLeafRefs(current, store.selection)) {
      if (ref.kind === "part") {
        const part = current.parts.find((candidate) => candidate.id === ref.id);
        if (
          !part ||
          flags.hiddenParts.has(ref.id) ||
          flags.lockedParts.has(ref.id)
        ) {
          continue;
        }
        parts.push(part);
      } else if (ref.kind === "label") {
        const label = current.labels.find((candidate) => candidate.id === ref.id);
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
    if (parts.length + labels.length < 1) {
      return;
    }
    const u = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const v = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    const enc = current.enclosure;
    const point = unprojectToTopPlane(cam, u, v, enc.h);
    if (!point) {
      return;
    }
    const groupCorners = boundingCorners([
      ...parts.flatMap((part) => partSelectionScreenCorners(part, enc, cam) ?? []),
      ...labels.flatMap((label) => {
        const projected = labelSelectionWorldCorners(
          label,
          enc,
          label.x,
          label.z,
        ).map((worldPoint) => projectCamera(cam, worldPoint));
        if (!projected.every((projectedPoint) => projectedPoint !== null)) {
          return [];
        }
        return projected.map((projectedPoint) => ({
          x: projectedPoint!.u * LOGICAL_WIDTH,
          y: projectedPoint!.v * LOGICAL_HEIGHT,
        }));
      }),
    ]);
    let center = selectionGroupTopCenterWithLabels(parts, labels, enc);
    if (groupCorners) {
      const centerHit = unprojectToTopPlane(
        cam,
        (groupCorners[0].x + groupCorners[1].x) * 0.5 / LOGICAL_WIDTH,
        (groupCorners[0].y + groupCorners[2].y) * 0.5 / LOGICAL_HEIGHT,
        enc.h,
      );
      if (centerHit) {
        center = centerHit;
      }
    }
    event.preventDefault();
    try {
      frame.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    const members: PartTransformMember[] = parts.map((part) => ({
      id: part.id,
      part,
      center: partTopCenter(part, enc),
    }));
    const labelMembers: LabelTransformMember[] = labels.map((label) => ({
      id: label.id,
      label,
      center: labelTopCenter(label),
    }));
    const dx = point.x - center.x;
    const dz = point.z - center.z;
    groupTransformDragRef.current = {
      mode,
      pointerId: event.pointerId,
      corner,
      members,
      labelMembers,
      center,
      startDistance: Math.max(Math.hypot(dx, dz), 1e-3),
      startAngle: Math.atan2(dz, dx),
    };
    pendingGroupTransformRef.current = null;
    pendingGroupLabelTransformRef.current = null;
    store.beginGesture();
    setGuides([]);
    setDragging(true);
  };

  const dispatchPartStateUpdates = (updates: PartUpdate[]): void => {
    const store = useAppStore.getState();
    const current = store.project;
    if (!current) {
      return;
    }
    const flags = effectiveLayerFlags(current);
    const applicable: PartUpdate[] = [];
    for (const update of updates) {
      const part = current.parts.find((candidate) => candidate.id === update.id);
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
    if (applicable.length === 1) {
      void store.dispatch({
        type: "updatePart",
        id: applicable[0].id,
        patch: applicable[0].patch,
      });
    } else if (applicable.length > 1) {
      void store.dispatch({ type: "updateParts", updates: applicable });
    }
  };

  const samePartIds = (a: readonly number[], b: readonly number[]): boolean =>
    a.length === b.length && a.every((id, index) => id === b[index]);

  const togglePartState = (ids: number[]): void => {
    const project = useAppStore.getState().project;
    const primary = project?.parts.find((candidate) => candidate.id === ids[0]);
    if (!primary) {
      return;
    }
    const on = !primary.on;
    dispatchPartStateUpdates(ids.map((id) => ({ id, patch: { on } })));
  };

  const beginValueState = (ids: number[]): void => {
    if (valueDragIdsRef.current && samePartIds(valueDragIdsRef.current, ids)) {
      return;
    }
    valueDragIdsRef.current = ids;
    pendingStateValueRef.current = null;
    useAppStore.getState().beginGesture();
  };

  const inputValueState = (ids: number[], value: number): void => {
    pendingStateValueRef.current = { ids, value: clamp(value, 0, 1) };
    if (stateRafRef.current !== null) {
      return;
    }
    stateRafRef.current = window.requestAnimationFrame(() => {
      stateRafRef.current = null;
      const pending = pendingStateValueRef.current;
      pendingStateValueRef.current = null;
      if (!pending) {
        return;
      }
      const updates: PartUpdate[] = pending.ids.map((id) => ({
        id,
        patch: { value: pending.value },
      }));
      void useAppStore.getState().gestureAction(
        updates.length === 1
          ? { type: "updatePart", id: updates[0].id, patch: updates[0].patch }
          : { type: "updateParts", updates },
      );
    });
  };

  const commitValueState = (ids: number[], value: number): void => {
    const next = clamp(value, 0, 1);
    if (valueDragIdsRef.current && samePartIds(valueDragIdsRef.current, ids)) {
      valueDragIdsRef.current = null;
      if (stateRafRef.current !== null) {
        cancelAnimationFrame(stateRafRef.current);
        stateRafRef.current = null;
      }
      pendingStateValueRef.current = null;
      const store = useAppStore.getState();
      const updates: PartUpdate[] = ids.map((id) => ({ id, patch: { value: next } }));
      void store.gestureAction(
        updates.length === 1
          ? { type: "updatePart", id: updates[0].id, patch: updates[0].patch }
          : { type: "updateParts", updates },
      );
      void store.endGesture();
    } else {
      dispatchPartStateUpdates(ids.map((id) => ({ id, patch: { value: next } })));
    }
  };

  const beginLabelTransform = (
    event: ReactPointerEvent<Element>,
    id: number,
    mode: "resize" | "rotate",
    corner = 0,
  ): void => {
    const frame = frameRef.current;
    const current = useAppStore.getState().project;
    const cam = metaRef.current?.camera ?? null;
    if (!frame || !current || !cam) {
      return;
    }
    const rect = frame.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    const label = current.labels.find((candidate) => candidate.id === id);
    if (!label) {
      return;
    }
    const flags = effectiveLayerFlags(current);
    if (flags.hiddenLabels.has(id) || flags.lockedLabels.has(id)) {
      return;
    }
    const u = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const v = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    const hit = unprojectToTopPlane(cam, u, v, labelTopY(current.enclosure));
    if (!hit) {
      return;
    }
    event.preventDefault();
    try {
      frame.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    const store = useAppStore.getState();
    store.select({ kind: "label", id });
    const center = { a: label.x, b: label.z };
    const point = { a: hit.x, b: hit.z };
    const da = point.a - center.a;
    const db = point.b - center.b;
    labelTransformDragRef.current = {
      id,
      mode,
      pointerId: event.pointerId,
      corner,
      startLabel: label,
      startCenter: center,
      startPoint: point,
      startDistance: Math.max(Math.hypot(da, db), 1e-3),
      startAngle: Math.atan2(db, da),
    };
    pendingLabelTransformRef.current = null;
    store.beginGesture();
    setGuides([]);
    setDragging(true);
  };

  const startMoveDrag = (
    primary:
      | {
          kind: "part";
          part: Part;
          offX: number;
          offZ: number;
          origCx: number;
          origCz: number;
        }
      | { kind: "label"; label: Label },
    pointerId: number,
    pointerWorld: { x: number; z: number } | null,
  ): void => {
    const store = useAppStore.getState();
    const current = store.project;
    if (!current) {
      return;
    }
    const flags = effectiveLayerFlags(current);
    const selectedRefs = selectionLeafRefs(current, store.selection);
    const primaryId = primary.kind === "part" ? primary.part.id : primary.label.id;
    const partGroupSelected =
      store.selection.kind === "group" &&
      findGroup(current.layers, store.selection.id)?.group_type === "part";
    const inMulti =
      (selectedRefs.length > 1 || partGroupSelected) &&
      selectedRefs.some((ref) => ref.kind === primary.kind && ref.id === primaryId);

    const parts: Part[] = [];
    const labels: Label[] = [];
    if (!inMulti || !pointerWorld) {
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
          const candidate = current.parts.find((part) => part.id === ref.id);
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
          const candidate = current.labels.find((label) => label.id === ref.id);
          if (candidate) {
            labels.push(candidate);
          }
        }
      }
    }

    const isGroup = partGroupSelected || parts.length + labels.length > 1;
    if (!isGroup) {
      if (primary.kind === "part") {
        store.select({ kind: "part", id: primary.part.id });
      } else {
        store.select({ kind: "label", id: primary.label.id });
      }
    }
    const members: DragMember[] = parts.map((part) => {
      const center = partCenterMm(part, current.enclosure);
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
    dragRef.current = {
      id: primaryId,
      kind: primary.kind === "part" ? primary.part.kind : "Label",
      pointerId,
      offX: primary.kind === "part" ? primary.offX : 0,
      offZ: primary.kind === "part" ? primary.offZ : 0,
      origCx: primary.kind === "part" ? primary.origCx : primary.label.x,
      origCz: primary.kind === "part" ? primary.origCz : primary.label.z,
      members,
      labelMembers,
      ...(pointerWorld ? { startWorld: pointerWorld } : {}),
      collapseToIdOnClick: isGroup && !partGroupSelected,
    };
    store.beginGesture();
    setGuides([]);
    setDragging(true);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 && event.button !== 2) {
      return;
    }
    const frame = frameRef.current;
    const current = useAppStore.getState().project;
    if (!frame || !current) {
      return;
    }
    const rect = frame.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    // Right-drag orbits the view, regardless of what sits under the pointer.
    if (event.button === 2) {
      event.preventDefault();
      try {
        frame.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is best-effort.
      }
      const store = useAppStore.getState();
      orbitDragRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startYaw: store.orbit.yaw,
        startPitch: store.orbit.pitch,
      };
      setOrbiting(true);
      return;
    }
    const u = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const v = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    const flags = effectiveLayerFlags(current);

    // Labels are rendered above the raster/svg layers; pick the label span the
    // pointer actually landed on before falling through to lights and parts.
    const labelTarget =
      event.target instanceof Element ? event.target.closest("[data-label-id]") : null;
    if (labelTarget) {
      const rawId = labelTarget.getAttribute("data-label-id");
      const labelId = rawId === null ? Number.NaN : Number(rawId);
      const label = Number.isFinite(labelId)
        ? current.labels.find((candidate) => candidate.id === labelId)
        : undefined;
      if (
        label &&
        !flags.hiddenLabels.has(label.id) &&
        !flags.lockedLabels.has(label.id)
      ) {
        event.preventDefault();
        const store = useAppStore.getState();
        const unitRef = layerUnitRef(
          current.layers,
          { kind: "label", id: label.id },
          event.altKey,
        );
        if (event.ctrlKey || event.metaKey) {
          store.select(toggleLayerTargetSelection(store.selection, unitRef));
          return;
        }
        try {
          frame.setPointerCapture(event.pointerId);
        } catch {
          // Pointer capture is best-effort.
        }
        if (unitRef.kind === "group" || event.altKey) {
          store.select(unitRef);
        }
        const cam = metaRef.current?.camera ?? null;
        const world = cam
          ? unprojectToTopPlane(cam, u, v, labelTopY(current.enclosure))
          : null;
        startMoveDrag({ kind: "label", label }, event.pointerId, world);
        return;
      }
    }

    // Asset images are interactive HTML overlays; clicking one selects and
    // drags its part using the exact image bounds even under perspective.
    const assetTarget =
      event.target instanceof Element ? event.target.closest("[data-asset-id]") : null;
    if (assetTarget) {
      const rawId = assetTarget.getAttribute("data-asset-id");
      const assetId = rawId === null ? Number.NaN : Number(rawId);
      const part = Number.isFinite(assetId)
        ? current.parts.find((candidate) => candidate.id === assetId)
        : undefined;
      if (
        part &&
        !flags.hiddenParts.has(part.id) &&
        !flags.lockedParts.has(part.id)
      ) {
        event.preventDefault();
        const store = useAppStore.getState();
        const unitRef = layerUnitRef(
          current.layers,
          { kind: "part", id: part.id },
          event.altKey,
        );
        if (event.ctrlKey || event.metaKey) {
          store.select(toggleLayerTargetSelection(store.selection, unitRef));
          return;
        }
        try {
          frame.setPointerCapture(event.pointerId);
        } catch {
          // Pointer capture is best-effort.
        }
        if (unitRef.kind === "group" || event.altKey) {
          store.select(unitRef);
        }
        const cam = metaRef.current?.camera ?? null;
        const world = cam
          ? unprojectToTopPlane(cam, u, v, current.enclosure.h)
          : null;
        const { center } = partAnchorWorld(part, current.enclosure);
        const centre = partCenterMm(part, current.enclosure);
        startMoveDrag(
          {
            kind: "part",
            part,
            offX: world ? world.x - center[0] : 0,
            offZ: world ? world.z - center[2] : 0,
            origCx: centre.x,
            origCz: centre.z,
          },
          event.pointerId,
          world,
        );
        return;
      }
    }

    // Light gizmos sit on top of the scene: pick them before parts / marquee.
    const lights = (current.lights ?? []).filter(
      (light) => !flags.hiddenLights.has(light.id) && !flags.lockedLights.has(light.id),
    );
    const stateSelection = useAppStore.getState().selection;
    const selectedLightId = stateSelection.kind === "light" ? stateSelection.id : null;
    const lightProjector = makePointProjector(metaRef.current?.camera ?? null);
    const lightHit = lightProjector
      ? pickLightGizmo(
          lights,
          lightProjector,
          u * LOGICAL_WIDTH,
          v * LOGICAL_HEIGHT,
          selectedLightId,
        )
      : null;
    if (lightHit) {
      const light = lights.find((candidate) => candidate.id === lightHit.id);
      if (light) {
        event.preventDefault();
        try {
          frame.setPointerCapture(event.pointerId);
        } catch {
          // Pointer capture is best-effort.
        }
        const store = useAppStore.getState();
        store.select({ kind: "light", id: light.id });
        let offX = 0;
        let offZ = 0;
        if (lightHit.mode === "move") {
          const cam = metaRef.current?.camera ?? null;
          const world = cam ? unprojectToTopPlane(cam, u, v, light.y) : null;
          if (world) {
            offX = world.x - light.x;
            offZ = world.z - light.z;
          }
        }
        lightDragRef.current = {
          id: light.id,
          mode: lightHit.mode,
          pointerId: event.pointerId,
          offX,
          offZ,
          startX: event.clientX,
          startY: event.clientY,
          startYaw: light.yaw,
          startPitch: light.pitch,
        };
        store.beginGesture();
        setGuides([]);
        setDragging(true);
        return;
      }
    }

    const cam = metaRef.current?.camera ?? null;
    const hit = cam ? pick3d(current, cam, u, v, rect) : null;
    if (hit) {
      const unitRef = layerUnitRef(
        current.layers,
        { kind: "part", id: hit.id },
        event.altKey,
      );
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const store = useAppStore.getState();
        store.select(toggleLayerTargetSelection(store.selection, unitRef));
        return;
      }
      event.preventDefault();
      try {
        frame.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is best-effort.
      }
      const part = current.parts.find((candidate) => candidate.id === hit.id);
      if (!part) {
        return;
      }
      if (unitRef.kind === "group" || event.altKey) {
        useAppStore.getState().select(unitRef);
      }
      const pointerWorld = cam
        ? unprojectToTopPlane(cam, u, v, current.enclosure.h)
        : null;
      const { center } = partAnchorWorld(part, current.enclosure);
      const centre = partCenterMm(part, current.enclosure);
      startMoveDrag(
        {
          kind: "part",
          part,
          offX: hit.x - center[0],
          offZ: hit.z - center[2],
          origCx: centre.x,
          origCz: centre.z,
        },
        event.pointerId,
        pointerWorld,
      );
      return;
    }
    // Left-drag on the background draws a box selection instead of orbiting.
    event.preventDefault();
    try {
      frame.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    const startX = u * LOGICAL_WIDTH;
    const startY = v * LOGICAL_HEIGHT;
    marqueeDragRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX,
      startY,
      additive: event.shiftKey,
    };
    setMarquee({ x0: startX, y0: startY, x1: startX, y1: startY });
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const frame = frameRef.current;
    const current = useAppStore.getState().project;
    if (!frame || !current) {
      return;
    }
    const rect = frame.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    const labelTransformDrag = labelTransformDragRef.current;
    if (labelTransformDrag && labelTransformDrag.pointerId === event.pointerId) {
      const cam = metaRef.current?.camera ?? null;
      if (!cam) {
        return;
      }
      const u = clamp((event.clientX - rect.left) / rect.width, 0, 1);
      const v = clamp((event.clientY - rect.top) / rect.height, 0, 1);
      const hit = unprojectToTopPlane(cam, u, v, labelTopY(current.enclosure));
      if (!hit) {
        return;
      }
      const start = labelTransformDrag.startLabel;
      let patch: LabelPatch;
      if (labelTransformDrag.mode === "rotate") {
        const angle = Math.atan2(
          hit.z - labelTransformDrag.startCenter.b,
          hit.x - labelTransformDrag.startCenter.a,
        );
        let deltaDeg = ((angle - labelTransformDrag.startAngle) * 180) / Math.PI;
        deltaDeg = ((((deltaDeg + 180) % 360) + 360) % 360) - 180;
        const snap = useAppStore.getState().snapEnabled && !event.altKey;
        patch = {
          rotation: snapPartRotation((start.rotation ?? 0) + deltaDeg, snap),
        };
      } else {
        const distance = Math.hypot(
          hit.x - labelTransformDrag.startCenter.a,
          hit.z - labelTransformDrag.startCenter.b,
        );
        const factor = distance / labelTransformDrag.startDistance;
        patch = labelResizePatch(start, factor);
      }
      pendingLabelTransformRef.current = { id: labelTransformDrag.id, patch };
      if (rafRef.current !== null) {
        return;
      }
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const pending = pendingLabelTransformRef.current;
        pendingLabelTransformRef.current = null;
        if (!pending) {
          return;
        }
        void useAppStore
          .getState()
          .gestureAction({ type: "updateLabel", id: pending.id, patch: pending.patch });
      });
      return;
    }
    const transformDrag = transformDragRef.current;
    if (transformDrag && transformDrag.pointerId === event.pointerId) {
      const cam = metaRef.current?.camera ?? null;
      if (!cam) {
        return;
      }
      const u = clamp((event.clientX - rect.left) / rect.width, 0, 1);
      const v = clamp((event.clientY - rect.top) / rect.height, 0, 1);
      const part = transformDrag.startPart;
      let point: { a: number; b: number } | null;
      if (transformDrag.plane === "side") {
        const wall = jackWall(part, current.enclosure);
        const hit = unprojectToWallPlane(cam, u, v, wall, current.enclosure);
        point = hit ? { a: hit.along, b: hit.y } : null;
      } else {
        const hit = unprojectToTopPlane(cam, u, v, current.enclosure.h);
        point = hit ? { a: hit.x, b: hit.z } : null;
      }
      if (!point) {
        return;
      }
      let patch: PartPatch;
      if (transformDrag.mode === "rotate") {
        const angle = Math.atan2(
          point.b - transformDrag.startCenter.b,
          point.a - transformDrag.startCenter.a,
        );
        let deltaDeg = ((angle - transformDrag.startAngle) * 180) / Math.PI;
        deltaDeg = ((((deltaDeg + 180) % 360) + 360) % 360) - 180;
        const snap = useAppStore.getState().snapEnabled && !event.altKey;
        patch = {
          rotation: snapPartRotation((part.rotation ?? 0) + deltaDeg, snap),
        };
      } else {
        const distance = Math.hypot(
          point.a - transformDrag.startCenter.a,
          point.b - transformDrag.startCenter.b,
        );
        const factor = distance / transformDrag.startDistance;
        patch = withClampedPosition(
          part,
          partResizePatch(part, factor),
          current.enclosure,
        );
      }
      pendingTransformRef.current = { id: transformDrag.id, patch };
      if (rafRef.current !== null) {
        return;
      }
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const pending = pendingTransformRef.current;
        pendingTransformRef.current = null;
        if (!pending) {
          return;
        }
        void useAppStore
          .getState()
          .gestureAction({ type: "updatePart", id: pending.id, patch: pending.patch });
      });
      return;
    }
    const groupTransformDrag = groupTransformDragRef.current;
    if (groupTransformDrag && groupTransformDrag.pointerId === event.pointerId) {
      const cam = metaRef.current?.camera ?? null;
      if (!cam) {
        return;
      }
      const u = clamp((event.clientX - rect.left) / rect.width, 0, 1);
      const v = clamp((event.clientY - rect.top) / rect.height, 0, 1);
      const point = unprojectToTopPlane(cam, u, v, current.enclosure.h);
      if (!point) {
        return;
      }
      const enc = current.enclosure;
      let updates: PartUpdate[] = [];
      let labelUpdates: LabelTransformPatch[] = [];
      if (groupTransformDrag.mode === "rotate") {
        const angle = Math.atan2(
          point.z - groupTransformDrag.center.z,
          point.x - groupTransformDrag.center.x,
        );
        let deltaDeg = ((angle - groupTransformDrag.startAngle) * 180) / Math.PI;
        deltaDeg = ((((deltaDeg + 180) % 360) + 360) % 360) - 180;
        const snap = useAppStore.getState().snapEnabled && !event.altKey;
        const referenceRotation =
          groupTransformDrag.members[0]?.part.rotation ??
          groupTransformDrag.labelMembers[0]?.label.rotation ??
          0;
        const appliedDelta = groupRotationDelta(referenceRotation, deltaDeg, snap);
        if (groupTransformDrag.members.length > 0) {
          updates = rotatePartsAround(
            groupTransformDrag.members,
            groupTransformDrag.center,
            deltaDeg,
            snap,
            enc,
          );
        }
        if (groupTransformDrag.labelMembers.length > 0) {
          labelUpdates = rotateLabelsAround(
            groupTransformDrag.labelMembers,
            groupTransformDrag.center,
            appliedDelta,
          );
        }
      } else {
        const distance = Math.hypot(
          point.x - groupTransformDrag.center.x,
          point.z - groupTransformDrag.center.z,
        );
        const factor = distance / groupTransformDrag.startDistance;
        if (groupTransformDrag.members.length > 0) {
          updates = resizePartsAround(
            groupTransformDrag.members,
            groupTransformDrag.center,
            factor,
            enc,
          );
        }
        if (groupTransformDrag.labelMembers.length > 0) {
          labelUpdates = resizeLabelsAround(
            groupTransformDrag.labelMembers,
            groupTransformDrag.center,
            factor,
          );
        }
      }
      pendingGroupTransformRef.current = updates.length > 0 ? updates : null;
      pendingGroupLabelTransformRef.current =
        labelUpdates.length > 0 ? labelUpdates : null;
      if (rafRef.current !== null) {
        return;
      }
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const pendingParts = pendingGroupTransformRef.current;
        pendingGroupTransformRef.current = null;
        const pendingLabels = pendingGroupLabelTransformRef.current;
        pendingGroupLabelTransformRef.current = null;
        if ((!pendingParts || pendingParts.length === 0) && (!pendingLabels || pendingLabels.length === 0)) {
          return;
        }
        const store = useAppStore.getState();
        if (pendingParts && pendingParts.length > 0) {
          void store.gestureAction({ type: "updateParts", updates: pendingParts });
        }
        for (const update of pendingLabels ?? []) {
          void store.gestureAction({
            type: "updateLabel",
            id: update.id,
            patch: update.patch,
          });
        }
      });
      return;
    }
    const marqueeDrag = marqueeDragRef.current;
    if (marqueeDrag && marqueeDrag.pointerId === event.pointerId) {
      const u = clamp((event.clientX - rect.left) / rect.width, 0, 1);
      const v = clamp((event.clientY - rect.top) / rect.height, 0, 1);
      setMarquee({
        x0: marqueeDrag.startX,
        y0: marqueeDrag.startY,
        x1: u * LOGICAL_WIDTH,
        y1: v * LOGICAL_HEIGHT,
      });
      return;
    }
    const lightDrag = lightDragRef.current;
    if (lightDrag && lightDrag.pointerId === event.pointerId) {
      const light = (current.lights ?? []).find((candidate) => candidate.id === lightDrag.id);
      if (!light) {
        return;
      }
      let patch: LightPatch;
      if (lightDrag.mode === "aim") {
        const dx = event.clientX - lightDrag.startX;
        const dy = event.clientY - lightDrag.startY;
        const yaw = Math.round(clamp(lightDrag.startYaw + dx * 0.5, -360, 360) * 10) / 10;
        const pitch = Math.round(clamp(lightDrag.startPitch + dy * 0.5, -89, 89) * 10) / 10;
        patch = { yaw, pitch };
      } else {
        const u = (event.clientX - rect.left) / rect.width;
        const v = (event.clientY - rect.top) / rect.height;
        const cam = metaRef.current?.camera ?? null;
        const world = cam
          ? unprojectToTopPlane(cam, clamp(u, 0, 1), clamp(v, 0, 1), light.y)
          : null;
        if (!world) {
          return;
        }
        const x = Math.round(clamp(world.x - lightDrag.offX, -500, 500) * 10) / 10;
        const z = Math.round(clamp(world.z - lightDrag.offZ, -500, 500) * 10) / 10;
        patch = { x, z };
      }
      pendingLightRef.current = { id: lightDrag.id, patch };
      if (rafRef.current !== null) {
        return;
      }
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const pending = pendingLightRef.current;
        pendingLightRef.current = null;
        const active = lightDragRef.current;
        if (!pending || !active) {
          return;
        }
        void useAppStore
          .getState()
          .gestureAction({ type: "updateLight", id: pending.id, patch: pending.patch });
      });
      return;
    }
    const orbitDrag = orbitDragRef.current;
    if (orbitDrag && orbitDrag.pointerId === event.pointerId) {
      const dx = event.clientX - orbitDrag.startX;
      const dy = event.clientY - orbitDrag.startY;
      useAppStore
        .getState()
        .setOrbit(
          orbitDrag.startYaw - dx * ORBIT_DEG_PER_PX,
          orbitDrag.startPitch + dy * ORBIT_DEG_PER_PX,
        );
      return;
    }
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    const u = (event.clientX - rect.left) / rect.width;
    const v = (event.clientY - rect.top) / rect.height;
    const cam = metaRef.current?.camera ?? null;
    const world = cam
      ? unprojectToTopPlane(
          cam,
          clamp(u, 0, 1),
          clamp(v, 0, 1),
          drag.kind === "Label" ? labelTopY(current.enclosure) : current.enclosure.h,
        )
      : null;
    if (!world) {
      return;
    }
    const isGroupDrag = drag.labelMembers.length > 0 || drag.members.length > 1;
    if (isGroupDrag && drag.startWorld) {
      const enc = current.enclosure;
      const deltaX = world.x - drag.startWorld.x;
      const deltaZ = world.z - drag.startWorld.z;
      let finalDx = deltaX;
      let finalDz = deltaZ;
      let guides: SnapGuide[] = [];
      if (drag.kind === "Label") {
        const primaryLabel = drag.labelMembers[0];
        if (primaryLabel) {
          const labelMemberIds = new Set(drag.labelMembers.map((member) => member.id));
          const partMemberIds = new Set(drag.members.map((member) => member.id));
          const snapProject = {
            ...current,
            parts: current.parts.filter((part) => !partMemberIds.has(part.id)),
            labels: current.labels
              .filter(
                (label) =>
                  label.id === primaryLabel.id || !labelMemberIds.has(label.id),
              )
              .map((label) =>
                label.id === primaryLabel.id ? primaryLabel.startLabel : label,
              ),
          };
          let x = primaryLabel.startX + deltaX;
          let z = primaryLabel.startZ + deltaZ;
          let lockAxis: "x" | "z" | null = null;
          if (event.shiftKey) {
            if (Math.abs(deltaX) >= Math.abs(deltaZ)) {
              z = primaryLabel.startZ;
              lockAxis = "z";
            } else {
              x = primaryLabel.startX;
              lockAxis = "x";
            }
          }
          const snapped = snapLabelMove(
            snapProject,
            primaryLabel.id,
            { x, z },
            {
              thresholdMm: 1.5,
              enabled: useAppStore.getState().snapEnabled && !event.altKey,
              lockAxis,
            },
          );
          finalDx = snapped.x - primaryLabel.startX;
          finalDz = snapped.z - primaryLabel.startZ;
          guides = snapped.guides;
        }
      } else {
        const members = drag.members;
        const primary = members[0];
        if (primary) {
          const memberIds = new Set(members.map((member) => member.id));
          const labelMemberIds = new Set(drag.labelMembers.map((member) => member.id));
          const snapProject = {
            ...current,
            parts: current.parts
              .filter((part) => part.id === primary.id || !memberIds.has(part.id))
              .map((part) => (part.id === primary.id ? primary.startPart : part)),
            labels: current.labels.filter((label) => !labelMemberIds.has(label.id)),
          };
          const rawX = primary.startX + deltaX;
          const rawZ = primary.startZ + deltaZ;
          const clamped = clampPartPosition(primary.startPart, rawX, rawZ, enc);
          let baseX = clamped.x;
          let baseZ = clamped.z;
          let lockAxis: "x" | "z" | null = null;
          if (event.shiftKey && primary.kind !== "Jack") {
            const dx = baseX - primary.centerX;
            const dz = baseZ - primary.centerZ;
            if (Math.abs(dx) >= Math.abs(dz)) {
              lockAxis = "z";
              baseZ = primary.centerZ;
            } else {
              lockAxis = "x";
              baseX = primary.centerX;
            }
          }
          const snapped = snapPartMove(
            snapProject,
            primary.id,
            { x: baseX, z: baseZ },
            {
              thresholdMm: 1.5,
              enabled: useAppStore.getState().snapEnabled && !event.altKey,
              lockAxis,
              clampPosition: (px, pz) =>
                clampPartPosition(primary.startPart, px, pz, enc),
            },
          );
          finalDx = snapped.x - primary.startX;
          finalDz = snapped.z - primary.startZ;
          guides = snapped.guides;
        }
      }
      const updates: PartUpdate[] = drag.members.map((member) => {
        const part = member.startPart;
        const pos = clampPartPosition(
          part,
          member.startX + finalDx,
          member.startZ + finalDz,
          enc,
        );
        return { id: member.id, patch: { x: pos.x, z: pos.z } };
      });
      const labelUpdates: PendingLabelMove[] = drag.labelMembers.map((member) => ({
        id: member.id,
        x: member.startX + finalDx,
        z: member.startZ + finalDz,
      }));
      pendingMoveRef.current = {
        x: world.x,
        z: world.z,
        guides,
        updates,
        labelUpdates,
      };
      if (rafRef.current !== null) {
        return;
      }
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const move = pendingMoveRef.current;
        const active = dragRef.current;
        pendingMoveRef.current = null;
        if (!move || !active) {
          return;
        }
        setGuides(move.guides);
        const store = useAppStore.getState();
        if (move.updates && move.updates.length > 0) {
          void store.gestureAction({ type: "updateParts", updates: move.updates });
        }
        for (const update of move.labelUpdates ?? []) {
          void store.gestureAction({
            type: "updateLabel",
            id: update.id,
            patch: { x: update.x, z: update.z },
          });
        }
      });
      return;
    }
    if (drag.kind === "Label") {
      return;
    }
    const x = world.x - drag.offX;
    const z = world.z - drag.offZ;
    const part = current.parts.find((candidate) => candidate.id === drag.id);
    if (!part) {
      return;
    }
    const clamped = clampPartPosition(part, x, z, current.enclosure);
    let baseX = clamped.x;
    let baseZ = clamped.z;
    let lockAxis: "x" | "z" | null = null;
    if (event.shiftKey && drag.kind !== "Jack") {
      const dx = baseX - drag.origCx;
      const dz = baseZ - drag.origCz;
      if (Math.abs(dx) >= Math.abs(dz)) {
        lockAxis = "z";
        baseZ = drag.origCz;
      } else {
        lockAxis = "x";
        baseX = drag.origCx;
      }
    }
    const snapped = snapPartMove(
      current,
      part.id,
      { x: baseX, z: baseZ },
      {
        thresholdMm: 1.5,
        enabled: useAppStore.getState().snapEnabled && !event.altKey,
        lockAxis,
        clampPosition: (px, pz) => clampPartPosition(part, px, pz, current.enclosure),
      },
    );
    pendingMoveRef.current = { x: snapped.x, z: snapped.z, guides: snapped.guides };
    if (rafRef.current !== null) {
      return;
    }
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const move = pendingMoveRef.current;
      const active = dragRef.current;
      pendingMoveRef.current = null;
      if (!move || !active) {
        return;
      }
      setGuides(move.guides);
      void useAppStore
        .getState()
        .gestureAction({ type: "movePart", id: active.id, x: move.x, z: move.z });
    });
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const pending = pendingMoveRef.current;
    pendingMoveRef.current = null;
    const pendingLight = pendingLightRef.current;
    pendingLightRef.current = null;
    const pendingTransform = pendingTransformRef.current;
    pendingTransformRef.current = null;
    const pendingGroupTransform = pendingGroupTransformRef.current;
    pendingGroupTransformRef.current = null;
    const pendingGroupLabelTransform = pendingGroupLabelTransformRef.current;
    pendingGroupLabelTransformRef.current = null;
    const pendingLabelTransform = pendingLabelTransformRef.current;
    pendingLabelTransformRef.current = null;
    const marqueeDrag = marqueeDragRef.current;
    if (marqueeDrag && marqueeDrag.pointerId === event.pointerId) {
      marqueeDragRef.current = null;
      setMarquee(null);
      releasePointerCapture(frameRef.current, event.pointerId);
      const frame = frameRef.current;
      const current = useAppStore.getState().project;
      const cam = metaRef.current?.camera ?? null;
      if (frame && current) {
        const rect = frame.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const moved =
            Math.hypot(
              event.clientX - marqueeDrag.startClientX,
              event.clientY - marqueeDrag.startClientY,
            ) >= MARQUEE_CLICK_THRESHOLD_PX;
          const store = useAppStore.getState();
          if (!moved) {
            if (!marqueeDrag.additive) {
              store.select({ kind: "enclosure" });
            }
          } else {
            const u = clamp((event.clientX - rect.left) / rect.width, 0, 1);
            const v = clamp((event.clientY - rect.top) / rect.height, 0, 1);
            const box: MarqueeBox = {
              x0: marqueeDrag.startX,
              y0: marqueeDrag.startY,
              x1: u * LOGICAL_WIDTH,
              y1: v * LOGICAL_HEIGHT,
            };
            const hits = cam ? marqueeTargets(current, cam, box) : [];
            if (marqueeDrag.additive) {
              const merged: LayerRef[] = [];
              for (const target of selectionLeafRefs(current, store.selection)) {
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
        }
      }
      return;
    }
    releasePointerCapture(frameRef.current, event.pointerId);
    const orbit = orbitDragRef.current;
    if (orbit && orbit.pointerId === event.pointerId) {
      orbitDragRef.current = null;
      setOrbiting(false);
    }
    const lightDrag = lightDragRef.current;
    if (lightDrag && lightDrag.pointerId === event.pointerId) {
      lightDragRef.current = null;
      setDragging(false);
      setGuides([]);
      if (pendingLight) {
        void useAppStore
          .getState()
          .gestureAction({ type: "updateLight", id: pendingLight.id, patch: pendingLight.patch });
      }
      void useAppStore.getState().endGesture();
    }
    const transformDrag = transformDragRef.current;
    if (transformDrag && transformDrag.pointerId === event.pointerId) {
      transformDragRef.current = null;
      setDragging(false);
      setGuides([]);
      if (pendingTransform) {
        void useAppStore
          .getState()
          .gestureAction({
            type: "updatePart",
            id: pendingTransform.id,
            patch: pendingTransform.patch,
          });
      }
      void useAppStore.getState().endGesture();
    }
    const groupTransformDrag = groupTransformDragRef.current;
    if (groupTransformDrag && groupTransformDrag.pointerId === event.pointerId) {
      groupTransformDragRef.current = null;
      setDragging(false);
      setGuides([]);
      const store = useAppStore.getState();
      if (pendingGroupTransform && pendingGroupTransform.length > 0) {
        void store.gestureAction({
          type: "updateParts",
          updates: pendingGroupTransform,
        });
      }
      for (const update of pendingGroupLabelTransform ?? []) {
        void store.gestureAction({
          type: "updateLabel",
          id: update.id,
          patch: update.patch,
        });
      }
      void store.endGesture();
    }
    const labelTransformDrag = labelTransformDragRef.current;
    if (labelTransformDrag && labelTransformDrag.pointerId === event.pointerId) {
      labelTransformDragRef.current = null;
      setDragging(false);
      setGuides([]);
      if (pendingLabelTransform) {
        void useAppStore
          .getState()
          .gestureAction({
            type: "updateLabel",
            id: pendingLabelTransform.id,
            patch: pendingLabelTransform.patch,
          });
      }
      void useAppStore.getState().endGesture();
    }
    const drag = dragRef.current;
    if (drag && drag.pointerId === event.pointerId) {
      dragRef.current = null;
      setDragging(false);
      setGuides([]);
      const isGroupDrag = drag.labelMembers.length > 0 || drag.members.length > 1;
      if (isGroupDrag && drag.startWorld) {
        const movedParts = (pending?.updates ?? []).some((update) => {
          const member = drag.members.find(
            (candidate) => candidate.id === update.id,
          );
          if (!member) {
            return false;
          }
          return (
            Math.abs((update.patch.x ?? member.startX) - member.startX) >
              1e-6 ||
            Math.abs((update.patch.z ?? member.startZ) - member.startZ) >
              1e-6
          );
        });
        const movedLabels = (pending?.labelUpdates ?? []).some((update) => {
          const member = drag.labelMembers.find(
            (candidate) => candidate.id === update.id,
          );
          if (!member) {
            return false;
          }
          return (
            Math.abs(update.x - member.startX) > 1e-6 ||
            Math.abs(update.z - member.startZ) > 1e-6
          );
        });
        const moved = movedParts || movedLabels;
        const store = useAppStore.getState();
        if (moved) {
          if (pending?.updates && pending.updates.length > 0) {
            void store.gestureAction({ type: "updateParts", updates: pending.updates });
          }
          for (const update of pending?.labelUpdates ?? []) {
            void store.gestureAction({
              type: "updateLabel",
              id: update.id,
              patch: { x: update.x, z: update.z },
            });
          }
        } else if (drag.collapseToIdOnClick) {
          store.select(
            drag.kind === "Label"
              ? { kind: "label", id: drag.id }
              : { kind: "part", id: drag.id },
          );
        }
        void store.endGesture();
        return;
      }
      if (drag.kind !== "Label" && pending) {
        void useAppStore
          .getState()
          .gestureAction({ type: "movePart", id: drag.id, x: pending.x, z: pending.z });
      }
      void useAppStore.getState().endGesture();
    }
  };

  useEffect(() => {
    return () => abortDrag();
  }, [abortDrag]);

  if (!project) {
    return null;
  }

  const frameW = fitW * zoom;
  const frameH = frameW / PREVIEW_ASPECT;
  const frameLeft = (viewportSize.width - frameW) / 2;
  const frameTop = (viewportSize.height - frameH) / 2;

  const layerFlags = effectiveLayerFlags(project);
  /* Selection rectangles project each selected part's oriented footprint
     corners through the 3D camera, so they follow perspective. */
  const selectionBoxes: SelectionBox[] = [];
  if (meta?.camera) {
    const cam = meta.camera;
    for (const target of selectionLeafRefs(project, selection)) {
      if (target.kind === "part") {
        const part = project.parts.find((candidate) => candidate.id === target.id);
        if (!part || layerFlags.hiddenParts.has(part.id)) {
          continue;
        }
        const corners = partSelectionScreenCorners(part, project.enclosure, cam);
        if (corners) {
          selectionBoxes.push({
            id: part.id,
            kind: "part",
            corners,
            state: layerFlags.lockedParts.has(part.id)
              ? undefined
              : partStateDescriptor(part) ?? undefined,
          });
        }
        continue;
      }
      if (target.kind !== "label") {
        continue;
      }
      const label = project.labels.find((candidate) => candidate.id === target.id);
      if (!label || layerFlags.hiddenLabels.has(label.id)) {
        continue;
      }
      const projected = labelSelectionWorldCorners(
        label,
        project.enclosure,
        label.x,
        label.z,
      ).map((point) => projectCamera(cam, point));
      if (projected.every((point) => point !== null)) {
        selectionBoxes.push({
          id: label.id,
          kind: "label",
          corners: projected.map((point) => ({
            x: point!.u * LOGICAL_WIDTH,
            y: point!.v * LOGICAL_HEIGHT,
          })),
        });
      }
    }
  }

  const visibleLabels = meta ? meta.labels.filter((label) => label.visible) : [];
  const visibleAssets = meta?.assets
    ? meta.assets.filter((asset) => asset.visible && asset.data_url)
    : [];
  const hints = stageHintsFor({ selection, viewMode: "3d", project });
  const renderMs = meta ? Math.max(0, Math.round(meta.render_ms)) : null;

  const enclosure = project.enclosure;
  const labelsById = new Map(project.labels.map((label) => [label.id, label]));
  const partsById = new Map(project.parts.map((part) => [part.id, part]));
  let guideProjector:
    | ((x: number, z: number) => { x: number; y: number } | null)
    | null = null;
  let gridProjector:
    | ((x: number, z: number) => { x: number; y: number } | null)
    | null = null;
  let gridFaceScale = 0;
  let gridFrameScale = { x: 0, y: 0 };
  if (meta?.camera) {
    const cam = meta.camera;
    guideProjector = (x, z) => {
      const projected = projectCamera(cam, [x, enclosure.h, z]);
      return projected
        ? { x: projected.u * LOGICAL_WIDTH, y: projected.v * LOGICAL_HEIGHT }
        : null;
    };
    gridProjector = (x, z) => {
      const projected = projectCamera(cam, [x, enclosure.h, z]);
      return projected
        ? {
            x: frameLeft + projected.u * frameW,
            y: frameTop + projected.v * frameH,
          }
        : null;
    };
    const tl = gridProjector(-enclosure.w / 2, -enclosure.d / 2);
    const tr = gridProjector(enclosure.w / 2, -enclosure.d / 2);
    const bl = gridProjector(-enclosure.w / 2, enclosure.d / 2);
    if (tl && tr && bl) {
      const pxPerMmX = Math.hypot(tr.x - tl.x, tr.y - tl.y) / Math.max(1, enclosure.w);
      const pxPerMmZ = Math.hypot(bl.x - tl.x, bl.y - tl.y) / Math.max(1, enclosure.d);
      gridFaceScale = Math.min(pxPerMmX, pxPerMmZ);
    }
    // The camera's orthographic half extents describe the target-plane span in
    // millimetres, even when the view uses perspective projection.
    const worldWidth = 2 * (cam.ortho_half_w ?? 0);
    const worldHeight = 2 * (cam.ortho_half_h ?? 0);
    gridFrameScale = {
      x: worldWidth > 1e-6 ? frameW / worldWidth : 0,
      y: worldHeight > 1e-6 ? frameH / worldHeight : 0,
    };
  }

  const lights = (project.lights ?? []).filter(
    (light) => !layerFlags.hiddenLights.has(light.id),
  );
  const lightProjector = makePointProjector(meta?.camera ?? null);
  const snapToAxis = (dir: AxisDir): void => {
    const view = AXIS_VIEWS[dir];
    useAppStore.getState().setOrbit(view.yaw, view.pitch);
  };

  return (
    <section className="dock stage-card" aria-label="Preview">
      <header className="dock-head stage-head">
        <h2 className="dock-title">
          <span className="dock-title-icon">
            <IconCube size={13} />
          </span>
          {PREVIEW_TITLE}
        </h2>
        <div className="stage-head-right">
          {renderMs !== null && (
            <span className="stage-timing" title="Rasterizer time for the last preview frame">
              {renderMs} ms
            </span>
          )}
          <IconSpinner
            size={13}
            className={clsx("stage-spinner", !rendering && "is-idle")}
          />
        </div>
      </header>

      <div
        className={clsx("stage-viewport", gridRulerEnabled && "has-grid-ruler")}
        ref={viewportRef}
      >
        <div
          ref={frameRef}
          className={clsx(
            "stage-frame is-3d",
            dragging && "is-dragging",
            orbiting && "is-orbiting",
            !hasFrame && "is-pending",
            !showBackground && "has-no-background",
          )}
          style={{
            width: frameW > 0 ? `${frameW}px` : undefined,
            height: frameH > 0 ? `${frameH}px` : undefined,
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onContextMenu={(event) => event.preventDefault()}
        >
          <canvas ref={canvasRef} className="stage-canvas" />

          {selectionBoxes.length > 0 && (
            <svg
              className="stage-ring"
              viewBox={`0 0 ${LOGICAL_WIDTH} ${LOGICAL_HEIGHT}`}
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <PartSelectionOverlay
                boxes={selectionBoxes}
                forceGroupFrame={selection.kind === "group"}
                onCornerPointerDown={(event, box, corner) =>
                  box.kind === "label"
                    ? beginLabelTransform(event, box.id, "resize", corner)
                    : beginPartTransform(event, box.id, "resize", corner)
                }
                onRotatePointerDown={(event, box) =>
                  box.kind === "label"
                    ? beginLabelTransform(event, box.id, "rotate")
                    : beginPartTransform(event, box.id, "rotate")
                }
                onGroupCornerPointerDown={(event, corner) =>
                  beginGroupTransform(event, "resize", corner)
                }
                onGroupRotatePointerDown={(event) =>
                  beginGroupTransform(event, "rotate")
                }
                onToggleState={togglePartState}
                onValueStart={beginValueState}
                onValueInput={inputValueState}
                onValueCommit={commitValueState}
              />
            </svg>
          )}

          {lightProjector && lights.length > 0 && (
            <svg
              className="stage-ring stage-lights"
              viewBox={`0 0 ${LOGICAL_WIDTH} ${LOGICAL_HEIGHT}`}
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {lights.map((light: Light) => (
                <LightGizmo
                  key={light.id}
                  light={light}
                  selected={selection.kind === "light" && selection.id === light.id}
                  projector={lightProjector}
                />
              ))}
            </svg>
          )}

          {guideProjector && <SnapGuides guides={guides} project={guideProjector} />}

          {marquee && <SelectionMarquee box={marquee} />}

          {frameW > 0 && visibleAssets.length > 0 && (
            <div className="stage-labels" aria-hidden="true">
              {visibleAssets.map((asset) => {
                const source = partsById.get(asset.id);
                const interactive =
                  !!source &&
                  source.kind === "Asset" &&
                  !layerFlags.hiddenParts.has(asset.id) &&
                  !layerFlags.lockedParts.has(asset.id);
                return (
                  <img
                    key={`asset-${asset.id}`}
                    className={clsx("stage-asset", interactive && "is-interactive")}
                    data-asset-id={source ? asset.id : undefined}
                    src={asset.data_url}
                    alt=""
                    draggable={false}
                    style={{
                      left: `${asset.u * 100}%`,
                      top: `${asset.v * 100}%`,
                      width: `${asset.w_rel * frameW}px`,
                      height: `${asset.h_rel * frameW}px`,
                      transform: assetOverlayTransform(
                        asset,
                        meta?.camera ?? null,
                        enclosure,
                        frameW,
                        frameH,
                      ),
                      transformOrigin: "center",
                    }}
                  />
                );
              })}
            </div>
          )}

          {frameW > 0 && visibleLabels.length > 0 && (
            <div className="stage-labels" aria-hidden="true">
              {visibleLabels.map((label) => {
                const source = labelsById.get(label.id);
                const typo = source ?? label;
                const align = labelTextAlign(typo);
                const interactive =
                  !!source &&
                  !layerFlags.hiddenLabels.has(label.id) &&
                  !layerFlags.lockedLabels.has(label.id);
                return (
                  <span
                    key={label.id}
                    className={clsx("stage-label", interactive && "is-interactive")}
                    data-label-id={source ? label.id : undefined}
                    style={{
                      left: `${label.u * 100}%`,
                      top: `${label.v * 100}%`,
                      fontSize: `${label.font_rel * frameW}px`,
                      ...(gradientTextStyle(source?.gradient) ?? {
                        color: rgbCss(label.color),
                      }),
                      ...labelTypographyStyle(typo),
                      transform: labelOverlayTransform(
                        label,
                        meta?.camera ?? null,
                        enclosure,
                        frameW,
                        frameH,
                        align,
                      ),
                      transformOrigin: labelTransformOrigin(align),
                    }}
                  >
                    {label.text}
                  </span>
                );
              })}
            </div>
          )}

          {!hasFrame && <div className="stage-empty">{CANVAS_RENDERING}</div>}
        </div>

        {gridRulerEnabled &&
          gridProjector &&
          gridFaceScale > 0 &&
          gridFrameScale.x > 0 &&
          gridFrameScale.y > 0 &&
          viewportSize.width > 0 &&
          viewportSize.height > 0 && (
            <svg className="stage-grid-ruler" aria-hidden="true">
              <GridRuler
                enclosure={enclosure}
                project={gridProjector}
                scale={gridFaceScale}
                frameScale={gridFrameScale}
                width={viewportSize.width}
                height={viewportSize.height}
              />
            </svg>
          )}

        <AxisGizmo yaw={orbitYaw} pitch={orbitPitch} onSnap={snapToAxis} />

        <StageHintBar hints={hints} />

        <div className="stage-zoom" role="group" aria-label="Zoom">
          <IconButton
            label="Zoom out"
            title={commandHint("view.zoomOut")}
            size="sm"
            onClick={() => runCommand("view.zoomOut")}
          >
            <IconMinus size={14} />
          </IconButton>
          <span className="stage-zoom-value" title="Current zoom">
            {Math.round(zoom * 100)}%
          </span>
          <IconButton
            label="Zoom in"
            title={commandHint("view.zoomIn")}
            size="sm"
            onClick={() => runCommand("view.zoomIn")}
          >
            <IconPlus size={14} />
          </IconButton>
          <span className="stage-zoom-rule" aria-hidden="true" />
          <button
            type="button"
            className="stage-fit"
            title={commandHint("view.fit")}
            onClick={() => runCommand("view.fit")}
          >
            <IconFit size={14} />
            <span>Fit</span>
          </button>
          <span className="stage-zoom-rule" aria-hidden="true" />
          <button
            type="button"
            className="stage-fit stage-snap"
            aria-pressed={gridRulerEnabled}
            title={STAGE_GRID_RULER_HINT}
            onClick={() => runCommand("view.gridRuler")}
          >
            <IconGrid size={14} />
            <span>{STAGE_GRID_RULER}</span>
          </button>
          <button
            type="button"
            className="stage-fit stage-snap"
            aria-pressed={snapEnabled}
            title={STAGE_SNAP_HINT}
            onClick={() => runCommand("view.snap")}
          >
            <IconMagnet size={14} />
            <span>{STAGE_SNAP}</span>
          </button>
          <span className="stage-zoom-rule" aria-hidden="true" />
          <button
            type="button"
            className="stage-fit stage-snap"
            aria-pressed={orthographic}
            title={STAGE_ORTHO_HINT}
            onClick={() =>
              useAppStore
                .getState()
                .setProjection(orthographic ? "perspective" : "orthographic")
            }
          >
            <IconOrtho size={14} />
            <span>{STAGE_ORTHO}</span>
          </button>
          <span className="stage-zoom-rule" aria-hidden="true" />
          <button
            type="button"
            className="stage-fit"
            title={STAGE_RESET_VIEW_HINT}
            onClick={() => runCommand("view.reset")}
          >
            <IconReset size={14} />
            <span>{STAGE_RESET_VIEW}</span>
          </button>
        </div>
      </div>
    </section>
  );
}

export function CanvasStage() {
  const viewMode = useAppStore((s) => s.viewMode);
  if (viewMode === "fast") {
    return <FastStage />;
  }
  return <RasterStage />;
}
