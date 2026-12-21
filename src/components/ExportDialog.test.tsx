import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { BakeEvent, Bootstrap, Project } from "@/lib/types";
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
    settings: { blender_path: null, export_dir: null, render_projection: "orthographic" },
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
  mocked.saveSettings.mockReset();
});

afterEach(() => {
  cleanup();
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
    });
    // Changing the render mode must not close the export dialog.
    expect(useAppStore.getState().dialog).toBe("export");
    expect(view.getByText("Blender ready")).toBeTruthy();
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
