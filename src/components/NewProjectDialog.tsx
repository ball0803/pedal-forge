import { useEffect, useRef, useState } from "react";
import { useAppStore } from "@/state/store";
import { ipc } from "@/lib/ipc";
import { DEFAULT_ORBIT, rgbCss, shortPresetName } from "@/lib/format";
import { labelTextAlign, labelTypographyStyle } from "@/lib/labelStyle";
import {
  assetOverlayTransform,
  labelOverlayTransform,
  labelTransformOrigin,
} from "@/lib/labelTransform";
import {
  NEW_PROJECT_BLANK_DESCRIPTION,
  NEW_PROJECT_BLANK_NAME,
  NEW_PROJECT_CANCEL,
  NEW_PROJECT_LOADING,
  NEW_PROJECT_NOTE,
  NEW_PROJECT_PREVIEW_FAILED,
  NEW_PROJECT_PREVIEW_LOADING,
  NEW_PROJECT_SUBTITLE,
  NEW_PROJECT_TITLE,
} from "@/lib/labels";
import type { PedalTemplate, PreviewFrame, Project } from "@/lib/types";
import { Button, Modal } from "./ui";
import { IconFile, IconSpinner, IconX } from "./icons";

/** Slightly larger than the card's CSS width so previews stay crisp on HiDPI. */
const TEMPLATE_PREVIEW_WIDTH = 320;
const TEMPLATE_PREVIEW_HEIGHT = Math.round((TEMPLATE_PREVIEW_WIDTH * 750) / 1024);

/** Rendered stills are cached across dialog opens; templates are immutable. */
const previewCache = new Map<string, PreviewFrame>();
const previewPending = new Map<string, Promise<PreviewFrame>>();

/** Clears the cached template thumbnails (used by tests and template reloads). */
export function clearTemplatePreviewCache(): void {
  previewCache.clear();
  previewPending.clear();
}

/** Top-wall jacks disappear behind the enclosure in the usual 3/4 view; a
 * slightly steeper camera keeps them readable as gold lugs on the top edge. */
function isTopJackProject(project: Project): boolean {
  const hd = project.enclosure.d / 2;
  const jacks = project.parts.filter((part) => part.kind === "Jack");
  return jacks.length >= 2 && jacks.every((part) => part.z <= -hd + 0.01);
}

function loadTemplatePreview(template: PedalTemplate): Promise<PreviewFrame> {
  const cached = previewCache.get(template.id);
  if (cached) {
    return Promise.resolve(cached);
  }
  const pending = previewPending.get(template.id);
  if (pending) {
    return pending;
  }
  const task = ipc
    .renderPreview({
      project: template.project,
      view3d: true,
      width: TEMPLATE_PREVIEW_WIDTH,
      height: TEMPLATE_PREVIEW_HEIGHT,
      yaw: DEFAULT_ORBIT.yaw,
      pitch: isTopJackProject(template.project) ? 84 : DEFAULT_ORBIT.pitch,
      orthographic: true,
    })
    .then((frame) => {
      previewCache.set(template.id, frame);
      previewPending.delete(template.id);
      return frame;
    })
    .catch((error: unknown) => {
      previewPending.delete(template.id);
      throw error;
    });
  previewPending.set(template.id, task);
  return task;
}

function templateSummary(project: Project): string {
  const knobs = project.parts.filter((part) => part.kind === "Knob").length;
  const sliders = project.parts.filter((part) => part.kind === "Slider").length;
  const footswitches = project.parts.filter((part) => part.kind === "Footswitch").length;
  const controls = [
    knobs > 0 ? `${knobs} ${knobs === 1 ? "knob" : "knobs"}` : "",
    sliders > 0 ? `${sliders} ${sliders === 1 ? "slider" : "sliders"}` : "",
    footswitches > 1 ? `${footswitches} footswitches` : "",
  ].filter(Boolean);
  const enclosure = shortPresetName(project.enclosure.preset);
  return controls.length > 0 ? `${enclosure} · ${controls.join(" · ")}` : enclosure;
}

/**
 * Non-interactive still frame of a template project: the same 3D preview the
 * main stage renders, with the label and asset overlays laid on top.
 */
function TemplatePreview({ template }: { template: PedalTemplate }) {
  const [frame, setFrame] = useState<PreviewFrame | null>(
    () => previewCache.get(template.id) ?? null,
  );
  const [failed, setFailed] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const cached = previewCache.get(template.id);
    if (cached) {
      setFrame(cached);
      setFailed(false);
      return;
    }
    let cancelled = false;
    setFailed(false);
    loadTemplatePreview(template)
      .then((next) => {
        if (!cancelled) {
          setFrame(next);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [template]);

  useEffect(() => {
    const element = frameRef.current;
    if (!element) {
      return;
    }
    const measure = (): void => {
      const rect = element.getBoundingClientRect();
      setSize({ width: rect.width, height: rect.height });
    };
    measure();
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !frame) {
      return;
    }
    const context = canvas.getContext("2d");
    if (!context) {
      return;
    }
    if (canvas.width !== frame.meta.width) {
      canvas.width = frame.meta.width;
    }
    if (canvas.height !== frame.meta.height) {
      canvas.height = frame.meta.height;
    }
    try {
      const image = new ImageData(frame.pixels, frame.meta.width, frame.meta.height);
      context.putImageData(image, 0, 0);
    } catch {
      // jsdom and unusual canvas backends cannot draw pixels; labels still show.
    }
  }, [frame]);

  const project = template.project;
  const camera = frame?.meta.camera ?? null;
  const labelsById = new Map(project.labels.map((label) => [label.id, label]));
  const visibleLabels = frame ? frame.meta.labels.filter((label) => label.visible) : [];
  const visibleAssets = frame
    ? (frame.meta.assets ?? []).filter((asset) => asset.visible && asset.data_url)
    : [];

  return (
    <span className="template-card-frame" ref={frameRef} aria-hidden="true">
      {frame ? (
        <>
          <canvas ref={canvasRef} className="template-card-canvas" />
          {(visibleLabels.length > 0 || visibleAssets.length > 0) && (
            <span className="template-card-overlay">
              {visibleAssets.map((asset) => (
                <img
                  key={`asset-${asset.id}`}
                  className="template-card-asset"
                  src={asset.data_url}
                  alt=""
                  draggable={false}
                  style={{
                    left: `${asset.u * 100}%`,
                    top: `${asset.v * 100}%`,
                    width: `${asset.w_rel * size.width}px`,
                    height: `${asset.h_rel * size.width}px`,
                    transform: assetOverlayTransform(
                      asset,
                      camera,
                      project.enclosure,
                      size.width,
                      size.height,
                    ),
                    transformOrigin: "center",
                  }}
                />
              ))}
              {visibleLabels.map((label) => {
                const source = labelsById.get(label.id);
                const typo = source ?? label;
                const align = labelTextAlign(typo);
                return (
                  <span
                    key={label.id}
                    className="template-card-label"
                    style={{
                      left: `${label.u * 100}%`,
                      top: `${label.v * 100}%`,
                      fontSize: `${label.font_rel * size.width}px`,
                      color: rgbCss(label.color),
                      ...labelTypographyStyle(typo),
                      transform: labelOverlayTransform(
                        label,
                        camera,
                        project.enclosure,
                        size.width,
                        size.height,
                        align,
                      ),
                      transformOrigin: labelTransformOrigin(align),
                    }}
                  >
                    {label.text}
                  </span>
                );
              })}
            </span>
          )}
        </>
      ) : (
        <span className="template-card-placeholder">
          {failed ? (
            NEW_PROJECT_PREVIEW_FAILED
          ) : (
            <>
              <IconSpinner size={15} />
              {NEW_PROJECT_PREVIEW_LOADING}
            </>
          )}
        </span>
      )}
    </span>
  );
}

export function NewProjectDialog() {
  const closeDialog = useAppStore((s) => s.closeDialog);
  const templates = useAppStore((s) => s.templates);
  const defaultProject = useAppStore((s) => s.defaultProject);
  const newProject = useAppStore((s) => s.newProject);

  const fallback: PedalTemplate | null = defaultProject
    ? {
        id: "blank",
        name: NEW_PROJECT_BLANK_NAME,
        description: NEW_PROJECT_BLANK_DESCRIPTION,
        project: defaultProject,
      }
    : null;
  const list = templates.length > 0 ? templates : fallback ? [fallback] : [];

  return (
    <Modal
      title={NEW_PROJECT_TITLE}
      subtitle={NEW_PROJECT_SUBTITLE}
      icon={<IconFile size={18} />}
      size="xl"
      dismissible
      onClose={closeDialog}
      footer={
        <div className="template-footer">
          <span className="template-picker-note">{NEW_PROJECT_NOTE}</span>
          <Button variant="ghost" icon={<IconX size={15} />} onClick={closeDialog}>
            {NEW_PROJECT_CANCEL}
          </Button>
        </div>
      }
    >
      <div className="template-picker">
        {list.length === 0 ? (
          <div className="template-picker-loading">{NEW_PROJECT_LOADING}</div>
        ) : (
          <div className="template-grid">
            {list.map((template) => (
              <button
                key={template.id}
                type="button"
                className="template-card"
                onClick={() => newProject(template)}
                title={`Start from ${template.name}`}
              >
                <TemplatePreview template={template} />
                <span className="template-card-text">
                  <span className="template-card-title">{template.name}</span>
                  <span className="template-card-meta">{templateSummary(template.project)}</span>
                  <span className="template-card-desc">{template.description}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
