import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { topPpm } from "@/lib/format";
import {
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  type CameraMeta,
  type Label,
  type PreviewFrame,
  type Project,
} from "@/lib/types";

vi.mock("@/lib/ipc", () => ({
  ipc: {
    artworkSrc: vi.fn().mockResolvedValue("data:image/png;base64,"),
    renderPreview: vi.fn(),
    applyAction: vi.fn(),
  },
}));

import { ipc } from "@/lib/ipc";
import { CanvasStage } from "@/components/CanvasStage";
import { FastStage } from "@/components/FastStage";
import { createInitialData, useAppStore } from "@/state/store";

const mocked = vi.mocked(ipc);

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

function makeLabel(overrides: Partial<Label> = {}): Label {
  return {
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
    ...overrides,
  };
}

function makeProject(labels: Label[] = [makeLabel()]): Project {
  return {
    schema_version: 1,
    next_id: 10,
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
    background: {
      color: [22 / 255, 26 / 255, 34 / 255],
      gradient: null,
      image: null,
      floor: true,
      shadow: 0.65,
      visible: true,
      locked: false,
    },
    parts: [],
    labels,
    lights: [],
    layers: [],
  };
}

const angledCamera: CameraMeta = {
  origin: [0, 100, 60],
  right: [1, 0, 0],
  up: [0, 0.6, -0.8],
  fwd: [0, -0.8, -0.6],
  tan_w: 0.36586,
  tan_h: 0.26795,
  orthographic: false,
};

function makePerspectiveFrame(): PreviewFrame {
  return {
    meta: {
      width: 2,
      height: 2,
      render_ms: 1,
      top_ppm: 8,
      labels: [
        {
          id: 1,
          text: "GAIN",
          u: 0.5,
          v: 0.5,
          font_rel: 0.03,
          rotation: 0,
          font: 0,
          color: [0.95, 0.95, 0.9],
          visible: true,
        },
      ],
      camera: angledCamera,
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

function fastClient(worldX: number, worldZ: number): {
  clientX: number;
  clientY: number;
} {
  const ppm = topPpm(makeProject().enclosure);
  return {
    clientX: rect.left + (0.5 + (worldX * ppm) / LOGICAL_WIDTH) * rect.width,
    clientY: rect.top + (0.5 + (worldZ * ppm) / LOGICAL_HEIGHT) * rect.height,
  };
}

beforeEach(() => {
  cleanup();
  useAppStore.setState(createInitialData());
  useAppStore.setState({ project: makeProject(), viewMode: "fast" });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect);
  mocked.artworkSrc.mockReset().mockResolvedValue("data:image/png;base64,");
  mocked.renderPreview.mockReset();
  mocked.applyAction
    .mockReset()
    .mockImplementation(async (project, action) => {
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
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("fast stage labels", () => {
  it("selects a label when its text is clicked and shows the selection frame", () => {
    const view = render(<FastStage />);
    const span = view.container.querySelector('[data-label-id="1"]') as HTMLElement;
    expect(span).toBeTruthy();
    expect(span.classList.contains("is-interactive")).toBe(true);

    const point = fastClient(0, -20);
    fireEvent.pointerDown(span, { pointerId: 1, button: 0, ...point });
    expect(useAppStore.getState().selection).toEqual({ kind: "label", id: 1 });
    expect(view.container.querySelector('[data-part-selection-id="1"]')).not.toBeNull();

    fireEvent.pointerUp(span, { pointerId: 1, ...point });
  });

  it("drags a label on the fast stage", async () => {
    const view = render(<FastStage />);
    const frame = view.container.querySelector(".stage-frame") as HTMLElement;
    const span = view.container.querySelector('[data-label-id="1"]') as HTMLElement;
    const start = fastClient(0, -20);
    const end = fastClient(10, -10);
    fireEvent.pointerDown(span, { pointerId: 1, button: 0, ...start });
    fireEvent.pointerMove(frame, { pointerId: 1, ...end });
    fireEvent.pointerUp(frame, { pointerId: 1, ...end });

    await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
    const action = mocked.applyAction.mock.calls.at(-1)?.[1];
    expect(action).toMatchObject({ type: "updateLabel", id: 1 });
    if (action?.type === "updateLabel") {
      expect(action.patch.x).toBeCloseTo(10, 3);
      expect(action.patch.z).toBeCloseTo(-10, 3);
    }
  });

  it("resizes a label from its selection frame corner", async () => {
    useAppStore.setState({ selection: { kind: "label", id: 1 } });
    const view = render(<FastStage />);
    const frame = view.container.querySelector(".stage-frame") as HTMLElement;
    const handle = view.container.querySelector(
      '[data-resize-part="1"][data-resize-handle="2"]',
    ) as SVGGElement;
    expect(handle).toBeTruthy();

    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, ...fastClient(10, -20) });
    fireEvent.pointerMove(frame, { pointerId: 1, ...fastClient(20, -20) });
    fireEvent.pointerUp(frame, { pointerId: 1, ...fastClient(20, -20) });

    await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
    const action = mocked.applyAction.mock.calls.at(-1)?.[1];
    expect(action).toMatchObject({ type: "updateLabel", id: 1 });
    if (action?.type === "updateLabel") {
      expect(action.patch.size).toBeCloseTo(4.8, 3);
    }
  });

  it("does not make a locked label interactive", () => {
    useAppStore.setState({ project: makeProject([makeLabel({ locked: true })]) });
    const view = render(<FastStage />);
    const span = view.container.querySelector('[data-label-id="1"]') as HTMLElement;
    expect(span).toBeTruthy();
    expect(span.classList.contains("is-interactive")).toBe(false);
  });
});

describe("3D stage labels", () => {
  beforeEach(() => {
    useAppStore.setState({ project: makeProject(), viewMode: "3d" });
    mocked.renderPreview.mockReset().mockResolvedValue(makePerspectiveFrame());
    vi.stubGlobal("ImageData", ImageDataStub);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      putImageData: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
  });

  it("projects the label text onto the perspective top face and selects it on click", async () => {
    const view = render(<CanvasStage />);
    await waitFor(() =>
      expect(view.container.querySelector('[data-label-id="1"]')).not.toBeNull(),
    );
    const span = view.container.querySelector('[data-label-id="1"]') as HTMLElement;
    expect(span.style.transform).toContain("matrix3d(");
    expect(span.style.transform).not.toContain("rotate(");

    const frame = view.container.querySelector(".stage-frame") as HTMLElement;
    fireEvent.pointerDown(span, {
      pointerId: 1,
      button: 0,
      clientX: 400,
      clientY: 300,
    });
    expect(useAppStore.getState().selection).toEqual({ kind: "label", id: 1 });
    expect(view.container.querySelector('[data-part-selection-id="1"]')).not.toBeNull();
    fireEvent.pointerUp(frame, { pointerId: 1, clientX: 400, clientY: 300 });
  });
});
