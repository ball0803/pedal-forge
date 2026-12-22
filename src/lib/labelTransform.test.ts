import { describe, expect, it } from "vitest";
import {
  assetOverlayTransform,
  labelOverlayTransform,
  labelResizePatch,
  labelSelectionTopCorners,
} from "./labelTransform";
import type { CameraMeta, Label } from "./types";

function matrixArgs(transform: string): number[] {
  const match = transform.match(/matrix3d\(([^)]+)\)/);
  expect(match, `expected matrix3d in ${transform}`).toBeTruthy();
  return match![1].split(",").map((value) => Number(value.trim()));
}

const topOrtho: CameraMeta = {
  origin: [0, 100, 0],
  right: [1, 0, 0],
  up: [0, 0, -1],
  fwd: [0, -1, 0],
  tan_w: 0.5,
  tan_h: 0.5,
  orthographic: true,
  ortho_half_w: 512,
  ortho_half_h: 375,
};

const angledPerspective: CameraMeta = {
  origin: [0, 100, 60],
  right: [1, 0, 0],
  up: [0, 0.6, -0.8],
  fwd: [0, -0.8, -0.6],
  tan_w: 0.36586,
  tan_h: 0.26795,
  orthographic: false,
};

const baseLabel: Pick<Label, "text" | "size" | "font" | "rotation"> = {
  text: "GAIN",
  size: 2.4,
  font: 0,
  rotation: 0,
};

describe("labelOverlayTransform", () => {
  it("matches CSS rotate in a straight-down orthographic view", () => {
    const transform = labelOverlayTransform(
      { u: 0.5, v: 0.5, rotation: 90 },
      topOrtho,
      { h: 31 },
      1024,
      750,
    );
    expect(transform).toBe(
      "translate(-50%, -50%) matrix3d(0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)",
    );
  });

  it("foreshortens and applies perspective terms on the angled top face", () => {
    const transform = labelOverlayTransform(
      { u: 0.5, v: 0.5, rotation: 0 },
      angledPerspective,
      { h: 31 },
      1024,
      750,
    );
    const args = matrixArgs(transform);
    expect(args).toHaveLength(16);
    // Local text-down (world z) is foreshortened by the camera angle.
    expect(args[5]).toBeCloseTo(0.8, 3);
    // Perspective w term from the top-face normal depth component.
    expect(Math.abs(args[7])).toBeGreaterThan(1e-4);
    expect(args[3]).toBe(0);
  });

  it("falls back to the flat rotated transform without a camera", () => {
    expect(
      labelOverlayTransform({ u: 0.5, v: 0.5, rotation: 12 }, null, { h: 31 }, 1024, 750),
    ).toBe("translate(-50%, -50%) rotate(12deg)");
  });
});

describe("assetOverlayTransform", () => {
  it("lays an asset on the perspective top face like a label", () => {
    const transform = assetOverlayTransform(
      { u: 0.5, v: 0.5, rotation: 0 },
      angledPerspective,
      { h: 31 },
      1024,
      750,
    );
    const args = matrixArgs(transform);
    expect(args).toHaveLength(16);
    expect(args[5]).toBeCloseTo(0.8, 3);
    expect(Math.abs(args[7])).toBeGreaterThan(1e-4);
  });

  it("matches CSS rotate in a straight-down orthographic view", () => {
    const transform = assetOverlayTransform(
      { u: 0.5, v: 0.5, rotation: 90 },
      topOrtho,
      { h: 31 },
      1024,
      750,
    );
    expect(transform).toBe(
      "translate(-50%, -50%) matrix3d(0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)",
    );
  });
});

describe("label selection geometry", () => {
  it("builds an oriented rectangle around the text", () => {
    const corners = labelSelectionTopCorners(baseLabel, 4, -6);
    expect(corners).toHaveLength(4);
    expect(corners[0].x).toBeLessThan(corners[1].x);
    expect(corners[0].z).toBeLessThan(corners[2].z);
    expect((corners[0].x + corners[1].x) / 2).toBeCloseTo(4, 6);
  });

  it("clamps resize patches to the core label size range", () => {
    expect(labelResizePatch({ size: 2.4 }, 100).size).toBe(8);
    expect(labelResizePatch({ size: 2.4 }, 0.001).size).toBe(0.8);
    expect(labelResizePatch({ size: 2.4 }, 1.5).size).toBeCloseTo(3.6, 6);
  });
});
