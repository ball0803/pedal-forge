import { describe, expect, it } from "vitest";
import {
  GRADIENT_PRESETS,
  clearStoredRecentColors,
  gradientCss,
  gradientMatchesPreset,
  hsvToRgb,
  huePoint,
  hueTriangle,
  makeDefaultGradient,
  mixHex,
  normalizeHue,
  pointToHue,
  pushRecentColor,
  readRecentColors,
  rgbToHsv,
  sampleGradient,
  sampleHueTriangle,
  sortGradientStops,
  svToTrianglePoint,
  writeRecentColors,
} from "@/lib/color";

function expectRgb(actual: readonly number[], expected: readonly number[], digits = 5): void {
  actual.forEach((channel, index) => {
    expect(channel).toBeCloseTo(expected[index], digits);
  });
}

describe("hsvToRgb / rgbToHsv", () => {
  it("converts primary and secondary hues", () => {
    expectRgb(hsvToRgb(0, 1, 1), [1, 0, 0]);
    expectRgb(hsvToRgb(60, 1, 1), [1, 1, 0]);
    expectRgb(hsvToRgb(120, 1, 1), [0, 1, 0]);
    expectRgb(hsvToRgb(180, 1, 1), [0, 1, 1]);
    expectRgb(hsvToRgb(240, 1, 1), [0, 0, 1]);
    expectRgb(hsvToRgb(300, 1, 1), [1, 0, 1]);
  });

  it("handles greys, black and wrapping hues", () => {
    expectRgb(hsvToRgb(210, 0, 0.5), [0.5, 0.5, 0.5]);
    expectRgb(hsvToRgb(210, 1, 0), [0, 0, 0]);
    expectRgb(hsvToRgb(360, 1, 1), [1, 0, 0]);
    expectRgb(hsvToRgb(-120, 1, 1), [0, 0, 1]);
  });

  it("round-trips arbitrary colours", () => {
    const samples: [number, number, number][] = [
      [0.8, 0.2, 0.4],
      [0.1, 0.7, 0.3],
      [0.25, 0.5, 0.95],
      [0.5, 0.5, 0.5],
    ];
    for (const rgb of samples) {
      const hsv = rgbToHsv(rgb);
      expectRgb(hsvToRgb(hsv.h, hsv.s, hsv.v), rgb);
    }
  });

  it("normalises hue angles", () => {
    expect(normalizeHue(370)).toBeCloseTo(10);
    expect(normalizeHue(-10)).toBeCloseTo(350);
    expect(normalizeHue(Number.NaN)).toBe(0);
  });
});

describe("hue wheel and triangle geometry", () => {
  it("maps hue points around the wheel, clockwise from the top", () => {
    const cx = 120;
    const cy = 120;
    const r = 100;
    const top = huePoint(0, cx, cy, r);
    expect(top.x).toBeCloseTo(cx);
    expect(top.y).toBeCloseTo(cy - r);
    const right = huePoint(90, cx, cy, r);
    expect(right.x).toBeCloseTo(cx + r);
    expect(right.y).toBeCloseTo(cy);
    for (const hue of [0, 37, 90, 180, 271, 359]) {
      expect(pointToHue(huePoint(hue, cx, cy, r), cx, cy)).toBeCloseTo(hue, 3);
    }
  });

  it("points the apex at the hue with white and black on opposite corners", () => {
    const triangle = hueTriangle(120, 120, 80, 90);
    expect(triangle.apex.x).toBeCloseTo(200);
    expect(triangle.apex.y).toBeCloseTo(120);
    // Apex right: white sits upper-left and black lower-left, as in the reference.
    expect(triangle.white.x).toBeLessThan(120);
    expect(triangle.white.y).toBeLessThan(120);
    expect(triangle.black.x).toBeLessThan(120);
    expect(triangle.black.y).toBeGreaterThan(120);

    const top = hueTriangle(120, 120, 80, 0);
    expect(top.apex.x).toBeCloseTo(120);
    expect(top.apex.y).toBeCloseTo(40);
  });

  it("round-trips saturation/value through triangle points", () => {
    for (const hue of [0, 75, 180, 300]) {
      const triangle = hueTriangle(120, 120, 86, hue);
      for (const [s, v] of [
        [1, 1],
        [0, 1],
        [0, 0],
        [0.25, 0.8],
        [0.65, 0.45],
      ]) {
        const point = svToTrianglePoint(triangle, s, v);
        const sample = sampleHueTriangle(triangle, point);
        expect(sample.inside).toBe(true);
        expect(sample.s).toBeCloseTo(s, 5);
        expect(sample.v).toBeCloseTo(v, 5);
        expect(sample.point.x).toBeCloseTo(point.x, 5);
        expect(sample.point.y).toBeCloseTo(point.y, 5);
      }
    }
  });

  it("samples the centroid and clamps points outside the triangle", () => {
    const triangle = hueTriangle(120, 120, 86, 0);
    const centroid = sampleHueTriangle(triangle, { x: 120, y: 120 });
    expect(centroid.inside).toBe(true);
    expect(centroid.s).toBeCloseTo(0.5);
    expect(centroid.v).toBeCloseTo(2 / 3);

    const outside = sampleHueTriangle(triangle, { x: -500, y: 120 });
    expect(outside.inside).toBe(false);
    expect(outside.s).toBeGreaterThanOrEqual(0);
    expect(outside.s).toBeLessThanOrEqual(1);
    expect(outside.v).toBeGreaterThanOrEqual(0);
    expect(outside.v).toBeLessThanOrEqual(1);
    expect(outside.point).not.toEqual({ x: -500, y: 120 });
  });
});

describe("gradient helpers", () => {
  it("sorts stops by position while keeping their ids", () => {
    const sorted = sortGradientStops([
      { id: "c", position: 100, color: "#000000" },
      { id: "a", position: 0, color: "#000000" },
      { id: "b", position: 50, color: "#000000" },
    ]);
    expect(sorted.map((stop) => stop.id)).toEqual(["a", "b", "c"]);
  });

  it("mixes colours and samples within the endpoints", () => {
    expect(mixHex("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mixHex("#ff0000", "#0000ff", 0)).toBe("#ff0000");
    expect(mixHex("#ff0000", "#0000ff", 1)).toBe("#0000ff");

    const stops = [
      { position: 0, color: "#000000" },
      { position: 100, color: "#ffffff" },
    ];
    expect(sampleGradient(stops, 0)).toBe("#000000");
    expect(sampleGradient(stops, 100)).toBe("#ffffff");
    expect(sampleGradient(stops, 50)).toBe("#808080");
    expect(sampleGradient(stops, -20)).toBe("#000000");
    expect(sampleGradient(stops, 140)).toBe("#ffffff");
  });

  it("builds a starter gradient anchored on the current colour", () => {
    const stops = makeDefaultGradient("#b9ac96");
    expect(stops).toHaveLength(2);
    expect(stops[0]).toEqual({ position: 0, color: "#b9ac96" });
    expect(stops[1].position).toBe(100);
    expect(stops[1].color).not.toBe("#b9ac96");

    const dark = makeDefaultGradient("#102030");
    expect(dark[0].color).toBe("#102030");
    expect(dark[1].color).not.toBe(dark[0].color);
  });

  it("renders vertical linear and radial gradients", () => {
    const stops = [
      { position: 100, color: "#0000FF" },
      { position: 0, color: "#FF0000" },
    ];
    expect(gradientCss(stops, "linear")).toBe(
      "linear-gradient(180deg, #ff0000 0%, #0000ff 100%)",
    );
    expect(gradientCss(stops, "linear", 90)).toBe(
      "linear-gradient(90deg, #ff0000 0%, #0000ff 100%)",
    );
    expect(gradientCss(stops, "linear", -90)).toBe(
      "linear-gradient(270deg, #ff0000 0%, #0000ff 100%)",
    );
    expect(gradientCss(stops, "radial", 45)).toBe(
      "radial-gradient(ellipse at 50% 50%, #ff0000 0%, #0000ff 100%)",
    );
    expect(gradientCss([], "linear")).toBe("none");
  });

  it("matches presets by colours and stop positions", () => {
    const preset = GRADIENT_PRESETS[0];
    expect(GRADIENT_PRESETS).toHaveLength(5);
    expect(gradientMatchesPreset(preset.stops, preset)).toBe(true);
    expect(gradientMatchesPreset([...preset.stops].reverse(), preset)).toBe(true);
    expect(
      gradientMatchesPreset(
        preset.stops.map((stop) => ({ ...stop, color: "#123456" })),
        preset,
      ),
    ).toBe(false);
    expect(gradientMatchesPreset(preset.stops.slice(0, 2), preset)).toBe(false);
  });
});

describe("recent colours", () => {
  it("moves repeated colours to the front and caps the list", () => {
    let list: string[] = [];
    for (let index = 0; index < 10; index += 1) {
      list = pushRecentColor(list, `#${index.toString(16).repeat(6)}`);
    }
    expect(list).toHaveLength(8);
    expect(list[0]).toBe("#999999");
    expect(list[7]).toBe("#222222");
    expect(pushRecentColor(list, "#999999")[0]).toBe("#999999");
    expect(pushRecentColor(["#fff"], "#ffffff")).toEqual(["#ffffff"]);
    expect(pushRecentColor(["#abc"], "not-a-colour")).toEqual(["#abc"]);
  });

  it("persists, validates and clears history through storage", () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
      removeItem: (key: string) => {
        data.delete(key);
      },
      clear: () => data.clear(),
      key: () => null,
      length: 0,
    } as Storage;

    clearStoredRecentColors(storage);
    writeRecentColors(["#FF0000", "nope", "#00ff00", "#ff0000"], storage);
    expect(readRecentColors(storage)).toEqual(["#ff0000", "#00ff00"]);

    storage.setItem("pedal-forge.recent-colours", "{broken");
    expect(readRecentColors(storage)).toEqual([]);

    clearStoredRecentColors(storage);
    expect(readRecentColors(storage)).toEqual([]);
  });
});
