import { describe, expect, it } from "vitest";
import { DEFAULT_BACKGROUND } from "./background";
import { stageHintsFor, statusHintsFor } from "./hints";
import type { Enclosure, Part, Project, Selection } from "./types";

const ENCLOSURE: Enclosure = {
  preset: "1590B",
  w: 60.5,
  d: 112,
  h: 31,
  corner: 5,
  material: "Powder",
  color: [0.1, 0.1, 0.1],
  screws: true,
};

function makePart(id: number, kind: Part["kind"]): Part {
  return {
    id,
    kind,
    name: `Part ${id}`,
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
  };
}

function makeProject(parts: Part[]): Project {
  return {
    schema_version: 1,
    next_id: parts.length + 1,
    name: "Hint test",
    enclosure: ENCLOSURE,
    background: { ...DEFAULT_BACKGROUND },
    parts,
    labels: [],
    lights: [],
    layers: [],
  };
}

const baseStatus = {
  canPaste: false,
  canUndo: false,
  canRedo: false,
};

function labels(hints: { label: string }[]): string[] {
  return hints.map((hint) => hint.label);
}

describe("statusHintsFor", () => {
  it("lists the idle shortcuts for each view with complete keycaps", () => {
    const project = makeProject([]);
    const fast = statusHintsFor({
      selection: { kind: "enclosure" },
      viewMode: "fast",
      project,
      ...baseStatus,
    });
    expect(fast.map((hint) => hint.label)).toEqual([
      "3D preview",
      "Add part",
      "Export",
      "Save",
      "Grid",
      "Snap",
      "Fit",
      "Shortcuts",
    ]);
    expect(fast[0].keys).toEqual(["Tab"]);
    expect(fast.find((hint) => hint.label === "Export")?.keys).toEqual(["Ctrl+E"]);

    const preview = statusHintsFor({
      selection: { kind: "enclosure" },
      viewMode: "3d",
      project,
      ...baseStatus,
    });
    expect(preview[0]).toMatchObject({ keys: ["Tab"], label: "Fast edit" });
  });

  it("adapts to a knob selection and reveals history and clipboard hints", () => {
    const project = makeProject([makePart(1, "Knob"), makePart(2, "Toggle")]);
    const selection: Selection = { kind: "part", id: 1 };
    const hints = statusHintsFor({
      selection,
      viewMode: "3d",
      project,
      canPaste: true,
      canUndo: true,
      canRedo: true,
    });
    const byLabel = new Map(hints.map((hint) => [hint.label, hint]));
    expect(byLabel.get("Remove")?.keys).toEqual(["Del"]);
    expect(byLabel.get("Adjust")?.keys).toEqual(["Wheel", "← →"]);
    expect(byLabel.get("Nudge")?.keys).toEqual(["↑ ↓"]);
    expect(byLabel.get("Copy")?.keys).toEqual(["Ctrl+C"]);
    expect(byLabel.get("Paste")?.keys).toEqual(["Ctrl+V"]);
    expect(byLabel.get("Duplicate")?.keys).toEqual(["Ctrl+D"]);
    expect(byLabel.get("Group")?.keys).toEqual(["Ctrl+G"]);
    expect(byLabel.get("Undo")?.keys).toEqual(["Ctrl+Z"]);
    expect(byLabel.get("Redo")?.keys).toEqual(["Ctrl+Shift+Z"]);
    expect(byLabel.get("Deselect")?.keys).toEqual(["Esc"]);
    expect(byLabel.has("Toggle")).toBe(false);
  });

  it("shows toggle and group-specific hints without misleading actions", () => {
    const project = makeProject([makePart(1, "Toggle"), makePart(2, "Knob")]);
    const toggleHints = statusHintsFor({
      selection: { kind: "part", id: 1 },
      viewMode: "fast",
      project,
      ...baseStatus,
    });
    expect(labels(toggleHints)).toContain("Toggle");
    expect(labels(toggleHints)).not.toContain("Adjust");
    expect(toggleHints.find((hint) => hint.label === "Toggle")?.keys).toEqual(["Space"]);

    const groupHints = statusHintsFor({
      selection: { kind: "group", id: 99 },
      viewMode: "fast",
      project,
      ...baseStatus,
    });
    expect(labels(groupHints)).toEqual(["Remove", "Ungroup", "Deselect", "3D preview", "Copy"]);
  });
});

describe("stageHintsFor", () => {
  it("maps idle gestures to left, right and wheel mouse icons", () => {
    const hints = stageHintsFor({
      selection: { kind: "enclosure" },
      viewMode: "3d",
      project: makeProject([]),
    });
    expect(hints).toEqual([
      { mouse: { active: "left" }, label: "Drag · move" },
      { mouse: { active: "left" }, label: "Box-select" },
      { keys: ["Ctrl"], mouse: { active: "left" }, label: "Multi-select" },
      { keys: ["Alt"], mouse: { active: "left" }, label: "Select exact layer" },
      { mouse: { active: "right", motion: "orbit" }, label: "Orbit" },
      { keys: ["Ctrl"], mouse: { active: "wheel", motion: "scroll" }, label: "Zoom" },
    ]);
  });

  it("shows resize, toggle, adjust and quick-add for a selected part per view", () => {
    const project = makeProject([makePart(1, "Knob"), makePart(2, "Toggle")]);
    const knobFast = stageHintsFor({
      selection: { kind: "part", id: 1 },
      viewMode: "fast",
      project,
    });
    expect(labels(knobFast)).toEqual([
      "Move · resize · rotate",
      "Multi-select",
      "Select exact layer",
      "Adjust",
      "Add part",
      "Zoom",
    ]);
    expect(knobFast.find((hint) => hint.label === "Add part")?.mouse).toEqual({
      active: "right",
    });

    const toggle3d = stageHintsFor({
      selection: { kind: "part", id: 2 },
      viewMode: "3d",
      project,
    });
    expect(labels(toggle3d)).toEqual([
      "Move · resize · rotate",
      "Multi-select",
      "Select exact layer",
      "Toggle",
      "Orbit",
      "Zoom",
    ]);
    expect(toggle3d.find((hint) => hint.label === "Toggle")?.keys).toEqual(["Space"]);
    expect(toggle3d.find((hint) => hint.label === "Orbit")?.mouse).toEqual({
      active: "right",
      motion: "orbit",
    });
  });
});
