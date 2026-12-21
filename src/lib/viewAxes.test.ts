import { describe, expect, it } from "vitest";
import {
  AXIS_DIRECTIONS,
  AXIS_VIEWS,
  axisDirForOrbit,
  orbitBasis,
  projectAxes,
} from "@/lib/viewAxes";

describe("axis views", () => {
  it("maps Z+ to the exact top view and the other ends to their standard views", () => {
    expect(AXIS_VIEWS["+z"]).toEqual({ yaw: 0, pitch: 90 });
    expect(AXIS_VIEWS["-z"]).toEqual({ yaw: 0, pitch: -90 });
    expect(AXIS_VIEWS["+x"]).toEqual({ yaw: 90, pitch: 0 });
    expect(AXIS_VIEWS["-x"]).toEqual({ yaw: -90, pitch: 0 });
    expect(AXIS_VIEWS["+y"]).toEqual({ yaw: 180, pitch: 0 });
    expect(AXIS_VIEWS["-y"]).toEqual({ yaw: 0, pitch: 0 });
    expect(AXIS_DIRECTIONS).toHaveLength(6);
  });

  it("recognizes the snapped orbit and ignores free orbits", () => {
    for (const dir of AXIS_DIRECTIONS) {
      const view = AXIS_VIEWS[dir];
      expect(axisDirForOrbit(view.yaw, view.pitch)).toBe(dir);
    }
    expect(axisDirForOrbit(12, 72)).toBeNull();
    expect(axisDirForOrbit(90, 20)).toBeNull();
  });
});

describe("orbit basis", () => {
  it("stays orthonormal at the top and bottom poles", () => {
    for (const pitch of [90, -90, 0, 72]) {
      for (const yaw of [0, 90, 180, -90]) {
        const { right, up, fwd } = orbitBasis(yaw, pitch);
        const dot = (a: readonly number[], b: readonly number[]): number =>
          a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        for (const vector of [right, up, fwd]) {
          expect(dot(vector, vector)).toBeCloseTo(1, 6);
        }
        expect(dot(right, up)).toBeCloseTo(0, 6);
        expect(dot(right, fwd)).toBeCloseTo(0, 6);
        expect(dot(up, fwd)).toBeCloseTo(0, 6);
      }
    }
  });

  it("orients the top view with X right and the back axis up", () => {
    const { right, up, fwd } = orbitBasis(0, 90);
    expect(right[0]).toBeCloseTo(1, 6);
    expect(right[1]).toBeCloseTo(0, 6);
    expect(right[2]).toBeCloseTo(0, 6);
    expect(up[0]).toBeCloseTo(0, 6);
    expect(up[1]).toBeCloseTo(0, 6);
    expect(up[2]).toBeCloseTo(-1, 6);
    expect(fwd[1]).toBeCloseTo(-1, 6);
  });
});

describe("projected gizmo axes", () => {
  it("returns all six ends sorted far to near", () => {
    const axes = projectAxes(0, 72);
    expect(axes).toHaveLength(6);
    expect(new Set(axes.map((axis) => axis.dir)).size).toBe(6);
    for (let index = 1; index < axes.length; index += 1) {
      expect(axes[index - 1].depth).toBeGreaterThanOrEqual(axes[index].depth);
    }
  });

  it("puts X+ to the right and collapses Z to the centre in the top view", () => {
    const axes = projectAxes(0, 90);
    const xPlus = axes.find((axis) => axis.dir === "+x");
    const zPlus = axes.find((axis) => axis.dir === "+z");
    const yPlus = axes.find((axis) => axis.dir === "+y");
    expect(xPlus?.x).toBeCloseTo(1, 6);
    expect(xPlus?.y).toBeCloseTo(0, 6);
    expect(zPlus?.x).toBeCloseTo(0, 6);
    expect(zPlus?.y).toBeCloseTo(0, 6);
    expect(yPlus?.x).toBeCloseTo(0, 6);
    expect(yPlus?.y).toBeCloseTo(-1, 6);
  });
});
