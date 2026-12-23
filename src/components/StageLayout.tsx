import clsx from "clsx";
import type {
  MouseEventHandler,
  PointerEventHandler,
  ReactNode,
  Ref,
} from "react";
import { rgbCss } from "@/lib/format";
import { gradientTextStyle } from "@/lib/gradient";
import {
  labelOverlayTransform,
  labelTransformOrigin,
} from "@/lib/labelTransform";
import {
  labelTypographyStyle,
  type LabelStyleInput,
} from "@/lib/labelStyle";
import type {
  CameraMeta,
  Enclosure,
  Gradient,
  Rgb,
  TextAlign,
} from "@/lib/types";

export function StageViewport({
  viewportRef,
  gridRulerEnabled,
  children,
}: {
  viewportRef: Ref<HTMLDivElement>;
  gridRulerEnabled: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={clsx("stage-viewport", gridRulerEnabled && "has-grid-ruler")}
      ref={viewportRef}
    >
      {children}
    </div>
  );
}

export function StageFrame({
  frameRef,
  variantClassName,
  dragging,
  orbiting = false,
  pending = false,
  showBackground,
  frameW,
  frameH,
  role,
  tabIndex,
  ariaLabel,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onContextMenu,
  children,
}: {
  frameRef: Ref<HTMLDivElement>;
  variantClassName: string;
  dragging: boolean;
  orbiting?: boolean;
  pending?: boolean;
  showBackground: boolean;
  frameW: number;
  frameH: number;
  role?: string;
  tabIndex?: number;
  ariaLabel?: string;
  onPointerDown: PointerEventHandler<HTMLDivElement>;
  onPointerMove: PointerEventHandler<HTMLDivElement>;
  onPointerUp: PointerEventHandler<HTMLDivElement>;
  onPointerCancel: PointerEventHandler<HTMLDivElement>;
  onContextMenu: MouseEventHandler<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <div
      ref={frameRef}
      className={clsx(
        "stage-frame",
        variantClassName,
        dragging && "is-dragging",
        orbiting && "is-orbiting",
        pending && "is-pending",
        !showBackground && "has-no-background",
      )}
      style={{
        width: frameW > 0 ? `${frameW}px` : undefined,
        height: frameH > 0 ? `${frameH}px` : undefined,
      }}
      role={role}
      tabIndex={tabIndex}
      aria-label={ariaLabel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onContextMenu={onContextMenu}
    >
      {children}
    </div>
  );
}

export interface StageLabelRender {
  id: number;
  text: string;
  u: number;
  v: number;
  fontRel: number;
  color: Rgb;
  gradient?: Gradient | null;
  typography: LabelStyleInput;
  overlay: { rotation: number; u?: number; v?: number };
  align: TextAlign;
  interactive: boolean;
  sourceId?: number;
}

export function StageLabelLayer({
  labels,
  camera,
  enclosure,
  frameW,
  frameH,
}: {
  labels: readonly StageLabelRender[];
  camera: CameraMeta | null;
  enclosure: Pick<Enclosure, "h">;
  frameW: number;
  frameH: number;
}) {
  if (frameW <= 0 || labels.length === 0) {
    return null;
  }
  return (
    <div className="stage-labels" aria-hidden="true">
      {labels.map((label) => (
        <span
          key={label.id}
          className={clsx("stage-label", label.interactive && "is-interactive")}
          data-label-id={label.sourceId}
          style={{
            left: `${label.u * 100}%`,
            top: `${label.v * 100}%`,
            fontSize: `${label.fontRel * frameW}px`,
            ...(gradientTextStyle(label.gradient) ?? {
              color: rgbCss(label.color),
            }),
            ...labelTypographyStyle(label.typography),
            transform: labelOverlayTransform(
              label.overlay,
              camera,
              enclosure,
              frameW,
              frameH,
              label.align,
            ),
            transformOrigin: labelTransformOrigin(label.align),
          }}
        >
          {label.text}
        </span>
      ))}
    </div>
  );
}
