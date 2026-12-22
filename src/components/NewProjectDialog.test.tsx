import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PedalTemplate, PreviewFrame, Project } from "@/lib/types";
import { DEFAULT_BACKGROUND } from "@/lib/background";

vi.mock("@/lib/ipc", () => ({
  ipc: {
    renderPreview: vi.fn(),
  },
}));

import { ipc } from "@/lib/ipc";
import { createInitialData, useAppStore } from "@/state/store";
import { clearTemplatePreviewCache, NewProjectDialog } from "./NewProjectDialog";

const mocked = vi.mocked(ipc);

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

function makeProject(name: string): Project {
  return {
    schema_version: 1,
    next_id: 1,
    name,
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
    parts: [],
    labels: [],
    lights: [],
    layers: [],
  };
}

function makeTemplate(id: string, name: string, projectName = id): PedalTemplate {
  return {
    id,
    name,
    description: `${name} description`,
    project: makeProject(projectName),
  };
}

function frameWithLabel(text: string): PreviewFrame {
  return {
    meta: {
      width: 2,
      height: 2,
      render_ms: 1,
      top_ppm: 8,
      labels: [
        {
          id: 1,
          text,
          u: 0.5,
          v: 0.2,
          font_rel: 0.05,
          rotation: 0,
          font: 0,
          font_file: null,
          font_weight: 0,
          italic: false,
          underline: false,
          strikethrough: false,
          letter_spacing: 0,
          line_height: 1.2,
          text_align: "Center",
          text_transform: "None",
          color: [1, 1, 1],
          visible: true,
        },
      ],
      assets: [],
      camera: null,
    },
    pixels: new Uint8ClampedArray(16),
  };
}

describe("NewProjectDialog", () => {
  const blank = makeProject("velvet-drive");
  const templates = [
    makeTemplate("blank", "Blank · 1590B", "velvet-drive"),
    makeTemplate("overdrive", "Overdrive", "overdrive"),
  ];

  beforeEach(() => {
    clearTemplatePreviewCache();
    mocked.renderPreview.mockReset().mockImplementation(async (request) =>
      frameWithLabel(request.project.name.toUpperCase()),
    );
    vi.stubGlobal("ImageData", ImageDataStub);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      putImageData: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    useAppStore.setState({
      ...createInitialData(),
      project: blank,
      defaultProject: blank,
      templates,
      dialog: "newProject",
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearTemplatePreviewCache();
  });

  it("shows the template cards with rendered still previews", async () => {
    render(<NewProjectDialog />);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("New project")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Blank · 1590B/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Overdrive/ })).toBeTruthy();

    await waitFor(() => expect(mocked.renderPreview).toHaveBeenCalledTimes(2));
    expect(mocked.renderPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        project: templates[1].project,
        view3d: true,
        orthographic: true,
        yaw: 0,
        pitch: 72,
      }),
    );
    await waitFor(() => expect(screen.getByText("OVERDRIVE")).toBeTruthy());
  });

  it("starts a new project from the chosen template", () => {
    render(<NewProjectDialog />);
    fireEvent.click(screen.getByRole("button", { name: /Overdrive/ }));
    const state = useAppStore.getState();
    expect(state.project?.name).toBe("overdrive");
    expect(state.dialog).toBeNull();
    expect(state.past).toHaveLength(0);
    expect(state.future).toHaveLength(0);
    expect(state.selection).toEqual({ kind: "enclosure" });
    expect(state.status).toEqual({
      kind: "info",
      message: "Started a new project from Overdrive",
    });
  });

  it("closes without changing the project when cancelled", () => {
    render(<NewProjectDialog />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    const state = useAppStore.getState();
    expect(state.dialog).toBeNull();
    expect(state.project?.name).toBe("velvet-drive");
  });

  it("reuses cached previews when the dialog reopens", async () => {
    const first = render(<NewProjectDialog />);
    await waitFor(() => expect(mocked.renderPreview).toHaveBeenCalledTimes(2));
    first.unmount();
    render(<NewProjectDialog />);
    expect(screen.getByText("OVERDRIVE")).toBeTruthy();
    expect(mocked.renderPreview).toHaveBeenCalledTimes(2);
  });

  it("falls back to the blank default when no templates are loaded", () => {
    useAppStore.setState({ templates: [] });
    render(<NewProjectDialog />);
    expect(screen.getByRole("button", { name: /Blank · 1590B/ })).toBeTruthy();
  });
});
