import type { Part, Project, Selection, ViewMode } from "./types";
import { selectionPartIds, selectionTargets } from "./layers";

/** One contextual shortcut shown in the status bar. */
export interface KeyHint {
  /** Keycap labels. Chords stay in one keycap (for example "Ctrl+C"). */
  keys: readonly string[];
  label: string;
  /** Longer explanation used as the hover tooltip. */
  title?: string;
  /** Optional hints are the first to hide when the status bar gets narrow. */
  optional?: boolean;
}

export type MouseButton = "left" | "right" | "wheel";
export type MouseMotion = "scroll" | "orbit";

/** One gesture shown in the preview's mouse hint bar. */
export interface StageHint {
  /** Modifier keycaps shown before the mouse glyph. */
  keys?: readonly string[];
  mouse?: { active: MouseButton; motion?: MouseMotion };
  label: string;
}

export interface StatusHintOptions {
  selection: Selection;
  viewMode: ViewMode;
  project: Project | null;
  canPaste: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export interface StageHintOptions {
  selection: Selection;
  viewMode: ViewMode;
  project: Project | null;
}

function selectedParts(selection: Selection, project: Project | null): Part[] {
  if (!project) {
    return [];
  }
  return selectionPartIds(selection, project)
    .map((id) => project.parts.find((part) => part.id === id))
    .filter((part): part is Part => part !== undefined);
}

function selectedValuePart(selection: Selection, project: Project | null): Part | null {
  if (!project || selection.kind !== "part") {
    return null;
  }
  const part = project.parts.find((candidate) => candidate.id === selection.id);
  return part && (part.kind === "Knob" || part.kind === "Slider") ? part : null;
}

function isTogglePart(part: Part): boolean {
  return part.kind === "Toggle" || part.kind === "Led" || part.kind === "Footswitch";
}

function canCopySelection(selection: Selection): boolean {
  return selectionTargets(selection).some(
    (target) => target.kind === "part" || target.kind === "group",
  );
}

/**
 * Contextual keyboard hints shown at the left of the status bar.
 * They follow the selection, view mode and history so unused shortcuts never
 * crowd the bar.
 */
export function statusHintsFor({
  selection,
  viewMode,
  project,
  canPaste,
  canUndo,
  canRedo,
}: StatusHintOptions): KeyHint[] {
  const viewHint: KeyHint =
    viewMode === "fast"
      ? { keys: ["Tab"], label: "3D preview", title: "Switch to the 3D preview (Tab)" }
      : { keys: ["Tab"], label: "Fast edit", title: "Switch to Fast · Edit (Tab)" };

  const singleValuePart = selectedValuePart(selection, project);
  const canToggle = selectedParts(selection, project).some(isTogglePart);

  if (
    selection.kind === "part" ||
    selection.kind === "parts" ||
    selection.kind === "label" ||
    selection.kind === "light"
  ) {
    const hints: KeyHint[] = [
      { keys: ["Del"], label: "Remove", title: "Remove the selected item (Del or Backspace)" },
    ];
    if (singleValuePart) {
      hints.push(
        {
          keys: ["Wheel", "← →"],
          label: "Adjust",
          title: "Scroll or ← → adjusts the knob / slider value (Shift: coarse)",
        },
        { keys: ["↑ ↓"], label: "Nudge", title: "Nudge 0.5 mm (Shift: 2 mm)" },
      );
    } else {
      hints.push({
        keys: ["Arrows"],
        label: "Nudge",
        title: "Nudge selection 0.5 mm (Shift: 2 mm)",
      });
    }
    if (canToggle) {
      hints.push({
        keys: ["Space"],
        label: "Toggle",
        title: "Toggle the selected switch, LED or footswitch state (Space)",
      });
    }
    hints.push(
      { keys: ["Esc"], label: "Deselect", title: "Deselect and return to the enclosure (Esc)" },
      viewHint,
    );
    if (canCopySelection(selection)) {
      hints.push({
        keys: ["Ctrl+C"],
        label: "Copy",
        title: "Copy selected part (Ctrl+C)",
        optional: true,
      });
    }
    if (canPaste) {
      hints.push({
        keys: ["Ctrl+V"],
        label: "Paste",
        title: "Paste copied part (Ctrl+V)",
        optional: true,
      });
    }
    hints.push({
      keys: ["Ctrl+D"],
      label: "Duplicate",
      title: "Duplicate selected part, label or light (Ctrl+D)",
      optional: true,
    });
    if (selection.kind === "part" || selection.kind === "parts") {
      hints.push({
        keys: ["Ctrl+G"],
        label: "Group",
        title: "Group the selection as one part (Ctrl+G)",
        optional: true,
      });
    }
    if (canUndo) {
      hints.push({
        keys: ["Ctrl+Z"],
        label: "Undo",
        title: "Undo last change (Ctrl+Z)",
        optional: true,
      });
    }
    if (canRedo) {
      hints.push({
        keys: ["Ctrl+Shift+Z"],
        label: "Redo",
        title: "Redo last undone change (Ctrl+Shift+Z)",
        optional: true,
      });
    }
    return hints;
  }

  if (selection.kind === "group" || selection.kind === "layers") {
    const hints: KeyHint[] = [
      { keys: ["Del"], label: "Remove", title: "Remove the selected layer (Del)" },
    ];
    if (selection.kind === "group") {
      hints.push({
        keys: ["Ctrl+Shift+G"],
        label: "Ungroup",
        title: "Ungroup the selected group (Ctrl+Shift+G)",
      });
    }
    if (canToggle) {
      hints.push({
        keys: ["Space"],
        label: "Toggle",
        title: "Toggle the selected switch, LED or footswitch state (Space)",
      });
    }
    hints.push(
      { keys: ["Esc"], label: "Deselect", title: "Deselect (Esc)" },
      viewHint,
    );
    if (selection.kind === "layers") {
      hints.push({
        keys: ["Ctrl+G"],
        label: "Group",
        title: "Group the selected layers (Ctrl+G)",
        optional: true,
      });
    }
    if (canCopySelection(selection)) {
      hints.push({
        keys: ["Ctrl+C"],
        label: "Copy",
        title: "Copy the selected part or group (Ctrl+C)",
        optional: true,
      });
    }
    if (canPaste) {
      hints.push({
        keys: ["Ctrl+V"],
        label: "Paste",
        title: "Paste copied part (Ctrl+V)",
        optional: true,
      });
    }
    if (canUndo) {
      hints.push({
        keys: ["Ctrl+Z"],
        label: "Undo",
        title: "Undo last change (Ctrl+Z)",
        optional: true,
      });
    }
    if (canRedo) {
      hints.push({
        keys: ["Ctrl+Shift+Z"],
        label: "Redo",
        title: "Redo last undone change (Ctrl+Shift+Z)",
        optional: true,
      });
    }
    return hints;
  }

  const hints: KeyHint[] = [
    viewHint,
    { keys: ["Ctrl+A"], label: "Add part", title: "Open quick-add at the pointer (Ctrl+A)" },
    { keys: ["Ctrl+E"], label: "Export", title: "Export bundle with Cycles (Ctrl+E)" },
  ];
  if (canUndo) {
    hints.push({ keys: ["Ctrl+Z"], label: "Undo", title: "Undo last change (Ctrl+Z)", optional: true });
  }
  if (canRedo) {
    hints.push({
      keys: ["Ctrl+Shift+Z"],
      label: "Redo",
      title: "Redo last undone change (Ctrl+Shift+Z)",
      optional: true,
    });
  }
  hints.push(
    { keys: ["Ctrl+S"], label: "Save", title: "Save project (Ctrl+S)", optional: true },
    { keys: ["G"], label: "Grid", title: "Toggle the grid and rulers (G)", optional: true },
    { keys: ["S"], label: "Snap", title: "Toggle smart snapping (S)", optional: true },
    { keys: ["0"], label: "Fit", title: "Fit the preview to view (0)", optional: true },
    { keys: ["Ctrl+/"], label: "Shortcuts", title: "Open all keyboard shortcuts (Ctrl+/)", optional: true },
  );
  return hints;
}

/**
 * Mouse gestures for the preview's bottom-left hint bar.
 * Buttons and the wheel map to the small mouse glyphs so each action reads at
 * a glance instead of as a run-on line of text.
 */
export function stageHintsFor({
  selection,
  viewMode,
  project,
}: StageHintOptions): StageHint[] {
  const selected = selection.kind !== "enclosure" && selection.kind !== "background";
  const hasHandles = selected && selection.kind !== "light";
  const singleValuePart = selectedValuePart(selection, project);
  const canToggle = selectedParts(selection, project).some(isTogglePart);
  const hints: StageHint[] = [];

  if (hasHandles) {
    hints.push({ mouse: { active: "left" }, label: "Move · resize · rotate" });
  } else {
    hints.push({ mouse: { active: "left" }, label: "Drag · move" });
    if (!selected) {
      hints.push({ mouse: { active: "left" }, label: "Box-select" });
    }
  }
  hints.push({ keys: ["Ctrl"], mouse: { active: "left" }, label: "Multi-select" });
  hints.push({ keys: ["Alt"], mouse: { active: "left" }, label: "Select exact layer" });
  if (singleValuePart) {
    hints.push({ mouse: { active: "wheel", motion: "scroll" }, label: "Adjust" });
  }
  if (canToggle) {
    hints.push({ keys: ["Space"], label: "Toggle" });
  }
  if (viewMode === "fast") {
    hints.push({ mouse: { active: "right" }, label: "Add part" });
  } else {
    hints.push({ mouse: { active: "right", motion: "orbit" }, label: "Orbit" });
  }
  hints.push({
    keys: ["Ctrl"],
    mouse: { active: "wheel", motion: "scroll" },
    label: "Zoom",
  });
  return hints;
}
