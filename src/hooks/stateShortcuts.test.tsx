import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { Action, Part, Project } from "@/lib/types";
import { DEFAULT_BACKGROUND } from "@/lib/background";
import { useKeyboard } from "@/hooks/useKeyboard";
import { createInitialData, useAppStore } from "@/state/store";

vi.mock("@/lib/ipc", () => ({
  ipc: {
    applyAction: vi.fn(),
  },
}));

import { ipc } from "@/lib/ipc";

const mockedApply = vi.mocked(ipc.applyAction);

function makePart(id: number, overrides: Partial<Part> = {}): Part {
  return {
    id,
    kind: "Knob",
    name: `Part ${id}`,
    x: 0,
    z: 0,
    size: 18,
    style: 0,
    finish: "Brass",
    color: [0.1, 0.1, 0.1],
    aux_color: [0.9, 0.9, 0.9],
    on: false,
    side: 0,
    value: 0.5,
    component: "",
    embed: 0,
    scale: 1,
    pointer_scale: 1,
    cap_top_color: true,
    color_metallic: 0,
    color_roughness: 0.36,
    aux_metallic: 0,
    aux_roughness: 0.4,
    rotation: 0,
    asset_data: "",
    asset_aspect: 1,
    indicator_style: 0,
    dial_scale_style: 0,
    dial_scale_steps: 10,
    dial_scale_labels: true,
    dial_scale_size: 1,
    dial_scale_color: null,
    fader_scale_style: 0,
    fader_scale_steps: 10,
    fader_scale_labels: true,
    fader_scale_size: 1,
    fader_scale_color: null,
    visible: true,
    locked: false,
    color_tag: 0,
    ...overrides,
  };
}

function makeProject(parts: Part[]): Project {
  return {
    schema_version: 1,
    next_id: 10,
    name: "State test",
    enclosure: {
      preset: "1590B",
      w: 60.5,
      d: 112,
      h: 31,
      corner: 5,
      material: "Powder",
      color: [0.05, 0.06, 0.08],
      screws: true,
    },
    background: { ...DEFAULT_BACKGROUND },
    parts,
    labels: [],
    lights: [],
    layers: [],
  };
}

function Harness() {
  useKeyboard();
  return null;
}

beforeEach(() => {
  cleanup();
  useAppStore.setState({
    ...createInitialData(),
    project: makeProject([
      makePart(1, { kind: "Toggle", name: "Toggle", on: false }),
      makePart(2, { kind: "Led", name: "LED", on: true }),
      makePart(3, { kind: "Slider", name: "Fader", component: "slidepot-60mm-alps", value: 0.5 }),
      makePart(4, { kind: "Knob", name: "Gain", value: 0.4 }),
    ]),
    viewMode: "fast",
  });
  mockedApply.mockReset().mockImplementation(async (project, action: Action) => {
    if (action.type === "updatePart") {
      return {
        ...project,
        parts: project.parts.map((part) =>
          part.id === action.id ? { ...part, ...action.patch } : part,
        ),
      };
    }
    if (action.type === "updateParts") {
      return {
        ...project,
        parts: project.parts.map((part) => {
          const update = action.updates.find((entry) => entry.id === part.id);
          return update ? { ...part, ...update.patch } : part;
        }),
      };
    }
    return project;
  });
});

afterEach(() => {
  cleanup();
});

describe("state keyboard shortcuts", () => {
  it("toggles every selected switch, LED and footswitch with Space", async () => {
    useAppStore.setState({ selection: { kind: "parts", ids: [1, 2, 3, 4] } });
    render(<Harness />);

    fireEvent.keyDown(window, { key: " ", code: "Space" });

    await waitFor(() => expect(mockedApply).toHaveBeenCalledTimes(1));
    const action = mockedApply.mock.calls[0][1];
    expect(action.type).toBe("updateParts");
    if (action.type === "updateParts") {
      expect(action.updates).toEqual([
        { id: 1, patch: { on: true } },
        { id: 2, patch: { on: false } },
      ]);
    }
    await waitFor(() => {
      const parts = useAppStore.getState().project?.parts ?? [];
      expect(parts.find((part) => part.id === 1)?.on).toBe(true);
      expect(parts.find((part) => part.id === 2)?.on).toBe(false);
    });
  });

  it("toggles a Part group's switch and LED together with Space", async () => {
    const project = makeProject([
      makePart(1, { kind: "Footswitch", name: "Footswitch", on: false }),
      makePart(2, { kind: "Led", name: "Status LED", on: false }),
    ]);
    project.layers = [
      {
        kind: "group",
        group: {
          id: 10,
          group_type: "part",
          name: "Footswitch + status LED",
          collapsed: false,
          visible: true,
          locked: false,
          color_tag: 0,
          children: [
            { kind: "part", id: 1 },
            { kind: "part", id: 2 },
          ],
        },
      },
    ];
    useAppStore.setState({ project, selection: { kind: "group", id: 10 } });
    render(<Harness />);

    fireEvent.keyDown(window, { key: " ", code: "Space" });

    await waitFor(() => expect(mockedApply).toHaveBeenCalledTimes(1));
    expect(mockedApply.mock.calls[0][1]).toEqual({
      type: "updateParts",
      updates: [
        { id: 1, patch: { on: true } },
        { id: 2, patch: { on: true } },
      ],
    });
    await waitFor(() => {
      const parts = useAppStore.getState().project?.parts ?? [];
      expect(parts.find((part) => part.id === 1)?.on).toBe(true);
      expect(parts.find((part) => part.id === 2)?.on).toBe(true);
    });
  });

  it("adjusts a knob inside a selected Part group with left/right arrows", async () => {
    const project = makeProject([
      makePart(4, { kind: "Knob", name: "Gain", value: 0.4 }),
    ]);
    project.layers = [
      {
        kind: "group",
        group: {
          id: 10,
          group_type: "part",
          name: "Gain",
          collapsed: false,
          visible: true,
          locked: false,
          color_tag: 0,
          children: [{ kind: "part", id: 4 }],
        },
      },
    ];
    useAppStore.setState({ project, selection: { kind: "group", id: 10 } });
    render(<Harness />);

    fireEvent.keyDown(window, { key: "ArrowRight" });

    await waitFor(() => expect(mockedApply).toHaveBeenCalledTimes(1));
    const action = mockedApply.mock.calls[0][1];
    expect(action).toMatchObject({ type: "updatePart", id: 4 });
    if (action.type === "updatePart") {
      expect(action.patch.value).toBeCloseTo(0.45, 3);
    }
  });

  it("does not toggle locked parts with Space", () => {
    const project = makeProject([
      makePart(1, { kind: "Toggle", on: false, locked: true }),
    ]);
    useAppStore.setState({ project, selection: { kind: "part", id: 1 } });
    render(<Harness />);

    fireEvent.keyDown(window, { key: " ", code: "Space" });

    expect(mockedApply).not.toHaveBeenCalled();
  });

  it("adjusts a selected slider with left/right arrows instead of nudging it", async () => {
    useAppStore.setState({ selection: { kind: "part", id: 3 } });
    render(<Harness />);

    fireEvent.keyDown(window, { key: "ArrowRight" });
    await waitFor(() => expect(mockedApply).toHaveBeenCalledTimes(1));
    let action = mockedApply.mock.calls[0][1];
    expect(action).toMatchObject({ type: "updatePart", id: 3 });
    if (action.type === "updatePart") {
      expect(action.patch.value).toBeCloseTo(0.55, 3);
    }
    await waitFor(() =>
      expect(
        useAppStore.getState().project?.parts.find((part) => part.id === 3)?.value,
      ).toBeCloseTo(0.55, 3),
    );

    fireEvent.keyDown(window, { key: "ArrowLeft", shiftKey: true });
    await waitFor(() => expect(mockedApply).toHaveBeenCalledTimes(2));
    action = mockedApply.mock.calls[1][1];
    expect(action).toMatchObject({ type: "updatePart", id: 3 });
    if (action.type === "updatePart") {
      expect(action.patch.value).toBeCloseTo(0.35, 3);
    }
  });

  it("adjusts a selected knob with left/right arrows", async () => {
    useAppStore.setState({ selection: { kind: "part", id: 4 } });
    render(<Harness />);

    fireEvent.keyDown(window, { key: "ArrowRight" });

    await waitFor(() => expect(mockedApply).toHaveBeenCalledTimes(1));
    const action = mockedApply.mock.calls[0][1];
    expect(action).toMatchObject({ type: "updatePart", id: 4 });
    if (action.type === "updatePart") {
      expect(action.patch.value).toBeCloseTo(0.45, 3);
    }
  });
});
