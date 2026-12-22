import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { topPpm } from "@/lib/format";
import { DEFAULT_BACKGROUND } from "@/lib/background";
import {
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  type Gradient,
  type Label,
  type Part,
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
import { FastStage } from "@/components/FastStage";
import { createInitialData, useAppStore } from "@/state/store";

const mocked = vi.mocked(ipc);

function makeKnob(id: number, overrides: Partial<Part> = {}): Part {
  return {
    id,
    kind: "Knob",
    name: `Knob ${id}`,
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
    ...overrides,
  };
}

function makeLabel(id: number, overrides: Partial<Label> = {}): Label {
  return {
    id,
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

function makeProject(): Project {
  return {
    schema_version: 1,
    next_id: 3,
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
    parts: [
      makeKnob(1),
      makeKnob(2, { kind: "Footswitch", name: "Footswitch", size: 0, x: 0, z: 30 }),
    ],
    labels: [makeLabel(1)],
    lights: [],
    layers: [],
  };
}

function makePreviewFrame(): PreviewFrame {
  return {
    meta: {
      width: 2,
      height: 2,
      render_ms: 4,
      top_ppm: 8,
      labels: [
        {
          id: 1,
          text: "GAIN",
          u: 0.5,
          v: 0.5,
          font_rel: 0.04,
          rotation: 0,
          font: 0,
          color: [0.95, 0.95, 0.9],
          visible: true,
        },
      ],
      camera: null,
    },
    pixels: new Uint8ClampedArray(16),
  };
}

beforeEach(() => {
  cleanup();
  useAppStore.setState(createInitialData());
  useAppStore.setState({
    project: makeProject(),
    viewMode: "fast",
  });
  mocked.artworkSrc.mockReset().mockResolvedValue("data:image/png;base64,");
  mocked.renderPreview.mockReset();
  mocked.applyAction
    .mockReset()
    .mockImplementation(async (project, action) => {
      if (action.type === "movePart") {
        return {
          ...project,
          parts: project.parts.map((part) =>
            part.id === action.id ? { ...part, x: action.x, z: action.z } : part,
          ),
        };
      }
      if (action.type === "updatePart") {
        return {
          ...project,
          parts: project.parts.map((part) =>
            part.id === action.id ? { ...part, ...action.patch } : part,
          ),
        };
      }
      if (action.type === "updateParts") {
        return {
          ...project,
          parts: project.parts.map((part) => {
            const update = action.updates.find((entry) => entry.id === part.id);
            return update ? { ...part, ...update.patch } : part;
          }),
        };
      }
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
});

describe("FastStage", () => {
  it("renders parts and labels without calling renderPreview on mount or project changes", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      width: 800,
      height: 600,
      top: 0,
      left: 0,
      right: 800,
      bottom: 600,
      toJSON: () => ({}),
    } as DOMRect);
    const view = render(<FastStage />);

    expect(view.container.querySelectorAll("[data-part-id]")).toHaveLength(2);
    expect(view.getByText("GAIN")).toBeTruthy();
    expect(screen.getByText("Live")).toBeTruthy();
    expect(mocked.renderPreview).not.toHaveBeenCalled();

    const moved = makeProject();
    moved.parts = moved.parts.map((part) =>
      part.id === 1 ? { ...part, x: 8, z: -6 } : part,
    );
    act(() => {
      useAppStore.setState({ project: moved });
    });

    expect(view.container.querySelectorAll("[data-part-id]")).toHaveLength(2);
    expect(mocked.renderPreview).not.toHaveBeenCalled();
  });

  it("shows the grid ruler overlay only while enabled", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      width: 800,
      height: 600,
      top: 0,
      left: 0,
      right: 800,
      bottom: 600,
      toJSON: () => ({}),
    } as DOMRect);
    const view = render(<FastStage />);

    expect(view.container.querySelector("[data-grid-ruler]")).toBeNull();
    act(() => {
      useAppStore.setState({ gridRulerEnabled: true });
    });
    expect(view.container.querySelector("[data-grid-ruler]")).not.toBeNull();
    act(() => {
      useAppStore.setState({ gridRulerEnabled: false });
    });
    expect(view.container.querySelector("[data-grid-ruler]")).toBeNull();
  });

  it("renders a single-colour backdrop shared by the studio floor", () => {
    const project = makeProject();
    project.background = {
      ...DEFAULT_BACKGROUND,
      color: [0.8, 0.2, 0.1],
      floor: true,
      shadow: 0.5,
    };
    useAppStore.setState({ project });
    const view = render(<FastStage />);
    const rect = view.container.querySelector(".fast-background") as SVGRectElement | null;
    expect(rect).toBeTruthy();
    expect(rect?.getAttribute("fill")).toBe("rgb(204, 51, 26)");
    expect(rect?.getAttribute("width")).toBe(String(LOGICAL_WIDTH));
    expect(rect?.getAttribute("height")).toBe(String(LOGICAL_HEIGHT));
    expect(rect?.getAttribute("x")).toBe("0");
    expect(rect?.getAttribute("y")).toBe("0");
    const frame = view.container.querySelector(".stage-frame") as HTMLElement | null;
    expect(frame?.classList.contains("has-no-background")).toBe(false);
    const floor = view.container.querySelector(".fast-floor") as SVGRectElement | null;
    expect(floor?.getAttribute("fill")).toBe("rgb(204, 51, 26)");
    expect(view.container.querySelector("[data-floor-shadow]")).not.toBeNull();
    expect(view.container.querySelector("#fast-bg-linear")).toBeNull();
    expect(view.container.querySelector("#fast-bg-radial")).toBeNull();
  });

  it("hides the backdrop, image and floor when the background layer is hidden", async () => {
    const project = makeProject();
    project.background = {
      ...DEFAULT_BACKGROUND,
      visible: false,
      floor: true,
      shadow: 0.5,
      image: {
        file: "hidden-bg.png",
        name: "hidden-bg.png",
        width: 1600,
        height: 900,
        fit: "Cover",
        rotation: 0,
        wrap_sides: false,
        offset_x: 0,
        offset_y: 0,
        scale: 1,
      },
    };
    useAppStore.setState({ project });
    const view = render(<FastStage />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(mocked.artworkSrc).toHaveBeenCalledWith("hidden-bg.png");
    expect(view.container.querySelector(".fast-background")).toBeNull();
    expect(view.container.querySelector(".fast-floor")).toBeNull();
    expect(view.container.querySelector("[data-floor-shadow]")).toBeNull();
    expect(view.container.querySelector("[data-background-image]")).toBeNull();
    const frame = view.container.querySelector(".stage-frame") as HTMLElement | null;
    expect(frame?.classList.contains("has-no-background")).toBe(true);
  });

  it("renders a linear gradient backdrop shared by the studio floor", () => {
    const project = makeProject();
    project.background = {
      ...DEFAULT_BACKGROUND,
      color: [0.8, 0.2, 0.1],
      gradient: {
        kind: "linear",
        angle: 180,
        stops: [
          { position: 100, color: [0, 0, 1] },
          { position: 0, color: [1, 0, 0] },
        ],
      },
      floor: true,
      shadow: 0.5,
    };
    useAppStore.setState({ project });
    const view = render(<FastStage />);

    const gradient = view.container.querySelector("#fast-bg-linear");
    expect(gradient).not.toBeNull();
    expect(gradient?.getAttribute("gradientUnits")).toBe("userSpaceOnUse");
    const stops = Array.from(gradient?.querySelectorAll("stop") ?? []);
    expect(stops).toHaveLength(2);
    expect(stops[0].getAttribute("offset")).toBe("0%");
    expect(stops[0].getAttribute("stop-color")).toBe("rgb(255, 0, 0)");
    expect(stops[1].getAttribute("offset")).toBe("100%");
    expect(stops[1].getAttribute("stop-color")).toBe("rgb(0, 0, 255)");
    expect(Number(gradient?.getAttribute("x1"))).toBe(512);
    expect(Number(gradient?.getAttribute("y1"))).toBe(0);
    expect(Number(gradient?.getAttribute("x2"))).toBe(512);
    expect(Number(gradient?.getAttribute("y2"))).toBe(750);

    const rect = view.container.querySelector(".fast-background") as SVGRectElement | null;
    expect(rect?.getAttribute("fill")).toBe("url(#fast-bg-linear)");
    expect(rect?.getAttribute("data-background-mode")).toBe("linear");
    const floor = view.container.querySelector(".fast-floor") as SVGRectElement | null;
    expect(floor?.getAttribute("fill")).toBe("url(#fast-bg-linear)");
    expect(view.container.querySelector("[data-floor-shadow]")).not.toBeNull();
    expect(view.container.querySelector("#fast-bg-radial")).toBeNull();
  });

  it("renders a soft radial glow around a lit LED and none when unlit", () => {
    const ledProject = (on: boolean): Project => {
      const project = makeProject();
      project.parts = [
        makeKnob(1, {
          kind: "Led",
          name: "LED",
          size: 5,
          color: [1, 0.25, 0.1],
          on,
        }),
      ];
      project.labels = [];
      return project;
    };

    useAppStore.setState({ project: ledProject(true) });
    const lit = render(<FastStage />);
    const glow = lit.container.querySelector(
      '[data-part-kind="Led"] circle[fill="url(#fast-led-glow-1)"]',
    );
    expect(glow).not.toBeNull();
    const gradient = lit.container.querySelector("radialGradient#fast-led-glow-1");
    expect(gradient).not.toBeNull();
    const stops = Array.from(gradient?.querySelectorAll("stop") ?? []);
    expect(stops.length).toBeGreaterThan(0);
    for (const stop of stops) {
      expect(stop.getAttribute("stop-color")).toBe("rgb(255, 64, 26)");
    }
    expect(stops[0].getAttribute("offset")).toBe("0%");
    expect(stops[stops.length - 1].getAttribute("offset")).toBe("100%");

    cleanup();
    useAppStore.setState({ project: ledProject(false) });
    const unlit = render(<FastStage />);
    expect(
      unlit.container.querySelector('[data-part-kind="Led"] circle[fill^="url(#fast-led-glow-"]'),
    ).toBeNull();
    expect(unlit.container.querySelector("#fast-led-glow-1")).toBeNull();
  });

  it("renders a radial gradient backdrop with frame-space ellipse mapping", () => {
    const project = makeProject();
    project.background = {
      ...DEFAULT_BACKGROUND,
      gradient: {
        kind: "radial",
        angle: 45,
        stops: [
          { position: 0, color: [1, 1, 0] },
          { position: 100, color: [0, 0, 1] },
        ],
      },
      floor: true,
      shadow: 0.65,
    };
    useAppStore.setState({ project });
    const view = render(<FastStage />);

    const gradient = view.container.querySelector("#fast-bg-radial");
    expect(gradient).not.toBeNull();
    expect(gradient?.getAttribute("gradientUnits")).toBe("userSpaceOnUse");
    expect(gradient?.getAttribute("cx")).toBe("512");
    expect(gradient?.getAttribute("cy")).toBe("375");
    expect(gradient?.getAttribute("r")).toBe("724.08");
    expect(gradient?.getAttribute("gradientTransform")).toBe(
      "translate(512 375) scale(1 0.7324) translate(-512 -375)",
    );
    const stops = Array.from(gradient?.querySelectorAll("stop") ?? []);
    expect(stops).toHaveLength(2);
    expect(stops[0].getAttribute("offset")).toBe("0%");
    expect(stops[0].getAttribute("stop-color")).toBe("rgb(255, 255, 0)");
    expect(stops[1].getAttribute("offset")).toBe("100%");
    expect(stops[1].getAttribute("stop-color")).toBe("rgb(0, 0, 255)");

    const rect = view.container.querySelector(".fast-background") as SVGRectElement | null;
    expect(rect?.getAttribute("fill")).toBe("url(#fast-bg-radial)");
    expect(rect?.getAttribute("data-background-mode")).toBe("radial");
    const floor = view.container.querySelector(".fast-floor") as SVGRectElement | null;
    expect(floor?.getAttribute("fill")).toBe("url(#fast-bg-radial)");
    expect(view.container.querySelector("[data-floor-shadow]")).not.toBeNull();
    expect(view.container.querySelector("#fast-bg-linear")).toBeNull();
  });

  it("renders enclosure, part and label gradients in the fast stage", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      width: 800,
      height: 600,
      top: 0,
      left: 0,
      right: 800,
      bottom: 600,
      toJSON: () => ({}),
    } as DOMRect);
    const gradient: Gradient = {
      kind: "linear",
      angle: 90,
      stops: [
        { position: 0, color: [1, 0, 0] },
        { position: 100, color: [0, 0, 1] },
      ],
    };
    const project = makeProject();
    project.enclosure = { ...project.enclosure, gradient };
    project.parts[0] = {
      ...project.parts[0],
      color_gradient: gradient,
      aux_gradient: gradient,
    };
    project.labels[0] = { ...project.labels[0], gradient };
    useAppStore.setState({ project });
    const view = render(<FastStage />);

    const encDef = view.container.querySelector("#fast-grad-enclosure");
    expect(encDef).not.toBeNull();
    expect(encDef?.getAttribute("gradientUnits")).toBe("userSpaceOnUse");
    expect(
      Array.from(encDef?.querySelectorAll("stop") ?? []).map((stop) =>
        stop.getAttribute("stop-color"),
      ),
    ).toEqual(["rgb(255, 0, 0)", "rgb(0, 0, 255)"]);
    expect(view.container.querySelector('[fill="url(#fast-grad-enclosure)"]')).not.toBeNull();

    expect(view.container.querySelector("#fast-grad-part-1-color-base")).not.toBeNull();
    expect(view.container.querySelector("#fast-grad-part-1-aux-base")).not.toBeNull();
    const partGroup = view.container.querySelector('[data-part-id="1"]');
    expect(
      partGroup?.querySelector('[fill="url(#fast-grad-part-1-color-base)"]'),
    ).toBeTruthy();

    const label = view.container.querySelector(".stage-label") as HTMLElement;
    expect(label.style.backgroundImage).toContain("linear-gradient(90deg");
    expect(label.style.backgroundClip).toBe("text");
    expect(label.style.color).toBe("transparent");
  });

  it("hides the floor and floor shadow when the floor is off", () => {
    const project = makeProject();
    project.background = {
      ...DEFAULT_BACKGROUND,
      color: [0.8, 0.2, 0.1],
      floor: false,
      shadow: 0.65,
    };
    useAppStore.setState({ project });
    const view = render(<FastStage />);
    const rect = view.container.querySelector(".fast-background") as SVGRectElement | null;
    expect(rect?.getAttribute("fill")).toBe("rgb(204, 51, 26)");
    expect(view.container.querySelector(".fast-floor")).toBeNull();
    expect(view.container.querySelector("[data-floor-shadow]")).toBeNull();
  });

  it("renders the background image with its fit mode", async () => {
    const project = makeProject();
    project.background = {
      ...DEFAULT_BACKGROUND,
      gradient: {
        kind: "linear",
        angle: 180,
        stops: [
          { position: 0, color: [1, 0, 0] },
          { position: 100, color: [0, 0, 1] },
        ],
      },
      floor: false,
      image: {
        file: "studio-bg.png",
        name: "studio-bg.png",
        width: 1600,
        height: 900,
        fit: "Contain",
        rotation: 0,
        wrap_sides: false,
        offset_x: 0,
        offset_y: 0,
        scale: 1,
      },
    };
    useAppStore.setState({ project });
    const view = render(<FastStage />);
    await waitFor(() => {
      expect(view.container.querySelector("[data-background-image]")).not.toBeNull();
    });
    const image = view.container.querySelector(
      "[data-background-image] image",
    ) as SVGImageElement | null;
    expect(image?.getAttribute("preserveAspectRatio")).toBe("xMidYMid meet");
    expect(image?.getAttribute("width")).toBe(String(LOGICAL_WIDTH));
    expect(image?.getAttribute("height")).toBe(String(LOGICAL_HEIGHT));
    expect(mocked.artworkSrc).toHaveBeenCalledWith("studio-bg.png");
    const rect = view.container.querySelector(".fast-background") as SVGRectElement | null;
    expect(rect?.getAttribute("fill")).toBe("url(#fast-bg-linear)");
    const layers = Array.from(
      view.container.querySelectorAll(".fast-background, [data-background-image]"),
    );
    expect(
      layers.map((layer) => (layer.classList.contains("fast-background") ? "paint" : "image")),
    ).toEqual(["paint", "image"]);
  });

  it("skips hidden parts and labels in the fast layout", () => {
    const project = makeProject();
    project.parts[0].visible = false;
    project.labels[0].visible = false;
    useAppStore.setState({ project });
    const view = render(<FastStage />);
    expect(view.container.querySelector(`[data-part-id="${project.parts[0].id}"]`)).toBeNull();
    expect(
      view.container.querySelector(`[data-part-id="${project.parts[1].id}"]`),
    ).not.toBeNull();
    expect(
      view.container.querySelector(`[data-label-id="${project.labels[0].id}"]`),
    ).toBeNull();
  });

  it("renders standard hardware models with their model-specific markers", () => {
    const project = makeProject();
    project.parts = [
      makeKnob(1, {
        component: "grayhill-947705-017",
        x: -15,
        z: -20,
        indicator_style: 0,
      }),
      makeKnob(2, {
        component: "nkk-mrk112-a",
        x: 15,
        z: -20,
        indicator_style: 2,
        dial_scale_style: 1,
        value: 0.75,
      }),
      makeKnob(3, {
        component: "rotary-switch-knob",
        x: -15,
        z: 10,
        value: 0.25,
      }),
      makeKnob(4, {
        kind: "Toggle",
        name: "MTS toggle",
        size: 0,
        component: "mts-102-a2",
        x: 15,
        z: 10,
        on: true,
      }),
      makeKnob(5, {
        kind: "Footswitch",
        name: "3PDT footswitch",
        size: 0,
        component: "3pdt-led-footswitch",
        x: 0,
        z: 35,
        on: true,
        cap_top_color: true,
      }),
    ];
    useAppStore.setState({ project });
    const view = render(<FastStage />);

    const models = [
      "grayhill-947705-017",
      "nkk-mrk112-a",
      "rotary-switch-knob",
      "mts-102-a2",
      "3pdt-led-footswitch",
    ];
    for (const model of models) {
      expect(view.container.querySelector(`[data-component-model="${model}"]`)).not.toBeNull();
    }
    const grayhill = view.container.querySelector(
      '[data-component-model="grayhill-947705-017"]',
    );
    expect(grayhill?.querySelector(".fast-knob-indicator")).toBeNull();
    const nkk112 = view.container.querySelector('[data-component-model="nkk-mrk112-a"]');
    expect(nkk112?.querySelector(".fast-knob-indicator")).not.toBeNull();
    expect(nkk112?.querySelectorAll(".fast-dial-scale-tick").length).toBeGreaterThan(0);
    const mts = view.container.querySelector('[data-component-model="mts-102-a2"]');
    expect(mts?.querySelector(".fast-toggle-lever")).not.toBeNull();
    const threePdt = view.container.querySelector(
      '[data-component-model="3pdt-led-footswitch"]',
    );
    expect(threePdt?.querySelector(".fast-footswitch-ring")).not.toBeNull();
  });

  it("draws the Grayhill indicator as a triangle on the model's rim bump", () => {
    const project = makeProject();
    const grayhill = makeKnob(1, {
      component: "grayhill-947705-017",
      indicator_style: 3,
      value: 0.5,
    });
    project.parts = [grayhill];
    useAppStore.setState({ project });
    const view = render(<FastStage />);
    const indicator = view.container.querySelector(
      '[data-component-model="grayhill-947705-017"] .fast-knob-indicator',
    );
    expect(indicator).not.toBeNull();
    const polygon = indicator?.querySelector("polygon");
    expect(polygon).not.toBeNull();
    const points = polygon!
      .getAttribute("points")!
      .split(" ")
      .map((pair) => pair.split(",").map(Number));
    expect(points).toHaveLength(3);
    const ppm = topPpm(project.enclosure);
    const [tip, left, right] = points;
    // At value 0.5 the pointer faces up: the tip sits above the base corners.
    expect(tip[1]).toBeLessThan(left[1]);
    expect(tip[1]).toBeLessThan(right[1]);
    expect(left[1]).toBeCloseTo(right[1], 4);
    expect(tip[0]).toBeCloseTo((left[0] + right[0]) / 2, 4);
    // Footprint matches the CAD bump plateau (base ±1.1938 mm, tip 4.7244 mm).
    expect(right[0] - left[0]).toBeCloseTo(2 * 1.1938 * ppm, 1);
    expect(left[1] - tip[1]).toBeCloseTo((4.7244 - 2.921) * ppm, 1);
  });

  it("keeps the Asato bar indicator slim", () => {
    const project = makeProject();
    project.parts = [
      makeKnob(1, {
        component: "nkk-mrk112-a",
        indicator_style: 2,
        value: 0.5,
      }),
    ];
    useAppStore.setState({ project });
    const view = render(<FastStage />);
    const line = view.container.querySelector(
      '[data-component-model="nkk-mrk112-a"] .fast-knob-indicator line',
    );
    expect(line).not.toBeNull();
    const ppm = topPpm(project.enclosure);
    const rt = 5.4 * ppm;
    expect(Number(line!.getAttribute("stroke-width"))).toBeCloseTo(
      Math.max(0.9, 2 * rt * 0.065),
      3,
    );
  });

  it("renders dial scales on knobs and fader scales on sliders", () => {
    const project = makeProject();
    project.parts = [
      makeKnob(1, {
        kind: "Knob",
        name: "Drive",
        x: -15,
        z: -20,
        dial_scale_style: 1,
        dial_scale_steps: 4,
        dial_scale_labels: true,
        dial_scale_color: [1, 0, 0],
      }),
      makeKnob(2, {
        kind: "Slider",
        name: "Fader",
        x: 15,
        z: 0,
        size: 0,
        component: "slidepot-60mm-alps",
        fader_scale_style: 3,
        fader_scale_steps: 4,
        fader_scale_labels: true,
        fader_scale_color: [0, 0, 1],
      }),
    ];
    useAppStore.setState({ project });
    const view = render(<FastStage />);

    const dial = view.container.querySelector(".fast-dial-scale");
    expect(dial).not.toBeNull();
    expect(dial?.getAttribute("data-scale-style")).toBe("1");
    expect(dial?.querySelectorAll(".fast-dial-scale-tick")).toHaveLength(5);
    expect(dial?.querySelector(".fast-dial-scale-tick")?.getAttribute("stroke")).toBe(
      "rgb(255, 0, 0)",
    );
    expect(
      Array.from(dial?.querySelectorAll(".fast-scale-label") ?? []).map(
        (node) => node.textContent,
      ),
    ).toEqual(["MIN", "MAX"]);
    expect(dial?.querySelector(".fast-scale-label")?.getAttribute("fill")).toBe(
      "rgb(255, 0, 0)",
    );

    const fader = view.container.querySelector(".fast-fader-scale");
    expect(fader).not.toBeNull();
    expect(fader?.getAttribute("data-scale-style")).toBe("3");
    expect(
      (fader?.querySelectorAll(".fast-fader-scale-tick").length ?? 0) > 0,
    ).toBe(true);
    expect(fader?.querySelector(".fast-fader-scale-tick")?.getAttribute("stroke")).toBe(
      "rgb(0, 0, 255)",
    );
    const faderLabels = Array.from(
      fader?.querySelectorAll(".fast-scale-label") ?? [],
    ).map((node) => node.textContent);
    expect(faderLabels).toContain("0");
    expect(faderLabels).toContain("4");
  });

  it("gives every remaining standard hardware model its own fast-view drawing", () => {
    const project = makeProject();
    const models: readonly {
      component: string;
      kind: Part["kind"];
      marker: string;
    }[] = [
      { component: "rotary-switch-knob", kind: "Knob", marker: "fast-hardware-rotary-knob" },
      {
        component: "3pdt-footswitch",
        kind: "Footswitch",
        marker: "fast-hardware-footswitch-3pdt",
      },
      {
        component: "3pdt-nut-footswitch",
        kind: "Footswitch",
        marker: "fast-hardware-footswitch-3pdt-nut",
      },
      {
        component: "momentary-footswitch",
        kind: "Footswitch",
        marker: "fast-hardware-footswitch-momentary",
      },
      {
        component: "led-bezel-round-5mm",
        kind: "Led",
        marker: "fast-led-round",
      },
      {
        component: "led-bezel-round-3mm",
        kind: "Led",
        marker: "fast-led-round",
      },
      {
        component: "led-bezel-domed-5mm",
        kind: "Led",
        marker: "fast-led-domed",
      },
      {
        component: "led-bezel-square-5mm",
        kind: "Led",
        marker: "fast-led-square",
      },
      {
        component: "led-bezel-square-3mm",
        kind: "Led",
        marker: "fast-led-square",
      },
      {
        component: "led-holder-plastic-5mm",
        kind: "Led",
        marker: "fast-led-holder",
      },
      {
        component: "led-bezel-hex-5mm",
        kind: "Led",
        marker: "fast-led-hex",
      },
      {
        component: "slidepot-60mm-alps",
        kind: "Slider",
        marker: "fast-cap-alps",
      },
      {
        component: "slidepot-60mm-akai",
        kind: "Slider",
        marker: "fast-cap-akai",
      },
      {
        component: "slidepot-60mm-grove",
        kind: "Slider",
        marker: "fast-cap-grove",
      },
      {
        component: "slidepot-60mm-bouton",
        kind: "Slider",
        marker: "fast-cap-bouton",
      },
    ];
    project.parts = models.map((model, index) =>
      makeKnob(index + 1, {
        kind: model.kind,
        name: model.component,
        component: model.component,
        size: 0,
        x: -20,
        z: -30,
      }),
    );
    project.labels = [];
    useAppStore.setState({ project });
    const view = render(<FastStage />);

    for (const model of models) {
      const node = view.container.querySelector(`[data-component-model="${model.component}"]`);
      expect(node).not.toBeNull();
      expect(
        node?.classList.contains(model.marker) ||
          node?.querySelector(`.${model.marker}`) !== null,
      ).toBe(true);
    }

    // Shape-specific markers so a model cannot silently fall back to a default sketch.
    expect(
      view.container.querySelector('[data-component-model="rotary-switch-knob"] path'),
    ).not.toBeNull();
    expect(
      view.container.querySelector(
        '[data-component-model="momentary-footswitch"] path',
      ),
    ).not.toBeNull();
    expect(
      view.container.querySelector('[data-component-model="led-bezel-square-5mm"] rect'),
    ).not.toBeNull();
    expect(
      view.container.querySelector('[data-component-model="led-bezel-hex-5mm"] polygon'),
    ).not.toBeNull();
    expect(
      view.container.querySelectorAll(
        '[data-component-model="slidepot-60mm-akai"] rect',
      ).length,
    ).toBeGreaterThanOrEqual(6);
  });

  it("renders a slider assembly with its groove and a cap that travels with value", () => {
    const sliderProject = (value: number) => {
      const project = makeProject();
      project.parts = [
        makeKnob(1, {
          kind: "Slider",
          name: "Fader",
          size: 0,
          component: "slidepot-60mm-alps",
          embed: 2,
          value,
        }),
      ];
      project.labels = [];
      return project;
    };

    useAppStore.setState({ project: sliderProject(0) });
    const low = render(<FastStage />);
    const node = low.container.querySelector('[data-part-kind="Slider"]');
    expect(node).not.toBeNull();
    expect(node?.querySelectorAll("rect").length).toBeGreaterThanOrEqual(4);
    const lowY = Number(node?.querySelector("[data-slider-cap]")?.getAttribute("y"));
    expect(Number.isFinite(lowY)).toBe(true);
    cleanup();

    useAppStore.setState({ project: sliderProject(1) });
    const high = render(<FastStage />);
    const highNode = high.container.querySelector('[data-part-kind="Slider"]');
    const highY = Number(highNode?.querySelector("[data-slider-cap]")?.getAttribute("y"));
    expect(highY).toBeLessThan(lowY);
  });

  it("renders a one-shot 3D preview on demand when clicking Preview 3D", async () => {
    const putImageData = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      putImageData,
    } as unknown as CanvasRenderingContext2D);
    mocked.renderPreview.mockResolvedValueOnce(makePreviewFrame());

    const view = render(<FastStage />);
    fireEvent.click(screen.getByText("Preview 3D"));

    await waitFor(() => expect(putImageData).toHaveBeenCalledTimes(1));
    expect(mocked.renderPreview).toHaveBeenCalledTimes(1);
    expect(mocked.renderPreview.mock.calls[0][0]).toMatchObject({
      view3d: true,
      width: 1024,
      height: 750,
      orthographic: true,
    });
    expect(screen.getByText("3D preview")).toBeTruthy();
    expect(view.container.querySelector(".fast-preview")).toBeTruthy();
    expect(screen.queryByText("Rendering preview…")).toBeNull();
  });

  it("renders the one-shot 3D preview with the active orthographic projection", async () => {
    const putImageData = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      putImageData,
    } as unknown as CanvasRenderingContext2D);
    mocked.renderPreview.mockResolvedValueOnce(makePreviewFrame());
    useAppStore.setState({ projection: "orthographic" });

    render(<FastStage />);
    fireEvent.click(screen.getByText("Preview 3D"));

    await waitFor(() => expect(putImageData).toHaveBeenCalledTimes(1));
    expect(mocked.renderPreview.mock.calls[0][0]).toMatchObject({
      view3d: true,
      orthographic: true,
    });
  });

  describe("box selection", () => {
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

    function client(worldX: number, worldZ: number): { clientX: number; clientY: number } {
      const ppm = topPpm(makeProject().enclosure);
      return {
        clientX: rect.left + (0.5 + (worldX * ppm) / LOGICAL_WIDTH) * rect.width,
        clientY: rect.top + (0.5 + (worldZ * ppm) / LOGICAL_HEIGHT) * rect.height,
      };
    }

    function frameOf(view: ReturnType<typeof render>): HTMLElement {
      return view.container.querySelector(".stage-frame") as HTMLElement;
    }

    beforeEach(() => {
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect);
    });

    it("selects every part and label inside a left-drag marquee", () => {
      const view = render(<FastStage />);
      const frame = frameOf(view);
      const start = client(-25, -20);
      const end = client(25, 35);
      fireEvent.pointerDown(frame, { pointerId: 1, button: 0, ...start });
      fireEvent.pointerMove(frame, { pointerId: 1, ...end });
      expect(view.container.querySelector(".stage-marquee")).not.toBeNull();
      fireEvent.pointerUp(frame, { pointerId: 1, ...end });

      expect(useAppStore.getState().selection).toEqual({
        kind: "layers",
        refs: [
          { kind: "part", id: 1 },
          { kind: "part", id: 2 },
          { kind: "label", id: 1 },
        ],
      });
      expect(view.container.querySelector(".stage-marquee")).toBeNull();
    });

    it("normalises a marquee around a single label to a label selection", () => {
      const view = render(<FastStage />);
      const frame = frameOf(view);
      const start = client(-10, -30);
      const end = client(10, -10);
      fireEvent.pointerDown(frame, { pointerId: 1, button: 0, ...start });
      fireEvent.pointerMove(frame, { pointerId: 1, ...end });
      fireEvent.pointerUp(frame, { pointerId: 1, ...end });

      expect(useAppStore.getState().selection).toEqual({ kind: "label", id: 1 });
    });

    it("skips hidden and locked labels during marquee selection", () => {
      const project = makeProject();
      project.labels = [
        makeLabel(1, { visible: false }),
        makeLabel(2, { locked: true, z: -5 }),
      ];
      useAppStore.setState({ project });
      const view = render(<FastStage />);
      const frame = frameOf(view);
      const start = client(-10, -30);
      const end = client(10, -5);
      fireEvent.pointerDown(frame, { pointerId: 1, button: 0, ...start });
      fireEvent.pointerMove(frame, { pointerId: 1, ...end });
      fireEvent.pointerUp(frame, { pointerId: 1, ...end });

      expect(useAppStore.getState().selection).toEqual({ kind: "enclosure" });
    });

    it("keeps existing labels when adding marquee hits additively", () => {
      useAppStore.setState({
        selection: { kind: "label", id: 1 },
        project: makeProject(),
      });
      const view = render(<FastStage />);
      const frame = frameOf(view);
      // Box only around the knob at (0, 0), excluding the label at z = -20.
      const start = client(-15, -10);
      const end = client(15, 10);
      fireEvent.pointerDown(frame, { pointerId: 1, button: 0, shiftKey: true, ...start });
      fireEvent.pointerMove(frame, { pointerId: 1, shiftKey: true, ...end });
      fireEvent.pointerUp(frame, { pointerId: 1, shiftKey: true, ...end });

      expect(useAppStore.getState().selection).toEqual({
        kind: "layers",
        refs: [
          { kind: "label", id: 1 },
          { kind: "part", id: 1 },
        ],
      });
    });

    it("normalises a marquee that encloses one part to a single part selection", () => {
      const view = render(<FastStage />);
      const frame = frameOf(view);
      const start = client(-15, 15);
      const end = client(15, 45);
      fireEvent.pointerDown(frame, { pointerId: 1, button: 0, ...start });
      fireEvent.pointerMove(frame, { pointerId: 1, ...end });
      fireEvent.pointerUp(frame, { pointerId: 1, ...end });

      expect(useAppStore.getState().selection).toEqual({ kind: "part", id: 2 });
    });

    it("clears the selection when a background click does not drag", () => {
      useAppStore.setState({ selection: { kind: "part", id: 1 } });
      const view = render(<FastStage />);
      const frame = frameOf(view);
      const point = client(-25, -20);
      fireEvent.pointerDown(frame, { pointerId: 1, button: 0, ...point });
      fireEvent.pointerUp(frame, { pointerId: 1, ...point });

      expect(useAppStore.getState().selection).toEqual({ kind: "enclosure" });
    });
  });

  describe("selection frames and transforms", () => {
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

    function client(worldX: number, worldZ: number): { clientX: number; clientY: number } {
      const ppm = topPpm(makeProject().enclosure);
      return {
        clientX: rect.left + (0.5 + (worldX * ppm) / LOGICAL_WIDTH) * rect.width,
        clientY: rect.top + (0.5 + (worldZ * ppm) / LOGICAL_HEIGHT) * rect.height,
      };
    }

    function frameOf(view: ReturnType<typeof render>): HTMLElement {
      return view.container.querySelector(".stage-frame") as HTMLElement;
    }

    beforeEach(() => {
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect);
    });

    it("renders one quick state control per state kind for a multi-selection", () => {
      const project = makeProject();
      project.labels = [];
      project.parts = [
        makeKnob(1, { kind: "Footswitch", name: "Footswitch", size: 0, x: -18, z: 30 }),
        makeKnob(2, { kind: "Toggle", name: "Tilt", x: 0, z: 30 }),
        makeKnob(3, { kind: "Led", name: "LED", x: 18, z: 30 }),
        makeKnob(4, { kind: "Knob", name: "Gain", x: -10, z: -20, value: 0.25 }),
        makeKnob(5, {
          kind: "Slider",
          name: "Fader",
          component: "slidepot-60mm-alps",
          x: 10,
          z: 0,
          value: 0.75,
        }),
      ];
      useAppStore.setState({
        project,
        selection: { kind: "parts", ids: [1, 2, 3, 4, 5] },
      });
      const view = render(<FastStage />);

      expect(view.container.querySelectorAll('[data-state-control="toggle"]')).toHaveLength(1);
      expect(view.container.querySelectorAll('[data-state-control="value"]')).toHaveLength(1);
      const toggle = view.container.querySelector(
        '[data-state-part="1"][data-state-control="toggle"]',
      );
      expect(toggle).not.toBeNull();
      expect(toggle?.getAttribute("data-state-parts")).toBe("1,2,3");
      const value = view.container.querySelector(
        '[data-state-part="4"][data-state-control="value"]',
      );
      expect(value).not.toBeNull();
      expect(value?.getAttribute("data-state-parts")).toBe("4,5");
      expect(view.container.querySelectorAll('[data-state-hint="Space"]')).toHaveLength(1);
      expect(
        view.container.querySelectorAll('[data-state-hint="Scroll / ← →"]'),
      ).toHaveLength(1);
    });

    it("toggles every matching stateful part from the grouped toggle control", async () => {
      const project = makeProject();
      project.labels = [];
      project.parts = [
        makeKnob(1, { kind: "Footswitch", name: "Footswitch", size: 0, on: false }),
        makeKnob(2, { kind: "Toggle", name: "Tilt", on: false }),
        makeKnob(3, { kind: "Led", name: "LED", on: false }),
        makeKnob(4, { kind: "Knob", name: "Gain", value: 0.25 }),
      ];
      useAppStore.setState({
        project,
        selection: { kind: "parts", ids: [1, 2, 3, 4] },
      });
      const view = render(<FastStage />);
      const control = view.container.querySelector(
        '[data-state-control="toggle"]',
      ) as SVGGElement;
      expect(control.getAttribute("data-state-value")).toBe("off");

      fireEvent.pointerDown(control, { pointerId: 1, button: 0 });

      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      expect(action).toMatchObject({ type: "updateParts" });
      if (action?.type === "updateParts") {
        expect(action.updates).toEqual([
          { id: 1, patch: { on: true } },
          { id: 2, patch: { on: true } },
          { id: 3, patch: { on: true } },
        ]);
      }
    });

    it("sets every value part from the grouped value control", async () => {
      const project = makeProject();
      project.labels = [];
      project.parts = [
        makeKnob(1, { kind: "Knob", name: "Gain", x: -10, z: -20, value: 0.25 }),
        makeKnob(2, {
          kind: "Slider",
          name: "Fader",
          component: "slidepot-60mm-alps",
          x: 10,
          z: 0,
          value: 0.75,
        }),
      ];
      useAppStore.setState({
        project,
        selection: { kind: "parts", ids: [1, 2] },
      });
      const view = render(<FastStage />);
      const svg = view.container.querySelector(".fast-svg") as SVGSVGElement;
      svg.getBoundingClientRect = () => rect;
      const control = view.container.querySelector(
        '[data-state-control="value"]',
      ) as SVGGElement;
      const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
        control.getAttribute("transform") ?? "",
      );
      expect(match).not.toBeNull();
      const originX = Number(match?.[1]);
      const track = view.container.querySelector(
        '[data-state-track="1"]',
      ) as SVGGElement;
      const logicalX = originX + 38 + 112 * 0.8;
      const clientX = (logicalX / LOGICAL_WIDTH) * rect.width;

      fireEvent.pointerDown(track, { pointerId: 1, clientX, clientY: 100 });
      await waitFor(() =>
        expect(
          view.container
            .querySelector('[data-state-control="value"]')
            ?.getAttribute("data-state-value"),
        ).toBe("0.800"),
      );
      fireEvent.pointerUp(track, { pointerId: 1, clientX, clientY: 100 });

      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      expect(action).toMatchObject({ type: "updateParts" });
      if (action?.type === "updateParts") {
        expect(action.updates).toHaveLength(2);
        for (const update of action.updates) {
          expect(update.patch.value).toBeCloseTo(0.8, 3);
        }
        expect(action.updates.map((update) => update.id)).toEqual([1, 2]);
      }
    });

    it("adjusts a selected slider value with the mouse wheel", async () => {
      const project = makeProject();
      project.labels = [];
      project.parts = [
        makeKnob(1, {
          kind: "Slider",
          name: "Fader",
          component: "slidepot-60mm-alps",
          value: 0.5,
        }),
      ];
      useAppStore.setState({ project, selection: { kind: "part", id: 1 } });
      const view = render(<FastStage />);
      const viewport = view.container.querySelector(".stage-viewport") as HTMLElement;

      fireEvent.wheel(viewport, { deltaY: -100 });

      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      expect(action).toMatchObject({ type: "updatePart", id: 1 });
      if (action?.type === "updatePart") {
        expect(action.patch.value).toBeCloseTo(0.55, 3);
      }
    });

    it("adjusts a selected knob value with the mouse wheel", async () => {
      useAppStore.setState({ selection: { kind: "part", id: 1 } });
      const view = render(<FastStage />);
      const viewport = view.container.querySelector(".stage-viewport") as HTMLElement;

      fireEvent.wheel(viewport, { deltaY: -100 });

      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      expect(action).toMatchObject({ type: "updatePart", id: 1 });
      if (action?.type === "updatePart") {
        expect(action.patch.value).toBeCloseTo(0.55, 3);
      }
    });

    it("toggles a stateful part from its selection outline control", async () => {
      const project = makeProject();
      project.labels = [];
      project.parts = [
        makeKnob(1, { kind: "Footswitch", name: "Footswitch", size: 0, on: false }),
      ];
      useAppStore.setState({ project, selection: { kind: "part", id: 1 } });
      const view = render(<FastStage />);
      const control = view.container.querySelector(
        '[data-state-control="toggle"][data-state-part="1"]',
      ) as SVGGElement;
      expect(control.getAttribute("data-state-value")).toBe("off");

      fireEvent.pointerDown(control, { pointerId: 1, button: 0 });

      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      expect(action).toMatchObject({ type: "updatePart", id: 1 });
      if (action?.type === "updatePart") {
        expect(action.patch.on).toBe(true);
      }
    });

    it("sets a knob value by clicking its selection outline slider", async () => {
      useAppStore.setState({ selection: { kind: "part", id: 1 } });
      const view = render(<FastStage />);
      const svg = view.container.querySelector(".fast-svg") as SVGSVGElement;
      svg.getBoundingClientRect = () => rect;
      const control = view.container.querySelector(
        '[data-state-control="value"][data-state-part="1"]',
      ) as SVGGElement;
      const transform = control.getAttribute("transform") ?? "";
      const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(transform);
      expect(match).not.toBeNull();
      const originX = Number(match?.[1]);
      const track = view.container.querySelector(
        '[data-state-track="1"]',
      ) as SVGGElement;
      const logicalX = originX + 38 + 112 * 0.8;
      const clientX = (logicalX / LOGICAL_WIDTH) * rect.width;

      fireEvent.pointerDown(track, { pointerId: 1, clientX, clientY: 100 });
      await waitFor(() =>
        expect(
          view.container
            .querySelector('[data-state-control="value"][data-state-part="1"]')
            ?.getAttribute("data-state-value"),
        ).toBe("0.800"),
      );
      fireEvent.pointerUp(track, { pointerId: 1, clientX, clientY: 100 });

      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      expect(action).toMatchObject({ type: "updatePart", id: 1 });
      if (action?.type === "updatePart") {
        expect(action.patch.value).toBeCloseTo(0.8, 2);
      }
    });

    it("steps a knob value with the plus/minus controls", async () => {
      useAppStore.setState({ selection: { kind: "part", id: 1 } });
      const view = render(<FastStage />);
      const plus = view.container.querySelector(
        '[data-state-step="up"]',
      ) as SVGGElement;

      fireEvent.pointerDown(plus, { pointerId: 1, button: 0 });

      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      expect(action).toMatchObject({ type: "updatePart", id: 1 });
      if (action?.type === "updatePart") {
        expect(action.patch.value).toBeCloseTo(0.6, 2);
      }
    });

    it("ctrl-clicks parts to build and toggle a multi-selection in the preview", () => {
      useAppStore.setState({ selection: { kind: "part", id: 1 } });
      const view = render(<FastStage />);
      const frame = frameOf(view);
      const knob = client(0, 0);
      const footswitch = client(0, 30);

      fireEvent.pointerDown(frame, {
        pointerId: 1,
        button: 0,
        ctrlKey: true,
        ...footswitch,
      });
      expect(useAppStore.getState().selection).toEqual({ kind: "parts", ids: [1, 2] });
      const group = view.container.querySelector('[data-group-selection="true"]');
      expect(group).not.toBeNull();
      expect(group?.getAttribute("data-group-parts")).toBe("1,2");

      // Ctrl-clicking an already selected part removes it again.
      fireEvent.pointerDown(frame, {
        pointerId: 2,
        button: 0,
        ctrlKey: true,
        ...knob,
      });
      expect(useAppStore.getState().selection).toEqual({ kind: "part", id: 2 });

      fireEvent.pointerDown(frame, {
        pointerId: 3,
        button: 0,
        ctrlKey: true,
        ...footswitch,
      });
      expect(useAppStore.getState().selection).toEqual({ kind: "enclosure" });
    });

    it("ctrl-clicks labels and assets into a mixed multi-selection", () => {
      const project = makeProject();
      project.parts = [
        makeKnob(1, {
          kind: "Asset",
          name: "Logo",
          x: 0,
          z: 0,
          size: 12,
          asset_data: "data:image/png;base64,AAAA",
          asset_aspect: 1,
        }),
      ];
      project.labels = [makeLabel(7, { text: "GAIN", x: 20, z: -20 })];
      useAppStore.setState({ project, selection: { kind: "part", id: 1 } });
      const view = render(<FastStage />);
      const frame = frameOf(view);

      const labelSpan = view.container.querySelector(
        '[data-label-id="7"]',
      ) as HTMLElement;
      expect(labelSpan).not.toBeNull();
      fireEvent.pointerDown(labelSpan, {
        pointerId: 1,
        button: 0,
        ctrlKey: true,
        ...client(20, -20),
      });
      expect(useAppStore.getState().selection).toEqual({
        kind: "layers",
        refs: [
          { kind: "part", id: 1 },
          { kind: "label", id: 7 },
        ],
      });

      // Ctrl-clicking the asset removes it while preserving the label.
      fireEvent.pointerDown(frame, {
        pointerId: 2,
        button: 0,
        ctrlKey: true,
        ...client(0, 0),
      });
      expect(useAppStore.getState().selection).toEqual({ kind: "label", id: 7 });

      // Ctrl-clicking the asset again restores the mixed selection.
      fireEvent.pointerDown(frame, {
        pointerId: 3,
        button: 0,
        ctrlKey: true,
        ...client(0, 0),
      });
      expect(useAppStore.getState().selection).toEqual({
        kind: "layers",
        refs: [
          { kind: "label", id: 7 },
          { kind: "part", id: 1 },
        ],
      });
    });

    it("draws a dashed group rectangle with corner and rotate handles for multiple selected parts", () => {
      useAppStore.setState({ selection: { kind: "parts", ids: [1, 2] } });
      const view = render(<FastStage />);

      const group = view.container.querySelector('[data-group-selection="true"]');
      expect(group).not.toBeNull();
      expect(group?.getAttribute("data-group-parts")).toBe("1,2");
      expect(view.container.querySelectorAll("polygon.part-selection-line")).toHaveLength(1);
      expect(
        view.container.querySelector("polygon.part-selection-line")?.getAttribute("stroke-dasharray"),
      ).toBe("10 6");
      expect(view.container.querySelectorAll("[data-resize-handle]")).toHaveLength(4);
      expect(view.container.querySelectorAll("[data-rotate-handle]")).toHaveLength(1);
    });

    it("draws one group rectangle for a mixed part and label selection", () => {
      useAppStore.setState({
        selection: {
          kind: "layers",
          refs: [
            { kind: "part", id: 1 },
            { kind: "label", id: 1 },
          ],
        },
      });
      const view = render(<FastStage />);

      const group = view.container.querySelector('[data-group-selection="true"]');
      expect(group).not.toBeNull();
      expect(group?.getAttribute("data-group-parts")).toBe("1,1");
      expect(group?.getAttribute("data-group-kinds")).toBe("part,label");
      expect(view.container.querySelectorAll("polygon.part-selection-line")).toHaveLength(1);
      expect(view.container.querySelectorAll("[data-part-selection-id]")).toHaveLength(0);
      expect(view.container.querySelectorAll("[data-resize-group]")).toHaveLength(4);
    });

    it("moves a mixed part and label selection together when dragging the part", async () => {
      useAppStore.setState({
        selection: {
          kind: "layers",
          refs: [
            { kind: "part", id: 1 },
            { kind: "label", id: 1 },
          ],
        },
      });
      const view = render(<FastStage />);
      const frame = frameOf(view);
      fireEvent.pointerDown(frame, { pointerId: 1, button: 0, ...client(0, 0) });
      fireEvent.pointerMove(frame, { pointerId: 1, altKey: true, ...client(10, 5) });
      fireEvent.pointerUp(frame, { pointerId: 1, altKey: true, ...client(10, 5) });

      await waitFor(() => {
        const project = useAppStore.getState().project!;
        expect(project.parts.find((part) => part.id === 1)?.x).toBeCloseTo(10, 1);
        expect(project.parts.find((part) => part.id === 1)?.z).toBeCloseTo(5, 1);
        expect(project.labels.find((label) => label.id === 1)?.x).toBeCloseTo(10, 1);
        expect(project.labels.find((label) => label.id === 1)?.z).toBeCloseTo(-15, 1);
      });
      expect(useAppStore.getState().selection).toEqual({
        kind: "layers",
        refs: [
          { kind: "part", id: 1 },
          { kind: "label", id: 1 },
        ],
      });
    });

    it("moves a mixed part and label selection together when dragging the label", async () => {
      useAppStore.setState({
        selection: {
          kind: "layers",
          refs: [
            { kind: "part", id: 1 },
            { kind: "label", id: 1 },
          ],
        },
      });
      const view = render(<FastStage />);
      const frame = frameOf(view);
      const labelSpan = view.container.querySelector(
        '[data-label-id="1"]',
      ) as HTMLElement;
      fireEvent.pointerDown(labelSpan, {
        pointerId: 1,
        button: 0,
        ...client(0, -20),
      });
      fireEvent.pointerMove(frame, { pointerId: 1, altKey: true, ...client(10, -15) });
      fireEvent.pointerUp(frame, { pointerId: 1, altKey: true, ...client(10, -15) });

      await waitFor(() => {
        const project = useAppStore.getState().project!;
        expect(project.parts.find((part) => part.id === 1)?.x).toBeCloseTo(10, 1);
        expect(project.parts.find((part) => part.id === 1)?.z).toBeCloseTo(5, 1);
        expect(project.labels.find((label) => label.id === 1)?.x).toBeCloseTo(10, 1);
        expect(project.labels.find((label) => label.id === 1)?.z).toBeCloseTo(-15, 1);
      });
      expect(useAppStore.getState().selection).toEqual({
        kind: "layers",
        refs: [
          { kind: "part", id: 1 },
          { kind: "label", id: 1 },
        ],
      });
    });

    it("resizes a mixed part and label selection together from the group corner", async () => {
      useAppStore.setState({
        selection: {
          kind: "layers",
          refs: [
            { kind: "part", id: 1 },
            { kind: "label", id: 1 },
          ],
        },
      });
      const view = render(<FastStage />);
      const frame = frameOf(view);
      const handleAt = (
        index: number,
      ): { element: SVGGElement; x: number; y: number } => {
        const handle = view.container.querySelector(
          `[data-resize-group="true"][data-resize-handle="${index}"]`,
        ) as SVGGElement;
        const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
          handle.getAttribute("transform") ?? "",
        );
        expect(match).not.toBeNull();
        return {
          element: handle,
          x: (Number(match?.[1]) / LOGICAL_WIDTH) * rect.width,
          y: (Number(match?.[2]) / LOGICAL_HEIGHT) * rect.height,
        };
      };
      const corner = handleAt(2);
      const opposite = handleAt(0);
      const center = { x: (corner.x + opposite.x) * 0.5, y: (corner.y + opposite.y) * 0.5 };
      const target = {
        x: center.x + (corner.x - center.x) * 1.5,
        y: center.y + (corner.y - center.y) * 1.5,
      };
      fireEvent.pointerDown(corner.element, {
        pointerId: 1,
        button: 0,
        clientX: corner.x,
        clientY: corner.y,
      });
      fireEvent.pointerMove(frame, { pointerId: 1, clientX: target.x, clientY: target.y });
      fireEvent.pointerUp(frame, { pointerId: 1, clientX: target.x, clientY: target.y });

      await waitFor(() => {
        const project = useAppStore.getState().project!;
        expect(project.parts.find((part) => part.id === 1)!.size).toBeGreaterThan(18);
        expect(project.labels.find((label) => label.id === 1)!.size).toBeGreaterThan(2.4);
      });
      expect(useAppStore.getState().selection).toEqual({
        kind: "layers",
        refs: [
          { kind: "part", id: 1 },
          { kind: "label", id: 1 },
        ],
      });
    });

    it("expands a selected layer group into all of its parts for the group outline", async () => {
      const project = makeProject();
      project.layers = [
        {
          kind: "group",
          group: {
            group_type: "organize",
            id: 10,
            name: "Hardware",
            collapsed: false,
            visible: true,
            locked: false,
            color_tag: 0,
            children: [
              { kind: "part", id: 1 },
              { kind: "part", id: 2 },
            ],
          },
        },
      ];
      useAppStore.setState({ project, selection: { kind: "group", id: 10 } });
      const view = render(<FastStage />);

      const group = view.container.querySelector('[data-group-selection="true"]');
      expect(group).not.toBeNull();
      expect(group?.getAttribute("data-group-parts")).toBe("1,2");
      expect(group?.getAttribute("data-group-kinds")).toBe("part,part");
      expect(view.container.querySelectorAll('[data-state-control="value"]')).toHaveLength(1);
      expect(view.container.querySelectorAll('[data-state-control="toggle"]')).toHaveLength(1);

      const frame = frameOf(view);
      const point = client(0, 0);
      fireEvent.pointerDown(frame, { pointerId: 1, button: 0, ...point });
      fireEvent.pointerMove(frame, { pointerId: 1, ...client(10, 5) });
      fireEvent.pointerUp(frame, { pointerId: 1, ...client(10, 5) });

      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      expect(action).toMatchObject({ type: "updateParts" });
      if (action?.type === "updateParts") {
        const updates = new Map(action.updates.map((entry) => [entry.id, entry.patch]));
        expect(updates.get(1)?.x).toBeCloseTo(10, 1);
        expect(updates.get(1)?.z).toBeCloseTo(5, 1);
        expect(updates.get(2)?.x).toBeCloseTo(10, 1);
        expect(updates.get(2)?.z).toBeCloseTo(35, 1);
      }
    });

    it("selects a whole part group when clicking one of its parts", async () => {
      const project = makeProject();
      project.layers = [
        {
          kind: "group",
          group: {
            group_type: "part",
            id: 10,
            name: "Drive unit",
            collapsed: false,
            visible: true,
            locked: false,
            color_tag: 0,
            children: [
              { kind: "part", id: 1 },
              { kind: "part", id: 2 },
            ],
          },
        },
      ];
      useAppStore.setState({ project, selection: { kind: "enclosure" } });
      const view = render(<FastStage />);
      const frame = frameOf(view);
      const point = client(0, 0);

      fireEvent.pointerDown(frame, { pointerId: 1, button: 0, ...point });
      expect(useAppStore.getState().selection).toEqual({ kind: "group", id: 10 });
      const group = view.container.querySelector('[data-group-selection="true"]');
      expect(group).not.toBeNull();
      expect(group?.getAttribute("data-group-parts")).toBe("1,2");

      fireEvent.pointerMove(frame, { pointerId: 1, ...client(10, 5) });
      fireEvent.pointerUp(frame, { pointerId: 1, ...client(10, 5) });

      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      expect(action).toMatchObject({ type: "updateParts" });
      if (action?.type === "updateParts") {
        const updates = new Map(action.updates.map((entry) => [entry.id, entry.patch]));
        expect(updates.get(1)?.x).toBeCloseTo(10, 1);
        expect(updates.get(1)?.z).toBeCloseTo(5, 1);
        expect(updates.get(2)?.x).toBeCloseTo(10, 1);
        expect(updates.get(2)?.z).toBeCloseTo(35, 1);
      }
    });

    it("selects only the clicked part inside an organize group", () => {
      const project = makeProject();
      project.layers = [
        {
          kind: "group",
          group: {
            group_type: "organize",
            id: 10,
            name: "Hardware",
            collapsed: false,
            visible: true,
            locked: false,
            color_tag: 0,
            children: [
              { kind: "part", id: 1 },
              { kind: "part", id: 2 },
            ],
          },
        },
      ];
      useAppStore.setState({ project, selection: { kind: "enclosure" } });
      const view = render(<FastStage />);
      const frame = frameOf(view);
      const point = client(0, 0);

      fireEvent.pointerDown(frame, { pointerId: 1, button: 0, ...point });
      fireEvent.pointerUp(frame, { pointerId: 1, ...point });

      expect(useAppStore.getState().selection).toEqual({ kind: "part", id: 1 });
      expect(view.container.querySelector('[data-group-selection="true"]')).toBeNull();
    });

    it("alt-clicks select the exact part and label inside nested part groups", () => {
      const project = makeProject();
      project.layers = [
        {
          kind: "group",
          group: {
            group_type: "part",
            id: 10,
            name: "Outer unit",
            collapsed: false,
            visible: true,
            locked: false,
            color_tag: 0,
            children: [
              {
                kind: "group",
                group: {
                  group_type: "organize",
                  id: 11,
                  name: "Nested",
                  collapsed: false,
                  visible: true,
                  locked: false,
                  color_tag: 0,
                  children: [
                    { kind: "part", id: 1 },
                    {
                      kind: "group",
                      group: {
                        group_type: "part",
                        id: 12,
                        name: "Inner unit",
                        collapsed: false,
                        visible: true,
                        locked: false,
                        color_tag: 0,
                        children: [{ kind: "label", id: 1 }],
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
      ];
      useAppStore.setState({ project, selection: { kind: "enclosure" } });
      const view = render(<FastStage />);
      const frame = frameOf(view);
      const point = client(0, 0);

      fireEvent.pointerDown(frame, { pointerId: 1, button: 0, ...point });
      fireEvent.pointerUp(frame, { pointerId: 1, ...point });
      expect(useAppStore.getState().selection).toEqual({ kind: "group", id: 10 });

      fireEvent.pointerDown(frame, {
        pointerId: 2,
        button: 0,
        altKey: true,
        ...point,
      });
      fireEvent.pointerUp(frame, { pointerId: 2, altKey: true, ...point });
      expect(useAppStore.getState().selection).toEqual({ kind: "part", id: 1 });

      const labelSpan = view.container.querySelector(
        '[data-label-id="1"]',
      ) as HTMLElement;
      expect(labelSpan).not.toBeNull();
      fireEvent.pointerDown(labelSpan, {
        pointerId: 3,
        button: 0,
        altKey: true,
        ...client(0, -20),
      });
      fireEvent.pointerUp(frame, {
        pointerId: 3,
        altKey: true,
        ...client(0, -20),
      });
      expect(useAppStore.getState().selection).toEqual({ kind: "label", id: 1 });
      expect(view.container.querySelector('[data-group-selection="true"]')).toBeNull();
    });

    it("resizes a part by dragging a selection corner", async () => {
      useAppStore.setState({ selection: { kind: "part", id: 1 } });
      const view = render(<FastStage />);
      const frame = frameOf(view);
      const handle = view.container.querySelector(
        '[data-resize-part="1"][data-resize-handle="2"]',
      ) as SVGGElement;

      // Corner is 11 mm from the knob centre (radius 9 + 2 mm padding).
      fireEvent.pointerDown(handle, { pointerId: 1, button: 0, ...client(11, 11) });
      fireEvent.pointerMove(frame, { pointerId: 1, ...client(16.5, 16.5) });
      fireEvent.pointerUp(frame, { pointerId: 1, ...client(16.5, 16.5) });

      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      expect(action).toMatchObject({ type: "updatePart", id: 1 });
      if (action?.type === "updatePart") {
        expect(action.patch.size).toBeCloseTo(27, 1);
      }
    });

    it("rotates a part with the handle and snaps to common angles", async () => {
      useAppStore.setState({ selection: { kind: "part", id: 1 } });
      const view = render(<FastStage />);
      const frame = frameOf(view);
      const handle = view.container.querySelector(
        '[data-rotate-handle="1"]',
      ) as SVGGElement;

      fireEvent.pointerDown(handle, { pointerId: 1, button: 0, ...client(10, 0) });
      const radians = (40 * Math.PI) / 180;
      fireEvent.pointerMove(frame, {
        pointerId: 1,
        ...client(10 * Math.cos(radians), 10 * Math.sin(radians)),
      });
      fireEvent.pointerUp(frame, {
        pointerId: 1,
        ...client(10 * Math.cos(radians), 10 * Math.sin(radians)),
      });

      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      expect(action).toMatchObject({ type: "updatePart", id: 1 });
      if (action?.type === "updatePart") {
        expect(action.patch.rotation).toBe(45);
      }
    });

    it("moves every selected part together when dragging the group", async () => {
      useAppStore.setState({ selection: { kind: "parts", ids: [1, 2] } });
      const view = render(<FastStage />);
      const frame = frameOf(view);

      fireEvent.pointerDown(frame, { pointerId: 1, button: 0, ...client(0, 0) });
      fireEvent.pointerMove(frame, { pointerId: 1, ...client(10, 5) });
      fireEvent.pointerUp(frame, { pointerId: 1, ...client(10, 5) });

      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      expect(action).toMatchObject({ type: "updateParts" });
      if (action?.type === "updateParts") {
        const updates = new Map(action.updates.map((entry) => [entry.id, entry.patch]));
        expect(updates.get(1)?.x).toBeCloseTo(10, 1);
        expect(updates.get(1)?.z).toBeCloseTo(5, 1);
        expect(updates.get(2)?.x).toBeCloseTo(10, 1);
        expect(updates.get(2)?.z).toBeCloseTo(35, 1);
      }
      expect(useAppStore.getState().selection).toEqual({ kind: "parts", ids: [1, 2] });
    });

    it("resizes every selected part from the group corner", async () => {
      useAppStore.setState({ selection: { kind: "parts", ids: [1, 2] } });
      const view = render(<FastStage />);
      const frame = frameOf(view);
      const handle = view.container.querySelector(
        '[data-resize-group="true"][data-resize-handle="2"]',
      ) as SVGGElement;
      expect(handle).not.toBeNull();

      // Group bounds: x [-16, 16], z [-11, 46], centre (0, 17.5).
      const centerZ = 17.5;
      const factor = 1.2;
      const targetX = 16 * factor;
      const targetZ = centerZ + (46 - centerZ) * factor;
      fireEvent.pointerDown(handle, { pointerId: 1, button: 0, ...client(16, 46) });
      fireEvent.pointerMove(frame, { pointerId: 1, ...client(targetX, targetZ) });
      fireEvent.pointerUp(frame, { pointerId: 1, ...client(targetX, targetZ) });

      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      expect(action).toMatchObject({ type: "updateParts" });
      if (action?.type === "updateParts") {
        const updates = new Map(action.updates.map((entry) => [entry.id, entry.patch]));
        expect(updates.get(1)?.size).toBeCloseTo(21.6, 1);
        expect(updates.get(1)?.z).toBeCloseTo(-3.5, 1);
        expect(updates.get(2)?.scale).toBeCloseTo(1.2, 2);
        expect(updates.get(2)?.z).toBeCloseTo(32.5, 1);
      }
    });

    it("rotates every selected part around the group centre", async () => {
      useAppStore.setState({ selection: { kind: "parts", ids: [1, 2] } });
      const view = render(<FastStage />);
      const frame = frameOf(view);
      const handle = view.container.querySelector(
        '[data-rotate-group="true"]',
      ) as SVGGElement;
      expect(handle).not.toBeNull();
      const ppm = topPpm(makeProject().enclosure);
      const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
        handle.getAttribute("transform") ?? "",
      );
      expect(match).not.toBeNull();
      const handleX = (Number(match?.[1]) - LOGICAL_WIDTH / 2) / ppm;
      const handleZ = (Number(match?.[2]) - LOGICAL_HEIGHT / 2) / ppm;
      const radius = 17.5 - handleZ;
      fireEvent.pointerDown(handle, {
        pointerId: 1,
        button: 0,
        ...client(handleX, handleZ),
      });
      fireEvent.pointerMove(frame, { pointerId: 1, ...client(radius, 17.5) });
      fireEvent.pointerUp(frame, { pointerId: 1, ...client(radius, 17.5) });

      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      expect(action).toMatchObject({ type: "updateParts" });
      if (action?.type === "updateParts") {
        const updates = new Map(action.updates.map((entry) => [entry.id, entry.patch]));
        expect(updates.get(1)?.rotation).toBe(90);
        expect(updates.get(1)?.x).toBeCloseTo(17.5, 1);
        expect(updates.get(1)?.z).toBeCloseTo(17.5, 1);
        expect(updates.get(2)?.rotation).toBe(90);
        expect(updates.get(2)?.x).toBeCloseTo(-12.5, 1);
        expect(updates.get(2)?.z).toBeCloseTo(17.5, 1);
      }
    });

    it("collapses a multi-selection to one part on a click without dragging", () => {
      useAppStore.setState({ selection: { kind: "parts", ids: [1, 2] } });
      const view = render(<FastStage />);
      const frame = frameOf(view);
      const point = client(0, 0);
      fireEvent.pointerDown(frame, { pointerId: 1, button: 0, ...point });
      fireEvent.pointerUp(frame, { pointerId: 1, ...point });

      expect(useAppStore.getState().selection).toEqual({ kind: "part", id: 1 });
    });
  });

  describe("smart snapping", () => {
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

    function client(worldX: number, worldZ: number): { clientX: number; clientY: number } {
      const ppm = topPpm(makeProject().enclosure);
      return {
        clientX: rect.left + (0.5 + (worldX * ppm) / LOGICAL_WIDTH) * rect.width,
        clientY: rect.top + (0.5 + (worldZ * ppm) / LOGICAL_HEIGHT) * rect.height,
      };
    }

    function startDrag(view: ReturnType<typeof render>): HTMLElement {
      const frame = view.container.querySelector(".stage-frame") as HTMLElement;
      const origin = client(0, 0);
      fireEvent.pointerDown(frame, { pointerId: 1, button: 0, ...origin });
      return frame;
    }

    function knobCircle(view: ReturnType<typeof render>): SVGCircleElement {
      const circle = view.container.querySelector(
        '[data-part-id="1"] circle',
      ) as SVGCircleElement | null;
      expect(circle).toBeTruthy();
      return circle as SVGCircleElement;
    }

    beforeEach(() => {
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect);
    });

    it("snaps to another part's axes with guides and commits the snapped position", async () => {
      const view = render(<FastStage />);
      const frame = startDrag(view);
      const ppm = topPpm(makeProject().enclosure);

      fireEvent.pointerMove(frame, { pointerId: 1, ...client(2, 20) });

      await waitFor(() =>
        expect(
          view.container.querySelector(
            '[data-snap-guide="align"][data-guide-axis="x"]',
          ),
        ).toBeTruthy(),
      );
      expect(
        view.container.querySelector('[data-snap-guide="align"][data-guide-axis="z"]'),
      ).toBeTruthy();
      // Raw (2, 20) snaps to x = 0 (footswitch centre) and z = 21 (edge to centre).
      expect(Number(knobCircle(view).getAttribute("cx"))).toBeCloseTo(
        LOGICAL_WIDTH / 2,
        4,
      );
      expect(Number(knobCircle(view).getAttribute("cy"))).toBeCloseTo(
        LOGICAL_HEIGHT / 2 + 21 * ppm,
        4,
      );

      fireEvent.pointerUp(frame, { pointerId: 1, ...client(2, 20) });
      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      expect(action).toMatchObject({ type: "movePart", id: 1 });
      if (action?.type === "movePart") {
        expect(action.x).toBeCloseTo(0, 3);
        expect(action.z).toBeCloseTo(21, 3);
      }
      expect(view.container.querySelector("[data-snap-guide]")).toBeNull();
    });

    it("snaps a dragged label to a part's centre line with guides", async () => {
      const view = render(<FastStage />);
      const frame = view.container.querySelector(".stage-frame") as HTMLElement;
      const labelSpan = view.container.querySelector(
        '[data-label-id="1"]',
      ) as HTMLElement;

      fireEvent.pointerDown(labelSpan, {
        pointerId: 1,
        button: 0,
        ...client(0, -20),
      });
      fireEvent.pointerMove(frame, { pointerId: 1, ...client(0.6, -15) });

      await waitFor(() =>
        expect(
          view.container.querySelector(
            '[data-snap-guide="align"][data-guide-axis="x"]',
          ),
        ).toBeTruthy(),
      );

      fireEvent.pointerUp(frame, { pointerId: 1, ...client(0.6, -15) });
      await waitFor(() => {
        const label = useAppStore
          .getState()
          .project?.labels.find((candidate) => candidate.id === 1);
        expect(label?.x).toBeCloseTo(0, 3);
        expect(label?.z).toBeCloseTo(-15, 3);
      });
      expect(view.container.querySelector("[data-snap-guide]")).toBeNull();
    });

    it("bypasses snapping while Alt is held", async () => {
      const view = render(<FastStage />);
      const frame = startDrag(view);

      fireEvent.pointerMove(frame, { pointerId: 1, altKey: true, ...client(2, 20) });

      await waitFor(() =>
        expect(Number(knobCircle(view).getAttribute("cx"))).toBeCloseTo(
          LOGICAL_WIDTH / 2 + 2 * topPpm(makeProject().enclosure),
          4,
        ),
      );
      expect(view.container.querySelector("[data-snap-guide]")).toBeNull();

      fireEvent.pointerUp(frame, { pointerId: 1, altKey: true, ...client(2, 20) });
      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      if (action?.type === "movePart") {
        expect(action.x).toBeCloseTo(2, 3);
        expect(action.z).toBeCloseTo(20, 3);
      }
    });

    it("locks the drag to the dominant axis while Shift is held", async () => {
      const view = render(<FastStage />);
      const frame = startDrag(view);
      const ppm = topPpm(makeProject().enclosure);

      // Dominant horizontal movement: z stays at the drag origin.
      fireEvent.pointerMove(frame, { pointerId: 1, shiftKey: true, ...client(5, 3) });

      await waitFor(() =>
        expect(Number(knobCircle(view).getAttribute("cx"))).toBeCloseTo(
          LOGICAL_WIDTH / 2 + 5 * ppm,
          4,
        ),
      );
      expect(Number(knobCircle(view).getAttribute("cy"))).toBeCloseTo(
        LOGICAL_HEIGHT / 2,
        4,
      );

      fireEvent.pointerUp(frame, { pointerId: 1, shiftKey: true, ...client(5, 3) });
      await waitFor(() => expect(mocked.applyAction).toHaveBeenCalled());
      const action = mocked.applyAction.mock.calls.at(-1)?.[1];
      if (action?.type === "movePart") {
        expect(action.x).toBeCloseTo(5, 3);
        expect(action.z).toBeCloseTo(0, 3);
      }
    });
  });
  it("opens the quick-add popup on right click with the clicked top-face point", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      width: 800,
      height: 600,
      top: 0,
      left: 0,
      right: 800,
      bottom: 600,
      toJSON: () => ({}),
    } as DOMRect);
    const view = render(<FastStage />);
    const frame = view.container.querySelector(".stage-frame") as HTMLElement;
    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: 500,
      clientY: 300,
    });
    act(() => {
      frame.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    const state = useAppStore.getState();
    expect(state.quickAdd?.x).toBe(500);
    expect(state.quickAdd?.y).toBe(300);
    const ppm = topPpm(makeProject().enclosure);
    expect(state.quickAdd?.world?.x).toBeCloseTo(
      ((500 - 0) / 800 - 0.5) * LOGICAL_WIDTH / ppm,
      4,
    );
    expect(state.quickAdd?.world?.z).toBeCloseTo(
      ((300 - 0) / 600 - 0.5) * LOGICAL_HEIGHT / ppm,
      4,
    );
  });
});
