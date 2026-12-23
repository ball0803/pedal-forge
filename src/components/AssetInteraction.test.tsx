import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Part, PreviewFrame, Project } from "@/lib/types";

vi.mock("@/lib/ipc", () => ({
  ipc: {
    artworkSrc: vi.fn().mockResolvedValue("data:image/png;base64,"),
    renderPreview: vi.fn(),
    applyAction: vi.fn(),
  },
}));

import { CanvasStage } from "@/components/CanvasStage";
import { FastStage } from "@/components/FastStage";
import { createInitialData, useAppStore } from "@/state/store";
import {
  ASSET_DATA_URL,
  angledCamera,
  ImageDataStub,
  makeAsset,
  makePreviewFrame,
  makeProject as makeProjectFixture,
  mocked,
  rect,
} from "@/test/factories";

function makeProject(parts: Part[] = [makeAsset(3)]): Project {
  return makeProjectFixture({ next_id: 10, parts });
}

function makePerspectiveFrame(): PreviewFrame {
  return makePreviewFrame({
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
  });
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
