import { describe, expect, it } from "vitest";
import type { PresetInfo } from "./types";
import { buildEnclosureArt } from "./enclosureArt";

const PRESETS: PresetInfo[] = [
  { name: "1590B · 60.5 × 112 × 31", w: 60.5, d: 112, h: 31, corner: 4.2 },
  { name: "125B · 66 × 121 × 36", w: 66, d: 121, h: 36, corner: 4.6 },
  { name: "1590A · 38.5 × 92.5 × 31", w: 38.5, d: 92.5, h: 31, corner: 3.6 },
  { name: "1590BB · 94 × 119 × 34", w: 94, d: 119, h: 34, corner: 4.4 },
  { name: "1590B landscape · 112 × 60.5 × 31", w: 112, d: 60.5, h: 31, corner: 4.2 },
];

function size(art: { bounds: { minX: number; minY: number; maxX: number; maxY: number } }) {
  return {
    width: art.bounds.maxX - art.bounds.minX,
    height: art.bounds.maxY - art.bounds.minY,
  };
}

describe("buildEnclosureArt", () => {
  it("draws every preset inside the shared 160×120 viewBox", () => {
    const art = buildEnclosureArt(PRESETS);
    for (const preset of PRESETS) {
      const entry = art[preset.name];
      expect(entry).toBeDefined();
      expect(entry.path.length).toBeGreaterThan(0);
      expect(entry.bounds.minX).toBeGreaterThanOrEqual(0);
      expect(entry.bounds.minY).toBeGreaterThanOrEqual(0);
      expect(entry.bounds.maxX).toBeLessThanOrEqual(160);
      expect(entry.bounds.maxY).toBeLessThanOrEqual(120);
    }
  });

  it("draws presets at true scale relative to each other", () => {
    const art = buildEnclosureArt(PRESETS);
    const b = size(art["1590B · 60.5 × 112 × 31"]);
    const a = size(art["1590A · 38.5 × 92.5 × 31"]);
    const bb = size(art["1590BB · 94 × 119 × 34"]);
    const landscape = size(art["1590B landscape · 112 × 60.5 × 31"]);

    // The 1590BB is the widest Hammond box and the 1590A the narrowest.
    expect(bb.width).toBeGreaterThan(b.width);
    expect(b.width).toBeGreaterThan(a.width);
    // Scale is shared rather than each card being stretched to fill its frame.
    expect(bb.width / a.width).toBeGreaterThan(1.5);
    expect(bb.height / a.height).toBeGreaterThan(1.2);
    // The landscape 1590B reads wide and shallow, unlike the portrait 1590B.
    expect(landscape.width).toBeGreaterThan(landscape.height * 1.4);
    expect(b.height).toBeGreaterThan(b.width * 0.65);
  });

  it("centres every preset in the card", () => {
    const art = buildEnclosureArt(PRESETS);
    for (const preset of PRESETS) {
      const { bounds } = art[preset.name];
      expect((bounds.minX + bounds.maxX) / 2).toBeCloseTo(80, 0);
      expect((bounds.minY + bounds.maxY) / 2).toBeCloseTo(60, 0);
    }
  });

  it("returns no art for an empty preset list", () => {
    expect(buildEnclosureArt([])).toEqual({});
  });
});
