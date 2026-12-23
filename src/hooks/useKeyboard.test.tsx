import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { DEFAULT_ORBIT } from "@/lib/format";
import { registerStagePointResolver } from "@/lib/stagePoint";
import { createInitialData, useAppStore } from "@/state/store";
import { Harness, makeProject } from "@/test/factories";

let unregister: (() => void) | null = null;

beforeEach(() => {
  cleanup();
  useAppStore.setState({
    ...createInitialData(),
    project: makeProject(),
    viewMode: "3d",
  });
});

afterEach(() => {
  unregister?.();
  unregister = null;
});

describe("global shortcuts", () => {
  it("toggles between Fast · Edit and 3D Preview with Tab", () => {
    render(<Harness />);
    fireEvent.keyDown(window, { key: "Tab" });
    expect(useAppStore.getState().viewMode).toBe("fast");
    fireEvent.keyDown(window, { key: "Tab" });
    expect(useAppStore.getState().viewMode).toBe("3d");
  });

  it("opens the quick-add palette at the pointer with the top-face point from Ctrl+A", () => {
    unregister = registerStagePointResolver((x, y) =>
      x === 200 && y === 150 ? { x: 12.5, z: -8 } : null,
    );
    render(<Harness />);
    fireEvent.pointerMove(window, { clientX: 200, clientY: 150 });
    fireEvent.keyDown(window, { key: "a", ctrlKey: true });
    const state = useAppStore.getState();
    expect(state.quickAdd).toEqual({
      x: 200,
      y: 150,
      world: { x: 12.5, z: -8 },
    });
  });

  it("saves with Ctrl+S and saves as with Ctrl+Shift+S", () => {
    render(<Harness />);
    const state = useAppStore.getState();
    const save = vi.spyOn(state, "saveProject").mockResolvedValue(undefined);
    const saveAs = vi.spyOn(state, "saveProjectAs").mockResolvedValue(undefined);
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    expect(save).toHaveBeenCalledTimes(1);
    expect(saveAs).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "s", ctrlKey: true, shiftKey: true });
    expect(saveAs).toHaveBeenCalledTimes(1);
    save.mockRestore();
    saveAs.mockRestore();
  });

  it("resets the 3D preview orbit with Ctrl+R without reloading", () => {
    render(<Harness />);
    useAppStore.setState({ viewMode: "3d", orbit: { yaw: 48, pitch: 20 } });
    const event = new KeyboardEvent("keydown", {
      key: "r",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(useAppStore.getState().orbit).toEqual(DEFAULT_ORBIT);
  });

  it("keeps text entry shortcuts local and ignores Tab while a dialog is open", () => {
    render(<Harness />);
    const input = document.createElement("input");
    input.type = "text";
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: "a", ctrlKey: true });
    expect(useAppStore.getState().quickAdd).toBeNull();
    input.remove();

    useAppStore.setState({ dialog: "about" });
    fireEvent.keyDown(window, { key: "Tab" });
    expect(useAppStore.getState().viewMode).toBe("3d");
  });

  it("blurs a focused text field when a press lands outside it on a prevented target", () => {
    render(<Harness />);
    const input = document.createElement("input");
    input.type = "text";
    const stage = document.createElement("div");
    stage.addEventListener("pointerdown", (event) => event.preventDefault());
    document.body.append(input, stage);
    input.focus();
    expect(document.activeElement).toBe(input);

    // Pressing inside the field is ordinary caret placement; it stays focused.
    fireEvent.pointerDown(input);
    expect(document.activeElement).toBe(input);

    // A press on the canvas/stage must drop focus so shortcuts work again.
    fireEvent.pointerDown(stage);
    expect(document.activeElement).not.toBe(input);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Tab" });
    expect(useAppStore.getState().viewMode).toBe("fast");
    input.remove();
    stage.remove();
  });
});
