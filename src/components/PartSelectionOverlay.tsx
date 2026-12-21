import type { PointerEvent as ReactPointerEvent } from "react";
import {
  SELECTION_HANDLE_SIZE,
  rotateHandleFromCorners,
} from "@/lib/partTransform";

export interface SelectionBox {
  id: number;
  /** Projected corners of the part's oriented bounding rectangle. */
  corners: { x: number; y: number }[];
}

interface PartSelectionOverlayProps {
  boxes: SelectionBox[];
  /** Name used in handle tooltips ("part", "label", …). */
  itemName?: string;
  onCornerPointerDown?: (
    event: ReactPointerEvent<SVGGElement>,
    id: number,
    cornerIndex: number,
  ) => void;
  onRotatePointerDown?: (
    event: ReactPointerEvent<SVGGElement>,
    id: number,
  ) => void;
}

const HALF_HANDLE = SELECTION_HANDLE_SIZE * 0.5;
const HANDLE_HIT_RADIUS = 24;
const ROTATE_HANDLE_RADIUS = 15;

/**
 * Dashed rectangular selection outline for each selected part, with four
 * corner resize handles and a rotate handle floating just above the box.
 * Works in the flat Fast view and in the perspective 3D view: the parent
 * stage supplies the already-projected corners.
 */
export function PartSelectionOverlay({
  boxes,
  itemName = "part",
  onCornerPointerDown,
  onRotatePointerDown,
}: PartSelectionOverlayProps) {
  return (
    <g className="part-selection-layer">
      {boxes.map((box) => {
        const points = box.corners
          .map((corner) => `${corner.x.toFixed(1)},${corner.y.toFixed(1)}`)
          .join(" ");
        const rotate = rotateHandleFromCorners(box.corners);
        return (
          <g
            key={box.id}
            className="part-selection"
            data-part-selection-id={box.id}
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
                          onRotatePointerDown(event, box.id);
                        }
                      : undefined
                  }
                >
                  <title>Rotate {itemName} (snaps to 15° angles)</title>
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
                        onCornerPointerDown(event, box.id, index);
                      }
                    : undefined
                }
              >
                <title>Drag corner to resize {itemName}</title>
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
        );
      })}
    </g>
  );
}
