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
import { copySelection, pasteClipboard } from "@/lib/commands";
import { useKeyboard } from "@/hooks/useKeyboard";
import { createInitialData, useAppStore } from "@/state/store";

const mockedApply = vi.mocked(ipc.applyAction);

function makePart(id: number, name: string, overrides: Partial<Part> = {}): Part {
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
    ...overrides,
  };
}

function makeProject(): Project {
  return {
    schema_version: 1,
    next_id: 3,
    name: "Clipboard test",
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
    selection: { kind: "part", id: 1 },
  });
  mockedApply.mockReset().mockImplementation(
    async (project: Project, action: Action): Promise<Project> => {
      if (action.type !== "pasteParts") {
        return project;
      }
      let nextId = project.next_id;
      const created = action.parts.map((part) => {
        const copy = {
          ...part,
          id: nextId++,
          name: `${part.name} copy`,
          x: part.x + 3,
          z: part.z + 3,
          locked: false,
        };
        return copy;
      });
      return {
        ...project,
        next_id: nextId,
        parts: [...project.parts, ...created],
      };
    },
  );
});

afterEach(() => {
  cleanup();
});

describe("part clipboard", () => {
  it("copies the selected part and pastes cascading copies", async () => {
    copySelection();
    expect(useAppStore.getState().partClipboard).toMatchObject([
      { id: 1, name: "Drive", x: 0, z: 0 },
    ]);

    await pasteClipboard();
    expect(mockedApply).toHaveBeenLastCalledWith(expect.anything(), {
      type: "pasteParts",
      parts: [expect.objectContaining({ id: 1, name: "Drive", x: 0, z: 0 })],
    });
    expect(useAppStore.getState().selection).toEqual({ kind: "part", id: 3 });
    expect(useAppStore.getState().partClipboard).toMatchObject([{ x: 3, z: 3 }]);

    await pasteClipboard();
    expect(mockedApply).toHaveBeenLastCalledWith(expect.anything(), {
      type: "pasteParts",
      parts: [expect.objectContaining({ x: 3, z: 3 })],
    });
  });

  it("copies and pastes multiple selected parts", async () => {
    useAppStore.setState({ selection: { kind: "parts", ids: [2, 1] } });
    copySelection();
    expect(useAppStore.getState().partClipboard?.map((part) => part.id)).toEqual([2, 1]);

    await pasteClipboard();
    expect(mockedApply.mock.calls[0][1]).toMatchObject({
      type: "pasteParts",
      parts: [
        { id: 2, name: "Tone" },
        { id: 1, name: "Drive" },
      ],
    });
    expect(useAppStore.getState().selection).toEqual({ kind: "parts", ids: [3, 4] });
  });

  it("copies with Ctrl+C and pastes with Ctrl+V", async () => {
    render(<Harness />);

    const copyEvent = new KeyboardEvent("keydown", {
      key: "c",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(copyEvent);
    expect(copyEvent.defaultPrevented).toBe(true);
    expect(useAppStore.getState().partClipboard).toHaveLength(1);

    const pasteEvent = new KeyboardEvent("keydown", {
      key: "v",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(pasteEvent);
    expect(pasteEvent.defaultPrevented).toBe(true);
    await waitFor(() =>
      expect(mockedApply).toHaveBeenCalledWith(expect.anything(), {
        type: "pasteParts",
        parts: [expect.objectContaining({ name: "Drive" })],
      }),
    );
  });
});
