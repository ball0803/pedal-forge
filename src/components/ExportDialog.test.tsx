import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { BakeEvent, Bootstrap, PreviewFrame, Project } from "@/lib/types";
import { DEFAULT_BACKGROUND } from "@/lib/background";

vi.mock("@/lib/ipc", () => ({
  ipc: {
    bootstrap: vi.fn(),
    applyAction: vi.fn(),
    pick: vi.fn(),
    renderPreview: vi.fn(),
    startBake: vi.fn(),
    cancelBake: vi.fn(),
    preflight: vi.fn(),
    saveSettings: vi.fn(),
    chooseExportFolder: vi.fn(),
    openFolder: vi.fn(),
    saveProject: vi.fn(),
    openProject: vi.fn(),
  },
  slugify: (name: string) =>
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "pedal",
}));

import { ipc } from "@/lib/ipc";
import { ExportDialog } from "@/components/ExportDialog";
import { createInitialData, useAppStore } from "@/state/store";

const mocked = vi.mocked(ipc);

function makeProject(): Project {
  return {
    schema_version: 1,
    next_id: 2,
    name: "My Pedal",
    enclosure: {
      preset: "1590B",
      w: 60.5,
      d: 112,
      h: 31,
      corner: 5,
      material: "Powder",
      color: [0.1, 0.1, 0.12],
      screws: true,
    },
    background: { ...DEFAULT_BACKGROUND },
    parts: [],
    labels: [],
    lights: [],
    layers: [],
  };
}

const blenderFound = { found: true, path: "/opt/blender/blender", error: null };

const preflightOk = {
  ok: true,
  blender: blenderFound,
  export_root: "/exports",
  error: null,
};

function bootstrapPayload(): Bootstrap {
  return {
    project: makeProject(),
    presets: [{ name: "1590B", w: 60.5, d: 112, h: 31, corner: 5 }],
    templates: [],
    settings: {
      blender_path: null,
      export_dir: null,
      render_projection: "orthographic",
      render_yaw: 0,
      render_pitch: 72,
      render_width: 1200,
      render_height: 900,
      render_quality: "standard",
    },
    blender: blenderFound,
    export_root: "/exports",
    view3d: false,
    is_desktop: true,
  };
}

function pressableButton(text: string): HTMLButtonElement {
  const button = Array.from(document.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === text,
  );
  if (!button) {
    throw new Error(`No button reads "${text}"`);
  }
  return button;
}

interface BakeControl {
  emit: ((event: BakeEvent) => void) | null;
  finish: (() => void) | null;
}

function previewFrame(): PreviewFrame {
  return {
    meta: {
      width: 2,
      height: 2,
      render_ms: 1,
      top_ppm: 8,
      labels: [],
      camera: null,
    },
    pixels: new Uint8ClampedArray(16),
  };
}

function controlBake(): BakeControl {
  const control: BakeControl = { emit: null, finish: null };
  // The command resolves once the job has started; the result arrives later
  // on the channel through `emit`.
  mocked.startBake.mockImplementation((_project, onEvent) => {
    control.emit = onEvent;
    return Promise.resolve();
  });
  return control;
}

beforeEach(() => {
  cleanup();
  useAppStore.setState(createInitialData());
  useAppStore.setState({
    project: makeProject(),
    presets: [{ name: "1590B", w: 60.5, d: 112, h: 31, corner: 5 }],
    isDesktop: true,
    exportRoot: "/exports",
    blender: blenderFound,
    dialog: "export",
  });
  mocked.bootstrap.mockReset().mockResolvedValue(bootstrapPayload());
  mocked.preflight.mockReset().mockResolvedValue(preflightOk);
  mocked.startBake.mockReset().mockResolvedValue(undefined);
  mocked.cancelBake.mockReset().mockResolvedValue(undefined);
  mocked.openFolder.mockReset().mockResolvedValue(undefined);
  mocked.renderPreview.mockReset().mockResolvedValue(previewFrame());
  mocked.saveSettings.mockReset();
  mocked.chooseExportFolder.mockReset();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ExportDialog", () => {
  it("checks Blender, runs a bake and lists the finished bundle", async () => {
    const control = controlBake();
    const view = render(<ExportDialog />);

    expect(view.getByText("Export bundle with Cycles")).toBeTruthy();
    expect(view.getByText("Checking Blender…")).toBeTruthy();

    await waitFor(() => expect(view.getByText("Blender ready")).toBeTruthy());
    expect(mocked.preflight).toHaveBeenCalledTimes(1);
    expect(view.getByText("/exports/my-pedal")).toBeTruthy();
    const start = pressableButton("Start export");
    expect(start.disabled).toBe(false);

    fireEvent.click(start);
    expect(mocked.startBake).toHaveBeenCalledTimes(1);
    expect(view.getByText("Waiting for Blender to report progress…")).toBeTruthy();
    expect(view.getByText("00:00")).toBeTruthy();
    expect(view.getByText("Cancel export")).toBeTruthy();
    expect(view.getByText(/the export keeps running/)).toBeTruthy();

    act(() => {
      control.emit?.({ type: "progress", message: "Rendering faceplate pass 1/3" });
    });
    // The newest line is shown both as the headline and highlighted in the log.
    expect(view.getAllByText("Rendering faceplate pass 1/3")).toHaveLength(2);
    expect(view.queryByText("Waiting for Blender to report progress…")).toBeNull();

    act(() => {
      control.emit?.({
        type: "done",
        ok: true,
        out_dir: "/exports/my-pedal",
        summary: "12 files · 48 MB",
        zip_path: "/exports/my-pedal/my-pedal-assets.zip",
        files: [
          { path: "pedal.json", bytes: 1024 },
          { path: "pedal-hero.png", bytes: 2048 },
          { path: "sprites/knob-01.png", bytes: 512 },
          { path: "sprites/knob-02.png", bytes: 768 },
        ],
        error: null,
        cancelled: false,
      });
    });
    await act(async () => {
      control.finish?.();
      await Promise.resolve();
    });

    expect(view.getByText("Export complete")).toBeTruthy();
    expect(view.getByText("12 files · 48 MB")).toBeTruthy();
    expect(view.getByText("pedal-hero.png")).toBeTruthy();
    expect(view.getByText("sprites/")).toBeTruthy();
    expect(view.getByText("2 files")).toBeTruthy();
    expect(view.getByText("1 KB")).toBeTruthy();

    fireEvent.click(pressableButton("Open export folder"));
    await waitFor(() =>
      expect(mocked.openFolder).toHaveBeenCalledWith("/exports/my-pedal"),
    );
  });

  it("reports a failed bake, copies the log and offers a retry", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    mocked.startBake.mockImplementation(async (_project, onEvent) => {
      onEvent({ type: "progress", message: "Loading Blender scene" });
      onEvent({
        type: "done",
        ok: false,
        out_dir: null,
        summary: null,
        zip_path: null,
        files: [],
        error: "Blender exited with code 1",
        cancelled: false,
      });
    });
    const view = render(<ExportDialog />);
    await waitFor(() => expect(pressableButton("Start export").disabled).toBe(false));

    await act(async () => {
      fireEvent.click(pressableButton("Start export"));
    });
    await waitFor(() => expect(view.getByText("Export failed")).toBeTruthy());
    expect(view.getByText(/Blender exited with code 1/)).toBeTruthy();
    const startCalls = mocked.startBake.mock.calls.length;

    fireEvent.click(pressableButton("Copy log"));
    await waitFor(() => expect(view.getByText("Copied")).toBeTruthy());
    expect(writeText).toHaveBeenCalledWith(
      "Loading Blender scene\n\nBlender exited with code 1",
    );

    await act(async () => {
      fireEvent.click(pressableButton("Retry"));
    });
    await waitFor(() => expect(mocked.startBake.mock.calls.length).toBeGreaterThan(startCalls));
  });

  it("cancels a running bake and shows the cancelled state", async () => {
    const control = controlBake();
    const view = render(<ExportDialog />);
    await waitFor(() => expect(pressableButton("Start export").disabled).toBe(false));

    fireEvent.click(pressableButton("Start export"));
    fireEvent.click(pressableButton("Cancel export"));
    await waitFor(() => expect(mocked.cancelBake).toHaveBeenCalledTimes(1));

    act(() => {
      control.emit?.({
        type: "done",
        ok: false,
        out_dir: null,
        summary: null,
        zip_path: null,
        files: [],
        error: null,
        cancelled: true,
      });
    });
    await act(async () => {
      control.finish?.();
      await Promise.resolve();
    });

    expect(view.getByText("Export cancelled.")).toBeTruthy();
    expect(pressableButton("Retry")).toBeTruthy();
    expect(view.queryByText("Cancel export")).toBeNull();
  });

  it("shows an export time estimate before starting and updates it with the options", async () => {
    mocked.saveSettings.mockImplementation(async (settings) => ({
      ...bootstrapPayload(),
      settings,
    }));
    const view = render(<ExportDialog />);
    await waitFor(() => expect(view.getByText("Blender ready")).toBeTruthy());

    expect(view.getByText(/Estimated time:/)).toBeTruthy();
    const estimate = () =>
      view.baseElement.querySelector(".export-estimate-value")?.textContent ?? "";
    const initial = estimate();
    expect(initial).toMatch(/^~\d+(?: s| min(?: \d+ s)?)$/);

    fireEvent.click(view.getByText("High"));
    await waitFor(() => expect(estimate()).not.toBe(initial));
    expect(estimate()).toMatch(/^~\d+(?: s| min(?: \d+ s)?)$/);
  });

  it("toggles whether the background is rendered and persists the choice", async () => {
    mocked.saveSettings.mockImplementation(async (settings) => ({
      ...bootstrapPayload(),
      settings,
    }));
    const view = render(<ExportDialog />);
    await waitFor(() => expect(view.getByText("Blender ready")).toBeTruthy());

    const toggle = view.getByRole("switch", { name: "Include background" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(view.getByText(/Render the studio backdrop and floor/)).toBeTruthy();

    fireEvent.click(toggle);
    await waitFor(() =>
      expect(useAppStore.getState().settings.render_background).toBe(false),
    );
    expect(mocked.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({ render_background: false }),
    );
    expect(
      view.getByRole("switch", { name: "Include background" }).getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("notes that a hidden Background layer keeps renders transparent", async () => {
    useAppStore.setState({
      project: {
        ...makeProject(),
        background: { ...DEFAULT_BACKGROUND, visible: false },
      },
    });
    const view = render(<ExportDialog />);
    await waitFor(() => expect(view.getByText("Blender ready")).toBeTruthy());
    expect(view.getByText(/The Background layer is hidden/)).toBeTruthy();
  });

  it("disables Start export and offers Preferences when Blender is missing", async () => {
    mocked.preflight.mockResolvedValueOnce({
      ok: false,
      blender: { found: false, path: null, error: "Blender 4.5+ was not found" },
      export_root: "/exports",
      error: "Blender 4.5+ was not found",
    });
    const view = render(<ExportDialog />);
    await waitFor(() => expect(view.getByText("Open Preferences")).toBeTruthy());

    const start = pressableButton("Start export");
    expect(start.disabled).toBe(true);
    expect(start.getAttribute("title")).toBe("Blender 4.5+ was not found");

    fireEvent.click(pressableButton("Open Preferences"));
    expect(useAppStore.getState().dialog).toBe("settings");
  });

  it("switches the render projection from the export dialog and persists it", async () => {
    mocked.saveSettings.mockImplementation(async (settings) => ({
      ...bootstrapPayload(),
      settings,
    }));
    const view = render(<ExportDialog />);
    await waitFor(() => expect(view.getByText("Blender ready")).toBeTruthy());

    fireEvent.click(view.getByText("Perspective"));
    await waitFor(() =>
      expect(useAppStore.getState().settings.render_projection).toBe("perspective"),
    );
    expect(mocked.saveSettings).toHaveBeenCalledWith({
      blender_path: null,
      export_dir: null,
      render_projection: "perspective",
      render_yaw: 0,
      render_pitch: 72,
      render_width: 1200,
      render_height: 900,
      render_quality: "standard",
    });
    // Changing the render mode must not close the export dialog.
    expect(useAppStore.getState().dialog).toBe("export");
    expect(view.getByText("Blender ready")).toBeTruthy();
  });

  it("orbits the hero orientation from the outline preview, resets it and copies the preview orbit", async () => {
    mocked.saveSettings.mockImplementation(async (settings) => ({
      ...bootstrapPayload(),
      settings,
    }));
    useAppStore.setState({ orbit: { yaw: 35, pitch: 50 } });
    const view = render(<ExportDialog />);
    await waitFor(() => expect(view.getByText("Blender ready")).toBeTruthy());

    const preview = view.getByLabelText("Render orientation preview");
    await waitFor(() =>
      expect(mocked.renderPreview).toHaveBeenCalledWith(
        expect.objectContaining({
          view3d: true,
          yaw: 0,
          pitch: 72,
          orthographic: true,
        }),
      ),
    );

    fireEvent.pointerDown(preview, {
      pointerId: 1,
      button: 0,
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(preview, { pointerId: 1, clientX: 120, clientY: 110 });
    // 0.45° per pixel: yaw 0 - 20 × 0.45 = -9, pitch 72 + 10 × 0.45 = 76.5.
    await waitFor(() =>
      expect(mocked.renderPreview).toHaveBeenCalledWith(
        expect.objectContaining({ yaw: -9, pitch: 76.5 }),
      ),
    );
    // A drag only commits on release.
    expect(useAppStore.getState().settings.render_yaw).toBe(0);
    fireEvent.pointerUp(preview, { pointerId: 1, clientX: 120, clientY: 110 });
    await waitFor(() => {
      const settings = useAppStore.getState().settings;
      expect(settings.render_yaw).toBe(-9);
      expect(settings.render_pitch).toBe(76.5);
    });

    fireEvent.click(pressableButton("Use current view"));
    await waitFor(() => {
      const settings = useAppStore.getState().settings;
      expect(settings.render_yaw).toBe(35);
      expect(settings.render_pitch).toBe(50);
    });
    await waitFor(() =>
      expect(mocked.renderPreview).toHaveBeenCalledWith(
        expect.objectContaining({ yaw: 35, pitch: 50 }),
      ),
    );

    fireEvent.click(pressableButton("Reset"));
    await waitFor(() => {
      const settings = useAppStore.getState().settings;
      expect(settings.render_yaw).toBe(0);
      expect(settings.render_pitch).toBe(72);
    });
    // Option edits keep the dialog open.
    expect(useAppStore.getState().dialog).toBe("export");
  });

  it("accepts manual yaw and pitch entries alongside the outline drag", async () => {
    mocked.saveSettings.mockImplementation(async (settings) => ({
      ...bootstrapPayload(),
      settings,
    }));
    const view = render(<ExportDialog />);
    await waitFor(() => expect(view.getByText("Blender ready")).toBeTruthy());

    const yaw = view.getByLabelText("Render orientation Yaw");
    const pitch = view.getByLabelText("Render orientation Pitch");
    fireEvent.change(yaw, { target: { value: "-45" } });
    fireEvent.blur(yaw);
    await waitFor(() => expect(useAppStore.getState().settings.render_yaw).toBe(-45));
    fireEvent.change(pitch, { target: { value: "30" } });
    fireEvent.blur(pitch);
    await waitFor(() => {
      const settings = useAppStore.getState().settings;
      expect(settings.render_yaw).toBe(-45);
      expect(settings.render_pitch).toBe(30);
    });
    await waitFor(() =>
      expect(mocked.renderPreview).toHaveBeenCalledWith(
        expect.objectContaining({ yaw: -45, pitch: 30 }),
      ),
    );
  });

  it("lets the user choose a different export folder and restore the default", async () => {
    mocked.saveSettings.mockImplementation(async (settings) => ({
      ...bootstrapPayload(),
      settings,
      export_root: settings.export_dir ?? "/exports",
    }));
    mocked.chooseExportFolder.mockResolvedValue("/new/export-root");
    const view = render(<ExportDialog />);
    await waitFor(() => expect(view.getByText("Blender ready")).toBeTruthy());
    expect(view.getByText("/exports/my-pedal")).toBeTruthy();

    await act(async () => {
      fireEvent.click(pressableButton("Choose folder…"));
    });
    await waitFor(() => {
      expect(useAppStore.getState().settings.export_dir).toBe("/new/export-root");
      expect(useAppStore.getState().exportRoot).toBe("/new/export-root");
    });
    expect(mocked.chooseExportFolder).toHaveBeenCalledWith("/exports");
    expect(view.getByText("/new/export-root/my-pedal")).toBeTruthy();
    expect(mocked.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({ export_dir: "/new/export-root" }),
    );

    await act(async () => {
      fireEvent.click(pressableButton("Use default"));
    });
    await waitFor(() => {
      expect(useAppStore.getState().settings.export_dir).toBeNull();
      expect(useAppStore.getState().exportRoot).toBe("/exports");
    });
    expect(view.getByText("/exports/my-pedal")).toBeTruthy();
    expect(useAppStore.getState().dialog).toBe("export");
  });

  it("persists hero size presets, custom pixels and render quality", async () => {
    mocked.saveSettings.mockImplementation(async (settings) => ({
      ...bootstrapPayload(),
      settings,
    }));
    const view = render(<ExportDialog />);
    await waitFor(() => expect(view.getByText("Blender ready")).toBeTruthy());

    fireEvent.click(view.getByText("2400×1800"));
    await waitFor(() => {
      const settings = useAppStore.getState().settings;
      expect(settings.render_width).toBe(2400);
      expect(settings.render_height).toBe(1800);
    });

    const width = view.getByLabelText("Export image size Width");
    fireEvent.change(width, { target: { value: "3200" } });
    fireEvent.blur(width);
    await waitFor(() => {
      const settings = useAppStore.getState().settings;
      expect(settings.render_width).toBe(3200);
      expect(settings.render_height).toBe(1800);
    });

    fireEvent.click(view.getByText("High"));
    await waitFor(() =>
      expect(useAppStore.getState().settings.render_quality).toBe("high"),
    );
    expect(mocked.saveSettings).toHaveBeenCalled();
    expect(useAppStore.getState().dialog).toBe("export");
  });

  it("explains that path-traced export is desktop-only in the browser", () => {
    useAppStore.setState({ isDesktop: false, exportRoot: "" });
    const view = render(<ExportDialog />);

    expect(
      view.getByText(/It is not available in the browser preview/),
    ).toBeTruthy();
    expect(view.queryByText("Start export")).toBeNull();
    expect(mocked.preflight).not.toHaveBeenCalled();

    fireEvent.click(pressableButton("Close"));
    expect(useAppStore.getState().dialog).toBeNull();
  });
});
