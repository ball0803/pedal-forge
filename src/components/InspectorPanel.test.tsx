import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Background, BackgroundGradient, EnclosureArt, Project } from "@/lib/types";
import { DEFAULT_BACKGROUND } from "@/lib/background";

vi.mock("@/lib/ipc", () => ({
  ipc: {
    artworkSrc: vi.fn().mockResolvedValue("data:image/png;base64,"),
    importArtwork: vi.fn(),
    applyAction: vi.fn(),
  },
}));

import { ipc } from "@/lib/ipc";
import { createInitialData, useAppStore, type AppState } from "@/state/store";
import { InspectorPanel } from "./InspectorPanel";

const mocked = vi.mocked(ipc);

function makeProject(background: Background = { ...DEFAULT_BACKGROUND }): Project {
  return {
    schema_version: 1,
    next_id: 1,
    name: "Background test",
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
    background,
    parts: [],
    labels: [],
    lights: [],
    layers: [],
  };
}

const makeGradient = (
  overrides: Partial<BackgroundGradient> = {},
): BackgroundGradient => ({
  kind: "linear",
  angle: 180,
  stops: [
    { position: 0, color: [1, 0, 0] },
    { position: 100, color: [0, 0, 1] },
  ],
  ...overrides,
});

const makeImage = (overrides: Partial<EnclosureArt> = {}): EnclosureArt => ({
  file: "bg.png",
  name: "studio.png",
  width: 1600,
  height: 900,
  fit: "Cover",
  rotation: 0,
  wrap_sides: false,
  ...overrides,
});

describe("InspectorPanel background controls", () => {
  const dispatch = vi.fn<AppState["dispatch"]>();

  beforeEach(() => {
    dispatch.mockReset().mockResolvedValue(undefined);
    mocked.artworkSrc.mockReset().mockResolvedValue("data:image/png;base64,");
    mocked.importArtwork.mockReset().mockResolvedValue(makeImage());
    useAppStore.setState({
      ...createInitialData(),
      project: makeProject(),
      selection: { kind: "background" },
      dispatch,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the background header and a single colour control", () => {
    render(<InspectorPanel />);
    expect(screen.getByText("Background")).toBeTruthy();
    expect(screen.getByText("Colour · Studio floor")).toBeTruthy();
    expect(screen.getByText("Backdrop")).toBeTruthy();
    expect(screen.getAllByLabelText("Colour")).toHaveLength(1);
    expect(screen.queryByLabelText("Bottom colour")).toBeNull();
    expect(screen.queryByLabelText("Floor colour")).toBeNull();
    expect(screen.queryByRole("button", { name: "Solid" })).toBeNull();
  });

  it("dispatches setBackground for presets, colour, floor and shadow", () => {
    render(<InspectorPanel />);

    fireEvent.click(screen.getByRole("button", { name: "Charcoal" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      {
        type: "setBackground",
        patch: { color: [0.12, 0.13, 0.15] },
      },
      undefined,
    );

    fireEvent.click(screen.getByRole("button", { name: "Paper white" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      {
        type: "setBackground",
        patch: { color: [0.9, 0.9, 0.88] },
      },
      undefined,
    );

    const colour = screen.getByLabelText("Colour") as HTMLInputElement;
    fireEvent.change(colour, { target: { value: "#ff0000" } });
    fireEvent.blur(colour);
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "setBackground", patch: { color: [1, 0, 0] } },
      { coalesce: "background:color" },
    );

    fireEvent.click(screen.getByRole("switch", { name: "Studio floor" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "setBackground", patch: { floor: false } },
      undefined,
    );

    const shadow = screen.getByRole("slider", { name: "Cast shadow" });
    fireEvent.change(shadow, { target: { value: "40" } });
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "setBackground", patch: { shadow: 0.4 } },
      { coalesce: "background:shadow" },
    );
  });

  it("previews an active gradient and reports it in the background header", () => {
    useAppStore.setState({
      project: makeProject({
        ...DEFAULT_BACKGROUND,
        gradient: makeGradient({
          angle: 135,
          stops: [
            { position: 0, color: [1, 0, 0] },
            { position: 100, color: [0, 0, 1] },
          ],
        }),
      }),
    });
    render(<InspectorPanel />);
    expect(screen.getByText("Gradient · Studio floor")).toBeTruthy();
    const swatch = screen.getByRole("button", { name: "Colour picker" });
    expect(swatch.style.background).toContain("linear-gradient");
    expect(swatch.style.background).toContain("135deg");
  });

  it("dispatches setBackgroundGradient from the colour picker", () => {
    render(<InspectorPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Colour picker" }));
    const dialog = screen.getByRole("dialog", { name: "Choose colour" });

    fireEvent.click(within(dialog).getByRole("button", { name: "Linear" }));
    const defaultStops = [
      { position: 0, color: [22 / 255, 26 / 255, 34 / 255] },
      { position: 100, color: [134 / 255, 136 / 255, 140 / 255] },
    ];
    expect(dispatch).toHaveBeenLastCalledWith(
      {
        type: "setBackgroundGradient",
        gradient: {
          kind: "linear",
          angle: 180,
          stops: defaultStops,
        },
      },
      { coalesce: "background:gradient" },
    );

    const angleDial = within(dialog).getByRole("slider", { name: "Gradient angle" });
    fireEvent.pointerDown(angleDial, { clientY: 200, button: 0, pointerId: 51 });
    fireEvent.pointerMove(angleDial, { clientY: 110, pointerId: 51 });
    fireEvent.pointerUp(angleDial, { clientY: 110, pointerId: 51 });
    expect(dispatch).toHaveBeenLastCalledWith(
      {
        type: "setBackgroundGradient",
        gradient: {
          kind: "linear",
          angle: 270,
          stops: defaultStops,
        },
      },
      { coalesce: "background:gradient" },
    );

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Use Brass gradient" }),
    );
    expect(dispatch).toHaveBeenLastCalledWith(
      {
        type: "setBackgroundGradient",
        gradient: {
          kind: "linear",
          angle: 270,
          stops: [
            { position: 0, color: [242 / 255, 186 / 255, 87 / 255] },
            { position: 50, color: [227 / 255, 166 / 255, 64 / 255] },
            { position: 100, color: [95 / 255, 63 / 255, 18 / 255] },
          ],
        },
      },
      { coalesce: "background:gradient" },
    );

    fireEvent.click(within(dialog).getByRole("button", { name: "Solid" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "setBackgroundGradient", gradient: null },
      { coalesce: "background:gradient" },
    );
  });

  it("clears an active gradient when a studio look preset is applied", () => {
    useAppStore.setState({
      project: makeProject({
        ...DEFAULT_BACKGROUND,
        gradient: makeGradient(),
      }),
    });
    render(<InspectorPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Charcoal" }));
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(dispatch.mock.calls[0]).toEqual([
      { type: "setBackgroundGradient", gradient: null },
      undefined,
    ]);
    expect(dispatch.mock.calls[1]).toEqual([
      { type: "setBackground", patch: { color: [0.12, 0.13, 0.15] } },
      undefined,
    ]);
  });

  it("imports a background image from the empty state", async () => {
    render(<InspectorPanel />);
    expect(
      screen.getByText(
        "Import a PNG to replace the colour backdrop and texture the studio floor.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Import PNG…" }));
    await waitFor(() => {
      expect(dispatch).toHaveBeenCalledWith({
        type: "setBackgroundImage",
        art: makeImage(),
      });
    });
  });

  it("shows image details, updates fit and clears the image", async () => {
    useAppStore.setState({
      project: makeProject({
        ...DEFAULT_BACKGROUND,
        image: makeImage(),
      }),
    });
    render(<InspectorPanel />);

    expect(screen.getByText("Image · Studio floor")).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByAltText("Background image studio.png")).toBeTruthy();
    });
    expect(screen.getByText("1600 × 900 px")).toBeTruthy();

    const fit = screen.getByLabelText("Fit") as HTMLSelectElement;
    fireEvent.change(fit, { target: { value: "Contain" } });
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "updateBackgroundImage",
      patch: { fit: "Contain" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "clearBackgroundImage" });
  });
});
