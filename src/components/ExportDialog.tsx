import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { ipc, slugify } from "@/lib/ipc";
import { useAppStore } from "@/state/store";
import { commandHint } from "@/lib/commands";
import {
  DEFAULT_ORBIT,
  ORBIT_PITCH_MAX,
  ORBIT_PITCH_MIN,
  formatBytes,
  formatElapsed,
  formatEstimate,
  joinPath,
  splitFilePath,
  toErrorMessage,
} from "@/lib/format";
import { estimateExportSeconds } from "@/lib/exportEstimate";
import {
  EXPORT_BACKGROUND_HIDDEN_NOTE,
  EXPORT_BACKGROUND_LABEL,
  EXPORT_BACKGROUND_NOTE,
  EXPORT_BLENDER_HINT,
  EXPORT_CANCEL,
  EXPORT_CANCELLED_TITLE,
  EXPORT_CANCELLING,
  EXPORT_CHECKING,
  EXPORT_CLOSE,
  EXPORT_COMPLETE_TITLE,
  EXPORT_COPIED,
  EXPORT_COPY_LOG,
  EXPORT_ELAPSED_LABEL,
  EXPORT_ESTIMATE_HINT,
  EXPORT_ESTIMATE_LABEL,
  EXPORT_EMPTY_LOG,
  EXPORT_FAILED_TITLE,
  EXPORT_FILES_SUMMARY,
  EXPORT_FOLDER_CHOOSE,
  EXPORT_FOLDER_CHOOSE_HINT,
  EXPORT_FOLDER_DEFAULT,
  EXPORT_FOLDER_DEFAULT_HINT,
  EXPORT_FOLDER_LABEL,
  EXPORT_FOLDER_NOTE,
  EXPORT_INTRO,
  EXPORT_NO_FILES,
  EXPORT_OPEN_PREFERENCES,
  EXPORT_ORIENTATION_LABEL,
  EXPORT_ORIENTATION_NOTE,
  EXPORT_ORIENTATION_RESET,
  EXPORT_ORIENTATION_RESET_HINT,
  EXPORT_ORIENTATION_USE_VIEW,
  EXPORT_ORIENTATION_USE_VIEW_HINT,
  EXPORT_PITCH_LABEL,
  EXPORT_PROJECTION_LABEL,
  EXPORT_QUALITY_DRAFT,
  EXPORT_QUALITY_HIGH,
  EXPORT_QUALITY_LABEL,
  EXPORT_QUALITY_NOTE,
  EXPORT_QUALITY_STANDARD,
  EXPORT_SIZE_HEIGHT_LABEL,
  EXPORT_SIZE_LABEL,
  EXPORT_SIZE_NOTE,
  EXPORT_SIZE_PRESETS,
  EXPORT_SIZE_UNIT,
  EXPORT_SIZE_WIDTH_LABEL,
  EXPORT_YAW_LABEL,
  SETTINGS_PROJECTION_ORTHOGRAPHIC,
  SETTINGS_PROJECTION_PERSPECTIVE,
  EXPORT_RETRY,
  EXPORT_RUNNING_NOTE,
  EXPORT_START,
  EXPORT_STARTING,
  EXPORT_SUBTITLE,
  EXPORT_TITLE,
  EXPORT_WAITING,
  BLENDER_MISSING,
  BLENDER_READY,
  DESKTOP_ONLY_EXPORT,
  OPEN_EXPORT_FOLDER,
  OPEN_PREVIEW,
} from "@/lib/labels";
import {
  DEFAULT_RENDER_HEIGHT,
  DEFAULT_RENDER_PITCH,
  DEFAULT_RENDER_QUALITY,
  DEFAULT_RENDER_WIDTH,
  DEFAULT_RENDER_YAW,
  RENDER_SIZE_MAX,
  RENDER_SIZE_MIN,
  type BakeFile,
  type Preflight,
  type Projection,
  type RenderQuality,
  type Settings,
} from "@/lib/types";
import { Button, Modal, NumberField, Segmented, Switch } from "./ui";
import { ExportOrientationPreview } from "./ExportOrientationPreview";
import {
  IconArchive,
  IconCheck,
  IconCopy,
  IconEye,
  IconFile,
  IconFolder,
  IconImage,
  IconInfo,
  IconOrtho,
  IconPerspective,
  IconReset,
  IconSliders,
  IconSpark,
  IconSpinner,
  IconWarning,
  IconX,
} from "./icons";

function groupFiles(files: readonly BakeFile[]): {
  root: BakeFile[];
  dirs: { dir: string; files: BakeFile[] }[];
} {
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  const root: BakeFile[] = [];
  const directories = new Map<string, BakeFile[]>();
  for (const file of sorted) {
    const { dir } = splitFilePath(file.path);
    if (!dir) {
      root.push(file);
    } else {
      const list = directories.get(dir);
      if (list) {
        list.push(file);
      } else {
        directories.set(dir, [file]);
      }
    }
  }
  return {
    root,
    dirs: Array.from(directories.entries()).map(([dir, list]) => ({ dir, files: list })),
  };
}

function fileIcon(path: string): ReactNode {
  const lower = path.toLowerCase();
  if (
    lower.endsWith(".png") ||
    lower.endsWith(".jpg") ||
    lower.endsWith(".jpeg") ||
    lower.endsWith(".webp")
  ) {
    return <IconImage size={14} />;
  }
  if (lower.endsWith(".zip")) {
    return <IconArchive size={14} />;
  }
  return <IconFile size={14} />;
}

function ExportFileList({ files }: { files: BakeFile[] }) {
  const groups = useMemo(() => groupFiles(files), [files]);
  const totalBytes = useMemo(
    () => files.reduce((sum, file) => sum + file.bytes, 0),
    [files],
  );

  if (files.length === 0) {
    return <p className="export-files-empty">{EXPORT_NO_FILES}</p>;
  }

  return (
    <div className="export-files">
      <div className="export-files-head">
        <span className="field-label">{EXPORT_FILES_SUMMARY}</span>
        <span className="export-files-total">
          {files.length} {files.length === 1 ? "file" : "files"} · {formatBytes(totalBytes)}
        </span>
      </div>
      <div className="export-files-scroll" role="list" aria-label="Exported files">
        {groups.root.map((file) => (
          <div className="export-file" role="listitem" key={file.path}>
            <span className="export-file-icon">{fileIcon(file.path)}</span>
            <span className="export-file-name" title={file.path}>
              {splitFilePath(file.path).base}
            </span>
            <span className="export-file-size">{formatBytes(file.bytes)}</span>
          </div>
        ))}
        {groups.dirs.map((group) => (
          <div className="export-file-group" key={group.dir}>
            <div className="export-file export-file--dir" role="listitem">
              <span className="export-file-icon">
                <IconFolder size={14} />
              </span>
              <span className="export-file-name" title={`${group.dir}/`}>
                {group.dir}/
              </span>
              <span className="export-file-size">
                {group.files.length} {group.files.length === 1 ? "file" : "files"}
              </span>
            </div>
            {group.files.map((file) => (
              <div className="export-file export-file--child" role="listitem" key={file.path}>
                <span className="export-file-icon">{fileIcon(file.path)}</span>
                <span className="export-file-name" title={file.path}>
                  {splitFilePath(file.path).base}
                </span>
                <span className="export-file-size">{formatBytes(file.bytes)}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

const QUALITY_OPTIONS: readonly { value: RenderQuality; label: string }[] = [
  { value: "draft", label: EXPORT_QUALITY_DRAFT },
  { value: "standard", label: EXPORT_QUALITY_STANDARD },
  { value: "high", label: EXPORT_QUALITY_HIGH },
];

const SIZE_PRESET_OPTIONS = EXPORT_SIZE_PRESETS.map((preset) => ({
  value: preset.value,
  label: preset.label,
}));

export function ExportDialog() {
  const project = useAppStore((s) => s.project);
  const isDesktop = useAppStore((s) => s.isDesktop);
  const exportRoot = useAppStore((s) => s.exportRoot);
  const blender = useAppStore((s) => s.blender);
  const bake = useAppStore((s) => s.bake);
  const settings = useAppStore((s) => s.settings);
  const orbit = useAppStore((s) => s.orbit);
  const closeDialog = useAppStore((s) => s.closeDialog);

  const renderProjection: Projection = settings.render_projection ?? "orthographic";
  const renderYaw = settings.render_yaw ?? DEFAULT_RENDER_YAW;
  const renderPitch = settings.render_pitch ?? DEFAULT_RENDER_PITCH;
  const renderWidth = settings.render_width ?? DEFAULT_RENDER_WIDTH;
  const renderHeight = settings.render_height ?? DEFAULT_RENDER_HEIGHT;
  const renderQuality: RenderQuality = settings.render_quality ?? DEFAULT_RENDER_QUALITY;
  const renderBackground = settings.render_background ?? true;
  const backgroundVisible = project?.background?.visible !== false;
  const activeSizePreset =
    EXPORT_SIZE_PRESETS.find(
      (preset) => preset.width === renderWidth && preset.height === renderHeight,
    )?.value ?? "custom";

  const desiredSettingsRef = useRef<Settings>(settings);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const pendingSavesRef = useRef(0);

  const [preflight, setPreflight] = useState<Preflight | null>(null);
  const [checking, setChecking] = useState(isDesktop);
  const [preflightError, setPreflightError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const logRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  /* Keep the queued-save base in sync with settings changed elsewhere. */
  useEffect(() => {
    if (pendingSavesRef.current === 0) {
      desiredSettingsRef.current = settings;
    }
  }, [settings]);

  /* Serializes settings writes and merges each edit into the latest draft, so
     rapid option changes cannot overwrite one another. */
  const persistSettings = (patch: Partial<Settings>): void => {
    const next: Settings = { ...desiredSettingsRef.current, ...patch };
    desiredSettingsRef.current = next;
    pendingSavesRef.current += 1;
    saveChainRef.current = saveChainRef.current
      .catch(() => undefined)
      .then(() =>
        useAppStore
          .getState()
          .updateSettings(next, { closeDialog: false, silent: true }),
      )
      .finally(() => {
        pendingSavesRef.current = Math.max(0, pendingSavesRef.current - 1);
      });
  };

  const changeProjection = (next: Projection): void => {
    if (next === renderProjection) {
      return;
    }
    persistSettings({ render_projection: next });
  };
  const changeYaw = (next: number): void => persistSettings({ render_yaw: next });
  const changePitch = (next: number): void => persistSettings({ render_pitch: next });
  const resetOrientation = (): void =>
    persistSettings({
      render_yaw: DEFAULT_ORBIT.yaw,
      render_pitch: DEFAULT_ORBIT.pitch,
    });
  const usePreviewView = (): void =>
    persistSettings({ render_yaw: orbit.yaw, render_pitch: orbit.pitch });
  const changeWidth = (next: number): void =>
    persistSettings({ render_width: Math.round(next) });
  const changeHeight = (next: number): void =>
    persistSettings({ render_height: Math.round(next) });
  const changeSizePreset = (value: string): void => {
    const preset = EXPORT_SIZE_PRESETS.find((candidate) => candidate.value === value);
    if (preset) {
      persistSettings({ render_width: preset.width, render_height: preset.height });
    }
  };
  const changeQuality = (next: RenderQuality): void =>
    persistSettings({ render_quality: next });
  const changeBackground = (next: boolean): void =>
    persistSettings({ render_background: next });

  /* Refresh Blender discovery and the destination when the dialog opens. */
  useEffect(() => {
    if (!isDesktop) {
      return;
    }
    let alive = true;
    setChecking(true);
    ipc
      .preflight()
      .then((result) => {
        if (!alive) {
          return;
        }
        setPreflight(result);
        setPreflightError(null);
        setChecking(false);
        void useAppStore.getState().refreshBootstrap();
      })
      .catch((error: unknown) => {
        if (!alive) {
          return;
        }
        setPreflightError(toErrorMessage(error));
        setChecking(false);
      });
    return () => {
      alive = false;
    };
  }, [isDesktop]);

  /* One-second clock for the elapsed timer while a bake is running. */
  useEffect(() => {
    if (!bake.running) {
      return;
    }
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [bake.running, bake.startedAt]);

  /* Follow the newest log line. */
  useEffect(() => {
    const element = logRef.current;
    if (element) {
      element.scrollTop = element.scrollHeight;
    }
  }, [bake.log.length, bake.running]);

  useEffect(() => {
    setCopied(false);
    setCancelling(false);
  }, [bake.startedAt, bake.running]);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    },
    [],
  );

  if (!project) {
    return null;
  }

  const handleCopy = (): void => {
    const text =
      [bake.log.join("\n"), bake.done?.error ?? bake.error ?? ""]
        .filter((part) => part.length > 0)
        .join("\n\n") || EXPORT_EMPTY_LOG;
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      return;
    }
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true);
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => undefined);
  };

  const handleCancel = (): void => {
    if (cancelling) {
      return;
    }
    setCancelling(true);
    void useAppStore
      .getState()
      .cancelBake()
      .finally(() => setCancelling(false));
  };

  const retry = (): void => {
    const start = (): void => {
      void useAppStore.getState().startBake();
    };
    if (pendingSavesRef.current === 0) {
      start();
      return;
    }
    // Wait for the save chain so the bake reads the latest export options from settings.
    void saveChainRef
      .current.catch(() => undefined)
      .finally(start);
  };

  const modal = (children: ReactNode, footer?: ReactNode): ReactNode => (
    <Modal
      title={EXPORT_TITLE}
      subtitle={`${EXPORT_SUBTITLE} · ${project.name}`}
      icon={<IconSpark size={18} />}
      size="xl"
      dismissible
      onClose={closeDialog}
      footer={footer}
    >
      {children}
    </Modal>
  );

  if (!isDesktop) {
    return modal(
      <div className="export-layout">
        <p className="dialog-intro">{EXPORT_INTRO}</p>
        <div className="banner banner--info" role="note">
          <IconInfo size={16} />
          <div className="banner-text">
            <div className="banner-title">Desktop only</div>
            <div className="banner-detail selectable">{DESKTOP_ONLY_EXPORT} It is not available in the browser preview.</div>
          </div>
        </div>
      </div>,
      <Button variant="primary" icon={<IconX size={15} />} onClick={closeDialog}>
        {EXPORT_CLOSE}
      </Button>,
    );
  }

  const root = exportRoot || preflight?.export_root || "";
  const destination = root ? joinPath(root, slugify(project.name)) : "Resolving export folder…";
  const estimatedSeconds = estimateExportSeconds(project, settings);
  const chooseFolder = (): void => {
    if (bake.running) {
      return;
    }
    void ipc
      .chooseExportFolder(root || undefined)
      .then((selected) => {
        if (selected) {
          persistSettings({ export_dir: selected });
        }
      })
      .catch((error: unknown) => {
        useAppStore.getState().setStatus("error", toErrorMessage(error));
      });
  };
  const useDefaultFolder = (): void => persistSettings({ export_dir: null });
  const blenderInfo = preflight?.blender ?? blender;
  const blenderError =
    preflightError ?? preflight?.error ?? blenderInfo.error ?? EXPORT_BLENDER_HINT;
  const blockedReason = checking
    ? EXPORT_CHECKING
    : preflightError
      ? preflightError
      : preflight && !preflight.ok
        ? (preflight.error ?? blenderInfo.error ?? EXPORT_BLENDER_HINT)
        : !preflight
          ? "Blender has not been checked yet."
          : null;

  const done = bake.done;
  let stateBody: ReactNode = null;
  let footer: ReactNode;

  if (bake.running) {
    const log = bake.log.slice(-200);
    const latest = log.length > 0 ? log[log.length - 1] : null;
    const elapsed = bake.startedAt !== null ? Math.max(0, (now - bake.startedAt) / 1000) : 0;
    stateBody = (
      <div className="export-running">
        <div className="export-running-head">
          <IconSpinner size={16} />
          <span className="export-running-line" title={latest ?? EXPORT_STARTING}>
            {latest ?? EXPORT_STARTING}
          </span>
          <span className="export-elapsed" title={EXPORT_ELAPSED_LABEL}>
            {formatElapsed(elapsed)}
          </span>
        </div>
        <div className="export-log" ref={logRef} role="log" aria-label="Export log">
          {log.length === 0 ? (
            <div className="export-log-empty">{EXPORT_WAITING}</div>
          ) : (
            log.map((line, index) => (
              <div
                key={index}
                className={clsx("export-log-line", index === log.length - 1 && "is-latest")}
              >
                {line}
              </div>
            ))
          )}
        </div>
        <p className="export-note selectable">{EXPORT_RUNNING_NOTE}</p>
      </div>
    );
    footer = (
      <>
        <Button variant="ghost" icon={<IconX size={15} />} onClick={closeDialog}>
          {EXPORT_CLOSE}
        </Button>
        <Button
          variant="danger"
          icon={<IconX size={15} />}
          disabled={cancelling}
          onClick={handleCancel}
        >
          {cancelling ? EXPORT_CANCELLING : EXPORT_CANCEL}
        </Button>
      </>
    );
  } else if (done?.cancelled) {
    stateBody = (
      <div className="export-result">
        <div className="banner banner--info" role="status">
          <IconInfo size={16} />
          <div className="banner-text">
            <div className="banner-title">{EXPORT_CANCELLED_TITLE}</div>
          </div>
        </div>
      </div>
    );
    footer = (
      <>
        <Button variant="ghost" icon={<IconX size={15} />} onClick={closeDialog}>
          {EXPORT_CLOSE}
        </Button>
        <Button variant="primary" icon={<IconReset size={15} />} onClick={retry}>
          {EXPORT_RETRY}
        </Button>
      </>
    );
  } else if (done?.ok) {
    stateBody = (
      <div className="export-result">
        <div className="banner banner--success" role="status">
          <IconCheck size={16} />
          <div className="banner-text">
            <div className="banner-title">{EXPORT_COMPLETE_TITLE}</div>
            {done.summary && <div className="banner-detail selectable">{done.summary}</div>}
          </div>
        </div>
        <ExportFileList files={done.files} />
      </div>
    );
    footer = (
      <>
        <Button variant="ghost" icon={<IconX size={15} />} onClick={closeDialog}>
          {EXPORT_CLOSE}
        </Button>
        <Button
          variant="ghost"
          icon={<IconFolder size={15} />}
          disabled={!done.out_dir}
          title={done.out_dir ? `Open ${done.out_dir}` : undefined}
          onClick={() => {
            if (done.out_dir) {
              void useAppStore.getState().openFolder(done.out_dir);
            }
          }}
        >
          {OPEN_EXPORT_FOLDER}
        </Button>
        <Button
          variant="primary"
          icon={<IconEye size={15} />}
          disabled={!done.out_dir}
          title={done.out_dir ? `Open ${joinPath(done.out_dir, "preview.html")}` : undefined}
          onClick={() => {
            if (done.out_dir) {
              void useAppStore.getState().openFile(joinPath(done.out_dir, "preview.html"));
            }
          }}
        >
          {OPEN_PREVIEW}
        </Button>
      </>
    );
  } else if (done) {
    const errorText =
      [bake.log.join("\n"), done.error ?? bake.error ?? ""]
        .filter((part) => part.length > 0)
        .join("\n\n") || EXPORT_EMPTY_LOG;
    stateBody = (
      <div className="export-result">
        <div className="banner banner--danger" role="alert">
          <IconWarning size={16} />
          <div className="banner-text">
            <div className="banner-title">{EXPORT_FAILED_TITLE}</div>
            {done.summary && <div className="banner-detail selectable">{done.summary}</div>}
          </div>
        </div>
        <pre className="export-error selectable">{errorText}</pre>
      </div>
    );
    footer = (
      <div className="export-footer-split">
        <Button variant="ghost" icon={<IconCopy size={15} />} onClick={handleCopy}>
          {copied ? EXPORT_COPIED : EXPORT_COPY_LOG}
        </Button>
        <div className="modal-actions-group">
          <Button variant="ghost" icon={<IconX size={15} />} onClick={closeDialog}>
            {EXPORT_CLOSE}
          </Button>
          <Button variant="primary" icon={<IconReset size={15} />} onClick={retry}>
            {EXPORT_RETRY}
          </Button>
        </div>
      </div>
    );
  } else {
    const errorBanner = bake.error ? (
      <div className="banner banner--danger" role="alert">
        <IconWarning size={16} />
        <div className="banner-text">
          <div className="banner-title">{EXPORT_FAILED_TITLE}</div>
          <div className="banner-detail selectable">{bake.error}</div>
        </div>
      </div>
    ) : preflight && !preflight.ok && blenderInfo.found && preflight.error ? (
      <div className="banner banner--danger" role="alert">
        <IconWarning size={16} />
        <div className="banner-text">
          <div className="banner-title">{EXPORT_FAILED_TITLE}</div>
          <div className="banner-detail selectable">{preflight.error}</div>
        </div>
      </div>
    ) : null;
    stateBody = errorBanner ? <div className="export-idle">{errorBanner}</div> : null;
    footer = (
      <>
        <span className="export-estimate" title={EXPORT_ESTIMATE_HINT}>
          {EXPORT_ESTIMATE_LABEL}:{" "}
          <strong className="export-estimate-value">
            {formatEstimate(estimatedSeconds)}
          </strong>
        </span>
        <Button variant="ghost" icon={<IconX size={15} />} onClick={closeDialog}>
          {EXPORT_CLOSE}
        </Button>
        <Button
          variant="primary"
          icon={<IconSpark size={15} />}
          disabled={blockedReason !== null}
          title={blockedReason ?? commandHint("file.export")}
          onClick={retry}
        >
          {EXPORT_START}
        </Button>
      </>
    );
  }

  return modal(
    <div className="export-layout">
      <p className="dialog-intro">{EXPORT_INTRO}</p>
      <div className="export-settings">
        <div className="export-dest">
          <div className="export-folder-head">
            <span className="field-label">{EXPORT_FOLDER_LABEL}</span>
            <div className="export-folder-actions">
              {settings.export_dir && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<IconReset size={13} />}
                  disabled={bake.running}
                  title={EXPORT_FOLDER_DEFAULT_HINT}
                  onClick={useDefaultFolder}
                >
                  {EXPORT_FOLDER_DEFAULT}
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                icon={<IconFolder size={14} />}
                disabled={bake.running}
                title={EXPORT_FOLDER_CHOOSE_HINT}
                onClick={chooseFolder}
              >
                {EXPORT_FOLDER_CHOOSE}
              </Button>
            </div>
          </div>
          <code className="export-dest-path selectable" title={destination}>
            {destination}
          </code>
          <span className="export-dest-note selectable">{EXPORT_FOLDER_NOTE}</span>
        </div>

        <div className="export-dest">
          <span className="field-label">{EXPORT_ORIENTATION_LABEL}</span>
        <div className="export-orientation-row">
          <ExportOrientationPreview
            project={project}
            yaw={renderYaw}
            pitch={renderPitch}
            orthographic={renderProjection === "orthographic"}
            disabled={bake.running}
            onCommit={(yaw, pitch) =>
              persistSettings({ render_yaw: yaw, render_pitch: pitch })
            }
          />
          <div className="export-orientation-side">
            <div className="export-options-row">
              <div className="export-options-field">
                <span className="export-options-caption">{EXPORT_YAW_LABEL}</span>
                <NumberField
                  ariaLabel={`${EXPORT_ORIENTATION_LABEL} ${EXPORT_YAW_LABEL}`}
                  value={renderYaw}
                  min={-180}
                  max={180}
                  step={1}
                  decimals={1}
                  suffix="°"
                  disabled={bake.running}
                  onCommit={changeYaw}
                />
              </div>
              <div className="export-options-field">
                <span className="export-options-caption">{EXPORT_PITCH_LABEL}</span>
                <NumberField
                  ariaLabel={`${EXPORT_ORIENTATION_LABEL} ${EXPORT_PITCH_LABEL}`}
                  value={renderPitch}
                  min={ORBIT_PITCH_MIN}
                  max={ORBIT_PITCH_MAX}
                  step={1}
                  decimals={1}
                  suffix="°"
                  disabled={bake.running}
                  onCommit={changePitch}
                />
              </div>
              <div className="export-options-actions export-orientation-actions">
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<IconReset size={13} />}
                  disabled={bake.running}
                  title={EXPORT_ORIENTATION_RESET_HINT}
                  onClick={resetOrientation}
                >
                  {EXPORT_ORIENTATION_RESET}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<IconEye size={13} />}
                  disabled={bake.running}
                  title={EXPORT_ORIENTATION_USE_VIEW_HINT}
                  onClick={usePreviewView}
                >
                  {EXPORT_ORIENTATION_USE_VIEW}
                </Button>
              </div>
            </div>
            <div className="export-projection-row">
              <span className="export-options-caption">{EXPORT_PROJECTION_LABEL}</span>
              <Segmented<Projection>
                block
                ariaLabel={EXPORT_PROJECTION_LABEL}
                value={renderProjection}
                options={[
                  {
                    value: "perspective",
                    label: SETTINGS_PROJECTION_PERSPECTIVE,
                    icon: <IconPerspective size={14} />,
                    disabled: bake.running,
                  },
                  {
                    value: "orthographic",
                    label: SETTINGS_PROJECTION_ORTHOGRAPHIC,
                    icon: <IconOrtho size={14} />,
                    disabled: bake.running,
                  },
                ]}
                onChange={changeProjection}
              />
            </div>
          </div>
        </div>
        <span className="export-dest-note selectable">{EXPORT_ORIENTATION_NOTE}</span>
      </div>

      <div className="export-options-grid">
      <div className="export-dest">
        <span className="field-label">{EXPORT_SIZE_LABEL}</span>
        <Segmented<string>
          block
          ariaLabel={EXPORT_SIZE_LABEL}
          value={activeSizePreset}
          options={SIZE_PRESET_OPTIONS.map((option) => ({
            ...option,
            disabled: bake.running,
          }))}
          onChange={changeSizePreset}
        />
        <div className="export-options-row">
          <div className="export-options-field">
            <span className="export-options-caption">{EXPORT_SIZE_WIDTH_LABEL}</span>
            <NumberField
              ariaLabel={`${EXPORT_SIZE_LABEL} ${EXPORT_SIZE_WIDTH_LABEL}`}
              value={renderWidth}
              min={RENDER_SIZE_MIN}
              max={RENDER_SIZE_MAX}
              step={50}
              decimals={0}
              suffix={EXPORT_SIZE_UNIT}
              disabled={bake.running}
              onCommit={changeWidth}
            />
          </div>
          <span className="export-options-times" aria-hidden="true">
            ×
          </span>
          <div className="export-options-field">
            <span className="export-options-caption">{EXPORT_SIZE_HEIGHT_LABEL}</span>
            <NumberField
              ariaLabel={`${EXPORT_SIZE_LABEL} ${EXPORT_SIZE_HEIGHT_LABEL}`}
              value={renderHeight}
              min={RENDER_SIZE_MIN}
              max={RENDER_SIZE_MAX}
              step={50}
              decimals={0}
              suffix={EXPORT_SIZE_UNIT}
              disabled={bake.running}
              onCommit={changeHeight}
            />
          </div>
        </div>
        <span className="export-dest-note selectable">{EXPORT_SIZE_NOTE}</span>
      </div>

      <div className="export-dest">
        <span className="field-label">{EXPORT_QUALITY_LABEL}</span>
        <Segmented<RenderQuality>
          block
          ariaLabel={EXPORT_QUALITY_LABEL}
          value={renderQuality}
          options={QUALITY_OPTIONS.map((option) => ({
            ...option,
            disabled: bake.running,
          }))}
          onChange={changeQuality}
        />
        <span className="export-dest-note selectable">{EXPORT_QUALITY_NOTE}</span>
      </div>

      <div className="export-dest export-background-option">
        <span className="field-label">{EXPORT_BACKGROUND_LABEL}</span>
        <Switch
          label={EXPORT_BACKGROUND_LABEL}
          checked={renderBackground}
          disabled={bake.running}
          onChange={changeBackground}
        />
        <span className="export-dest-note selectable">
          {backgroundVisible ? EXPORT_BACKGROUND_NOTE : EXPORT_BACKGROUND_HIDDEN_NOTE}
        </span>
      </div>
      </div>

      <div className="export-blender">
        {checking ? (
          <>
            <IconSpinner size={15} />
            <div className="export-blender-text">
              <div className="export-blender-title">{EXPORT_CHECKING}</div>
            </div>
          </>
        ) : blenderInfo.found ? (
          <>
            <span className="status-dot status-dot--success" aria-hidden="true" />
            <div className="export-blender-text">
              <div className="export-blender-title">{BLENDER_READY}</div>
              <div
                className="export-blender-detail selectable"
                title={blenderInfo.path ?? undefined}
              >
                {blenderInfo.path ?? "Blender"}
              </div>
            </div>
          </>
        ) : (
          <>
            <span className="status-dot status-dot--warn" aria-hidden="true" />
            <div className="export-blender-text">
              <div className="export-blender-title">{BLENDER_MISSING}</div>
              <div className="export-blender-detail selectable">{blenderError}</div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              icon={<IconSliders size={14} />}
              onClick={() => useAppStore.getState().openDialog("settings")}
            >
              {EXPORT_OPEN_PREFERENCES}
            </Button>
          </>
        )}
      </div>
      </div>

      {stateBody}
    </div>,
    footer,
  );
}
