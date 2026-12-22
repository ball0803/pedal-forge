import { memo, type ReactNode } from "react";
import { useAppStore } from "@/state/store";
import { commandDisabledReason, commandHint, runCommand, type CommandContext } from "@/lib/commands";
import { formatEnclosureDims, shortPresetName } from "@/lib/format";
import type { ViewMode } from "@/lib/types";
import { Button, Divider, IconButton, Segmented, TextField, type SegmentedOption } from "./ui";
import {
  IconBolt,
  IconBox,
  IconCube,
  IconFile,
  IconRedo,
  IconSave,
  IconSpark,
  IconSpinner,
  IconUndo,
} from "./icons";

type ViewValue = ViewMode;

const VIEW_OPTIONS: readonly SegmentedOption<ViewValue>[] = [
  {
    value: "fast",
    label: "Fast · Edit",
    icon: <IconBolt size={15} />,
    title: commandHint("view.fast"),
  },
  {
    value: "3d",
    label: "3D Preview",
    icon: <IconCube size={15} />,
    title: commandHint("view.preview3d"),
  },
];

const ToolbarButton = memo(function ToolbarButton({
  label,
  hint,
  disabled,
  onClick,
  children,
}: {
  label: string;
  hint: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <IconButton label={label} title={hint} disabled={disabled} onClick={onClick}>
      {children}
    </IconButton>
  );
});

export function Toolbar() {
  const project = useAppStore((s) => s.project);
  const viewMode = useAppStore((s) => s.viewMode);
  const canUndo = useAppStore((s) => s.canUndo);
  const canRedo = useAppStore((s) => s.canRedo);
  const isDesktop = useAppStore((s) => s.isDesktop);
  const exportRoot = useAppStore((s) => s.exportRoot);
  const selection = useAppStore((s) => s.selection);
  const bakeRunning = useAppStore((s) => s.bake.running);

  if (!project) {
    return null;
  }

  const enclosure = project.enclosure;
  const dims = formatEnclosureDims(enclosure);
  const enclosureName = shortPresetName(enclosure.preset);
  const ctx: CommandContext = { canUndo, canRedo, isDesktop, exportRoot, selection };
  const exportReason = commandDisabledReason("file.export", ctx);

  const commitName = (value: string): boolean => {
    const name = value.trim().slice(0, 80);
    if (!name) {
      return false;
    }
    if (name !== project.name) {
      void useAppStore.getState().dispatch({ type: "setProjectName", name }, { coalesce: "project-name" });
      return true;
    }
    return name === value;
  };

  return (
    <div className="toolbar">
      <div className="toolbar-left">
        <label className="toolbar-project">
          <span className="toolbar-micro">
            <IconFile size={12} />
            Project
          </span>
          <TextField
            className="toolbar-name"
            value={project.name}
            onCommit={commitName}
            maxLength={80}
            ariaLabel="Project name"
            placeholder="Untitled pedal"
          />
        </label>
        <button
          type="button"
          className="toolbar-enclosure"
          title={`Select enclosure — ${enclosure.preset} · ${dims}`}
          onClick={() => useAppStore.getState().select({ kind: "enclosure" })}
        >
          <IconBox size={15} />
          <span className="toolbar-enclosure-name">{enclosureName}</span>
          <span className="toolbar-enclosure-dims">{dims}</span>
        </button>
      </div>

      <div className="toolbar-center">
        <Segmented<ViewValue>
          ariaLabel="Preview view"
          className="toolbar-view"
          options={VIEW_OPTIONS}
          value={viewMode}
          onChange={(next) =>
            runCommand(next === "3d" ? "view.preview3d" : "view.fast")
          }
        />
      </div>

      <div className="toolbar-right">
        <ToolbarButton
          label="Undo"
          hint={commandHint("edit.undo")}
          disabled={!canUndo}
          onClick={() => runCommand("edit.undo")}
        >
          <IconUndo size={17} />
        </ToolbarButton>
        <ToolbarButton
          label="Redo"
          hint={commandHint("edit.redo")}
          disabled={!canRedo}
          onClick={() => runCommand("edit.redo")}
        >
          <IconRedo size={17} />
        </ToolbarButton>
        <ToolbarButton
          label="Save project"
          hint={commandHint("file.save")}
          disabled={false}
          onClick={() => runCommand("file.save")}
        >
          <IconSave size={17} />
        </ToolbarButton>
        <Divider vertical className="toolbar-divider" />
        <Button
          variant="primary"
          className="toolbar-export"
          icon={bakeRunning ? <IconSpinner size={15} /> : <IconSpark size={15} />}
          disabled={exportReason !== null}
          title={
            exportReason ??
            (bakeRunning ? "View export progress" : commandHint("file.export"))
          }
          onClick={() => runCommand("file.export")}
        >
          {bakeRunning ? "Baking…" : "Export with Cycles"}
        </Button>
      </div>
    </div>
  );
}
