import { create } from "zustand";
import { ipc } from "@/lib/ipc";
import { DEFAULT_ORBIT, clamp, clampOrbit, toErrorMessage, type Orbit } from "@/lib/format";
import { DESKTOP_ONLY_EXPORT, SETTINGS_SAVED } from "@/lib/labels";
import {
  collectGroupIds,
  findGroup,
  layerNodeRef,
  selectionFromTargets,
} from "@/lib/layers";
import type { StagePoint } from "@/lib/stagePoint";
import type {
  Action,
  BakeEvent,
  BlenderInfo,
  LayerTarget,
  Part,
  PedalTemplate,
  PresetInfo,
  Project,
  Projection,
  Selection,
  Settings,
  ViewMode,
} from "@/lib/types";

export type BakeDone = Extract<BakeEvent, { type: "done" }>;
export type DialogName =
  | "newProject"
  | "export"
  | "settings"
  | "shortcuts"
  | "about"
  | "assetPicker";
export type StatusKind = "info" | "success" | "error";

export interface StatusMessage {
  kind: StatusKind;
  message: string;
}

export interface BakeState {
  running: boolean;
  log: string[];
  done: BakeDone | null;
  error: string | null;
  cancelled: boolean;
  startedAt: number | null;
}

export interface DispatchOptions {
  /** Consecutive dispatches with the same key within the window share one undo step. */
  coalesce?: string;
}

export interface QuickAddState {
  /** Screen position where Ctrl+A was pressed, in CSS pixels. */
  x: number;
  y: number;
  /** Top-face paint point captured when Ctrl+A was pressed, or null off-stage. */
  world: StagePoint | null;
}

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 2.5;
export const COALESCE_WINDOW_MS = 1200;
export const MAX_BAKE_LOG = 200;
/** How many recently opened or saved project files the File menu keeps. */
export const RECENT_PROJECTS_LIMIT = 8;

function clone<T>(value: T): T {
  return structuredClone(value);
}

function idleBake(): BakeState {
  return {
    running: false,
    log: [],
    done: null,
    error: null,
    cancelled: false,
    startedAt: null,
  };
}

/** The pristine data half of the store, shared by creation and tests. */
export function createInitialData() {
  return {
    project: null as Project | null,
    defaultProject: null as Project | null,
    presets: [] as PresetInfo[],
    templates: [] as PedalTemplate[],
    settings: {
      blender_path: null,
      export_dir: null,
      render_projection: "orthographic",
      render_yaw: 0,
      render_pitch: 72,
      render_width: 1200,
      render_height: 900,
      render_quality: "standard",
      render_background: true,
      recent_projects: [] as string[],
    } as Settings,
    blender: { found: false, path: null, error: null } as BlenderInfo,
    exportRoot: "",
    isDesktop: false,
    bootError: null as string | null,
    selection: { kind: "enclosure" } as Selection,
    /** Parts copied with Ctrl+C, kept outside history for Ctrl+V. */
    partClipboard: null as Part[] | null,
    viewMode: "3d" as ViewMode,
    /** Projection of the live 3D preview. */
    projection: "orthographic" as Projection,
    zoom: 1,
    snapEnabled: true,
    /** Millimetre grid and preview dock rulers overlaid on the preview stage. */
    gridRulerEnabled: false,
    orbit: { ...DEFAULT_ORBIT } as Orbit,
    status: { kind: "info", message: "" } as StatusMessage,
    previewMs: null as number | null,
    past: [] as Project[],
    future: [] as Project[],
    gestureBase: null as Project | null,
    lastCoalesceKey: null as string | null,
    lastCoalesceAt: 0,
    savedSnapshot: null as string | null,
    savedProject: null as Project | null,
    savedPath: null as string | null,
    canUndo: false,
    canRedo: false,
    isDirty: false,
    dialog: null as DialogName | null,
    quickAdd: null as QuickAddState | null,
    /** Where the next asset picked from the dialog should land, set by quick add. */
    pendingPlacement: null as StagePoint | null,
    bake: idleBake(),
  };
}

type Derived = Pick<AppState, "canUndo" | "canRedo" | "isDirty">;

/** Content equality matching the old `JSON.stringify` snapshot comparison. */
function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (a === null || b === null || typeof a !== typeof b) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) {
        return false;
      }
    }
    return true;
  }
  if (typeof a === "object") {
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    const keys = Object.keys(left);
    let count = 0;
    for (const key of keys) {
      const value = left[key];
      if (value === undefined) {
        continue;
      }
      count += 1;
      if (!deepEqual(value, right[key])) {
        return false;
      }
    }
    let otherCount = 0;
    for (const key of Object.keys(right)) {
      if (right[key] !== undefined) {
        otherCount += 1;
      }
    }
    return count === otherCount;
  }
  if (typeof a === "number" && !Number.isFinite(a) && !Number.isFinite(b)) {
    // JSON stringifies NaN/Infinity as null, so they compare equal.
    return true;
  }
  return false;
}

function derive(
  state: Pick<AppState, "past" | "future" | "project" | "savedSnapshot" | "savedProject">,
): Derived {
  let isDirty = false;
  if (state.project !== null) {
    if (state.savedProject !== null) {
      isDirty = !deepEqual(state.project, state.savedProject);
    } else if (state.savedSnapshot !== null) {
      // Fallback for callers that only set the serialized snapshot.
      isDirty = JSON.stringify(state.project) !== state.savedSnapshot;
    } else {
      isDirty = true;
    }
  }
  return {
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    isDirty,
  };
}

function validSelection(selection: Selection, project: Project): Selection {
  if (selection.kind === "part") {
    return project.parts.some((part) => part.id === selection.id)
      ? selection
      : { kind: "enclosure" };
  }
  if (selection.kind === "parts") {
    const existing = new Set(project.parts.map((part) => part.id));
    const ids: number[] = [];
    for (const id of selection.ids) {
      if (existing.has(id) && !ids.includes(id)) {
        ids.push(id);
      }
    }
    if (ids.length === 0) {
      return { kind: "enclosure" };
    }
    return ids.length === 1 ? { kind: "part", id: ids[0] } : { kind: "parts", ids };
  }
  if (selection.kind === "label") {
    return project.labels.some((label) => label.id === selection.id)
      ? selection
      : { kind: "enclosure" };
  }
  if (selection.kind === "light") {
    return project.lights.some((light) => light.id === selection.id)
      ? selection
      : { kind: "enclosure" };
  }
  if (selection.kind === "group") {
    return collectGroupIds(project.layers).includes(selection.id)
      ? selection
      : { kind: "enclosure" };
  }
  if (selection.kind === "layers") {
    const partIds = new Set(project.parts.map((part) => part.id));
    const labelIds = new Set(project.labels.map((label) => label.id));
    const lightIds = new Set((project.lights ?? []).map((light) => light.id));
    const groupIds = new Set(collectGroupIds(project.layers));
    const valid: LayerTarget[] = [];
    for (const target of selection.refs) {
      if (target.kind === "enclosure" || target.kind === "background") {
        valid.push(target);
      } else if (target.kind === "part" && partIds.has(target.id)) {
        valid.push(target);
      } else if (target.kind === "label" && labelIds.has(target.id)) {
        valid.push(target);
      } else if (target.kind === "light" && lightIds.has(target.id)) {
        valid.push(target);
      } else if (target.kind === "group" && groupIds.has(target.id)) {
        valid.push(target);
      }
    }
    return selectionFromTargets(valid);
  }
  return selection;
}

/** Selection follow-ups that make adding and removing feel direct. */
function selectionAfterAction(
  action: Action,
  selection: Selection,
  before: Project,
  after: Project,
): Selection {
  let next: Selection = selection;
  switch (action.type) {
    case "addPart": {
      const last = after.parts[after.parts.length - 1];
      if (last) {
        next = { kind: "part", id: last.id };
      }
      break;
    }
    case "addLabel": {
      const last = after.labels[after.labels.length - 1];
      if (last) {
        next = { kind: "label", id: last.id };
      }
      break;
    }
    case "addLight": {
      const last = after.lights[after.lights.length - 1];
      if (last) {
        next = { kind: "light", id: last.id };
      }
      break;
    }
    case "duplicateLight": {
      const known = new Set(before.lights.map((light) => light.id));
      const created = after.lights.find((light) => !known.has(light.id));
      if (created) {
        next = { kind: "light", id: created.id };
      }
      break;
    }
    case "duplicatePart": {
      const known = new Set(before.parts.map((part) => part.id));
      const created = after.parts.find((part) => !known.has(part.id));
      if (created) {
        next = { kind: "part", id: created.id };
      }
      break;
    }
    case "pasteParts": {
      const known = new Set(before.parts.map((part) => part.id));
      const created = after.parts.filter((part) => !known.has(part.id)).map((part) => part.id);
      if (created.length === 1) {
        next = { kind: "part", id: created[0] };
      } else if (created.length > 1) {
        next = { kind: "parts", ids: created };
      }
      break;
    }
    case "duplicateLabel": {
      const known = new Set(before.labels.map((label) => label.id));
      const created = after.labels.find((label) => !known.has(label.id));
      if (created) {
        next = { kind: "label", id: created.id };
      }
      break;
    }
    case "deletePart":
      if (selection.kind === "part" && selection.id === action.id) {
        next = { kind: "enclosure" };
      } else if (selection.kind === "parts" && selection.ids.includes(action.id)) {
        next = { kind: "parts", ids: selection.ids.filter((id) => id !== action.id) };
      }
      break;
    case "deleteLabel":
      if (selection.kind === "label" && selection.id === action.id) {
        next = { kind: "enclosure" };
      }
      break;
    case "deleteLight":
      if (selection.kind === "light" && selection.id === action.id) {
        next = { kind: "enclosure" };
      }
      break;
    case "ungroupLayer": {
      const group = findGroup(before.layers, action.id);
      if (!group) {
        break;
      }
      const children = group.children.map(layerNodeRef);
      if (selection.kind === "group" && selection.id === action.id) {
        next = selectionFromTargets(children);
      } else if (
        selection.kind === "layers" &&
        selection.refs.some((target) => target.kind === "group" && target.id === action.id)
      ) {
        const refs: LayerTarget[] = selection.refs.flatMap((target) =>
          target.kind === "group" && target.id === action.id ? children : [target],
        );
        next = selectionFromTargets(refs);
      }
      break;
    }
    default:
      break;
  }
  return validSelection(next, after);
}

/* Every domain action travels through one promise chain, so the core always
   sees the result of the previous action and responses never land out of order. */
let actionQueue: Promise<unknown> = Promise.resolve();

/* Identifies the live Blender bake independently of the wall clock, so events
   from an earlier run are ignored even if two runs start in the same millisecond. */
let bakeRunCounter = 0;
let activeBakeRun = 0;

function enqueue<T>(task: () => Promise<T> | T): Promise<T> {
  const run = actionQueue.then(task, task);
  actionQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export interface AppState {
  /* Core-backed data */
  project: Project | null;
  defaultProject: Project | null;
  presets: PresetInfo[];
  templates: PedalTemplate[];
  settings: Settings;
  blender: BlenderInfo;
  exportRoot: string;
  isDesktop: boolean;
  bootError: string | null;

  /* View state (never part of history) */
  selection: Selection;
  /** Parts copied with Ctrl+C, kept outside history for Ctrl+V. */
  partClipboard: Part[] | null;
  viewMode: ViewMode;
  projection: Projection;
  zoom: number;
  /** Smart alignment, spacing and angle snapping while dragging parts. */
  snapEnabled: boolean;
  /** Millimetre grid and preview dock rulers overlaid on the preview stage. */
  gridRulerEnabled: boolean;
  /** Orbit angles of the 3D preview, in degrees. */
  orbit: Orbit;
  status: StatusMessage;
  previewMs: number | null;

  /* History and persistence tracking */
  past: Project[];
  future: Project[];
  gestureBase: Project | null;
  lastCoalesceKey: string | null;
  lastCoalesceAt: number;
  savedSnapshot: string | null;
  /** Parsed saved project used for fast dirty checks while editing. */
  savedProject: Project | null;
  savedPath: string | null;

  /* Derived */
  canUndo: boolean;
  canRedo: boolean;
  isDirty: boolean;

  /* Dialogs and Blender bake */
  dialog: DialogName | null;
  quickAdd: QuickAddState | null;
  pendingPlacement: StagePoint | null;
  bake: BakeState;

  /* Actions */
  bootstrap(): Promise<void>;
  refreshBootstrap(): Promise<void>;
  dispatch(action: Action, opts?: DispatchOptions): Promise<void>;
  /**
   * Builds an action from the latest project once earlier queued actions have
   * landed. Used for relative edits such as keyboard nudges, so rapid keys
   * never compute offsets from a stale snapshot.
   */
  applyLatest(
    build: (project: Project) => Action | null,
    opts?: DispatchOptions,
  ): Promise<void>;
  beginGesture(): void;
  gestureAction(action: Action): Promise<void>;
  endGesture(): Promise<void>;
  undo(): void;
  redo(): void;
  select(selection: Selection): void;
  setViewMode(mode: ViewMode): void;
  setProjection(projection: Projection): void;
  setZoom(zoom: number): void;
  setSnapEnabled(enabled: boolean): void;
  setGridRulerEnabled(enabled: boolean): void;
  setOrbit(yaw: number, pitch: number): void;
  resetOrbit(): void;
  setPreviewMs(ms: number | null): void;
  setStatus(kind: StatusKind, message: string): void;
  openDialog(dialog: DialogName): void;
  closeDialog(): void;
  openQuickAdd(quickAdd: QuickAddState): void;
  closeQuickAdd(): void;
  setPendingPlacement(point: StagePoint | null): void;
  /** Starts a new project from a template, or the default pedal when omitted. */
  newProject(template?: PedalTemplate): void;
  saveProject(): Promise<void>;
  saveProjectAs(): Promise<void>;
  /** Opens the file picker, or the project at `path` when given. */
  openProject(path?: string): Promise<void>;
  clearRecentProjects(): Promise<void>;
  updateSettings(
    settings: Settings,
    options?: { closeDialog?: boolean; silent?: boolean },
  ): Promise<void>;
  startBake(): Promise<void>;
  cancelBake(): Promise<void>;
  openFolder(path: string): Promise<void>;
  openFile(path: string): Promise<void>;
}

export const useAppStore = create<AppState>()((set, get) => {
  const update = (partial: Partial<AppState>): void => {
    set((state) => {
      const next = { ...state, ...partial };
      return { ...partial, ...derive(next) };
    });
  };

  const recentSettings = (path: string): Settings => {
    const settings = get().settings;
    const recent = [
      path,
      ...(settings.recent_projects ?? []).filter((candidate) => candidate !== path),
    ].slice(0, RECENT_PROJECTS_LIMIT);
    return { ...settings, recent_projects: recent };
  };

  const persistSettingsQuietly = async (next: Settings): Promise<void> => {
    update({ settings: next });
    try {
      await ipc.saveSettings(next);
    } catch {
      // Keeping the recent list is a convenience; never override the file status.
    }
  };

  const persistProject = async (forceDialog: boolean): Promise<void> => {
    const { project, savedPath } = get();
    if (!project) {
      return;
    }
    const snapshot = JSON.stringify(project);
    try {
      const path = await ipc.saveProject(clone(project), forceDialog ? null : savedPath);
      if (!path) {
        return;
      }
      update({
        savedPath: path,
        savedSnapshot: snapshot,
        savedProject: project,
        status: { kind: "success", message: `Saved to ${path}` },
      });
      await persistSettingsQuietly(recentSettings(path));
    } catch (error) {
      set({ status: { kind: "error", message: toErrorMessage(error) } });
    }
  };

  return {
    ...createInitialData(),

    async bootstrap() {
      set({ bootError: null });
      try {
        const res = await ipc.bootstrap();
        update({
          project: clone(res.project),
          defaultProject: clone(res.project),
          presets: res.presets,
          templates: res.templates ?? [],
          settings: res.settings,
          blender: res.blender,
          exportRoot: res.export_root,
          isDesktop: res.is_desktop,
          bootError: null,
          selection: { kind: "enclosure" },
          viewMode: "3d",
          // Orthographic projection is the default render mode for both preview and export.
          projection: "orthographic",
          zoom: 1,
          orbit: res.view3d ? { ...DEFAULT_ORBIT } : { yaw: 0, pitch: 90 },
          status: { kind: "info", message: "Ready" },
          past: [],
          future: [],
          gestureBase: null,
          lastCoalesceKey: null,
          lastCoalesceAt: 0,
          savedSnapshot: JSON.stringify(res.project),
          savedProject: res.project,
          savedPath: null,
          quickAdd: null,
          pendingPlacement: null,
          // Start the app on the New project picker so the user chooses a
          // template (or the empty enclosure) instead of a prebuilt pedal.
          dialog: "newProject",
        });
      } catch (error) {
        set({ bootError: toErrorMessage(error) });
      }
    },

    async refreshBootstrap() {
      try {
        const res = await ipc.bootstrap();
        const current = get();
        update({
          settings: res.settings,
          blender: res.blender,
          exportRoot: res.export_root,
          presets: res.presets.length > 0 ? res.presets : current.presets,
          templates:
            (res.templates ?? []).length > 0 ? res.templates : current.templates,
        });
      } catch (error) {
        set({ status: { kind: "error", message: toErrorMessage(error) } });
      }
    },

    dispatch(action, opts) {
      return get().applyLatest(() => action, opts);
    },

    applyLatest(build, opts) {
      return enqueue(async () => {
        const project = get().project;
        if (!project) {
          return;
        }
        const action = build(project);
        if (!action) {
          return;
        }
        try {
          const next = await ipc.applyAction(project, action);
          const state = get();
          const now = Date.now();
          const key = opts?.coalesce ?? null;
          let past = state.past;
          let future = state.future;
          let lastCoalesceKey = state.lastCoalesceKey;
          let lastCoalesceAt = state.lastCoalesceAt;

          if (state.gestureBase === null) {
            const continues =
              key !== null &&
              key === state.lastCoalesceKey &&
              now - state.lastCoalesceAt < COALESCE_WINDOW_MS;
            if (continues) {
              lastCoalesceAt = now;
            } else {
              past = [...state.past, clone(project)];
              future = [];
              lastCoalesceKey = key;
              lastCoalesceAt = key !== null ? now : 0;
            }
          }

          update({
            project: next,
            past,
            future,
            lastCoalesceKey,
            lastCoalesceAt,
            selection: selectionAfterAction(action, state.selection, project, next),
          });
        } catch (error) {
          set({ status: { kind: "error", message: toErrorMessage(error) } });
        }
      });
    },

    beginGesture() {
      const state = get();
      if (!state.project || state.gestureBase !== null) {
        return;
      }
      set({ gestureBase: clone(state.project) });
    },

    gestureAction(action) {
      if (get().gestureBase === null) {
        return get().dispatch(action);
      }
      return enqueue(async () => {
        const project = get().project;
        if (!project || get().gestureBase === null) {
          return;
        }
        try {
          const next = await ipc.applyAction(project, action);
          const state = get();
          if (state.gestureBase === null) {
            return;
          }
          update({
            project: next,
            selection: validSelection(state.selection, next),
          });
        } catch (error) {
          set({ status: { kind: "error", message: toErrorMessage(error) } });
        }
      });
    },

    endGesture() {
      if (get().gestureBase === null) {
        return Promise.resolve();
      }
      return enqueue(() => {
        const state = get();
        const base = state.gestureBase;
        if (!base) {
          return;
        }
        const changed = state.project !== null && !deepEqual(state.project, base);
        if (changed) {
          update({
            past: [...state.past, base],
            future: [],
            gestureBase: null,
            lastCoalesceKey: null,
            lastCoalesceAt: 0,
          });
        } else {
          update({ gestureBase: null });
        }
      });
    },

    undo() {
      const state = get();
      if (state.past.length === 0 || !state.project) {
        return;
      }
      const previous = state.past[state.past.length - 1];
      const project = clone(previous);
      update({
        project,
        past: state.past.slice(0, -1),
        future: [...state.future, clone(state.project)],
        selection: validSelection(state.selection, project),
        gestureBase: null,
        lastCoalesceKey: null,
        lastCoalesceAt: 0,
        status: { kind: "info", message: "Undo" },
      });
    },

    redo() {
      const state = get();
      if (state.future.length === 0 || !state.project) {
        return;
      }
      const next = state.future[state.future.length - 1];
      const project = clone(next);
      update({
        project,
        past: [...state.past, clone(state.project)],
        future: state.future.slice(0, -1),
        selection: validSelection(state.selection, project),
        gestureBase: null,
        lastCoalesceKey: null,
        lastCoalesceAt: 0,
        status: { kind: "info", message: "Redo" },
      });
    },

    select(selection) {
      const project = get().project;
      set({ selection: project ? validSelection(selection, project) : selection });
    },

    setViewMode(viewMode) {
      set({ viewMode });
    },

    setProjection(projection) {
      set({ projection });
    },

    setZoom(zoom) {
      set({ zoom: clamp(zoom, MIN_ZOOM, MAX_ZOOM) });
    },
    setSnapEnabled(enabled) {
      set({ snapEnabled: enabled });
    },
    setGridRulerEnabled(enabled) {
      set({ gridRulerEnabled: enabled });
    },
    setOrbit(yaw, pitch) {
      set({ orbit: clampOrbit(yaw, pitch) });
    },
    resetOrbit() {
      set({ orbit: { ...DEFAULT_ORBIT } });
    },

    setPreviewMs(ms) {
      set({ previewMs: ms });
    },

    setStatus(kind, message) {
      set({ status: { kind, message } });
    },

    openDialog(dialog) {
      const state = get();
      set({
        dialog,
        quickAdd: null,
        ...(dialog === "assetPicker" ? {} : { pendingPlacement: null }),
        // Reopening Export after a finished run starts a fresh run instead of
        // showing the stale completion screen. A bake still in progress is kept.
        ...(dialog === "export" && !state.bake.running ? { bake: idleBake() } : {}),
      });
    },

    closeDialog() {
      const state = get();
      set({
        dialog: null,
        pendingPlacement: null,
        ...(state.dialog === "export" && !state.bake.running ? { bake: idleBake() } : {}),
      });
    },

    openQuickAdd(quickAdd) {
      set({ quickAdd });
    },

    closeQuickAdd() {
      set({ quickAdd: null });
    },

    setPendingPlacement(point) {
      set({ pendingPlacement: point });
    },

    newProject(template) {
      const state = get();
      const source = template ? template.project : state.defaultProject;
      if (!source) {
        return;
      }
      update({
        project: clone(source),
        past: [],
        future: [],
        selection: { kind: "enclosure" },
        zoom: 1,
        savedSnapshot: null,
        savedProject: null,
        savedPath: null,
        gestureBase: null,
        lastCoalesceKey: null,
        lastCoalesceAt: 0,
        dialog: null,
        status: {
          kind: "info",
          message: template
            ? `Started a new project from ${template.name}`
            : "Started a new default project",
        },
        quickAdd: null,
        pendingPlacement: null,
      });
    },

    saveProject() {
      return persistProject(false);
    },

    saveProjectAs() {
      return persistProject(true);
    },

    async openProject(path) {
      try {
        const result = await ipc.openProject(path);
        if (!result) {
          return;
        }
        update({
          project: clone(result.project),
          past: [],
          future: [],
          selection: { kind: "enclosure" },
          zoom: 1,
          gestureBase: null,
          lastCoalesceKey: null,
          lastCoalesceAt: 0,
          savedPath: result.path,
          savedSnapshot: JSON.stringify(result.project),
          savedProject: result.project,
          status: { kind: "success", message: `Opened ${result.path}` },
          quickAdd: null,
          pendingPlacement: null,
        });
        await persistSettingsQuietly(recentSettings(result.path));
      } catch (error) {
        set({ status: { kind: "error", message: toErrorMessage(error) } });
      }
    },

    async clearRecentProjects() {
      await persistSettingsQuietly({ ...get().settings, recent_projects: [] });
    },

    async updateSettings(settings, options) {
      try {
        const res = await ipc.saveSettings(settings);
        const closeDialog = options?.closeDialog ?? true;
        update({
          settings: res.settings,
          blender: res.blender,
          exportRoot: res.export_root,
          ...(closeDialog ? { dialog: null } : {}),
          ...(options?.silent
            ? {}
            : { status: { kind: "success", message: SETTINGS_SAVED } }),
        });
      } catch (error) {
        set({ status: { kind: "error", message: toErrorMessage(error) } });
      }
    },

    async startBake() {
      const state = get();
      if (!state.isDesktop) {
        set({ status: { kind: "error", message: DESKTOP_ONLY_EXPORT } });
        return;
      }
      if (state.bake.running) {
        return;
      }
      const project = state.project;
      if (!project) {
        return;
      }

      const runId = ++bakeRunCounter;
      activeBakeRun = runId;
      const startedAt = Date.now();
      set({
        bake: {
          running: true,
          log: [],
          done: null,
          error: null,
          cancelled: false,
          startedAt,
        },
      });

      const isCurrentRun = (current: AppState): boolean =>
        activeBakeRun === runId && current.bake.startedAt === startedAt;

      const onEvent = (event: BakeEvent): void => {
        if (activeBakeRun !== runId) {
          return;
        }
        if (event.type === "progress") {
          set((current) => {
            if (!isCurrentRun(current) || !current.bake.running) {
              return current;
            }
            const log = [...current.bake.log, event.message];
            const trimmed =
              log.length > MAX_BAKE_LOG ? log.slice(log.length - MAX_BAKE_LOG) : log;
            return { bake: { ...current.bake, log: trimmed } };
          });
          return;
        }
        const error = event.error ?? (event.ok ? null : "Export failed");
        const status: StatusMessage = event.cancelled
          ? { kind: "info", message: "Export cancelled." }
          : event.ok
            ? {
                kind: "success",
                message: event.summary
                  ? `Export complete — ${event.summary}`
                  : "Export complete",
              }
            : { kind: "error", message: error ?? "Export failed" };
        set((current) => {
          if (!isCurrentRun(current)) {
            return current;
          }
          return {
            bake: {
              ...current.bake,
              running: false,
              done: event,
              cancelled: event.cancelled,
              error,
            },
            status,
          };
        });
      };

      try {
        // The command only starts the job: it resolves once the Blender
        // process has been spawned (or rejects synchronously when the
        // preflight fails). Progress and the result arrive on the channel,
        // so the bake keeps running after this promise settles.
        await ipc.startBake(clone(project), onEvent);
      } catch (error) {
        const message = toErrorMessage(error);
        set((current) => {
          if (!isCurrentRun(current)) {
            return current;
          }
          return {
            bake: { ...current.bake, running: false, error: message },
            status: { kind: "error", message },
          };
        });
      }
    },

    async cancelBake() {
      try {
        await ipc.cancelBake();
      } catch (error) {
        set({ status: { kind: "error", message: toErrorMessage(error) } });
      }
    },

    async openFolder(path) {
      try {
        await ipc.openFolder(path);
      } catch (error) {
        set({ status: { kind: "error", message: toErrorMessage(error) } });
      }
    },

    async openFile(path) {
      try {
        await ipc.openFile(path);
      } catch (error) {
        set({ status: { kind: "error", message: toErrorMessage(error) } });
      }
    },
  };
});
