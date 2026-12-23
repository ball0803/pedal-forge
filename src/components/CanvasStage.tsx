import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import clsx from "clsx";
import { ipc } from "@/lib/ipc";
import { resolveBackground } from "@/lib/background";
import { runCommand } from "@/lib/commands";
import { clamp, partCenterMm, toErrorMessage } from "@/lib/format";
import {
  makePointProjector,
  projectCamera,
  unprojectToTopPlane,
  unprojectToWallPlane,
} from "@/lib/cameraMath";
import type { Vec3 } from "@/lib/vec3";
import { stageHintsFor } from "@/lib/hints";
import {
  CANVAS_RENDERING,
  STAGE_ORTHO,
  STAGE_ORTHO_HINT,
  STAGE_RESET_VIEW,
  STAGE_RESET_VIEW_HINT,
} from "@/lib/labels";
import { labelTextAlign } from "@/lib/labelStyle";
import { AXIS_VIEWS, type AxisDir } from "@/lib/viewAxes";
import { clampPartPosition } from "@/lib/partGeometry";
import { jackPlacement, jackWall } from "@/lib/jackPlacement";
import {
  boundingCorners,
  jackSelectionWorldCorners,
  partResizePatch,
  partSelectionTopCorners,
  partStateDescriptor,
  partUnrotatedHalfExtents,
  snapPartRotation,
  withClampedPosition,
} from "@/lib/partTransform";
import {
  assetOverlayTransform,
  labelSelectionWorldCorners,
  labelTopY,
  type LabelTransformPatch,
} from "@/lib/labelTransform";
import {
  activePointerDrag,
  baseMoveDragFields,
  beginDragUi,
  beginStagePointerDown,
  buildPartUpdatesAction,
  cancelPendingFrame,
  capturePointer,
  createBeginLabelTransformHandler,
  createGroupTransformDragInfo,
  currentFrameTarget,
  currentGroupTransformSelection,
  currentPartTarget,
  draggedTargetSelection,
  drawPixelsToCanvas,
  endDragUi,
  eventTargetId,
  filterApplicablePartUpdates,
  finishMarqueeDrag,
  flushPendingLightGesture,
  frameStagePoint,
  handleStagePointerMove,
  lightMovePatch,
  partValueUpdates,
  pointerDragMetrics,
  prepareMoveDrag,
  primePartTargetDrag,
  queueAnimationFrame,
  queueMoveFrame,
  releasePointerCapture,
  rotationDeltaDeg,
  samePartIds,
  snapEnabledForEvent,
  startLabelPointerDrag,
  startLightDragUi,
  startMarqueeDrag,
  togglePartStateUpdates,
  type GroupTransformDragInfo,
  type LabelTransformDragInfo,
  type LightDragInfo,
  type MarqueeDragInfo,
  type OrbitDragInfo,
  type PartLabelTransformStartHandler,
  type TransformStartHandler,
  type PendingLabelMove,
  type PendingLightPatch,
  type PendingMove,
  type RasterDragInfo,
} from "@/lib/stageDrag";
import {
  marqueeHitTargets,
  pickPartByScore,
  pickPointerLight,
  sliderHitScore,
} from "@/lib/stageHitTest";
import {
  effectiveLayerFlags,
  selectionLeafRefs,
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
  type Part,
  type PartPatch,
  type PartUpdate,
  type PreviewFrame,
  type PreviewMeta,
  type Project,
  type LayerRef,
} from "@/lib/types";
import { componentDef } from "@/lib/components";
import { useAppStore } from "@/state/store";
import { IconOrtho, IconReset, IconSpinner } from "./icons";
import { AxisGizmo } from "./AxisGizmo";
import { FastStage } from "./FastStage";
import { GridRuler } from "./GridRuler";
import { StageHeader, StageFooter } from "./StageChrome";
import {
  StageFrame,
  StageLabelLayer,
  StageViewport,
} from "./StageLayout";
import {
  useStageMountCleanup,
  useStagePointResolver,
  useStageViewportFit,
  useStageWheelZoom,
} from "./stageHooks";
import { LightGizmo } from "./LightGizmo";
import {
  PartSelectionOverlay,
  type SelectionBox,
} from "./PartSelectionOverlay";
import { SelectionMarquee, type MarqueeBox } from "./SelectionMarquee";
import { SnapGuides } from "./SnapGuides";

const DRAFT_DEBOUNCE_MS = 220;
/** Degrees of orbit per pixel dragged in the 3D preview. */
const ORBIT_DEG_PER_PX = 0.45;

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

interface RasterPendingMove extends PendingMove {
  x: number;
  z: number;
  /** Absolute positions for a multi-part move. */
  updates?: PartUpdate[];
  /** Absolute positions for labels moving with the selection. */
  labelUpdates?: PendingLabelMove[];
}

interface RasterTransformDragInfo {
  id: number;
  mode: "resize" | "rotate";
  pointerId: number;
  corner: number;
  startPart: Part;
  plane: "top" | "side";
  startCenter: { a: number; b: number };
  startDistance: number;
  startAngle: number;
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
    radius = Math.max(8, partUnrotatedHalfExtents(part).hx);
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
  const worldTop = unprojectToTopPlane(cam, u, v, project.enclosure.h);
  const best = pickPartByScore(project, flags, (part) => {
    if (part.kind === "Slider") {
      return worldTop
        ? sliderHitScore(part, worldTop.x, worldTop.z, {
            x: part.x,
            z: part.z,
          })
        : null;
    }
    const { center, radius } = partAnchorWorld(part, project.enclosure);
    const projected = projectCamera(cam, center);
    if (!projected) {
      return null;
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
    const distPx = Math.hypot(
      (u - projected.u) * rect.width,
      (v - projected.v) * rect.height,
    );
    if (distPx > radiusPx + 4) {
      return null;
    }
    return worldTop ? distPx / radiusPx : null;
  });
  if (!best || !worldTop) {
    return null;
  }
  return { id: best.id, x: worldTop.x, z: worldTop.z };
}

/** Visible, unlocked parts and labels whose projected centre falls inside a box-selection rectangle. */
function marqueeTargets(
  project: Project,
  cam: CameraMeta,
  box: MarqueeBox,
): LayerRef[] {
  const labelY = labelTopY(project.enclosure);
  return marqueeHitTargets(
    project,
    box,
    (part) => {
      const { center } = partAnchorWorld(part, project.enclosure);
      const projected = projectCamera(cam, center);
      return projected
        ? { x: projected.u * LOGICAL_WIDTH, y: projected.v * LOGICAL_HEIGHT }
        : null;
    },
    (label) => {
      const projected = projectCamera(cam, [label.x, labelY, label.z]);
      return projected
        ? { x: projected.u * LOGICAL_WIDTH, y: projected.v * LOGICAL_HEIGHT }
        : null;
    },
  );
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

  const { fitW, viewportSize } = useStageViewportFit(viewportRef);
  useStageWheelZoom(viewportRef);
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
  const dragRef = useRef<RasterDragInfo | null>(null);
  const lightDragRef = useRef<LightDragInfo | null>(null);
  const orbitDragRef = useRef<OrbitDragInfo | null>(null);
  const marqueeDragRef = useRef<MarqueeDragInfo | null>(null);
  const transformDragRef = useRef<RasterTransformDragInfo | null>(null);
  const groupTransformDragRef = useRef<GroupTransformDragInfo | null>(null);
  const labelTransformDragRef = useRef<LabelTransformDragInfo | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingMoveRef = useRef<RasterPendingMove | null>(null);
  const pendingLightRef = useRef<PendingLightPatch | null>(null);
  const pendingTransformRef = useRef<{ id: number; patch: PartPatch } | null>(null);
  const pendingGroupTransformRef = useRef<PartUpdate[] | null>(null);
  const pendingGroupLabelTransformRef = useRef<LabelTransformPatch[] | null>(null);
  const pendingLabelTransformRef = useRef<{ id: number; patch: LabelPatch } | null>(null);
  const valueDragIdsRef = useRef<number[] | null>(null);
  const pendingStateValueRef = useRef<{ ids: number[]; value: number } | null>(null);
  const stateRafRef = useRef<number | null>(null);

  useStageMountCleanup(mountedRef, rafRef);

  /* Map screen points on the preview frame onto the enclosure top face. */
  useStagePointResolver(frameRef, (current, u, v) => {
    const cam = metaRef.current?.camera ?? null;
    if (!cam) {
      return null;
    }
    return unprojectToTopPlane(cam, u, v, current.enclosure.h);
  });

  const drawFrame = useCallback((frame: PreviewFrame, rev: number): void => {
    const nextMeta = frame.meta;
    try {
      if (!drawPixelsToCanvas(canvasRef.current, nextMeta.width, nextMeta.height, frame.pixels, false)) return;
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
    cancelPendingFrame(rafRef);
    pendingMoveRef.current = null;
    pendingLightRef.current = null;
    pendingTransformRef.current = null;
    pendingGroupTransformRef.current = null;
    pendingGroupLabelTransformRef.current = null;
    pendingLabelTransformRef.current = null;
    cancelPendingFrame(stateRafRef);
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
    endDragUi(setGuides, setDragging);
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

  const beginPartTransform: PartLabelTransformStartHandler = (event, id, mode, corner = 0) => {
    const target = currentPartTarget(frameRef.current, id);
    const cam = metaRef.current?.camera ?? null;
    if (!target || !cam) {
      return;
    }
    const { frame, project: current, rect, part } = target;
    const { u, v } = frameStagePoint(rect, event.clientX, event.clientY);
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
    capturePointer(frame, event.pointerId);
    const store = useAppStore.getState();
    store.select({ kind: "part", id });
    transformDragRef.current = {
      id,
      mode,
      pointerId: event.pointerId,
      corner,
      startPart: part,
      plane,
      startCenter: center,
      ...pointerDragMetrics(point.a - center.a, point.b - center.b),
    };
    pendingTransformRef.current = null;
    store.beginGesture();
    beginDragUi(setGuides, setDragging);
  };

  const beginGroupTransform: TransformStartHandler = (event, mode, corner = 0) => {
    const cam = metaRef.current?.camera ?? null;
    const start = currentGroupTransformSelection(frameRef.current);
    if (!start || !cam) {
      return;
    }
    const { target, selection } = start;
    const { frame, project: current, rect } = target;
    const store = useAppStore.getState();
    const { parts, labels } = selection;
    const { u, v } = frameStagePoint(rect, event.clientX, event.clientY);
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
    let center = selection.center;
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
    capturePointer(frame, event.pointerId);
    groupTransformDragRef.current = createGroupTransformDragInfo(event, mode, corner, selection, center, point);
    pendingGroupTransformRef.current = null;
    pendingGroupLabelTransformRef.current = null;
    store.beginGesture();
    beginDragUi(setGuides, setDragging);
  };

  const dispatchPartStateUpdates = (updates: PartUpdate[]): void => {
    const store = useAppStore.getState();
    const current = store.project; if (!current) return;
    const action = buildPartUpdatesAction(
      filterApplicablePartUpdates(current, updates),
    );
    if (action) {
      void store.dispatch(action);
    }
  };

  const togglePartState = (ids: number[]): void => {
    const project = useAppStore.getState().project;
    if (!project) {
      return;
    }
    const updates = togglePartStateUpdates(project, ids);
    if (updates) {
      dispatchPartStateUpdates(updates);
    }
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
    queueAnimationFrame(stateRafRef, () => {
      const pending = pendingStateValueRef.current;
      pendingStateValueRef.current = null;
      if (!pending) {
        return;
      }
      const updates = partValueUpdates(pending.ids, pending.value);
      const action = buildPartUpdatesAction(updates);
      if (action) {
        void useAppStore.getState().gestureAction(action);
      }
    });
  };

  const commitValueState = (ids: number[], value: number): void => {
    if (valueDragIdsRef.current && samePartIds(valueDragIdsRef.current, ids)) {
      valueDragIdsRef.current = null;
      cancelPendingFrame(stateRafRef);
      pendingStateValueRef.current = null;
      const store = useAppStore.getState();
      const updates = partValueUpdates(ids, value);
      const action = buildPartUpdatesAction(updates);
      if (action) {
        void store.gestureAction(action);
      }
      void store.endGesture();
    } else {
      dispatchPartStateUpdates(partValueUpdates(ids, value));
    }
  };

  const beginLabelTransform: PartLabelTransformStartHandler = createBeginLabelTransformHandler(frameRef, labelTransformDragRef, (current, _label, u, v) => {
      const cam = metaRef.current?.camera ?? null;
      if (!cam) {
        return null;
      }
      const hit = unprojectToTopPlane(cam, u, v, labelTopY(current.enclosure));
      return hit ? { x: hit.x, z: hit.z } : null;
    },
    true,
    () => {
      pendingLabelTransformRef.current = null;
      useAppStore.getState().beginGesture();
      beginDragUi(setGuides, setDragging);
    },
  );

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
    const resolved = prepareMoveDrag(current, store.selection, primary, pointerWorld !== null);
    dragRef.current = {
      ...baseMoveDragFields(primary, pointerId, resolved),
      offX: primary.kind === "part" ? primary.offX : 0,
      offZ: primary.kind === "part" ? primary.offZ : 0,
      origCx: primary.kind === "part" ? primary.origCx : primary.label.x,
      origCz: primary.kind === "part" ? primary.origCz : primary.label.z,
      ...(pointerWorld ? { startWorld: pointerWorld } : {}),
    };
    store.beginGesture();
    beginDragUi(setGuides, setDragging);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 && event.button !== 2) {
      return;
    }
    const pointer = beginStagePointerDown(frameRef.current, event);
    if (!pointer) return;
    const { frame, project: current, rect, u, v, flags } = pointer;
    // Right-drag orbits the view, regardless of what sits under the pointer.
    if (event.button === 2) {
      event.preventDefault();
      capturePointer(frame, event.pointerId);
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

    // Labels are rendered above the raster/svg layers; pick the label span the
    // pointer actually landed on before falling through to lights and parts.
    if (startLabelPointerDrag(event, frame, current, flags, (label) => {
      const cam = metaRef.current?.camera ?? null;
      const world = cam
        ? unprojectToTopPlane(cam, u, v, labelTopY(current.enclosure))
        : null;
      startMoveDrag({ kind: "label", label }, event.pointerId, world);
    })) return;

    // Asset images are interactive HTML overlays; clicking one selects and
    // drags its part using the exact image bounds even under perspective.
    const assetId = eventTargetId(event, "[data-asset-id]", "data-asset-id");
    const assetPart =
      assetId === null
        ? undefined
        : current.parts.find((candidate) => candidate.id === assetId);
    if (
      assetPart &&
      !flags.hiddenParts.has(assetPart.id) &&
      !flags.lockedParts.has(assetPart.id)
    ) {
      if (!primePartTargetDrag(event, frame, current, assetPart.id)) {
        return;
      }
      const cam = metaRef.current?.camera ?? null;
      const world = cam
        ? unprojectToTopPlane(cam, u, v, current.enclosure.h)
        : null;
      const { center } = partAnchorWorld(assetPart, current.enclosure);
      const centre = partCenterMm(assetPart, current.enclosure);
      startMoveDrag(
        {
          kind: "part",
          part: assetPart,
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

    // Light gizmos sit on top of the scene: pick them before parts / marquee.
    const lightProjector = makePointProjector(metaRef.current?.camera ?? null);
    const lightHit = lightProjector
      ? pickPointerLight(
          current,
          flags,
          lightProjector,
          u,
          v,
          useAppStore.getState().selection,
        )
      : null;
    if (lightHit) {
      const { light, mode } = lightHit;
      let offX = 0;
      let offZ = 0;
      if (mode === "move") {
        const cam = metaRef.current?.camera ?? null;
        const world = cam ? unprojectToTopPlane(cam, u, v, light.y) : null;
        if (world) {
          offX = world.x - light.x;
          offZ = world.z - light.z;
        }
      }
      startLightDragUi(event, frame, lightDragRef, light, mode, offX, offZ, setGuides, setDragging);
      return;
    }

    const cam = metaRef.current?.camera ?? null;
    const hit = cam ? pick3d(current, cam, u, v, rect) : null;
    if (hit) {
      const part = current.parts.find((candidate) => candidate.id === hit.id);
      if (!part) {
        return;
      }
      if (!primePartTargetDrag(event, frame, current, part.id)) {
        return;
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
    startMarqueeDrag(event, frame, u, v, marqueeDragRef, setMarquee);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const target = currentFrameTarget(frameRef.current); if (!target) return;
    const { project: current, rect } = target;
    if (handleStagePointerMove({
      event, project: current, rect, labelDragRef: labelTransformDragRef,
        groupDragRef: groupTransformDragRef, snap: snapEnabledForEvent(event),
        resolveLabelPoint: () => {
          const cam = metaRef.current?.camera ?? null;
          if (!cam) return null;
          const { u, v } = frameStagePoint(rect, event.clientX, event.clientY);
          const hit = unprojectToTopPlane(cam, u, v, labelTopY(current.enclosure));
          return hit ? { x: hit.x, z: hit.z } : null;
        },
        resolveGroupPoint: () => {
          const cam = metaRef.current?.camera ?? null;
          if (!cam) return null;
          const { u, v } = frameStagePoint(rect, event.clientX, event.clientY);
          return unprojectToTopPlane(cam, u, v, current.enclosure.h);
        },
        onLabelPatch: (drag, patch) => {
          pendingLabelTransformRef.current = { id: drag.id, patch };
          queueAnimationFrame(rafRef, () => {
            const pending = pendingLabelTransformRef.current;
            pendingLabelTransformRef.current = null;
            if (!pending) return;
            void useAppStore
              .getState()
              .gestureAction({ type: "updateLabel", id: pending.id, patch: pending.patch });
          });
        },
        onBetweenLabelAndGroup: () => {
          const transformDrag = activePointerDrag(transformDragRef.current, event);
          if (!transformDrag) return false;
          const cam = metaRef.current?.camera ?? null;
          if (!cam) return true;
          const { u, v } = frameStagePoint(rect, event.clientX, event.clientY);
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
          if (!point) return true;
          let patch: PartPatch;
          if (transformDrag.mode === "rotate") {
            const angle = Math.atan2(
              point.b - transformDrag.startCenter.b,
              point.a - transformDrag.startCenter.a,
            );
            const deltaDeg = rotationDeltaDeg(angle, transformDrag.startAngle);
            const snap = snapEnabledForEvent(event);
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
          queueAnimationFrame(rafRef, () => {
            const pending = pendingTransformRef.current;
            pendingTransformRef.current = null;
            if (!pending) return;
            void useAppStore
              .getState()
              .gestureAction({ type: "updatePart", id: pending.id, patch: pending.patch });
          });
          return true;
        },
        onGroupUpdates: (updates, labelUpdates) => {
          pendingGroupTransformRef.current = updates.length > 0 ? updates : null;
          pendingGroupLabelTransformRef.current =
            labelUpdates.length > 0 ? labelUpdates : null;
          queueAnimationFrame(rafRef, () => {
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
        },
        enclosure: current.enclosure, marqueeDragRef, setMarquee,
        lightDragRef, pendingLightRef, rafRef,
        lightMovePatch: (light, lightDrag) => {
          const { u, v } = frameStagePoint(rect, event.clientX, event.clientY);
          const cam = metaRef.current?.camera ?? null;
          const world = cam
            ? unprojectToTopPlane(cam, u, v, light.y)
            : null;
          return world ? lightMovePatch(lightDrag, world.x, world.z) : null;
        },
        activeLightRef: lightDragRef,
      })) return;
    const orbitDrag = activePointerDrag(orbitDragRef.current, event);
    if (orbitDrag) {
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
    const drag = activePointerDrag(dragRef.current, event);
    if (!drag) return;
    const { u, v } = frameStagePoint(rect, event.clientX, event.clientY);
    const cam = metaRef.current?.camera ?? null;
    const world = cam
      ? unprojectToTopPlane(
          cam,
          u,
          v,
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
      queueMoveFrame(rafRef, pendingMoveRef, dragRef, (move) => {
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
    queueMoveFrame(rafRef, pendingMoveRef, dragRef, (move, active) => {
      setGuides(move.guides);
      void useAppStore
        .getState()
        .gestureAction({ type: "movePart", id: active.id, x: move.x, z: move.z });
    });
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>): void => { cancelPendingFrame(rafRef);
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
    if (
      finishMarqueeDrag(event, marqueeDragRef, frameRef, setMarquee, (current, box) => {
        const cam = metaRef.current?.camera ?? null;
        return cam ? marqueeTargets(current, cam, box) : [];
      })
    ) {
      return;
    }
    releasePointerCapture(frameRef.current, event.pointerId);
    const orbit = activePointerDrag(orbitDragRef.current, event);
    if (orbit) {
      orbitDragRef.current = null;
      setOrbiting(false);
    }
    const lightDrag = activePointerDrag(lightDragRef.current, event); if (lightDrag) {
      lightDragRef.current = null;
      endDragUi(setGuides, setDragging);
      flushPendingLightGesture(pendingLight);
    }
    const transformDrag = activePointerDrag(transformDragRef.current, event);
    if (transformDrag) {
      transformDragRef.current = null;
      endDragUi(setGuides, setDragging);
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
    const groupTransformDrag = activePointerDrag(groupTransformDragRef.current, event);
    if (groupTransformDrag) {
      groupTransformDragRef.current = null;
      endDragUi(setGuides, setDragging);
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
    const labelTransformDrag = activePointerDrag(labelTransformDragRef.current, event);
    if (labelTransformDrag) {
      labelTransformDragRef.current = null;
      endDragUi(setGuides, setDragging);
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
    const drag = activePointerDrag(dragRef.current, event);
    if (drag) {
      dragRef.current = null;
      endDragUi(setGuides, setDragging);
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
          store.select(draggedTargetSelection(drag));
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

  if (!project) return null;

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
      <StageHeader>
        {renderMs !== null && (
          <span className="stage-timing" title="Rasterizer time for the last preview frame">
            {renderMs} ms
          </span>
        )}
        <IconSpinner
          size={13}
          className={clsx("stage-spinner", !rendering && "is-idle")}
        />
      </StageHeader>

      <StageViewport viewportRef={viewportRef} gridRulerEnabled={gridRulerEnabled}>
        <StageFrame
          frameRef={frameRef}
          variantClassName="is-3d"
          dragging={dragging}
          orbiting={orbiting}
          pending={!hasFrame}
          showBackground={showBackground}
          frameW={frameW}
          frameH={frameH}
          onPointerDown={handlePointerDown} onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd} onPointerCancel={handlePointerEnd}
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

          <StageLabelLayer
            labels={visibleLabels.map((label) => {
              const source = labelsById.get(label.id);
              const typo = source ?? label;
              const align = labelTextAlign(typo);
              return {
                id: label.id, text: label.text, u: label.u, v: label.v, fontRel: label.font_rel,
                color: label.color, gradient: source?.gradient, typography: typo, overlay: label, align,
                interactive: !!source && !layerFlags.hiddenLabels.has(label.id) && !layerFlags.lockedLabels.has(label.id),
                sourceId: source ? label.id : undefined,
              };
            })}
            camera={meta?.camera ?? null}
            enclosure={enclosure}
            frameW={frameW}
            frameH={frameH}
          />

          {!hasFrame && <div className="stage-empty">{CANVAS_RENDERING}</div>}
        </StageFrame>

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

        <StageFooter hints={hints} zoom={zoom} gridRulerEnabled={gridRulerEnabled} snapEnabled={snapEnabled}>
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
        </StageFooter>
      </StageViewport>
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
