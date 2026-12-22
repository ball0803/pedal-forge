import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import clsx from "clsx";
import { useAppStore } from "@/state/store";
import { ipc } from "@/lib/ipc";
import { toErrorMessage } from "@/lib/format";
import {
  WRAP_ACTIVE_HINT,
  WRAP_DRAG_HINT,
  WRAP_EMPTY_META,
  WRAP_EXPORT_BASE,
  WRAP_EXPORT_BASE_BUSY,
  WRAP_EXPORT_BASE_HINT,
  WRAP_EXPORT_BASE_SAVED,
  WRAP_FIT_LABEL,
  WRAP_FIT_OPTIONS,
  WRAP_HINT,
  WRAP_IMPORT,
  WRAP_IMPORTING,
  WRAP_MISSING,
  WRAP_NET_FACES,
  WRAP_REMOVE,
  WRAP_REPLACE,
  WRAP_RESET_POSITION,
  WRAP_ROTATION_LABEL,
  WRAP_ROTATION_OPTIONS,
  WRAP_SCALE_LABEL,
  WRAP_SIDES_HINT,
  WRAP_SIDES_LABEL,
  WRAP_TITLE,
} from "@/lib/labels";
import type { EnclosureArt, EnclosureArtPatch } from "@/lib/types";
import {
  buildWrapNet,
  clampWrapOffset,
  clampWrapScale,
  placeWrapImage,
  type WrapNet,
} from "@/lib/wrapNet";
import { Button, SelectField, SliderField, Switch } from "./ui";
import { IconFile, IconImage, IconReset, IconTrash, IconWarning } from "./icons";

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  startOffsetX: number;
  startOffsetY: number;
  /** Net millimetres per CSS pixel, recomputed from the SVG's rendered box. */
  mmPerPx: number;
}

const NET_PAD_FRACTION = 0.04;

function viewPad(net: WrapNet): number {
  return Math.max(net.netW, net.netH) * NET_PAD_FRACTION;
}

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Wrap dock: shows the unfolded enclosure box net with the artwork positioned
 * inside its dashed outline. Users drag the image across the net to choose
 * what wraps where, and can export a dot-grid base image of the net sized to
 * the current enclosure preset.
 */
export function WrapPanel() {
  const enclosure = useAppStore((s) => s.project?.enclosure ?? null);
  const art = enclosure?.art ?? null;
  const w = enclosure?.w ?? 60.5;
  const d = enclosure?.d ?? 112;
  const h = enclosure?.h ?? 31;
  const net = useMemo(() => buildWrapNet(w, d, h), [w, d, h]);
  const pad = useMemo(() => viewPad(net), [net]);

  const [thumb, setThumb] = useState<string | null>(null);
  const [thumbError, setThumbError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<DragState | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const rawClipId = useId();
  const clipId = `wrap-net-clip-${rawClipId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const artFile = art?.file ?? null;
  const hasArt = artFile !== null;
  useEffect(() => {
    let cancelled = false;
    setThumb(null);
    setThumbError(false);
    if (!artFile) {
      return;
    }
    ipc
      .artworkSrc(artFile)
      .then((src) => {
        if (!cancelled) {
          setThumb(src);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setThumbError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [artFile]);

  const placement = useMemo(() => {
    if (!art) {
      return null;
    }
    return placeWrapImage(
      net,
      art,
      art.fit,
      art.rotation,
      art.offset_x ?? 0,
      art.offset_y ?? 0,
      art.scale ?? 1,
    );
  }, [net, art]);

  // Scroll over the net resizes the image, like zooming a UV tool.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !hasArt) {
      return;
    }
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const delta = event.deltaMode === 1 ? event.deltaY * 32 : event.deltaY;
      const factor = Math.exp(-delta * 0.0015);
      void useAppStore.getState().applyLatest(
        (project) => {
          const current = project.enclosure.art;
          if (!current) {
            return null;
          }
          const from = current.scale ?? 1;
          const next = clampWrapScale(Math.round(from * factor * 1000) / 1000);
          if (Math.abs(next - from) < 0.0005) {
            return null;
          }
          return { type: "updateEnclosureArt", patch: { scale: next } };
        },
        { coalesce: "wrap-scale" },
      );
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      svg.removeEventListener("wheel", onWheel);
    };
  }, [hasArt]);

  const onImport = async (): Promise<void> => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const imported = await ipc.importArtwork();
      if (!imported) {
        return;
      }
      const current = useAppStore.getState().project?.enclosure.art ?? null;
      const next: EnclosureArt = current
        ? {
            ...imported,
            fit: current.fit,
            rotation: current.rotation,
            wrap_sides: current.wrap_sides,
            offset_x: current.offset_x,
            offset_y: current.offset_y,
            scale: current.scale,
          }
        : imported;
      await useAppStore.getState().dispatch({ type: "setEnclosureArt", art: next });
    } catch (error) {
      useAppStore.getState().setStatus("error", toErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const onExportBase = async (): Promise<void> => {
    if (exporting) {
      return;
    }
    const project = useAppStore.getState().project;
    if (!project) {
      return;
    }
    setExporting(true);
    try {
      const saved = await ipc.exportWrapTemplate(project);
      if (saved) {
        useAppStore.getState().setStatus("success", WRAP_EXPORT_BASE_SAVED);
      }
    } catch (error) {
      useAppStore.getState().setStatus("error", toErrorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  const update = (patch: EnclosureArtPatch): void => {
    void useAppStore.getState().dispatch({ type: "updateEnclosureArt", patch });
  };

  const resetImage = (): void => {
    update({ offset_x: 0, offset_y: 0, scale: 1 });
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (!art || event.button !== 0) {
      return;
    }
    const svg = event.currentTarget;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    const viewW = net.netW + pad * 2;
    const viewH = net.netH + pad * 2;
    const scale = Math.min(rect.width / viewW, rect.height / viewH);
    if (scale <= 0) {
      return;
    }
    event.preventDefault();
    svg.setPointerCapture?.(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startOffsetX: art.offset_x ?? 0,
      startOffsetY: art.offset_y ?? 0,
      mmPerPx: 1 / scale,
    };
    setDragging(true);
    useAppStore.getState().beginGesture();
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    const dx = (event.clientX - drag.startX) * drag.mmPerPx;
    const dy = (event.clientY - drag.startY) * drag.mmPerPx;
    const offsetX = clampWrapOffset(roundTenth(drag.startOffsetX + dx));
    const offsetY = clampWrapOffset(roundTenth(drag.startOffsetY + dy));
    void useAppStore.getState().gestureAction({
      type: "updateEnclosureArt",
      patch: { offset_x: offsetX, offset_y: offsetY },
    });
  };

  const endDrag = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (dragRef.current?.pointerId !== event.pointerId) {
      return;
    }
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
    void useAppStore.getState().endGesture();
  };

  const offsetX = art?.offset_x ?? 0;
  const offsetY = art?.offset_y ?? 0;
  const scale = art?.scale ?? 1;
  const imageDirty = offsetX !== 0 || offsetY !== 0 || Math.abs(scale - 1) > 1e-4;
  const labelSize = (face: { w: number; h: number }): number =>
    Math.min(5.2, Math.min(face.w, face.h) * 0.28);

  return (
    <section className="dock wrap-card" aria-label={WRAP_TITLE}>
      <header className="dock-head">
        <h2 className="dock-title">
          <span className="dock-title-icon">
            <IconImage size={13} />
          </span>
          {WRAP_TITLE}
        </h2>
        <span className="dock-head-meta">
          {art ? `${art.width} × ${art.height} px` : WRAP_EMPTY_META}
        </span>
      </header>
      <div className="wrap-scroll">
        <div
          className={clsx("wrap-net", dragging && "is-dragging", !art && "is-empty")}
          data-wrap-net
        >
          <svg
            ref={svgRef}
            className="wrap-net-svg"
            viewBox={`${-pad} ${-pad} ${net.netW + pad * 2} ${net.netH + pad * 2}`}
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label="Unfolded enclosure box net"
            data-wrap-role={art ? "editor" : "template"}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <defs>
              <clipPath id={clipId}>
                <path d={net.outlinePath} />
              </clipPath>
            </defs>
            {thumb && placement && (
              <>
                <image
                  href={thumb}
                  x={0}
                  y={0}
                  width={placement.showW}
                  height={placement.showH}
                  transform={placement.transform}
                  preserveAspectRatio="none"
                  className="wrap-net-image-ghost"
                />
                <g clipPath={`url(#${clipId})`}>
                  <image
                    href={thumb}
                    x={0}
                    y={0}
                    width={placement.showW}
                    height={placement.showH}
                    transform={placement.transform}
                    preserveAspectRatio="none"
                    className="wrap-net-image"
                  />
                </g>
              </>
            )}
            {art && !art.wrap_sides && (
              <path className="wrap-net-skip" d={net.flapsPath} fill="rgba(8, 10, 14, 0.62)" />
            )}
            <path
              className="wrap-net-folds"
              d={net.foldsPath}
              fill="none"
              stroke="rgba(160, 176, 204, 0.55)"
              strokeWidth={0.35}
              strokeDasharray="1.2 1.2"
            />
            <path
              className="wrap-net-outline"
              d={net.outlinePath}
              fill="none"
              stroke="rgba(222, 230, 246, 0.95)"
              strokeWidth={0.55}
              strokeDasharray="2.4 1.8"
              strokeLinejoin="round"
            />
            {!art && (
              <g className="wrap-net-labels" aria-hidden="true">
                {net.faces.map((face) => (
                  <text
                    key={face.key}
                    x={face.x + face.w / 2}
                    y={face.y + face.h / 2}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={labelSize(face)}
                  >
                    {WRAP_NET_FACES[face.key]}
                  </text>
                ))}
              </g>
            )}
          </svg>
          {art && (
            <span className="wrap-net-hint" aria-hidden="true">
              {WRAP_DRAG_HINT}
            </span>
          )}
          {art && !thumb && !thumbError && (
            <span className="wrap-net-message">Loading…</span>
          )}
          {art && thumbError && (
            <span className="wrap-net-message wrap-net-message--error">
              <IconWarning size={15} />
              {WRAP_MISSING}
            </span>
          )}
        </div>

        {!art ? (
          <div className="wrap-empty">
            <div className="wrap-actions wrap-actions--empty">
              <Button
                variant="primary"
                size="sm"
                icon={<IconImage size={14} />}
                disabled={busy}
                onClick={() => {
                  void onImport();
                }}
              >
                {busy ? WRAP_IMPORTING : WRAP_IMPORT}
              </Button>
              <Button
                variant="default"
                size="sm"
                icon={<IconFile size={14} />}
                disabled={exporting}
                title={WRAP_EXPORT_BASE_HINT}
                onClick={() => {
                  void onExportBase();
                }}
              >
                {exporting ? WRAP_EXPORT_BASE_BUSY : WRAP_EXPORT_BASE}
              </Button>
            </div>
            <p className="wrap-hint">{WRAP_HINT}</p>
          </div>
        ) : (
          <>
            <div className="wrap-file">
              <span className="wrap-file-name" title={art.name}>
                {art.name}
              </span>
              <span className="wrap-file-dims">
                {art.width} × {art.height} px
              </span>
            </div>
            <div className="wrap-actions">
              <Button
                variant="default"
                size="sm"
                icon={<IconImage size={14} />}
                disabled={busy}
                onClick={() => {
                  void onImport();
                }}
              >
                {busy ? WRAP_IMPORTING : WRAP_REPLACE}
              </Button>
              <Button
                variant="default"
                size="sm"
                icon={<IconFile size={14} />}
                disabled={exporting}
                title={WRAP_EXPORT_BASE_HINT}
                onClick={() => {
                  void onExportBase();
                }}
              >
                {exporting ? WRAP_EXPORT_BASE_BUSY : WRAP_EXPORT_BASE}
              </Button>
              <Button
                variant="danger"
                size="sm"
                icon={<IconTrash size={14} />}
                onClick={() => {
                  void useAppStore.getState().dispatch({ type: "clearEnclosureArt" });
                }}
              >
                {WRAP_REMOVE}
              </Button>
            </div>
            <div className="wrap-fields">
              <SelectField
                label={WRAP_FIT_LABEL}
                value={art.fit}
                options={WRAP_FIT_OPTIONS}
                onChange={(fit) => update({ fit })}
              />
              <SelectField
                label={WRAP_ROTATION_LABEL}
                value={art.rotation}
                options={WRAP_ROTATION_OPTIONS}
                onChange={(rotation) => update({ rotation })}
              />
              <Switch
                label={WRAP_SIDES_LABEL}
                checked={art.wrap_sides}
                onChange={(wrap_sides) => update({ wrap_sides })}
                title={WRAP_SIDES_HINT}
              />
              <SliderField
                label={WRAP_SCALE_LABEL}
                value={Math.round(scale * 100)}
                min={5}
                max={800}
                step={1}
                unit="%"
                decimals={0}
                onGestureStart={() => useAppStore.getState().beginGesture()}
                onGestureChange={(next) => {
                  void useAppStore.getState().gestureAction({
                    type: "updateEnclosureArt",
                    patch: { scale: next / 100 },
                  });
                }}
                onGestureEnd={() => {
                  void useAppStore.getState().endGesture();
                }}
                onCommit={(next) => update({ scale: next / 100 })}
              />
              <Button
                variant="default"
                size="sm"
                icon={<IconReset size={13} />}
                disabled={!imageDirty}
                onClick={resetImage}
              >
                {WRAP_RESET_POSITION}
              </Button>
            </div>
            <p className="wrap-hint">{WRAP_ACTIVE_HINT}</p>
          </>
        )}
      </div>
    </section>
  );
}
