import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Part, Project } from "@/lib/types";
import {
  ASSET_SVG_DATA_URL,
  makeAsset as makeAssetFixture,
  makeProject as makeProjectFixture,
} from "@/test/factories";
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
  return makeAssetFixture(1, {
    name: "Logo",
    size: 8,
    rotation: 0,
    asset_data: ASSET_SVG_DATA_URL,
    asset_aspect: 1,
    indicator_minmax: false,
    indicator_steps: 10,
    indicator_ticks: false,
    ...overrides,
  } as unknown as Partial<Part>);
}

function makeProject(part: Part): Project {
  return makeProjectFixture({
    next_id: 10,
    name: "Asset test",
    background: { color: [0.1, 0.1, 0.12] },
    parts: [part],
  });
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
