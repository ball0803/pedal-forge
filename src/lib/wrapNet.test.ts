import { describe, expect, it } from "vitest";
import {
  MAX_WRAP_OFFSET,
  MAX_WRAP_SCALE,
  MIN_WRAP_SCALE,
  buildWrapNet,
  clampWrapOffset,
  clampWrapScale,
  netFitDims,
  netImageUV,
  netSize,
  placeWrapImage,
} from "./wrapNet";

describe("buildWrapNet", () => {
  it("unfolds the four walls around the lid in net millimetres", () => {
    const net = buildWrapNet(60, 100, 30);
    expect(netSize(60, 100, 30)).toEqual([120, 160]);
    expect([net.netW, net.netH]).toEqual([120, 160]);
    expect(net.top).toEqual({ x: 30, y: 30, w: 60, h: 100 });
    expect(net.back).toEqual({ x: 30, y: 0, w: 60, h: 30 });
    expect(net.front).toEqual({ x: 30, y: 130, w: 60, h: 30 });
    expect(net.left).toEqual({ x: 0, y: 30, w: 30, h: 100 });
    expect(net.right).toEqual({ x: 90, y: 30, w: 30, h: 100 });
    expect(net.faces.map((f) => f.key)).toEqual(["top", "back", "front", "left", "right"]);
    // Closed origami-cross outline.
    expect(net.outlinePath.startsWith("M 30 0")).toBe(true);
    expect(net.outlinePath.endsWith("Z")).toBe(true);
    expect(net.outlinePath).toContain("L 90 30");
    // Four fold creases around the lid.
    expect(net.foldsPath.split(" M ")).toHaveLength(4);
  });

  it("changes shape with the enclosure preset", () => {
    const small = buildWrapNet(38.5, 92.5, 31);
    const wide = buildWrapNet(112, 60.5, 31);
    expect(small.netW).toBeCloseTo(100.5);
    expect(small.netH).toBeCloseTo(154.5);
    expect(wide.netW).toBeCloseTo(174);
    expect(wide.netH).toBeCloseTo(122.5);
    expect(wide.netW).toBeGreaterThan(wide.netH);
    expect(small.netW).toBeLessThan(small.netH);
  });
});

describe("netFitDims", () => {
  it("covers, contains and stretches a square image over the net rectangle", () => {
    const cover = netFitDims(120, 160, 100, 100, "Cover", 0);
    expect(cover.showW).toBeCloseTo(160);
    expect(cover.showH).toBeCloseTo(160);
    const contain = netFitDims(120, 160, 100, 100, "Contain", 0);
    expect(contain.showW).toBeCloseTo(120);
    expect(contain.showH).toBeCloseTo(120);
    const stretch = netFitDims(120, 160, 100, 100, "Stretch", 0);
    expect(stretch).toEqual({ showW: 120, showH: 160 });
  });

  it("swaps width and height for a quarter turn", () => {
    const cover = netFitDims(120, 160, 100, 100, "Cover", 90);
    expect(cover.showH).toBeCloseTo(160);
    expect(cover.showW).toBeCloseTo(160);
    const stretch = netFitDims(120, 160, 100, 100, "Stretch", 90);
    expect(stretch).toEqual({ showW: 160, showH: 120 });
  });
});

describe("placeWrapImage", () => {
  it("centres the image over the net and pans it in millimetres", () => {
    const base = placeWrapImage({ netW: 120, netH: 160 }, { width: 100, height: 100 }, "Stretch", 0, 0, 0);
    expect(base.cx).toBe(60);
    expect(base.cy).toBe(80);
    expect(base.transform).toBe("translate(60 80) rotate(0) translate(-60 -80)");
    const panned = placeWrapImage({ netW: 120, netH: 160 }, { width: 100, height: 100 }, "Stretch", 0, 12, -7);
    expect(panned.cx).toBe(72);
    expect(panned.cy).toBe(73);
    expect(panned.transform).toContain("translate(72 73)");
    const turned = placeWrapImage({ netW: 120, netH: 160 }, { width: 100, height: 100 }, "Stretch", 90, 0, 0);
    expect(turned.transform).toContain("rotate(90)");
  });

  it("resizes the image around its centre", () => {
    const base = placeWrapImage({ netW: 120, netH: 160 }, { width: 100, height: 100 }, "Cover", 0, 0, 0, 1);
    const bigger = placeWrapImage({ netW: 120, netH: 160 }, { width: 100, height: 100 }, "Cover", 0, 0, 0, 2);
    expect(bigger.showW).toBeCloseTo(base.showW * 2);
    expect(bigger.showH).toBeCloseTo(base.showH * 2);
    expect(bigger.cx).toBe(base.cx);
    expect(bigger.cy).toBe(base.cy);
    expect(bigger.transform).toContain("translate(-160 -160)");
  });
});

describe("netImageUV", () => {
  const params = [60, 100, 30, 100, 100] as const;

  it("maps the net centre to the image centre", () => {
    const uv = netImageUV(60, 80, ...params, "Cover", 0, 0, 0);
    expect(uv[0]).toBeCloseTo(0.5);
    expect(uv[1]).toBeCloseTo(0.5);
  });

  it("pans the sampled content opposite to the image offset", () => {
    const uv = netImageUV(60, 80, ...params, "Stretch", 0, 12, 0);
    expect(uv[0]).toBeCloseTo(0.5 - 12 / 120);
    expect(uv[1]).toBeCloseTo(0.5);
  });

  it("rotates a quarter turn clockwise", () => {
    const uv = netImageUV(70, 80, ...params, "Stretch", 90, 0, 0);
    expect(uv[0]).toBeCloseTo(0.5);
    expect(uv[1]).toBeCloseTo(0.5 - 10 / 120);
  });

  it("resizes the span sampled from the image", () => {
    const uv = netImageUV(70, 80, ...params, "Stretch", 0, 0, 0, 2);
    expect(uv[0]).toBeCloseTo(0.5 + 10 / 240);
    expect(uv[1]).toBeCloseTo(0.5);
  });
});

describe("clampWrapOffset", () => {
  it("clamps to the core's accepted range and rejects non-finite values", () => {
    expect(clampWrapOffset(9999)).toBe(MAX_WRAP_OFFSET);
    expect(clampWrapOffset(-9999)).toBe(-MAX_WRAP_OFFSET);
    expect(clampWrapOffset(12.5)).toBe(12.5);
    expect(clampWrapOffset(Number.NaN)).toBe(0);
  });

  it("clamps image resize factors", () => {
    expect(clampWrapScale(999)).toBe(MAX_WRAP_SCALE);
    expect(clampWrapScale(0.0001)).toBe(MIN_WRAP_SCALE);
    expect(clampWrapScale(1.5)).toBe(1.5);
    expect(clampWrapScale(Number.NaN)).toBe(1);
  });
});
