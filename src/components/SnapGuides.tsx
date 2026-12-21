import { formatNumber } from "@/lib/format";
import type { SnapGuide } from "@/lib/snapping";
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from "@/lib/types";

/** Projects top-view millimetres to logical preview-frame pixels. */
export type GuideProjector = (x: number, z: number) => { x: number; y: number } | null;

interface SnapGuidesProps {
  guides: readonly SnapGuide[];
  project: GuideProjector;
}

const GUIDE_COLOR = "#ff5fa2";
const GUIDE_HALO = "rgba(8, 10, 14, 0.72)";
const GUIDE_STROKE = 1.25;
const GUIDE_HALO_STROKE = 2.8;
const GUIDE_DASH = "5 4";
const GUIDE_DASH_MUTED = "2 4";
const CAP_HALF = 5.5;
const BADGE_TEXT = "#1a0912";
const BADGE_FONT_SIZE = 12;
const BADGE_HEIGHT = 18;

function clampToFrame(
  point: { x: number; y: number },
  padX = 34,
  padY = 14,
): { x: number; y: number } {
  return {
    x: Math.min(LOGICAL_WIDTH - padX, Math.max(padX, point.x)),
    y: Math.min(LOGICAL_HEIGHT - padY, Math.max(padY, point.y)),
  };
}

function GuideLine({
  a,
  b,
  muted = false,
  dashed = true,
  cap = false,
}: {
  a: { x: number; y: number };
  b: { x: number; y: number };
  muted?: boolean;
  dashed?: boolean;
  /** Perpendicular end caps turn the line into an I-beam guide. */
  cap?: boolean;
}) {
  const length = length2D(a, b);
  const ux = length > 1e-6 ? (b.x - a.x) / length : 1;
  const uy = length > 1e-6 ? (b.y - a.y) / length : 0;
  const cx = -uy * CAP_HALF;
  const cy = ux * CAP_HALF;
  const dash = muted ? GUIDE_DASH_MUTED : GUIDE_DASH;
  return (
    <>
      <line
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        stroke={GUIDE_HALO}
        strokeWidth={GUIDE_HALO_STROKE}
        strokeLinecap="round"
        opacity={muted ? 0.38 : 0.6}
      />
      <line
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        stroke={GUIDE_COLOR}
        strokeWidth={GUIDE_STROKE}
        strokeLinecap="butt"
        strokeDasharray={dashed ? dash : undefined}
        opacity={muted ? 0.7 : 1}
      />
      {cap &&
        [a, b].map((end, index) => (
          <g key={index}>
            <line
              x1={end.x - cx}
              y1={end.y - cy}
              x2={end.x + cx}
              y2={end.y + cy}
              stroke={GUIDE_HALO}
              strokeWidth={GUIDE_HALO_STROKE}
              strokeLinecap="round"
              opacity={muted ? 0.38 : 0.6}
            />
            <line
              x1={end.x - cx}
              y1={end.y - cy}
              x2={end.x + cx}
              y2={end.y + cy}
              stroke={GUIDE_COLOR}
              strokeWidth={GUIDE_STROKE}
              strokeLinecap="round"
              opacity={muted ? 0.7 : 1}
            />
          </g>
        ))}
    </>
  );
}

function GuideBadge({
  at,
  text,
  muted = false,
}: {
  at: { x: number; y: number };
  text: string;
  muted?: boolean;
}) {
  const width = text.length * 6.7 + 12;
  return (
    <g opacity={muted ? 0.8 : 1}>
      <rect
        x={at.x - width / 2}
        y={at.y - BADGE_HEIGHT / 2}
        width={width}
        height={BADGE_HEIGHT}
        rx={4}
        fill={GUIDE_COLOR}
      />
      <text
        x={at.x}
        y={at.y + 0.5}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={BADGE_FONT_SIZE}
        fontWeight={600}
        fill={BADGE_TEXT}
        style={{ fontFamily: "var(--font-mono, monospace)" }}
      >
        {text}
      </text>
    </g>
  );
}

function length2D(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function AlignmentGuide({
  guide,
  project,
}: {
  guide: Extract<SnapGuide, { kind: "align" }>;
  project: GuideProjector;
}) {
  const p1 = project(
    guide.axis === "x" ? guide.at : guide.from,
    guide.axis === "x" ? guide.from : guide.at,
  );
  const p2 = project(
    guide.axis === "x" ? guide.at : guide.to,
    guide.axis === "x" ? guide.to : guide.at,
  );
  if (!p1 || !p2) {
    return null;
  }
  const length = length2D(p1, p2);
  const ux = length > 1e-6 ? (p2.x - p1.x) / length : 0;
  const uy = length > 1e-6 ? (p2.y - p1.y) / length : 0;
  const extend = 12;
  const a = { x: p1.x - ux * extend, y: p1.y - uy * extend };
  const b = { x: p2.x + ux * extend, y: p2.y + uy * extend };
  return (
    <g data-snap-guide="align" data-guide-axis={guide.axis}>
      <GuideLine a={a} b={b} cap />
    </g>
  );
}

function SpacingGuide({
  guide,
  project,
}: {
  guide: Extract<SnapGuide, { kind: "spacing" }>;
  project: GuideProjector;
}) {
  const p1 = project(
    guide.axis === "x" ? guide.from : guide.at,
    guide.axis === "x" ? guide.at : guide.from,
  );
  const p2 = project(
    guide.axis === "x" ? guide.to : guide.at,
    guide.axis === "x" ? guide.at : guide.to,
  );
  if (!p1 || !p2) {
    return null;
  }
  const length = length2D(p1, p2);
  const ux = length > 1e-6 ? (p2.x - p1.x) / length : 1;
  const uy = length > 1e-6 ? (p2.y - p1.y) / length : 0;
  const tick = CAP_HALF;
  const px = -uy * tick;
  const py = ux * tick;
  const muted = guide.role === "reference";
  const mid = clampToFrame({ x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 });
  return (
    <g data-snap-guide="spacing" data-guide-role={guide.role} data-guide-axis={guide.axis}>
      <GuideLine a={p1} b={p2} muted={muted} />
      <line
        x1={p1.x - px}
        y1={p1.y - py}
        x2={p1.x + px}
        y2={p1.y + py}
        stroke={GUIDE_COLOR}
        strokeWidth={GUIDE_STROKE}
        strokeLinecap="round"
        opacity={muted ? 0.7 : 1}
      />
      <line
        x1={p2.x - px}
        y1={p2.y - py}
        x2={p2.x + px}
        y2={p2.y + py}
        stroke={GUIDE_COLOR}
        strokeWidth={GUIDE_STROKE}
        strokeLinecap="round"
        opacity={muted ? 0.7 : 1}
      />
      <GuideBadge at={mid} text={`${formatNumber(guide.gap, 2)} mm`} muted={muted} />
    </g>
  );
}

function AngleGuide({
  guide,
  project,
}: {
  guide: Extract<SnapGuide, { kind: "angle" }>;
  project: GuideProjector;
}) {
  const origin = project(guide.originX, guide.originZ);
  const point = project(guide.x, guide.z);
  if (!origin || !point) {
    return null;
  }
  const length = length2D(origin, point);
  if (length <= 1e-6) {
    return null;
  }
  const ux = (point.x - origin.x) / length;
  const uy = (point.y - origin.y) / length;
  const tail = { x: point.x + ux * 22, y: point.y + uy * 22 };
  const badgeAt = clampToFrame({
    x: point.x - uy * 18 + ux * 8,
    y: point.y + ux * 18 + uy * 8,
  });
  return (
    <g data-snap-guide="angle" data-guide-angle={guide.angle}>
      <GuideLine a={origin} b={tail} cap />
      <circle
        cx={point.x}
        cy={point.y}
        r={3.2}
        fill={GUIDE_COLOR}
        stroke={GUIDE_HALO}
        strokeWidth={1.5}
      />
      <GuideBadge at={badgeAt} text={`${Math.round(guide.angle)}°`} />
    </g>
  );
}

/** Draws the smart alignment, equal-spacing and angle guides for a drag. */
export function SnapGuides({ guides, project }: SnapGuidesProps) {
  if (guides.length === 0) {
    return null;
  }
  return (
    <svg
      className="stage-guides"
      viewBox={`0 0 ${LOGICAL_WIDTH} ${LOGICAL_HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {guides.map((guide, index) => {
        switch (guide.kind) {
          case "align":
            return <AlignmentGuide key={index} guide={guide} project={project} />;
          case "spacing":
            return <SpacingGuide key={index} guide={guide} project={project} />;
          case "angle":
            return <AngleGuide key={index} guide={guide} project={project} />;
        }
      })}
    </svg>
  );
}
