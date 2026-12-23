import type { ReactNode } from "react";
import { commandHint, runCommand } from "@/lib/commands";
import type { StageHint } from "@/lib/hints";
import {
  PREVIEW_TITLE,
  STAGE_GRID_RULER,
  STAGE_GRID_RULER_HINT,
  STAGE_SNAP,
  STAGE_SNAP_HINT,
} from "@/lib/labels";
import { IconButton } from "./ui";
import {
  IconCube,
  IconFit,
  IconGrid,
  IconMagnet,
  IconMinus,
  IconPlus,
} from "./icons";
import { StageHintBar } from "./StageHint";

export function StageHeader({ children }: { children: ReactNode }) {
  return (
    <header className="dock-head stage-head">
      <h2 className="dock-title">
        <span className="dock-title-icon">
          <IconCube size={13} />
        </span>
        {PREVIEW_TITLE}
      </h2>
      <div className="stage-head-right">{children}</div>
    </header>
  );
}

export function StageFooter({
  hints,
  zoom,
  gridRulerEnabled,
  snapEnabled,
  children,
}: {
  hints: readonly StageHint[];
  zoom: number;
  gridRulerEnabled: boolean;
  snapEnabled: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="stage-footer">
      <StageHintBar hints={hints} />

      <div className="stage-zoom" role="group" aria-label="Zoom">
        <IconButton
          label="Zoom out"
          title={commandHint("view.zoomOut")}
          size="sm"
          onClick={() => runCommand("view.zoomOut")}
        >
          <IconMinus size={14} />
        </IconButton>
        <span className="stage-zoom-value" title="Current zoom">
          {Math.round(zoom * 100)}%
        </span>
        <IconButton
          label="Zoom in"
          title={commandHint("view.zoomIn")}
          size="sm"
          onClick={() => runCommand("view.zoomIn")}
        >
          <IconPlus size={14} />
        </IconButton>
        <span className="stage-zoom-rule" aria-hidden="true" />
        <button
          type="button"
          className="stage-fit"
          title={commandHint("view.fit")}
          onClick={() => runCommand("view.fit")}
        >
          <IconFit size={14} />
          <span>Fit</span>
        </button>
        <span className="stage-zoom-rule" aria-hidden="true" />
        <button
          type="button"
          className="stage-fit stage-snap"
          aria-pressed={gridRulerEnabled}
          title={STAGE_GRID_RULER_HINT}
          onClick={() => runCommand("view.gridRuler")}
        >
          <IconGrid size={14} />
          <span>{STAGE_GRID_RULER}</span>
        </button>
        <button
          type="button"
          className="stage-fit stage-snap"
          aria-pressed={snapEnabled}
          title={STAGE_SNAP_HINT}
          onClick={() => runCommand("view.snap")}
        >
          <IconMagnet size={14} />
          <span>{STAGE_SNAP}</span>
        </button>
        {children}
      </div>
    </div>
  );
}
