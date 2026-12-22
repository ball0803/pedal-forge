import clsx from "clsx";
import { useAppStore } from "@/state/store";
import {
  BLENDER_MISSING,
  BLENDER_READY,
  OPEN_EXPORT_FOLDER,
  STATUS_BAKE_FALLBACK,
  STATUS_PREVIEW_PREFIX,
} from "@/lib/labels";
import { statusHintsFor } from "@/lib/hints";
import { IconBox, IconFolder, IconLabel, IconLight, IconSpinner } from "./icons";

export function StatusBar() {
  const selection = useAppStore((s) => s.selection);
  const viewMode = useAppStore((s) => s.viewMode);
  const status = useAppStore((s) => s.status);
  const bake = useAppStore((s) => s.bake);
  const previewMs = useAppStore((s) => s.previewMs);
  const project = useAppStore((s) => s.project);
  const blender = useAppStore((s) => s.blender);
  const canUndo = useAppStore((s) => s.canUndo);
  const canRedo = useAppStore((s) => s.canRedo);
  const partClipboard = useAppStore((s) => s.partClipboard);
  const hints = statusHintsFor({
    selection,
    viewMode,
    project,
    canPaste: (partClipboard?.length ?? 0) > 0,
    canUndo,
    canRedo,
  });

  const partCount = project?.parts.length ?? 0;
  const labelCount = project?.labels.length ?? 0;
  const lightCount = project?.lights?.length ?? 0;
  const latestLog = bake.log.length > 0 ? bake.log[bake.log.length - 1] : null;

  const done = bake.done;
  const outDir = done && done.ok && !done.cancelled ? done.out_dir : null;

  const blenderTitle = blender.found
    ? (blender.path ?? BLENDER_READY)
    : (blender.error ?? "Blender 4.5+ was not found");

  return (
    <footer className="statusbar">
      <div className="statusbar-left">
        <div className="statusbar-hints" role="note" aria-label="Contextual shortcuts">
          {hints.map((hint, index) => (
            <span
              className={clsx(
                "status-hint",
                hint.optional && "status-hint--optional",
              )}
              key={`${hint.label}-${hint.keys.join("+")}-${index}`}
              title={hint.title ?? `${hint.keys.join("+")} — ${hint.label}`}
            >
              <span className="status-hint-keys">
                {hint.keys.map((key) => (
                  <kbd className="hint-key" key={key}>
                    {key}
                  </kbd>
                ))}
              </span>
              <span className="status-hint-label">{hint.label}</span>
            </span>
          ))}
        </div>
      </div>

      <div className="statusbar-center" role="status" aria-live="polite">
        {bake.running ? (
          <span className="statusbar-bake">
            <IconSpinner size={12} />
            <span className="statusbar-ellipsis" title={latestLog ?? STATUS_BAKE_FALLBACK}>
              {latestLog ?? STATUS_BAKE_FALLBACK}
            </span>
          </span>
        ) : (
          <span
            className={clsx("statusbar-message", `statusbar-message--${status.kind}`)}
            title={status.message}
          >
            <span className="status-dot" aria-hidden="true" />
            <span className="statusbar-ellipsis">{status.message || "\u00a0"}</span>
          </span>
        )}
      </div>

      <div className="statusbar-right">
        {previewMs !== null && viewMode !== "fast" && (
          <span
            className="statusbar-meta"
            title="Rasterizer time for the last preview frame"
          >
            {STATUS_PREVIEW_PREFIX} {Math.round(previewMs)} ms
          </span>
        )}
        <span
          className="statusbar-meta statusbar-counts"
          title="Parts, labels and scene lights in this project"
        >
          <span className="statusbar-count">
            <IconBox size={12} />
            {partCount} {partCount === 1 ? "part" : "parts"}
          </span>
          <span className="statusbar-sep" aria-hidden="true">
            ·
          </span>
          <span className="statusbar-count">
            <IconLabel size={12} />
            {labelCount} {labelCount === 1 ? "label" : "labels"}
          </span>
          {lightCount > 0 && (
            <>
              <span className="statusbar-sep" aria-hidden="true">
                ·
              </span>
              <span className="statusbar-count">
                <IconLight size={12} />
                {lightCount} {lightCount === 1 ? "light" : "lights"}
              </span>
            </>
          )}
        </span>
        <span
          className={clsx(
            "statusbar-blender",
            blender.found ? "is-ready" : "is-missing",
          )}
          title={blenderTitle}
        >
          <span
            className={clsx(
              "status-dot",
              blender.found ? "status-dot--success" : "status-dot--warn",
            )}
            aria-hidden="true"
          />
          {blender.found ? BLENDER_READY : BLENDER_MISSING}
        </span>
        {outDir && (
          <button
            type="button"
            className="statusbar-folder"
            title={`Open ${outDir}`}
            onClick={() => {
              void useAppStore.getState().openFolder(outDir);
            }}
          >
            <IconFolder size={12} />
            {OPEN_EXPORT_FOLDER}
          </button>
        )}
      </div>
    </footer>
  );
}
