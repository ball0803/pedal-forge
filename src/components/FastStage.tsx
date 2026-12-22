import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import clsx from "clsx";
import { ipc } from "@/lib/ipc";
import { commandHint, runCommand } from "@/lib/commands";
import { registerStagePointResolver, resolveStagePoint } from "@/lib/stagePoint";
import { backgroundImagePreserveAspect, resolveBackground } from "@/lib/background";
import {
  clamp,
  rgbCss,
  toErrorMessage,
  topPpm,
} from "@/lib/format";
import {
  clampPartPosition,
  knobDiameter,
  partCenter,
  partHalfExtents,
  partScale,
} from "@/lib/partGeometry";
import {
  jackPlacement,
  jackWallRotationDeg,
} from "@/lib/jackPlacement";
import {
  gradientLineForFrame,
  gradientTextStyle,
  mapGradientColors,
  radialGradientForFrame,
  type GradientFrame,
} from "@/lib/gradient";
import {
  SLIDER_VALUE_COARSE_STEP,
  SLIDER_VALUE_STEP,
  applyPartPatch,
  partPatchChanges,
  partSelectionTopCorners,
  partStateDescriptor,
  partTopCenter,
  resizePartsAround,
  rotatePartsAround,
  snapPartRotation,
  stepPartValuePatch,
  type PartTransformMember,
} from "@/lib/partTransform";
import {
  assetOverlayTransform,
  groupRotationDelta,
  labelOverlayTransform,
  labelPatchChanges,
  labelResizePatch,
  labelSelectionTopCorners,
  labelTopCenter,
  labelTransformOrigin,
  resizeLabelsAround,
  rotateLabelsAround,
  selectionGroupTopCenterWithLabels,
  type LabelTransformMember,
  type LabelTransformPatch,
} from "@/lib/labelTransform";
import {
  componentDef,
  sliderGrooveHalfExtents,
  sliderHalfExtents,
} from "@/lib/components";
import { labelTextAlign, labelTypographyStyle } from "@/lib/labelStyle";
import { tintAssetDataUrl } from "@/lib/asset";
import {
  dialScaleGeometry,
  faderScaleGeometry,
  type ScaleGeometry,
} from "@/lib/scales";
import {
  snapLabelMove,
  snapPartMove,
  snapThresholdMm,
  type SnapGuide,
} from "@/lib/snapping";
import {
  effectiveLayerFlags,
  findGroup,
  labelsInDrawOrder,
  layerTargetKey,
  layerUnitRef,
  selectionFromTargets,
  selectionLeafRefs,
  toggleLayerTargetSelection,
} from "@/lib/layers";
import { stageHintsFor } from "@/lib/hints";
import {
  CANVAS_FAST_LABEL,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  MATERIAL_USES_COLOR,
  PREVIEW_TITLE,
  STAGE_FAST_LIVE,
  STAGE_FAST_LIVE_HINT,
  STAGE_GRID_RULER,
  STAGE_GRID_RULER_HINT,
  STAGE_PREVIEW,
  STAGE_PREVIEW_CLOSE,
  STAGE_PREVIEW_HINT,
  STAGE_PREVIEW_LOADING,
  STAGE_PREVIEW_TITLE,
  STAGE_SNAP,
  STAGE_SNAP_HINT,
} from "@/lib/labels";
import {
  FULL_SIZE,
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  PREVIEW_ASPECT,
  type Action,
  type Finish,
  type Gradient,
  type Label,
  type LabelPatch,
  type Light,
  type LightPatch,
  type Part,
  type PartKind,
  type PartUpdate,
  type PreviewFrame,
  type Project,
  type Rgb,
  type LayerRef,
} from "@/lib/types";
import { useAppStore } from "@/state/store";
import { GridRuler } from "./GridRuler";
import { StageHintBar } from "./StageHint";
import { LightGizmo, pickLightGizmo, type PointProjector } from "./LightGizmo";
import {
  PartSelectionOverlay,
  type SelectionBox,
} from "./PartSelectionOverlay";
import { SelectionMarquee, type MarqueeBox } from "./SelectionMarquee";
import { SnapGuides } from "./SnapGuides";
import { IconButton } from "./ui";
import {
  IconCube,
  IconFit,
  IconGrid,
  IconMagnet,
  IconMinus,
  IconPlus,
  IconX,
} from "./icons";

const WHEEL_ZOOM_STEP = 0.1;
const VIEWPORT_MARGIN = 48;
const MIN_FRAME_WIDTH = 160;
/** Pointer travel below this many pixels counts as a click, not a box drag. */
const MARQUEE_CLICK_THRESHOLD_PX = 4;
const FACE_CX = LOGICAL_WIDTH / 2;
const FACE_CY = LOGICAL_HEIGHT / 2;
const RADIAL_GRADIENT_RADIUS = (LOGICAL_WIDTH / Math.SQRT2).toFixed(2);
const RADIAL_GRADIENT_TRANSFORM = `translate(${FACE_CX} ${FACE_CY}) scale(1 ${(
  LOGICAL_HEIGHT / LOGICAL_WIDTH
).toFixed(4)}) translate(${-FACE_CX} ${-FACE_CY})`;

const FINISH_FILL: Record<Finish, string> = {
  Brass: "#b9975a",
  Nickel: "#dbdee0",
  BlackOxide: "#17171a",
};

/** Top-view half extents (mm, unscaled) of each standard footswitch model. */
const FOOTSWITCH_FOOTPRINTS: Readonly<Record<string, { hx: number; hz: number }>> = {
  "3pdt-led-footswitch": { hx: 10.65, hz: 10.65 },
  "3pdt-footswitch": { hx: 6.5, hz: 6.5 },
  "3pdt-nut-footswitch": { hx: 8.5, hz: 8.5 },
  "momentary-footswitch": { hx: 38.5, hz: 49 },
};

const artworkSrcCache = new Map<string, Promise<string>>();

function loadArtworkSrc(file: string): Promise<string> {
  const cached = artworkSrcCache.get(file);
  if (cached) {
    return cached;
  }
  const request = ipc.artworkSrc(file);
  artworkSrcCache.set(file, request);
  request.catch(() => {
    artworkSrcCache.delete(file);
  });
  return request;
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

function pickFast(
  project: Project,
  u: number,
  v: number,
  flags = effectiveLayerFlags(project),
): number | null {
  const enc = project.enclosure;
  const ppm = topPpm(enc);
  const wx = ((u - 0.5) * LOGICAL_WIDTH) / ppm;
  const wz = ((v - 0.5) * LOGICAL_HEIGHT) / ppm;
  let best: { id: number; distance: number } | null = null;
  for (const part of project.parts) {
    if (flags.hiddenParts.has(part.id) || flags.lockedParts.has(part.id)) {
      continue;
    }
    const center = partCenter(part, enc);
    const s = partScale(part);
    const dx = wx - center.x;
    const dz = wz - center.z;
    const rotationRad = ((part.rotation ?? 0) * Math.PI) / 180;
    const cosR = Math.cos(rotationRad);
    const sinR = Math.sin(rotationRad);
    const lx = dx * cosR + dz * sinR;
    const lz = -dx * sinR + dz * cosR;
    if (part.kind === "Slider") {
      const ext = sliderHalfExtents(part) ?? { hx: 8, hz: 36 };
      const halfW = ext.hx + 2;
      const halfL = ext.hz + 2;
      if (Math.abs(lx) > halfW || Math.abs(lz) > halfL) {
        continue;
      }
      const score = Math.max(Math.abs(lx) / halfW, Math.abs(lz) / halfL);
      if (!best || score < best.distance) {
        best = { id: part.id, distance: score };
      }
      continue;
    }
    if (part.kind === "Asset") {
      const halfW = (part.size * Math.max(0.05, part.asset_aspect ?? 1)) * 0.5 + 2;
      const halfL = part.size * 0.5 + 2;
      if (Math.abs(lx) > halfW || Math.abs(lz) > halfL) {
        continue;
      }
      const score = Math.max(Math.abs(lx) / halfW, Math.abs(lz) / halfL);
      if (!best || score < best.distance) {
        best = { id: part.id, distance: score };
      }
      continue;
    }
    let radius: number;
    switch (part.kind) {
      case "Knob":
        radius = knobDiameter(part) * 0.5;
        break;
      case "Footswitch":
        radius = 14 * s;
        break;
      case "Jack":
        radius = 12 * s;
        break;
      case "Toggle":
        radius = 8 * s;
        break;
      case "Led":
        radius = 8;
        break;
    }
    const r = Math.max(radius, 6);
    const distance = Math.hypot(dx, dz);
    if (distance <= r && (!best || distance / r < best.distance)) {
      best = { id: part.id, distance: distance / r };
    }
  }
  return best ? best.id : null;
}

/** Visible, unlocked parts and labels whose fast-layout centre falls inside a box-selection rectangle. */
function fastMarqueeTargets(project: Project, box: MarqueeBox): LayerRef[] {
  const enc = project.enclosure;
  const ppm = topPpm(enc);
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
    const center = partCenter(part, enc);
    const px = FACE_CX + center.x * ppm;
    const py = FACE_CY + center.z * ppm;
    if (inside(px, py)) {
      targets.push({ kind: "part", id: part.id });
    }
  }
  for (const label of project.labels) {
    if (flags.hiddenLabels.has(label.id) || flags.lockedLabels.has(label.id)) {
      continue;
    }
    const px = FACE_CX + label.x * ppm;
    const py = FACE_CY + label.z * ppm;
    if (inside(px, py)) {
      targets.push({ kind: "label", id: label.id });
    }
  }
  return targets;
}

function roundSvgCoordinate(value: number): number {
  return Number(value.toFixed(3));
}

/** Matches the Rust preview's frame-space linear gradient endpoints. */
function linearGradientCoords(angle: number): {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
} {
  const radians = (angle * Math.PI) / 180;
  const sin = Math.sin(radians);
  const cos = Math.cos(radians);
  const denom = Math.max(Math.abs(sin) + Math.abs(cos), 1e-6);
  const dx = sin / (2 * denom);
  const dy = cos / (2 * denom);
  return {
    x1: roundSvgCoordinate(FACE_CX - dx * LOGICAL_WIDTH),
    y1: roundSvgCoordinate(FACE_CY + dy * LOGICAL_HEIGHT),
    x2: roundSvgCoordinate(FACE_CX + dx * LOGICAL_WIDTH),
    y2: roundSvgCoordinate(FACE_CY - dy * LOGICAL_HEIGHT),
  };
}

function mixWithWhite(rgb: Rgb, amount: number): Rgb {
  return [
    rgb[0] + (1 - rgb[0]) * amount,
    rgb[1] + (1 - rgb[1]) * amount,
    rgb[2] + (1 - rgb[2]) * amount,
  ];
}

/** SVG gradient definition for an object frame in logical stage pixels. */
function renderSvgGradientDef(
  id: string,
  gradient: Gradient,
  frame: GradientFrame,
  rotation = 0,
): ReactNode {
  const stops = [...gradient.stops]
    .sort((a, b) => a.position - b.position)
    .map((stop, index) => (
      <stop
        key={index}
        offset={`${clamp(stop.position, 0, 100)}%`}
        stopColor={rgbCss(stop.color)}
      />
    ));
  if (gradient.kind === "radial") {
    const geo = radialGradientForFrame(frame);
    const transform =
      rotation !== 0
        ? `rotate(${-rotation} ${frame.cx} ${frame.cy}) ${geo.transform}`
        : geo.transform;
    return (
      <radialGradient
        key={id}
        id={id}
        gradientUnits="userSpaceOnUse"
        cx={geo.cx}
        cy={geo.cy}
        r={geo.r}
        gradientTransform={transform}
      >
        {stops}
      </radialGradient>
    );
  }
  const line = gradientLineForFrame(frame, gradient.angle);
  return (
    <linearGradient
      key={id}
      id={id}
      gradientUnits="userSpaceOnUse"
      x1={line.x1}
      y1={line.y1}
      x2={line.x2}
      y2={line.y2}
      gradientTransform={
        rotation !== 0 ? `rotate(${-rotation} ${frame.cx} ${frame.cy})` : undefined
      }
    >
      {stops}
    </linearGradient>
  );
}

function shadeHex(hex: string, factor: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = clamp(Math.round(((value >> 16) & 0xff) * factor), 0, 255);
  const g = clamp(Math.round(((value >> 8) & 0xff) * factor), 0, 255);
  const b = clamp(Math.round((value & 0xff) * factor), 0, 255);
  return `rgb(${r}, ${g}, ${b})`;
}

/** Points for a regular polygon centred on (cx, cy), first vertex straight up. */
function polygonPoints(cx: number, cy: number, radius: number, sides: number): string {
  return Array.from({ length: sides }, (_, index) => {
    const angle = -Math.PI / 2 + (Math.PI * 2 * index) / sides;
    return `${(cx + Math.cos(angle) * radius).toFixed(2)},${(
      cy +
      Math.sin(angle) * radius
    ).toFixed(2)}`;
  }).join(" ");
}

/**
 * Outline of the rotary switch's wing knob in top view (mm offsets from the
 * part centre, scaled to pixels). The wing is offset up-screen, matching the
 * CAD mesh, and is rotated with the part value by the caller.
 */
function rotaryWingPath(px: number, py: number, spx: number): string {
  const point = (x: number, y: number): string =>
    `${(px + x * spx).toFixed(2)} ${(py + y * spx).toFixed(2)}`;
  return [
    `M ${point(-3.2, -23.5)}`,
    `C ${point(-1.4, -24.1)} ${point(1.4, -24.1)} ${point(3.2, -23.5)}`,
    `C ${point(4.0, -22.7)} ${point(4.4, -19.8)} ${point(4.9, -15.8)}`,
    `C ${point(5.5, -12.0)} ${point(5.95, -8.0)} ${point(5.95, -3.0)}`,
    `L ${point(5.95, 1.5)}`,
    `C ${point(5.85, 5.0)} ${point(5.5, 8.5)} ${point(4.95, 11.0)}`,
    `C ${point(4.55, 12.5)} ${point(4.0, 13.4)} ${point(3.2, 13.9)}`,
    `C ${point(1.5, 14.4)} ${point(-1.5, 14.4)} ${point(-3.2, 13.9)}`,
    `C ${point(-4.0, 13.4)} ${point(-4.55, 12.5)} ${point(-4.95, 11.0)}`,
    `C ${point(-5.5, 8.5)} ${point(-5.85, 5.0)} ${point(-5.95, 1.5)}`,
    `L ${point(-5.95, -3.0)}`,
    `C ${point(-5.95, -8.0)} ${point(-5.5, -12.0)} ${point(-4.9, -15.8)}`,
    `C ${point(-4.4, -19.8)} ${point(-4.0, -22.7)} ${point(-3.2, -23.5)}`,
    "Z",
  ].join(" ");
}

/**
 * Outline of the momentary footswitch cover in top view. The lower end has a
 * broad rounded shoulder while the upper end is almost square, matching the
 * CAD cover mesh.
 */
function momentaryCoverPath(px: number, py: number, hw: number, hh: number): string {
  const topCorner = Math.min(1.4 * (hw / 38.5), hw, hh);
  const bottomCorner = Math.min(10.8 * (hw / 38.5), hw, hh);
  const point = (x: number, y: number): string =>
    `${(px + x).toFixed(2)} ${(py + y).toFixed(2)}`;
  return [
    `M ${point(-(hw - topCorner), -hh)}`,
    `L ${point(hw - topCorner, -hh)}`,
    `Q ${point(hw, -hh)} ${point(hw, -hh + topCorner)}`,
    `L ${point(hw, hh - bottomCorner)}`,
    `Q ${point(hw, hh)} ${point(hw - bottomCorner, hh)}`,
    `L ${point(-(hw - bottomCorner), hh)}`,
    `Q ${point(-hw, hh)} ${point(-hw, hh - bottomCorner)}`,
    `L ${point(-hw, -hh + topCorner)}`,
    `Q ${point(-hw, -hh)} ${point(-(hw - topCorner), -hh)}`,
    "Z",
  ].join(" ");
}

function renderScaleGeometry(
  geom: ScaleGeometry | null,
  px: number,
  py: number,
  ppm: number,
  aux: string,
  kindClass: "fast-dial-scale" | "fast-fader-scale",
  style: number,
): ReactNode {
  if (
    !geom ||
    (geom.lines.length === 0 && geom.circles.length === 0 && geom.labels.length === 0)
  ) {
    return null;
  }
  return (
    <g className={kindClass} data-scale-style={style}>
      {geom.circles.map((circle, index) => (
        <circle
          key={`circle-${index}`}
          className={`${kindClass}-ring`}
          cx={px + circle.cx * ppm}
          cy={py + circle.cy * ppm}
          r={circle.r * ppm}
          fill={circle.fill ? aux : "none"}
          stroke={circle.fill ? undefined : aux}
          strokeWidth={circle.fill ? undefined : Math.max(0.75, circle.width * ppm)}
        />
      ))}
      {geom.lines.map((line, index) => (
        <line
          key={`line-${index}`}
          className={`${kindClass}-tick`}
          x1={px + line.x1 * ppm}
          y1={py + line.y1 * ppm}
          x2={px + line.x2 * ppm}
          y2={py + line.y2 * ppm}
          stroke={aux}
          strokeWidth={Math.max(0.75, line.width * ppm)}
          strokeLinecap="round"
        />
      ))}
      {geom.labels.map((label, index) => (
        <text
          key={`label-${index}`}
          className="fast-scale-label"
          x={px + label.x * ppm}
          y={py + label.y * ppm}
          fill={aux}
          fontFamily={FONT_FAMILIES[0]}
          fontWeight={FONT_WEIGHTS[0]}
          fontSize={label.size * 1.38 * ppm}
          textAnchor={
            label.align === "left" ? "start" : label.align === "right" ? "end" : "middle"
          }
          dominantBaseline="central"
        >
          {label.text}
        </text>
      ))}
    </g>
  );
}

function renderKnobIndicator(
  part: Part,
  px: number,
  py: number,
  ppm: number,
  aux: string,
): ReactNode {
  const style = Math.round(part.indicator_style ?? 0);
  if (!part.component || style <= 0) {
    return null;
  }
  const angle = ((135 + 270 * clamp(part.value, 0, 1)) * Math.PI) / 180;
  if (part.component === "grayhill-947705-017") {
    // The Grayhill model's pointer is its raised triangle bump on the rim.
    // Draw the indicator on that bump footprint rather than at the centre.
    const s = partScale(part) * ppm;
    const sa = Math.sin(angle);
    const ca = Math.cos(angle);
    const at = (lx: number, ly: number): string => {
      const ox = (-sa * lx + ca * ly) * s;
      const oy = (ca * lx + sa * ly) * s;
      return `${(px + ox).toFixed(2)},${(py + oy).toFixed(2)}`;
    };
    return (
      <g className="fast-knob-indicator">
        <polygon
          points={`${at(0, 4.7244)} ${at(-1.1938, 2.921)} ${at(1.1938, 2.921)}`}
          fill={aux}
        />
      </g>
    );
  }
  const rt = 5.4 * partScale(part) * ppm;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  if (style === 1) {
    const radius = Math.max(0.45 * ppm, rt * 0.16);
    return (
      <g className="fast-knob-indicator">
        <circle
          cx={px + dx * rt * 0.62}
          cy={py + dy * rt * 0.62}
          r={radius}
          fill={aux}
        />
      </g>
    );
  }
  if (style === 2) {
    return (
      <g className="fast-knob-indicator">
        <line
          x1={px + dx * rt * 0.1}
          y1={py + dy * rt * 0.1}
          x2={px + dx * rt * 0.72}
          y2={py + dy * rt * 0.72}
          stroke={aux}
          strokeWidth={Math.max(0.9, 2 * rt * 0.065)}
          strokeLinecap="round"
        />
      </g>
    );
  }
  const perpX = -dy;
  const perpY = dx;
  const tipX = px + dx * rt * 0.82;
  const tipY = py + dy * rt * 0.82;
  const baseX = px + dx * rt * 0.3;
  const baseY = py + dy * rt * 0.3;
  const halfWidth = rt * 0.24;
  const leftX = baseX + perpX * halfWidth;
  const leftY = baseY + perpY * halfWidth;
  const rightX = baseX - perpX * halfWidth;
  const rightY = baseY - perpY * halfWidth;
  return (
    <g className="fast-knob-indicator">
      <polygon
        points={`${tipX},${tipY} ${leftX},${leftY} ${rightX},${rightY}`}
        fill={aux}
      />
    </g>
  );
}

interface FastDragMember {
  id: number;
  kind: PartKind;
  startPart: Part;
  startX: number;
  startZ: number;
  /** Centre at drag start, used by the Shift axis lock. */
  centerX: number;
  centerZ: number;
}

interface FastLabelDragMember {
  id: number;
  startLabel: Label;
  startX: number;
  startZ: number;
}

interface FastDragInfo {
  id: number;
  kind: PartKind | "Label";
  pointerId: number;
  /** Selected parts moving together; the grabbed part is always first. */
  members: FastDragMember[];
  /** Selected labels moving together with the parts; grabbed label first. */
  labelMembers: FastLabelDragMember[];
  /** Pointer position in top-view millimetres when the drag began. */
  startWorld: { x: number; z: number };
  /** A click without movement collapses a multi-selection to the grabbed item. */
  collapseToIdOnClick: boolean;
}

interface DragPosition {
  id: number;
  x: number;
  z: number;
}

interface PendingMove {
  positions: DragPosition[];
  labelPositions: DragPosition[];
  guides: SnapGuide[];
}

interface FastMarqueeDragInfo {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  /** Start corner in logical preview coordinates. */
  startX: number;
  startY: number;
  /** Shift-held drag adds the enclosed parts to the current selection. */
  additive: boolean;
}

interface FastLightDragInfo {
  id: number;
  mode: "move" | "aim";
  pointerId: number;
  offX: number;
  offZ: number;
  startX: number;
  startY: number;
  startYaw: number;
  startPitch: number;
}

interface FastTransformDragInfo {
  mode: "resize" | "rotate";
  pointerId: number;
  corner: number;
  members: PartTransformMember[];
  labelMembers: LabelTransformMember[];
  center: { x: number; z: number };
  startDistance: number;
  startAngle: number;
}

interface FastLabelTransformDragInfo {
  id: number;
  mode: "resize" | "rotate";
  pointerId: number;
  corner: number;
  startLabel: Label;
  startCenter: { x: number; z: number };
  startDistance: number;
  startAngle: number;
}

function topPointProjector(ppm: number): PointProjector {
  return (point) => ({
    x: LOGICAL_WIDTH / 2 + point[0] * ppm,
    y: LOGICAL_HEIGHT / 2 + point[2] * ppm,
  });
}

export function FastStage() {
  const project = useAppStore((s) => s.project);
  const selection = useAppStore((s) => s.selection);
  const zoom = useAppStore((s) => s.zoom);
  const snapEnabled = useAppStore((s) => s.snapEnabled);
  const gridRulerEnabled = useAppStore((s) => s.gridRulerEnabled);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const dragRef = useRef<FastDragInfo | null>(null);
  const labelTransformDragRef = useRef<FastLabelTransformDragInfo | null>(null);
  const lightDragRef = useRef<FastLightDragInfo | null>(null);
  const marqueeDragRef = useRef<FastMarqueeDragInfo | null>(null);
  const transformDragRef = useRef<FastTransformDragInfo | null>(null);
  const latestTransformPatchesRef = useRef<PartUpdate[] | null>(null);
  const latestGroupLabelTransformPatchesRef = useRef<LabelTransformPatch[] | null>(
    null,
  );
  const latestLabelTransformPatchRef = useRef<{
    id: number;
    patch: LabelPatch;
  } | null>(null);
  const pendingLightRef = useRef<{ id: number; patch: LightPatch } | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingMoveRef = useRef<PendingMove | null>(null);
  const latestPosRef = useRef<PendingMove | null>(null);
  const mountedRef = useRef(true);
  const previewTokenRef = useRef(0);

  const [fitW, setFitW] = useState(0);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragPos, setDragPos] = useState<DragPosition[] | null>(null);
  const [transformOverrides, setTransformOverrides] = useState<PartUpdate[] | null>(
    null,
  );
  const [stateOverride, setStateOverride] = useState<PartUpdate[] | null>(null);
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);
  const [guides, setGuides] = useState<SnapGuide[]>([]);
  const [pendingCommit, setPendingCommit] = useState<DragPosition[] | null>(null);
  const [labelDragPos, setLabelDragPos] = useState<DragPosition[] | null>(null);
  const [pendingLabelCommit, setPendingLabelCommit] = useState<DragPosition[] | null>(
    null,
  );
  const [labelTransformOverride, setLabelTransformOverride] = useState<
    LabelTransformPatch[] | null
  >(null);
  const [artSrc, setArtSrc] = useState<string | null>(null);
  const [bgArtSrc, setBgArtSrc] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewFrame, setPreviewFrame] = useState<PreviewFrame | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      previewTokenRef.current += 1;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const drag = dragRef.current;
      if (drag) {
        dragRef.current = null;
        releasePointerCapture(frameRef.current, drag.pointerId);
      }
      const labelTransformDrag = labelTransformDragRef.current;
      if (labelTransformDrag) {
        labelTransformDragRef.current = null;
        releasePointerCapture(frameRef.current, labelTransformDrag.pointerId);
      }
      const lightDrag = lightDragRef.current;
      if (lightDrag) {
        lightDragRef.current = null;
        releasePointerCapture(frameRef.current, lightDrag.pointerId);
      }
      const transformDrag = transformDragRef.current;
      if (transformDrag) {
        transformDragRef.current = null;
        releasePointerCapture(frameRef.current, transformDrag.pointerId);
      }
      const marqueeDrag = marqueeDragRef.current;
      if (marqueeDrag) {
        marqueeDragRef.current = null;
        releasePointerCapture(frameRef.current, marqueeDrag.pointerId);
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

  /* Map screen points on the Fast frame onto the enclosure top face. */
  useEffect(
    () =>
      registerStagePointResolver((clientX, clientY) => {
        const frame = frameRef.current;
        const current = useAppStore.getState().project;
        if (!frame || !current) {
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
        const ppm = topPpm(current.enclosure);
        return {
          x: ((u - 0.5) * LOGICAL_WIDTH) / ppm,
          z: ((v - 0.5) * LOGICAL_HEIGHT) / ppm,
        };
      }),
    [],
  );

  const artFile = project?.enclosure.art?.file ?? null;
  useEffect(() => {
    let cancelled = false;
    setArtSrc(null);
    if (!artFile) {
      return;
    }
    loadArtworkSrc(artFile)
      .then((src) => {
        if (!cancelled) {
          setArtSrc(src);
        }
      })
      .catch(() => {
        if (!cancelled) {
          // Missing artwork silently leaves the enclosure surface visible.
          setArtSrc(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [artFile]);

  const bgImageFile = project?.background?.image?.file ?? null;
  useEffect(() => {
    let cancelled = false;
    setBgArtSrc(null);
    if (!bgImageFile) {
      return;
    }
    loadArtworkSrc(bgImageFile)
      .then((src) => {
        if (!cancelled) {
          setBgArtSrc(src);
        }
      })
      .catch(() => {
        if (!cancelled) {
          // Missing background image falls back to the colour backdrop.
          setBgArtSrc(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [bgImageFile]);

  /* Once the core confirms a moved item, stop drawing the optimistic position. */
  useEffect(() => {
    setPendingCommit(null);
    setPendingLabelCommit(null);
  }, [project]);

  useEffect(() => {
    if (!previewOpen || !previewFrame) {
      return;
    }
    const canvas = previewCanvasRef.current;
    if (!canvas) {
      return;
    }
    const nextMeta = previewFrame.meta;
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
      const pixels = previewFrame.pixels;
      // jsdom has no ImageData constructor; putImageData only needs its shape.
      const image =
        typeof ImageData === "undefined"
          ? ({ data: pixels, width: nextMeta.width, height: nextMeta.height } as ImageData)
          : new ImageData(pixels, nextMeta.width, nextMeta.height);
      context.putImageData(image, 0, 0);
    } catch (error) {
      useAppStore.getState().setStatus("error", `Preview failed: ${toErrorMessage(error)}`);
    }
  }, [previewOpen, previewFrame]);

  useEffect(() => {
    if (!previewOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      previewTokenRef.current += 1;
      setPreviewOpen(false);
      setPreviewLoading(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [previewOpen]);

  const closePreview = (): void => {
    previewTokenRef.current += 1;
    setPreviewOpen(false);
    setPreviewLoading(false);
  };

  const togglePreview = (): void => {
    if (previewOpen) {
      closePreview();
      return;
    }
    const state = useAppStore.getState();
    const current = state.project;
    if (!current) {
      return;
    }
    const token = ++previewTokenRef.current;
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewFrame(null);
    void ipc
      .renderPreview({
        project: current,
        view3d: true,
        width: FULL_SIZE.width,
        height: FULL_SIZE.height,
        yaw: state.orbit.yaw,
        pitch: state.orbit.pitch,
        orthographic: state.projection === "orthographic",
      })
      .then((frame) => {
        if (!mountedRef.current || token !== previewTokenRef.current) {
          return;
        }
        setPreviewFrame(frame);
        setPreviewLoading(false);
      })
      .catch((error: unknown) => {
        if (!mountedRef.current || token !== previewTokenRef.current) {
          return;
        }
        setPreviewOpen(false);
        setPreviewLoading(false);
        useAppStore.getState().setStatus("error", toErrorMessage(error));
      });
  };

  const startTransformDrag = (
    event: ReactPointerEvent<Element>,
    mode: "resize" | "rotate",
    corner: number,
    members: PartTransformMember[],
    center: { x: number; z: number },
    labelMembers: LabelTransformMember[] = [],
  ): void => {
    const frame = frameRef.current;
    const current = useAppStore.getState().project;
    if (!frame || !current) {
      return;
    }
    const rect = frame.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    try {
      frame.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    const u = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const v = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    const ppm = topPpm(current.enclosure);
    const worldX = ((u - 0.5) * LOGICAL_WIDTH) / ppm;
    const worldZ = ((v - 0.5) * LOGICAL_HEIGHT) / ppm;
    const dx = worldX - center.x;
    const dz = worldZ - center.z;
    transformDragRef.current = {
      mode,
      pointerId: event.pointerId,
      corner,
      members,
      labelMembers,
      center,
      startDistance: Math.max(Math.hypot(dx, dz), 1e-3),
      startAngle: Math.atan2(dz, dx),
    };
    if (labelMembers.length > 0) {
      useAppStore.getState().beginGesture();
    }
    latestTransformPatchesRef.current = null;
    latestGroupLabelTransformPatchesRef.current = null;
    setTransformOverrides(null);
    setLabelTransformOverride(null);
    setGuides([]);
    setDragging(true);
  };

  const beginPartTransform = (
    event: ReactPointerEvent<Element>,
    id: number,
    mode: "resize" | "rotate",
    corner = 0,
  ): void => {
    const current = useAppStore.getState().project;
    if (!current) {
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
    useAppStore.getState().select({ kind: "part", id });
    const center = partTopCenter(part, current.enclosure);
    startTransformDrag(
      event,
      mode,
      corner,
      [{ id: part.id, part, center }],
      center,
    );
  };

  const beginGroupTransform = (
    event: ReactPointerEvent<Element>,
    mode: "resize" | "rotate",
    corner = 0,
  ): void => {
    const store = useAppStore.getState();
    const current = store.project;
    if (!current) {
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
    const enc = current.enclosure;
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
    const center = selectionGroupTopCenterWithLabels(parts, labels, enc);
    startTransformDrag(event, mode, corner, members, center, labelMembers);
  };

  /** Commits quick state patches with instant optimistic feedback. */
  const commitPartStateUpdates = (updates: PartUpdate[]): void => {
    const projectNow = useAppStore.getState().project;
    if (!projectNow) {
      return;
    }
    const flags = effectiveLayerFlags(projectNow);
    const applicable: PartUpdate[] = [];
    for (const update of updates) {
      const current = projectNow.parts.find((candidate) => candidate.id === update.id);
      if (
        !current ||
        flags.hiddenParts.has(update.id) ||
        flags.lockedParts.has(update.id) ||
        !partPatchChanges(current, update.patch)
      ) {
        continue;
      }
      applicable.push(update);
    }
    if (applicable.length === 0) {
      setStateOverride((override) => {
        if (!override) {
          return override;
        }
        const touched = new Set(updates.map((update) => update.id));
        return override.some((entry) => touched.has(entry.id)) ? null : override;
      });
      return;
    }
    const stableUpdates = applicable;
    setStateOverride(stableUpdates);
    const store = useAppStore.getState();
    const action: Action =
      stableUpdates.length === 1
        ? { type: "updatePart", id: stableUpdates[0].id, patch: stableUpdates[0].patch }
        : { type: "updateParts", updates: stableUpdates };
    void store.dispatch(action).finally(() => {
      if (mountedRef.current) {
        setStateOverride((override) =>
          override === stableUpdates ? null : override,
        );
      }
    });
  };

  const togglePartState = (ids: number[]): void => {
    const projectNow = useAppStore.getState().project;
    const primary = projectNow?.parts.find((candidate) => candidate.id === ids[0]);
    if (!primary) {
      return;
    }
    const on = !primary.on;
    commitPartStateUpdates(ids.map((id) => ({ id, patch: { on } })));
  };

  const inputPartValue = (ids: number[], value: number): void => {
    const clamped = clamp(value, 0, 1);
    setStateOverride(ids.map((id) => ({ id, patch: { value: clamped } })));
  };

  const beginLabelTransform = (
    event: ReactPointerEvent<Element>,
    id: number,
    mode: "resize" | "rotate",
    corner = 0,
  ): void => {
    const frame = frameRef.current;
    const current = useAppStore.getState().project;
    if (!frame || !current) {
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
    try {
      frame.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    const u = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const v = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    const ppm = topPpm(current.enclosure);
    const worldX = ((u - 0.5) * LOGICAL_WIDTH) / ppm;
    const worldZ = ((v - 0.5) * LOGICAL_HEIGHT) / ppm;
    const dx = worldX - label.x;
    const dz = worldZ - label.z;
    useAppStore.getState().select({ kind: "label", id });
    labelTransformDragRef.current = {
      id,
      mode,
      pointerId: event.pointerId,
      corner,
      startLabel: label,
      startCenter: { x: label.x, z: label.z },
      startDistance: Math.max(Math.hypot(dx, dz), 1e-3),
      startAngle: Math.atan2(dz, dx),
    };
    latestLabelTransformPatchRef.current = null;
    setLabelTransformOverride(null);
    setGuides([]);
    setDragging(true);
  };

  /**
   * Starts dragging the grabbed part/label. When it belongs to a multi-item
   * selection (including mixed part + label selections or layer groups), every
   * selected movable item moves together and the selection is preserved.
   */
  const startMoveDrag = (
    event: ReactPointerEvent<HTMLDivElement>,
    current: Project,
    primary: { kind: "part"; part: Part } | { kind: "label"; label: Label },
    world: { x: number; z: number },
  ): void => {
    const store = useAppStore.getState();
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
    const members: FastDragMember[] = parts.map((part) => {
      const center = partCenter(part, current.enclosure);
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
    const labelMembers: FastLabelDragMember[] = labels.map((label) => ({
      id: label.id,
      startLabel: label,
      startX: label.x,
      startZ: label.z,
    }));
    if (labelMembers.length > 0) {
      store.beginGesture();
    }
    dragRef.current = {
      id: primaryId,
      kind: primary.kind === "part" ? primary.part.kind : "Label",
      pointerId: event.pointerId,
      members,
      labelMembers,
      startWorld: { x: world.x, z: world.z },
      collapseToIdOnClick: isGroup && !partGroupSelected,
    };
    latestPosRef.current = null;
    pendingMoveRef.current = null;
    setDragPos(null);
    setLabelDragPos(null);
    setGuides([]);
    setDragging(true);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) {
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
    const u = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const v = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    const ppm = topPpm(current.enclosure);
    const flags = effectiveLayerFlags(current);

    // The label overlay sits above the SVG; pick the span that was clicked.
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
        const worldX = ((u - 0.5) * LOGICAL_WIDTH) / ppm;
        const worldZ = ((v - 0.5) * LOGICAL_HEIGHT) / ppm;
        startMoveDrag(event, current, { kind: "label", label }, { x: worldX, z: worldZ });
        return;
      }
    }

    const lights = current.lights ?? [];
    const pickableLights = lights.filter(
      (light) => !flags.hiddenLights.has(light.id) && !flags.lockedLights.has(light.id),
    );
    const stateSelection = useAppStore.getState().selection;
    const selectedLightId = stateSelection.kind === "light" ? stateSelection.id : null;
    const lightHit = pickLightGizmo(
      pickableLights,
      topPointProjector(ppm),
      u * LOGICAL_WIDTH,
      v * LOGICAL_HEIGHT,
      selectedLightId,
    );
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
        const worldX = ((u - 0.5) * LOGICAL_WIDTH) / ppm;
        const worldZ = ((v - 0.5) * LOGICAL_HEIGHT) / ppm;
        lightDragRef.current = {
          id: light.id,
          mode: lightHit.mode,
          pointerId: event.pointerId,
          offX: lightHit.mode === "move" ? worldX - light.x : 0,
          offZ: lightHit.mode === "move" ? worldZ - light.z : 0,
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
    const hitId = pickFast(current, u, v);
    if (hitId !== null) {
      const unitRef = layerUnitRef(
        current.layers,
        { kind: "part", id: hitId },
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
      const hitPart = current.parts.find((candidate) => candidate.id === hitId);
      if (!hitPart) {
        return;
      }
      if (unitRef.kind === "group" || event.altKey) {
        useAppStore.getState().select(unitRef);
      }
      const ppm = topPpm(current.enclosure);
      const worldX = ((u - 0.5) * LOGICAL_WIDTH) / ppm;
      const worldZ = ((v - 0.5) * LOGICAL_HEIGHT) / ppm;
      startMoveDrag(event, current, { kind: "part", part: hitPart }, { x: worldX, z: worldZ });
      return;
    }
    // Left-drag on the background draws a box selection.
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
    const labelTransformDrag = labelTransformDragRef.current;
    if (labelTransformDrag && labelTransformDrag.pointerId === event.pointerId) {
      const frame = frameRef.current;
      const current = useAppStore.getState().project;
      if (!frame || !current) {
        return;
      }
      const rect = frame.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return;
      }
      const u = clamp((event.clientX - rect.left) / rect.width, 0, 1);
      const v = clamp((event.clientY - rect.top) / rect.height, 0, 1);
      const ppm = topPpm(current.enclosure);
      const worldX = ((u - 0.5) * LOGICAL_WIDTH) / ppm;
      const worldZ = ((v - 0.5) * LOGICAL_HEIGHT) / ppm;
      const start = labelTransformDrag.startLabel;
      let patch: LabelPatch;
      if (labelTransformDrag.mode === "rotate") {
        const angle = Math.atan2(
          worldZ - labelTransformDrag.startCenter.z,
          worldX - labelTransformDrag.startCenter.x,
        );
        let deltaDeg = ((angle - labelTransformDrag.startAngle) * 180) / Math.PI;
        deltaDeg = ((((deltaDeg + 180) % 360) + 360) % 360) - 180;
        const snap = useAppStore.getState().snapEnabled && !event.altKey;
        patch = {
          rotation: snapPartRotation((start.rotation ?? 0) + deltaDeg, snap),
        };
      } else {
        const distance = Math.hypot(
          worldX - labelTransformDrag.startCenter.x,
          worldZ - labelTransformDrag.startCenter.z,
        );
        const factor = distance / labelTransformDrag.startDistance;
        patch = labelResizePatch(start, factor);
      }
      latestLabelTransformPatchRef.current = { id: labelTransformDrag.id, patch };
      setLabelTransformOverride([{ id: labelTransformDrag.id, patch }]);
      return;
    }
    const transformDrag = transformDragRef.current;
    if (transformDrag && transformDrag.pointerId === event.pointerId) {
      const frame = frameRef.current;
      const current = useAppStore.getState().project;
      if (!frame || !current) {
        return;
      }
      const rect = frame.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return;
      }
      const u = clamp((event.clientX - rect.left) / rect.width, 0, 1);
      const v = clamp((event.clientY - rect.top) / rect.height, 0, 1);
      const ppm = topPpm(current.enclosure);
      const worldX = ((u - 0.5) * LOGICAL_WIDTH) / ppm;
      const worldZ = ((v - 0.5) * LOGICAL_HEIGHT) / ppm;
      const enc = current.enclosure;
      let updates: PartUpdate[] = [];
      let labelUpdates: LabelTransformPatch[] = [];
      if (transformDrag.mode === "rotate") {
        const angle = Math.atan2(
          worldZ - transformDrag.center.z,
          worldX - transformDrag.center.x,
        );
        let deltaDeg = ((angle - transformDrag.startAngle) * 180) / Math.PI;
        deltaDeg = ((((deltaDeg + 180) % 360) + 360) % 360) - 180;
        const snap = useAppStore.getState().snapEnabled && !event.altKey;
        const referenceRotation =
          transformDrag.members[0]?.part.rotation ??
          transformDrag.labelMembers[0]?.label.rotation ??
          0;
        const appliedDelta = groupRotationDelta(referenceRotation, deltaDeg, snap);
        if (transformDrag.members.length > 0) {
          updates = rotatePartsAround(
            transformDrag.members,
            transformDrag.center,
            deltaDeg,
            snap,
            enc,
          );
        }
        if (transformDrag.labelMembers.length > 0) {
          labelUpdates = rotateLabelsAround(
            transformDrag.labelMembers,
            transformDrag.center,
            appliedDelta,
          );
        }
      } else {
        const distance = Math.hypot(
          worldX - transformDrag.center.x,
          worldZ - transformDrag.center.z,
        );
        const factor = distance / transformDrag.startDistance;
        if (transformDrag.members.length > 0) {
          updates = resizePartsAround(
            transformDrag.members,
            transformDrag.center,
            factor,
            enc,
          );
        }
        if (transformDrag.labelMembers.length > 0) {
          labelUpdates = resizeLabelsAround(
            transformDrag.labelMembers,
            transformDrag.center,
            factor,
          );
        }
      }
      latestTransformPatchesRef.current = updates;
      latestGroupLabelTransformPatchesRef.current = labelUpdates;
      setTransformOverrides(updates.length > 0 ? updates : null);
      setLabelTransformOverride(labelUpdates.length > 0 ? labelUpdates : null);
      return;
    }
    const marqueeDrag = marqueeDragRef.current;
    if (marqueeDrag && marqueeDrag.pointerId === event.pointerId) {
      const frame = frameRef.current;
      if (!frame) {
        return;
      }
      const rect = frame.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return;
      }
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
      const frame = frameRef.current;
      const current = useAppStore.getState().project;
      if (!frame || !current) {
        return;
      }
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
        const rect = frame.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          return;
        }
        const u = (event.clientX - rect.left) / rect.width;
        const v = (event.clientY - rect.top) / rect.height;
        const ppm = topPpm(current.enclosure);
        const worldX = ((u - 0.5) * LOGICAL_WIDTH) / ppm;
        const worldZ = ((v - 0.5) * LOGICAL_HEIGHT) / ppm;
        const x = Math.round(clamp(worldX - lightDrag.offX, -500, 500) * 10) / 10;
        const z = Math.round(clamp(worldZ - lightDrag.offZ, -500, 500) * 10) / 10;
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
        if (!pending) {
          return;
        }
        void useAppStore
          .getState()
          .gestureAction({ type: "updateLight", id: pending.id, patch: pending.patch });
      });
      return;
    }
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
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
    const u = (event.clientX - rect.left) / rect.width;
    const v = (event.clientY - rect.top) / rect.height;
    const ppm = topPpm(current.enclosure);
    const worldX = ((u - 0.5) * LOGICAL_WIDTH) / ppm;
    const worldZ = ((v - 0.5) * LOGICAL_HEIGHT) / ppm;
    const deltaX = worldX - drag.startWorld.x;
    const deltaZ = worldZ - drag.startWorld.z;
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
            thresholdMm: snapThresholdMm(rect.width, ppm),
            enabled: useAppStore.getState().snapEnabled && !event.altKey,
            lockAxis,
          },
        );
        finalDx = snapped.x - primaryLabel.startX;
        finalDz = snapped.z - primaryLabel.startZ;
        guides = snapped.guides;
      }
    } else {
      const primary = drag.members[0];
      if (!primary) {
        return;
      }
      const memberIds = new Set(drag.members.map((member) => member.id));
      const labelMemberIds = new Set(drag.labelMembers.map((member) => member.id));
      const snapProject =
        drag.members.length > 1 || drag.labelMembers.length > 0
          ? {
              ...current,
              parts: current.parts.filter(
                (part) => part.id === primary.id || !memberIds.has(part.id),
              ),
              labels: current.labels.filter(
                (label) => !labelMemberIds.has(label.id),
              ),
            }
          : current;
      const rawX = primary.startX + deltaX;
      const rawZ = primary.startZ + deltaZ;
      const clamped = clampPartPosition(
        primary.startPart,
        rawX,
        rawZ,
        current.enclosure,
      );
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
          thresholdMm: snapThresholdMm(rect.width, ppm),
          enabled: useAppStore.getState().snapEnabled && !event.altKey,
          lockAxis,
          clampPosition: (x, z) =>
            clampPartPosition(primary.startPart, x, z, current.enclosure),
        },
      );
      finalDx = snapped.x - primary.startX;
      finalDz = snapped.z - primary.startZ;
      guides = snapped.guides;
    }
    const positions: DragPosition[] = drag.members.map((member) => {
      const part = member.startPart;
      const nextPos = clampPartPosition(
        part,
        member.startX + finalDx,
        member.startZ + finalDz,
        current.enclosure,
      );
      return { id: member.id, x: nextPos.x, z: nextPos.z };
    });
    const labelPositions: DragPosition[] = drag.labelMembers.map((member) => ({
      id: member.id,
      x: member.startX + finalDx,
      z: member.startZ + finalDz,
    }));
    const next: PendingMove = { positions, labelPositions, guides };
    latestPosRef.current = next;
    pendingMoveRef.current = next;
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
      setDragPos(move.positions.length > 0 ? move.positions : null);
      setLabelDragPos(move.labelPositions.length > 0 ? move.labelPositions : null);
      setGuides(move.guides);
    });
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const labelTransformDrag = labelTransformDragRef.current;
    if (labelTransformDrag && labelTransformDrag.pointerId === event.pointerId) {
      labelTransformDragRef.current = null;
      releasePointerCapture(frameRef.current, event.pointerId);
      setDragging(false);
      setGuides([]);
      const pending = latestLabelTransformPatchRef.current;
      latestLabelTransformPatchRef.current = null;
      const changed =
        pending !== null &&
        ((pending.patch.size !== undefined &&
          Math.abs(pending.patch.size - labelTransformDrag.startLabel.size) > 1e-4) ||
          (pending.patch.rotation !== undefined &&
            Math.abs(
              pending.patch.rotation - (labelTransformDrag.startLabel.rotation ?? 0),
            ) > 1e-4));
      if (pending && changed) {
        const { id, patch } = pending;
        const overrides = [{ id, patch }];
        setLabelTransformOverride(overrides);
        void useAppStore
          .getState()
          .dispatch({ type: "updateLabel", id, patch })
          .finally(() => {
            if (mountedRef.current) {
              setLabelTransformOverride((current) =>
                current === overrides ? null : current,
              );
            }
          });
      } else {
        setLabelTransformOverride(null);
      }
      return;
    }
    const transformDrag = transformDragRef.current;
    if (transformDrag && transformDrag.pointerId === event.pointerId) {
      transformDragRef.current = null;
      releasePointerCapture(frameRef.current, event.pointerId);
      setDragging(false);
      const pending = latestTransformPatchesRef.current;
      latestTransformPatchesRef.current = null;
      const pendingLabels = latestGroupLabelTransformPatchesRef.current;
      latestGroupLabelTransformPatchesRef.current = null;
      const changed = (pending ?? []).filter((update) => {
        const member = transformDrag.members.find(
          (candidate) => candidate.id === update.id,
        );
        return member !== undefined && partPatchChanges(member.part, update.patch);
      });
      const changedLabels = (pendingLabels ?? []).filter((update) => {
        const member = transformDrag.labelMembers.find(
          (candidate) => candidate.id === update.id,
        );
        return member !== undefined && labelPatchChanges(member.label, update.patch);
      });
      const hasLabelMembers = transformDrag.labelMembers.length > 0;
      if (changed.length > 0 || changedLabels.length > 0) {
        if (changed.length > 0) {
          setTransformOverrides(changed);
        }
        if (changedLabels.length > 0) {
          setLabelTransformOverride(changedLabels);
        }
        const store = useAppStore.getState();
        const tasks: Promise<void>[] = [];
        if (changed.length > 0) {
          const action =
            changed.length === 1
              ? {
                  type: "updatePart" as const,
                  id: changed[0].id,
                  patch: changed[0].patch,
                }
              : { type: "updateParts" as const, updates: changed };
          tasks.push(store.dispatch(action));
        }
        for (const update of changedLabels) {
          tasks.push(
            store.dispatch({
              type: "updateLabel",
              id: update.id,
              patch: update.patch,
            }),
          );
        }
        if (hasLabelMembers) {
          void store.endGesture();
        }
        void Promise.all(tasks).finally(() => {
          if (mountedRef.current) {
            if (changed.length > 0) {
              setTransformOverrides((current) =>
                current === changed ? null : current,
              );
            }
            if (changedLabels.length > 0) {
              setLabelTransformOverride((current) =>
                current === changedLabels ? null : current,
              );
            }
          }
        });
      } else {
        setTransformOverrides(null);
        setLabelTransformOverride(null);
        if (hasLabelMembers) {
          void useAppStore.getState().endGesture();
        }
      }
      return;
    }
    const marqueeDrag = marqueeDragRef.current;
    if (marqueeDrag && marqueeDrag.pointerId === event.pointerId) {
      marqueeDragRef.current = null;
      setMarquee(null);
      releasePointerCapture(frameRef.current, event.pointerId);
      const frame = frameRef.current;
      const current = useAppStore.getState().project;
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
            const hits = fastMarqueeTargets(current, box);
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
    const lightDrag = lightDragRef.current;
    if (lightDrag && lightDrag.pointerId === event.pointerId) {
      lightDragRef.current = null;
      const pendingLight = pendingLightRef.current;
      pendingLightRef.current = null;
      releasePointerCapture(frameRef.current, event.pointerId);
      setDragging(false);
      if (pendingLight) {
        void useAppStore
          .getState()
          .gestureAction({ type: "updateLight", id: pendingLight.id, patch: pendingLight.patch });
      }
      void useAppStore.getState().endGesture();
      return;
    }
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    releasePointerCapture(frameRef.current, event.pointerId);
    dragRef.current = null;
    pendingMoveRef.current = null;
    const latest = latestPosRef.current;
    latestPosRef.current = null;
    setDragging(false);
    setDragPos(null);
    setLabelDragPos(null);
    setGuides([]);
    const changedPositions = (latest?.positions ?? []).filter((position) => {
      const member = drag.members.find((candidate) => candidate.id === position.id);
      if (!member) {
        return false;
      }
      return (
        Math.abs(position.x - member.startX) > 1e-6 ||
        Math.abs(position.z - member.startZ) > 1e-6
      );
    });
    const changedLabelPositions = (latest?.labelPositions ?? []).filter(
      (position) => {
        const member = drag.labelMembers.find(
          (candidate) => candidate.id === position.id,
        );
        if (!member) {
          return false;
        }
        return (
          Math.abs(position.x - member.startX) > 1e-6 ||
          Math.abs(position.z - member.startZ) > 1e-6
        );
      },
    );
    const hasLabels = drag.labelMembers.length > 0;
    if (changedPositions.length === 0 && changedLabelPositions.length === 0) {
      if (drag.collapseToIdOnClick) {
        useAppStore
          .getState()
          .select(
            drag.kind === "Label"
              ? { kind: "label", id: drag.id }
              : { kind: "part", id: drag.id },
          );
      }
      if (hasLabels) {
        void useAppStore.getState().endGesture();
      }
      return;
    }
    if (changedPositions.length > 0) {
      setPendingCommit(changedPositions);
    }
    if (changedLabelPositions.length > 0) {
      setPendingLabelCommit(changedLabelPositions);
    }
    const store = useAppStore.getState();
    const tasks: Promise<void>[] = [];
    if (changedPositions.length > 0) {
      let action: Action;
      if (drag.members.length === 1) {
        const position = changedPositions[0];
        action = {
          type: "movePart",
          id: position.id,
          x: position.x,
          z: position.z,
        };
      } else {
        const updates: PartUpdate[] = changedPositions.map((position) => ({
          id: position.id,
          patch: { x: position.x, z: position.z },
        }));
        action = { type: "updateParts", updates };
      }
      tasks.push(store.dispatch(action));
    }
    for (const position of changedLabelPositions) {
      tasks.push(
        store.dispatch({
          type: "updateLabel",
          id: position.id,
          patch: { x: position.x, z: position.z },
        }),
      );
    }
    if (hasLabels) {
      void store.endGesture();
    }
    if (tasks.length > 0) {
      void Promise.all(tasks).finally(() => {
        if (mountedRef.current) {
          if (changedPositions.length > 0) {
            setPendingCommit((current) =>
              current === changedPositions ? null : current,
            );
          }
          if (changedLabelPositions.length > 0) {
            setPendingLabelCommit((current) =>
              current === changedLabelPositions ? null : current,
            );
          }
        }
      });
    }
  };

  if (!project) {
    return null;
  }

  const enc = project.enclosure;
  const ppm = topPpm(enc);
  const frameW = fitW * zoom;
  const frameH = frameW / PREVIEW_ASPECT;
  const frameFactorX = frameW / LOGICAL_WIDTH;
  const frameFactorY = frameH / LOGICAL_HEIGHT;
  /* Millimetres scale with the fitted frame, not the dock size. */
  const gridFaceScale = ppm * frameFactorX;
  const gridFrameScale = {
    x: ppm * frameFactorX,
    y: ppm * frameFactorY,
  };

  const positionOf = (part: Part): { x: number; z: number } => {
    const dragPosition = dragPos?.find((position) => position.id === part.id);
    if (dragPosition) {
      return { x: dragPosition.x, z: dragPosition.z };
    }
    const pendingPosition = pendingCommit?.find(
      (position) => position.id === part.id,
    );
    if (pendingPosition) {
      return { x: pendingPosition.x, z: pendingPosition.z };
    }
    return { x: part.x, z: part.z };
  };

  /** Applies optimistic move and transform patches for instant stage feedback. */
  const viewPart = (part: Part): Part => {
    const pos = positionOf(part);
    let next = part;
    if (pos.x !== part.x || pos.z !== part.z) {
      next = { ...next, x: pos.x, z: pos.z };
    }
    const override = transformOverrides?.find((update) => update.id === part.id);
    if (override) {
      next = applyPartPatch(next, override.patch);
    }
    const stateUpdate = stateOverride?.find((update) => update.id === part.id);
    if (stateUpdate) {
      next = applyPartPatch(next, stateUpdate.patch);
    }
    return next;
  };

  /** Applies optimistic label moves and resize/rotate patches in the fast stage. */
  const viewLabel = (label: Label): Label => {
    let next = label;
    const pos =
      labelDragPos?.find((position) => position.id === label.id) ??
      pendingLabelCommit?.find((position) => position.id === label.id) ??
      null;
    if (pos && (pos.x !== label.x || pos.z !== label.z)) {
      next = { ...next, x: pos.x, z: pos.z };
    }
    const labelOverride = labelTransformOverride?.find(
      (override) => override.id === label.id,
    );
    if (labelOverride) {
      next = { ...next, ...labelOverride.patch };
    }
    return next;
  };

  const faceW = enc.w * ppm;
  const faceH = enc.d * ppm;
  const faceX = FACE_CX - faceW / 2;
  const faceY = FACE_CY - faceH / 2;
  const faceRx = Math.min(enc.corner * ppm, faceW / 2, faceH / 2);
  const gradientDefs: ReactNode[] = [];
  const gradientIds = new Set<string>();
  const addGradient = (
    id: string,
    gradient: Gradient,
    frame: GradientFrame,
    rotation = 0,
  ): string => {
    if (!gradientIds.has(id)) {
      gradientIds.add(id);
      gradientDefs.push(renderSvgGradientDef(id, gradient, frame, rotation));
    }
    return `url(#${id})`;
  };
  let faceFill =
    enc.material === "Brushed"
      ? "#a8abb0"
      : enc.material === "DarkSteel"
        ? "#47474a"
        : rgbCss(enc.color);
  if (enc.gradient && MATERIAL_USES_COLOR[enc.material]) {
    faceFill = addGradient(
      "fast-grad-enclosure",
      enc.gradient,
      { cx: FACE_CX, cy: FACE_CY, hx: faceW / 2, hy: faceH / 2 },
    );
  }

  const art = enc.art ?? null;
  const showArt = art !== null && artSrc !== null;
  const artRotation = art ? ((art.rotation % 360) + 360) % 360 : 0;
  const artSwapped = artRotation === 90 || artRotation === 270;
  const artBoxW = artSwapped ? faceH : faceW;
  const artBoxH = artSwapped ? faceW : faceH;
  const artFit =
    art?.fit === "Cover"
      ? "xMidYMid slice"
      : art?.fit === "Contain"
        ? "xMidYMid meet"
        : "none";

  const background = resolveBackground(project.background);
  const showBackground = background.visible !== false;
  const bgGradient = background.gradient ?? null;
  const bgGradientStops = bgGradient
    ? [...bgGradient.stops].sort((a, b) => a.position - b.position)
    : [];
  const bgGradientId = bgGradient
    ? bgGradient.kind === "radial"
      ? "fast-bg-radial"
      : "fast-bg-linear"
    : null;
  const bgPaint =
    bgGradientId !== null ? `url(#${bgGradientId})` : rgbCss(background.color);
  const bgLinearCoords =
    bgGradient?.kind === "linear" ? linearGradientCoords(bgGradient.angle) : null;
  const bgImage = background.image ?? null;
  const showBgImage = bgImage !== null && bgArtSrc !== null;
  const bgRotation = bgImage ? ((bgImage.rotation % 360) + 360) % 360 : 0;
  const bgSwapped = bgRotation === 90 || bgRotation === 270;
  const bgBoxW = bgSwapped ? LOGICAL_HEIGHT : LOGICAL_WIDTH;
  const bgBoxH = bgSwapped ? LOGICAL_WIDTH : LOGICAL_HEIGHT;
  const bgFit = backgroundImagePreserveAspect(bgImage?.fit);
  const showFloor = showBackground && background.floor;
  const showFloorShadow = showBackground && background.floor && background.shadow > 0;
  const floorShadowOpacity = clamp(background.shadow * 0.65, 0, 1);

  const screwX = enc.w / 2 - enc.corner - 2.6;
  const screwY = enc.d / 2 - enc.corner - 2.6;
  const screwPositions: readonly [number, number][] = [
    [-screwX, -screwY],
    [screwX, -screwY],
    [-screwX, screwY],
    [screwX, screwY],
  ];

  const layerFlags = effectiveLayerFlags(project);
  const partNodes: ReactNode[] = project.parts
    .filter((part) => !layerFlags.hiddenParts.has(part.id))
    .map((rawPart) => {
    const part = viewPart(rawPart);
    const centerMm = partCenter(part, enc);
    const px = FACE_CX + centerMm.x * ppm;
    const py = FACE_CY + centerMm.z * ppm;
    const footswitchFootprint = part.component
      ? FOOTSWITCH_FOOTPRINTS[part.component]
      : undefined;
    const extents =
      part.kind === "Slider"
        ? sliderHalfExtents(part) ?? { hx: 8, hz: 36 }
        : part.kind === "Footswitch" && footswitchFootprint
          ? {
              hx: footswitchFootprint.hx * partScale(part),
              hz: footswitchFootprint.hz * partScale(part),
            }
          : partHalfExtents(part);
    const gradientFrame: GradientFrame = {
      cx: px,
      cy: py,
      hx: Math.max(0.05, extents.hx) * ppm,
      hy: Math.max(0.05, extents.hz) * ppm,
    };
    const partRotation = part.rotation ?? 0;
    const paintFor = (
      slot: "color" | "aux",
      gradient: Gradient | null | undefined,
      solid: Rgb,
      variant = "base",
      map?: (rgb: Rgb) => Rgb,
    ): string => {
      if (!gradient) {
        return rgbCss(map ? map(solid) : solid);
      }
      const mapped = map ? mapGradientColors(gradient, map) : gradient;
      return addGradient(
        `fast-grad-part-${part.id}-${slot}-${variant}`,
        mapped,
        gradientFrame,
        partRotation,
      );
    };
    const color = paintFor("color", part.color_gradient, part.color);
    const aux = paintFor("aux", part.aux_gradient, part.aux_color);
    const dialScaleColor = part.dial_scale_color
      ? rgbCss(part.dial_scale_color)
      : aux;
    const faderScaleColor = part.fader_scale_color
      ? rgbCss(part.fader_scale_color)
      : aux;
    const colorLight = (amount: number, variant: string): string =>
      paintFor(
        "color",
        part.color_gradient,
        part.color,
        variant,
        (rgb) => mixWithWhite(rgb, amount),
      );
    const colorDark = (factor: number, variant: string): string =>
      paintFor(
        "color",
        part.color_gradient,
        part.color,
        variant,
        (rgb) => [
          clamp(rgb[0] * factor, 0, 1),
          clamp(rgb[1] * factor, 0, 1),
          clamp(rgb[2] * factor, 0, 1),
        ],
      );
    const finish = FINISH_FILL[part.finish];
    const dialScale = part.kind === "Knob" ? dialScaleGeometry(part) : null;
    const faderScale = part.kind === "Slider" ? faderScaleGeometry(part) : null;

    const rendered = (() => {
    switch (part.kind) {
      case "Knob": {
        if (part.component === "grayhill-947705-017") {
          const r = knobDiameter(part) * 0.5 * ppm;
          return (
            <g
              key={part.id}
              data-part-id={part.id}
              data-part-kind={part.kind}
              data-component-model={part.component}
            >
              <ellipse
                cx={px}
                cy={py + r * 0.12 + 1.5}
                rx={r * 1.03}
                ry={r * 0.98}
                fill="rgba(0,0,0,0.38)"
              />
              <circle
                cx={px}
                cy={py}
                r={r}
                fill={color}
                stroke="rgba(0,0,0,0.55)"
                strokeWidth={Math.max(0.75, r * 0.06)}
              />
              <circle
                cx={px}
                cy={py}
                r={r * 0.93}
                fill="none"
                stroke="rgba(0,0,0,0.22)"
                strokeWidth={Math.max(0.75, r * 0.06)}
                strokeDasharray={`${Math.max(1.5, r * 0.14)} ${Math.max(1.5, r * 0.12)}`}
              />
              <circle
                cx={px}
                cy={py}
                r={r * 0.78}
                fill={colorLight(0.1, "light10")}
                stroke="rgba(0,0,0,0.25)"
                strokeWidth={Math.max(0.5, r * 0.02)}
              />
              <ellipse
                cx={px - r * 0.24}
                cy={py - r * 0.28}
                rx={r * 0.36}
                ry={r * 0.2}
                fill="rgba(255,255,255,0.16)"
              />
              {renderScaleGeometry(
                dialScale,
                px,
                py,
                ppm,
                dialScaleColor,
                "fast-dial-scale",
                part.dial_scale_style,
              )}
              {renderKnobIndicator(part, px, py, ppm, aux)}
            </g>
          );
        }
        if (part.component === "nkk-mrk112-a") {
          const s = partScale(part);
          const r = 9.5 * s * ppm;
          const skirt = colorLight(0.4, "light40");
          const bevel = colorLight(0.18, "light18");
          const bossR = 1.3 * s * ppm;
          return (
            <g
              key={part.id}
              data-part-id={part.id}
              data-part-kind={part.kind}
              data-component-model={part.component}
            >
              <ellipse
                cx={px}
                cy={py + r * 0.1 + 1.5}
                rx={r * 1.03}
                ry={r * 0.98}
                fill="rgba(0,0,0,0.38)"
              />
              <circle
                cx={px}
                cy={py}
                r={r}
                fill={skirt}
                stroke="rgba(0,0,0,0.55)"
                strokeWidth={Math.max(0.75, r * 0.045)}
              />
              <circle
                cx={px}
                cy={py}
                r={r * 0.92}
                fill="none"
                stroke="rgba(0,0,0,0.26)"
                strokeWidth={Math.max(1, r * 0.07)}
                strokeDasharray={`${Math.max(2, r * 0.14)} ${Math.max(2, r * 0.12)}`}
              />
              <circle
                cx={px}
                cy={py}
                r={r * 0.8}
                fill={bevel}
                stroke="rgba(0,0,0,0.28)"
                strokeWidth={Math.max(0.75, r * 0.03)}
              />
              <circle
                cx={px}
                cy={py}
                r={r * 0.66}
                fill={color}
                stroke="rgba(0,0,0,0.35)"
                strokeWidth={Math.max(0.75, r * 0.025)}
              />
              <ellipse
                cx={px - r * 0.25}
                cy={py - r * 0.3}
                rx={r * 0.34}
                ry={r * 0.18}
                fill="rgba(255,255,255,0.16)"
              />
              <circle
                cx={px}
                cy={py}
                r={bossR}
                fill={finish}
                stroke="rgba(0,0,0,0.5)"
                strokeWidth={Math.max(0.6, bossR * 0.18)}
              />
              <circle cx={px} cy={py} r={0.5 * s * ppm} fill="rgba(0,0,0,0.55)" />
              {renderScaleGeometry(
                dialScale,
                px,
                py,
                ppm,
                dialScaleColor,
                "fast-dial-scale",
                part.dial_scale_style,
              )}
              {renderKnobIndicator(part, px, py, ppm, aux)}
            </g>
          );
        }
        if (part.component === "rotary-switch-knob") {
          const s = partScale(part);
          const spx = s * ppm;
          const rBase = 13.5 * spx;
          const rotationAngle = 270 * clamp(part.value, 0, 1) - 135;
          const wing = rotaryWingPath(px, py, spx);
          return (
            <g
              key={part.id}
              className="fast-hardware fast-hardware-rotary-knob"
              data-part-id={part.id}
              data-part-kind={part.kind}
              data-component-model={part.component}
            >
              <ellipse
                cx={px}
                cy={py + rBase * 0.12 + 1.5}
                rx={rBase * 1.03}
                ry={rBase * 0.98}
                fill="rgba(0,0,0,0.38)"
              />
              <circle
                cx={px}
                cy={py}
                r={rBase}
                fill={color}
                stroke="rgba(0,0,0,0.55)"
                strokeWidth={Math.max(0.75, rBase * 0.055)}
              />
              <circle
                cx={px}
                cy={py}
                r={rBase * 0.86}
                fill={colorLight(0.12, "base-bevel")}
                stroke="rgba(0,0,0,0.28)"
                strokeWidth={Math.max(0.5, rBase * 0.025)}
              />
              <ellipse
                cx={px - rBase * 0.32}
                cy={py - rBase * 0.34}
                rx={rBase * 0.42}
                ry={rBase * 0.22}
                fill="rgba(255,255,255,0.16)"
                transform={`rotate(-32 ${px - rBase * 0.32} ${py - rBase * 0.34})`}
              />
              <g transform={`rotate(${rotationAngle} ${px} ${py})`}>
                <path
                  d={wing}
                  transform={`translate(${(2.2 * spx).toFixed(2)} ${(3 * spx).toFixed(2)})`}
                  fill="rgba(0,0,0,0.28)"
                />
                <path
                  d={wing}
                  fill={colorLight(0.04, "wing")}
                  stroke="rgba(0,0,0,0.55)"
                  strokeWidth={Math.max(0.75, rBase * 0.055)}
                  strokeLinejoin="round"
                />
                <line
                  x1={px - 3.2 * spx}
                  y1={py - 18 * spx}
                  x2={px - 3.2 * spx}
                  y2={py + 8 * spx}
                  stroke="rgba(255,255,255,0.12)"
                  strokeWidth={Math.max(0.8, 1.2 * spx)}
                  strokeLinecap="round"
                />
                <circle
                  cx={px}
                  cy={py}
                  r={3.35 * spx}
                  fill={colorLight(0.18, "boss")}
                  stroke="rgba(0,0,0,0.35)"
                  strokeWidth={Math.max(0.5, rBase * 0.025)}
                />
                <circle
                  cx={px}
                  cy={py}
                  r={1.9 * spx}
                  fill="#15171c"
                  stroke="rgba(0,0,0,0.55)"
                  strokeWidth={Math.max(0.5, rBase * 0.02)}
                />
                <circle
                  cx={px - 0.55 * spx}
                  cy={py - 0.65 * spx}
                  r={0.55 * spx}
                  fill="rgba(255,255,255,0.18)"
                />
              </g>
              {renderScaleGeometry(
                dialScale,
                px,
                py,
                ppm,
                dialScaleColor,
                "fast-dial-scale",
                part.dial_scale_style,
              )}
              {renderKnobIndicator(part, px, py, ppm, aux)}
            </g>
          );
        }
        const r = knobDiameter(part) * 0.5 * ppm;
        const angle = ((135 + 270 * clamp(part.value, 0, 1)) * Math.PI) / 180;
        const sin = Math.sin(angle);
        const cos = Math.cos(angle);
        const pointerScale = clamp(part.pointer_scale ?? 1, 0.3, 2.5);
        return (
          <g
            key={part.id}
            data-part-id={part.id}
            data-part-kind={part.kind}
            data-component-model={part.component || undefined}
          >
            <ellipse
              cx={px}
              cy={py + r * 0.12 + 1.5}
              rx={r * 1.03}
              ry={r * 0.98}
              fill="rgba(0,0,0,0.38)"
            />
            <circle
              cx={px}
              cy={py}
              r={r}
              fill={finish}
              stroke="rgba(0,0,0,0.55)"
              strokeWidth={Math.max(1, r * 0.05)}
            />
            <circle
              cx={px}
              cy={py}
              r={r * 0.86}
              fill={color}
              stroke="rgba(0,0,0,0.3)"
              strokeWidth={Math.max(0.75, r * 0.025)}
            />
            <ellipse
              cx={px - r * 0.28}
              cy={py - r * 0.32}
              rx={r * 0.42}
              ry={r * 0.24}
              fill="rgba(255,255,255,0.16)"
              transform={`rotate(-32 ${px - r * 0.28} ${py - r * 0.32})`}
            />
            <line
              x1={px + cos * r * 0.14}
              y1={py + sin * r * 0.14}
              x2={px + cos * r * 0.74}
              y2={py + sin * r * 0.74}
              stroke={aux}
              strokeWidth={Math.max(1.5, r * 0.12 * pointerScale)}
              strokeLinecap="round"
            />
            {renderScaleGeometry(
              dialScale,
              px,
              py,
              ppm,
              dialScaleColor,
              "fast-dial-scale",
              part.dial_scale_style,
            )}
            {renderKnobIndicator(part, px, py, ppm, aux)}
          </g>
        );
      }
      case "Toggle": {
        if (part.component === "mts-102-a2") {
          const s = partScale(part);
          const r = 5.5 * s * ppm;
          const dir = part.on ? -1 : 1;
          const leverEndX = px + dir * 3.3 * s * ppm;
          return (
            <g
              key={part.id}
              data-part-id={part.id}
              data-part-kind={part.kind}
              data-component-model={part.component}
            >
              <ellipse
                cx={px}
                cy={py + r * 0.3}
                rx={r * 1.03}
                ry={r * 0.9}
                fill="rgba(0,0,0,0.32)"
              />
              <circle
                cx={px}
                cy={py}
                r={r}
                fill={finish}
                stroke="rgba(0,0,0,0.5)"
                strokeWidth={Math.max(0.75, r * 0.07)}
              />
              <circle
                cx={px}
                cy={py}
                r={r * 0.9}
                fill="none"
                stroke="rgba(0,0,0,0.3)"
                strokeWidth={Math.max(0.75, r * 0.07)}
                strokeDasharray={`${Math.max(1.5, r * 0.14)} ${Math.max(1.5, r * 0.12)}`}
              />
              <circle
                cx={px}
                cy={py}
                r={r * 0.68}
                fill={finish}
                stroke="rgba(0,0,0,0.45)"
                strokeWidth={Math.max(0.6, r * 0.04)}
              />
              <ellipse
                cx={px - r * 0.22}
                cy={py - r * 0.24}
                rx={r * 0.34}
                ry={r * 0.18}
                fill="rgba(255,255,255,0.12)"
              />
              <g className="fast-toggle-lever">
                <line
                  x1={px}
                  y1={py + 0.5 * ppm}
                  x2={leverEndX}
                  y2={py + 0.5 * ppm}
                  stroke="rgba(0,0,0,0.28)"
                  strokeWidth={Math.max(2, 3.4 * s * ppm)}
                  strokeLinecap="round"
                />
                <line
                  x1={px}
                  y1={py}
                  x2={leverEndX}
                  y2={py}
                  stroke="rgba(12,14,18,0.85)"
                  strokeWidth={Math.max(2, 3.4 * s * ppm)}
                  strokeLinecap="round"
                />
                <line
                  x1={px}
                  y1={py}
                  x2={leverEndX}
                  y2={py}
                  stroke={finish}
                  strokeWidth={Math.max(1.5, 2.6 * s * ppm)}
                  strokeLinecap="round"
                />
                <circle
                  cx={leverEndX}
                  cy={py}
                  r={1.5 * s * ppm}
                  fill={finish}
                  stroke="rgba(0,0,0,0.55)"
                  strokeWidth={Math.max(0.75, 0.45 * s * ppm)}
                />
                <ellipse
                  cx={leverEndX - 0.45 * s * ppm}
                  cy={py - 0.45 * s * ppm}
                  rx={0.55 * s * ppm}
                  ry={0.32 * s * ppm}
                  fill="rgba(255,255,255,0.35)"
                />
              </g>
            </g>
          );
        }
        const s = partScale(part);
        const outerR = 7.5 * s * ppm;
        const nutR = 4.5 * s * ppm;
        const collarR = 2.8 * s * ppm;
        const ballR = 2.35 * s * ppm;
        const dir = part.on ? -1 : 1;
        const leverEndX = px + dir * 3.85 * s * ppm;
        return (
          <g
            key={part.id}
            data-part-id={part.id}
            data-part-kind={part.kind}
            data-component-model={part.component || undefined}
          >
            <ellipse
              cx={px}
              cy={py + outerR * 0.35}
              rx={outerR * 1.05}
              ry={outerR * 0.6}
              fill="rgba(0,0,0,0.3)"
            />
            <circle
              cx={px}
              cy={py}
              r={outerR}
              fill={finish}
              stroke="rgba(0,0,0,0.5)"
              strokeWidth={Math.max(0.75, outerR * 0.08)}
            />
            <ellipse
              cx={px - outerR * 0.3}
              cy={py - outerR * 0.35}
              rx={outerR * 0.4}
              ry={outerR * 0.2}
              fill="rgba(255,255,255,0.22)"
            />
            <circle
              cx={px}
              cy={py}
              r={nutR}
              fill={finish}
              stroke="rgba(0,0,0,0.45)"
              strokeWidth={Math.max(0.75, outerR * 0.06)}
            />
            <circle
              cx={px}
              cy={py}
              r={collarR}
              fill={finish}
              stroke="rgba(0,0,0,0.4)"
              strokeWidth={Math.max(0.6, outerR * 0.05)}
            />
            <ellipse
              cx={px - collarR * 0.3}
              cy={py - collarR * 0.32}
              rx={collarR * 0.45}
              ry={collarR * 0.22}
              fill="rgba(255,255,255,0.2)"
            />
            <g className="fast-toggle-lever">
              <line
                x1={px}
                y1={py + 0.6 * ppm}
                x2={leverEndX}
                y2={py + 0.6 * ppm}
                stroke="rgba(0,0,0,0.28)"
                strokeWidth={Math.max(2, 2.4 * s * ppm)}
                strokeLinecap="round"
              />
              <line
                x1={px}
                y1={py}
                x2={leverEndX}
                y2={py}
                stroke="rgba(12,14,18,0.85)"
                strokeWidth={Math.max(1.8, 2.2 * s * ppm)}
                strokeLinecap="round"
              />
              <line
                x1={px}
                y1={py}
                x2={leverEndX}
                y2={py}
                stroke={finish}
                strokeWidth={Math.max(1.1, 1.5 * s * ppm)}
                strokeLinecap="round"
              />
              <circle
                cx={leverEndX}
                cy={py}
                r={ballR}
                fill={finish}
                stroke="rgba(0,0,0,0.55)"
                strokeWidth={Math.max(0.75, ballR * 0.18)}
              />
              <ellipse
                cx={leverEndX - ballR * 0.32}
                cy={py - ballR * 0.34}
                rx={ballR * 0.3}
                ry={ballR * 0.18}
                fill="rgba(255,255,255,0.45)"
              />
            </g>
          </g>
        );
      }
      case "Led": {
        const def = part.component ? componentDef(part.component) : undefined;
        const s = partScale(part);
        const spx = s * ppm;
        const R = (def ? def.diameter * s * 0.5 : Math.max(part.size, 4) * 0.5) * ppm;
        const lensFill = part.on ? color : aux;
        const glowId = `fast-led-glow-${part.id}`;
        if (part.on && !gradientIds.has(glowId)) {
          gradientIds.add(glowId);
          gradientDefs.push(
            <radialGradient key={glowId} id={glowId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={rgbCss(part.color)} stopOpacity={0.85} />
              <stop offset="25%" stopColor={rgbCss(part.color)} stopOpacity={0.55} />
              <stop offset="50%" stopColor={rgbCss(part.color)} stopOpacity={0.28} />
              <stop offset="75%" stopColor={rgbCss(part.color)} stopOpacity={0.08} />
              <stop offset="100%" stopColor={rgbCss(part.color)} stopOpacity={0} />
            </radialGradient>,
          );
        }
        const glowFor = (outerR: number): ReactNode =>
          part.on ? (
            <circle cx={px} cy={py} r={outerR * 4.2} fill={`url(#${glowId})`} />
          ) : null;
        const lensHighlight = (lensR: number, domed = false): ReactNode => (
          <>
            {part.on ? (
              <circle
                cx={px - lensR * 0.28}
                cy={py - lensR * 0.3}
                r={lensR * (domed ? 0.44 : 0.34)}
                fill="rgba(255,255,255,0.85)"
              />
            ) : (
              <ellipse
                cx={px - lensR * 0.3}
                cy={py - lensR * 0.32}
                rx={lensR * 0.34}
                ry={lensR * 0.18}
                fill="rgba(255,255,255,0.22)"
              />
            )}
            {domed && part.on && (
              <circle
                cx={px - lensR * 0.58}
                cy={py - lensR * 0.56}
                r={lensR * 0.16}
                fill="rgba(255,255,255,0.65)"
              />
            )}
          </>
        );
        if (
          part.component === "led-bezel-round-5mm" ||
          part.component === "led-bezel-round-3mm"
        ) {
          const large = part.component === "led-bezel-round-5mm";
          const outer = (large ? 4.75 : 3.2) * spx;
          const topRim = (large ? 3.5 : 2.25) * spx;
          const lensR = (large ? 2.5 : 1.58) * spx;
          return (
            <g
              key={part.id}
              className="fast-hardware fast-led-round"
              data-part-id={part.id}
              data-part-kind={part.kind}
              data-component-model={part.component}
            >
              {glowFor(outer)}
              <ellipse
                cx={px}
                cy={py + outer * 0.16}
                rx={outer * 1.04}
                ry={outer * 0.94}
                fill="rgba(0,0,0,0.3)"
              />
              <circle
                cx={px}
                cy={py}
                r={outer}
                fill={shadeHex(finish, 0.82)}
                stroke="rgba(0,0,0,0.55)"
                strokeWidth={Math.max(0.75, outer * 0.06)}
              />
              <circle
                cx={px}
                cy={py}
                r={topRim}
                fill={shadeHex(finish, 1.06)}
                stroke="rgba(0,0,0,0.35)"
                strokeWidth={Math.max(0.5, outer * 0.03)}
              />
              <ellipse
                cx={px - outer * 0.3}
                cy={py - outer * 0.34}
                rx={outer * 0.34}
                ry={outer * 0.16}
                fill="rgba(255,255,255,0.2)"
                transform={`rotate(-32 ${px - outer * 0.3} ${py - outer * 0.34})`}
              />
              <circle
                cx={px}
                cy={py}
                r={lensR * 1.1}
                fill="rgba(0,0,0,0.35)"
              />
              <circle
                cx={px}
                cy={py}
                r={lensR}
                fill={lensFill}
                stroke="rgba(0,0,0,0.65)"
                strokeWidth={Math.max(0.75, lensR * 0.11)}
              />
              {lensHighlight(lensR)}
            </g>
          );
        }
        if (part.component === "led-bezel-domed-5mm") {
          const outer = 4.95 * spx;
          const topRim = 3.25 * spx;
          const lensR = 2.5 * spx;
          return (
            <g
              key={part.id}
              className="fast-hardware fast-led-domed"
              data-part-id={part.id}
              data-part-kind={part.kind}
              data-component-model={part.component}
            >
              {glowFor(outer)}
              <ellipse
                cx={px}
                cy={py + outer * 0.16}
                rx={outer * 1.04}
                ry={outer * 0.94}
                fill="rgba(0,0,0,0.3)"
              />
              <circle
                cx={px}
                cy={py}
                r={outer}
                fill={shadeHex(finish, 1.04)}
                stroke="rgba(0,0,0,0.55)"
                strokeWidth={Math.max(0.75, outer * 0.06)}
              />
              <circle
                cx={px}
                cy={py}
                r={outer * 0.86}
                fill="none"
                stroke="rgba(255,255,255,0.14)"
                strokeWidth={Math.max(0.5, outer * 0.035)}
              />
              <ellipse
                cx={px - outer * 0.32}
                cy={py - outer * 0.36}
                rx={outer * 0.38}
                ry={outer * 0.18}
                fill="rgba(255,255,255,0.2)"
                transform={`rotate(-32 ${px - outer * 0.32} ${py - outer * 0.36})`}
              />
              <circle
                cx={px}
                cy={py}
                r={topRim}
                fill={shadeHex(finish, 0.78)}
                stroke="rgba(0,0,0,0.4)"
                strokeWidth={Math.max(0.5, outer * 0.035)}
              />
              <circle
                cx={px}
                cy={py}
                r={lensR * 1.1}
                fill="rgba(0,0,0,0.34)"
              />
              <circle
                cx={px}
                cy={py}
                r={lensR}
                fill={lensFill}
                stroke="rgba(0,0,0,0.65)"
                strokeWidth={Math.max(0.75, lensR * 0.11)}
              />
              {lensHighlight(lensR, true)}
            </g>
          );
        }
        if (
          part.component === "led-bezel-square-5mm" ||
          part.component === "led-bezel-square-3mm"
        ) {
          const large = part.component === "led-bezel-square-5mm";
          const half = (large ? 5.25 : 4.0) * spx;
          const corner = (large ? 1.55 : 1.15) * spx;
          const lensR = (large ? 2.5 : 1.58) * spx;
          const side = half * 2;
          return (
            <g
              key={part.id}
              className="fast-hardware fast-led-square"
              data-part-id={part.id}
              data-part-kind={part.kind}
              data-component-model={part.component}
            >
              {glowFor(half)}
              <rect
                x={px - half + 1.5}
                y={py - half + 2.5}
                width={side}
                height={side}
                rx={corner}
                fill="rgba(0,0,0,0.3)"
              />
              <rect
                x={px - half}
                y={py - half}
                width={side}
                height={side}
                rx={corner}
                fill={shadeHex(finish, 0.82)}
                stroke="rgba(0,0,0,0.55)"
                strokeWidth={Math.max(0.75, half * 0.06)}
              />
              <rect
                x={px - half * 0.84}
                y={py - half * 0.84}
                width={half * 1.68}
                height={half * 1.68}
                rx={corner * 0.8}
                fill={shadeHex(finish, 1.03)}
                stroke="rgba(0,0,0,0.3)"
                strokeWidth={Math.max(0.5, half * 0.035)}
              />
              <ellipse
                cx={px - half * 0.38}
                cy={py - half * 0.46}
                rx={half * 0.34}
                ry={half * 0.14}
                fill="rgba(255,255,255,0.18)"
                transform={`rotate(-32 ${px - half * 0.38} ${py - half * 0.46})`}
              />
              <circle
                cx={px}
                cy={py}
                r={lensR * 1.1}
                fill="rgba(0,0,0,0.35)"
              />
              <circle
                cx={px}
                cy={py}
                r={lensR}
                fill={lensFill}
                stroke="rgba(0,0,0,0.65)"
                strokeWidth={Math.max(0.75, lensR * 0.11)}
              />
              {lensHighlight(lensR)}
            </g>
          );
        }
        if (part.component === "led-holder-plastic-5mm") {
          const outer = 4.6 * spx;
          const collar = 3.3 * spx;
          const lensR = 2.5 * spx;
          return (
            <g
              key={part.id}
              className="fast-hardware fast-led-holder"
              data-part-id={part.id}
              data-part-kind={part.kind}
              data-component-model={part.component}
            >
              {glowFor(outer)}
              <ellipse
                cx={px}
                cy={py + outer * 0.16}
                rx={outer * 1.04}
                ry={outer * 0.94}
                fill="rgba(0,0,0,0.3)"
              />
              <circle
                cx={px}
                cy={py}
                r={outer}
                fill={shadeHex(finish, 0.8)}
                stroke="rgba(0,0,0,0.55)"
                strokeWidth={Math.max(0.75, outer * 0.06)}
              />
              <circle
                cx={px}
                cy={py}
                r={outer * 0.88}
                fill="none"
                stroke="rgba(255,255,255,0.14)"
                strokeWidth={Math.max(0.5, outer * 0.035)}
              />
              <circle
                cx={px}
                cy={py}
                r={collar}
                fill={shadeHex(finish, 1.05)}
                stroke="rgba(0,0,0,0.5)"
                strokeWidth={Math.max(0.65, outer * 0.045)}
              />
              <circle
                cx={px}
                cy={py}
                r={collar * 0.86}
                fill="none"
                stroke="rgba(0,0,0,0.22)"
                strokeWidth={Math.max(0.5, outer * 0.03)}
              />
              <ellipse
                cx={px - collar * 0.32}
                cy={py - collar * 0.36}
                rx={collar * 0.36}
                ry={collar * 0.16}
                fill="rgba(255,255,255,0.2)"
                transform={`rotate(-32 ${px - collar * 0.32} ${py - collar * 0.36})`}
              />
              <circle
                cx={px}
                cy={py}
                r={lensR * 1.12}
                fill="rgba(0,0,0,0.38)"
              />
              <circle
                cx={px}
                cy={py}
                r={lensR}
                fill={lensFill}
                stroke="rgba(0,0,0,0.65)"
                strokeWidth={Math.max(0.75, lensR * 0.11)}
              />
              {lensHighlight(lensR)}
            </g>
          );
        }
        if (part.component === "led-bezel-hex-5mm") {
          const hexR = 5.31 * spx;
          const collar = 3.55 * spx;
          const lensR = 2.5 * spx;
          return (
            <g
              key={part.id}
              className="fast-hardware fast-led-hex"
              data-part-id={part.id}
              data-part-kind={part.kind}
              data-component-model={part.component}
            >
              {glowFor(hexR)}
              <ellipse
                cx={px}
                cy={py + hexR * 0.14}
                rx={hexR * 1.02}
                ry={hexR * 0.9}
                fill="rgba(0,0,0,0.32)"
              />
              <polygon
                points={polygonPoints(px, py, hexR, 6)}
                fill={shadeHex(finish, 0.82)}
                stroke="rgba(0,0,0,0.55)"
                strokeWidth={Math.max(0.75, hexR * 0.055)}
              />
              <ellipse
                cx={px - hexR * 0.3}
                cy={py - hexR * 0.36}
                rx={hexR * 0.38}
                ry={hexR * 0.16}
                fill="rgba(255,255,255,0.16)"
                transform={`rotate(-32 ${px - hexR * 0.3} ${py - hexR * 0.36})`}
              />
              <circle
                cx={px}
                cy={py}
                r={collar}
                fill={shadeHex(finish, 1.05)}
                stroke="rgba(0,0,0,0.5)"
                strokeWidth={Math.max(0.65, hexR * 0.04)}
              />
              <circle
                cx={px}
                cy={py}
                r={collar * 0.85}
                fill="none"
                stroke="rgba(0,0,0,0.2)"
                strokeWidth={Math.max(0.5, hexR * 0.028)}
              />
              <circle
                cx={px}
                cy={py}
                r={lensR * 1.1}
                fill="rgba(0,0,0,0.35)"
              />
              <circle
                cx={px}
                cy={py}
                r={lensR}
                fill={lensFill}
                stroke="rgba(0,0,0,0.65)"
                strokeWidth={Math.max(0.75, lensR * 0.11)}
              />
              {lensHighlight(lensR)}
            </g>
          );
        }
        return (
          <g
            key={part.id}
            data-part-id={part.id}
            data-part-kind={part.kind}
            data-component-model={part.component || undefined}
          >
            {part.on && (
              <circle cx={px} cy={py} r={R * 4.2} fill={`url(#${glowId})`} />
            )}
            <circle
              cx={px}
              cy={py}
              r={R * 1.15}
              fill={finish}
              stroke="rgba(0,0,0,0.5)"
              strokeWidth={Math.max(0.75, R * 0.08)}
            />
            <circle
              cx={px}
              cy={py}
              r={R}
              fill={lensFill}
              stroke="rgba(0,0,0,0.65)"
              strokeWidth={Math.max(0.75, R * 0.08)}
            />
            {part.on && (
              <circle
                cx={px - R * 0.28}
                cy={py - R * 0.3}
                r={R * 0.34}
                fill="rgba(255,255,255,0.85)"
              />
            )}
          </g>
        );
      }
      case "Footswitch": {
        if (part.component === "3pdt-led-footswitch") {
          const s = partScale(part);
          const ringR = 10.65 * s * ppm;
          const bodyR = 8.0 * s * ppm;
          const nutR = 7.0 * s * ppm;
          const capR = 5.59 * s * ppm;
          const tipR = 4.85 * s * ppm;
          const tipFill = part.cap_top_color ? color : finish;
          const nutPoints = Array.from({ length: 6 }, (_, index) => {
            const angle = (Math.PI / 3) * index;
            return `${px + Math.cos(angle) * nutR},${py + Math.sin(angle) * nutR}`;
          }).join(" ");
          return (
            <g
              key={part.id}
              data-part-id={part.id}
              data-part-kind={part.kind}
              data-component-model={part.component}
            >
              <ellipse
                cx={px}
                cy={py + ringR * 0.2}
                rx={ringR * 1.02}
                ry={ringR * 0.9}
                fill="rgba(0,0,0,0.32)"
              />
              <circle
                className="fast-footswitch-ring"
                cx={px}
                cy={py}
                r={ringR}
                fill={aux}
                stroke="rgba(0,0,0,0.5)"
                strokeWidth={Math.max(0.75, ringR * 0.05)}
              />
              <circle
                cx={px}
                cy={py}
                r={bodyR}
                fill={finish}
                stroke="rgba(0,0,0,0.5)"
                strokeWidth={Math.max(0.75, bodyR * 0.05)}
              />
              <polygon
                points={nutPoints}
                fill={shadeHex(finish, 0.8)}
                stroke="rgba(0,0,0,0.5)"
                strokeWidth={Math.max(0.75, nutR * 0.045)}
              />
              <circle
                cx={px}
                cy={py}
                r={capR}
                fill={shadeHex(finish, 1.12)}
                stroke="rgba(0,0,0,0.5)"
                strokeWidth={Math.max(0.75, capR * 0.055)}
              />
              <circle
                cx={px}
                cy={py}
                r={tipR}
                fill={tipFill}
                stroke="rgba(0,0,0,0.5)"
                strokeWidth={Math.max(0.75, tipR * 0.045)}
              />
              <ellipse
                cx={px - tipR * 0.28}
                cy={py - tipR * 0.3}
                rx={tipR * 0.4}
                ry={tipR * 0.2}
                fill="rgba(255,255,255,0.2)"
              />
            </g>
          );
        }
        if (part.component === "3pdt-footswitch") {
          const s = partScale(part);
          const spx = s * ppm;
          const collarR = 6.5 * spx;
          const bushingR = 5.95 * spx;
          const capR = 5.0 * spx;
          const tipR = 4.5 * spx;
          const tipFill = part.cap_top_color ? color : finish;
          return (
            <g
              key={part.id}
              className="fast-hardware fast-hardware-footswitch-3pdt"
              data-part-id={part.id}
              data-part-kind={part.kind}
              data-component-model={part.component}
            >
              <ellipse
                cx={px}
                cy={py + collarR * 0.22}
                rx={collarR * 1.04}
                ry={collarR * 0.94}
                fill="rgba(0,0,0,0.34)"
              />
              <polygon
                points={polygonPoints(px, py, collarR, 16)}
                fill={shadeHex(finish, 0.84)}
                stroke="rgba(0,0,0,0.55)"
                strokeWidth={Math.max(0.75, collarR * 0.06)}
              />
              {Array.from({ length: 16 }, (_, index) => {
                const angle = (Math.PI * 2 * index) / 16;
                return (
                  <line
                    key={index}
                    x1={px + Math.cos(angle) * collarR * 0.82}
                    y1={py + Math.sin(angle) * collarR * 0.82}
                    x2={px + Math.cos(angle) * collarR * 0.99}
                    y2={py + Math.sin(angle) * collarR * 0.99}
                    stroke="rgba(0,0,0,0.2)"
                    strokeWidth={Math.max(0.5, collarR * 0.04)}
                  />
                );
              })}
              <circle
                cx={px}
                cy={py}
                r={bushingR}
                fill={shadeHex(finish, 0.93)}
                stroke="rgba(0,0,0,0.48)"
                strokeWidth={Math.max(0.65, collarR * 0.045)}
              />
              <circle
                cx={px}
                cy={py}
                r={bushingR * 0.97}
                fill="none"
                stroke="rgba(255,255,255,0.16)"
                strokeWidth={Math.max(0.5, collarR * 0.03)}
                strokeDasharray={`${(collarR * 0.09).toFixed(2)} ${(collarR * 0.07).toFixed(2)}`}
              />
              <circle
                cx={px}
                cy={py}
                r={capR}
                fill={shadeHex(finish, 1.06)}
                stroke="rgba(0,0,0,0.5)"
                strokeWidth={Math.max(0.75, capR * 0.055)}
              />
              {Array.from({ length: 24 }, (_, index) => {
                const angle = (Math.PI * 2 * index) / 24;
                return (
                  <line
                    key={index}
                    x1={px + Math.cos(angle) * capR * 0.86}
                    y1={py + Math.sin(angle) * capR * 0.86}
                    x2={px + Math.cos(angle) * capR * 0.98}
                    y2={py + Math.sin(angle) * capR * 0.98}
                    stroke="rgba(0,0,0,0.16)"
                    strokeWidth={Math.max(0.4, capR * 0.03)}
                  />
                );
              })}
              <circle
                cx={px}
                cy={py}
                r={tipR}
                fill={tipFill}
                stroke="rgba(0,0,0,0.5)"
                strokeWidth={Math.max(0.75, tipR * 0.055)}
              />
              <ellipse
                cx={px - tipR * 0.28}
                cy={py - tipR * 0.3}
                rx={tipR * 0.4}
                ry={tipR * 0.2}
                fill="rgba(255,255,255,0.2)"
              />
            </g>
          );
        }
        if (part.component === "3pdt-nut-footswitch") {
          const s = partScale(part);
          const spx = s * ppm;
          const flangeR = 8.5 * spx;
          const hexR = 8.08 * spx;
          const capR = 4.4 * spx;
          const tipR = 3.4 * spx;
          const tipFill = part.cap_top_color ? color : finish;
          return (
            <g
              key={part.id}
              className="fast-hardware fast-hardware-footswitch-3pdt-nut"
              data-part-id={part.id}
              data-part-kind={part.kind}
              data-component-model={part.component}
            >
              <ellipse
                cx={px}
                cy={py + flangeR * 0.18}
                rx={flangeR * 1.02}
                ry={flangeR * 0.92}
                fill="rgba(0,0,0,0.32)"
              />
              <circle
                cx={px}
                cy={py}
                r={flangeR}
                fill={shadeHex(finish, 0.82)}
                stroke="rgba(0,0,0,0.55)"
                strokeWidth={Math.max(0.75, flangeR * 0.05)}
              />
              <ellipse
                cx={px - flangeR * 0.28}
                cy={py - flangeR * 0.32}
                rx={flangeR * 0.46}
                ry={flangeR * 0.2}
                fill="rgba(255,255,255,0.14)"
              />
              <polygon
                points={polygonPoints(px, py, hexR, 6)}
                fill={shadeHex(finish, 0.96)}
                stroke="rgba(0,0,0,0.52)"
                strokeWidth={Math.max(0.75, hexR * 0.05)}
              />
              <polygon
                points={polygonPoints(px, py, hexR * 0.82, 6)}
                fill="none"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth={Math.max(0.5, hexR * 0.028)}
              />
              <circle
                cx={px}
                cy={py}
                r={capR}
                fill={shadeHex(finish, 1.09)}
                stroke="rgba(0,0,0,0.5)"
                strokeWidth={Math.max(0.75, capR * 0.055)}
              />
              <circle
                cx={px}
                cy={py}
                r={capR * 0.87}
                fill="none"
                stroke="rgba(0,0,0,0.22)"
                strokeWidth={Math.max(0.5, capR * 0.035)}
              />
              <circle
                cx={px}
                cy={py}
                r={tipR}
                fill={tipFill}
                stroke="rgba(0,0,0,0.5)"
                strokeWidth={Math.max(0.75, tipR * 0.055)}
              />
              <ellipse
                cx={px - tipR * 0.28}
                cy={py - tipR * 0.3}
                rx={tipR * 0.4}
                ry={tipR * 0.2}
                fill="rgba(255,255,255,0.2)"
              />
            </g>
          );
        }
        if (part.component === "momentary-footswitch") {
          const s = partScale(part);
          const spx = s * ppm;
          const halfW = 38.5 * spx;
          const halfH = 49 * spx;
          const cover = momentaryCoverPath(px, py, halfW, halfH);
          const innerCover = momentaryCoverPath(
            px,
            py,
            halfW - 1.6 * spx,
            halfH - 1.6 * spx,
          );
          const headFill = part.cap_top_color ? color : finish;
          return (
            <g
              key={part.id}
              className="fast-hardware fast-hardware-footswitch-momentary"
              data-part-id={part.id}
              data-part-kind={part.kind}
              data-component-model={part.component}
            >
              <path
                d={cover}
                transform={`translate(${(2.5 * spx).toFixed(2)} ${(4 * spx).toFixed(2)})`}
                fill="rgba(0,0,0,0.35)"
              />
              <path
                d={cover}
                fill={headFill}
                stroke="rgba(0,0,0,0.55)"
                strokeWidth={Math.max(0.75, spx * 0.35)}
                strokeLinejoin="round"
              />
              <path
                d={innerCover}
                fill="none"
                stroke="rgba(255,255,255,0.14)"
                strokeWidth={Math.max(0.6, spx * 0.24)}
                strokeLinejoin="round"
              />
            </g>
          );
        }
        const s = partScale(part);
        const outerR = 14 * s * ppm;
        const innerR = 9.5 * s * ppm;
        const capFill = part.cap_top_color ? color : finish;
        return (
          <g
            key={part.id}
            data-part-id={part.id}
            data-part-kind={part.kind}
            data-component-model={part.component || undefined}
          >
            <ellipse
              cx={px}
              cy={py + outerR * 0.25}
              rx={outerR * 1.02}
              ry={outerR * 0.85}
              fill="rgba(0,0,0,0.32)"
            />
            <circle
              cx={px}
              cy={py}
              r={outerR}
              fill={finish}
              stroke="rgba(0,0,0,0.5)"
              strokeWidth={Math.max(0.8, outerR * 0.06)}
            />
            <circle
              cx={px}
              cy={py}
              r={outerR * 0.76}
              fill="none"
              stroke="rgba(10,10,12,0.55)"
              strokeWidth={Math.max(0.8, outerR * 0.06)}
            />
            <circle
              cx={px}
              cy={py}
              r={innerR}
              fill={capFill}
              stroke="rgba(0,0,0,0.5)"
              strokeWidth={Math.max(0.75, innerR * 0.06)}
            />
            <ellipse
              cx={px - innerR * 0.3}
              cy={py - innerR * 0.32}
              rx={innerR * 0.42}
              ry={innerR * 0.22}
              fill="rgba(255,255,255,0.2)"
            />
          </g>
        );
      }
      case "Jack": {
        const s = partScale(part);
        const spx = s * ppm;
        const wall = jackPlacement(part, enc).wall;
        const angle = jackWallRotationDeg(wall);
        const layers = [
          { lxStart: 0, lxEnd: 0.75, halfHeight: 6.2 },
          { lxStart: 0.55, lxEnd: 2.05, halfHeight: 5.7 },
          { lxStart: 1.65, lxEnd: 3.38, halfHeight: 4.6 },
        ];
        const strokeWidth = Math.max(0.75, spx * 0.12);
        const shadowHeight = 2 * 6.2 * spx;
        return (
          <g
            key={part.id}
            data-part-id={part.id}
            data-part-kind={part.kind}
            data-component-model={part.component || undefined}
          >
            <g transform={`translate(${px} ${py}) rotate(${angle})`}>
              <rect
                x={0}
                y={-6.2 * spx + 0.5 * ppm}
                width={3.38 * spx}
                height={shadowHeight}
                rx={Math.min(shadowHeight / 2, 1.6 * spx)}
                fill="rgba(0,0,0,0.32)"
              />
              {layers.map((layer) => {
                const x1 = layer.lxStart * spx;
                const x2 = layer.lxEnd * spx;
                const height = 2 * layer.halfHeight * spx;
                return (
                  <rect
                    key={layer.lxStart}
                    x={x1}
                    y={-layer.halfHeight * spx}
                    width={x2 - x1}
                    height={height}
                    rx={Math.min(height / 2, 1.6 * spx)}
                    fill={finish}
                    stroke="rgba(0,0,0,0.5)"
                    strokeWidth={strokeWidth}
                  />
                );
              })}
              <ellipse
                cx={2.35 * spx}
                cy={-2.1 * spx}
                rx={0.82 * spx}
                ry={0.42 * spx}
                fill="rgba(255,255,255,0.22)"
              />
            </g>
          </g>
        );
      }
      case "Slider": {
        const s = partScale(part);
        const def = componentDef(part.component);
        const ext = sliderGrooveHalfExtents(part) ?? { hx: 1.25, hz: 26.0 };
        const grooveW = ext.hx * 2 * ppm;
        const grooveL = ext.hz * 2 * ppm;
        const capW = (def?.capHalfW ?? 6.5) * 2 * s * ppm;
        const capL = (def?.capHalfL ?? 12.3) * 2 * s * ppm;
        const travel = (def?.slideTravel ?? 46) * s * ppm;
        const capY = py - travel * ((part.value ?? 0.5) - 0.5);
        const spx = s * ppm;
        const capX = px - capW / 2;
        const capTop = capY - capL / 2;
        const capStroke = Math.max(0.75, ppm * 0.11);
        const capShell = (
          variant: string,
          radius: number,
          inset: number,
          children: ReactNode,
        ): ReactNode => (
          <>
            <rect
              x={capX + 1.5}
              y={capTop + 2.5}
              width={capW}
              height={capL}
              rx={radius}
              fill="rgba(0,0,0,0.35)"
            />
            <rect
              data-slider-cap="true"
              className={`fast-slider-cap fast-cap-${variant}`}
              x={capX}
              y={capTop}
              width={capW}
              height={capL}
              rx={radius}
              fill={colorDark(0.84, `${variant}-bevel`)}
              stroke="rgba(0,0,0,0.55)"
              strokeWidth={capStroke}
            />
            <rect
              x={capX + inset}
              y={capTop + inset}
              width={Math.max(0, capW - inset * 2)}
              height={Math.max(0, capL - inset * 2)}
              rx={Math.max(0, radius - inset * 0.55)}
              fill={color}
            />
            {children}
          </>
        );
        const gripLines = (offsets: readonly number[], inset: number, opacity: number): ReactNode =>
          offsets.map((offset) => (
            <line
              key={offset}
              x1={capX + inset}
              y1={capY + offset * spx}
              x2={capX + capW - inset}
              y2={capY + offset * spx}
              stroke={`rgba(0,0,0,${opacity})`}
              strokeWidth={Math.max(0.6, spx * 0.22)}
              strokeLinecap="round"
            />
          ));
        const capHighlight = (): ReactNode => (
          <rect
            x={capX + Math.max(1, 1.1 * spx)}
            y={capTop + Math.max(1.5, 1.6 * spx)}
            width={capW * 0.22}
            height={Math.max(0, capL - Math.max(3, 3.2 * spx) * 2)}
            rx={Math.min(1.2 * spx, capW * 0.12)}
            fill="rgba(255,255,255,0.12)"
          />
        );
        const capDrawing = (() => {
          switch (part.component) {
            case "slidepot-60mm-alps": {
              const radius = Math.min(1.4 * spx, capW * 0.22);
              const inset = 0.75 * spx;
              return capShell(
                "alps",
                radius,
                inset,
                <>
                  {capHighlight()}
                  {gripLines([-8.7, -6.5, -4.3, 4.3, 6.5, 8.7], 1.5 * spx, 0.14)}
                  <line
                    x1={capX + 0.5 * spx}
                    y1={capY}
                    x2={capX + capW - 0.5 * spx}
                    y2={capY}
                    stroke={aux}
                    strokeWidth={Math.max(1.1, 1.98 * spx)}
                    strokeLinecap="butt"
                  />
                </>,
              );
            }
            case "slidepot-60mm-akai": {
              const radius = Math.min(1.8 * spx, capL * 0.32);
              const inset = 1.15 * spx;
              const barH = 1.96 * spx;
              const innerOff = 3.75 * spx;
              const outerOff = 8.69 * spx;
              const barStroke = "rgba(0,0,0,0.28)";
              const barWidth = Math.max(0.5, 0.16 * spx);
              return capShell(
                "akai",
                radius,
                inset,
                <>
                  {capHighlight()}
                  <rect
                    x={px - outerOff}
                    y={capY - barH / 2}
                    width={outerOff - innerOff}
                    height={barH}
                    rx={0.35 * spx}
                    fill={aux}
                    stroke={barStroke}
                    strokeWidth={barWidth}
                  />
                  <rect
                    x={px + innerOff}
                    y={capY - barH / 2}
                    width={outerOff - innerOff}
                    height={barH}
                    rx={0.35 * spx}
                    fill={aux}
                    stroke={barStroke}
                    strokeWidth={barWidth}
                  />
                </>,
              );
            }
            case "slidepot-60mm-grove": {
              const radius = Math.min(1.2 * spx, capW * 0.2);
              const inset = 0.7 * spx;
              return capShell(
                "grove",
                radius,
                inset,
                <>
                  {capHighlight()}
                  {gripLines([-7.4, -5.4, -3.4, 3.4, 5.4, 7.4], 1.2 * spx, 0.14)}
                  <line
                    x1={px - 4.68 * spx}
                    y1={capY}
                    x2={px + 4.68 * spx}
                    y2={capY}
                    stroke={aux}
                    strokeWidth={Math.max(1.1, 1.98 * spx)}
                    strokeLinecap="butt"
                  />
                </>,
              );
            }
            case "slidepot-60mm-bouton": {
              const radius = Math.min(2.6 * spx, capW * 0.3);
              const inset = 0.85 * spx;
              return capShell(
                "bouton",
                radius,
                inset,
                <>
                  {capHighlight()}
                  {gripLines([-9.4, -7.0, -4.6, 4.6, 7.0, 9.4], 1.4 * spx, 0.1)}
                  <line
                    x1={px - 6.34 * spx}
                    y1={capY}
                    x2={px + 6.34 * spx}
                    y2={capY}
                    stroke={aux}
                    strokeWidth={Math.max(1.1, 1.0 * spx)}
                    strokeLinecap="butt"
                  />
                </>,
              );
            }
            default:
              return (
                <>
                  <rect
                    x={px - capW / 2 + 1.5}
                    y={capY - capL / 2 + 2.5}
                    width={capW}
                    height={capL}
                    rx={Math.min(1.8 * s * ppm, capW * 0.24)}
                    fill="rgba(0,0,0,0.35)"
                  />
                  <rect
                    data-slider-cap="true"
                    className="fast-slider-cap"
                    x={px - capW / 2}
                    y={capY - capL / 2}
                    width={capW}
                    height={capL}
                    rx={Math.min(1.8 * s * ppm, capW * 0.24)}
                    fill={color}
                    stroke="rgba(0,0,0,0.55)"
                    strokeWidth={capStroke}
                  />
                  <rect
                    x={px - capW * 0.34}
                    y={capY - capL / 2 + 2.2 * s * ppm}
                    width={capW * 0.3}
                    height={Math.max(0, capL - 4.4 * s * ppm)}
                    rx={Math.min(1.2 * s * ppm, capW * 0.15)}
                    fill="rgba(255,255,255,0.14)"
                  />
                  <line
                    x1={px - capW / 2}
                    y1={capY}
                    x2={px + capW / 2}
                    y2={capY}
                    stroke={aux}
                    strokeWidth={Math.max(1.1, 1.5 * s * ppm)}
                    strokeLinecap="round"
                  />
                </>
              );
          }
        })();
        return (
          <g
            key={part.id}
            data-part-id={part.id}
            data-part-kind={part.kind}
            data-component-model={part.component}
          >
            {renderScaleGeometry(
              faderScale,
              px,
              py,
              ppm,
              faderScaleColor,
              "fast-fader-scale",
              part.fader_scale_style,
            )}
            {/* narrow routed faceplate slot around the lever travel; the pot plate shows inside */}
            <rect
              x={px - grooveW / 2}
              y={py - grooveL / 2}
              width={grooveW}
              height={grooveL}
              rx={Math.min(0.8 * ppm, grooveW * 0.32)}
              fill={shadeHex(finish, 0.72)}
              stroke="rgba(0,0,0,0.6)"
              strokeWidth={Math.max(0.75, ppm * 0.14)}
            />
            <line
              x1={px}
              y1={py - grooveL / 2 + 1 * ppm}
              x2={px}
              y2={py + grooveL / 2 - 1 * ppm}
              stroke="rgba(0,0,0,0.65)"
              strokeWidth={Math.max(0.6, ppm * 0.14)}
            />
            {/* integral fader cap, travelling with the part value */}
            {capDrawing}
          </g>
        );
      }
      case "Asset": {
        if (!part.asset_data) {
          return null;
        }
        const aspect = Math.max(0.05, part.asset_aspect ?? 1);
        const w = part.size * aspect * ppm;
        const h = part.size * ppm;
        return (
          <g
            key={part.id}
            data-part-id={part.id}
            data-part-kind={part.kind}
            data-component-model={part.component || undefined}
          >
            <image
              href={tintAssetDataUrl(part.asset_data, part.color)}
              x={px - w / 2}
              y={py - h / 2}
              width={w}
              height={h}
              preserveAspectRatio="none"
            />
          </g>
        );
      }
    }
    return null;
    })();
    if (rendered === null) {
      return null;
    }
    const rotation = part.rotation ?? 0;
    return rotation !== 0 ? (
      <g key={rawPart.id} transform={`rotate(${rotation} ${px} ${py})`}>
        {rendered}
      </g>
    ) : (
      rendered
    );
  });

  const selectionBoxes: SelectionBox[] = [];
  for (const target of selectionLeafRefs(project, selection)) {
    if (target.kind === "part") {
      const rawPart = project.parts.find((candidate) => candidate.id === target.id);
      if (!rawPart || layerFlags.hiddenParts.has(rawPart.id)) {
        continue;
      }
      const part = viewPart(rawPart);
      const corners = partSelectionTopCorners(part, enc, part.x, part.z).map((point) => ({
        x: FACE_CX + point.x * ppm,
        y: FACE_CY + point.z * ppm,
      }));
      selectionBoxes.push({
        id: rawPart.id,
        kind: "part",
        corners,
        state: layerFlags.lockedParts.has(rawPart.id)
          ? undefined
          : partStateDescriptor(part) ?? undefined,
      });
      continue;
    }
    if (target.kind !== "label") {
      continue;
    }
    const rawLabel = project.labels.find((candidate) => candidate.id === target.id);
    if (!rawLabel || layerFlags.hiddenLabels.has(rawLabel.id)) {
      continue;
    }
    const label = viewLabel(rawLabel);
    const corners = labelSelectionTopCorners(label, label.x, label.z).map((point) => ({
      x: FACE_CX + point.x * ppm,
      y: FACE_CY + point.z * ppm,
    }));
    selectionBoxes.push({ id: rawLabel.id, kind: "label", corners });
  }

  const labelsById = new Map(project.labels.map((label) => [label.id, label]));
  const visibleLabels = labelsInDrawOrder(project)
    .map((rawLabel) => viewLabel(rawLabel))
    .filter(
      (label) =>
        label.text.trim().length > 0 && !layerFlags.hiddenLabels.has(label.id),
    )
    .map((label) => ({
      label,
      u: 0.5 + (label.x * ppm) / LOGICAL_WIDTH,
      v: 0.5 + (label.z * ppm) / LOGICAL_HEIGHT,
      fontRel: label.size * (ppm / LOGICAL_WIDTH) * 1.38,
    }))
    .filter(({ u, v }) => u >= 0 && u <= 1 && v >= 0 && v <= 1);

  const previewLabels = previewFrame
    ? previewFrame.meta.labels.filter((label) => label.visible)
    : [];
  const previewAssets = previewFrame?.meta.assets
    ? previewFrame.meta.assets.filter((asset) => asset.visible && asset.data_url)
    : [];

  const hints = stageHintsFor({ selection, viewMode: "fast", project });
  const fastLights = (project.lights ?? []).filter(
    (light) => !layerFlags.hiddenLights.has(light.id),
  );
  const fastLightProjector = topPointProjector(ppm);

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
          <span className="stage-timing" title={STAGE_FAST_LIVE_HINT}>
            {STAGE_FAST_LIVE}
          </span>
        </div>
      </header>

      <div
        className={clsx("stage-viewport", gridRulerEnabled && "has-grid-ruler")}
        ref={viewportRef}
      >
        <div
          ref={frameRef}
          className={clsx(
            "stage-frame",
            "is-fast",
            dragging && "is-dragging",
            !showBackground && "has-no-background",
          )}
          style={{
            width: frameW > 0 ? `${frameW}px` : undefined,
            height: frameH > 0 ? `${frameH}px` : undefined,
          }}
          role="application"
          tabIndex={0}
          aria-label={CANVAS_FAST_LABEL}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onContextMenu={(event) => {
            event.preventDefault();
            useAppStore.getState().openQuickAdd({
              x: event.clientX,
              y: event.clientY,
              world: resolveStagePoint(event.clientX, event.clientY),
            });
          }}
        >
          <svg
            className="fast-svg"
            viewBox={`0 0 ${LOGICAL_WIDTH} ${LOGICAL_HEIGHT}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              {bgGradient?.kind === "linear" && bgLinearCoords && (
                <linearGradient
                  id="fast-bg-linear"
                  gradientUnits="userSpaceOnUse"
                  x1={bgLinearCoords.x1}
                  y1={bgLinearCoords.y1}
                  x2={bgLinearCoords.x2}
                  y2={bgLinearCoords.y2}
                >
                  {bgGradientStops.map((stop, index) => (
                    <stop
                      key={index}
                      offset={`${clamp(stop.position, 0, 100)}%`}
                      stopColor={rgbCss(stop.color)}
                    />
                  ))}
                </linearGradient>
              )}
              {bgGradient?.kind === "radial" && (
                <radialGradient
                  id="fast-bg-radial"
                  gradientUnits="userSpaceOnUse"
                  cx={FACE_CX}
                  cy={FACE_CY}
                  r={RADIAL_GRADIENT_RADIUS}
                  gradientTransform={RADIAL_GRADIENT_TRANSFORM}
                >
                  {bgGradientStops.map((stop, index) => (
                    <stop
                      key={index}
                      offset={`${clamp(stop.position, 0, 100)}%`}
                      stopColor={rgbCss(stop.color)}
                    />
                  ))}
                </radialGradient>
              )}
              {gradientDefs}
              <filter
                id="fast-floor-shadow"
                x="-50%"
                y="-50%"
                width="200%"
                height="200%"
              >
                <feGaussianBlur stdDeviation="16" />
              </filter>
              <linearGradient id="fast-sheen" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#ffffff" stopOpacity={0.08} />
                <stop offset="48%" stopColor="#ffffff" stopOpacity={0} />
                <stop offset="100%" stopColor="#000000" stopOpacity={0.18} />
              </linearGradient>
              <clipPath id="fast-face-clip">
                <rect x={faceX} y={faceY} width={faceW} height={faceH} rx={faceRx} />
              </clipPath>
            </defs>

            {showBackground && (
              <rect
                className="fast-background"
                data-background-mode={bgGradient ? bgGradient.kind : "solid"}
                x={0}
                y={0}
                width={LOGICAL_WIDTH}
                height={LOGICAL_HEIGHT}
                fill={bgPaint}
              />
            )}
            {showBackground && showBgImage && bgImage && bgArtSrc && (
              <g
                data-background-image
                transform={`rotate(${bgRotation} ${FACE_CX} ${FACE_CY})`}
              >
                <image
                  href={bgArtSrc}
                  x={FACE_CX - bgBoxW / 2}
                  y={FACE_CY - bgBoxH / 2}
                  width={bgBoxW}
                  height={bgBoxH}
                  preserveAspectRatio={bgFit}
                />
              </g>
            )}
            {showFloor && (
              <rect
                className="fast-floor"
                x={faceX - 34}
                y={faceY - 6}
                width={faceW + 68}
                height={faceH + 62}
                rx={faceRx + 24}
                fill={bgPaint}
                opacity={0.55}
                filter="url(#fast-floor-shadow)"
              />
            )}
            {showFloorShadow && (
              <rect
                className="fast-floor-shadow"
                data-floor-shadow
                x={faceX + 8}
                y={faceY + 20}
                width={faceW}
                height={faceH}
                rx={faceRx}
                fill="rgba(0, 0, 0, 0.9)"
                opacity={floorShadowOpacity}
                filter="url(#fast-floor-shadow)"
              />
            )}

            <rect
              x={faceX + 2}
              y={faceY + 7}
              width={faceW}
              height={faceH}
              rx={faceRx}
              fill="rgba(0,0,0,0.5)"
            />
            <rect
              x={faceX}
              y={faceY}
              width={faceW}
              height={faceH}
              rx={faceRx}
              fill={faceFill}
            />
            {showArt && art && artSrc && (
              <g clipPath="url(#fast-face-clip)">
                <g transform={`rotate(${artRotation} ${FACE_CX} ${FACE_CY})`}>
                  <image
                    href={artSrc}
                    x={FACE_CX - artBoxW / 2}
                    y={FACE_CY - artBoxH / 2}
                    width={artBoxW}
                    height={artBoxH}
                    preserveAspectRatio={artFit}
                  />
                </g>
              </g>
            )}
            <rect
              x={faceX}
              y={faceY}
              width={faceW}
              height={faceH}
              rx={faceRx}
              fill="url(#fast-sheen)"
            />
            <rect
              x={faceX}
              y={faceY}
              width={faceW}
              height={faceH}
              rx={faceRx}
              fill="none"
              stroke="rgba(8,10,14,0.85)"
              strokeWidth={2}
            />
            <rect
              x={faceX + 1.5}
              y={faceY + 1.5}
              width={Math.max(0, faceW - 3)}
              height={Math.max(0, faceH - 3)}
              rx={Math.max(0, faceRx - 1.5)}
              fill="none"
              stroke="rgba(255,255,255,0.14)"
              strokeWidth={1}
            />
            {enc.screws &&
              screwPositions.map(([sx, sy], index) => {
                const cx = FACE_CX + sx * ppm;
                const cy = FACE_CY + sy * ppm;
                return (
                  <g key={`screw-${index}`}>
                    <circle cx={cx} cy={cy} r={2.1 * ppm} fill="#8c8f94" />
                    <circle cx={cx} cy={cy} r={1.1 * ppm} fill="#1b1c1f" />
                  </g>
                );
              })}

            {partNodes}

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
              onValueInput={inputPartValue}
              onValueCommit={(ids, value) =>
                commitPartStateUpdates(
                  ids.map((id) => ({ id, patch: { value: clamp(value, 0, 1) } })),
                )
              }
            />

            {fastLights.map((light: Light) => (
              <LightGizmo
                key={`light-${light.id}`}
                light={light}
                selected={selection.kind === "light" && selection.id === light.id}
                projector={fastLightProjector}
              />
            ))}
          </svg>

          <SnapGuides
            guides={guides}
            project={(x, z) => ({ x: FACE_CX + x * ppm, y: FACE_CY + z * ppm })}
          />

          {marquee && <SelectionMarquee box={marquee} />}

          {frameW > 0 && visibleLabels.length > 0 && (
            <div className="stage-labels" aria-hidden="true">
              {visibleLabels.map(({ label, u, v, fontRel }) => {
                const source = labelsById.get(label.id);
                const align = labelTextAlign(label);
                const interactive =
                  !!source && !layerFlags.lockedLabels.has(label.id);
                const inkStyle =
                  gradientTextStyle(label.gradient) ?? { color: rgbCss(label.color) };
                return (
                  <span
                    key={label.id}
                    className={clsx("stage-label", interactive && "is-interactive")}
                    data-label-id={source ? label.id : undefined}
                    style={{
                      left: `${u * 100}%`,
                      top: `${v * 100}%`,
                      fontSize: `${fontRel * frameW}px`,
                      ...inkStyle,
                      ...labelTypographyStyle(label),
                      transform: labelOverlayTransform(
                        label,
                        null,
                        enc,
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

          {previewOpen && (
            <div
              className={clsx("fast-preview", !showBackground && "has-no-background")}
              role="region"
              aria-label={STAGE_PREVIEW_TITLE}
              onPointerDown={(event) => event.stopPropagation()}
            >
              <canvas ref={previewCanvasRef} />
              {previewLoading && (
                <div className="fast-preview-loading">{STAGE_PREVIEW_LOADING}</div>
              )}
              {previewFrame && previewAssets.length > 0 && (
                <div className="stage-labels" aria-hidden="true">
                  {previewAssets.map((asset) => (
                    <img
                      key={`preview-asset-${asset.id}`}
                      className="stage-asset"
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
                          previewFrame.meta.camera,
                          enc,
                          frameW,
                          frameH,
                        ),
                        transformOrigin: "center",
                      }}
                    />
                  ))}
                </div>
              )}
              {previewFrame && previewLabels.length > 0 && (
                <div className="stage-labels" aria-hidden="true">
                  {previewLabels.map((label) => {
                    const source = labelsById.get(label.id);
                    const typo = source ?? label;
                    const align = labelTextAlign(typo);
                    return (
                      <span
                        key={label.id}
                        className="stage-label"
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
                            previewFrame.meta.camera,
                            enc,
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
              <button
                type="button"
                className="fast-preview-close"
                aria-label={STAGE_PREVIEW_CLOSE}
                title={STAGE_PREVIEW_CLOSE}
                onClick={closePreview}
              >
                <IconX size={13} />
              </button>
              <span className="fast-preview-bar">{STAGE_PREVIEW_TITLE}</span>
            </div>
          )}
        </div>

        {gridRulerEnabled && viewportSize.width > 0 && viewportSize.height > 0 && (
          <svg className="stage-grid-ruler" aria-hidden="true">
            <GridRuler
              enclosure={enc}
              project={(x, z) => ({
                x: viewportSize.width / 2 + x * gridFaceScale,
                y: viewportSize.height / 2 + z * gridFaceScale,
              })}
              scale={gridFaceScale}
              frameScale={gridFrameScale}
              width={viewportSize.width}
              height={viewportSize.height}
            />
          </svg>
        )}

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
            className="stage-fit"
            title={STAGE_PREVIEW_HINT}
            disabled={previewLoading}
            onClick={togglePreview}
          >
            {previewOpen ? <IconX size={14} /> : <IconCube size={14} />}
            <span>{previewOpen ? STAGE_PREVIEW_CLOSE : STAGE_PREVIEW}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
