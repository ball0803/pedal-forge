import { useState, type FormEvent, type ReactNode } from "react";
import clsx from "clsx";
import { useAppStore } from "@/state/store";
import {
  SETTINGS_BLENDER_FOUND,
  SETTINGS_BLENDER_HINT,
  SETTINGS_BLENDER_LABEL,
  SETTINGS_BLENDER_MISSING_HINT,
  SETTINGS_BLENDER_PLACEHOLDER,
  SETTINGS_CANCEL,
  SETTINGS_CURRENT_EXPORT,
  SETTINGS_EXPORT_HINT,
  SETTINGS_EXPORT_LABEL,
  SETTINGS_EXPORT_PLACEHOLDER,
  SETTINGS_PROJECTION_HINT,
  SETTINGS_PROJECTION_LABEL,
  SETTINGS_PROJECTION_ORTHOGRAPHIC,
  SETTINGS_PROJECTION_PERSPECTIVE,
  SETTINGS_SAVE,
  SETTINGS_TITLE,
  BLENDER_MISSING,
} from "@/lib/labels";
import type { Projection } from "@/lib/types";
import { Button, Field, Modal, Segmented } from "./ui";
import {
  IconOrtho,
  IconPerspective,
  IconSave,
  IconSliders,
  IconX,
} from "./icons";

const PROJECTION_OPTIONS: readonly {
  value: Projection;
  label: string;
  icon: ReactNode;
}[] = [
  {
    value: "perspective",
    label: SETTINGS_PROJECTION_PERSPECTIVE,
    icon: <IconPerspective size={14} />,
  },
  {
    value: "orthographic",
    label: SETTINGS_PROJECTION_ORTHOGRAPHIC,
    icon: <IconOrtho size={14} />,
  },
];

export function SettingsDialog() {
  const settings = useAppStore((s) => s.settings);
  const blender = useAppStore((s) => s.blender);
  const exportRoot = useAppStore((s) => s.exportRoot);
  const closeDialog = useAppStore((s) => s.closeDialog);

  const [blenderPath, setBlenderPath] = useState(settings.blender_path ?? "");
  const [exportDir, setExportDir] = useState(settings.export_dir ?? "");
  const [projection, setProjection] = useState<Projection>(
    settings.render_projection ?? "orthographic",
  );
  const [saving, setSaving] = useState(false);

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (saving) {
      return;
    }
    setSaving(true);
    void useAppStore
      .getState()
      .updateSettings({
        ...settings,
        blender_path: blenderPath.trim() || null,
        export_dir: exportDir.trim() || null,
        render_projection: projection,
      })
      .then(() => {
        // A successful save closes the dialog; only reset when it stayed open.
        if (useAppStore.getState().dialog === "settings") {
          setSaving(false);
        }
      });
  };

  return (
    <Modal
      title={SETTINGS_TITLE}
      subtitle="Blender discovery and export destination"
      icon={<IconSliders size={18} />}
      size="md"
      dismissible
      onClose={closeDialog}
    >
      <form className="settings-form" onSubmit={handleSubmit}>
        <Field
          label={SETTINGS_BLENDER_LABEL}
          hint={SETTINGS_BLENDER_HINT}
        >
          <input
            className="text-input"
            type="text"
            value={blenderPath}
            placeholder={SETTINGS_BLENDER_PLACEHOLDER}
            aria-label={SETTINGS_BLENDER_LABEL}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setBlenderPath(event.target.value)}
          />
        </Field>

        <div
          className={clsx(
            "settings-status",
            blender.found ? "is-ok" : "is-missing",
          )}
        >
          <span
            className={clsx(
              "status-dot",
              blender.found ? "status-dot--success" : "status-dot--warn",
            )}
            aria-hidden="true"
          />
          <div className="settings-status-text">
            <div className="settings-status-title">
              {blender.found ? SETTINGS_BLENDER_FOUND : BLENDER_MISSING}
            </div>
            <div className="settings-status-detail selectable">
              {blender.found
                ? (blender.path ?? "")
                : (blender.error ?? SETTINGS_BLENDER_MISSING_HINT)}
            </div>
          </div>
        </div>

        <Field label={SETTINGS_EXPORT_LABEL} hint={SETTINGS_EXPORT_HINT}>
          <input
            className="text-input"
            type="text"
            value={exportDir}
            placeholder={SETTINGS_EXPORT_PLACEHOLDER}
            aria-label={SETTINGS_EXPORT_LABEL}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setExportDir(event.target.value)}
          />
        </Field>

        {exportRoot && (
          <div className="settings-current selectable">
            <span className="settings-current-label">{SETTINGS_CURRENT_EXPORT}</span>
            <code className="settings-current-path" title={exportRoot}>
              {exportRoot}
            </code>
          </div>
        )}

        <Field label={SETTINGS_PROJECTION_LABEL} hint={SETTINGS_PROJECTION_HINT}>
          <Segmented<Projection>
            block
            ariaLabel={SETTINGS_PROJECTION_LABEL}
            options={PROJECTION_OPTIONS}
            value={projection}
            onChange={setProjection}
          />
        </Field>

        <div className="modal-actions">
          <Button
            variant="ghost"
            icon={<IconX size={15} />}
            disabled={saving}
            onClick={closeDialog}
          >
            {SETTINGS_CANCEL}
          </Button>
          <Button
            variant="primary"
            type="submit"
            icon={<IconSave size={15} />}
            disabled={saving}
          >
            {SETTINGS_SAVE}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
