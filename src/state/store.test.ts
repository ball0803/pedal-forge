import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Action, BakeEvent, Bootstrap, Project } from "@/lib/types";

vi.mock("@/lib/ipc", () => ({
  ipc: {
    bootstrap: vi.fn(),
    applyAction: vi.fn(),
    pick: vi.fn(),
    renderPreview: vi.fn(),
    startBake: vi.fn(),
    cancelBake: vi.fn(),
    preflight: vi.fn(),
    saveSettings: vi.fn(),
    openFolder: vi.fn(),
    saveProject: vi.fn(),
    openProject: vi.fn(),
  },
}));

import { runCommand } from "@/lib/commands";
import { DEFAULT_ORBIT } from "@/lib/format";
import {
  COALESCE_WINDOW_MS,
  MAX_BAKE_LOG,
  createInitialData,
  useAppStore,
} from "@/state/store";
import {
  controlBake,
  makeBootstrap,
  makeKnob,
  makeLabel,
  makeLight,
  makeProject as makeProjectFixture,
  mocked,
} from "@/test/factories";

/* Fixtures and a controllable in-memory core ------------------------------- */

function makeProject(): Project {
  return makeProjectFixture({
    next_id: 3,
    parts: [
      makeKnob(1),
      makeKnob(2, { kind: "Footswitch", name: "Footswitch", size: 0 }),
    ],
    labels: [makeLabel(1)],
  });
}

function bootstrapPayload(overrides: Partial<Bootstrap> = {}): Bootstrap {
  return makeBootstrap(makeProject(), {
    presets: [
      { name: "1590B", w: 60.5, d: 112, h: 31, corner: 5 },
      { name: "125B", w: 65.5, d: 122, h: 35, corner: 6 },
    ],
    blender: { found: true, path: "/usr/bin/blender", error: null },
    export_root: "/home/test/PedalForge/exports",
    view3d: true,
    ...overrides,
  });
}

async function fakeApply(project: Project, action: Action): Promise<Project> {
  switch (action.type) {
    case "setProjectName":
      return { ...project, name: action.name };
    case "applyPreset":
      return {
        ...project,
        enclosure: { ...project.enclosure, preset: action.preset },
      };
    case "setEnclosure":
      return { ...project, enclosure: { ...project.enclosure, ...action.patch } };
    case "setEnclosureArt":
      return { ...project, enclosure: { ...project.enclosure, art: action.art } };
    case "updateEnclosureArt":
      return {
        ...project,
        enclosure: {
          ...project.enclosure,
          art: project.enclosure.art ? { ...project.enclosure.art, ...action.patch } : null,
        },
      };
    case "clearEnclosureArt":
      return { ...project, enclosure: { ...project.enclosure, art: null } };
    case "addPart": {
      const id = project.next_id;
      const part = makeKnob(id, {
        kind: action.kind,
        name: `New ${action.kind}`,
        size: action.kind === "Knob" ? 18 : 0,
        x: action.x ?? 0,
        z: action.z ?? 0,
      });
      return { ...project, next_id: id + 1, parts: [...project.parts, part] };
    }
    case "addLabel": {
      const id = project.next_id;
      return {
        ...project,
        next_id: id + 1,
        labels: [
          ...project.labels,
          makeLabel(id, { text: "NEW", x: action.x ?? 0, z: action.z ?? -20 }),
        ],
      };
    }
    case "duplicatePart": {
      const source = project.parts.find((part) => part.id === action.id);
      if (!source) {
        return project;
      }
      const id = project.next_id;
      return {
        ...project,
        next_id: id + 1,
        parts: [...project.parts, { ...source, id, x: source.x + 4 }],
      };
    }
    case "deletePart":
      return { ...project, parts: project.parts.filter((part) => part.id !== action.id) };
    case "deleteLabel":
      return { ...project, labels: project.labels.filter((label) => label.id !== action.id) };
    case "movePart":
      return {
        ...project,
        parts: project.parts.map((part) =>
          part.id === action.id ? { ...part, x: action.x, z: action.z } : part,
        ),
      };
    case "updatePart":
      return {
        ...project,
        parts: project.parts.map((part) =>
          part.id === action.id ? { ...part, ...action.patch } : part,
        ),
      };
    case "setComponent":
      return {
        ...project,
        parts: project.parts.map((part) =>
          part.id === action.id ? { ...part, component: action.component } : part,
        ),
      };
    case "resetPartSize":
      return {
        ...project,
        parts: project.parts.map((part) =>
          part.id === action.id
            ? {
                ...part,
                scale: 1,
                pointer_scale: 1,
                size: part.kind === "Knob" ? 17 : part.kind === "Led" ? 8 : part.kind === "Footswitch" ? 28 : 15,
              }
            : part,
        ),
      };
    case "resetAllSizes":
      return {
        ...project,
        parts: project.parts.map((part) => ({
          ...part,
          scale: 1,
          pointer_scale: 1,
          size: part.kind === "Knob" ? 17 : part.kind === "Led" ? 8 : part.kind === "Footswitch" ? 28 : 15,
        })),
      };
    case "addAsset":
    case "addSymbol": {
      const id = project.next_id;
      const part = makeKnob(id, {
        kind: "Asset",
        name: "Asset",
        size: 8,
        x: action.x ?? 0,
        z: action.z ?? 0,
      });
      return { ...project, next_id: id + 1, parts: [...project.parts, part] };
    }
    case "replaceAsset":
      return project;
    case "updateLabel":
      return {
        ...project,
        labels: project.labels.map((label) =>
          label.id === action.id ? { ...label, ...action.patch } : label,
        ),
      };
    case "addLight": {
      const id = project.next_id;
      const light = makeLight(id, {
        kind: action.kind,
        name: `New ${action.kind} light`,
        x: action.x ?? 45,
        z: action.z ?? 55,
      });
      return { ...project, next_id: id + 1, lights: [...project.lights, light] };
    }
    case "duplicateLight": {
      const source = project.lights.find((light) => light.id === action.id);
      if (!source) {
        return project;
      }
      const id = project.next_id;
      return {
        ...project,
        next_id: id + 1,
        lights: [...project.lights, { ...source, id, x: source.x + 5 }],
      };
    }
    case "deleteLight":
      return { ...project, lights: project.lights.filter((light) => light.id !== action.id) };
    case "updateLight":
      return {
        ...project,
        lights: project.lights.map((light) =>
          light.id === action.id ? { ...light, ...action.patch } : light,
        ),
      };
    case "duplicateLabel": {
      const source = project.labels.find((label) => label.id === action.id);
      if (!source) {
        return project;
      }
      const id = project.next_id;
      return {
        ...project,
        next_id: id + 1,
        labels: [...project.labels, { ...source, id, x: source.x + 3, z: source.z + 3 }],
      };
    }
    case "addLayerGroup":
    case "groupLayer":
    case "updateLayerGroup":
    case "ungroupLayer":
    case "deleteLayerGroup":
    case "moveLayer":
    case "updateLayer":
      return project;
  }
  return project;
}

beforeEach(async () => {
  vi.useRealTimers();
  useAppStore.setState(createInitialData());
  mocked.bootstrap.mockReset().mockResolvedValue(bootstrapPayload());
  mocked.applyAction.mockReset().mockImplementation(fakeApply);
  mocked.pick.mockReset();
  mocked.renderPreview.mockReset();
  mocked.startBake.mockReset().mockResolvedValue(undefined);
  mocked.cancelBake.mockReset().mockResolvedValue(undefined);
  mocked.preflight.mockReset();
  mocked.saveSettings.mockReset();
  mocked.openFolder.mockReset().mockResolvedValue(undefined);
  mocked.saveProject.mockReset().mockResolvedValue(null);
  mocked.openProject.mockReset().mockResolvedValue(null);
  await useAppStore.getState().bootstrap();
});

/* Bootstrap ---------------------------------------------------------------- */

describe("bootstrap", () => {
  it("loads the project, presets, settings and pristine defaults", () => {
    const state = useAppStore.getState();
    expect(state.project?.name).toBe("Screamer");
    expect(state.presets).toHaveLength(2);
    expect(state.settings).toEqual({
      blender_path: null,
      export_dir: null,
      render_projection: "orthographic",
      render_yaw: 0,
      render_pitch: 72,
      render_width: 1200,
      render_height: 900,
      render_quality: "standard",
    });
    expect(state.blender).toEqual({ found: true, path: "/usr/bin/blender", error: null });
    expect(state.exportRoot).toBe("/home/test/PedalForge/exports");
    expect(state.isDesktop).toBe(true);
    expect(state.selection).toEqual({ kind: "enclosure" });
    expect(state.isDirty).toBe(false);
    expect(state.canUndo).toBe(false);
    expect(state.canRedo).toBe(false);
    expect(state.past).toEqual([]);
    expect(state.future).toEqual([]);
    expect(state.savedSnapshot).toBe(JSON.stringify(state.project));
    expect(state.dialog).toBe("newProject");
  });

  it("keeps an independent pristine copy for New project", () => {
    const state = useAppStore.getState();
    expect(state.defaultProject).toEqual(state.project);
    expect(state.defaultProject).not.toBe(state.project);
  });

  it("starts in the 3D preview even when the legacy top flag is set", async () => {
    mocked.bootstrap.mockResolvedValueOnce(
      bootstrapPayload({ view3d: false, is_desktop: false, export_root: "" }),
    );
    await useAppStore.getState().bootstrap();
    const state = useAppStore.getState();
    expect(state.viewMode).toBe("3d");
    expect(state.orbit).toEqual({ yaw: 0, pitch: 90 });
    expect(state.projection).toBe("orthographic");
    expect(state.isDesktop).toBe(false);
    expect(state.exportRoot).toBe("");
  });

  it("records a boot error when the bridge fails", async () => {
    useAppStore.setState(createInitialData());
    mocked.bootstrap.mockRejectedValueOnce(new Error("dev bridge is offline"));
    await useAppStore.getState().bootstrap();
    const state = useAppStore.getState();
    expect(state.project).toBeNull();
    expect(state.bootError).toBe("dev bridge is offline");
  });

  it("clears a previous boot error once a retry succeeds", async () => {
    useAppStore.setState(createInitialData());
    mocked.bootstrap.mockRejectedValueOnce("offline");
    await useAppStore.getState().bootstrap();
    expect(useAppStore.getState().bootError).toBe("offline");
    await useAppStore.getState().bootstrap();
    const state = useAppStore.getState();
    expect(state.bootError).toBeNull();
    expect(state.project?.name).toBe("Screamer");
  });
});

/* View modes ---------------------------------------------------------------- */

describe("view modes", () => {
  it("switches between the 3D preview and fast edit without history", () => {
    const store = useAppStore.getState();
    expect(store.viewMode).toBe("3d");

    store.setViewMode("fast");
    expect(useAppStore.getState().viewMode).toBe("fast");

    runCommand("view.preview3d");
    expect(useAppStore.getState().viewMode).toBe("3d");

    runCommand("view.toggle");
    expect(useAppStore.getState().viewMode).toBe("fast");
    runCommand("view.toggle");
    expect(useAppStore.getState().viewMode).toBe("3d");

    runCommand("view.fast");
    expect(useAppStore.getState().viewMode).toBe("fast");

    const state = useAppStore.getState();
    expect(state.past).toHaveLength(0);
    expect(state.future).toHaveLength(0);
    expect(state.canUndo).toBe(false);
  });

  it("toggles the preview grid ruler without touching history", () => {
    expect(useAppStore.getState().gridRulerEnabled).toBe(false);

    runCommand("view.gridRuler");
    expect(useAppStore.getState().gridRulerEnabled).toBe(true);

    runCommand("view.gridRuler");
    expect(useAppStore.getState().gridRulerEnabled).toBe(false);

    const state = useAppStore.getState();
    expect(state.past).toHaveLength(0);
    expect(state.future).toHaveLength(0);
  });
});

describe("quick add", () => {
  it("opens and closes the pointer palette and stores the captured point", () => {
    const store = useAppStore.getState();
    store.openQuickAdd({ x: 120, y: 80, world: { x: 12.5, z: -4 } });
    expect(useAppStore.getState().quickAdd).toEqual({
      x: 120,
      y: 80,
      world: { x: 12.5, z: -4 },
    });
    useAppStore.getState().closeQuickAdd();
    expect(useAppStore.getState().quickAdd).toBeNull();
  });

  it("places a newly added part at the quick-add point in one undo step", async () => {
    await useAppStore.getState().dispatch({
      type: "addPart",
      kind: "Knob",
      x: 12.5,
      z: -8,
    });
    const state = useAppStore.getState();
    const part = state.project?.parts[state.project.parts.length - 1];
    expect(part).toMatchObject({ kind: "Knob", x: 12.5, z: -8 });
    expect(state.selection).toEqual({ kind: "part", id: part?.id });
    expect(state.past).toHaveLength(1);
    state.undo();
    expect(useAppStore.getState().project?.parts).toHaveLength(2);
  });

  it("clears a pending asset placement when the picker closes", () => {
    const store = useAppStore.getState();
    store.setPendingPlacement({ x: 3, z: 4 });
    store.openDialog("assetPicker");
    expect(useAppStore.getState().pendingPlacement).toEqual({ x: 3, z: 4 });
    useAppStore.getState().closeDialog();
    expect(useAppStore.getState().pendingPlacement).toBeNull();
  });
});

/* Scene lights -------------------------------------------------------------- */

describe("scene lights", () => {
  it("adds, updates, duplicates and deletes scene lights with selection follow-ups", async () => {
    const store = useAppStore.getState();
    await store.dispatch({ type: "addLight", kind: "Spot" });
    let state = useAppStore.getState();
    expect(state.project?.lights).toHaveLength(1);
    expect(state.project?.lights[0].kind).toBe("Spot");
    expect(state.selection).toEqual({ kind: "light", id: 3 });
    expect(state.project?.parts).toHaveLength(2);

    await useAppStore.getState().dispatch({
      type: "updateLight",
      id: 3,
      patch: { power: 120, x: -12 },
    });
    state = useAppStore.getState();
    expect(state.project?.lights[0].power).toBe(120);
    expect(state.project?.lights[0].x).toBe(-12);

    await useAppStore.getState().dispatch({ type: "duplicateLight", id: 3 });
    state = useAppStore.getState();
    expect(state.project?.lights).toHaveLength(2);
    expect(state.project?.lights[1].id).toBe(4);
    expect(state.selection).toEqual({ kind: "light", id: 4 });

    runCommand("edit.delete");
    await vi.waitFor(() =>
      expect(useAppStore.getState().project?.lights).toHaveLength(1),
    );
    state = useAppStore.getState();
    expect(state.project?.lights[0].id).toBe(3);
    expect(state.selection).toEqual({ kind: "enclosure" });
  });

  it("duplicates the selected light with Ctrl+D command semantics", async () => {
    await useAppStore.getState().dispatch({ type: "addLight", kind: "Area" });
    runCommand("edit.duplicate");
    await vi.waitFor(() =>
      expect(useAppStore.getState().project?.lights).toHaveLength(2),
    );
    expect(useAppStore.getState().selection).toEqual({ kind: "light", id: 4 });
  });
});

/* Dispatch and history ------------------------------------------------------ */

describe("dispatch", () => {
  it("applies actions, selects new parts and pushes undo history", async () => {
    const store = useAppStore.getState();
    await store.dispatch({ type: "addPart", kind: "Knob" });
    let state = useAppStore.getState();
    expect(state.project?.parts).toHaveLength(3);
    expect(state.project?.parts[2].kind).toBe("Knob");
    expect(state.selection).toEqual({ kind: "part", id: 3 });
    expect(state.past).toHaveLength(1);
    expect(state.canUndo).toBe(true);
    expect(state.isDirty).toBe(true);
    expect(mocked.applyAction).toHaveBeenCalledTimes(1);
  });

  it("selects new labels, duplicated parts and keeps selection after presets", async () => {
    const store = useAppStore.getState();
    await store.dispatch({ type: "addLabel" });
    expect(useAppStore.getState().selection).toEqual({ kind: "label", id: 3 });

    await useAppStore.getState().dispatch({ type: "duplicatePart", id: 1 });
    let state = useAppStore.getState();
    expect(state.selection).toEqual({ kind: "part", id: 4 });
    expect(state.project?.parts.find((part) => part.id === 4)?.x).toBe(4);

    await useAppStore.getState().dispatch({ type: "applyPreset", preset: "125B" });
    state = useAppStore.getState();
    expect(state.project?.enclosure.preset).toBe("125B");
    expect(state.selection).toEqual({ kind: "part", id: 4 });

    await useAppStore.getState().dispatch({
      type: "setEnclosure",
      patch: { material: "Brushed" },
    });
    state = useAppStore.getState();
    expect(state.project?.enclosure.material).toBe("Brushed");
    expect(state.selection).toEqual({ kind: "part", id: 4 });
  });

  it("undoes and redoes, and a new action clears the redo stack", async () => {
    const store = useAppStore.getState();
    await store.dispatch({ type: "addPart", kind: "Led" });
    await useAppStore.getState().dispatch({ type: "setProjectName", name: "Renamed" });
    let state = useAppStore.getState();
    expect(state.past).toHaveLength(2);

    useAppStore.getState().undo();
    state = useAppStore.getState();
    expect(state.project?.name).toBe("Screamer");
    expect(state.project?.parts).toHaveLength(3);
    expect(state.canRedo).toBe(true);
    expect(state.status).toEqual({ kind: "info", message: "Undo" });

    useAppStore.getState().undo();
    state = useAppStore.getState();
    expect(state.project?.parts).toHaveLength(2);
    expect(state.selection).toEqual({ kind: "enclosure" });
    expect(state.canUndo).toBe(false);

    useAppStore.getState().redo();
    state = useAppStore.getState();
    expect(state.project?.parts).toHaveLength(3);
    expect(state.status).toEqual({ kind: "info", message: "Redo" });

    await useAppStore.getState().dispatch({ type: "setProjectName", name: "Fresh" });
    state = useAppStore.getState();
    expect(state.future).toHaveLength(0);
    expect(state.canRedo).toBe(false);
    expect(state.project?.name).toBe("Fresh");
  });

  it("never records selection, zoom, view or dialogs in history", async () => {
    const store = useAppStore.getState();
    store.select({ kind: "part", id: 1 });
    store.setViewMode("3d");
    store.setZoom(2);
    store.setOrbit(50, 40);
    store.openDialog("about");
    store.closeDialog();
    const state = useAppStore.getState();
    expect(state.past).toHaveLength(0);
    expect(state.future).toHaveLength(0);
    expect(state.canUndo).toBe(false);
    expect(state.viewMode).toBe("3d");
    expect(state.zoom).toBe(2);
  });

  it("serialises core calls so each action sees the previous result", async () => {
    const observedPartCounts: number[] = [];
    mocked.applyAction.mockImplementation(async (project, action) => {
      observedPartCounts.push(project.parts.length);
      // The first call is slower, which would reorder results without a queue.
      await new Promise((resolve) => setTimeout(resolve, project.parts.length === 2 ? 20 : 0));
      return fakeApply(project, action);
    });
    const store = useAppStore.getState();
    const first = store.dispatch({ type: "addPart", kind: "Knob" });
    const second = store.dispatch({ type: "addPart", kind: "Led" });
    const third = store.dispatch({ type: "setProjectName", name: "Queued" });
    await Promise.all([first, second, third]);

    expect(observedPartCounts).toEqual([2, 3, 4]);
    const state = useAppStore.getState();
    expect(state.project?.parts.map((part) => part.kind)).toEqual([
      "Knob",
      "Footswitch",
      "Knob",
      "Led",
    ]);
    expect(state.project?.name).toBe("Queued");
    expect(state.past).toHaveLength(3);
  });

  it("builds relative edits from the latest project when keys arrive quickly", async () => {
    // The first call is slow, so a naive handler would compute both nudges from
    // the same snapshot and the second would overwrite the first.
    let first = true;
    mocked.applyAction.mockImplementation(async (project, action) => {
      if (first) {
        first = false;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return fakeApply(project, action);
    });
    const store = useAppStore.getState();
    const nudgeX = store.applyLatest(
      (latest) => {
        const part = latest.parts.find((candidate) => candidate.id === 1);
        return part ? { type: "updatePart", id: 1, patch: { x: part.x + 0.5 } } : null;
      },
      { coalesce: "nudge:1" },
    );
    const nudgeZ = store.applyLatest(
      (latest) => {
        const part = latest.parts.find((candidate) => candidate.id === 1);
        return part ? { type: "updatePart", id: 1, patch: { z: part.z + 2 } } : null;
      },
      { coalesce: "nudge:1" },
    );
    await Promise.all([nudgeX, nudgeZ]);
    const state = useAppStore.getState();
    expect(state.project?.parts[0]).toMatchObject({ x: 0.5, z: 2 });
    // Both nudges share one coalesced undo step.
    expect(state.past).toHaveLength(1);
    state.undo();
    expect(useAppStore.getState().project?.parts[0]).toMatchObject({ x: 0, z: 0 });
  });

  it("skips an edit when the target disappears before it runs", async () => {
    const store = useAppStore.getState();
    const deleteFirst = store.dispatch({ type: "deletePart", id: 2 });
    const skipped = store.applyLatest((latest) => {
      const part = latest.parts.find((candidate) => candidate.id === 2);
      return part ? { type: "movePart", id: part.id, x: 1, z: 1 } : null;
    });
    await Promise.all([deleteFirst, skipped]);
    expect(mocked.applyAction).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().project?.parts).toHaveLength(1);
    expect(useAppStore.getState().past).toHaveLength(1);
  });

  it("reports failures without touching the project or history", async () => {
    const before = useAppStore.getState().project;
    mocked.applyAction.mockRejectedValueOnce("Enclosure preset is unknown");
    await useAppStore.getState().dispatch({ type: "applyPreset", preset: "Nope" });
    const state = useAppStore.getState();
    expect(state.project).toBe(before);
    expect(state.past).toHaveLength(0);
    expect(state.canUndo).toBe(false);
    expect(state.status).toEqual({ kind: "error", message: "Enclosure preset is unknown" });
  });
});

/* Coalescing --------------------------------------------------------------- */

describe("coalesced dispatch", () => {
  it("folds rapid edits with the same key into one undo step", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const store = useAppStore.getState();
    await store.dispatch({ type: "setProjectName", name: "A" }, { coalesce: "project-name" });
    vi.advanceTimersByTime(400);
    await useAppStore.getState().dispatch(
      { type: "setProjectName", name: "AB" },
      { coalesce: "project-name" },
    );
    vi.advanceTimersByTime(400);
    await useAppStore.getState().dispatch(
      { type: "setProjectName", name: "ABC" },
      { coalesce: "project-name" },
    );

    let state = useAppStore.getState();
    expect(state.project?.name).toBe("ABC");
    expect(state.past).toHaveLength(1);
    // Undoing returns to the snapshot taken before the series began.
    state.undo();
    state = useAppStore.getState();
    expect(state.project?.name).toBe("Screamer");
    expect(state.future).toHaveLength(1);
    vi.useRealTimers();
  });

  it("starts a new step for a different key or after the window", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const store = useAppStore.getState();
    await store.dispatch({ type: "setProjectName", name: "A" }, { coalesce: "project-name" });
    vi.advanceTimersByTime(COALESCE_WINDOW_MS - 100);
    await useAppStore.getState().dispatch(
      { type: "updatePart", id: 1, patch: { x: 5 } },
      { coalesce: "part:1:x" },
    );
    expect(useAppStore.getState().past).toHaveLength(2);

    // Same key again, but this time the last edit with it is older than the window.
    await useAppStore.getState().dispatch(
      { type: "updatePart", id: 1, patch: { x: 6 } },
      { coalesce: "part:1:x" },
    );
    expect(useAppStore.getState().past).toHaveLength(2);
    vi.advanceTimersByTime(COALESCE_WINDOW_MS + 1);
    await useAppStore.getState().dispatch(
      { type: "updatePart", id: 1, patch: { x: 7 } },
      { coalesce: "part:1:x" },
    );
    expect(useAppStore.getState().past).toHaveLength(3);
    expect(useAppStore.getState().project?.parts[0].x).toBe(7);

    useAppStore.getState().undo();
    expect(useAppStore.getState().project?.parts[0].x).toBe(6);
    useAppStore.getState().undo();
    expect(useAppStore.getState().project?.parts[0].x).toBe(0);
    useAppStore.getState().undo();
    expect(useAppStore.getState().project?.name).toBe("Screamer");
    vi.useRealTimers();
  });

  it("resets coalescing after a non-coalesced action", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const store = useAppStore.getState();
    await store.dispatch({ type: "setProjectName", name: "A" }, { coalesce: "project-name" });
    await useAppStore.getState().dispatch({ type: "setProjectName", name: "B" });
    await useAppStore.getState().dispatch(
      { type: "setProjectName", name: "C" },
      { coalesce: "project-name" },
    );
    expect(useAppStore.getState().past).toHaveLength(3);
    vi.useRealTimers();
  });
});

/* Gestures ----------------------------------------------------------------- */

describe("gestures", () => {
  it("pushes exactly one snapshot per gesture and undo restores the start", async () => {
    const store = useAppStore.getState();
    store.beginGesture();
    await store.gestureAction({ type: "movePart", id: 1, x: 4, z: 5 });
    await store.gestureAction({ type: "movePart", id: 1, x: 9, z: 12 });

    let state = useAppStore.getState();
    expect(state.project?.parts.find((part) => part.id === 1)).toMatchObject({ x: 9, z: 12 });
    expect(state.past).toHaveLength(0);
    expect(state.gestureBase).not.toBeNull();

    await state.endGesture();
    state = useAppStore.getState();
    expect(state.past).toHaveLength(1);
    expect(state.gestureBase).toBeNull();
    expect(state.project?.parts.find((part) => part.id === 1)).toMatchObject({ x: 9, z: 12 });

    state.undo();
    state = useAppStore.getState();
    expect(state.project?.parts.find((part) => part.id === 1)).toMatchObject({ x: 0, z: 0 });
    expect(state.future).toHaveLength(1);
  });

  it("does not create a snapshot when the gesture changed nothing", async () => {
    const store = useAppStore.getState();
    store.beginGesture();
    await store.endGesture();
    expect(useAppStore.getState().past).toHaveLength(0);
    expect(useAppStore.getState().gestureBase).toBeNull();
  });

  it("treats a gesture action without a gesture as a normal dispatch", async () => {
    await useAppStore.getState().gestureAction({ type: "movePart", id: 1, x: 2, z: 3 });
    const state = useAppStore.getState();
    expect(state.project?.parts[0]).toMatchObject({ x: 2, z: 3 });
    expect(state.past).toHaveLength(1);
    expect(state.canUndo).toBe(true);
  });

  it("waits for queued gesture actions before snapshotting on gesture end", async () => {
    const store = useAppStore.getState();
    store.beginGesture();
    void store.gestureAction({ type: "movePart", id: 1, x: 30, z: 40 });
    const ending = store.endGesture();
    await ending;
    const state = useAppStore.getState();
    expect(state.project?.parts[0]).toMatchObject({ x: 30, z: 40 });
    expect(state.past).toHaveLength(1);
    state.undo();
    expect(useAppStore.getState().project?.parts[0]).toMatchObject({ x: 0, z: 0 });
  });
});

/* Selection validity ------------------------------------------------------- */

describe("selection", () => {
  it("falls back to the enclosure when the selected part is deleted", async () => {
    useAppStore.getState().select({ kind: "part", id: 2 });
    await useAppStore.getState().dispatch({ type: "deletePart", id: 2 });
    const state = useAppStore.getState();
    expect(state.selection).toEqual({ kind: "enclosure" });
    expect(state.canUndo).toBe(true);
    state.undo();
    expect(useAppStore.getState().selection).toEqual({ kind: "enclosure" });
  });

  it("keeps the selected part when a different part is deleted", async () => {
    useAppStore.getState().select({ kind: "part", id: 1 });
    await useAppStore.getState().dispatch({ type: "deletePart", id: 2 });
    expect(useAppStore.getState().selection).toEqual({ kind: "part", id: 1 });
  });

  it("falls back to the enclosure when the selected label is deleted", async () => {
    useAppStore.getState().select({ kind: "label", id: 1 });
    await useAppStore.getState().dispatch({ type: "deleteLabel", id: 1 });
    expect(useAppStore.getState().selection).toEqual({ kind: "enclosure" });
  });

  it("rejects selections that do not exist in the current project", () => {
    useAppStore.getState().select({ kind: "part", id: 999 });
    expect(useAppStore.getState().selection).toEqual({ kind: "enclosure" });
    useAppStore.getState().select({ kind: "label", id: 999 });
    expect(useAppStore.getState().selection).toEqual({ kind: "enclosure" });
    useAppStore.getState().select({ kind: "part", id: 1 });
    expect(useAppStore.getState().selection).toEqual({ kind: "part", id: 1 });
  });
});

/* Files and preferences ---------------------------------------------------- */

describe("project files", () => {
  it("tracks the saved snapshot, dirty state and new projects", async () => {
    mocked.saveProject.mockResolvedValueOnce("/tmp/screamer.pedalforge.json");
    await useAppStore.getState().saveProject();
    let state = useAppStore.getState();
    expect(mocked.saveProject).toHaveBeenCalledTimes(1);
    expect(state.savedPath).toBe("/tmp/screamer.pedalforge.json");
    expect(state.savedSnapshot).toBe(JSON.stringify(state.project));
    expect(state.isDirty).toBe(false);
    expect(state.status).toEqual({
      kind: "success",
      message: "Saved to /tmp/screamer.pedalforge.json",
    });

    await useAppStore.getState().dispatch({ type: "setProjectName", name: "Dirty" });
    expect(useAppStore.getState().isDirty).toBe(true);

    // Saving again reuses the current path without opening a dialog.
    mocked.saveProject.mockResolvedValueOnce("/tmp/screamer.pedalforge.json");
    await useAppStore.getState().saveProject();
    expect(mocked.saveProject).toHaveBeenLastCalledWith(
      expect.any(Object),
      "/tmp/screamer.pedalforge.json",
    );
    state = useAppStore.getState();
    expect(state.isDirty).toBe(false);
    expect(state.savedPath).toBe("/tmp/screamer.pedalforge.json");

    // Save as always asks for a destination and switches the current path.
    await useAppStore.getState().dispatch({ type: "setProjectName", name: "Dirty again" });
    mocked.saveProject.mockResolvedValueOnce("/tmp/copy.pedalforge.json");
    await useAppStore.getState().saveProjectAs();
    expect(mocked.saveProject).toHaveBeenLastCalledWith(expect.any(Object), null);
    state = useAppStore.getState();
    expect(state.isDirty).toBe(false);
    expect(state.savedPath).toBe("/tmp/copy.pedalforge.json");
    expect(state.status).toEqual({
      kind: "success",
      message: "Saved to /tmp/copy.pedalforge.json",
    });

    // Cancelling the save dialog changes nothing.
    await useAppStore.getState().dispatch({ type: "setProjectName", name: "Dirty" });
    mocked.saveProject.mockResolvedValueOnce(null);
    await useAppStore.getState().saveProject();
    state = useAppStore.getState();
    expect(state.isDirty).toBe(true);
    expect(state.savedPath).toBe("/tmp/copy.pedalforge.json");

    useAppStore.getState().select({ kind: "part", id: 1 });
    useAppStore.getState().setZoom(1.8);
    state.newProject();
    state = useAppStore.getState();
    expect(state.project?.name).toBe("Screamer");
    expect(state.project?.parts).toHaveLength(2);
    expect(state.past).toHaveLength(0);
    expect(state.future).toHaveLength(0);
    expect(state.canUndo).toBe(false);
    expect(state.selection).toEqual({ kind: "enclosure" });
    expect(state.zoom).toBe(1);
    expect(state.savedSnapshot).toBeNull();
    expect(state.savedPath).toBeNull();
    expect(state.isDirty).toBe(true);
    expect(state.status).toEqual({
      kind: "info",
      message: "Started a new default project",
    });
  });

  it("starts a project from a template and opens the picker from New project", () => {
    const templateProject = { ...makeProject(), name: "overdrive" };
    const template = {
      id: "overdrive",
      name: "Overdrive",
      description: "A three-knob drive.",
      project: templateProject,
    };
    useAppStore.setState({ dialog: "newProject" });
    useAppStore.getState().newProject(template);
    let state = useAppStore.getState();
    expect(state.project?.name).toBe("overdrive");
    expect(state.project).not.toBe(templateProject);
    expect(state.project?.parts).toHaveLength(2);
    expect(state.dialog).toBeNull();
    expect(state.past).toHaveLength(0);
    expect(state.future).toHaveLength(0);
    expect(state.selection).toEqual({ kind: "enclosure" });
    expect(state.zoom).toBe(1);
    expect(state.savedSnapshot).toBeNull();
    expect(state.savedPath).toBeNull();
    expect(state.status).toEqual({
      kind: "info",
      message: "Started a new project from Overdrive",
    });

    useAppStore.getState().setZoom(1.5);
    runCommand("file.new");
    state = useAppStore.getState();
    expect(state.dialog).toBe("newProject");
  });

  it("reports save failures as an error status without marking the project saved", async () => {
    mocked.saveProject.mockRejectedValueOnce(new Error("disk is full"));
    await useAppStore.getState().saveProject();
    const state = useAppStore.getState();
    expect(state.savedSnapshot).toBe(JSON.stringify(state.project));
    expect(state.savedPath).toBeNull();
    expect(state.status).toEqual({ kind: "error", message: "disk is full" });
  });

  it("opens a project as a clean slate", async () => {
    await useAppStore.getState().dispatch({ type: "setProjectName", name: "Dirty" });
    useAppStore.getState().select({ kind: "part", id: 1 });
    useAppStore.getState().setZoom(2);

    const opened = makeProject();
    opened.name = "Opened";
    opened.parts = [makeKnob(1, { name: "Volume" })];
    mocked.openProject.mockResolvedValueOnce({ project: opened, path: "/tmp/opened.json" });
    await useAppStore.getState().openProject();

    const state = useAppStore.getState();
    expect(state.project?.name).toBe("Opened");
    expect(state.past).toHaveLength(0);
    expect(state.future).toHaveLength(0);
    expect(state.selection).toEqual({ kind: "enclosure" });
    expect(state.zoom).toBe(1);
    expect(state.savedPath).toBe("/tmp/opened.json");
    expect(state.savedSnapshot).toBe(JSON.stringify(opened));
    expect(state.isDirty).toBe(false);
    expect(state.status.kind).toBe("success");
  });

  it("opens a recent project by path and moves it to the front", async () => {
    const settings = useAppStore.getState().settings;
    useAppStore.setState({
      settings: {
        ...settings,
        recent_projects: ["/tmp/a.json", "/tmp/b.json"],
      },
    });
    const opened = makeProject();
    opened.name = "Recent";
    mocked.openProject.mockResolvedValueOnce({ project: opened, path: "/tmp/b.json" });
    await useAppStore.getState().openProject("/tmp/b.json");

    expect(mocked.openProject).toHaveBeenCalledWith("/tmp/b.json");
    const state = useAppStore.getState();
    expect(state.project?.name).toBe("Recent");
    expect(state.settings.recent_projects).toEqual(["/tmp/b.json", "/tmp/a.json"]);
    expect(mocked.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({ recent_projects: ["/tmp/b.json", "/tmp/a.json"] }),
    );
  });

  it("caps recent projects and keeps the most recent save first", async () => {
    const settings = useAppStore.getState().settings;
    const seeded = Array.from({ length: 8 }, (_, index) => `/tmp/${index}.json`);
    useAppStore.setState({ settings: { ...settings, recent_projects: seeded } });
    mocked.saveProject.mockResolvedValueOnce("/tmp/3.json");
    await useAppStore.getState().saveProject();

    const recent = useAppStore.getState().settings.recent_projects ?? [];
    expect(recent).toHaveLength(8);
    expect(recent[0]).toBe("/tmp/3.json");
    expect(recent.filter((path) => path === "/tmp/3.json")).toHaveLength(1);
  });

  it("clears recent projects", async () => {
    const settings = useAppStore.getState().settings;
    useAppStore.setState({
      settings: { ...settings, recent_projects: ["/tmp/a.json", "/tmp/b.json"] },
    });
    await useAppStore.getState().clearRecentProjects();
    expect(useAppStore.getState().settings.recent_projects).toEqual([]);
    expect(mocked.saveSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ recent_projects: [] }),
    );
  });

  it("keeps the current project when the open dialog is cancelled", async () => {
    await useAppStore.getState().dispatch({ type: "setProjectName", name: "Mine" });
    mocked.openProject.mockResolvedValueOnce(null);
    await useAppStore.getState().openProject();
    expect(useAppStore.getState().project?.name).toBe("Mine");
  });

  it("reports open failures as an error status", async () => {
    mocked.openProject.mockRejectedValueOnce("That file is not a Pedal Forge project.");
    await useAppStore.getState().openProject();
    const state = useAppStore.getState();
    expect(state.project?.name).toBe("Screamer");
    expect(state.status).toEqual({
      kind: "error",
      message: "That file is not a Pedal Forge project.",
    });
  });
});

describe("preferences", () => {
  it("saves preferences without overwriting the in-progress project", async () => {
    await useAppStore.getState().dispatch({ type: "setProjectName", name: "Work in progress" });
    useAppStore.getState().openDialog("settings");
    mocked.saveSettings.mockResolvedValueOnce(
      bootstrapPayload({
        project: makeProject(),
        settings: {
          blender_path: "/opt/blender",
          export_dir: "/data/exports",
          render_projection: "orthographic",
          render_yaw: 0,
          render_pitch: 72,
          render_width: 1200,
          render_height: 900,
          render_quality: "standard",
        },
        blender: { found: true, path: "/opt/blender", error: null },
        export_root: "/data/exports",
      }),
    );
    await useAppStore.getState().updateSettings({
      blender_path: "/opt/blender",
      export_dir: null,
      render_projection: "orthographic",
      render_yaw: 0,
      render_pitch: 72,
      render_width: 1200,
      render_height: 900,
      render_quality: "standard",
    });
    const state = useAppStore.getState();
    expect(mocked.saveSettings).toHaveBeenCalledWith({
      blender_path: "/opt/blender",
      export_dir: null,
      render_projection: "orthographic",
      render_yaw: 0,
      render_pitch: 72,
      render_width: 1200,
      render_height: 900,
      render_quality: "standard",
    });
    expect(state.project?.name).toBe("Work in progress");
    expect(state.settings).toEqual({
      blender_path: "/opt/blender",
      export_dir: "/data/exports",
      render_projection: "orthographic",
      render_yaw: 0,
      render_pitch: 72,
      render_width: 1200,
      render_height: 900,
      render_quality: "standard",
    });
    expect(state.blender).toEqual({ found: true, path: "/opt/blender", error: null });
    expect(state.exportRoot).toBe("/data/exports");
    expect(state.dialog).toBeNull();
    expect(state.status).toEqual({ kind: "success", message: "Preferences saved" });
  });

  it("keeps the dialog open and reports an error when saving fails", async () => {
    useAppStore.getState().openDialog("settings");
    mocked.saveSettings.mockRejectedValueOnce(new Error("permission denied"));
    await useAppStore.getState().updateSettings({
      blender_path: null,
      export_dir: null,
      render_projection: "perspective",
      render_yaw: 0,
      render_pitch: 72,
      render_width: 1200,
      render_height: 900,
      render_quality: "standard",
    });
    const state = useAppStore.getState();
    expect(state.dialog).toBe("settings");
    expect(state.status).toEqual({ kind: "error", message: "permission denied" });
  });

  it("refreshes presets and Blender info without touching the project", async () => {
    await useAppStore.getState().dispatch({ type: "setProjectName", name: "Keep me" });
    const before = useAppStore.getState().project;
    mocked.bootstrap.mockResolvedValueOnce(
      bootstrapPayload({
        project: makeProject(),
        settings: {
          blender_path: null,
          export_dir: "/elsewhere",
          render_projection: "perspective",
          render_yaw: 0,
          render_pitch: 72,
          render_width: 1200,
          render_height: 900,
          render_quality: "standard",
        },
        blender: { found: false, path: null, error: "Blender 4.5+ was not found" },
        export_root: "/elsewhere",
        presets: [],
      }),
    );
    await useAppStore.getState().refreshBootstrap();
    const state = useAppStore.getState();
    expect(state.project).toBe(before);
    expect(state.blender.found).toBe(false);
    expect(state.exportRoot).toBe("/elsewhere");
    expect(state.settings.export_dir).toBe("/elsewhere");
    expect(state.presets).toHaveLength(2);
  });
});

/* View state --------------------------------------------------------------- */

describe("view state", () => {
  it("clamps zoom between 50% and 250%", () => {
    useAppStore.getState().setZoom(9);
    expect(useAppStore.getState().zoom).toBe(2.5);
    useAppStore.getState().setZoom(0.1);
    expect(useAppStore.getState().zoom).toBe(0.5);
    useAppStore.getState().setZoom(1.25);
    expect(useAppStore.getState().zoom).toBe(1.25);
  });
  it("orbits the 3D preview within the camera limits and resets to the default angle", () => {
    useAppStore.getState().setOrbit(400, 200);
    expect(useAppStore.getState().orbit).toEqual({ yaw: 40, pitch: 90 });
    useAppStore.getState().setOrbit(-100, -200);
    expect(useAppStore.getState().orbit).toEqual({ yaw: -100, pitch: -90 });
    useAppStore.getState().resetOrbit();
    expect(useAppStore.getState().orbit).toEqual({ ...DEFAULT_ORBIT });
    // Orbiting is view state: it is never recorded in the undo history.
    expect(useAppStore.getState().past).toHaveLength(0);
    expect(useAppStore.getState().future).toHaveLength(0);
  });

  it("switches the live 3D preview projection without touching history", () => {
    expect(useAppStore.getState().projection).toBe("orthographic");
    useAppStore.getState().setProjection("perspective");
    expect(useAppStore.getState().projection).toBe("perspective");
    expect(useAppStore.getState().past).toHaveLength(0);
    expect(useAppStore.getState().future).toHaveLength(0);
    useAppStore.getState().setProjection("orthographic");
    expect(useAppStore.getState().projection).toBe("orthographic");
  });

  it("tracks dialogs, status and the preview render time", () => {
    const store = useAppStore.getState();
    store.openDialog("export");
    expect(useAppStore.getState().dialog).toBe("export");
    useAppStore.getState().openDialog("shortcuts");
    expect(useAppStore.getState().dialog).toBe("shortcuts");
    useAppStore.getState().closeDialog();
    expect(useAppStore.getState().dialog).toBeNull();

    useAppStore.getState().setStatus("success", "All good");
    expect(useAppStore.getState().status).toEqual({ kind: "success", message: "All good" });

    useAppStore.getState().setPreviewMs(34);
    expect(useAppStore.getState().previewMs).toBe(34);
  });

  it("resets a finished export when the dialog closes or reopens", () => {
    const finished = {
      running: false,
      log: ["done"],
      done: {
        type: "done" as const,
        ok: true,
        out_dir: "/exports/screamer",
        summary: "12 files · 48 MB",
        zip_path: null,
        files: [],
        error: null,
        cancelled: false,
      },
      error: null,
      cancelled: false,
      startedAt: 123,
    };
    useAppStore.setState({ dialog: "export", bake: finished });
    useAppStore.getState().closeDialog();
    expect(useAppStore.getState().bake).toEqual({
      running: false,
      log: [],
      done: null,
      error: null,
      cancelled: false,
      startedAt: null,
    });

    // Reopening after a run that finished while the dialog was closed resets too.
    useAppStore.setState({ bake: finished });
    useAppStore.getState().openDialog("export");
    expect(useAppStore.getState().bake.done).toBeNull();
  });

  it("keeps a running export when the dialog closes or reopens", () => {
    const running = {
      running: true,
      log: ["Rendering"],
      done: null,
      error: null,
      cancelled: false,
      startedAt: 456,
    };
    useAppStore.setState({ dialog: "export", bake: running });
    useAppStore.getState().closeDialog();
    expect(useAppStore.getState().bake).toEqual(running);
    useAppStore.getState().openDialog("export");
    expect(useAppStore.getState().bake).toEqual(running);
  });

  it("opens folders through the bridge and reports failures", async () => {
    await useAppStore.getState().openFolder("/home/test/PedalForge/exports");
    expect(mocked.openFolder).toHaveBeenCalledWith("/home/test/PedalForge/exports");

    mocked.openFolder.mockRejectedValueOnce(new Error("no file manager"));
    await useAppStore.getState().openFolder("/missing");
    expect(useAppStore.getState().status).toEqual({
      kind: "error",
      message: "no file manager",
    });
  });
});

/* Blender bake ------------------------------------------------------------- */

const doneOk: BakeEvent = {
  type: "done",
  ok: true,
  out_dir: "/home/test/PedalForge/exports/screamer",
  summary: "12 files · 48 MB",
  zip_path: "/home/test/PedalForge/exports/screamer/screamer-assets.zip",
  files: [
    { path: "pedal-hero.png", bytes: 2048 },
    { path: "sprites/knob-01.png", bytes: 1024 },
  ],
  error: null,
  cancelled: false,
};

describe("startBake", () => {
  it("refuses path-traced export outside the desktop application", async () => {
    useAppStore.setState({ isDesktop: false });
    await useAppStore.getState().startBake();
    expect(mocked.startBake).not.toHaveBeenCalled();
    const state = useAppStore.getState();
    expect(state.bake.running).toBe(false);
    expect(state.status).toEqual({
      kind: "error",
      message: "Path-traced export runs in the desktop application.",
    });
  });

  it("streams progress, caps the log at 200 lines and records a successful result", async () => {
    const control = controlBake(true);
    const pending = useAppStore.getState().startBake();
    let state = useAppStore.getState();
    expect(mocked.startBake).toHaveBeenCalledTimes(1);
    expect(control.project).toEqual(state.project);
    expect(control.project).not.toBe(state.project);
    expect(state.bake.running).toBe(true);
    expect(state.bake.startedAt).not.toBeNull();
    expect(state.bake.log).toEqual([]);
    expect(state.bake.done).toBeNull();

    // A second start while running is ignored.
    await useAppStore.getState().startBake();
    expect(mocked.startBake).toHaveBeenCalledTimes(1);

    for (let index = 0; index < MAX_BAKE_LOG + 60; index += 1) {
      control.emit?.({ type: "progress", message: `step ${index}` });
    }
    state = useAppStore.getState();
    expect(state.bake.log).toHaveLength(MAX_BAKE_LOG);
    expect(state.bake.log[0]).toBe("step 60");
    expect(state.bake.log[MAX_BAKE_LOG - 1]).toBe(`step ${MAX_BAKE_LOG + 59}`);
    expect(state.bake.running).toBe(true);

    control.emit?.(doneOk);
    state = useAppStore.getState();
    expect(state.bake.running).toBe(false);
    expect(state.bake.done).toEqual(doneOk);
    expect(state.bake.cancelled).toBe(false);
    expect(state.bake.error).toBeNull();
    expect(state.status).toEqual({
      kind: "success",
      message: "Export complete — 12 files · 48 MB",
    });

    control.finish?.();
    await pending;
    expect(useAppStore.getState().bake.running).toBe(false);
  });

  it("records a cancelled export as an informational status", async () => {
    const control = controlBake(true);
    const pending = useAppStore.getState().startBake();
    control.emit?.({ type: "progress", message: "Rendering hero pass" });
    control.emit?.({
      type: "done",
      ok: false,
      out_dir: null,
      summary: null,
      zip_path: null,
      files: [],
      error: null,
      cancelled: true,
    });
    const state = useAppStore.getState();
    expect(state.bake.running).toBe(false);
    expect(state.bake.cancelled).toBe(true);
    expect(state.bake.done?.cancelled).toBe(true);
    expect(state.status).toEqual({ kind: "info", message: "Export cancelled." });
    control.finish?.();
    await pending;
  });

  it("records a failed export with its error message", async () => {
    const control = controlBake(true);
    const pending = useAppStore.getState().startBake();
    control.emit?.({ type: "progress", message: "Loading Blender scene" });
    control.emit?.({
      type: "done",
      ok: false,
      out_dir: null,
      summary: null,
      zip_path: null,
      files: [],
      error: "Blender exited with code 1",
      cancelled: false,
    });
    const state = useAppStore.getState();
    expect(state.bake.running).toBe(false);
    expect(state.bake.cancelled).toBe(false);
    expect(state.bake.error).toBe("Blender exited with code 1");
    expect(state.status).toEqual({ kind: "error", message: "Blender exited with code 1" });
    control.finish?.();
    await pending;
  });

  it("falls back to a generic failure when the core reports none", async () => {
    const control = controlBake(true);
    const pending = useAppStore.getState().startBake();
    control.emit?.({
      type: "done",
      ok: false,
      out_dir: null,
      summary: null,
      zip_path: null,
      files: [],
      error: null,
      cancelled: false,
    });
    const state = useAppStore.getState();
    expect(state.bake.error).toBe("Export failed");
    expect(state.status).toEqual({ kind: "error", message: "Export failed" });
    control.finish?.();
    await pending;
  });

  it("surfaces a synchronous start rejection", async () => {
    mocked.startBake.mockRejectedValueOnce(new Error("Blender 4.5+ was not found"));
    await useAppStore.getState().startBake();
    const state = useAppStore.getState();
    expect(state.bake.running).toBe(false);
    expect(state.bake.done).toBeNull();
    expect(state.bake.error).toBe("Blender 4.5+ was not found");
    expect(state.status).toEqual({ kind: "error", message: "Blender 4.5+ was not found" });
  });

  it("stays running after the start command resolves until a result arrives", async () => {
    const control = controlBake(true);
    await useAppStore.getState().startBake();
    let state = useAppStore.getState();
    expect(state.bake.running).toBe(true);
    expect(state.bake.error).toBeNull();
    expect(state.bake.done).toBeNull();
    control.emit?.({ type: "progress", message: "Still rendering" });
    state = useAppStore.getState();
    expect(state.bake.running).toBe(true);
    expect(state.bake.log).toEqual(["Still rendering"]);
    control.emit?.(doneOk);
    state = useAppStore.getState();
    expect(state.bake.running).toBe(false);
    expect(state.bake.done).toEqual(doneOk);
  });

  it("ignores events from a stale bake run", async () => {
    const first = controlBake(true);
    await useAppStore.getState().startBake();
    const staleEmit = first.emit;
    first.emit?.({
      type: "done",
      ok: true,
      out_dir: "/old",
      summary: "old",
      zip_path: null,
      files: [],
      error: null,
      cancelled: false,
    });

    const second = controlBake(true);
    await useAppStore.getState().startBake();
    const startedAt = useAppStore.getState().bake.startedAt;
    // Replaying the first run's callback must not disturb the new bake.
    staleEmit?.({ type: "progress", message: "stale line" });
    staleEmit?.(doneOk);
    const state = useAppStore.getState();
    expect(state.bake.startedAt).toBe(startedAt);
    expect(state.bake.log).toEqual([]);
    expect(state.bake.running).toBe(true);
    second.emit?.(doneOk);
    expect(useAppStore.getState().bake.running).toBe(false);
  });

  it("cancels through the bridge and reports cancel failures", async () => {
    const control = controlBake(true);
    const pending = useAppStore.getState().startBake();
    await useAppStore.getState().cancelBake();
    expect(mocked.cancelBake).toHaveBeenCalledTimes(1);
    mocked.cancelBake.mockRejectedValueOnce(new Error("nothing to cancel"));
    await useAppStore.getState().cancelBake();
    expect(useAppStore.getState().status).toEqual({
      kind: "error",
      message: "nothing to cancel",
    });
    control.finish?.();
    await pending;
  });
});
