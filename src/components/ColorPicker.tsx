import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { clamp, hexToRgb, rgbToHex } from "@/lib/format";
import {
  GRADIENT_PRESETS,
  MAX_GRADIENT_STOPS,
  gradientCss,
  gradientMatchesPreset,
  hsvToRgb,
  huePoint,
  hueTriangle,
  makeDefaultGradient,
  normalizeHex,
  normalizeHue,
  pointToHue,
  pushRecentColor,
  readRecentColors,
  rgbToHsv,
  sampleGradient,
  sampleHueTriangle,
  sortGradientStops,
  svToTrianglePoint,
  writeRecentColors,
  type GradientColorStop,
  type GradientPaint,
  type GradientPreset,
  type Hsv,
  type PaintMode,
  type Point,
} from "@/lib/color";
import type { Rgb } from "@/lib/types";
import {
  IconDroplet,
  IconLinear,
  IconMinus,
  IconRadial,
  IconSolid,
  IconTrash,
  IconX,
} from "./icons";

/** Geometry of the wheel in CSS pixels; mirrors the custom properties in global.css. */
export const HUE_WHEEL_GEOMETRY = {
  size: 240,
  cx: 120,
  cy: 120,
  ringOuter: 116,
  ringInner: 98,
  ringMid: 107,
  triangleRadius: 86,
} as const;

const PICKER_WIDTH = 304;
const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 8;
const PAINT_MODES: readonly { value: PaintMode; label: string }[] = [
  { value: "solid", label: "Solid" },
  { value: "linear", label: "Linear" },
  { value: "radial", label: "Radial" },
];

function PaintModeIcon({ mode }: { mode: PaintMode }) {
  switch (mode) {
    case "solid":
      return <IconSolid size={13} />;
    case "linear":
      return <IconLinear size={13} />;
    case "radial":
      return <IconRadial size={13} />;
  }
}

interface GradientStop extends GradientColorStop {
  id: string;
}

function stopsFromGradientPaint(paint: GradientPaint | null | undefined): GradientStop[] {
  if (!paint) {
    return [];
  }
  return sortGradientStops(
    paint.stops.map((stop, index) => ({
      id: `gradient-stop-${index + 1}`,
      position: clamp(stop.position, 0, 100),
      color: normalizeHex(stop.color) ?? stop.color,
    })),
  );
}

function gradientPaintSignature(paint: GradientPaint | null): string {
  if (!paint) {
    return "solid";
  }
  const stops = sortGradientStops(paint.stops)
    .map((stop) => {
      const position = clamp(stop.position, 0, 100);
      const color = normalizeHex(stop.color) ?? stop.color;
      return `${position}:${color}`;
    })
    .join(",");
  return `${paint.mode}|${paint.angle}|${stops}`;
}

function gradientPaintFromState(
  mode: PaintMode,
  angle: number,
  stops: readonly GradientStop[],
): GradientPaint | null {
  if (mode === "solid") {
    return null;
  }
  return {
    mode,
    angle,
    stops: sortGradientStops(stops).map((stop) => ({
      position: clamp(stop.position, 0, 100),
      color: normalizeHex(stop.color) ?? stop.color,
    })),
  };
}
const PALETTE = [
  "#e3a640",
  "#f2ba57",
  "#c98a2e",
  "#f3ead8",
  "#f7f7f5",
  "#c8ccd4",
  "#8b93a1",
  "#3a4150",
  "#d94f55",
  "#e97a45",
  "#e8c34a",
  "#62b36b",
  "#36a59d",
  "#4b8fd9",
  "#7b6bd6",
  "#d76aa4",
] as const;

export interface ColorPickerProps {
  label: string;
  value: Rgb;
  onChange: (value: Rgb) => void;
  onClose: () => void;
  anchorRef: RefObject<HTMLButtonElement | null>;
  gradient?: GradientPaint | null;
  onGradientChange?: (gradient: GradientPaint | null) => void;
}

function capturePointer(element: HTMLDivElement, pointerId: number): void {
  try {
    element.setPointerCapture(pointerId);
  } catch {
    // Synthetic events and pointers that already ended cannot be captured.
  }
}

function releasePointer(element: HTMLDivElement, pointerId: number): void {
  try {
    if (element.hasPointerCapture(pointerId)) {
      element.releasePointerCapture(pointerId);
    }
  } catch {
    // The browser may have released the pointer before our handler ran.
  }
}

function drawHueTriangle(canvas: HTMLCanvasElement, hue: number): void {
  const { size, cx, cy, triangleRadius } = HUE_WHEEL_GEOMETRY;
  /* Render at least at 2× so the triangle edges stay smooth on 1× displays. */
  const dpr = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
  const physical = Math.round(size * dpr);

  let ctx: CanvasRenderingContext2D | null;
  try {
    ctx = canvas.getContext("2d");
  } catch {
    return;
  }
  if (!ctx || typeof ctx.createImageData !== "function") {
    return;
  }
  if (canvas.width !== physical || canvas.height !== physical) {
    canvas.width = physical;
    canvas.height = physical;
  }

  const triangle = hueTriangle(cx, cy, triangleRadius, hue);
  const image = ctx.createImageData(physical, physical);
  const data = image.data;
  const xs = [triangle.apex.x, triangle.white.x, triangle.black.x];
  const ys = [triangle.apex.y, triangle.white.y, triangle.black.y];
  const minX = Math.max(0, Math.floor(Math.min(...xs) * dpr) - 1);
  const maxX = Math.min(physical - 1, Math.ceil(Math.max(...xs) * dpr) + 1);
  const minY = Math.max(0, Math.floor(Math.min(...ys) * dpr) - 1);
  const maxY = Math.min(physical - 1, Math.ceil(Math.max(...ys) * dpr) + 1);

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const sample = sampleHueTriangle(triangle, {
        x: (x + 0.5) / dpr,
        y: (y + 0.5) / dpr,
      });
      if (!sample.inside) {
        continue;
      }
      const rgb = hsvToRgb(hue, sample.s, sample.v);
      const index = (y * physical + x) * 4;
      data[index] = Math.round(rgb[0] * 255);
      data[index + 1] = Math.round(rgb[1] * 255);
      data[index + 2] = Math.round(rgb[2] * 255);
      data[index + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

/** The custom wheel + triangle colour picker, shown as an anchored popover. */
export function ColorPicker({
  label,
  value,
  onChange,
  onClose,
  anchorRef,
  gradient,
  onGradientChange,
}: ColorPickerProps) {
  const hexId = useId();
  /* Gradient paint modes are only offered by hosts that can store a gradient. */
  const gradientEditable = onGradientChange !== undefined;
  const initialValueRef = useRef(value);
  const [hsv, setHsv] = useState<Hsv>(() => rgbToHsv(value));
  const hsvRef = useRef(hsv);
  hsvRef.current = hsv;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onGradientChangeRef = useRef(onGradientChange);
  onGradientChangeRef.current = onGradientChange;

  /* Render from the live local colour rather than the prop so async hosts
     cannot make the readout flicker through stale values mid-drag. */
  const currentRgb = hsvToRgb(hsv.h, hsv.s, hsv.v);
  const hex = rgbToHex(currentRgb);
  const [history, setHistory] = useState<string[]>(() =>
    pushRecentColor(readRecentColors(), hex),
  );
  const historyRef = useRef(history);
  historyRef.current = history;
  const [draft, setDraft] = useState(hex);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const initialStopsRef = useRef<GradientStop[] | null>(null);
  if (initialStopsRef.current === null) {
    initialStopsRef.current = stopsFromGradientPaint(gradient);
  }
  const initialStops = initialStopsRef.current ?? [];
  const [mode, setMode] = useState<PaintMode>(() =>
    gradientEditable && gradient ? gradient.mode : "solid",
  );
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [gradientAngle, setGradientAngle] = useState(() => (gradient ? gradient.angle : 180));
  const gradientAngleRef = useRef(gradientAngle);
  gradientAngleRef.current = gradientAngle;
  const [stops, setStops] = useState<GradientStop[]>(initialStops);
  const stopsRef = useRef(stops);
  stopsRef.current = stops;
  const [activeStopId, setActiveStopId] = useState<string | null>(
    () => initialStops[0]?.id ?? null,
  );
  const activeStopIdRef = useRef(activeStopId);
  activeStopIdRef.current = activeStopId;
  const gradientSignatureRef = useRef<string | null>(null);
  if (gradientSignatureRef.current === null) {
    gradientSignatureRef.current = gradientPaintSignature(
      gradientPaintFromState(mode, gradientAngle, stops),
    );
  }

  const panelRef = useRef<HTMLDivElement>(null);
  const wheelRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hueHandleRef = useRef<HTMLDivElement>(null);
  const svHandleRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<"hue" | "sv" | null>(null);
  const gradientDragRef = useRef<string | null>(null);
  const angleDragRef = useRef<{ pointerId: number; startY: number; startAngle: number } | null>(
    null,
  );
  const stopCounterRef = useRef(stops.length);
  const restoreFocusRef = useRef(true);
  const skipHexBlurRef = useRef(false);
  /* Hosts update asynchronously: remember what we emitted so stale prop
     echoes cannot reset the live drag state. */
  const pendingValueRef = useRef<Set<string>>(new Set());
  const pendingGradientRef = useRef<Set<string>>(new Set());
  const lastValuePropRef = useRef<string | null>(null);
  const lastGradientPropRef = useRef<string | null>(null);

  const setActiveStopColor = useCallback((nextHex: string): void => {
    if (modeRef.current === "solid") {
      return;
    }
    const id = activeStopIdRef.current;
    if (!id) {
      return;
    }
    const currentStops = stopsRef.current;
    if (!currentStops.some((stop) => stop.id === id)) {
      return;
    }
    const nextStops = currentStops.map((stop) =>
      stop.id === id ? { ...stop, color: nextHex } : stop,
    );
    stopsRef.current = nextStops;
    setStops(nextStops);
  }, []);

  const createStopId = useCallback((): string => {
    stopCounterRef.current += 1;
    return `gradient-stop-${stopCounterRef.current}`;
  }, []);

  /* Report gradient edits back to the host exactly once per distinct state. */
  useEffect(() => {
    if (!gradientEditable) {
      return;
    }
    const paint = gradientPaintFromState(mode, gradientAngle, stops);
    const signature = gradientPaintSignature(paint);
    if (signature === gradientSignatureRef.current) {
      return;
    }
    gradientSignatureRef.current = signature;
    const report = onGradientChangeRef.current;
    if (report) {
      pendingGradientRef.current.add(signature);
      report(paint);
    }
  }, [gradientEditable, mode, gradientAngle, stops]);

  /* Follow external gradient changes (undo, preset reset) without echoing.
     In-flight echoes of our own edits are ignored so drags stay smooth while
     the host's async update queue catches up. */
  useEffect(() => {
    if (!gradientEditable || gradient === undefined) {
      return;
    }
    const currentPaint = gradientPaintFromState(
      modeRef.current,
      gradientAngleRef.current,
      stopsRef.current,
    );
    const currentSignature = gradientPaintSignature(currentPaint);
    const propSignature = gradientPaintSignature(gradient);
    if (propSignature === lastGradientPropRef.current) {
      if (propSignature === currentSignature) {
        pendingGradientRef.current.clear();
      }
      return;
    }
    lastGradientPropRef.current = propSignature;
    if (propSignature === currentSignature) {
      pendingGradientRef.current.clear();
      return;
    }
    if (pendingGradientRef.current.has(propSignature)) {
      pendingGradientRef.current.delete(propSignature);
      return;
    }
    pendingGradientRef.current.clear();
    const nextMode: PaintMode = gradient ? gradient.mode : "solid";
    const nextAngle = gradient ? gradient.angle : gradientAngleRef.current;
    const nextStops = gradient
      ? sortGradientStops(
          gradient.stops.map((stop) => ({
            id: createStopId(),
            position: clamp(stop.position, 0, 100),
            color: normalizeHex(stop.color) ?? stop.color,
          })),
        )
      : [];
    const nextActive = nextStops[0]?.id ?? null;
    gradientSignatureRef.current = propSignature;
    modeRef.current = nextMode;
    setMode(nextMode);
    gradientAngleRef.current = nextAngle;
    setGradientAngle(nextAngle);
    stopsRef.current = nextStops;
    setStops(nextStops);
    activeStopIdRef.current = nextActive;
    setActiveStopId(nextActive);
  }, [gradientEditable, gradient, createStopId]);

  /* Keep the most recent colour at the top, including the one the picker
     opened with, and persist the list between sessions. */
  useEffect(() => {
    writeRecentColors(historyRef.current);
  }, []);

  /* Follow external value changes (hex field, previous chip, palette) while
     keeping the current hue when the incoming colour is achromatic. */
  useEffect(() => {
    const current = hsvRef.current;
    const ownHex = rgbToHex(hsvToRgb(current.h, current.s, current.v));
    const nextHex = rgbToHex(value);
    if (nextHex === lastValuePropRef.current) {
      if (ownHex === nextHex) {
        pendingValueRef.current.clear();
      }
      return;
    }
    lastValuePropRef.current = nextHex;
    if (ownHex === nextHex) {
      pendingValueRef.current.clear();
      return;
    }
    if (pendingValueRef.current.has(nextHex)) {
      pendingValueRef.current.delete(nextHex);
      return;
    }
    pendingValueRef.current.clear();
    const next = rgbToHsv(value);
    if (next.s <= 1e-6 || next.v <= 1e-6) {
      next.h = current.h;
    }
    hsvRef.current = next;
    setHsv(next);
    setActiveStopColor(nextHex);
  }, [value, setActiveStopColor]);

  useEffect(() => {
    setDraft(hex);
  }, [hex]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas) {
      drawHueTriangle(canvas, hsv.h);
    }
  }, [hsv.h]);

  /* Anchor the popover beside the swatch, preferring its left side. */
  useLayoutEffect(() => {
    const update = (): void => {
      const anchor = anchorRef.current;
      const panel = panelRef.current;
      if (!anchor || !panel) {
        return;
      }
      const rect = anchor.getBoundingClientRect();
      const width = panel.offsetWidth || PICKER_WIDTH;
      const height = panel.offsetHeight || 520;
      let left = rect.left - width - ANCHOR_GAP;
      if (left < VIEWPORT_MARGIN) {
        left = rect.right - width;
      }
      const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - VIEWPORT_MARGIN - width);
      const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - VIEWPORT_MARGIN - height);
      const next = {
        left: clamp(left, VIEWPORT_MARGIN, maxLeft),
        top: clamp(rect.top - 8, VIEWPORT_MARGIN, maxTop),
      };
      setPosition((previous) =>
        previous && previous.left === next.left && previous.top === next.top ? previous : next,
      );
    };
    update();
    window.addEventListener("resize", update);
    document.addEventListener("scroll", update, true);
    const panel = panelRef.current;
    const observer =
      typeof ResizeObserver !== "undefined" && panel ? new ResizeObserver(update) : null;
    if (observer && panel) {
      observer.observe(panel);
    }
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
      document.removeEventListener("scroll", update, true);
    };
  }, [anchorRef]);

  /* Dismiss on outside presses and restore focus to the swatch when the
     picker closes from inside. */
  useEffect(() => {
    const panel = panelRef.current;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (panel?.contains(target) || anchorRef.current?.contains(target)) {
        return;
      }
      restoreFocusRef.current = false;
      onCloseRef.current();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      if (restoreFocusRef.current) {
        anchorRef.current?.focus({ preventScroll: true });
      }
    };
  }, [anchorRef]);

  /* Once the popover has been positioned and is visible, focus the hue
     slider so the arrow keys work immediately. */
  const positioned = position !== null;
  useEffect(() => {
    if (positioned) {
      hueHandleRef.current?.focus({ preventScroll: true });
    }
  }, [positioned]);

  const remember = useCallback((nextHex: string): void => {
    const next = pushRecentColor(historyRef.current, nextHex);
    historyRef.current = next;
    setHistory(next);
    writeRecentColors(next);
  }, []);

  const commitHsv = useCallback(
    (next: Hsv): void => {
      hsvRef.current = next;
      setHsv(next);
      const nextRgb = hsvToRgb(next.h, next.s, next.v);
      const nextHex = rgbToHex(nextRgb);
      setActiveStopColor(nextHex);
      pendingValueRef.current.add(nextHex);
      onChangeRef.current(nextRgb);
    },
    [setActiveStopColor],
  );

  const applyRgb = useCallback(
    (rgb: Rgb, rememberColor: boolean): void => {
      const next = rgbToHsv(rgb);
      const current = hsvRef.current;
      if (next.s <= 1e-6 || next.v <= 1e-6) {
        next.h = current.h;
      }
      commitHsv(next);
      if (rememberColor) {
        remember(rgbToHex(rgb));
      }
    },
    [commitHsv, remember],
  );

  const localPoint = (event: ReactPointerEvent<HTMLDivElement>): Point => {
    const rect = wheelRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) {
      return {
        x: (event.clientX - (rect?.left ?? 0)) * HUE_WHEEL_GEOMETRY.size,
        y: (event.clientY - (rect?.top ?? 0)) * HUE_WHEEL_GEOMETRY.size,
      };
    }
    return {
      x: ((event.clientX - rect.left) / rect.width) * HUE_WHEEL_GEOMETRY.size,
      y: ((event.clientY - rect.top) / rect.height) * HUE_WHEEL_GEOMETRY.size,
    };
  };

  const updateFromPointer = useCallback(
    (mode: "hue" | "sv", point: Point): void => {
      const { cx, cy, ringInner, triangleRadius } = HUE_WHEEL_GEOMETRY;
      const current = hsvRef.current;
      if (mode === "hue") {
        // Near the centre the angle changes wildly; wait until the pointer
        // returns to the rim instead of spinning the hue unpredictably.
        if (Math.hypot(point.x - cx, point.y - cy) < ringInner - 3) {
          return;
        }
        commitHsv({ ...current, h: pointToHue(point, cx, cy) });
        return;
      }
      const sample = sampleHueTriangle(hueTriangle(cx, cy, triangleRadius, current.h), point);
      commitHsv({ ...current, s: sample.s, v: sample.v });
    },
    [commitHsv],
  );

  const onWheelPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 && event.pointerType === "mouse") {
      return;
    }
    const point = localPoint(event);
    const { cx, cy, ringInner } = HUE_WHEEL_GEOMETRY;
    const distance = Math.hypot(point.x - cx, point.y - cy);
    const mode: "hue" | "sv" = distance >= ringInner - 3 ? "hue" : "sv";
    dragRef.current = mode;
    event.preventDefault();
    capturePointer(event.currentTarget, event.pointerId);
    if (mode === "hue") {
      hueHandleRef.current?.focus({ preventScroll: true });
    } else {
      svHandleRef.current?.focus({ preventScroll: true });
    }
    updateFromPointer(mode, point);
  };

  const onWheelPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const mode = dragRef.current;
    if (!mode) {
      return;
    }
    updateFromPointer(mode, localPoint(event));
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!dragRef.current) {
      return;
    }
    dragRef.current = null;
    releasePointer(event.currentTarget, event.pointerId);
    const current = hsvRef.current;
    remember(rgbToHex(hsvToRgb(current.h, current.s, current.v)));
  };

  const onHueKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const current = hsvRef.current;
    const step = event.shiftKey ? 10 : 1;
    let next: number | null = null;
    switch (event.key) {
      case "ArrowLeft":
      case "ArrowDown":
        next = current.h - step;
        break;
      case "ArrowRight":
      case "ArrowUp":
        next = current.h + step;
        break;
      case "PageDown":
        next = current.h - 10;
        break;
      case "PageUp":
        next = current.h + 10;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = 359;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    const h = next === 359 ? 359 : normalizeHue(next);
    const updated = { ...current, h };
    commitHsv(updated);
    remember(rgbToHex(hsvToRgb(updated.h, updated.s, updated.v)));
  };

  const onSvKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const current = hsvRef.current;
    const step = event.shiftKey ? 0.05 : 0.01;
    let s = current.s;
    let v = current.v;
    switch (event.key) {
      case "ArrowLeft":
        s -= step;
        break;
      case "ArrowRight":
        s += step;
        break;
      case "ArrowDown":
        v -= step;
        break;
      case "ArrowUp":
        v += step;
        break;
      case "Home":
        s = 0;
        break;
      case "End":
        s = 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    const updated = { ...current, s: clamp(s, 0, 1), v: clamp(v, 0, 1) };
    commitHsv(updated);
    remember(rgbToHex(hsvToRgb(updated.h, updated.s, updated.v)));
  };

  const commitHex = (): void => {
    const parsed = hexToRgb(draft);
    if (!parsed) {
      setDraft(hex);
      return;
    }
    const normalized = rgbToHex(parsed);
    setDraft(normalized);
    if (normalized !== hex) {
      applyRgb(parsed, true);
    }
  };

  const restorePrevious = (): void => {
    applyRgb(initialValueRef.current, true);
  };

  /* Gradient modes ------------------------------------------------------- */

  const changeMode = (next: PaintMode): void => {
    if (!gradientEditable && next !== "solid") {
      return;
    }
    if (next === modeRef.current) {
      return;
    }
    if (next !== "solid") {
      const current = hsvRef.current;
      const currentHex = rgbToHex(hsvToRgb(current.h, current.s, current.v));
      let nextStops = stopsRef.current;
      let active = activeStopIdRef.current;
      if (nextStops.length === 0) {
        nextStops = makeDefaultGradient(currentHex).map((stop) => ({
          ...stop,
          id: createStopId(),
        }));
        active = nextStops[0].id;
      } else if (!nextStops.some((stop) => stop.id === active)) {
        nextStops = sortGradientStops(nextStops);
        active = nextStops[0].id;
      }
      /* Keep the active stop in step with edits made in Solid mode. */
      nextStops = nextStops.map((stop) =>
        stop.id === active && normalizeHex(stop.color) !== currentHex
          ? { ...stop, color: currentHex }
          : stop,
      );
      stopsRef.current = nextStops;
      setStops(nextStops);
      activeStopIdRef.current = active;
      setActiveStopId(active);
    }
    modeRef.current = next;
    setMode(next);
  };

  const setAngle = (next: number): void => {
    const normalized = Math.round(normalizeHue(next)) % 360;
    gradientAngleRef.current = normalized;
    setGradientAngle(normalized);
  };

  const onDialPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (modeRef.current !== "linear") {
      return;
    }
    if (event.button !== 0 && event.pointerType === "mouse") {
      return;
    }
    event.preventDefault();
    angleDragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startAngle: gradientAngleRef.current,
    };
    event.currentTarget.focus({ preventScroll: true });
    capturePointer(event.currentTarget, event.pointerId);
  };

  const onDialPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = angleDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    /* Up is positive: dragging up by a pixel increases the angle by a degree. */
    const delta = drag.startY - event.clientY;
    setAngle(drag.startAngle + delta);
  };

  const endDialDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = angleDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    angleDragRef.current = null;
    releasePointer(event.currentTarget, event.pointerId);
  };

  const onDialKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (modeRef.current !== "linear") {
      return;
    }
    const step = event.shiftKey ? 10 : 1;
    let next: number | null = null;
    switch (event.key) {
      case "ArrowUp":
      case "ArrowRight":
      case "PageUp":
        next = gradientAngleRef.current + (event.key === "PageUp" ? 10 : step);
        break;
      case "ArrowDown":
      case "ArrowLeft":
      case "PageDown":
        next = gradientAngleRef.current - (event.key === "PageDown" ? 10 : step);
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = 359;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (next === 359) {
      gradientAngleRef.current = 359;
      setGradientAngle(359);
    } else {
      setAngle(next);
    }
  };

  const selectStop = (id: string): void => {
    const stop = stopsRef.current.find((candidate) => candidate.id === id);
    if (!stop) {
      return;
    }
    const alreadyActive = activeStopIdRef.current === id;
    activeStopIdRef.current = id;
    setActiveStopId(id);
    if (!alreadyActive) {
      const parsed = hexToRgb(stop.color);
      if (parsed) {
        applyRgb(parsed, true);
      }
    }
  };

  const addStopAt = (position: number): string | null => {
    const currentStops = stopsRef.current;
    if (currentStops.length >= MAX_GRADIENT_STOPS) {
      return null;
    }
    const nextPosition = Math.round(clamp(position, 0, 100));
    const color = sampleGradient(currentStops, nextPosition);
    const id = createStopId();
    const nextStops = sortGradientStops([...currentStops, { id, position: nextPosition, color }]);
    stopsRef.current = nextStops;
    setStops(nextStops);
    activeStopIdRef.current = id;
    setActiveStopId(id);
    const parsed = hexToRgb(color);
    if (parsed) {
      applyRgb(parsed, false);
    }
    return id;
  };

  const moveStop = (id: string, position: number): void => {
    const nextPosition = Math.round(clamp(position, 0, 100));
    const currentStops = stopsRef.current;
    const target = currentStops.find((stop) => stop.id === id);
    if (!target || target.position === nextPosition) {
      return;
    }
    const nextStops = sortGradientStops(
      currentStops.map((stop) =>
        stop.id === id ? { ...stop, position: nextPosition } : stop,
      ),
    );
    stopsRef.current = nextStops;
    setStops(nextStops);
  };

  const removeStop = (id?: string): void => {
    const sorted = sortGradientStops(stopsRef.current);
    if (sorted.length <= 2) {
      return;
    }
    const targetId = id ?? activeStopIdRef.current;
    const index = sorted.findIndex((stop) => stop.id === targetId);
    if (index < 0) {
      return;
    }
    const remaining = sorted.filter((stop) => stop.id !== targetId);
    const nextActive = remaining[Math.min(index, remaining.length - 1)];
    stopsRef.current = remaining;
    setStops(remaining);
    activeStopIdRef.current = nextActive.id;
    setActiveStopId(nextActive.id);
    const parsed = hexToRgb(nextActive.color);
    if (parsed) {
      applyRgb(parsed, true);
    }
  };

  const applyPreset = (preset: GradientPreset): void => {
    const nextStops = sortGradientStops(
      preset.stops.map((stop) => ({ ...stop, id: createStopId() })),
    );
    if (nextStops.length === 0) {
      return;
    }
    stopsRef.current = nextStops;
    setStops(nextStops);
    const first = nextStops[0];
    activeStopIdRef.current = first.id;
    setActiveStopId(first.id);
    const parsed = hexToRgb(first.color);
    if (parsed) {
      applyRgb(parsed, true);
    }
  };

  const railPosition = (event: ReactPointerEvent<HTMLDivElement>): number => {
    const rect = railRef.current?.getBoundingClientRect();
    if (!rect || rect.height === 0) {
      return 0;
    }
    return clamp(Math.round(((event.clientY - rect.top) / rect.height) * 100), 0, 100);
  };

  const onRailPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 && event.pointerType === "mouse") {
      return;
    }
    const target =
      event.target instanceof HTMLElement
        ? event.target.closest<HTMLElement>("[data-stop-id]")
        : null;
    let stopId: string | null;
    if (target?.dataset.stopId) {
      stopId = target.dataset.stopId;
      selectStop(stopId);
      target.focus({ preventScroll: true });
    } else {
      stopId = addStopAt(railPosition(event));
      if (!stopId) {
        return;
      }
    }
    gradientDragRef.current = stopId;
    event.preventDefault();
    capturePointer(event.currentTarget, event.pointerId);
  };

  const onRailPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const id = gradientDragRef.current;
    if (!id) {
      return;
    }
    moveStop(id, railPosition(event));
  };

  const endGradientDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!gradientDragRef.current) {
      return;
    }
    gradientDragRef.current = null;
    releasePointer(event.currentTarget, event.pointerId);
    const current = hsvRef.current;
    remember(rgbToHex(hsvToRgb(current.h, current.s, current.v)));
  };

  const onStopKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>, id: string): void => {
    const currentStops = stopsRef.current;
    const stop = currentStops.find((candidate) => candidate.id === id);
    if (!stop) {
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      if (currentStops.length <= 2) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      removeStop(id);
      return;
    }
    const step = event.shiftKey ? 5 : 1;
    let next: number | null = null;
    switch (event.key) {
      case "ArrowUp":
      case "ArrowLeft":
        next = stop.position - step;
        break;
      case "ArrowDown":
      case "ArrowRight":
        next = stop.position + step;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = 100;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (activeStopIdRef.current !== id) {
      selectStop(id);
    }
    moveStop(id, next);
  };

  const onPanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
      return;
    }
    const target = event.target;
    const typing =
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement;
    if (!typing) {
      event.stopPropagation();
    }
  };

  const previousHex = rgbToHex(initialValueRef.current);
  const { cx, cy, ringMid, triangleRadius } = HUE_WHEEL_GEOMETRY;
  const hueAt = huePoint(hsv.h, cx, cy, ringMid);
  const triangle = hueTriangle(cx, cy, triangleRadius, hsv.h);
  const svAt = svToTrianglePoint(triangle, hsv.s, hsv.v);
  const rgb = currentRgb.map((channel) => Math.round(clamp(channel, 0, 1) * 255));
  const gradientActive = gradientEditable && mode !== "solid";
  const gradientMode: Exclude<PaintMode, "solid"> = mode === "radial" ? "radial" : "linear";
  const sortedStops = sortGradientStops(stops);
  const activeStop = sortedStops.find((stop) => stop.id === activeStopId) ?? sortedStops[0];
  const railBackground = gradientActive
    ? gradientCss(sortedStops, gradientMode, gradientAngle)
    : "none";
  const style: CSSProperties = position
    ? { left: position.left, top: position.top, visibility: "visible" }
    : { left: -9999, top: -9999, visibility: "hidden" };

  return createPortal(
    <div
      ref={panelRef}
      className="color-picker"
      role="dialog"
      aria-label={`Choose ${label.toLowerCase()}`}
      style={style}
      onKeyDown={onPanelKeyDown}
    >
      <header className="cp-head">
        <div className="cp-head-text">
          <h2 className="cp-title">
            <IconDroplet size={14} />
            <span>Colours</span>
          </h2>
          {label.trim().toLowerCase() !== "colour" && (
            <span className="cp-subtitle">{label}</span>
          )}
        </div>
        <div className="cp-compare">
          <span
            className="cp-chip cp-chip--current"
            style={{ backgroundColor: hex }}
            title={`Current colour ${hex}`}
            aria-label={`Current colour ${hex}`}
            role="img"
          />
          <button
            type="button"
            className="cp-chip cp-chip--previous"
            style={{ backgroundColor: previousHex }}
            title={`Restore previous colour ${previousHex}`}
            aria-label={`Restore previous colour ${previousHex}`}
            onClick={restorePrevious}
          />
        </div>
        <button
          type="button"
          className="icon-btn icon-btn--sm cp-close"
          aria-label="Close colour picker"
          title="Close"
          onClick={() => onCloseRef.current()}
        >
          <IconX size={14} />
        </button>
      </header>

      {gradientEditable && (
        <div className="cp-mode-bar">
          <div
            className="segmented segmented--block cp-mode-tabs"
            role="group"
            aria-label="Colour mode"
          >
            {PAINT_MODES.map((option) => {
              const active = mode === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  className={clsx("segmented-item", active && "is-active")}
                  aria-pressed={active}
                  onClick={() => changeMode(option.value)}
                >
                  <span className="segmented-icon" aria-hidden="true">
                    <PaintModeIcon mode={option.value} />
                  </span>
                  <span className="segmented-text">{option.label}</span>
                </button>
              );
            })}
          </div>
          {gradientActive && (
            <div
              className="cp-rotate-btn"
              style={{ "--cp-dial-angle": `${gradientAngle}deg` } as CSSProperties}
              role="slider"
              tabIndex={mode === "radial" ? -1 : 0}
              aria-label="Gradient angle"
              aria-valuemin={0}
              aria-valuemax={359}
              aria-valuenow={gradientAngle}
              aria-valuetext={`${gradientAngle} degrees`}
              aria-disabled={mode === "radial" || undefined}
              title={
                mode === "radial"
                  ? "Angle applies to Linear gradients"
                  : `Drag up or down to rotate (${gradientAngle}°)`
              }
              onPointerDown={onDialPointerDown}
              onPointerMove={onDialPointerMove}
              onPointerUp={endDialDrag}
              onPointerCancel={endDialDrag}
              onLostPointerCapture={() => {
                angleDragRef.current = null;
              }}
              onKeyDown={onDialKeyDown}
            >
              <span className="cp-rotate-dial" aria-hidden="true">
                <span className="cp-dial-needle" />
              </span>
              <span className="cp-rotate-value">{gradientAngle}°</span>
            </div>
          )}
        </div>
      )}

      <div className={clsx("cp-stage", gradientActive && "cp-stage--gradient")}>
        {gradientActive && (
          <div
            ref={railRef}
            className="cp-gradient-rail"
            role="group"
            aria-label="Gradient stops"
            onPointerDown={onRailPointerDown}
            onPointerMove={onRailPointerMove}
            onPointerUp={endGradientDrag}
            onPointerCancel={endGradientDrag}
            onLostPointerCapture={() => {
              gradientDragRef.current = null;
            }}
          >
            <div
              className="cp-gradient-strip"
              style={{ background: railBackground }}
              aria-hidden="true"
            />
            {sortedStops.map((stop, index) => {
              const active = stop.id === activeStop?.id;
              const percent = Math.round(clamp(stop.position, 0, 100));
              return (
                <div
                  key={stop.id}
                  data-stop-id={stop.id}
                  className={clsx("cp-stop-handle", active && "is-active")}
                  style={{ top: `${clamp(stop.position, 0, 100)}%`, backgroundColor: stop.color }}
                  role="slider"
                  tabIndex={0}
                  aria-label={`Gradient stop ${index + 1} of ${sortedStops.length}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent}
                  aria-valuetext={`${percent}% · ${stop.color}`}
                  title={`${percent}% · ${stop.color}`}
                  onKeyDown={(event) => onStopKeyDown(event, stop.id)}
                />
              );
            })}
          </div>
        )}
        <div
          ref={wheelRef}
          className="cp-wheel"
          onPointerDown={onWheelPointerDown}
          onPointerMove={onWheelPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={() => {
            dragRef.current = null;
          }}
        >
          <div className="cp-ring" aria-hidden="true" />
          <canvas ref={canvasRef} className="cp-triangle" aria-hidden="true" />
          <div
            ref={hueHandleRef}
            className="cp-handle cp-hue-handle"
            style={{ left: hueAt.x, top: hueAt.y, backgroundColor: `hsl(${hsv.h} 100% 50%)` }}
            role="slider"
            tabIndex={0}
            aria-label="Hue"
            aria-valuemin={0}
            aria-valuemax={359}
            aria-valuenow={Math.round(hsv.h) % 360}
            aria-valuetext={`${Math.round(hsv.h) % 360} degrees`}
            onKeyDown={onHueKeyDown}
          />
          <div
            ref={svHandleRef}
            className="cp-handle cp-sv-handle"
            style={{ left: svAt.x, top: svAt.y }}
            role="slider"
            tabIndex={0}
            aria-label="Saturation and brightness"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(hsv.v * 100)}
            aria-valuetext={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`}
            onKeyDown={onSvKeyDown}
          />
        </div>
      </div>

      <div className="cp-readout">
        <label className="cp-hex-label" htmlFor={hexId}>
          Hex
        </label>
        <input
          id={hexId}
          className="text-input cp-hex-input"
          type="text"
          value={draft}
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          aria-label={`${label} hex value`}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={() => {
            if (skipHexBlurRef.current) {
              skipHexBlurRef.current = false;
              setDraft(hex);
              return;
            }
            commitHex();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commitHex();
              event.currentTarget.select();
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              skipHexBlurRef.current = true;
              setDraft(hex);
              event.currentTarget.blur();
            }
          }}
        />
        <div className="cp-values" aria-hidden="true">
          <span>
            RGB {rgb[0]} {rgb[1]} {rgb[2]}
          </span>
          <span>
            H {Math.round(hsv.h) % 360}° · S {Math.round(hsv.s * 100)}% · V{" "}
            {Math.round(hsv.v * 100)}%
          </span>
        </div>
      </div>

      {gradientActive && (
        <section className="cp-section" aria-label="Gradient presets">
          <div className="cp-section-head">
            <span className="cp-section-title">Gradient presets</span>
            <button
              type="button"
              className="cp-clear"
              aria-label="Remove selected gradient stop"
              disabled={sortedStops.length <= 2}
              onClick={() => removeStop()}
            >
              <IconMinus size={11} />
              <span>Remove stop</span>
            </button>
          </div>
          <div className="cp-preset-row" role="group" aria-label="Gradient presets">
            {GRADIENT_PRESETS.map((preset) => {
              const active = gradientMatchesPreset(sortedStops, preset);
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={clsx("cp-preset", active && "is-active")}
                  style={{
                    backgroundImage: gradientCss(preset.stops, gradientMode, gradientAngle),
                  }}
                  aria-label={`Use ${preset.name} gradient`}
                  aria-pressed={active}
                  title={`${preset.name} gradient`}
                  onClick={() => applyPreset(preset)}
                />
              );
            })}
          </div>
        </section>
      )}

      <section className="cp-section" aria-label="Recent colours">
        <div className="cp-section-head">
          <span className="cp-section-title">History</span>
          <button
            type="button"
            className="cp-clear"
            aria-label="Clear history"
            disabled={history.length === 0}
            onClick={() => {
              historyRef.current = [];
              setHistory([]);
              writeRecentColors([]);
            }}
          >
            <IconTrash size={11} />
            <span>Clear</span>
          </button>
        </div>
        <div className="cp-swatch-grid cp-history-grid" role="group" aria-label="Colour history">
          {history.length === 0 ? (
            <span className="cp-empty">Picked colours will appear here.</span>
          ) : (
            history.map((item) => (
              <button
                key={item}
                type="button"
                className={clsx("cp-swatch", normalizeHex(item) === hex && "is-active")}
                style={{ backgroundColor: item }}
                aria-label={`Use recent colour ${item}`}
                title={item}
                onClick={() => {
                  const parsed = hexToRgb(item);
                  if (parsed) {
                    applyRgb(parsed, true);
                  }
                }}
              />
            ))
          )}
        </div>
      </section>

      <section className="cp-section" aria-label="Studio palette">
        <div className="cp-section-head">
          <span className="cp-section-title">Studio palette</span>
        </div>
        <div className="cp-swatch-grid cp-palette-grid" role="group" aria-label="Studio palette">
          {PALETTE.map((item) => (
            <button
              key={item}
              type="button"
              className={clsx("cp-swatch", item === hex && "is-active")}
              style={{ backgroundColor: item }}
              aria-label={`Use palette colour ${item}`}
              title={item}
              onClick={() => {
                const parsed = hexToRgb(item);
                if (parsed) {
                  applyRgb(parsed, true);
                }
              }}
            />
          ))}
        </div>
      </section>
    </div>,
    document.body,
  );
}
