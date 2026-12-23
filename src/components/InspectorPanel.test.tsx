import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type {
  Background,
  BackgroundGradient,
  EnclosureArt,
  Gradient,
  Part,
  Project,
  Rgb,
} from "@/lib/types";
import { DEFAULT_BACKGROUND } from "@/lib/background";
import { hexToRgb } from "@/lib/format";
import { LED_COLOR_PRESETS, ledColorPreset } from "@/lib/ledColors";

vi.mock("@/lib/ipc", () => ({
  ipc: {
    artworkSrc: vi.fn().mockResolvedValue("data:image/png;base64,"),
    importArtwork: vi.fn(),
    importFont: vi.fn(),
    fontSrc: vi.fn().mockResolvedValue(""),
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
  offset_x: 0,
  offset_y: 0,
  scale: 1,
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

  it("shows the lock banner for a locked background and unlocks it", () => {
    useAppStore.setState({
      project: makeProject({
        ...DEFAULT_BACKGROUND,
        locked: true,
      }),
    });
    render(<InspectorPanel />);
    expect(screen.getByText("Layer locked")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "setBackground",
      patch: { locked: false },
    });
  });
});

describe("InspectorPanel gradient controls", () => {
  const dispatch = vi.fn<AppState["dispatch"]>();

  const makeBaseProject = (): Project => {
    const project = makeProject();
    project.parts = [
      {
        id: 1,
        kind: "Knob",
        name: "Drive",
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
      },
    ];
    project.labels = [
      {
        id: 2,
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
      },
    ];
    project.lights = [
      {
        id: 3,
        name: "Key light",
        kind: "Point",
        x: 20,
        y: 80,
        z: 20,
        yaw: 0,
        pitch: 45,
        color: [1, 0.96, 0.9],
        power: 50,
        size: 10,
        spot_angle: 45,
        spot_blend: 0.2,
        enabled: true,
        visible: true,
        locked: false,
        color_tag: 0,
      },
    ];
    return project;
  };

  beforeEach(() => {
    dispatch.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
  });

  it("dispatches setEnclosureGradient from the enclosure colour picker", () => {
    useAppStore.setState({
      ...createInitialData(),
      project: makeBaseProject(),
      selection: { kind: "enclosure" },
      dispatch,
    });
    render(<InspectorPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Colour picker" }));
    const dialog = screen.getByRole("dialog", { name: "Choose colour" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Linear" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "setEnclosureGradient",
        gradient: expect.objectContaining({ kind: "linear", angle: 180 }),
      }),
      { coalesce: "enclosure:gradient" },
    );
  });

  it("dispatches setPartGradient for a part colour and aux colour", () => {
    useAppStore.setState({
      ...createInitialData(),
      project: makeBaseProject(),
      selection: { kind: "part", id: 1 },
      dispatch,
    });
    render(<InspectorPanel />);

    fireEvent.click(screen.getByRole("button", { name: "Body colour picker" }));
    let dialog = screen.getByRole("dialog", { name: "Choose body colour" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Linear" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "setPartGradient",
        id: 1,
        slot: "color",
        gradient: expect.objectContaining({ kind: "linear" }),
      }),
      { coalesce: "part:1:color:gradient" },
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Close colour picker" }));

    fireEvent.click(screen.getByRole("button", { name: "Pointer colour picker" }));
    dialog = screen.getByRole("dialog", { name: "Choose pointer colour" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Radial" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "setPartGradient",
        id: 1,
        slot: "aux",
        gradient: expect.objectContaining({ kind: "radial" }),
      }),
      { coalesce: "part:1:aux:gradient" },
    );
  });

  it("dispatches setLabelGradient from the label colour picker", () => {
    useAppStore.setState({
      ...createInitialData(),
      project: makeBaseProject(),
      selection: { kind: "label", id: 2 },
      dispatch,
    });
    render(<InspectorPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Colour picker" }));
    const dialog = screen.getByRole("dialog", { name: "Choose colour" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Linear" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "setLabelGradient",
        id: 2,
        gradient: expect.objectContaining({ kind: "linear" }),
      }),
      { coalesce: "label:2:gradient" },
    );
  });

  it("does not offer gradient modes for the scene light colour", () => {
    useAppStore.setState({
      ...createInitialData(),
      project: makeBaseProject(),
      selection: { kind: "light", id: 3 },
      dispatch,
    });
    render(<InspectorPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Colour picker" }));
    const dialog = screen.getByRole("dialog", { name: "Choose colour" });
    expect(within(dialog).queryByRole("button", { name: "Solid" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Linear" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Radial" })).toBeNull();
  });
});

describe("InspectorPanel label typography", () => {
  const dispatch = vi.fn<AppState["dispatch"]>();

  const makeLabelProject = (overrides: Partial<Project["labels"][number]> = {}): Project => {
    const project = makeProject();
    project.labels = [
      {
        id: 2,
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
      },
    ];
    return project;
  };

  beforeEach(() => {
    dispatch.mockReset().mockResolvedValue(undefined);
    mocked.importFont.mockReset();
    mocked.fontSrc.mockReset().mockResolvedValue("");
    useAppStore.setState({
      ...createInitialData(),
      project: makeLabelProject(),
      selection: { kind: "label", id: 2 },
      dispatch,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows label typography controls and expands the inline font dropdown", () => {
    render(<InspectorPanel />);
    expect(screen.queryByRole("listbox", { name: "Fonts" })).toBeNull();
    fireEvent.click(screen.getByLabelText("Font"));
    const list = screen.getByRole("listbox", { name: "Fonts" });
    const options = within(list).getAllByRole("option");
    expect(options.map((option) => option.getAttribute("aria-label"))).toEqual([
      "Barlow Condensed SemiBold",
      "Anton",
      "Montserrat",
      "Fredoka",
      "Playfair Display",
      "EB Garamond",
      "Alfa Slab One",
      "Rye",
      "Space Mono",
      "Kaushan Script",
      "Righteous",
      "Orbitron",
      "Stardos Stencil",
    ]);
    expect(within(list).getByText(/SemiBold · 600 · Industrial condensed sans/)).toBeTruthy();
    expect(within(list).getAllByText(/^AaBbCcDd/)).toHaveLength(13);
    fireEvent.click(options[2]);
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updateLabel", id: 2, patch: { font: 2 } },
      undefined,
    );
    expect(screen.queryByRole("listbox", { name: "Fonts" })).toBeNull();

    expect(screen.getByLabelText("Weight")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bold" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Italic" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Underline" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Strikethrough" })).toBeTruthy();
    expect(screen.getByText("Alignment")).toBeTruthy();
    expect(screen.getByLabelText("Case")).toBeTruthy();
    expect(screen.getByLabelText("Letter spacing")).toBeTruthy();
    expect(screen.getByLabelText("Line height")).toBeTruthy();
    const text = screen.getByLabelText("Label text") as HTMLElement;
    expect(text.tagName).toBe("TEXTAREA");
  });

  it("searches the inline font list by name and metadata", () => {
    render(<InspectorPanel />);
    fireEvent.click(screen.getByLabelText("Font"));
    const search = screen.getByLabelText("Search fonts");
    fireEvent.change(search, { target: { value: "serif" } });
    const list = screen.getByRole("listbox", { name: "Fonts" });
    expect(within(list).getAllByRole("option").map((option) => option.getAttribute("aria-label"))).toEqual([
      "Playfair Display",
      "EB Garamond",
    ]);
  });

  it("dispatches typography patches from weight and style controls", () => {
    render(<InspectorPanel />);
    fireEvent.change(screen.getByLabelText("Weight"), { target: { value: "700" } });
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updateLabel", id: 2, patch: { font_weight: 700 } },
      undefined,
    );

    fireEvent.click(screen.getByRole("button", { name: "Italic" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updateLabel", id: 2, patch: { italic: true } },
      undefined,
    );

    fireEvent.click(screen.getByRole("button", { name: "Underline" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updateLabel", id: 2, patch: { underline: true } },
      undefined,
    );

    fireEvent.click(screen.getByRole("button", { name: "Strikethrough" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updateLabel", id: 2, patch: { strikethrough: true } },
      undefined,
    );

    fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updateLabel", id: 2, patch: { font_weight: 700 } },
      undefined,
    );
  });

  it("dispatches alignment and case patches", () => {
    render(<InspectorPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Left" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updateLabel", id: 2, patch: { text_align: "Left" } },
      undefined,
    );

    fireEvent.change(screen.getByLabelText("Case"), { target: { value: "Uppercase" } });
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updateLabel", id: 2, patch: { text_transform: "Uppercase" } },
      undefined,
    );
  });

  it("uploads a custom font and assigns it to the label", async () => {
    mocked.importFont.mockResolvedValue({ file: "myfont.ttf", name: "My Font" });
    render(<InspectorPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Upload font…" }));
    await waitFor(() => {
      expect(mocked.importFont).toHaveBeenCalled();
      expect(dispatch).toHaveBeenCalledWith(
        { type: "setLabelFont", id: 2, file: "myfont.ttf", name: "My Font" },
        undefined,
      );
    });
  });

  it("removes a custom font from the label", () => {
    useAppStore.setState({
      project: makeLabelProject({ font_file: "custom.ttf", font_name: "Custom Font" }),
    });
    render(<InspectorPanel />);
    expect(screen.getAllByText("Custom Font").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Replace font…" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove custom font" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "setLabelFont", id: 2, file: null, name: null },
      undefined,
    );
  });
});

describe("InspectorPanel group inspector", () => {
  const dispatch = vi.fn<AppState["dispatch"]>();

  beforeEach(() => {
    dispatch.mockReset().mockResolvedValue(undefined);
    const project = makeProject();
    project.parts = [
      {
        id: 1,
        kind: "Knob",
        name: "Drive",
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
      },
    ];
    project.layers = [
      {
        kind: "group",
        group: {
          group_type: "organize",
          id: 7,
          name: "Controls",
          collapsed: false,
          visible: true,
          locked: false,
          color_tag: 0,
          children: [{ kind: "part", id: 1 }],
        },
      },
    ];
    useAppStore.setState({
      ...createInitialData(),
      project,
      selection: { kind: "group", id: 7 },
      dispatch,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows group name, visibility, lock, colour and delete controls", () => {
    render(<InspectorPanel />);
    expect(screen.getByText("Group · 1 layer")).toBeTruthy();
    const name = screen.getByLabelText("Group name") as HTMLInputElement;
    expect(name.value).toBe("Controls");
    fireEvent.change(name, { target: { value: "Knobs" } });
    fireEvent.blur(name);
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updateLayerGroup", id: 7, patch: { name: "Knobs" } },
      { coalesce: "group:7:name" },
    );

    fireEvent.click(screen.getByRole("switch", { name: "Visible" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updateLayerGroup", id: 7, patch: { visible: false } },
      undefined,
    );
    fireEvent.click(screen.getByRole("switch", { name: "Locked" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updateLayerGroup", id: 7, patch: { locked: true } },
      undefined,
    );
    fireEvent.click(screen.getByRole("button", { name: "Teal" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updateLayerGroup", id: 7, patch: { color_tag: 5 } },
      undefined,
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete group and contents" }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "deleteLayerGroup", id: 7 });
  });
});

describe("InspectorPanel LED colour presets", () => {
  const dispatch = vi.fn<AppState["dispatch"]>();

  const hex = (value: string): Rgb => hexToRgb(value) ?? [0, 0, 0];

  const makeLed = (overrides: Partial<Part> = {}): Part => ({
    id: 1,
    kind: "Led",
    name: "Status LED",
    x: 0,
    z: 0,
    size: 6,
    style: 0,
    finish: "Brass",
    color: hex("#ff3b2f"),
    aux_color: hex("#4a0b08"),
    on: true,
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
  });

  const setLed = (overrides: Partial<Part> = {}): void => {
    const project = makeProject();
    project.parts = [makeLed(overrides)];
    useAppStore.setState({
      ...createInitialData(),
      project,
      selection: { kind: "part", id: 1 },
      dispatch,
    });
  };

  beforeEach(() => {
    dispatch.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
  });

  it("marks the matching preset and applies its lit and off colours", () => {
    setLed();
    render(<InspectorPanel />);
    const group = screen.getByRole("radiogroup", { name: "LED colour preset" });
    expect(within(group).getAllByRole("radio")).toHaveLength(LED_COLOR_PRESETS.length);
    const red = within(group).getByRole("radio", { name: "Red" }) as HTMLInputElement;
    expect(red.checked).toBe(true);

    fireEvent.click(within(group).getByRole("radio", { name: "Blue" }));
    const blue = ledColorPreset("blue")!;
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updatePart", id: 1, patch: { color: blue.color, aux_color: blue.offColor } },
      undefined,
    );
  });

  it("shows no active preset while a gradient is set and clears gradients on apply", () => {
    const gradient: Gradient = {
      kind: "linear",
      angle: 180,
      stops: [
        { position: 0, color: [1, 0, 0] },
        { position: 100, color: [0, 0, 1] },
      ],
    };
    setLed({ color_gradient: gradient, aux_gradient: gradient });
    render(<InspectorPanel />);
    const group = screen.getByRole("radiogroup", { name: "LED colour preset" });
    for (const radio of within(group).getAllByRole("radio")) {
      expect((radio as HTMLInputElement).checked).toBe(false);
    }

    fireEvent.click(within(group).getByRole("radio", { name: "Green" }));
    const green = ledColorPreset("green")!;
    expect(dispatch).toHaveBeenCalledTimes(3);
    expect(dispatch.mock.calls[0]).toEqual([
      { type: "setPartGradient", id: 1, slot: "color", gradient: null },
      { coalesce: "part:1:color:gradient" },
    ]);
    expect(dispatch.mock.calls[1]).toEqual([
      { type: "setPartGradient", id: 1, slot: "aux", gradient: null },
      { coalesce: "part:1:aux:gradient" },
    ]);
    expect(dispatch.mock.calls[2]).toEqual([
      { type: "updatePart", id: 1, patch: { color: green.color, aux_color: green.offColor } },
      undefined,
    ]);
  });
});

describe("InspectorPanel hardware finish grid", () => {
  const dispatch = vi.fn<AppState["dispatch"]>();

  beforeEach(() => {
    dispatch.mockReset().mockResolvedValue(undefined);
    const project = makeProject();
    project.parts = [
      {
        id: 1,
        kind: "Toggle",
        name: "Drive",
        x: 0,
        z: 0,
        size: 18,
        style: 0,
        finish: "Brass",
        color: [1, 1, 1],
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
      },
    ];
    useAppStore.setState({
      ...createInitialData(),
      project,
      selection: { kind: "part", id: 1 },
      dispatch,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the finish grid instead of a dropdown and dispatches the picked finish", () => {
    render(<InspectorPanel />);
    expect(screen.queryByRole("combobox", { name: "Hardware finish" })).toBeNull();
    const group = screen.getByRole("radiogroup", { name: "Hardware finish" });
    expect(within(group).getAllByRole("radio")).toHaveLength(3);
    const brass = within(group).getByRole("radio", { name: "Brass (aged gold)" });
    expect((brass as HTMLInputElement).checked).toBe(true);

    fireEvent.click(within(group).getByRole("radio", { name: "Nickel (chrome)" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updatePart", id: 1, patch: { finish: "Nickel" } },
      undefined,
    );
  });

  it("only offers hardware finish for the built-in toggle, with no lever colour controls", () => {
    render(<InspectorPanel />);
    expect(screen.queryByRole("combobox", { name: "Lever colour preset" })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Lever colour preset" })).toBeNull();
    expect(screen.queryByText("Lever colour")).toBeNull();
    expect(screen.getByRole("radiogroup", { name: "Hardware finish" })).toBeTruthy();
  });
});

describe("InspectorPanel enclosure grids", () => {
  const dispatch = vi.fn<AppState["dispatch"]>();

  beforeEach(() => {
    dispatch.mockReset().mockResolvedValue(undefined);
    useAppStore.setState({
      ...createInitialData(),
      project: makeProject(),
      selection: { kind: "enclosure" },
      dispatch,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the enclosure preset blueprint grid instead of a dropdown and dispatches the picked preset", () => {
    const project = makeProject();
    project.enclosure.preset = "1590B · 60.5 × 112 × 31";
    useAppStore.setState({
      project,
      presets: [
        { name: "1590B · 60.5 × 112 × 31", w: 60.5, d: 112, h: 31, corner: 4.2 },
        { name: "1590BB · 94 × 119 × 34", w: 94, d: 119, h: 34, corner: 4.4 },
      ],
    });
    render(<InspectorPanel />);
    expect(screen.queryByRole("combobox", { name: "Preset" })).toBeNull();
    const group = screen.getByRole("radiogroup", { name: "Preset" });
    expect(within(group).getAllByRole("radio")).toHaveLength(2);
    const current = within(group).getByRole("radio", {
      name: "1590B · 60.5 × 112 × 31",
    }) as HTMLInputElement;
    expect(current.checked).toBe(true);

    fireEvent.click(within(group).getByRole("radio", { name: "1590BB · 94 × 119 × 34" }));
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "applyPreset",
      preset: "1590BB · 94 × 119 × 34",
    });
  });

  it("shows the material swatch grid instead of a dropdown and dispatches the picked material", () => {
    render(<InspectorPanel />);
    expect(screen.queryByRole("combobox", { name: "Material" })).toBeNull();
    const group = screen.getByRole("radiogroup", { name: "Material" });
    expect(within(group).getAllByRole("radio")).toHaveLength(6);
    const powder = within(group).getByRole("radio", {
      name: "Powder coat (painted)",
    }) as HTMLInputElement;
    expect(powder.checked).toBe(true);

    fireEvent.click(within(group).getByRole("radio", { name: "Brushed aluminium" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "setEnclosure", patch: { material: "Brushed" } },
      undefined,
    );
  });
});

describe("InspectorPanel scale controls", () => {
  const dispatch = vi.fn<AppState["dispatch"]>();

  const makePart = (kind: "Knob" | "Slider") => ({
    id: 1,
    kind,
    name: kind === "Knob" ? "Drive" : "Fader",
    x: 0,
    z: 0,
    size: kind === "Knob" ? 18 : 0,
    style: 0,
    finish: "Brass" as const,
    color: [0.1, 0.1, 0.1] as [number, number, number],
    aux_color: [0.9, 0.9, 0.9] as [number, number, number],
    on: false,
    side: 0,
    value: 0.5,
    component: kind === "Slider" ? "slidepot-60mm-alps" : "",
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
  });

  beforeEach(() => {
    dispatch.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
  });

  it("switches a knob to a dial scale and edits its options", () => {
    const project = makeProject();
    project.parts = [makePart("Knob")];
    useAppStore.setState({
      ...createInitialData(),
      project,
      selection: { kind: "part", id: 1 },
      dispatch,
    });
    const view = render(<InspectorPanel />);
    expect(screen.queryByRole("combobox", { name: "Dial scale" })).toBeNull();
    const group = screen.getByRole("radiogroup", { name: "Dial scale" });
    expect(group.querySelectorAll("svg.style-picker-svg").length).toBeGreaterThan(0);
    fireEvent.click(within(group).getByRole("radio", { name: "Numbered · 0–N ring" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updatePart", id: 1, patch: { dial_scale_style: 2 } },
      undefined,
    );
    expect(screen.queryByRole("switch", { name: "Scale labels" })).toBeNull();
    view.unmount();

    const styled = makeProject();
    styled.parts = [{ ...makePart("Knob"), dial_scale_style: 2 }];
    useAppStore.setState({
      ...createInitialData(),
      project: styled,
      selection: { kind: "part", id: 1 },
      dispatch,
    });
    render(<InspectorPanel />);
    const steps = screen.getByRole("slider", { name: "Scale steps" });
    fireEvent.change(steps, { target: { value: "6" } });
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updatePart", id: 1, patch: { dial_scale_steps: 6 } },
      { coalesce: "part:1:dialSteps" },
    );
    fireEvent.click(screen.getByRole("switch", { name: "Scale labels" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updatePart", id: 1, patch: { dial_scale_labels: false } },
      undefined,
    );
    const color = screen.getByLabelText("Scale colour") as HTMLInputElement;
    fireEvent.change(color, { target: { value: "#ff0000" } });
    fireEvent.blur(color);
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updatePart", id: 1, patch: { dial_scale_color: [1, 0, 0] } },
      { coalesce: "part:1:dial_scale_color" },
    );
  });

  it("shows knob indicator styles as a visual grid", () => {
    const project = makeProject();
    project.parts = [
      { ...makePart("Knob"), component: "nkk-mrk112-a", indicator_style: 1 },
    ];
    useAppStore.setState({
      ...createInitialData(),
      project,
      selection: { kind: "part", id: 1 },
      dispatch,
    });
    render(<InspectorPanel />);
    expect(screen.queryByRole("combobox", { name: "Indicator" })).toBeNull();
    const group = screen.getByRole("radiogroup", { name: "Indicator" });
    expect(within(group).getAllByRole("radio")).toHaveLength(4);
    expect(group.querySelectorAll("svg.style-picker-svg")).toHaveLength(4);
    const dot = within(group).getByRole("radio", { name: "Henson · dot" }) as HTMLInputElement;
    expect(dot.checked).toBe(true);
    fireEvent.click(within(group).getByRole("radio", { name: "Forge · arrow" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updatePart", id: 1, patch: { indicator_style: 3 } },
      undefined,
    );
  });
  it("only offers the triangle indicator for the Grayhill knob", () => {
    const project = makeProject();
    project.parts = [
      { ...makePart("Knob"), component: "grayhill-947705-017", indicator_style: 3 },
    ];
    useAppStore.setState({
      ...createInitialData(),
      project,
      selection: { kind: "part", id: 1 },
      dispatch,
    });
    render(<InspectorPanel />);
    const group = screen.getByRole("radiogroup", { name: "Indicator" });
    expect(within(group).getAllByRole("radio")).toHaveLength(2);
    expect(
      (within(group).getByRole("radio", { name: "Triangle" }) as HTMLInputElement).checked,
    ).toBe(true);
  });
  it("offers a fader scale for sliders", () => {
    const project = makeProject();
    project.parts = [{ ...makePart("Slider"), fader_scale_style: 3 }];
    useAppStore.setState({
      ...createInitialData(),
      project,
      selection: { kind: "part", id: 1 },
      dispatch,
    });
    render(<InspectorPanel />);
    expect(screen.queryByRole("combobox", { name: "Fader scale" })).toBeNull();
    const group = screen.getByRole("radiogroup", { name: "Fader scale" });
    expect(group.querySelectorAll("svg.style-picker-svg").length).toBeGreaterThan(0);
    const current = within(group).getByRole("radio", {
      name: "Dual labels",
    }) as HTMLInputElement;
    expect(current.checked).toBe(true);
    fireEvent.click(within(group).getByRole("radio", { name: "Ruler · rails" }));
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updatePart", id: 1, patch: { fader_scale_style: 5 } },
      undefined,
    );
    const size = screen.getByRole("slider", { name: "Scale size" });
    fireEvent.change(size, { target: { value: "120" } });
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updatePart", id: 1, patch: { fader_scale_size: 1.2 } },
      { coalesce: "part:1:faderSize" },
    );
    const color = screen.getByLabelText("Scale colour") as HTMLInputElement;
    fireEvent.change(color, { target: { value: "#00ff00" } });
    fireEvent.blur(color);
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updatePart", id: 1, patch: { fader_scale_color: [0, 1, 0] } },
      { coalesce: "part:1:fader_scale_color" },
    );
  });
});
