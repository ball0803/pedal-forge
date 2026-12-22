import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DEFAULT_BACKGROUND } from "@/lib/background";
import type { EnclosureArt, Project } from "@/lib/types";

vi.mock("@/lib/ipc", () => ({
  ipc: {
    artworkSrc: vi.fn().mockResolvedValue("data:image/png;base64,AAAA"),
    importArtwork: vi.fn(),
    exportWrapTemplate: vi.fn().mockResolvedValue("wrap-base.png"),
    applyAction: vi.fn(),
  },
}));

import { ipc } from "@/lib/ipc";
import { createInitialData, useAppStore } from "@/state/store";
import { WrapPanel } from "./WrapPanel";

const mocked = vi.mocked(ipc);

function makeArt(overrides: Partial<EnclosureArt> = {}): EnclosureArt {
  return {
    file: "art-0123456789abcdef.png",
    name: "brand.png",
    width: 800,
    height: 600,
    fit: "Cover",
    rotation: 0,
    wrap_sides: true,
    offset_x: 0,
    offset_y: 0,
    scale: 1,
    ...overrides,
  };
}

function makeProject(art: EnclosureArt | null = null): Project {
  return {
    schema_version: 1,
    next_id: 1,
    name: "Wrap test",
    enclosure: {
      preset: "1590B",
      w: 60.5,
      d: 112,
      h: 31,
      corner: 5,
      material: "Powder",
      color: [0.05, 0.06, 0.08],
      screws: true,
      art,
    },
    background: { ...DEFAULT_BACKGROUND },
    parts: [],
    labels: [],
    lights: [],
    layers: [],
  };
}

describe("WrapPanel box-net editor", () => {
  const dispatch = vi.fn().mockResolvedValue(undefined);
  const gestureAction = vi.fn().mockResolvedValue(undefined);
  const beginGesture = vi.fn();
  const endGesture = vi.fn().mockResolvedValue(undefined);
  const applyLatest = vi.fn().mockResolvedValue(undefined);
  const setStatus = vi.fn();

  beforeEach(() => {
    dispatch.mockClear();
    gestureAction.mockClear();
    beginGesture.mockClear();
    endGesture.mockClear();
    applyLatest.mockClear();
    setStatus.mockClear();
    mocked.artworkSrc.mockReset().mockResolvedValue("data:image/png;base64,AAAA");
    mocked.exportWrapTemplate.mockReset().mockResolvedValue("wrap-base.png");
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 200,
      bottom: 200,
      width: 200,
      height: 200,
      toJSON: () => ({}),
    } as DOMRect);
    useAppStore.setState({
      ...createInitialData(),
      project: makeProject(),
      dispatch,
      gestureAction,
      beginGesture,
      endGesture,
      applyLatest,
      setStatus,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("shows the dashed origami box net with face labels even without artwork", () => {
    const view = render(<WrapPanel />);
    const svg = view.container.querySelector("[data-wrap-role='template']");
    expect(svg).not.toBeNull();
    const outline = view.container.querySelector(".wrap-net-outline");
    expect(outline).not.toBeNull();
    expect(outline?.getAttribute("stroke-dasharray")).toBe("2.4 1.8");
    expect(view.container.querySelector(".wrap-net-folds")?.getAttribute("stroke-dasharray")).toBe(
      "1.2 1.2",
    );
    const labels = Array.from(view.container.querySelectorAll(".wrap-net-labels text")).map(
      (node) => node.textContent,
    );
    expect(labels).toEqual(["TOP", "BACK", "FRONT", "LEFT", "RIGHT"]);
    expect(screen.getByRole("button", { name: /Import PNG/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Export base PNG/ })).toBeTruthy();
  });

  it("exports a base image sized for the current enclosure", async () => {
    render(<WrapPanel />);
    fireEvent.click(screen.getByRole("button", { name: /Export base PNG/ }));
    await waitFor(() => {
      expect(mocked.exportWrapTemplate).toHaveBeenCalledTimes(1);
    });
    expect(mocked.exportWrapTemplate.mock.calls[0][0].enclosure).toMatchObject({
      w: 60.5,
      d: 112,
      h: 31,
    });
    await waitFor(() => {
      expect(setStatus).toHaveBeenCalledWith("success", "Wrap base image exported.");
    });
  });

  it("renders the artwork clipped to the net with a dimmed full-image ghost", async () => {
    useAppStore.setState({ project: makeProject(makeArt({ offset_x: 5, offset_y: -3 })) });
    const view = render(<WrapPanel />);
    await waitFor(() => {
      expect(view.container.querySelector(".wrap-net-image")).not.toBeNull();
    });
    expect(view.container.querySelector(".wrap-net-image-ghost")).not.toBeNull();
    expect(view.container.querySelector("[data-wrap-role='editor']")).not.toBeNull();
    expect(view.container.querySelector(".wrap-net-labels")).toBeNull();
    const clipped = view.container.querySelector(".wrap-net-image")?.parentElement;
    expect(clipped?.getAttribute("clip-path")).toMatch(/^url\(#wrap-net-clip-/);
    const image = view.container.querySelector(".wrap-net-image");
    expect(image?.getAttribute("transform")).toContain("translate(66.25 84)");
  });

  it("dims the wall flaps when wrap sides is turned off", () => {
    useAppStore.setState({ project: makeProject(makeArt({ wrap_sides: false })) });
    const view = render(<WrapPanel />);
    expect(view.container.querySelector(".wrap-net-skip")).not.toBeNull();
  });

  it("drags the image across the net and ends the gesture", async () => {
    useAppStore.setState({
      project: makeProject(makeArt({ offset_x: 5, offset_y: -3 })),
    });
    const view = render(<WrapPanel />);
    const svg = view.container.querySelector("[data-wrap-role='editor']") as SVGSVGElement;
    fireEvent.pointerDown(svg, { pointerId: 1, button: 0, clientX: 100, clientY: 100 });
    expect(beginGesture).toHaveBeenCalledTimes(1);
    fireEvent.pointerMove(svg, { pointerId: 1, clientX: 110, clientY: 120 });
    expect(gestureAction).toHaveBeenCalledTimes(1);
    const action = gestureAction.mock.calls[0][0];
    expect(action.type).toBe("updateEnclosureArt");
    expect(action.patch.offset_x).toBeCloseTo(14.4, 1);
    expect(action.patch.offset_y).toBeCloseTo(15.8, 1);
    fireEvent.pointerUp(svg, { pointerId: 1, clientX: 110, clientY: 120 });
    expect(endGesture).toHaveBeenCalledTimes(1);
  });

  it("offers resetting the image when it has been panned or resized", () => {
    useAppStore.setState({
      project: makeProject(makeArt({ offset_x: 5, offset_y: -3, scale: 1.5 })),
    });
    render(<WrapPanel />);
    fireEvent.click(screen.getByRole("button", { name: /Reset image/ }));
    expect(dispatch).toHaveBeenCalledWith({
      type: "updateEnclosureArt",
      patch: { offset_x: 0, offset_y: 0, scale: 1 },
    });
  });

  it("resizes the image with the size slider and the scroll wheel", () => {
    useAppStore.setState({
      project: makeProject(makeArt({ scale: 1.25 })),
    });
    const view = render(<WrapPanel />);
    const slider = screen.getByRole("slider", { name: "Image size" }) as HTMLInputElement;
    expect(slider.value).toBe("125");
    fireEvent.change(slider, { target: { value: "160" } });
    expect(dispatch).toHaveBeenCalledWith({
      type: "updateEnclosureArt",
      patch: { scale: 1.6 },
    });

    const svg = view.container.querySelector("[data-wrap-role='editor']") as SVGSVGElement;
    fireEvent.wheel(svg, { deltaY: -120 });
    expect(applyLatest).toHaveBeenCalledTimes(1);
    const build = applyLatest.mock.calls[0][0] as unknown as (project: Project) => unknown;
    const action = build(makeProject(makeArt({ scale: 1 })));
    expect(action).toEqual({
      type: "updateEnclosureArt",
      patch: { scale: expect.any(Number) },
    });
    expect((action as { patch: { scale: number } }).patch.scale).toBeGreaterThan(1);
  });
});
