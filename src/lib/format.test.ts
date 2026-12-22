import { describe, expect, it } from "vitest";
import {
  clamp,
  formatAccelerator,
  formatBytes,
  formatElapsed,
  formatEstimate,
  formatEnclosureDims,
  formatLabelSummary,
  formatNumber,
  hexToRgb,
  shortPresetName,
  joinPath,
  partCenterMm,
  partOverlay,
  rgbCss,
  rgbToHex,
  splitFilePath,
  toErrorMessage,
  topPpm,
  DEFAULT_ORBIT,
  ORBIT_PITCH_MAX,
  ORBIT_PITCH_MIN,
  clampOrbit,
  normalizeYaw,
} from "@/lib/format";
import type { Rgb } from "@/lib/types";

describe("clamp", () => {
  it("keeps values inside the inclusive range", () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
    expect(clamp(0.5, 0.5, 2.5)).toBe(0.5);
  });
});

describe("colour helpers", () => {
  it("converts sRGB channels to lowercase hex", () => {
    expect(rgbToHex([1, 0, 0])).toBe("#ff0000");
    expect(rgbToHex([0, 1, 0])).toBe("#00ff00");
    expect(rgbToHex([0, 0, 1])).toBe("#0000ff");
    expect(rgbToHex([0.5, 0.5, 0.5])).toBe("#808080");
    expect(rgbToHex([227 / 255, 166 / 255, 64 / 255])).toBe("#e3a640");
  });

  it("clamps out-of-range channels before formatting", () => {
    expect(rgbToHex([-1, 2, 0])).toBe("#00ff00");
    expect(rgbToHex([2, -1, -1])).toBe("#ff0000");
  });

  it("parses hex strings back to sRGB channels", () => {
    const rgb = hexToRgb("#e3a640");
    expect(rgb).not.toBeNull();
    expect(rgb?.[0]).toBeCloseTo(227 / 255, 6);
    expect(rgb?.[1]).toBeCloseTo(166 / 255, 6);
    expect(rgb?.[2]).toBeCloseTo(64 / 255, 6);
  });

  it("round-trips every channel value through hex", () => {
    const samples: Rgb[] = [
      [0, 0, 0],
      [1, 1, 1],
      [0.12, 0.34, 0.56],
      [0.9, 0.2, 0.45],
      [0.05, 0.06, 0.08],
    ];
    for (const sample of samples) {
      const hex = rgbToHex(sample);
      const parsed = hexToRgb(hex);
      expect(parsed).not.toBeNull();
      expect(rgbToHex(parsed as Rgb)).toBe(hex);
    }
  });

  it("accepts short forms, missing hashes and casing", () => {
    expect(hexToRgb("#abc")).toEqual([0xaa / 255, 0xbb / 255, 0xcc / 255]);
    expect(rgbToHex(hexToRgb("E3A640") as Rgb)).toBe("#e3a640");
    expect(rgbToHex(hexToRgb("  #E3A640  ") as Rgb)).toBe("#e3a640");
  });

  it("rejects malformed hex strings", () => {
    expect(hexToRgb("")).toBeNull();
    expect(hexToRgb("#12")).toBeNull();
    expect(hexToRgb("#12345")).toBeNull();
    expect(hexToRgb("#12345g")).toBeNull();
    expect(hexToRgb("brass")).toBeNull();
  });

  it("formats CSS rgb() strings from 0..1 channels", () => {
    expect(rgbCss([1, 0, 0])).toBe("rgb(255, 0, 0)");
    expect(rgbCss([0.5, 0.5, 0.5])).toBe("rgb(128, 128, 128)");
    expect(rgbCss([-1, 2, 0.25])).toBe("rgb(0, 255, 64)");
  });
});

describe("formatBytes", () => {
  it("formats binary sizes compactly", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(-10)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024)).toBe("1 KB");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(10 * 1024)).toBe("10 KB");
    expect(formatBytes(150 * 1024)).toBe("150 KB");
    expect(formatBytes(1024 * 1024)).toBe("1 MB");
    expect(formatBytes(2.5 * 1024 * 1024)).toBe("2.5 MB");
    expect(formatBytes(3 * 1024 ** 3)).toBe("3 GB");
  });
});

describe("formatNumber", () => {
  it("trims trailing zeros and respects the decimal budget", () => {
    expect(formatNumber(112, 1)).toBe("112");
    expect(formatNumber(60.5, 1)).toBe("60.5");
    expect(formatNumber(60.54, 1)).toBe("60.5");
    expect(formatNumber(2.25, 1)).toBe("2.3");
    expect(formatNumber(12.345, 2)).toBe("12.35");
    expect(formatNumber(100, 0)).toBe("100");
    expect(formatNumber(-0.04, 1)).toBe("0");
    expect(formatNumber(0, 1)).toBe("0");
    expect(formatNumber(Number.NaN, 2)).toBe("0");
  });
});

describe("accelerators and durations", () => {
  it("joins shortcut tokens", () => {
    expect(formatAccelerator(["Ctrl", "Shift", "Z"])).toBe("Ctrl+Shift+Z");
    expect(formatAccelerator(["Del"])).toBe("Del");
  });

  it("formats elapsed seconds as mm:ss", () => {
    expect(formatElapsed(0)).toBe("00:00");
    expect(formatElapsed(9.9)).toBe("00:09");
    expect(formatElapsed(65)).toBe("01:05");
    expect(formatElapsed(3599)).toBe("59:59");
    expect(formatElapsed(3600)).toBe("60:00");
    expect(formatElapsed(-5)).toBe("00:00");
    expect(formatElapsed(Number.NaN)).toBe("00:00");
  });

  it("formats approximate export durations", () => {
    expect(formatEstimate(0)).toBe("~5 s");
    expect(formatEstimate(37)).toBe("~35 s");
    expect(formatEstimate(59)).toBe("~1 min");
    expect(formatEstimate(274)).toBe("~4 min 30 s");
    expect(formatEstimate(3600)).toBe("~1 h");
    expect(formatEstimate(4380)).toBe("~1 h 13 min");
    expect(formatEstimate(Number.NaN)).toBe("~5 s");
  });
});

describe("paths", () => {
  it("joins directories without doubling separators", () => {
    expect(joinPath("/home/u/exports", "screamer")).toBe("/home/u/exports/screamer");
    expect(joinPath("/home/u/exports/", "screamer")).toBe("/home/u/exports/screamer");
    expect(joinPath("/", "screamer")).toBe("/screamer");
    expect(joinPath("", "screamer")).toBe("screamer");
    expect(joinPath("C:\\Users\\u\\exports", "screamer")).toBe("C:\\Users\\u\\exports\\screamer");
    expect(joinPath("C:\\Users\\u\\exports\\", "screamer")).toBe("C:\\Users\\u\\exports\\screamer");
  });

  it("splits bundle-relative file paths", () => {
    expect(splitFilePath("pedal.json")).toEqual({ dir: "", base: "pedal.json" });
    expect(splitFilePath("sprites/knob-01.png")).toEqual({
      dir: "sprites",
      base: "knob-01.png",
    });
    expect(splitFilePath("./sprites/led/on.png")).toEqual({
      dir: "sprites/led",
      base: "on.png",
    });
    expect(splitFilePath("sprites\\toggle.png")).toEqual({
      dir: "sprites",
      base: "toggle.png",
    });
  });
});

describe("toErrorMessage", () => {
  it("normalises the shapes errors arrive in", () => {
    expect(toErrorMessage(new Error("boom"))).toBe("boom");
    expect(toErrorMessage("plain text")).toBe("plain text");
    expect(toErrorMessage({ message: "object message" })).toBe("object message");
    expect(toErrorMessage(42)).toBe("42");
    expect(toErrorMessage(null)).toBe("null");
  });
});

const enclosure = { w: 60.5, d: 112 };

describe("top-view geometry", () => {
  it("computes the core's default pixels-per-millimetre", () => {
    // Limited by the depth: (750 - 84) / (112 + 36) = 4.5.
    expect(topPpm({ w: 60.5, d: 112 })).toBeCloseTo(4.5, 6);
    // Wide enclosure is limited by the width instead.
    expect(topPpm({ w: 200, d: 35 })).toBeCloseTo((1024 - 90) / 236, 6);
    // A degenerate size never yields a non-positive scale.
    expect(topPpm({ w: 0, d: 0 })).toBeGreaterThan(0);
  });

  it("places a knob at its centre with radius size × 0.55", () => {
    const ppm = 4;
    const overlay = partOverlay(
      { kind: "Knob", x: 10, z: -20, size: 20, side: 0 },
      enclosure,
      ppm,
    );
    expect(overlay.u).toBeCloseTo(0.5 + (10 * 4) / 1024, 9);
    expect(overlay.v).toBeCloseTo(0.5 + (-20 * 4) / 750, 9);
    expect(overlay.r_rel).toBeCloseTo((20 * 0.55 * 4) / 1024, 9);
  });

  it("uses the component diameter for component knob selection rings", () => {
    const ppm = 4;
    const mrk = partOverlay(
      {
        kind: "Knob",
        x: 0,
        z: 0,
        size: 18,
        side: 0,
        component: "nkk-mrk112-a",
        scale: 1.5,
      },
      enclosure,
      ppm,
    );
    expect(mrk.r_rel).toBeCloseTo(((19.0 * 1.5 * 0.5) * ppm) / 1024, 9);

    const grayhill = partOverlay(
      {
        kind: "Knob",
        x: 0,
        z: 0,
        size: 18,
        side: 0,
        component: "grayhill-947705-017",
        scale: 1,
      },
      enclosure,
      ppm,
    );
    expect(grayhill.r_rel).toBeCloseTo(((9.4 * 0.5) * ppm) / 1024, 9);
  });

  it("uses fixed radii for footswitch and toggle, and a clamped LED radius", () => {
    const ppm = 5;
    const footswitch = partOverlay(
      { kind: "Footswitch", x: 0, z: 0, size: 0, side: 0 },
      enclosure,
      ppm,
    );
    expect(footswitch.u).toBe(0.5);
    expect(footswitch.v).toBe(0.5);
    expect(footswitch.r_rel).toBeCloseTo((15 * ppm) / 1024, 9);

    const toggle = partOverlay({ kind: "Toggle", x: 0, z: 0, size: 0, side: 0 }, enclosure, ppm);
    expect(toggle.r_rel).toBeCloseTo((9 * ppm) / 1024, 9);

    const smallLed = partOverlay({ kind: "Led", x: 0, z: 0, size: 4, side: 0 }, enclosure, ppm);
    expect(smallLed.r_rel).toBeCloseTo((8 * 0.6 * ppm) / 1024, 9);

    const largeLed = partOverlay({ kind: "Led", x: 0, z: 0, size: 12, side: 0 }, enclosure, ppm);
    expect(largeLed.r_rel).toBeCloseTo((12 * 0.6 * ppm) / 1024, 9);
  });

  it("puts jacks on the left or right enclosure side with a 9 mm radius", () => {
    const ppm = 4;
    const input = partOverlay({ kind: "Jack", x: 999, z: 20, size: 0, side: -1 }, enclosure, ppm);
    expect(input.u).toBeCloseTo(0.5 - (enclosure.w / 2) * ppm / 1024, 9);
    expect(input.v).toBeCloseTo(0.5 + (20 * ppm) / 750, 9);
    expect(input.r_rel).toBeCloseTo((9 * ppm) / 1024, 9);

    const output = partOverlay({ kind: "Jack", x: 999, z: -20, size: 0, side: 1 }, enclosure, ppm);
    expect(output.u).toBeCloseTo(0.5 + (enclosure.w / 2) * ppm / 1024, 9);
    expect(output.v).toBeCloseTo(0.5 + (-20 * ppm) / 750, 9);

    expect(partCenterMm({ kind: "Jack", x: 0, z: 5, side: -1 }, { w: 60, d: 112 })).toEqual({
      x: -30,
      z: 5,
    });
    expect(partCenterMm({ kind: "Jack", x: 0, z: 5, side: 1 }, { w: 60, d: 112 })).toEqual({
      x: 30,
      z: 5,
    });
    expect(
      partCenterMm({ kind: "Jack", x: -10, z: -56, side: -1 }, { w: 60, d: 112 }),
    ).toEqual({ x: -10, z: -56 });
    expect(
      partCenterMm({ kind: "Jack", x: 10, z: 56, side: 1 }, { w: 60, d: 112 }),
    ).toEqual({ x: 10, z: 56 });
    expect(partCenterMm({ kind: "Knob", x: 7, z: -3, side: 1 }, { w: 60, d: 112 })).toEqual({
      x: 7,
      z: -3,
    });
  });

  it("scales linearly with pixels per millimetre", () => {
    const part = { kind: "Knob" as const, x: 12, z: 14, size: 18, side: 0 };
    const atFour = partOverlay(part, enclosure, 4);
    const atEight = partOverlay(part, enclosure, 8);
    expect(atEight.u - 0.5).toBeCloseTo((atFour.u - 0.5) * 2, 9);
    expect(atEight.v - 0.5).toBeCloseTo((atFour.v - 0.5) * 2, 9);
    expect(atEight.r_rel).toBeCloseTo(atFour.r_rel * 2, 9);

    const zero = partOverlay(part, enclosure, 0);
    expect(zero.u).toBe(0.5);
    expect(zero.v).toBe(0.5);
    expect(zero.r_rel).toBe(0);
  });
});

describe("display summaries", () => {
  it("formats enclosure dimensions", () => {
    expect(formatEnclosureDims({ w: 60.5, d: 112, h: 31 })).toBe("60.5 × 112 × 31 mm");
  });

  it("formats label position and size", () => {
    expect(formatLabelSummary({ x: 4, z: -6.5, size: 2.2 })).toBe("x 4 · z -6.5 · 2.2 mm");
  });
  it("shortens an enclosure preset to its name", () => {
    expect(shortPresetName("1590B · 60.5 × 112 × 31")).toBe("1590B");
    expect(shortPresetName("1590B landscape · 112 × 60.5 × 31")).toBe("1590B landscape");
    expect(shortPresetName("Custom")).toBe("Custom");
  });
});
describe("3D preview orbit", () => {
  it("wraps yaw into (-180, 180]", () => {
    expect(normalizeYaw(190)).toBe(-170);
    expect(normalizeYaw(-190)).toBe(170);
    expect(normalizeYaw(180)).toBe(180);
    expect(normalizeYaw(-180)).toBe(180);
    expect(normalizeYaw(720 + 45)).toBe(45);
    expect(normalizeYaw(Number.NaN)).toBe(DEFAULT_ORBIT.yaw);
  });
  it("clamps pitch to the camera limits and falls back when non-finite", () => {
    expect(ORBIT_PITCH_MIN).toBe(-90);
    expect(ORBIT_PITCH_MAX).toBe(90);
    expect(clampOrbit(10, -120)).toEqual({ yaw: 10, pitch: ORBIT_PITCH_MIN });
    expect(clampOrbit(10, -50)).toEqual({ yaw: 10, pitch: -50 });
    expect(clampOrbit(10, 200)).toEqual({ yaw: 10, pitch: ORBIT_PITCH_MAX });
    expect(clampOrbit(10, 90)).toEqual({ yaw: 10, pitch: 90 });
    expect(clampOrbit(370, Number.POSITIVE_INFINITY)).toEqual({
      yaw: 10,
      pitch: DEFAULT_ORBIT.pitch,
    });
  });
});
