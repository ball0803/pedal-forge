import { useAppStore } from "@/state/store";
import { formatAccelerator } from "./format";
import { DESKTOP_ONLY_EXPORT } from "./labels";
import {
  ancestorGroupIds,
  collectGroupIds,
  enclosingPartGroup,
  groupContainsGroup,
  isSelectionLocked,
  selectionLayerRefs,
  selectionPartIds,
  selectionTargets,
} from "./layers";
import type { LayerTarget, Part, Project, Selection, ViewMode } from "./types";

/**
 * The command table shared by the menu bar, toolbar tooltips, the shortcuts
 * dialog and the global keyboard hook. Keeping labels, accelerators and
 * availability in one place means every surface agrees.
 */
export type CommandId =
  | "file.new"
  | "file.open"
  | "file.clearRecent"
  | "file.save"
  | "file.saveAs"
  | "file.export"
  | "file.openExports"
  | "file.preferences"
  | "edit.undo"
  | "edit.redo"
  | "edit.copy"
  | "edit.paste"
  | "edit.duplicate"
  | "edit.delete"
  | "edit.deselect"
  | "edit.group"
  | "edit.ungroup"
  | "view.fast"
  | "view.preview3d"
  | "view.toggle"
  | "view.projection"
  | "view.reset"
  | "view.zoomIn"
  | "view.zoomOut"
  | "view.fit"
  | "view.gridRuler"
  | "view.snap"
  | "view.shortcuts"
  | "help.shortcuts"
  | "help.about";

export interface CommandDef {
  id: CommandId;
  label: string;
  /** Accelerator tokens as shown in menus and the shortcuts dialog. */
  accelerator?: readonly string[];
}

export const COMMANDS: Record<CommandId, CommandDef> = {
  "file.new": { id: "file.new", label: "New project", accelerator: ["Ctrl", "N"] },
  "file.open": { id: "file.open", label: "Open project…", accelerator: ["Ctrl", "O"] },
  "file.clearRecent": { id: "file.clearRecent", label: "Clear recent projects" },
  "file.save": { id: "file.save", label: "Save project", accelerator: ["Ctrl", "S"] },
  "file.saveAs": {
    id: "file.saveAs",
    label: "Save project as…",
    accelerator: ["Ctrl", "Shift", "S"],
  },
  "file.export": {
    id: "file.export",
    label: "Export bundle with Cycles…",
    accelerator: ["Ctrl", "E"],
  },
  "file.openExports": { id: "file.openExports", label: "Open exports folder" },
  "file.preferences": { id: "file.preferences", label: "Preferences…" },

  "edit.undo": { id: "edit.undo", label: "Undo", accelerator: ["Ctrl", "Z"] },
  "edit.redo": { id: "edit.redo", label: "Redo", accelerator: ["Ctrl", "Shift", "Z"] },
  "edit.copy": {
    id: "edit.copy",
    label: "Copy",
    accelerator: ["Ctrl", "C"],
  },
  "edit.paste": {
    id: "edit.paste",
    label: "Paste",
    accelerator: ["Ctrl", "V"],
  },
  "edit.duplicate": {
    id: "edit.duplicate",
    label: "Duplicate",
    accelerator: ["Ctrl", "D"],
  },
  "edit.delete": { id: "edit.delete", label: "Delete selection", accelerator: ["Del"] },
  "edit.deselect": { id: "edit.deselect", label: "Deselect", accelerator: ["Esc"] },
  "edit.group": {
    id: "edit.group",
    label: "Group selection",
    accelerator: ["Ctrl", "G"],
  },
  "edit.ungroup": {
    id: "edit.ungroup",
    label: "Ungroup selection",
    accelerator: ["Ctrl", "Shift", "G"],
  },

  "view.fast": { id: "view.fast", label: "Fast · Edit", accelerator: ["3"] },
  "view.preview3d": { id: "view.preview3d", label: "3D Preview", accelerator: ["2"] },
  "view.toggle": { id: "view.toggle", label: "Switch view", accelerator: ["Tab"] },
  "view.projection": { id: "view.projection", label: "Orthographic preview" },
  "view.reset": { id: "view.reset", label: "Reset 3D view", accelerator: ["Ctrl", "R"] },
  "view.zoomIn": { id: "view.zoomIn", label: "Zoom in", accelerator: ["Ctrl", "="] },
  "view.zoomOut": { id: "view.zoomOut", label: "Zoom out", accelerator: ["Ctrl", "-"] },
  "view.fit": { id: "view.fit", label: "Fit to view", accelerator: ["0"] },
  "view.gridRuler": { id: "view.gridRuler", label: "Grid ruler", accelerator: ["G"] },
  "view.snap": { id: "view.snap", label: "Smart snapping", accelerator: ["S"] },
  "view.shortcuts": {
    id: "view.shortcuts",
    label: "Keyboard shortcuts",
    accelerator: ["Ctrl", "/"],
  },

  "help.shortcuts": {
    id: "help.shortcuts",
    label: "Keyboard shortcuts",
    accelerator: ["Ctrl", "/"],
  },
  "help.about": { id: "help.about", label: "About Pedal Forge" },
};

/** The accelerator text for a command, e.g. "Ctrl+Shift+Z", or null. */
export function commandAccelerator(id: CommandId): string | null {
  const accelerator = COMMANDS[id].accelerator;
  return accelerator ? formatAccelerator(accelerator) : null;
}

/** "Label (Ctrl+Z)" when the command has an accelerator, otherwise the label. */
export function commandHint(id: CommandId): string {
  const accelerator = commandAccelerator(id);
  return accelerator ? `${COMMANDS[id].label} (${accelerator})` : COMMANDS[id].label;
}

export interface CommandContext {
  canUndo: boolean;
  canRedo: boolean;
  isDesktop: boolean;
  exportRoot: string;
  selection: Selection;
  /** Needed to resolve a selected child back to its enclosing part group. */
  project?: Project | null;
}

/** Group ids selected directly, or the part group owning a selected child. */
function ungroupGroupIds(selection: Selection, project?: Project | null): number[] {
  const direct = selectionTargets(selection)
    .filter((target): target is { kind: "group"; id: number } => target.kind === "group")
    .map((target) => target.id);
  if (direct.length > 0) {
    return [...new Set(direct)];
  }
  if (!project) {
    return [];
  }
  const ids = new Set<number>();
  for (const target of selectionTargets(selection)) {
    if (
      target.kind === "group" ||
      target.kind === "enclosure" ||
      target.kind === "background"
    ) {
      continue;
    }
    const group = enclosingPartGroup(project.layers, target);
    if (group) {
      ids.add(group.id);
    }
  }
  return [...ids];
}

/** Returns why a command is unavailable right now, or null when it can run. */
export function commandDisabledReason(id: CommandId, ctx: CommandContext): string | null {
  switch (id) {
    case "file.export":
      return ctx.isDesktop ? null : "Path-traced export runs in the desktop application.";
    case "file.openExports":
      if (!ctx.isDesktop) {
        return DESKTOP_ONLY_EXPORT;
      }
      return ctx.exportRoot ? null : "No export folder is available yet.";
    case "file.preferences":
      return ctx.isDesktop ? null : "Preferences are available in the desktop application.";
    case "edit.undo":
      return ctx.canUndo ? null : "Nothing to undo";
    case "edit.redo":
      return ctx.canRedo ? null : "Nothing to redo";
    case "edit.duplicate":
      return ctx.selection.kind === "part" ||
        ctx.selection.kind === "parts" ||
        ctx.selection.kind === "label" ||
        ctx.selection.kind === "light"
        ? null
        : "Select a part, label or light to duplicate";
    case "edit.delete":
      return selectionTargets(ctx.selection).some(
        (target) =>
          target.kind === "part" ||
          target.kind === "label" ||
          target.kind === "light" ||
          target.kind === "group",
      )
        ? null
        : "Select a part, label or light to delete";
    case "edit.group":
      return selectionLayerRefs(ctx.selection).length > 0
        ? null
        : "Select parts or layers to group";
    case "edit.ungroup":
      return ungroupGroupIds(ctx.selection, ctx.project).length > 0
        ? null
        : "Select a group to ungroup";
    case "edit.copy":
      return selectionTargets(ctx.selection).some(
        (target) => target.kind === "part" || target.kind === "group",
      )
        ? null
        : "Select a part to copy";
    case "edit.paste":
      return null;
    default:
      return null;
  }
}

/** Snapshot of the store fields that decide command availability. */
export function currentCommandContext(): CommandContext {
  const state = useAppStore.getState();
  return {
    canUndo: state.canUndo,
    canRedo: state.canRedo,
    isDesktop: state.isDesktop,
    exportRoot: state.exportRoot,
    selection: state.selection,
    project: state.project,
  };
}

export const ZOOM_STEP = 0.15;

/** Deletes the selected parts/labels/lights and folders (with their contents). */
export function deleteSelection(): void {
  const state = useAppStore.getState();
  const selection = state.selection;
  const project = state.project;
  if (!project || isSelectionLocked(project, selection)) {
    return;
  }
  const targets = selectionTargets(selection).filter(
    (target): target is Exclude<LayerTarget, { kind: "enclosure" } | { kind: "background" }> =>
      target.kind === "part" ||
      target.kind === "label" ||
      target.kind === "light" ||
      target.kind === "group",
  );
  const selectedGroups = new Set(
    targets.filter((target) => target.kind === "group").map((target) => (target as { id: number }).id),
  );
  for (const target of targets) {
    // Deleting a folder removes everything inside it, so skip nested rows.
    const ancestors = ancestorGroupIds(project.layers, target);
    if (ancestors.some((id) => selectedGroups.has(id))) {
      continue;
    }
    if (target.kind === "part") {
      void state.dispatch({ type: "deletePart", id: target.id });
    } else if (target.kind === "label") {
      void state.dispatch({ type: "deleteLabel", id: target.id });
    } else if (target.kind === "light") {
      void state.dispatch({ type: "deleteLight", id: target.id });
    } else if (target.kind === "group") {
      void state.dispatch({ type: "deleteLayerGroup", id: target.id });
    }
  }
}

/** Copies the selected parts into the in-memory part clipboard. */
export function copySelection(): void {
  const state = useAppStore.getState();
  const project = state.project;
  if (!project) {
    return;
  }
  const parts: Part[] = [];
  for (const id of selectionPartIds(state.selection, project)) {
    const part = project.parts.find((candidate) => candidate.id === id);
    if (part) {
      parts.push(structuredClone(part));
    }
  }
  if (parts.length === 0) {
    return;
  }
  useAppStore.setState({ partClipboard: parts });
}

/** Pastes the copied parts as fresh parts, cascading each paste by 3 mm. */
export async function pasteClipboard(): Promise<void> {
  const state = useAppStore.getState();
  const clipboard = state.partClipboard;
  if (!state.project || !clipboard || clipboard.length === 0) {
    return;
  }
  await state.dispatch({ type: "pasteParts", parts: clipboard });
  const latest = useAppStore.getState();
  if (latest.partClipboard === clipboard) {
    useAppStore.setState({
      partClipboard: clipboard.map((part) => ({
        ...part,
        x: part.x + 3,
        z: part.z + 3,
      })),
    });
  }
}

/**
 * Groups the selected layer targets into a new layer group, named after the
 * first selected part, and selects the newly created group.
 */
export async function groupSelection(): Promise<void> {
  const state = useAppStore.getState();
  const project = state.project;
  if (!project) {
    return;
  }
  const refs = selectionLayerRefs(state.selection);
  if (refs.length === 0) {
    return;
  }
  let name: string | undefined;
  for (const ref of refs) {
    if (ref.kind !== "part") {
      continue;
    }
    const candidate = project.parts.find((part) => part.id === ref.id)?.name.trim();
    if (candidate) {
      name = candidate;
      break;
    }
  }
  const known = new Set(collectGroupIds(project.layers));
  await state.dispatch({
    type: "groupLayers",
    nodes: refs,
    group_type: "part",
    ...(name ? { name } : {}),
  });
  const after = useAppStore.getState().project;
  if (!after) {
    return;
  }
  const created = collectGroupIds(after.layers).find((id) => !known.has(id));
  if (created !== undefined) {
    useAppStore.getState().select({ kind: "group", id: created });
  }
}

/**
 * Ungroups the selected group, or the part group enclosing a selected child.
 * Nested selected groups are folded into their outermost parent.
 */
export function ungroupSelection(): void {
  const state = useAppStore.getState();
  const project = state.project;
  if (!project) {
    return;
  }
  const ids = ungroupGroupIds(state.selection, project);
  if (ids.length === 0) {
    return;
  }
  const roots = ids.filter(
    (id) =>
      !ids.some(
        (candidate) =>
          candidate !== id && groupContainsGroup(project.layers, candidate, id),
      ),
  );
  for (const id of roots) {
    void state.dispatch({ type: "ungroupLayer", id });
  }
}

/** Executes a command against the store and the typed IPC bridge. */
export function runCommand(id: CommandId): void {
  const state = useAppStore.getState();
  switch (id) {
    case "file.new":
      state.openDialog("newProject");
      break;
    case "file.open":
      void state.openProject();
      break;
    case "file.clearRecent":
      void state.clearRecentProjects();
      break;
    case "file.save":
      void state.saveProject();
      break;
    case "file.saveAs":
      void state.saveProjectAs();
      break;
    case "file.export":
      state.openDialog("export");
      break;
    case "file.openExports":
      if (state.isDesktop && state.exportRoot) {
        void state.openFolder(state.exportRoot);
      }
      break;
    case "file.preferences":
      if (state.isDesktop) {
        state.openDialog("settings");
      }
      break;
    case "edit.undo":
      state.undo();
      break;
    case "edit.redo":
      state.redo();
      break;
    case "edit.copy":
      copySelection();
      break;
    case "edit.paste":
      void pasteClipboard();
      break;
    case "edit.duplicate":
      if (state.selection.kind === "part") {
        void state.dispatch({ type: "duplicatePart", id: state.selection.id });
      } else if (state.selection.kind === "parts") {
        for (const id of state.selection.ids) {
          void state.dispatch({ type: "duplicatePart", id });
        }
      } else if (state.selection.kind === "label") {
        void state.dispatch({ type: "duplicateLabel", id: state.selection.id });
      } else if (state.selection.kind === "light") {
        void state.dispatch({ type: "duplicateLight", id: state.selection.id });
      }
      break;
    case "edit.delete":
      deleteSelection();
      break;
    case "edit.deselect":
      state.select({ kind: "enclosure" });
      break;
    case "edit.group":
      void groupSelection();
      break;
    case "edit.ungroup":
      ungroupSelection();
      break;
    case "view.fast":
      state.setViewMode("fast");
      break;
    case "view.preview3d":
      state.setViewMode("3d");
      break;
    case "view.toggle": {
      const modes: readonly ViewMode[] = ["fast", "3d"];
      const index = modes.indexOf(state.viewMode);
      state.setViewMode(modes[(index + 1) % modes.length]);
      break;
    }
    case "view.projection":
      state.setProjection(
        state.projection === "orthographic" ? "perspective" : "orthographic",
      );
      break;
    case "view.reset":
      state.resetOrbit();
      break;
    case "view.zoomIn":
      state.setZoom(state.zoom + ZOOM_STEP);
      break;
    case "view.zoomOut":
      state.setZoom(state.zoom - ZOOM_STEP);
      break;
    case "view.fit":
      state.setZoom(1);
      break;
    case "view.gridRuler":
      state.setGridRulerEnabled(!state.gridRulerEnabled);
      break;
    case "view.snap":
      state.setSnapEnabled(!state.snapEnabled);
      break;
    case "view.shortcuts":
    case "help.shortcuts":
      state.openDialog("shortcuts");
      break;
    case "help.about":
      state.openDialog("about");
      break;
  }
}
