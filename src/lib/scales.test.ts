import { describe, expect, it } from "vitest";
import {
  MAX_DIAL_SCALE_STYLE,
  MAX_FADER_SCALE_STYLE,
  dialScaleGeometry,
  faderScaleGeometry,
} from "./scales";
import type { Part } from "./types";
import { makeKnob as makeKnobFixture } from "@/test/factories";

function makeKnob(overrides: Partial<Part> = {}): Part {
  return makeKnobFixture(1, { name: "Gain", ...overrides });
}

const makeSlider = (overrides: Partial<Part> = {}): Part =>
  makeKnob({
    kind: "Slider",
    name: "Fader",
    size: 0,
    component: "slidepot-60mm-alps",
    fader_scale_style: 2,
    ...overrides,
  });

describe("dialScaleGeometry", () => {
  it("returns nothing for style 0 and produces marks for every style", () => {
    expect(dialScaleGeometry(makeKnob({ dial_scale_style: 0 }))).toEqual({
      lines: [],
      circles: [],
      labels: [],
    });
    for (let style = 1; style <= MAX_DIAL_SCALE_STYLE; style += 1) {
      const geom = dialScaleGeometry(makeKnob({ dial_scale_style: style }));
      expect(geom.lines.length + geom.circles.length).toBeGreaterThan(0);
      expect(geom.labels.length).toBeGreaterThan(0);
    }
  });

  it("respects step counts and the label switch", () => {
    const geom = dialScaleGeometry(
      makeKnob({ dial_scale_style: 1, dial_scale_steps: 4, dial_scale_labels: true }),
    );
    expect(geom.lines).toHaveLength(5);
    expect(geom.labels.map((label) => label.text)).toEqual(["MIN", "MAX"]);

    const unlabeled = dialScaleGeometry(
      makeKnob({ dial_scale_style: 1, dial_scale_steps: 4, dial_scale_labels: false }),
    );
    expect(unlabeled.labels).toHaveLength(0);

    const numbered = dialScaleGeometry(
      makeKnob({ dial_scale_style: 2, dial_scale_steps: 4, dial_scale_labels: true }),
    );
    expect(numbered.labels.map((label) => label.text)).toEqual(["0", "1", "2", "3", "4"]);
    expect(numbered.circles).toHaveLength(1);
  });

  it("clamps out-of-range steps and size to the inspector limits", () => {
    const small = dialScaleGeometry(
      makeKnob({ dial_scale_style: 1, dial_scale_steps: 1, dial_scale_size: 0.1 }),
    );
    expect(small.lines).toHaveLength(3);

    const large = dialScaleGeometry(
      makeKnob({ dial_scale_style: 1, dial_scale_steps: 100, dial_scale_size: 9 }),
    );
    expect(large.lines).toHaveLength(21);
  });
});

describe("faderScaleGeometry", () => {
  it("returns nothing for style 0 and builds ticks/labels for every style", () => {
    expect(faderScaleGeometry(makeSlider({ fader_scale_style: 0 }))).toEqual({
      lines: [],
      circles: [],
      labels: [],
    });
    for (let style = 1; style <= MAX_FADER_SCALE_STYLE; style += 1) {
      const geom = faderScaleGeometry(makeSlider({ fader_scale_style: style }));
      expect(geom.lines.length).toBeGreaterThan(0);
      expect(geom.labels.length).toBeGreaterThan(0);
    }
  });

  it("builds single-sided and dual-sided tick layouts with numeric labels", () => {
    const right = faderScaleGeometry(
      makeSlider({ fader_scale_style: 1, fader_scale_steps: 4, fader_scale_labels: true }),
    );
    expect(right.labels.map((label) => label.text)).toEqual(["0", "1", "2", "3", "4"]);
    expect(right.labels.every((label) => label.x > 0 && label.align === "left")).toBe(true);
    expect(right.lines.every((line) => line.x1 > 0 && line.x2 > 0)).toBe(true);

    const dual = faderScaleGeometry(
      makeSlider({ fader_scale_style: 3, fader_scale_steps: 4, fader_scale_labels: true }),
    );
    expect(dual.labels).toHaveLength(10);
    expect(dual.labels.some((label) => label.x < 0 && label.align === "right")).toBe(true);
    expect(dual.lines.some((line) => line.x1 < 0 && line.x2 < 0)).toBe(true);

    const unlabeled = faderScaleGeometry(
      makeSlider({ fader_scale_style: 2, fader_scale_steps: 4, fader_scale_labels: false }),
    );
    expect(unlabeled.labels).toHaveLength(0);
  });

  it("adds detent marks and ruler rails for their styles", () => {
    const detent = faderScaleGeometry(makeSlider({ fader_scale_style: 4 }));
    const ruler = faderScaleGeometry(makeSlider({ fader_scale_style: 5 }));
    // Detent band lines span both sides of the track.
    expect(
      detent.lines.some((line) => line.x1 < 0 && line.x2 > 0 && line.y1 === line.y2),
    ).toBe(true);
    // Ruler rails are vertical lines at the inner tick edges.
    expect(
      ruler.lines.some((line) => line.x1 === line.x2 && line.y1 < 0 && line.y2 > 0),
    ).toBe(true);
  });
});
