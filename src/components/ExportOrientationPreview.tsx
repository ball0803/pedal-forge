import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import clsx from "clsx";
import { ipc } from "@/lib/ipc";
import { clampOrbit, formatNumber } from "@/lib/format";
import type { Project } from "@/lib/types";

/** Internal preview width; tiny on purpose — the outline is all we draw. */
const PREVIEW_WIDTH = 256;
/** Degrees of orbit per pixel dragged, matching the 3D preview stage. */
const ORBIT_DEG_PER_PX = 0.45;
/** Luminance gradient needed before a pixel becomes part of the outline. */
const EDGE_THRESHOLD = 16;

interface DragInfo {
  pointerId: number;
  startX: number;
  startY: number;
  startYaw: number;
  startPitch: number;
}

interface ExportOrientationPreviewProps {
  project: Project;
  yaw: number;
  pitch: number;
  orthographic: boolean;
  disabled?: boolean;
  /** Called once on pointer release with the final orbit angles. */
  onCommit: (yaw: number, pitch: number) => void;
}

interface RenderJob {
  project: Project;
  yaw: number;
  pitch: number;
  orthographic: boolean;
}

/** Turns the small colour preview into a transparent white outline. */
function drawOutline(
  canvas: HTMLCanvasElement,
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx || typeof ImageData === "undefined") {
    return;
  }
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const lum = new Float32Array(width * height);
  for (let i = 0, p = 0; i < lum.length; i += 1, p += 4) {
    lum[i] = 0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2];
  }
  const out = new ImageData(width, height);
  const dest = out.data;
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      const gx = lum[y * width + x1] - lum[y * width + x0];
      const gy = lum[y1 * width + x] - lum[y0 * width + x];
      const mag = Math.hypot(gx, gy);
      if (mag < EDGE_THRESHOLD) {
        continue;
      }
      const alpha = Math.min(255, Math.round((mag - EDGE_THRESHOLD) * 5 + 45));
      const o = (y * width + x) * 4;
      dest[o] = 226;
      dest[o + 1] = 232;
      dest[o + 2] = 242;
      dest[o + 3] = alpha;
    }
  }
  ctx.putImageData(out, 0, 0);
}

function roundAngle(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Tiny draggable outline of the pedal that mirrors the 3D preview orbit. Used
 * for the export hero camera; drags update the outline locally and commit on
 * release so settings saves do not fire on every pointer move.
 */
export function ExportOrientationPreview({
  project,
  yaw,
  pitch,
  orthographic,
  disabled = false,
  onCommit,
}: ExportOrientationPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragInfo | null>(null);
  const localRef = useRef({ yaw, pitch });
  const [local, setLocal] = useState({ yaw, pitch });
  const [dragging, setDragging] = useState(false);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const aliveRef = useRef(true);
  const renderingRef = useRef(false);
  const latestJobRef = useRef<RenderJob | null>(null);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  /* Follow settings changes (Reset, Use current view) unless the user is dragging. */
  useEffect(() => {
    if (dragRef.current) {
      return;
    }
    setLocal((previous) =>
      previous.yaw === yaw && previous.pitch === pitch ? previous : { yaw, pitch },
    );
  }, [yaw, pitch]);

  useEffect(() => {
    localRef.current = local;
  }, [local]);

  const pump = useCallback((): void => {
    if (renderingRef.current) {
      return;
    }
    const job = latestJobRef.current;
    if (!job) {
      return;
    }
    latestJobRef.current = null;
    renderingRef.current = true;
    Promise.resolve(
      ipc.renderPreview({
        project: job.project,
        view3d: true,
        width: PREVIEW_WIDTH,
        height: 0,
        yaw: job.yaw,
        pitch: job.pitch,
        orthographic: job.orthographic,
      }),
    )
      .then((frame) => {
        if (!aliveRef.current || !frame || latestJobRef.current) {
          return;
        }
        const canvas = canvasRef.current;
        if (!canvas) {
          return;
        }
        drawOutline(canvas, frame.pixels, frame.meta.width, frame.meta.height);
      })
      .catch(() => undefined)
      .finally(() => {
        renderingRef.current = false;
        if (latestJobRef.current) {
          pump();
        }
      });
  }, []);

  /* Latest-wins render queue: never more than one preview request in flight. */
  useEffect(() => {
    latestJobRef.current = { project, yaw: local.yaw, pitch: local.pitch, orthographic };
    pump();
  }, [project, local.yaw, local.pitch, orthographic, pump]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (disabled || (event.button !== 0 && event.button !== 2)) {
      return;
    }
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startYaw: local.yaw,
      startPitch: local.pitch,
    };
    setDragging(true);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    const next = clampOrbit(
      drag.startYaw - dx * ORBIT_DEG_PER_PX,
      drag.startPitch + dy * ORBIT_DEG_PER_PX,
    );
    const rounded = { yaw: roundAngle(next.yaw), pitch: roundAngle(next.pitch) };
    localRef.current = rounded;
    setLocal(rounded);
  };

  const finishDrag = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    dragRef.current = null;
    setDragging(false);
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    const current = localRef.current;
    if (current.yaw !== drag.startYaw || current.pitch !== drag.startPitch) {
      onCommitRef.current(current.yaw, current.pitch);
    }
  };

  return (
    <div
      className={clsx(
        "export-orbit",
        disabled && "is-disabled",
        dragging && "is-dragging",
      )}
    >
      <canvas
        ref={canvasRef}
        className="export-orbit-canvas"
        role="img"
        aria-label="Render orientation preview"
        title={`Drag to orbit · yaw ${formatNumber(local.yaw, 1)}° · pitch ${formatNumber(local.pitch, 1)}°`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
      />
    </div>
  );
}
