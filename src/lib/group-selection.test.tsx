import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import type { Action, Part, Project } from "@/lib/types";
import { DEFAULT_BACKGROUND } from "@/lib/background";

vi.mock("@/lib/ipc", () => ({
  ipc: {
    applyAction: vi.fn(),
  },
}));

import { ipc } from "@/lib/ipc";
import { commandDisabledReason, groupSelection } from "@/lib/commands";
import { findGroup, selectionTargets } from "@/lib/layers";
import { useKeyboard } from "@/hooks/useKeyboard";
import { createInitialData, useAppStore } from "@/state/store";

const mockedApply = vi.mocked(ipc.applyAction);

function makePart(id: number, name: string): Part {
  return {
    id,
    kind: "Knob",
    name,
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
  };
}

function makeProject(): Project {
  return {
    schema_version: 1,
    next_id: 3,
    name: "Group test",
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
    parts: [makePart(1, "Drive"), makePart(2, "Tone")],
    labels: [],
    lights: [],
    layers: [
      {
        kind: "group",
        group: {
          group_type: "organize",
          id: 1,
          name: "Parts",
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
    ],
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
    project: makeProject(),
    selection: { kind: "parts", ids: [2, 1] },
  });
  mockedApply.mockReset().mockImplementation(
    async (project: Project, action: Action): Promise<Project> => {
      if (action.type !== "groupLayers") {
        return project;
      }
      return {
        ...project,
        layers: [
          {
            kind: "group",
            group: {
              group_type: "organize",
              id: 1,
              name: "Parts",
              collapsed: false,
              visible: true,
              locked: false,
              color_tag: 0,
              children: [
                {
                  kind: "group",
                  group: {
                    group_type: action.group_type,
                    id: 4,
                    name: action.name ?? "Group 1",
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
              ],
            },
          },
        ],
      };
    },
  );
});

afterEach(() => {
  cleanup();
});

describe("group selection", () => {
  it("groups selected parts and names the group after the first selected part", async () => {
    await groupSelection();
    expect(mockedApply).toHaveBeenCalledWith(
      expect.anything(),
      {
        type: "groupLayers",
        nodes: [
          { kind: "part", id: 2 },
          { kind: "part", id: 1 },
        ],
        group_type: "part",
        name: "Tone",
      },
    );
    expect(useAppStore.getState().selection).toEqual({ kind: "group", id: 4 });
  });

  it("runs from Ctrl+G and is disabled with no layer selection", async () => {
    expect(commandDisabledReason("edit.group", {
      canUndo: false,
      canRedo: false,
      isDesktop: false,
      exportRoot: "",
      selection: { kind: "enclosure" },
    })).not.toBeNull();
    expect(commandDisabledReason("edit.group", {
      canUndo: false,
      canRedo: false,
      isDesktop: false,
      exportRoot: "",
      selection: { kind: "parts", ids: [1, 2] },
    })).toBeNull();

    render(<Harness />);
    const event = new KeyboardEvent("keydown", {
      key: "g",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => expect(mockedApply).toHaveBeenCalled());
    expect(mockedApply.mock.calls[0][1]).toMatchObject({
      type: "groupLayers",
      group_type: "part",
      name: "Tone",
    });
  });

  it("runs ungroup from Ctrl+Shift+G and promotes the children into selection", async () => {
    const project = makeProject();
    project.layers = [
      {
        kind: "group",
        group: {
          group_type: "part",
          id: 10,
          name: "Drive",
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
    mockedApply.mockReset().mockImplementation(
      async (current: Project, action: Action): Promise<Project> => {
        if (action.type !== "ungroupLayer") {
          return current;
        }
        const group = findGroup(current.layers, action.id);
        return {
          ...current,
          layers: group ? group.children : current.layers,
        };
      },
    );

    expect(
      commandDisabledReason("edit.ungroup", {
        canUndo: false,
        canRedo: false,
        isDesktop: false,
        exportRoot: "",
        selection: { kind: "enclosure" },
        project,
      }),
    ).not.toBeNull();
    expect(
      commandDisabledReason("edit.ungroup", {
        canUndo: false,
        canRedo: false,
        isDesktop: false,
        exportRoot: "",
        selection: { kind: "group", id: 10 },
        project,
      }),
    ).toBeNull();

    render(<Harness />);
    const event = new KeyboardEvent("keydown", {
      key: "G",
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => expect(mockedApply).toHaveBeenCalled());
    expect(mockedApply.mock.calls.at(-1)?.[1]).toEqual({
      type: "ungroupLayer",
      id: 10,
    });
    await waitFor(() =>
      expect(useAppStore.getState().selection).toEqual({
        kind: "parts",
        ids: [1, 2],
      }),
    );
    expect(selectionTargets(useAppStore.getState().selection)).toEqual([
      { kind: "part", id: 1 },
      { kind: "part", id: 2 },
    ]);
  });
});
