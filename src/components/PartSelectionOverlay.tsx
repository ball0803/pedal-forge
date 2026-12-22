import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { clamp } from "@/lib/format";
import {
  SELECTION_HANDLE_SIZE,
  boundingCorners,
  rotateHandleFromCorners,
  type PartStateDescriptor,
} from "@/lib/partTransform";
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from "@/lib/types";

export interface SelectionBox {
  id: number;
  /** Which kind of canvas item this box belongs to. */
  kind: "part" | "label";
  /** Projected corners of the part's oriented bounding rectangle. */
  corners: { x: number; y: number }[];
  /** Quick-edit state for parts that carry one (toggle, value, …). */
  state?: PartStateDescriptor;
}

interface PartSelectionOverlayProps {
  boxes: SelectionBox[];
  /** Always draw the dashed group frame, even for a single selected leaf. */
  forceGroupFrame?: boolean;
  /** Name used in handle tooltips ("part", "label", …). */
  itemName?: string;
  onCornerPointerDown?: (
    event: ReactPointerEvent<SVGGElement>,
    box: SelectionBox,
    cornerIndex: number,
  ) => void;
  onRotatePointerDown?: (
    event: ReactPointerEvent<SVGGElement>,
    box: SelectionBox,
  ) => void;
  /** Group-frame corner drag (shown when more than one box is selected). */
  onGroupCornerPointerDown?: (
    event: ReactPointerEvent<SVGGElement>,
    cornerIndex: number,
  ) => void;
  /** Group-frame rotate drag (shown when more than one box is selected). */
  onGroupRotatePointerDown?: (
    event: ReactPointerEvent<SVGGElement>,
  ) => void;
  onToggleState?: (ids: number[]) => void;
  onValueStart?: (ids: number[]) => void;
  onValueInput?: (ids: number[], value: number) => void;
  onValueCommit?: (ids: number[], value: number) => void;
}

const HALF_HANDLE = SELECTION_HANDLE_SIZE * 0.5;
const HANDLE_HIT_RADIUS = 24;
const ROTATE_HANDLE_RADIUS = 15;

/* Quick state control ---------------------------------------------------- */

const STATE_GAP = 30;
const STATE_HEIGHT = 38;
const TOGGLE_WIDTH = 146;
const VALUE_WIDTH = 244;
const KEYCAP_HEIGHT = 26;
const KEYCAP_GAP = 6;
const VALUE_STEP = 0.1;
const VALUE_TRACK_X = 38;
const VALUE_TRACK_WIDTH = 112;
const VALUE_TRACK_HIT_X = 32;
const VALUE_TRACK_HIT_WIDTH = 122;
const VALUE_PERCENT_X = 176;
const VALUE_PLUS_X = 212;
const STATE_BG = "#0b0e13";
const STATE_BORDER = "#f4f7fb";
const STATE_ACCENT = "#e3a640";
const STATE_MUTED = "#9aa3af";
const STATE_FONT = '"Barlow Condensed", system-ui, sans-serif';

interface StateControlProps {
  /** Representative part id used for the control's anchor and data attribute. */
  id: number;
  /** Every part the control drives (all share the same state kind). */
  ids: number[];
  state: PartStateDescriptor;
  corners: { x: number; y: number }[];
  onToggleState?: (ids: number[]) => void;
  onValueStart?: (ids: number[]) => void;
  onValueInput?: (ids: number[], value: number) => void;
  onValueCommit?: (ids: number[], value: number) => void;
}

interface GroupedStateControl {
  id: number;
  ids: number[];
  state: PartStateDescriptor;
  corners: { x: number; y: number }[];
}

/** One state control per state kind, anchored on its first matching box. */
function groupStateControls(boxes: SelectionBox[]): GroupedStateControl[] {
  const groups = new Map<PartStateDescriptor["kind"], GroupedStateControl>();
  for (const box of boxes) {
    if (!box.state) {
      continue;
    }
    const existing = groups.get(box.state.kind);
    if (existing) {
      existing.ids.push(box.id);
      continue;
    }
    groups.set(box.state.kind, {
      id: box.id,
      ids: [box.id],
      state: box.state,
      corners: box.corners,
    });
  }
  return [...groups.values()];
}

function stateControlOrigin(corners: { x: number; y: number }[], width: number) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const corner of corners) {
    minX = Math.min(minX, corner.x);
    maxX = Math.max(maxX, corner.x);
    minY = Math.min(minY, corner.y);
    maxY = Math.max(maxY, corner.y);
  }
  let x = maxX + STATE_GAP;
  let y = (minY + maxY) * 0.5 - STATE_HEIGHT * 0.5;
  if (x + width > LOGICAL_WIDTH - 8) {
    x = minX - STATE_GAP - width;
  }
  if (x < 8) {
    x = (minX + maxX) * 0.5 - width * 0.5;
    y = maxY + STATE_GAP;
  }
  return {
    x: clamp(x, 8, Math.max(8, LOGICAL_WIDTH - width - 8)),
    y: clamp(y, 8, Math.max(8, LOGICAL_HEIGHT - STATE_HEIGHT - 8)),
  };
}

function PartStateControl({
  id,
  ids,
  state,
  corners,
  onToggleState,
  onValueStart,
  onValueInput,
  onValueCommit,
}: StateControlProps) {
  const draggingRef = useRef<number | null>(null);
  const pillWidth = state.kind === "toggle" ? TOGGLE_WIDTH : VALUE_WIDTH;
  const hintWidth = state.hint ? (state.kind === "toggle" ? 52 : 90) : 0;
  const width = pillWidth + (hintWidth > 0 ? KEYCAP_GAP + hintWidth : 0);
  const origin = stateControlOrigin(corners, width);
  const hintX = pillWidth + KEYCAP_GAP;
  const hintY = (STATE_HEIGHT - KEYCAP_HEIGHT) * 0.5;
  const hint = state.hint ? (
    <g className="part-state-hint" data-state-hint={state.hint}>
      <rect
        x={hintX}
        y={hintY}
        width={hintWidth}
        height={KEYCAP_HEIGHT}
        rx={6}
        fill="#141b25"
        fillOpacity={0.92}
        stroke="#647082"
        strokeWidth={1.2}
      />
      <text
        x={hintX + hintWidth * 0.5}
        y={STATE_HEIGHT * 0.5 + 0.5}
        textAnchor="middle"
        dominantBaseline="middle"
        fill="#c9d2de"
        fontFamily={STATE_FONT}
        fontSize={state.kind === "toggle" ? 11.5 : 12}
        fontWeight={600}
      >
        {state.hint}
      </text>
    </g>
  ) : null;

  if (state.kind === "toggle") {
    return (
      <g
        className="part-state-control part-state-toggle"
        data-state-control="toggle"
        data-state-part={id}
        data-state-parts={ids.join(",")}
        data-state-value={state.on ? "on" : "off"}
        transform={`translate(${origin.x.toFixed(1)} ${origin.y.toFixed(1)})`}
        onPointerDown={(event) => {
          event.stopPropagation();
          event.preventDefault();
          onToggleState?.(ids);
        }}
        onPointerUp={(event) => event.stopPropagation()}
      >
        <title>{`Toggle ${state.label.toLowerCase()} state (Space)`}</title>
        <rect
          width={pillWidth}
          height={STATE_HEIGHT}
          rx={10}
          fill={STATE_BG}
          fillOpacity={0.86}
          stroke={STATE_BORDER}
          strokeWidth={1.5}
        />
        <circle
          cx={17}
          cy={STATE_HEIGHT * 0.5}
          r={7}
          fill={state.on ? STATE_ACCENT : "transparent"}
          stroke={state.on ? STATE_ACCENT : STATE_MUTED}
          strokeWidth={1.9}
        />
        <text
          x={32}
          y={STATE_HEIGHT * 0.5 + 0.5}
          dominantBaseline="middle"
          fill={STATE_BORDER}
          fontFamily={STATE_FONT}
          fontSize={14.5}
          fontWeight={600}
          letterSpacing={0.2}
        >
          {state.label}
        </text>
        <text
          x={pillWidth - 13}
          y={STATE_HEIGHT * 0.5 + 0.5}
          textAnchor="end"
          dominantBaseline="middle"
          fill={state.on ? STATE_ACCENT : STATE_MUTED}
          fontFamily={STATE_FONT}
          fontSize={14.5}
          fontWeight={700}
        >
          {state.on ? "ON" : "OFF"}
        </text>
        {hint}
      </g>
    );
  }

  const value = clamp(state.value, 0, 1);
  const valueAt = (event: ReactPointerEvent<SVGGElement>): number => {
    const svg = event.currentTarget.ownerSVGElement;
    const rect = svg?.getBoundingClientRect();
    if (!rect || rect.width <= 0) {
      return value;
    }
    const logicalX = ((event.clientX - rect.left) / rect.width) * LOGICAL_WIDTH;
    return clamp((logicalX - (origin.x + VALUE_TRACK_X)) / VALUE_TRACK_WIDTH, 0, 1);
  };
  const handleTrackDown = (event: ReactPointerEvent<SVGGElement>): void => {
    event.stopPropagation();
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    draggingRef.current = event.pointerId;
    onValueStart?.(ids);
    onValueInput?.(ids, valueAt(event));
  };
  const handleTrackMove = (event: ReactPointerEvent<SVGGElement>): void => {
    if (draggingRef.current !== event.pointerId) {
      return;
    }
    event.stopPropagation();
    onValueInput?.(ids, valueAt(event));
  };
  const handleTrackEnd = (event: ReactPointerEvent<SVGGElement>): void => {
    if (draggingRef.current !== event.pointerId) {
      return;
    }
    draggingRef.current = null;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // The pointer was already released.
    }
    event.stopPropagation();
    onValueCommit?.(ids, valueAt(event));
  };
  const stepBy = (event: ReactPointerEvent<SVGGElement>, delta: number): void => {
    event.stopPropagation();
    event.preventDefault();
    onValueCommit?.(ids, clamp(value + delta, 0, 1));
  };

  return (
    <g
      className="part-state-control part-state-value"
      data-state-control="value"
      data-state-part={id}
      data-state-parts={ids.join(",")}
      data-state-value={value.toFixed(3)}
      transform={`translate(${origin.x.toFixed(1)} ${origin.y.toFixed(1)})`}
      onPointerUp={(event) => event.stopPropagation()}
    >
      <title>{`${state.label}: ${Math.round(value * 100)}%${state.hint ? ` (${state.hint})` : ""}`}</title>
      <rect
        width={pillWidth}
        height={STATE_HEIGHT}
        rx={10}
        fill={STATE_BG}
        fillOpacity={0.86}
        stroke={STATE_BORDER}
        strokeWidth={1.5}
      />
      <g
        className="part-state-step"
        data-state-step="down"
        onPointerDown={(event) => stepBy(event, -VALUE_STEP)}
      >
        <title>Decrease value</title>
        <rect x={0} y={0} width={VALUE_TRACK_HIT_X} height={STATE_HEIGHT} fill="transparent" />
        <text
          x={VALUE_TRACK_HIT_X * 0.5}
          y={STATE_HEIGHT * 0.5 + 0.5}
          textAnchor="middle"
          dominantBaseline="middle"
          fill={STATE_BORDER}
          fontFamily={STATE_FONT}
          fontSize={19}
          fontWeight={600}
        >
          −
        </text>
      </g>
      <g
        className="part-state-track"
        data-state-track={id}
        onPointerDown={handleTrackDown}
        onPointerMove={handleTrackMove}
        onPointerUp={handleTrackEnd}
        onPointerCancel={handleTrackEnd}
      >
        <title>Click or drag to set value</title>
        <rect
          x={VALUE_TRACK_HIT_X}
          y={3}
          width={VALUE_TRACK_HIT_WIDTH}
          height={STATE_HEIGHT - 6}
          fill="transparent"
        />
        <rect
          x={VALUE_TRACK_X}
          y={STATE_HEIGHT * 0.5 - 2}
          width={VALUE_TRACK_WIDTH}
          height={4}
          rx={2}
          fill="#3b4350"
        />
        <rect
          x={VALUE_TRACK_X}
          y={STATE_HEIGHT * 0.5 - 2}
          width={VALUE_TRACK_WIDTH * value}
          height={4}
          rx={2}
          fill={STATE_ACCENT}
        />
        <circle
          cx={VALUE_TRACK_X + VALUE_TRACK_WIDTH * value}
          cy={STATE_HEIGHT * 0.5}
          r={7}
          fill={STATE_BORDER}
          stroke={STATE_BG}
          strokeWidth={1.8}
        />
      </g>
      <text
        x={VALUE_PERCENT_X}
        y={STATE_HEIGHT * 0.5 + 0.5}
        textAnchor="middle"
        dominantBaseline="middle"
        fill={STATE_MUTED}
        fontFamily={STATE_FONT}
        fontSize={13}
        fontWeight={600}
      >
        {`${Math.round(value * 100)}%`}
      </text>
      <g
        className="part-state-step"
        data-state-step="up"
        onPointerDown={(event) => stepBy(event, VALUE_STEP)}
      >
        <title>Increase value</title>
        <rect x={VALUE_PLUS_X} y={0} width={pillWidth - VALUE_PLUS_X} height={STATE_HEIGHT} fill="transparent" />
        <text
          x={VALUE_PLUS_X + (pillWidth - VALUE_PLUS_X) * 0.5}
          y={STATE_HEIGHT * 0.5 + 0.5}
          textAnchor="middle"
          dominantBaseline="middle"
          fill={STATE_BORDER}
          fontFamily={STATE_FONT}
          fontSize={19}
          fontWeight={600}
        >
          +
        </text>
      </g>
      {hint}
    </g>
  );
}

/**
 * Dashed rectangular selection outline for each selected part, with four
 * corner resize handles and a rotate handle floating just above the box.
 * Works in the flat Fast view and in the perspective 3D view: the parent
 * stage supplies the already-projected corners.
 */
export function PartSelectionOverlay({
  boxes,
  forceGroupFrame = false,
  itemName = "part",
  onCornerPointerDown,
  onRotatePointerDown,
  onGroupCornerPointerDown,
  onGroupRotatePointerDown,
  onToggleState,
  onValueStart,
  onValueInput,
  onValueCommit,
}: PartSelectionOverlayProps) {
  if (boxes.length > 1 || (forceGroupFrame && boxes.length > 0)) {
    const groupCorners = boundingCorners(boxes.flatMap((box) => box.corners));
    if (groupCorners) {
      const points = groupCorners
        .map((corner) => `${corner.x.toFixed(1)},${corner.y.toFixed(1)}`)
        .join(" ");
      const rotate = rotateHandleFromCorners(groupCorners);
      return (
        <g className="part-selection-layer">
          <g
            className="part-selection part-selection-group"
            data-group-selection="true"
            data-group-parts={boxes.map((box) => box.id).join(",")}
            data-group-kinds={boxes.map((box) => box.kind).join(",")}
          >
            <polygon
              className="part-selection-halo"
              points={points}
              fill="none"
              stroke="#0b0e13"
              strokeWidth={5}
              strokeDasharray="10 6"
              strokeLinejoin="round"
            />
            <polygon
              className="part-selection-line"
              points={points}
              fill="none"
              stroke="#f4f7fb"
              strokeWidth={2}
              strokeDasharray="10 6"
              strokeLinejoin="round"
            />
            {rotate && (
              <>
                <line
                  className="part-selection-rotate-arm"
                  x1={rotate.base.x}
                  y1={rotate.base.y}
                  x2={rotate.handle.x}
                  y2={rotate.handle.y}
                  stroke="#0b0e13"
                  strokeWidth={4}
                  strokeDasharray="3 3"
                />
                <line
                  className="part-selection-rotate-arm"
                  x1={rotate.base.x}
                  y1={rotate.base.y}
                  x2={rotate.handle.x}
                  y2={rotate.handle.y}
                  stroke="#f4f7fb"
                  strokeWidth={1.5}
                  strokeDasharray="3 3"
                />
                <g
                  className="part-selection-rotate"
                  data-rotate-handle="group"
                  data-rotate-group="true"
                  transform={`translate(${rotate.handle.x.toFixed(1)} ${rotate.handle.y.toFixed(1)})`}
                  onPointerDown={
                    onGroupRotatePointerDown
                      ? (event) => {
                          event.stopPropagation();
                          event.preventDefault();
                          onGroupRotatePointerDown(event);
                        }
                      : undefined
                  }
                >
                  <title>Rotate selection (snaps to 15° angles)</title>
                  <circle r={HANDLE_HIT_RADIUS} fill="transparent" />
                  <circle
                    r={ROTATE_HANDLE_RADIUS}
                    fill="#0b0e13"
                    fillOpacity={0.82}
                    stroke="#f4f7fb"
                    strokeWidth={1.8}
                  />
                  <g transform="translate(-10.66 -10.25) scale(0.82)">
                    <polyline
                      points="23 4 23 10 17 10"
                      fill="none"
                      stroke="#f4f7fb"
                      strokeWidth={2.3}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"
                      fill="none"
                      stroke="#f4f7fb"
                      strokeWidth={2.3}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                </g>
              </>
            )}
            {groupCorners.map((corner, index) => (
              <g
                key={index}
                className="part-selection-handle"
                data-resize-handle={index}
                data-resize-group="true"
                transform={`translate(${corner.x.toFixed(1)} ${corner.y.toFixed(1)})`}
                onPointerDown={
                  onGroupCornerPointerDown
                    ? (event) => {
                        event.stopPropagation();
                        event.preventDefault();
                        onGroupCornerPointerDown(event, index);
                      }
                    : undefined
                }
              >
                <title>Drag corner to resize selection</title>
                <circle r={HANDLE_HIT_RADIUS} fill="transparent" />
                <rect
                  x={-HALF_HANDLE}
                  y={-HALF_HANDLE}
                  width={SELECTION_HANDLE_SIZE}
                  height={SELECTION_HANDLE_SIZE}
                  rx={1.5}
                  fill="#f4f7fb"
                  stroke="#0b0e13"
                  strokeWidth={2}
                />
              </g>
            ))}
          </g>
          {groupStateControls(boxes).map((control) => (
            <PartStateControl
              key={`state-${control.state.kind}`}
              id={control.id}
              ids={control.ids}
              state={control.state}
              corners={control.corners}
              onToggleState={onToggleState}
              onValueStart={onValueStart}
              onValueInput={onValueInput}
              onValueCommit={onValueCommit}
            />
          ))}
        </g>
      );
    }
  }
  return (
    <g className="part-selection-layer">
      {boxes.map((box) => {
        const points = box.corners
          .map((corner) => `${corner.x.toFixed(1)},${corner.y.toFixed(1)}`)
          .join(" ");
        const rotate = rotateHandleFromCorners(box.corners);
        const boxName = box.kind === "label" ? "label" : itemName;
        return (
          <g
            key={`${box.kind}-${box.id}`}
            className="part-selection"
            data-part-selection-id={box.id}
            data-selection-kind={box.kind}
          >
            <polygon
              className="part-selection-halo"
              points={points}
              fill="none"
              stroke="#0b0e13"
              strokeWidth={5}
              strokeDasharray="10 6"
              strokeLinejoin="round"
            />
            <polygon
              className="part-selection-line"
              points={points}
              fill="none"
              stroke="#f4f7fb"
              strokeWidth={2}
              strokeDasharray="10 6"
              strokeLinejoin="round"
            />
            {rotate && (
              <>
                <line
                  className="part-selection-rotate-arm"
                  x1={rotate.base.x}
                  y1={rotate.base.y}
                  x2={rotate.handle.x}
                  y2={rotate.handle.y}
                  stroke="#0b0e13"
                  strokeWidth={4}
                  strokeDasharray="3 3"
                />
                <line
                  className="part-selection-rotate-arm"
                  x1={rotate.base.x}
                  y1={rotate.base.y}
                  x2={rotate.handle.x}
                  y2={rotate.handle.y}
                  stroke="#f4f7fb"
                  strokeWidth={1.5}
                  strokeDasharray="3 3"
                />
                <g
                  className="part-selection-rotate"
                  data-rotate-handle={box.id}
                  transform={`translate(${rotate.handle.x.toFixed(1)} ${rotate.handle.y.toFixed(1)})`}
                  onPointerDown={
                    onRotatePointerDown
                      ? (event) => {
                          event.stopPropagation();
                          event.preventDefault();
                          onRotatePointerDown(event, box);
                        }
                      : undefined
                  }
                >
                  <title>Rotate {boxName} (snaps to 15° angles)</title>
                  <circle r={HANDLE_HIT_RADIUS} fill="transparent" />
                  <circle
                    r={ROTATE_HANDLE_RADIUS}
                    fill="#0b0e13"
                    fillOpacity={0.82}
                    stroke="#f4f7fb"
                    strokeWidth={1.8}
                  />
                  <g transform="translate(-10.66 -10.25) scale(0.82)">
                    <polyline
                      points="23 4 23 10 17 10"
                      fill="none"
                      stroke="#f4f7fb"
                      strokeWidth={2.3}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"
                      fill="none"
                      stroke="#f4f7fb"
                      strokeWidth={2.3}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                </g>
              </>
            )}
            {box.corners.map((corner, index) => (
              <g
                key={index}
                className="part-selection-handle"
                data-resize-handle={index}
                data-resize-part={box.id}
                transform={`translate(${corner.x.toFixed(1)} ${corner.y.toFixed(1)})`}
                onPointerDown={
                  onCornerPointerDown
                    ? (event) => {
                        event.stopPropagation();
                        event.preventDefault();
                        onCornerPointerDown(event, box, index);
                      }
                    : undefined
                }
              >
                <title>Drag corner to resize {boxName}</title>
                <circle r={HANDLE_HIT_RADIUS} fill="transparent" />
                <rect
                  x={-HALF_HANDLE}
                  y={-HALF_HANDLE}
                  width={SELECTION_HANDLE_SIZE}
                  height={SELECTION_HANDLE_SIZE}
                  rx={1.5}
                  fill="#f4f7fb"
                  stroke="#0b0e13"
                  strokeWidth={2}
                />
              </g>
            ))}
            {box.state && (
              <PartStateControl
                id={box.id}
                ids={[box.id]}
                state={box.state}
                corners={box.corners}
                onToggleState={onToggleState}
                onValueStart={onValueStart}
                onValueInput={onValueInput}
                onValueCommit={onValueCommit}
              />
            )}
          </g>
        );
      })}
    </g>
  );
}
