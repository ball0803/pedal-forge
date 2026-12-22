import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { Part, PreviewFrame, Project } from "@/lib/types";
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
    indicator_ticks: false,
    indicator_minmax: false,
    indicator_steps: 10,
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
  });
});
