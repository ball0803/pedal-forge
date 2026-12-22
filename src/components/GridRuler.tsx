import type { ReactNode as GridRulerChild } from "react";
import { formatNumber } from "@/lib/format";
import type { Enclosure } from "@/lib/types";

/** Projects top-view millimetres to preview-dock pixels. */
export type GridProjector = (x: number, z: number) => { x: number; y: number } | null;

interface GridRulerProps {
  enclosure: Pick<Enclosure, "w" | "d">;
  project: GridProjector;
  /** CSS pixels per millimetre on the enclosure top face. */
  scale: number;
  /** CSS pixels per millimetre along the preview dock's X and Y axes. */
  frameScale: { x: number; y: number };
  /** Size of the preview dock viewport, in CSS pixels. */
  width: number;
  height: number;
}

/** Candidate grid steps in millimetres, smallest first. */
const MINOR_STEPS = [1, 2, 5, 10, 20, 50, 100] as const;
/** Multiples of the minor step used for labelled major lines. */
const MAJOR_FACTORS = [2, 3, 5, 10, 20, 50, 100] as const;

/** Minimum on-screen size of one minor cell and one labelled division, in CSS px. */
const MIN_MINOR_PX = 6;
const MIN_MAJOR_PX = 34;

/** Thickness of the ruler strips along the top and left preview dock borders. */
const RULER_SIZE = 22;
const TICK_MINOR = 4;
const TICK_MAJOR = 8;

export interface GridSpacing {
  minor: number;
  major: number;
  /** Number of minor intervals per major interval. */
  factor: number;
}

/** Picks a readable millimetre grid spacing for the given scale. */
export function pickGridSpacing(scale: number): GridSpacing {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const minor =
    MINOR_STEPS.find((step) => step * safeScale >= MIN_MINOR_PX) ??
    MINOR_STEPS[MINOR_STEPS.length - 1];
  const factor =
    MAJOR_FACTORS.find((multiple) => minor * multiple * safeScale >= MIN_MAJOR_PX) ??
    MAJOR_FACTORS[MAJOR_FACTORS.length - 1];
  return { minor, major: minor * factor, factor };
}

/** Iterates grid steps in millimetres across a centred coordinate span. */
function centredSteps(extent: number, step: number): number[] {
  const values: number[] = [];
  const first = Math.ceil((-extent / 2 - 1e-6) / step);
  const last = Math.floor((extent / 2 + 1e-6) / step);
  for (let index = first; index <= last; index += 1) {
    values.push(index * step);
  }
  return values;
}

function isMajorIndex(index: number, factor: number): boolean {
  return ((index % factor) + factor) % factor === 0;
}

/** Horizontal X ruler along the top border of the preview dock. */
function TopRuler({
  scale,
  spacing,
  width,
}: {
  scale: number;
  spacing: GridSpacing;
  width: number;
}) {
  const spanMm = width / scale;
  const values = centredSteps(spanMm, spacing.minor);
  const firstIndex = Math.round((values[0] ?? 0) / spacing.minor);
  const ticks: GridRulerChild[] = [];
  const labels: GridRulerChild[] = [];
  for (let offset = 0; offset < values.length; offset += 1) {
    const mm = values[offset];
    const x = width / 2 + mm * scale;
    if (x < RULER_SIZE || x > width) {
      continue;
    }
    const major = isMajorIndex(firstIndex + offset, spacing.factor);
    const tickLength = major ? TICK_MAJOR : TICK_MINOR;
    ticks.push(
      <line
        key={`tick-x-${offset}`}
        className={major ? "grid-ruler-tick is-major" : "grid-ruler-tick"}
        x1={x}
        y1={RULER_SIZE}
        x2={x}
        y2={RULER_SIZE - tickLength}
      />,
    );
    if (major && x >= RULER_SIZE + 14 && x <= width - 14) {
      labels.push(
        <text
          key={`label-x-${offset}`}
          className="grid-ruler-label"
          x={x}
          y={7.5}
          textAnchor="middle"
          dominantBaseline="central"
        >
          {formatNumber(mm, 2)}
        </text>,
      );
    }
  }
  return (
    <g className="grid-ruler-edge" data-grid-ruler-edge="x" data-grid-ruler-axis="x">
      <rect className="grid-ruler-border-bg" x={0} y={0} width={width} height={RULER_SIZE} />
      <line
        className="grid-ruler-baseline"
        x1={0}
        y1={RULER_SIZE}
        x2={width}
        y2={RULER_SIZE}
      />
      {ticks}
      {labels}
    </g>
  );
}

/** Vertical Y ruler along the left border of the preview dock. */
function LeftRuler({
  scale,
  spacing,
  height,
}: {
  scale: number;
  spacing: GridSpacing;
  height: number;
}) {
  const spanMm = height / scale;
  const values = centredSteps(spanMm, spacing.minor);
  const firstIndex = Math.round((values[0] ?? 0) / spacing.minor);
  const ticks: GridRulerChild[] = [];
  const labels: GridRulerChild[] = [];
  for (let offset = 0; offset < values.length; offset += 1) {
    const mm = values[offset];
    const y = height / 2 + mm * scale;
    if (y < RULER_SIZE || y > height) {
      continue;
    }
    const major = isMajorIndex(firstIndex + offset, spacing.factor);
    const tickLength = major ? TICK_MAJOR : TICK_MINOR;
    ticks.push(
      <line
        key={`tick-y-${offset}`}
        className={major ? "grid-ruler-tick is-major" : "grid-ruler-tick"}
        x1={RULER_SIZE}
        y1={y}
        x2={RULER_SIZE - tickLength}
        y2={y}
      />,
    );
    if (major && y >= RULER_SIZE + 14 && y <= height - 14) {
      labels.push(
        <text
          key={`label-y-${offset}`}
          className="grid-ruler-label"
          x={7.5}
          y={y}
          transform={`rotate(-90 7.5 ${y.toFixed(2)})`}
          textAnchor="middle"
          dominantBaseline="central"
        >
          {formatNumber(mm, 2)}
        </text>,
      );
    }
  }
  return (
    <g className="grid-ruler-edge" data-grid-ruler-edge="y" data-grid-ruler-axis="y">
      <rect
        className="grid-ruler-border-bg"
        x={0}
        y={0}
        width={RULER_SIZE}
        height={height}
      />
      <line
        className="grid-ruler-baseline"
        x1={RULER_SIZE}
        y1={0}
        x2={RULER_SIZE}
        y2={height}
      />
      {ticks}
      {labels}
    </g>
  );
}

/**
 * Millimetre grid over the enclosure top face plus X and Y rulers along the
 * preview dock's top and left borders. `project` maps top-face millimetres
 * (centred on the enclosure) to preview-dock CSS pixels, so the same overlay
 * works for the 2D fast layout and the projected 3D preview.
 */
export function GridRuler({
  enclosure,
  project,
  scale,
  frameScale,
  width,
  height,
}: GridRulerProps) {
  if (!(width > 0) || !(height > 0)) {
    return null;
  }
  if (!(enclosure.w > 0) || !(enclosure.d > 0)) {
    return null;
  }
  const spacing = pickGridSpacing(scale);
  const xSpacing = pickGridSpacing(frameScale.x);
  const ySpacing = pickGridSpacing(frameScale.y);
  const halfWidth = enclosure.w / 2;
  const halfDepth = enclosure.d / 2;

  const corners = {
    tl: project(-halfWidth, -halfDepth),
    tr: project(halfWidth, -halfDepth),
    bl: project(-halfWidth, halfDepth),
  };
  if (!corners.tl || !corners.tr || !corners.bl) {
    return null;
  }

  const lines: GridRulerChild[] = [];
  const verticals = centredSteps(enclosure.w, spacing.minor);
  for (let index = 0; index < verticals.length; index += 1) {
    const x = verticals[index];
    const from = project(x, -halfDepth);
    const to = project(x, halfDepth);
    if (!from || !to) {
      continue;
    }
    const major = isMajorIndex(Math.round(x / spacing.minor), spacing.factor);
    lines.push(
      <line
        key={`grid-x-${index}`}
        className={major ? "grid-ruler-line is-major" : "grid-ruler-line"}
        x1={from.x}
        y1={from.y}
        x2={to.x}
        y2={to.y}
      />,
    );
  }
  const horizontals = centredSteps(enclosure.d, spacing.minor);
  for (let index = 0; index < horizontals.length; index += 1) {
    const z = horizontals[index];
    const from = project(-halfWidth, z);
    const to = project(halfWidth, z);
    if (!from || !to) {
      continue;
    }
    const major = isMajorIndex(Math.round(z / spacing.minor), spacing.factor);
    lines.push(
      <line
        key={`grid-z-${index}`}
        className={major ? "grid-ruler-line is-major" : "grid-ruler-line"}
        x1={from.x}
        y1={from.y}
        x2={to.x}
        y2={to.y}
      />,
    );
  }

  return (
    <g
      className="grid-ruler"
      data-grid-ruler
      data-grid-minor={spacing.minor}
      data-grid-major={spacing.major}
    >
      {lines}
      <TopRuler scale={frameScale.x} spacing={xSpacing} width={width} />
      <LeftRuler scale={frameScale.y} spacing={ySpacing} height={height} />
    </g>
  );
}
