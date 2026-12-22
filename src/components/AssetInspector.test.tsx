import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Part, Project } from "@/lib/types";
vi.mock("@/lib/ipc", () => ({
  ipc: {
    artworkSrc: vi.fn().mockResolvedValue("data:image/png;base64,"),
    importArtwork: vi.fn(),
    importFont: vi.fn(),
    fontSrc: vi.fn().mockResolvedValue(""),
    applyAction: vi.fn(),
  },
}));
import { createInitialData, useAppStore, type AppState } from "@/state/store";
import { InspectorPanel } from "./InspectorPanel";

function makeAsset(overrides: Partial<Part> = {}): Part {
  const part = {
    id: 1,
    kind: "Asset",
    name: "Logo",
    x: 0,
    z: 0,
    size: 8,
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
    asset_data:
      "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjxwYXRoIGQ9Ik0wIDBoOCIvPjwvc3ZnPg==",
    asset_aspect: 1,
    indicator_style: 0,
    indicator_minmax: false,
    indicator_steps: 10,
    indicator_ticks: false,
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
  return part as unknown as Part;
}

function makeProject(part: Part): Project {
  return {
    schema_version: 1,
    next_id: 10,
    name: "Asset test",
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
    background: {
      color: [0.1, 0.1, 0.12],
      gradient: null,
      image: null,
      floor: true,
      shadow: 0.65,
      visible: true,
      locked: false,
    },
    parts: [part],
    labels: [],
    lights: [],
    layers: [],
  };
}

describe("Asset colour control", () => {
  const dispatch = vi.fn<AppState["dispatch"]>();
  beforeEach(() => {
    dispatch.mockReset().mockResolvedValue(undefined);
    useAppStore.setState({
      ...createInitialData(),
      project: makeProject(makeAsset()),
      selection: { kind: "part", id: 1 },
      dispatch,
    });
  });
  afterEach(() => {
    cleanup();
  });
  it("recolours an asset from the inspector", () => {
    render(<InspectorPanel />);
    expect(screen.getByRole("button", { name: "Replace image…" })).toBeTruthy();
    const colour = screen.getByLabelText("Colour") as HTMLInputElement;
    fireEvent.change(colour, { target: { value: "#ff0000" } });
    fireEvent.blur(colour);
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: "updatePart", id: 1, patch: { color: [1, 0, 0] } },
      { coalesce: "part:1:color" },
    );
  });
});
