import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { Label, Part, Project } from "@/lib/types";
import { DEFAULT_BACKGROUND } from "@/lib/background";
import { createInitialData, useAppStore, type AppState } from "@/state/store";
import { LayersPanel } from "./LayersPanel";

function makePart(id: number, overrides: Partial<Part> = {}): Part {
  return {
    id,
    kind: "Knob",
    name: `Knob ${id}`,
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

function makeLabel(id: number, overrides: Partial<Label> = {}): Label {
  return {
    id,
    text: "GAIN",
    x: 0,
    z: -10,
    size: 2.4,
    color: [0.1, 0.1, 0.1],
    rotation: 0,
    font: 0,
    visible: true,
    locked: false,
    color_tag: 0,
    ...overrides,
  };
}

function makeProject(): Project {
  return {
    schema_version: 1,
    next_id: 4,
    name: "Layers test",
    enclosure: {
      preset: "1590B · 60.5 × 112 × 31",
      w: 60.5,
      d: 112,
      h: 31,
      corner: 4.2,
      material: "Powder",
      color: [0.5, 0.5, 0.5],
      screws: true,
    },
    background: { ...DEFAULT_BACKGROUND },
    parts: [makePart(1, { name: "Drive" }), makePart(2, { name: "Tone", locked: true })],
    labels: [makeLabel(3, { text: "GAIN" })],
    lights: [],
    layers: [
      {
        kind: "group",
        group: {
          group_type: "organize",
          id: 10,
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
      {
        kind: "group",
        group: {
          group_type: "organize",
          id: 11,
          name: "Labels",
          collapsed: false,
          visible: true,
          locked: false,
          color_tag: 0,
          children: [{ kind: "label", id: 3 }],
        },
      },
    ],
  };
}

describe("LayersPanel", () => {
  const dispatch = vi.fn<AppState["dispatch"]>();
  const select = vi.fn<AppState["select"]>();

  beforeEach(() => {
    dispatch.mockReset().mockResolvedValue(undefined);
    select.mockReset();
    useAppStore.setState({
      ...createInitialData(),
      project: makeProject(),
      selection: { kind: "part", id: 1 },
      dispatch,
      select,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders folders and layers from the layer tree", () => {
    const { container } = render(<LayersPanel project={makeProject()} />);
    expect(screen.getByText("Parts")).toBeTruthy();
    expect(screen.getByText("Labels")).toBeTruthy();
    expect(screen.getByText("Drive")).toBeTruthy();
    expect(screen.getByText("Tone")).toBeTruthy();
    expect(screen.getByText("GAIN")).toBeTruthy();
    const selected = container.querySelector('[data-layer-key="part:1"]');
    expect(selected?.getAttribute("aria-selected")).toBe("true");
    const group = container.querySelector('[data-layer-key="group:10"]');
    expect(group?.getAttribute("aria-expanded")).toBe("true");
  });

  it("selects groups, collapses them with the chevron and toggles visibility and lock without selecting", () => {
    const { container } = render(<LayersPanel project={makeProject()} />);
    const group = container.querySelector('[data-layer-key="group:10"]') as HTMLElement;
    fireEvent.click(group);
    expect(select).toHaveBeenCalledWith({ kind: "group", id: 10 });
    const chevron = within(group).getByRole("button", { name: "Collapse Parts" });
    fireEvent.click(chevron);
    expect(dispatch).toHaveBeenCalledWith({
      type: "updateLayerGroup",
      id: 10,
      patch: { collapsed: true },
    });
    select.mockClear();

    const row = container.querySelector('[data-layer-key="part:1"]') as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Hide Drive" }));
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "updateLayer",
      node: { kind: "part", id: 1 },
      patch: { visible: false },
    });
    fireEvent.click(within(row).getByRole("button", { name: "Lock Drive" }));
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "updateLayer",
      node: { kind: "part", id: 1 },
      patch: { locked: true },
    });
    expect(select).not.toHaveBeenCalled();
  });

  it("selects on click, renames inline and picks a colour tag from the context menu", () => {
    const { container } = render(<LayersPanel project={makeProject()} />);
    const row = container.querySelector('[data-layer-key="part:1"]') as HTMLElement;
    fireEvent.click(row);
    expect(select).toHaveBeenCalledWith({ kind: "part", id: 1 });

    fireEvent.contextMenu(row, { clientX: 30, clientY: 40 });
    const menu = screen.getByRole("menu");
    fireEvent.click(within(menu).getByRole("button", { name: "Blue" }));
    expect(dispatch).toHaveBeenCalledWith({
      type: "updateLayer",
      node: { kind: "part", id: 1 },
      patch: { color_tag: 6 },
    });
    expect(screen.queryByRole("menu")).toBeNull();

    fireEvent.contextMenu(row, { clientX: 30, clientY: 40 });
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByLabelText("Rename Drive") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Gain" } });
    fireEvent.blur(input);
    expect(dispatch).toHaveBeenCalledWith({
      type: "updatePart",
      id: 1,
      patch: { name: "Gain" },
    });
  });

  it("disables destructive and rename actions for locked layers", () => {
    const { container } = render(<LayersPanel project={makeProject()} />);
    const row = container.querySelector('[data-layer-key="part:2"]') as HTMLElement;
    fireEvent.contextMenu(row, { clientX: 30, clientY: 40 });
    const rename = screen.getByRole("menuitem", { name: "Rename" }) as HTMLButtonElement;
    const remove = screen.getByRole("menuitem", { name: "Delete" }) as HTMLButtonElement;
    expect(rename.disabled).toBe(true);
    expect(remove.disabled).toBe(true);
  });

  it("creates a top-level group from the header button", () => {
    render(<LayersPanel project={makeProject()} />);
    fireEvent.click(screen.getByRole("button", { name: "New group" }));
    expect(dispatch).toHaveBeenCalledWith({ type: "addLayerGroup", parent: null });
  });

  it("renders Enclosure as the tree root and Background as a separate fixed layer", () => {
    const { container } = render(<LayersPanel project={makeProject()} />);
    const tree = container.querySelector(".layers-tree") as HTMLElement;
    const enclosureRow = tree.querySelector('[data-layer-key="enclosure"]') as HTMLElement;
    expect(enclosureRow.classList.contains("layer-row--enclosure")).toBe(true);
    expect(enclosureRow.getAttribute("aria-expanded")).toBe("true");
    expect(within(enclosureRow).getByText("Enclosure")).toBeTruthy();
    // Every project layer is nested inside the Enclosure root.
    expect(enclosureRow.parentElement?.querySelector('[data-layer-key="group:10"]')).toBeTruthy();

    const base = container.querySelector(".layers-base") as HTMLElement;
    const rows = base.querySelectorAll(".layer-row");
    expect(rows).toHaveLength(1);
    const backgroundRow = rows[0] as HTMLElement;
    expect(backgroundRow.classList.contains("layer-row--background")).toBe(true);
    expect(backgroundRow.getAttribute("data-layer-key")).toBe("background");
    expect(backgroundRow.textContent).toContain("Background");
    expect(backgroundRow.textContent).toContain("Colour · Studio floor");
    expect(backgroundRow.getAttribute("aria-selected")).toBe("false");

    fireEvent.click(backgroundRow);
    expect(select).toHaveBeenCalledWith({ kind: "background" });

    select.mockClear();
    fireEvent.keyDown(backgroundRow, { key: "Enter" });
    expect(select).toHaveBeenCalledWith({ kind: "background" });
  });

  it("hides and locks the Background layer without allowing deletion", () => {
    const { container } = render(<LayersPanel project={makeProject()} />);
    const backgroundRow = container.querySelector(
      '[data-layer-key="background"]',
    ) as HTMLElement;
    fireEvent.click(within(backgroundRow).getByRole("button", { name: "Hide Background" }));
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "setBackground",
      patch: { visible: false },
    });
    fireEvent.click(within(backgroundRow).getByRole("button", { name: "Lock Background" }));
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "setBackground",
      patch: { locked: true },
    });
  });

  it("selects multiple layers with Ctrl and ranges with Shift", () => {
    const { container } = render(<LayersPanel project={makeProject()} />);
    const drive = container.querySelector('[data-layer-key="part:1"]') as HTMLElement;
    const tone = container.querySelector('[data-layer-key="part:2"]') as HTMLElement;
    const gain = container.querySelector('[data-layer-key="label:3"]') as HTMLElement;

    fireEvent.click(drive);
    expect(select).toHaveBeenLastCalledWith({ kind: "part", id: 1 });

    fireEvent.click(tone, { ctrlKey: true });
    expect(select).toHaveBeenLastCalledWith({ kind: "parts", ids: [1, 2] });

    fireEvent.click(drive);
    fireEvent.click(gain, { shiftKey: true });
    expect(select).toHaveBeenLastCalledWith({
      kind: "layers",
      refs: [
        { kind: "part", id: 1 },
        { kind: "part", id: 2 },
        { kind: "group", id: 11 },
        { kind: "label", id: 3 },
      ],
    });
  });

  it("selects a group and deletes a folder with all its contents", () => {
    const { container } = render(<LayersPanel project={makeProject()} />);
    const group = container.querySelector('[data-layer-key="group:10"]') as HTMLElement;
    fireEvent.contextMenu(group, { clientX: 30, clientY: 40 });
    const remove = screen.getByRole("menuitem", {
      name: "Delete group and contents",
    }) as HTMLButtonElement;
    expect(remove.disabled).toBe(false);
    fireEvent.click(remove);
    expect(dispatch).toHaveBeenCalledWith({ type: "deleteLayerGroup", id: 10 });
  });

  it("keeps children of a part group individually selectable in the Layers panel", () => {
    const project = makeProject();
    project.layers = [
      {
        kind: "group",
        group: {
          group_type: "part",
          id: 10,
          name: "Drive unit",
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
    useAppStore.setState({ project });
    const { container } = render(<LayersPanel project={project} />);
    const group = container.querySelector('[data-layer-key="group:10"]') as HTMLElement;
    expect(group.getAttribute("data-group-type")).toBe("part");
    expect(container.querySelector(".layer-group-badge")?.textContent).toBe("Part");

    const child = container.querySelector('[data-layer-key="part:1"]') as HTMLElement;
    fireEvent.click(child);
    expect(select).toHaveBeenCalledWith({ kind: "part", id: 1 });

    select.mockClear();
    fireEvent.click(group);
    expect(select).toHaveBeenCalledWith({ kind: "group", id: 10 });
  });

  it("summarises a colour backdrop without a studio floor", () => {
    const project = makeProject();
    project.background = {
      ...DEFAULT_BACKGROUND,
      floor: false,
    };
    const { container } = render(<LayersPanel project={project} />);
    const backgroundRow = container.querySelector(".layer-row--background") as HTMLElement;
    expect(backgroundRow.textContent).toContain("Colour · No floor");
    fireEvent.keyDown(backgroundRow, { key: " " });
    expect(select).toHaveBeenCalledWith({ kind: "background" });
  });

  it("scrolls the dock to the selected layer when the selection changes", () => {
    const original = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "scrollIntoView",
    );
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      writable: true,
      value: scrollIntoView,
    });
    try {
      render(<LayersPanel project={makeProject()} />);
      scrollIntoView.mockClear();
      act(() => {
        useAppStore.setState({ selection: { kind: "part", id: 2 } });
      });
      const row = document.querySelector('[data-layer-key="part:2"]') as HTMLElement;
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
      expect(scrollIntoView.mock.instances[0]).toBe(row);
    } finally {
      if (original) {
        Object.defineProperty(HTMLElement.prototype, "scrollIntoView", original);
      } else {
        delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      }
    }
  });

  it("scrolls to a selected layer only after its collapsed group is expanded", async () => {
    const original = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "scrollIntoView",
    );
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      writable: true,
      value: scrollIntoView,
    });
    const collapsed = makeProject();
    const partsGroup = collapsed.layers[0];
    if (partsGroup.kind === "group") {
      partsGroup.group.collapsed = true;
    }
    useAppStore.setState({ project: collapsed, selection: { kind: "enclosure" } });
    dispatch.mockImplementation(async (action) => {
      if (action.type !== "updateLayerGroup") {
        return;
      }
      const current = useAppStore.getState().project;
      if (!current) {
        return;
      }
      const next = JSON.parse(JSON.stringify(current)) as Project;
      const node = next.layers[0];
      if (node.kind === "group" && node.group.id === action.id) {
        node.group.collapsed = action.patch.collapsed ?? !node.group.collapsed;
      }
      useAppStore.setState({ project: next });
    });
    function LiveLayersPanel() {
      const project = useAppStore((state) => state.project);
      return project ? <LayersPanel project={project} /> : null;
    }
    try {
      render(<LiveLayersPanel />);
      scrollIntoView.mockClear();
      await act(async () => {
        useAppStore.setState({ selection: { kind: "part", id: 1 } });
      });
      const row = document.querySelector('[data-layer-key="part:1"]') as HTMLElement;
      expect(row).toBeTruthy();
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView.mock.instances[0]).toBe(row);
    } finally {
      if (original) {
        Object.defineProperty(HTMLElement.prototype, "scrollIntoView", original);
      } else {
        delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      }
    }
  });
});
