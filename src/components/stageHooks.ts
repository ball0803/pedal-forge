import { useEffect, useLayoutEffect, useState } from "react";
import {
  SLIDER_VALUE_COARSE_STEP,
  SLIDER_VALUE_STEP,
  stepPartValuePatch,
} from "@/lib/partTransform";
import {
  MIN_FRAME_WIDTH,
  VIEWPORT_MARGIN,
  WHEEL_ZOOM_STEP,
  cancelPendingFrame,
  clientPointToFrameUnit,
} from "@/lib/stageDrag";
import {
  registerStagePointResolver,
  type StagePoint,
} from "@/lib/stagePoint";
import { PREVIEW_ASPECT, type Project } from "@/lib/types";
import { useAppStore } from "@/state/store";

interface ViewportRef {
  current: HTMLDivElement | null;
}

interface FrameRef {
  current: HTMLDivElement | null;
}

interface MutableRef<T> {
  current: T;
}

/** Track mount state and cancel the stage's pending animation frame on unmount. */
export function useStageMountCleanup(
  mountedRef: MutableRef<boolean>,
  rafRef: MutableRef<number | null>,
  cleanup?: () => void,
): void {
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelPendingFrame(rafRef);
      cleanup?.();
    };
  }, []);
}

/** Register a screen-to-stage resolver that returns the current frame point. */
export function useStagePointResolver(
  frameRef: FrameRef,
  resolve: (project: Project, u: number, v: number) => StagePoint | null,
): void {
  useEffect(
    () =>
      registerStagePointResolver((clientX, clientY) => {
        const frame = frameRef.current;
        const current = useAppStore.getState().project;
        if (!frame || !current) {
          return null;
        }
        const point = clientPointToFrameUnit(frame, clientX, clientY);
        if (!point) {
          return null;
        }
        return resolve(current, point.u, point.v);
      }),
    [],
  );
}

/** Fit the pedal frame inside the viewport; zoom scales only the CSS size. */
export function useStageViewportFit(viewportRef: ViewportRef): {
  fitW: number;
  viewportSize: { width: number; height: number };
} {
  const [fitW, setFitW] = useState(0);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });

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
        Math.min(
          rect.width - VIEWPORT_MARGIN,
          (rect.height - VIEWPORT_MARGIN) * PREVIEW_ASPECT,
        ),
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

  return { fitW, viewportSize };
}

/** Ctrl/Cmd + wheel zooms the frame; plain wheel nudges a selected slider/knob. */
export function useStageWheelZoom(viewportRef: ViewportRef): void {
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
}
