import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import type { Action, Part, Project } from "@/lib/types";

vi.mock("@/lib/ipc", () => ({
  ipc: {
    applyAction: vi.fn(),
  },
}));

import { commandDisabledReason, groupSelection } from "@/lib/commands";
import { findGroup, selectionTargets } from "@/lib/layers";
import { createInitialData, useAppStore } from "@/state/store";
import {
  Harness,
  makePart as makePartFixture,
  makeProject as makeProjectFixture,
  mockedApply,
} from "@/test/factories";

function makePart(id: number, name: string): Part {
  return makePartFixture(id, { name });
}

function makeProject(): Project {
  return makeProjectFixture({
    next_id: 3,
    name: "Group test",
    parts: [makePart(1, "Drive"), makePart(2, "Tone")],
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
  });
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
