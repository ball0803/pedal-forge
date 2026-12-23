import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { Action, Part, Project } from "@/lib/types";
import { createInitialData, useAppStore } from "@/state/store";
import {
  Harness,
  makePart as makePartFixture,
  makeProject as makeProjectFixture,
  mockedApply,
} from "@/test/factories";

vi.mock("@/lib/ipc", () => ({
  ipc: {
    applyAction: vi.fn(),
  },
}));

function makePart(id: number, overrides: Partial<Part> = {}): Part {
  return makePartFixture(id, { name: `Part ${id}`, ...overrides });
}

function makeProject(parts: Part[]): Project {
  return makeProjectFixture({ next_id: 10, name: "State test", parts });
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
