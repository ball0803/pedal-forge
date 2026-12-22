import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import {
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  type Part,
  type PreviewFrame,
  type Project,
} from "@/lib/types";
import { DEFAULT_BACKGROUND } from "@/lib/background";

vi.mock("@/lib/ipc", () => ({
  ipc: {
    artworkSrc: vi.fn().mockResolvedValue("data:image/png;base64,"),
    renderPreview: vi.fn(),
    applyAction: vi.fn(),
  },
}));

import { ipc } from "@/lib/ipc";
import { CanvasStage } from "@/components/CanvasStage";
import { createInitialData, useAppStore } from "@/state/store";

const mocked = vi.mocked(ipc);

function makeKnob(id: number, overrides: Partial<Part> = {}): Part {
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

function makeProject(): Project {
  return {
    schema_version: 1,
    next_id: 3,
    name: "Screamer",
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
    parts: [
      makeKnob(1),
      makeKnob(2, { kind: "Footswitch", name: "Footswitch", size: 0, x: 0, z: 30 }),
    ],
    labels: [],
    lights: [],
    layers: [],
  };
}

const rect = {
  x: 0,
  y: 0,
  width: 800,
  height: 600,
  top: 0,
  left: 0,
  right: 800,
  bottom: 600,
  toJSON: () => ({}),
} as DOMRect;

function frameOf(view: ReturnType<typeof render>): HTMLElement {
  return view.container.querySelector(".stage-frame") as HTMLElement;
}

function makeFrame(): PreviewFrame {
  return {
    meta: {
      width: 2,
      height: 2,
      render_ms: 1,
      top_ppm: 8,
      labels: [],
      camera: {
        // Straight-down orthographic camera at 1 logical pixel per millimetre.
        origin: [0, 100, 0],
        right: [1, 0, 0],
        up: [0, 0, -1],
        fwd: [0, -1, 0],
        tan_w: 0.5,
        tan_h: 0.5,
        orthographic: true,
        ortho_half_w: 512,
        ortho_half_h: 375,
      },
    },
    pixels: new Uint8ClampedArray(16),
  };
}

class ImageDataStub {
  data: Uint8ClampedArray;
  width: number;
  height: number;

  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data;
    this.width = width;
    this.height = height;
  }
}

beforeEach(() => {
  cleanup();
  useAppStore.setState(createInitialData());
  useAppStore.setState({ project: makeProject(), viewMode: "3d" });
  mocked.renderPreview.mockReset().mockReturnValue(new Promise(() => undefined));
  mocked.applyAction
    .mockReset()
    .mockImplementation(async (project, action) => {
      if (action.type === "movePart") {
        return {
          ...project,
          parts: project.parts.map((part) =>
            part.id === action.id ? { ...part, x: action.x, z: action.z } : part,
          ),
        };
      }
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
      if (action.type === "updateLabel") {
        return {
          ...project,
          labels: project.labels.map((label) =>
            label.id === action.id ? { ...label, ...action.patch } : label,
          ),
        };
      }
      return project;
    });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect);
  vi.stubGlobal("ImageData", ImageDataStub);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    putImageData: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("CanvasStage 3D preview pointer controls", () => {
  it("drops the stage frame fill when the background layer is hidden", () => {
    const project = makeProject();
    project.background = { ...DEFAULT_BACKGROUND, visible: false };
    useAppStore.setState({ project });
    const view = render(<CanvasStage />);
    expect(frameOf(view).classList.contains("has-no-background")).toBe(true);
    cleanup();

    useAppStore.setState({ project: makeProject() });
    const visibleView = render(<CanvasStage />);
    expect(frameOf(visibleView).classList.contains("has-no-background")).toBe(false);
  });

  it("orbits the preview on right-button drag", () => {
    const view = render(<CanvasStage />);
    const frame = frameOf(view);
    const initial = { ...useAppStore.getState().orbit };

    fireEvent.pointerDown(frame, {
      pointerId: 1,
      button: 2,
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(frame, { pointerId: 1, clientX: 150, clientY: 120 });

    const orbit = useAppStore.getState().orbit;
    expect(orbit.yaw).not.toBe(initial.yaw);
    expect(orbit.pitch).not.toBe(initial.pitch);

    fireEvent.pointerUp(frame, { pointerId: 1, clientX: 150, clientY: 120 });
  });

  it("draws a marquee on left-drag without orbiting", () => {
    const view = render(<CanvasStage />);
    const frame = frameOf(view);
    const initial = { ...useAppStore.getState().orbit };

    fireEvent.pointerDown(frame, {
      pointerId: 1,
      button: 0,
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(frame, { pointerId: 1, clientX: 200, clientY: 160 });

    expect(view.container.querySelector(".stage-marquee")).not.toBeNull();
    expect(useAppStore.getState().orbit).toEqual(initial);

    fireEvent.pointerUp(frame, { pointerId: 1, clientX: 200, clientY: 160 });
    expect(view.container.querySelector(".stage-marquee")).toBeNull();
  });

  it("box-selects every projected part inside a left-drag marquee", async () => {
    mocked.renderPreview.mockResolvedValue(makeFrame());
    const view = render(<CanvasStage />);
    await waitFor(() => expect(view.container.querySelector(".stage-empty")).toBeNull());
    const frame = frameOf(view);

    // Logical (480, 350) → client (375, 280); logical (540, 420) → client (422, 336).
    fireEvent.pointerDown(frame, {
      pointerId: 1,
      button: 0,
      clientX: 375,
      clientY: 280,
    });
    fireEvent.pointerMove(frame, { pointerId: 1, clientX: 422, clientY: 336 });
    expect(view.container.querySelector(".stage-marquee")).not.toBeNull();
    fireEvent.pointerUp(frame, { pointerId: 1, clientX: 422, clientY: 336 });

    expect(useAppStore.getState().selection).toEqual({ kind: "parts", ids: [1, 2] });
  });

  it("box-selects a label inside a left-drag marquee", async () => {
    mocked.renderPreview.mockResolvedValue(makeFrame());
    const project = makeProject();
    project.labels = [
      {
        id: 9,
        text: "GAIN",
        x: 20,
        z: -20,
        size: 2.4,
        color: [0.95, 0.95, 0.9],
        rotation: 0,
        font: 0,
        visible: true,
        locked: false,
        color_tag: 0,
      },
    ];
    useAppStore.setState({ project });
    const view = render(<CanvasStage />);
    await waitFor(() => expect(view.container.querySelector(".stage-empty")).toBeNull());
    const frame = frameOf(view);

    // Label at world (20, -20) projects to logical (532, 355) → client (415.6, 284).
    fireEvent.pointerDown(frame, {
      pointerId: 1,
      button: 0,
      clientX: 406,
      clientY: 276,
    });
    fireEvent.pointerMove(frame, { pointerId: 1, clientX: 422, clientY: 292 });
    fireEvent.pointerUp(frame, { pointerId: 1, clientX: 422, clientY: 292 });

    expect(useAppStore.getState().selection).toEqual({ kind: "label", id: 9 });
  });

  it("projects the grid ruler onto the top face when enabled", async () => {
    mocked.renderPreview.mockResolvedValue(makeFrame());
    const view = render(<CanvasStage />);
    await waitFor(() => expect(view.container.querySelector(".stage-empty")).toBeNull());

    expect(view.container.querySelector("[data-grid-ruler]")).toBeNull();

    act(() => {
      useAppStore.setState({ gridRulerEnabled: true });
    });
    const group = view.container.querySelector("[data-grid-ruler]");
    expect(group).not.toBeNull();
    expect(view.container.querySelector(".stage-grid-ruler")).not.toBeNull();

    act(() => {
      useAppStore.setState({ gridRulerEnabled: false });
    });
    expect(view.container.querySelector("[data-grid-ruler]")).toBeNull();
  });

  it("draws a dashed perspective selection rectangle with handles instead of a circle", async () => {
    mocked.renderPreview.mockResolvedValue(makeFrame());
    useAppStore.setState({ selection: { kind: "part", id: 1 } });
    const view = render(<CanvasStage />);
    await waitFor(() => expect(view.container.querySelector(".stage-empty")).toBeNull());

    expect(view.container.querySelectorAll("circle.stage-ring-line")).toHaveLength(0);
    expect(view.container.querySelectorAll("[data-part-selection-id]")).toHaveLength(1);
    expect(
      view.container.querySelector("polygon.part-selection-line")?.getAttribute("stroke-dasharray"),
    ).toBe("10 6");
    expect(view.container.querySelectorAll("[data-resize-handle]")).toHaveLength(4);
    expect(view.container.querySelectorAll("[data-rotate-handle]")).toHaveLength(1);
    expect(view.container.querySelectorAll('[data-state-control="value"]')).toHaveLength(1);
  });

  it("shows one state control per kind for a multi-selection and drives every matching part", async () => {
    mocked.renderPreview.mockResolvedValue(makeFrame());
    const project = makeProject();
    project.parts = [
      makeKnob(1, { kind: "Toggle", name: "Tilt", on: false }),
      makeKnob(2, { kind: "Led", name: "LED", on: false }),
      makeKnob(3, {
        kind: "Slider",
        name: "Fader",
        component: "slidepot-60mm-alps",
        value: 0.5,
      }),
      makeKnob(4, { kind: "Knob", name: "Gain", value: 0.5 }),
    ];
    useAppStore.setState({
      project,
      selection: { kind: "parts", ids: [1, 2, 3, 4] },
    });
    const view = render(<CanvasStage />);
    await waitFor(() => expect(view.container.querySelector(".stage-empty")).toBeNull());

    expect(view.container.querySelectorAll('[data-state-control="toggle"]')).toHaveLength(1);
    expect(view.container.querySelectorAll('[data-state-control="value"]')).toHaveLength(1);
    const toggle = view.container.querySelector(
      '[data-state-control="toggle"]',
    ) as SVGGElement;
    expect(toggle.getAttribute("data-state-parts")).toBe("1,2");

    fireEvent.pointerDown(toggle, { pointerId: 1, button: 0 });
    await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
    let action = mocked.applyAction.mock.calls.at(-1)?.[1];
    expect(action).toMatchObject({ type: "updateParts" });
    if (action?.type === "updateParts") {
      expect(action.updates).toEqual([
        { id: 1, patch: { on: true } },
        { id: 2, patch: { on: true } },
      ]);
    }

    const value = view.container.querySelector(
      '[data-state-control="value"]',
    ) as SVGGElement;
    expect(value.getAttribute("data-state-parts")).toBe("3,4");
    const plus = value.querySelector('[data-state-step="up"]') as SVGGElement;
    fireEvent.pointerDown(plus, { pointerId: 2, button: 0 });
    await waitFor(() => expect(mocked.applyAction).toHaveBeenCalledTimes(2));
    action = mocked.applyAction.mock.calls.at(-1)?.[1];
    expect(action).toMatchObject({ type: "updateParts" });
    if (action?.type === "updateParts") {
      expect(action.updates.map((update) => update.id)).toEqual([3, 4]);
      for (const update of action.updates) {
        expect(update.patch.value).toBeCloseTo(0.6, 3);
      }
    }
  });

  it("ctrl-clicks labels and assets in the 3D preview into a mixed selection", async () => {
    const project = makeProject();
    project.parts = [
      makeKnob(1),
      makeKnob(3, {
        kind: "Asset",
        name: "Logo",
        x: 18,
        z: 0,
        size: 10,
        asset_data: "data:image/png;base64,AAAA",
        asset_aspect: 1,
      }),
    ];
    project.labels = [
      {
        id: 1,
        text: "GAIN",
        x: 0,
        z: 0,
        size: 2.4,
        color: [0.95, 0.95, 0.9],
        rotation: 0,
        font: 0,
        visible: true,
        locked: false,
        color_tag: 0,
      },
    ];
    useAppStore.setState({ project, selection: { kind: "part", id: 1 } });
    const frameData = makeFrame();
    frameData.meta.labels = [
      {
        id: 1,
        text: "GAIN",
        u: 0.5,
        v: 0.5,
        font_rel: 0.04,
        rotation: 0,
        font: 0,
        color: [0.95, 0.95, 0.9],
        visible: true,
      },
    ];
    frameData.meta.assets = [
      {
        id: 3,
        u: 0.5,
        v: 0.5,
        w_rel: 0.1,
        h_rel: 0.1,
        rotation: 0,
        data_url: "data:image/png;base64,AAAA",
        visible: true,
      },
    ];
    mocked.renderPreview.mockResolvedValue(frameData);
    const view = render(<CanvasStage />);
    await waitFor(() => expect(view.container.querySelector(".stage-asset")).not.toBeNull());

    const labelSpan = view.container.querySelector(
      '[data-label-id="1"]',
    ) as HTMLElement;
    expect(labelSpan).not.toBeNull();
    fireEvent.pointerDown(labelSpan, {
      pointerId: 1,
      button: 0,
      ctrlKey: true,
      clientX: 400,
      clientY: 300,
    });
    expect(useAppStore.getState().selection).toEqual({
      kind: "layers",
      refs: [
        { kind: "part", id: 1 },
        { kind: "label", id: 1 },
      ],
    });

    const assetImg = view.container.querySelector(
      '[data-asset-id="3"]',
    ) as HTMLElement;
    fireEvent.pointerDown(assetImg, {
      pointerId: 2,
      button: 0,
      ctrlKey: true,
      clientX: 400,
      clientY: 300,
    });
    expect(useAppStore.getState().selection).toEqual({
      kind: "layers",
      refs: [
        { kind: "part", id: 1 },
        { kind: "label", id: 1 },
        { kind: "part", id: 3 },
      ],
    });
  });

  it("ctrl-clicks parts in the 3D preview to toggle a multi-selection", async () => {
    mocked.renderPreview.mockResolvedValue(makeFrame());
    useAppStore.setState({ selection: { kind: "part", id: 1 } });
    const view = render(<CanvasStage />);
    await waitFor(() => expect(view.container.querySelector(".stage-empty")).toBeNull());
    const frame = frameOf(view);

    // Top orthographic camera: knob at world (0, 0) → logical (512, 375) → client (400, 300);
    // footswitch at world (0, 30) → logical (512, 405) → client (400, 324).
    fireEvent.pointerDown(frame, {
      pointerId: 1,
      button: 0,
      ctrlKey: true,
      clientX: 400,
      clientY: 324,
    });
    expect(useAppStore.getState().selection).toEqual({ kind: "parts", ids: [1, 2] });
    await waitFor(() =>
      expect(
        view.container
          .querySelector('[data-group-selection="true"]')
          ?.getAttribute("data-group-parts"),
      ).toBe("1,2"),
    );

    fireEvent.pointerDown(frame, {
      pointerId: 2,
      button: 0,
      ctrlKey: true,
      clientX: 400,
      clientY: 300,
    });
    expect(useAppStore.getState().selection).toEqual({ kind: "part", id: 2 });
    await waitFor(() =>
      expect(view.container.querySelector('[data-part-selection-id="2"]')).not.toBeNull(),
    );
  });

  it("draws one group rectangle for a mixed part and label selection in the 3D preview", async () => {
    mocked.renderPreview.mockResolvedValue(makeFrame());
    const project = makeProject();
    project.labels = [
      {
        id: 1,
        text: "GAIN",
        x: 0,
        z: -20,
        size: 2.4,
        color: [0.95, 0.95, 0.9],
        rotation: 0,
        font: 0,
        visible: true,
        locked: false,
        color_tag: 0,
      },
    ];
    useAppStore.setState({
      project,
      selection: {
        kind: "layers",
        refs: [
          { kind: "part", id: 1 },
          { kind: "label", id: 1 },
        ],
      },
    });
    const view = render(<CanvasStage />);
    await waitFor(() => expect(view.container.querySelector(".stage-empty")).toBeNull());

    const group = view.container.querySelector('[data-group-selection="true"]');
    expect(group).not.toBeNull();
    expect(group?.getAttribute("data-group-parts")).toBe("1,1");
    expect(group?.getAttribute("data-group-kinds")).toBe("part,label");
    expect(view.container.querySelectorAll("polygon.part-selection-line")).toHaveLength(1);
    expect(view.container.querySelectorAll("[data-resize-group]")).toHaveLength(4);
  });

  it("moves a mixed part and label selection together from the 3D preview", async () => {
    mocked.renderPreview.mockResolvedValue(makeFrame());
    const project = makeProject();
    project.labels = [
      {
        id: 1,
        text: "GAIN",
        x: 0,
        z: -20,
        size: 2.4,
        color: [0.95, 0.95, 0.9],
        rotation: 0,
        font: 0,
        visible: true,
        locked: false,
        color_tag: 0,
      },
    ];
    useAppStore.setState({
      project,
      selection: {
        kind: "layers",
        refs: [
          { kind: "part", id: 1 },
          { kind: "label", id: 1 },
        ],
      },
    });
    const view = render(<CanvasStage />);
    await waitFor(() => expect(view.container.querySelector(".stage-empty")).toBeNull());
    const frame = frameOf(view);
    const startX = 400;
    const startY = 300;
    const endX = startX + (10 / LOGICAL_WIDTH) * rect.width;
    const endY = startY + (5 / LOGICAL_HEIGHT) * rect.height;
    fireEvent.pointerDown(frame, {
      pointerId: 1,
      button: 0,
      clientX: startX,
      clientY: startY,
    });
    fireEvent.pointerMove(frame, {
      pointerId: 1,
      altKey: true,
      clientX: endX,
      clientY: endY,
    });
    fireEvent.pointerUp(frame, {
      pointerId: 1,
      altKey: true,
      clientX: endX,
      clientY: endY,
    });

    await waitFor(() => {
      const state = useAppStore.getState().project!;
      expect(state.parts.find((part) => part.id === 1)?.x).toBeCloseTo(10, 1);
      expect(state.parts.find((part) => part.id === 1)?.z).toBeCloseTo(5, 1);
      expect(state.labels.find((label) => label.id === 1)?.x).toBeCloseTo(10, 1);
      expect(state.labels.find((label) => label.id === 1)?.z).toBeCloseTo(-15, 1);
    });
    expect(useAppStore.getState().selection).toEqual({
      kind: "layers",
      refs: [
        { kind: "part", id: 1 },
        { kind: "label", id: 1 },
      ],
    });
  });

  it("resizes a mixed part and label selection together in the 3D preview", async () => {
    mocked.renderPreview.mockResolvedValue(makeFrame());
    const project = makeProject();
    project.labels = [
      {
        id: 1,
        text: "GAIN",
        x: 0,
        z: -20,
        size: 2.4,
        color: [0.95, 0.95, 0.9],
        rotation: 0,
        font: 0,
        visible: true,
        locked: false,
        color_tag: 0,
      },
    ];
    useAppStore.setState({
      project,
      selection: {
        kind: "layers",
        refs: [
          { kind: "part", id: 1 },
          { kind: "label", id: 1 },
        ],
      },
    });
    const view = render(<CanvasStage />);
    await waitFor(() => expect(view.container.querySelector(".stage-empty")).toBeNull());
    const frame = frameOf(view);
    const handleAt = (
      index: number,
    ): { element: SVGGElement; x: number; y: number } => {
      const handle = view.container.querySelector(
        `[data-resize-group="true"][data-resize-handle="${index}"]`,
      ) as SVGGElement;
      const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
        handle.getAttribute("transform") ?? "",
      );
      expect(match).not.toBeNull();
      return {
        element: handle,
        x: (Number(match?.[1]) / LOGICAL_WIDTH) * rect.width,
        y: (Number(match?.[2]) / LOGICAL_HEIGHT) * rect.height,
      };
    };
    const corner = handleAt(2);
    const opposite = handleAt(0);
    const center = { x: (corner.x + opposite.x) * 0.5, y: (corner.y + opposite.y) * 0.5 };
    const target = {
      x: center.x + (corner.x - center.x) * 1.5,
      y: center.y + (corner.y - center.y) * 1.5,
    };
    fireEvent.pointerDown(corner.element, {
      pointerId: 1,
      button: 0,
      clientX: corner.x,
      clientY: corner.y,
    });
    fireEvent.pointerMove(frame, {
      pointerId: 1,
      clientX: target.x,
      clientY: target.y,
    });
    fireEvent.pointerUp(frame, {
      pointerId: 1,
      clientX: target.x,
      clientY: target.y,
    });

    await waitFor(() => {
      const state = useAppStore.getState().project!;
      expect(state.parts.find((part) => part.id === 1)!.size).toBeGreaterThan(18);
      expect(state.labels.find((label) => label.id === 1)!.size).toBeGreaterThan(2.4);
    });
    expect(useAppStore.getState().selection).toEqual({
      kind: "layers",
      refs: [
        { kind: "part", id: 1 },
        { kind: "label", id: 1 },
      ],
    });
  });

  it("expands a selected layer group into all of its parts in the 3D preview", async () => {
    mocked.renderPreview.mockResolvedValue(makeFrame());
    const project = makeProject();
    project.layers = [
      {
        kind: "group",
        group: {
          group_type: "organize",
          id: 10,
          name: "Hardware",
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
    const view = render(<CanvasStage />);
    await waitFor(() => expect(view.container.querySelector(".stage-empty")).toBeNull());

    const group = view.container.querySelector('[data-group-selection="true"]');
    expect(group).not.toBeNull();
    expect(group?.getAttribute("data-group-parts")).toBe("1,2");
    expect(group?.getAttribute("data-group-kinds")).toBe("part,part");
    expect(view.container.querySelectorAll("polygon.part-selection-line")).toHaveLength(1);
    expect(view.container.querySelectorAll("[data-resize-group]")).toHaveLength(4);
  });

  it("selects a whole part group when clicking one of its parts in the 3D preview", async () => {
    mocked.renderPreview.mockResolvedValue(makeFrame());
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
    useAppStore.setState({ project, selection: { kind: "enclosure" } });
    const view = render(<CanvasStage />);
    await waitFor(() => expect(view.container.querySelector(".stage-empty")).toBeNull());
    const frame = frameOf(view);

    fireEvent.pointerDown(frame, { pointerId: 1, button: 0, clientX: 400, clientY: 300 });
    expect(useAppStore.getState().selection).toEqual({ kind: "group", id: 10 });
    const group = view.container.querySelector('[data-group-selection="true"]');
    expect(group).not.toBeNull();
    expect(group?.getAttribute("data-group-parts")).toBe("1,2");

    const moveX = 400 + (10 / LOGICAL_WIDTH) * rect.width;
    const moveY = 300 + (5 / LOGICAL_HEIGHT) * rect.height;
    fireEvent.pointerMove(frame, { pointerId: 1, clientX: moveX, clientY: moveY });
    fireEvent.pointerUp(frame, { pointerId: 1, clientX: moveX, clientY: moveY });

    await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
    const action = mocked.applyAction.mock.calls.at(-1)?.[1];
    expect(action).toMatchObject({ type: "updateParts" });
    if (action?.type === "updateParts") {
      const updates = new Map(action.updates.map((entry) => [entry.id, entry.patch]));
      expect(updates.get(1)?.x).toBeCloseTo(10, 1);
      expect(updates.get(1)?.z).toBeCloseTo(5, 1);
      expect(updates.get(2)?.x).toBeCloseTo(10, 1);
      expect(updates.get(2)?.z).toBeCloseTo(35, 1);
    }
  });

  it("selects only the clicked part inside an organize group in the 3D preview", async () => {
    mocked.renderPreview.mockResolvedValue(makeFrame());
    const project = makeProject();
    project.layers = [
      {
        kind: "group",
        group: {
          group_type: "organize",
          id: 10,
          name: "Hardware",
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
    useAppStore.setState({ project, selection: { kind: "enclosure" } });
    const view = render(<CanvasStage />);
    await waitFor(() => expect(view.container.querySelector(".stage-empty")).toBeNull());
    const frame = frameOf(view);

    fireEvent.pointerDown(frame, { pointerId: 1, button: 0, clientX: 400, clientY: 300 });
    fireEvent.pointerUp(frame, { pointerId: 1, clientX: 400, clientY: 300 });

    expect(useAppStore.getState().selection).toEqual({ kind: "part", id: 1 });
    expect(view.container.querySelector('[data-group-selection="true"]')).toBeNull();
  });

  it("alt-clicks select the exact nested part inside part groups in the 3D preview", async () => {
    const frameData = makeFrame();
    frameData.meta.labels = [
      {
        id: 1,
        text: "GAIN",
        u: 0.5,
        v: 0.5,
        font_rel: 0.04,
        rotation: 0,
        font: 0,
        color: [0.95, 0.95, 0.9],
        visible: true,
      },
    ];
    mocked.renderPreview.mockResolvedValue(frameData);
    const project = makeProject();
    project.labels = [
      {
        id: 1,
        text: "GAIN",
        x: 0,
        z: 0,
        size: 2.4,
        color: [0.95, 0.95, 0.9],
        rotation: 0,
        font: 0,
        visible: true,
        locked: false,
        color_tag: 0,
      },
    ];
    project.layers = [
      {
        kind: "group",
        group: {
          group_type: "part",
          id: 10,
          name: "Outer unit",
          collapsed: false,
          visible: true,
          locked: false,
          color_tag: 0,
          children: [
            {
              kind: "group",
              group: {
                group_type: "organize",
                id: 11,
                name: "Nested",
                collapsed: false,
                visible: true,
                locked: false,
                color_tag: 0,
                children: [
                  {
                    kind: "group",
                    group: {
                      group_type: "part",
                      id: 12,
                      name: "Inner unit",
                      collapsed: false,
                      visible: true,
                      locked: false,
                      color_tag: 0,
                      children: [{ kind: "part", id: 1 }],
                    },
                  },
                  { kind: "label", id: 1 },
                ],
              },
            },
          ],
        },
      },
    ];
    useAppStore.setState({ project, selection: { kind: "enclosure" } });
    const view = render(<CanvasStage />);
    await waitFor(() =>
      expect(view.container.querySelector('[data-label-id="1"]')).not.toBeNull(),
    );
    const frame = frameOf(view);

    fireEvent.pointerDown(frame, { pointerId: 1, button: 0, clientX: 400, clientY: 300 });
    fireEvent.pointerUp(frame, { pointerId: 1, clientX: 400, clientY: 300 });
    expect(useAppStore.getState().selection).toEqual({ kind: "group", id: 10 });

    fireEvent.pointerDown(frame, {
      pointerId: 2,
      button: 0,
      altKey: true,
      clientX: 400,
      clientY: 300,
    });
    fireEvent.pointerUp(frame, {
      pointerId: 2,
      altKey: true,
      clientX: 400,
      clientY: 300,
    });
    expect(useAppStore.getState().selection).toEqual({ kind: "part", id: 1 });

    const labelSpan = view.container.querySelector(
      '[data-label-id="1"]',
    ) as HTMLElement;
    fireEvent.pointerDown(labelSpan, {
      pointerId: 3,
      button: 0,
      altKey: true,
      clientX: 400,
      clientY: 300,
    });
    fireEvent.pointerUp(frame, {
      pointerId: 3,
      altKey: true,
      clientX: 400,
      clientY: 300,
    });
    expect(useAppStore.getState().selection).toEqual({ kind: "label", id: 1 });
    expect(view.container.querySelector('[data-group-selection="true"]')).toBeNull();
  });

  it("moves every selected part together from the 3D preview", async () => {
    mocked.renderPreview.mockResolvedValue(makeFrame());
    useAppStore.setState({ selection: { kind: "parts", ids: [1, 2] } });
    const view = render(<CanvasStage />);
    await waitFor(() => expect(view.container.querySelector(".stage-empty")).toBeNull());
    const frame = frameOf(view);

    // Orthographic 1 logical px/mm camera: world (0, 0) → client (400, 300).
    fireEvent.pointerDown(frame, {
      pointerId: 1,
      button: 0,
      clientX: 400,
      clientY: 300,
    });
    const moveX = 400 + (10 / LOGICAL_WIDTH) * rect.width;
    const moveY = 300 + (5 / LOGICAL_HEIGHT) * rect.height;
    fireEvent.pointerMove(frame, { pointerId: 1, clientX: moveX, clientY: moveY });
    fireEvent.pointerUp(frame, { pointerId: 1, clientX: moveX, clientY: moveY });

    await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
    const action = mocked.applyAction.mock.calls.at(-1)?.[1];
    expect(action).toMatchObject({ type: "updateParts" });
    if (action?.type === "updateParts") {
      const updates = new Map(action.updates.map((entry) => [entry.id, entry.patch]));
      expect(updates.get(1)?.x).toBeCloseTo(10, 1);
      expect(updates.get(1)?.z).toBeCloseTo(5, 1);
      expect(updates.get(2)?.x).toBeCloseTo(10, 1);
      expect(updates.get(2)?.z).toBeCloseTo(35, 1);
    }
  });

  it("rotates every selected part around the group centre in the 3D preview", async () => {
    mocked.renderPreview.mockResolvedValue(makeFrame());
    useAppStore.setState({ selection: { kind: "parts", ids: [1, 2] } });
    const view = render(<CanvasStage />);
    await waitFor(() => expect(view.container.querySelector(".stage-empty")).toBeNull());
    const frame = frameOf(view);
    const handle = view.container.querySelector(
      '[data-rotate-group="true"]',
    ) as SVGGElement;
    expect(handle).not.toBeNull();
    const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
      handle.getAttribute("transform") ?? "",
    );
    expect(match).not.toBeNull();
    const logicalX = Number(match?.[1]);
    const logicalY = Number(match?.[2]);
    // Group centre at world (0, 17.5), logical (512, 392.5): quarter turn.
    const centerX = 512;
    const centerY = 392.5;
    const dx = logicalX - centerX;
    const dy = logicalY - centerY;
    const targetX = centerX - dy;
    const targetY = centerY + dx;
    fireEvent.pointerDown(handle, {
      pointerId: 1,
      button: 0,
      clientX: (logicalX / LOGICAL_WIDTH) * rect.width,
      clientY: (logicalY / LOGICAL_HEIGHT) * rect.height,
    });
    fireEvent.pointerMove(frame, {
      pointerId: 1,
      clientX: (targetX / LOGICAL_WIDTH) * rect.width,
      clientY: (targetY / LOGICAL_HEIGHT) * rect.height,
    });
    fireEvent.pointerUp(frame, {
      pointerId: 1,
      clientX: (targetX / LOGICAL_WIDTH) * rect.width,
      clientY: (targetY / LOGICAL_HEIGHT) * rect.height,
    });

    await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
    const action = mocked.applyAction.mock.calls.at(-1)?.[1];
    expect(action).toMatchObject({ type: "updateParts" });
    if (action?.type === "updateParts") {
      const updates = new Map(action.updates.map((entry) => [entry.id, entry.patch]));
      expect(updates.get(1)?.rotation).toBe(90);
      expect(updates.get(1)?.x).toBeCloseTo(17.5, 1);
      expect(updates.get(1)?.z).toBeCloseTo(17.5, 1);
      expect(updates.get(2)?.rotation).toBe(90);
      expect(updates.get(2)?.x).toBeCloseTo(-12.5, 1);
      expect(updates.get(2)?.z).toBeCloseTo(17.5, 1);
    }
  });
});
