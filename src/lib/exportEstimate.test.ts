import { describe, expect, it } from "vitest";
import { estimateExportSeconds } from "./exportEstimate";
import type { Part, Project, Settings } from "./types";
import {
  makePart as makePartFixture,
  makeProject as makeProjectFixture,
} from "@/test/factories";

function makePart(id: number, overrides: Partial<Part> = {}): Part {
  return makePartFixture(id, { name: `Part ${id}`, size: 17, ...overrides });
}

function makeProject(parts: Part[]): Project {
  return makeProjectFixture({
    next_id: parts.length + 1,
    name: "Test Pedal",
    enclosure: { color: [0.1, 0.1, 0.1] },
    parts,
  });
}

const settings: Settings = {
  blender_path: null,
  export_dir: null,
  render_projection: "orthographic",
  render_yaw: 0,
  render_pitch: 72,
  render_width: 1200,
  render_height: 900,
  render_quality: "standard",
};

describe("estimateExportSeconds", () => {
  it("matches the measured time for a default 3-knob pedal at standard quality", () => {
    const project = makeProject([
      makePart(1),
      makePart(2),
      makePart(3),
      makePart(4, { kind: "Led", size: 8 }),
      makePart(5, { kind: "Toggle", size: 15 }),
      makePart(6, { kind: "Footswitch", size: 28 }),
      makePart(7, { kind: "Jack", size: 0 }),
      makePart(8, { kind: "Jack", size: 0 }),
    ]);
    const seconds = estimateExportSeconds(project, settings);
    // Measured on a desktop GPU: ~270 s without the background plate plus the
    // faceplate-sized background pass when it is included.
    expect(seconds).toBeGreaterThan(260);
    expect(seconds).toBeLessThan(330);
  });

  it("scales with render quality and image size", () => {
    const project = makeProject([makePart(1)]);
    const draft = estimateExportSeconds(project, {
      ...settings,
      render_quality: "draft",
    });
    const standard = estimateExportSeconds(project, settings);
    const high = estimateExportSeconds(project, {
      ...settings,
      render_quality: "high",
    });
    expect(draft).toBeLessThan(standard);
    expect(standard).toBeLessThan(high);

    const small = estimateExportSeconds(project, {
      ...settings,
      render_width: 600,
      render_height: 450,
    });
    const large = estimateExportSeconds(project, {
      ...settings,
      render_width: 2400,
      render_height: 1800,
    });
    expect(small).toBeLessThan(standard);
    expect(large).toBeGreaterThan(standard);
  });

  it("counts filmstrips for knobs and sliders but skips hidden and static parts", () => {
    const visibleKnob = estimateExportSeconds(makeProject([makePart(1)]), settings);
    const hiddenKnob = estimateExportSeconds(
      makeProject([makePart(1, { visible: false })]),
      settings,
    );
    const jack = estimateExportSeconds(
      makeProject([makePart(1, { kind: "Jack", size: 0 })]),
      settings,
    );
    const slider = estimateExportSeconds(
      makeProject([makePart(1, { kind: "Slider", size: 0, component: "slider-60" })]),
      settings,
    );
    expect(hiddenKnob).toBeLessThan(visibleKnob);
    expect(jack).toBeLessThan(visibleKnob);
    expect(slider).toBeGreaterThan(visibleKnob);

    const toggle = estimateExportSeconds(
      makeProject([makePart(1, { kind: "Toggle", size: 15 })]),
      settings,
    );
    expect(toggle).toBeLessThan(visibleKnob);
  });

  it("respects parts hidden by their layer group", () => {
    const props = makeProject([makePart(1), makePart(2)]);
    const grouped: Project = {
      ...props,
      layers: [
        {
          kind: "group",
          group: {
            id: 100,
            group_type: "organize",
            name: "Hidden group",
            visible: false,
            locked: false,
            collapsed: false,
            color_tag: 0,
            children: [{ kind: "part", id: 2 }],
          },
        },
      ],
    };
    expect(estimateExportSeconds(grouped, settings)).toBeLessThan(
      estimateExportSeconds(props, settings),
    );
  });
});
