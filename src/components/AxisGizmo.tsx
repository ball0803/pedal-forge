import clsx from "clsx";
import {
  AXIS_VIEW_LABELS,
  axisDirForOrbit,
  oppositeAxis,
  projectAxes,
  type AxisDir,
} from "@/lib/viewAxes";

const VIEW = 128;
const CENTER = VIEW / 2;
const ARM = 38;
const BUBBLE_R = 11;

export interface AxisGizmoProps {
  yaw: number;
  pitch: number;
  onSnap: (dir: AxisDir) => void;
}

/**
 * Blender-style orientation gizmo. Positive axes are filled bubbles with the
 * axis letter; negative axes are outlined bubbles. Clicking either end snaps
 * the 3D preview to that axis-aligned view.
 */
export function AxisGizmo({ yaw, pitch, onSnap }: AxisGizmoProps) {
  const projected = projectAxes(yaw, pitch);
  const active = axisDirForOrbit(yaw, pitch);

  return (
    <div className="axis-gizmo">
      <svg
        viewBox={`0 0 ${VIEW} ${VIEW}`}
        role="group"
        aria-label="Snap 3D preview to an axis"
      >
        {projected
          .filter((item) => item.sign === 1)
          .map((item) => (
            <line
              key={`stem-${item.axis}`}
              x1={CENTER}
              y1={CENTER}
              x2={CENTER + item.x * ARM}
              y2={CENTER + item.y * ARM}
              stroke={item.color}
              strokeWidth={2.6}
              strokeLinecap="round"
            />
          ))}
        {projected.map((item) => {
          const cx = CENTER + item.x * ARM;
          const cy = CENTER + item.y * ARM;
          const positive = item.sign === 1;
          const isActive = active === item.dir;
          const label = AXIS_VIEW_LABELS[item.dir];
          // The active axis points straight at the viewer, so its opposite end
          // sits behind it at the centre. Clicking it again flips to that view.
          const target = isActive ? oppositeAxis(item.dir) : item.dir;
          const title = isActive
            ? `${label} — click again for ${AXIS_VIEW_LABELS[target]}`
            : label;
          return (
            <g
              key={item.dir}
              className={clsx(
                "axis-gizmo-node",
                positive ? "is-positive" : "is-negative",
                isActive && "is-active",
              )}
              role="button"
              tabIndex={0}
              aria-label={label}
              aria-pressed={isActive}
              onClick={() => onSnap(target)}
              onPointerDown={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSnap(target);
                }
              }}
            >
              <title>{title}</title>
              {isActive && (
                <circle
                  className="axis-gizmo-active"
                  cx={cx}
                  cy={cy}
                  r={BUBBLE_R + 2.5}
                  fill="none"
                  stroke="rgba(255, 255, 255, 0.88)"
                  strokeWidth={1.5}
                />
              )}
              <circle
                className="axis-gizmo-bubble"
                cx={cx}
                cy={cy}
                r={BUBBLE_R}
                fill={positive ? item.color : "rgba(17, 20, 27, 0.8)"}
                stroke={item.color}
                strokeWidth={positive ? 1.5 : 2}
              />
              {positive && (
                <text
                  className="axis-gizmo-letter"
                  x={cx}
                  y={cy}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {item.axis.toUpperCase()}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
