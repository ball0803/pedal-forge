import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type {
  CameraMeta,
  Part,
  PreviewFrame,
  Project,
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

const angledCamera: CameraMeta = {
  origin: [0, 100, 60],
  right: [1, 0, 0],
  up: [0, 0.6, -0.8],
  fwd: [0, -0.8, -0.6],
  tan_w: 0.36586,
  tan_h: 0.26795,
  orthographic: false,
};

const ASSET_DATA_URL = "data:image/png;base64,AAAA";

function makeAsset(id: number, overrides: Partial<Part> = {}): Part {
  return {
    id,
    kind: "Asset",
    name: `Asset ${id}`,
    x: 0,
    z: 0,
    size: 20,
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
    rotation: 20,
    asset_data: ASSET_DATA_URL,
    asset_aspect: 1.5,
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

function makeProject(parts: Part[] = [makeAsset(3)]): Project {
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
    parts,
    labels: [],
    lights: [],
    layers: [],
  };
}

function makePerspectiveFrame(): PreviewFrame {
  return {
    meta: {
      width: 2,
      height: 2,
      render_ms: 1,
      top_ppm: 8,
      labels: [],
      assets: [
        {
          id: 3,
          u: 0.5,
          v: 0.5,
          w_rel: 0.12,
          h_rel: 0.08,
          rotation: 20,
          data_url: ASSET_DATA_URL,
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

beforeEach(() => {
  cleanup();
  useAppStore.setState(createInitialData());
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect);
  mocked.artworkSrc.mockReset().mockResolvedValue("data:image/png;base64,");
  mocked.renderPreview.mockReset();
  mocked.applyAction.mockReset().mockImplementation(async (project) => project);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("3D stage asset overlays", () => {
  beforeEach(() => {
    useAppStore.setState({ project: makeProject(), viewMode: "3d" });
    mocked.renderPreview.mockReset().mockResolvedValue(makePerspectiveFrame());
    vi.stubGlobal("ImageData", ImageDataStub);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      putImageData: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
  });

  it("lays the asset image on the perspective top face and selects it on click", async () => {
    const view = render(<CanvasStage />);
    await waitFor(() =>
      expect(view.container.querySelector('[data-asset-id="3"]')).not.toBeNull(),
    );
    const image = view.container.querySelector('[data-asset-id="3"]') as HTMLElement;
    expect(image.classList.contains("is-interactive")).toBe(true);
    expect(image.style.transform).toContain("matrix3d(");
    expect(image.style.transform).not.toContain("rotate(");

    const frame = view.container.querySelector(".stage-frame") as HTMLElement;
    fireEvent.pointerDown(image, {
      pointerId: 1,
      button: 0,
      clientX: 400,
      clientY: 300,
    });
    expect(useAppStore.getState().selection).toEqual({ kind: "part", id: 3 });
    expect(view.container.querySelector('[data-part-selection-id="3"]')).not.toBeNull();
    fireEvent.pointerUp(frame, { pointerId: 1, clientX: 400, clientY: 300 });
  });

  it("leaves a locked asset image non-interactive", async () => {
    useAppStore.setState({
      project: makeProject([makeAsset(3, { locked: true })]),
      viewMode: "3d",
    });
    const view = render(<CanvasStage />);
    await waitFor(() =>
      expect(view.container.querySelector('[data-asset-id="3"]')).not.toBeNull(),
    );
    const image = view.container.querySelector('[data-asset-id="3"]') as HTMLElement;
    expect(image.classList.contains("is-interactive")).toBe(false);
  });
});

describe("FastStage 3D preview assets", () => {
  it("draws asset images on the perspective top face in the preview modal", async () => {
    useAppStore.setState({ project: makeProject(), viewMode: "fast" });
    mocked.renderPreview.mockReset().mockResolvedValue(makePerspectiveFrame());
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      putImageData: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    const view = render(<FastStage />);
    fireEvent.click(screen.getByText("Preview 3D"));

    await waitFor(() =>
      expect(view.container.querySelector(".fast-preview .stage-asset")).not.toBeNull(),
    );
    const image = view.container.querySelector(
      ".fast-preview .stage-asset",
    ) as HTMLElement;
    expect(image.getAttribute("src")).toBe(ASSET_DATA_URL);
    expect(image.style.transform).toContain("matrix3d(");
  });
});
