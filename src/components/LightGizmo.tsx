import type { ReactNode } from "react";
import type { Light } from "@/lib/types";
import { rgbCss } from "@/lib/format";
import {
  LIGHT_HANDLE_HIT_RADIUS,
  LIGHT_HANDLE_RADIUS,
  LIGHT_HIT_RADIUS,
  LIGHT_ICON_RADIUS,
  lightAimPoint,
  lightHasDirection,
  lightPosition,
  spotConeEdges,
  type Vec3,
} from "@/lib/lights";

/** Projects a world point (mm) into logical 1024 × 750 canvas coordinates. */
export type PointProjector = (point: Vec3) => { x: number; y: number } | null;

export interface LightGizmoHit {
  id: number;
  /** "move" drags the light over the floor plane; "aim" rotates yaw / pitch. */
  mode: "move" | "aim";
}

const CONE_LENGTH = 64;

/** Screen-space hit test for the light gizmos (logical canvas units). */
export function pickLightGizmo(
  lights: readonly Light[],
  projector: PointProjector,
  x: number,
  y: number,
  selectedId: number | null,
): LightGizmoHit | null {
  if (selectedId !== null) {
    const selected = lights.find((light) => light.id === selectedId);
    if (selected && lightHasDirection(selected.kind)) {
      const aim = projector(lightAimPoint(selected));
      if (aim && Math.hypot(aim.x - x, aim.y - y) <= LIGHT_HANDLE_HIT_RADIUS) {
        return { id: selected.id, mode: "aim" };
      }
    }
  }
  let best: (LightGizmoHit & { d: number }) | null = null;
  for (const light of lights) {
    const anchor = projector(lightPosition(light));
    if (!anchor) {
      continue;
    }
    const d = Math.hypot(anchor.x - x, anchor.y - y);
    if (d <= LIGHT_HIT_RADIUS && (!best || d < best.d)) {
      best = { id: light.id, mode: "move", d };
    }
  }
  return best ? { id: best.id, mode: best.mode } : null;
}

function rayGlyph(
  light: Light,
  projector: PointProjector,
  anchor: { x: number; y: number },
  color: string,
  selected: boolean,
): ReactNode {
  if (!lightHasDirection(light.kind)) {
    return null;
  }
  if (light.kind === "Spot") {
    const [e1, e2] = spotConeEdges(light);
    const p1 = projector([
      light.x + e1[0] * CONE_LENGTH,
      light.y + e1[1] * CONE_LENGTH,
      light.z + e1[2] * CONE_LENGTH,
    ]);
    const p2 = projector([
      light.x + e2[0] * CONE_LENGTH,
      light.y + e2[1] * CONE_LENGTH,
      light.z + e2[2] * CONE_LENGTH,
    ]);
    const aim = projector(lightAimPoint(light));
    return (
      <g>
        {p1 && (
          <line
            x1={anchor.x}
            y1={anchor.y}
            x2={p1.x}
            y2={p1.y}
            stroke={color}
            strokeWidth={1.25}
            strokeOpacity={selected ? 0.95 : 0.65}
          />
        )}
        {p2 && (
          <line
            x1={anchor.x}
            y1={anchor.y}
            x2={p2.x}
            y2={p2.y}
            stroke={color}
            strokeWidth={1.25}
            strokeOpacity={selected ? 0.95 : 0.65}
          />
        )}
        {p1 && p2 && (
          <line
            x1={p1.x}
            y1={p1.y}
            x2={p2.x}
            y2={p2.y}
            stroke={color}
            strokeWidth={1}
            strokeDasharray="4 4"
            strokeOpacity={0.5}
          />
        )}
        {aim && (
          <line
            x1={anchor.x}
            y1={anchor.y}
            x2={aim.x}
            y2={aim.y}
            stroke={color}
            strokeWidth={1}
            strokeDasharray={selected ? undefined : "3 4"}
            strokeOpacity={selected ? 0.8 : 0.45}
          />
        )}
      </g>
    );
  }
  const aim = projector(lightAimPoint(light));
  if (!aim) {
    return null;
  }
  return (
    <line
      x1={anchor.x}
      y1={anchor.y}
      x2={aim.x}
      y2={aim.y}
      stroke={color}
      strokeWidth={selected ? 1.4 : 1.1}
      strokeDasharray={selected ? undefined : "4 4"}
      strokeOpacity={selected ? 0.85 : 0.55}
    />
  );
}

function IconGlyph({
  light,
  anchor,
  color,
}: {
  light: Light;
  anchor: { x: number; y: number };
  color: string;
}) {
  const r = LIGHT_ICON_RADIUS;
  switch (light.kind) {
    case "Point":
      return (
        <>
          <circle
            cx={anchor.x}
            cy={anchor.y}
            r={r + 2}
            fill="none"
            stroke={color}
            strokeWidth={1.2}
            strokeDasharray="3 4"
            strokeOpacity={0.75}
          />
          <circle cx={anchor.x} cy={anchor.y} r={6} fill="none" stroke={color} strokeWidth={1.8} />
          <circle cx={anchor.x} cy={anchor.y} r={2.4} fill={color} />
        </>
      );
    case "Sun":
      return (
        <>
          <circle cx={anchor.x} cy={anchor.y} r={5.5} fill="none" stroke={color} strokeWidth={1.8} />
          <circle cx={anchor.x} cy={anchor.y} r={2} fill={color} />
          {Array.from({ length: 8 }, (_, index) => {
            const angle = (index * Math.PI) / 4;
            const c = Math.cos(angle);
            const s = Math.sin(angle);
            return (
              <line
                key={index}
                x1={anchor.x + c * 9}
                y1={anchor.y + s * 9}
                x2={anchor.x + c * 14}
                y2={anchor.y + s * 14}
                stroke={color}
                strokeWidth={1.6}
                strokeLinecap="round"
              />
            );
          })}
        </>
      );
    case "Spot":
      return (
        <>
          <circle cx={anchor.x} cy={anchor.y} r={5} fill="none" stroke={color} strokeWidth={1.8} />
          <circle cx={anchor.x} cy={anchor.y} r={2} fill={color} />
        </>
      );
    case "Area":
      return (
        <>
          <rect
            x={anchor.x - 8}
            y={anchor.y - 8}
            width={16}
            height={16}
            rx={1.5}
            fill="none"
            stroke={color}
            strokeWidth={1.8}
          />
          <line
            x1={anchor.x - 8}
            y1={anchor.y - 8}
            x2={anchor.x + 8}
            y2={anchor.y + 8}
            stroke={color}
            strokeWidth={1}
            strokeOpacity={0.45}
          />
          <line
            x1={anchor.x + 8}
            y1={anchor.y - 8}
            x2={anchor.x - 8}
            y2={anchor.y + 8}
            stroke={color}
            strokeWidth={1}
            strokeOpacity={0.45}
          />
        </>
      );
  }
}

/**
 * A Blender-style light object gizmo: the light glyph at its world position,
 * its beam / direction ray, and — when selected — an aim handle for rotation.
 */
export function LightGizmo({
  light,
  selected,
  projector,
}: {
  light: Light;
  selected: boolean;
  projector: PointProjector;
}) {
  const anchor = projector(lightPosition(light));
  if (!anchor) {
    return null;
  }
  const color = light.enabled ? rgbCss(light.color) : "#8a8f98";
  const aim = lightHasDirection(light.kind) ? projector(lightAimPoint(light)) : null;
  return (
    <g data-light-id={light.id} data-light-kind={light.kind} opacity={light.enabled ? 1 : 0.55}>
      <title>
        {light.name} — {light.kind} light{light.enabled ? "" : " (off)"}
      </title>
      {selected && (
        <>
          <circle
            cx={anchor.x}
            cy={anchor.y}
            r={r(light)}
            fill="none"
            stroke="#0b0e13"
            strokeWidth={4}
          />
          <circle
            cx={anchor.x}
            cy={anchor.y}
            r={r(light)}
            fill="none"
            stroke="#f4f7fb"
            strokeWidth={1.75}
          />
        </>
      )}
      {rayGlyph(light, projector, anchor, color, selected)}
      <IconGlyph light={light} anchor={anchor} color={color} />
      {selected && aim && (
        <>
          <circle
            cx={aim.x}
            cy={aim.y}
            r={LIGHT_HANDLE_RADIUS}
            fill={color}
            fillOpacity={0.28}
            stroke="#0b0e13"
            strokeWidth={3}
          />
          <circle
            cx={aim.x}
            cy={aim.y}
            r={LIGHT_HANDLE_RADIUS}
            fill={color}
            fillOpacity={0.35}
            stroke="#f4f7fb"
            strokeWidth={1.6}
          />
          <circle cx={aim.x} cy={aim.y} r={2} fill="#f4f7fb" />
        </>
      )}
    </g>
  );
}

function r(_light: Light): number {
  return LIGHT_ICON_RADIUS + 8;
}
