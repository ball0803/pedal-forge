import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Project } from "@/lib/types";
import { DEFAULT_BACKGROUND } from "@/lib/background";

vi.mock("@/lib/ipc", () => ({
  ipc: {
    applyAction: vi.fn(),
  },
}));

import { ipc } from "@/lib/ipc";
import { QuickAddMenu } from "@/components/QuickAddMenu";
import { createInitialData, useAppStore } from "@/state/store";

const mocked = vi.mocked(ipc);

function makeProject(): Project {
  return {
    schema_version: 1,
    next_id: 1,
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
    parts: [],
    labels: [],
    lights: [],
    layers: [],
  };
}

beforeEach(() => {
  cleanup();
  useAppStore.setState({
    ...createInitialData(),
    project: makeProject(),
    viewMode: "fast",
  });
  mocked.applyAction.mockReset().mockResolvedValue(makeProject());
});

describe("QuickAddMenu", () => {
  it("shows only icons anchored to the captured pointer and adds at the captured point", async () => {
    useAppStore
      .getState()
      .openQuickAdd({ x: 100, y: 120, world: { x: 12, z: -8 } });
    render(<QuickAddMenu />);

    const menu = screen.getByRole("menu", { name: "Add part" });
    expect(menu.style.left).toBe("110px");
    expect(menu.style.top).toBe("130px");
    const buttons = screen.getAllByRole("menuitem");
    expect(buttons).toHaveLength(9);
    expect(buttons.every((button) => button.textContent === "")).toBe(true);

    fireEvent.click(screen.getByRole("menuitem", { name: "Add a knob to the top face" }));
    expect(useAppStore.getState().quickAdd).toBeNull();
    await waitFor(() =>
      expect(mocked.applyAction).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ type: "addPart", kind: "Knob", x: 12, z: -8 }),
      ),
    );
  });

  it("keeps the captured point for an asset picked from the dialog", () => {
    useAppStore
      .getState()
      .openQuickAdd({ x: 100, y: 120, world: { x: -4, z: 6 } });
    render(<QuickAddMenu />);

    fireEvent.click(
      screen.getByRole("menuitem", {
        name: "Import an SVG or transparent PNG symbol or icon",
      }),
    );
    const state = useAppStore.getState();
    expect(state.quickAdd).toBeNull();
    expect(state.dialog).toBe("assetPicker");
    expect(state.pendingPlacement).toEqual({ x: -4, z: 6 });
  });

  it("closes on Escape and outside pointer presses", () => {
    render(<QuickAddMenu />);
    act(() => {
      useAppStore
        .getState()
        .openQuickAdd({ x: 50, y: 60, world: { x: 0, z: 0 } });
    });
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(useAppStore.getState().quickAdd).toBeNull();

    act(() => {
      useAppStore
        .getState()
        .openQuickAdd({ x: 50, y: 60, world: { x: 0, z: 0 } });
    });
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(useAppStore.getState().quickAdd).toBeNull();
  });
});
