import { describe, expect, it } from "vitest";
import {
  DEFAULT_ANGLE_STEP_DEG,
  snapLabelMove,
  snapPartMove,
  snapThresholdMm,
  type SnapGuide,
  type SnapOptions,
} from "./snapping";
import { labelSelectionBox } from "./labelTransform";
import { clampPartPosition } from "./partGeometry";
import type { Enclosure, Label, Part, Project } from "./types";
import { DEFAULT_BACKGROUND } from "./background";

const ENCLOSURE: Enclosure = {
  preset: "1590B",
  w: 60.5,
  d: 112,
  h: 31,
  corner: 5,
  material: "Powder",
  color: [0.1, 0.1, 0.1],
  screws: true,
};

function makePart(id: number, overrides: Partial<Part> = {}): Part {
  return {
    id,
    kind: "Knob",
    name: `Part ${id}`,
    x: 0,
    z: 0,
    size: 18,
    style: 0,
    finish: "Brass",
    color: [0.1, 0.1, 0.1],
    aux_color: [0.9, 0.9, 0.9],
    on: false,
    side: 0,
    value: 0.5,
    component: "",
    embed: 0,
    scale: 1,
    pointer_scale: 1,
    cap_top_color: true,
    color_metallic: 0,
    color_roughness: 0.36,
    aux_metallic: 0,
    aux_roughness: 0.4,
    rotation: 0,
    asset_data: "",
    asset_aspect: 1,
    indicator_style: 0,
    dial_scale_style: 0,
    dial_scale_steps: 10,
    dial_scale_labels: true,
    dial_scale_size: 1,
    dial_scale_color: null,
    fader_scale_style: 0,
    fader_scale_steps: 10,
    fader_scale_labels: true,
    fader_scale_size: 1,
    fader_scale_color: null,
    visible: true,
    locked: false,
    color_tag: 0,
    ...overrides,
  };
}

function makeLabel(id: number, overrides: Partial<Label> = {}): Label {
  return {
    id,
    text: "GAIN",
    x: 0,
    z: 0,
    size: 2.4,
    color: [0.95, 0.95, 0.9],
    rotation: 0,
    font: 0,
    visible: true,
    locked: false,
    color_tag: 0,
    ...overrides,
  };
}

function makeProject(parts: Part[], labels: Label[] = []): Project {
  return {
    schema_version: 1,
    next_id: Math.max(parts.length, labels.length) + 1,
    name: "Snap test",
    enclosure: ENCLOSURE,
    background: { ...DEFAULT_BACKGROUND },
    parts,
    labels,
    lights: [],
    layers: [],
  };
}

function opts(overrides: Partial<SnapOptions> = {}): SnapOptions {
  return {
    thresholdMm: 1,
    angleStepDeg: DEFAULT_ANGLE_STEP_DEG,
    ...overrides,
  };
}

function guideKinds(guides: SnapGuide[]): string[] {
  return guides.map((guide) =>
    guide.kind === "align" ? `align-${guide.axis}` : guide.kind,
  );
}

describe("snapPartMove — alignment", () => {
  it("snaps the centre to another part's centre and spans both parts", () => {
    const project = makeProject([makePart(1, { x: -15, z: -20 }), makePart(2)]);
    const result = snapPartMove(project, 2, { x: -14.2, z: 5 }, opts());

    expect(result.x).toBeCloseTo(-15, 6);
    expect(result.z).toBeCloseTo(5, 6);
    expect(result.snappedX).toBe(true);
    expect(result.guides).toHaveLength(1);
    const guide = result.guides[0];
    expect(guide).toMatchObject({ kind: "align", axis: "x", at: -15 });
    if (guide.kind === "align") {
      // Moving knob spans z -4..14, reference spans -29..-11.
      expect(guide.from).toBeCloseTo(-29, 6);
      expect(guide.to).toBeCloseTo(14, 6);
    }
  });

  it("snaps edges as well as centres and reports the aligned line", () => {
    const project = makeProject([
      makePart(1, { x: 0, z: 10 }),
      makePart(2, { x: -17.5, z: -5 }),
    ]);
    const result = snapPartMove(project, 2, { x: -17.5, z: -5 }, opts());

    expect(result.x).toBeCloseTo(-18, 6);
    expect(result.guides[0]).toMatchObject({ kind: "align", axis: "x", at: -9 });
  });

  it("leaves the part alone when the nearest alignment is outside the threshold", () => {
    const project = makeProject([makePart(1, { x: -15, z: -20 }), makePart(2)]);
    const result = snapPartMove(project, 2, { x: -13.5, z: 5 }, opts());

    expect(result.x).toBeCloseTo(-13.5, 6);
    expect(result.z).toBeCloseTo(5, 6);
    expect(result.snappedX).toBe(false);
    expect(result.guides).toHaveLength(0);
  });

  it("snaps x and z independently at the same time", () => {
    const project = makeProject([
      makePart(1, { x: -10, z: -20 }),
      makePart(2),
    ]);
    const result = snapPartMove(project, 2, { x: -9.4, z: -19.5 }, opts());

    expect(result.x).toBeCloseTo(-10, 6);
    expect(result.z).toBeCloseTo(-20, 6);
    expect(guideKinds(result.guides).sort()).toEqual(["align-x", "align-z"]);
  });

  it("aligns with two different parts at once at their guide intersection", () => {
    const project = makeProject([
      makePart(1, { x: -15, z: 0 }),
      makePart(2, { x: 0, z: 20 }),
      makePart(3),
    ]);
    const result = snapPartMove(
      project,
      3,
      { x: -14.2, z: 19.4 },
      opts({ angleStepDeg: 0 }),
    );

    expect(result.x).toBeCloseTo(-15, 6);
    expect(result.z).toBeCloseTo(20, 6);
    expect(result.snappedX).toBe(true);
    expect(result.snappedZ).toBe(true);
    expect(guideKinds(result.guides).sort()).toEqual(["align-x", "align-z"]);
  });

  it("extends a guide across every part sitting on the same line", () => {
    const project = makeProject([
      makePart(1, { x: 0, z: -20 }),
      makePart(2, { x: 0, z: 20 }),
      makePart(3, { x: 0.6, z: 0 }),
    ]);
    const result = snapPartMove(project, 3, { x: 0.6, z: 0 }, opts());

    expect(result.x).toBeCloseTo(0, 6);
    const column = result.guides.find(
      (guide) => guide.kind === "align" && guide.axis === "x",
    );
    expect(column).toBeDefined();
    if (column && column.kind === "align") {
      expect(column.at).toBeCloseTo(0, 6);
      expect(column.from).toBeCloseTo(-29, 6);
      expect(column.to).toBeCloseTo(29, 6);
    }
  });

  it("snaps a part's centre to the enclosure centre line", () => {
    const project = makeProject([
      makePart(1, { x: -20, z: 25 }),
      makePart(2, { x: 0.4, z: -25 }),
    ]);
    const result = snapPartMove(
      project,
      2,
      { x: 0.4, z: -25 },
      opts({ angleStepDeg: 0 }),
    );

    expect(result.x).toBeCloseTo(0, 6);
    expect(result.guides[0]).toMatchObject({ kind: "align", axis: "x", at: 0 });
  });

  it("bypasses every snap when disabled", () => {
    const project = makeProject([makePart(1, { x: -15, z: -20 }), makePart(2)]);
    const result = snapPartMove(
      project,
      2,
      { x: -14.8, z: 5 },
      opts({ enabled: false }),
    );

    expect(result.x).toBeCloseTo(-14.8, 6);
    expect(result.guides).toHaveLength(0);
    expect(result.snappedX).toBe(false);
  });

  it("rejects snap candidates the clamp would move", () => {
    const project = makeProject([
      makePart(1, { x: 15, z: 0 }),
      makePart(2, { x: 11.6, z: 5 }),
    ]);
    const result = snapPartMove(
      project,
      2,
      { x: 11.6, z: 5 },
      opts({
        thresholdMm: 3.5,
        angleStepDeg: 0,
        clampPosition: (x, z) => ({ x: Math.min(x, 12), z }),
      }),
    );

    expect(result.x).toBeCloseTo(11.6, 6);
    expect(result.snappedX).toBe(false);
    expect(result.guides).toHaveLength(0);
  });

  it("snaps a side-mounted jack only along its wall", () => {
    const jack = makePart(2, {
      kind: "Jack",
      side: -1,
      x: -ENCLOSURE.w / 2,
      z: 10.5,
      size: 0,
    });
    const project = makeProject([makePart(1, { x: -15, z: 10 }), jack]);
    const result = snapPartMove(
      project,
      2,
      { x: -ENCLOSURE.w / 2 + 0.2, z: 10.5 },
      opts({
        clampPosition: (x, z) => clampPartPosition(jack, x, z, ENCLOSURE),
      }),
    );

    expect(result.x).toBeCloseTo(-ENCLOSURE.w / 2, 6);
    expect(result.z).toBeCloseTo(10, 6);
    expect(guideKinds(result.guides)).toEqual(["align-z"]);
  });
});

describe("snapPartMove — equal spacing", () => {
  it("centres a part between two neighbours with equal gaps", () => {
    const project = makeProject([
      makePart(1, { x: -25, z: 0 }),
      makePart(2, { x: 15, z: 0 }),
      makePart(3),
    ]);
    const result = snapPartMove(project, 3, { x: -4.5, z: 0 }, opts());

    expect(result.x).toBeCloseTo(-5, 6);
    expect(result.snappedX).toBe(true);
    const spacing = result.guides.filter((guide) => guide.kind === "spacing");
    expect(spacing).toHaveLength(2);
    for (const guide of spacing) {
      expect(guide).toMatchObject({
        kind: "spacing",
        axis: "x",
        gap: 2,
        role: "new",
      });
      if (guide.kind === "spacing") {
        expect(guide.to - guide.from).toBeCloseTo(2, 6);
      }
    }
  });

  it("matches a gap already used by two neighbouring parts", () => {
    const project = makeProject([
      makePart(1, { x: -20, z: 0 }),
      makePart(2, { x: 0, z: 0 }),
      makePart(3),
    ]);
    const result = snapPartMove(project, 3, { x: 19.5, z: 0 }, opts());

    expect(result.x).toBeCloseTo(20, 6);
    const spacing = result.guides.filter((guide) => guide.kind === "spacing");
    expect(spacing).toHaveLength(2);
    expect(spacing[0]).toMatchObject({
      kind: "spacing",
      axis: "x",
      role: "new",
      gap: 2,
      from: 9,
      to: 11,
    });
    expect(spacing[1]).toMatchObject({
      kind: "spacing",
      axis: "x",
      role: "reference",
      gap: 2,
      from: -11,
      to: -9,
    });
  });

  it("equalises vertical gaps in a column", () => {
    const project = makeProject([
      makePart(1, { x: 0, z: -25 }),
      makePart(2, { x: 0, z: 15 }),
      makePart(3, { x: 0.2, z: -5 }),
    ]);
    const result = snapPartMove(
      project,
      3,
      { x: 0.2, z: -5 },
      opts({ angleStepDeg: 0 }),
    );

    expect(result.z).toBeCloseTo(-5, 6);
    expect(result.snappedZ).toBe(true);
    const spacing = result.guides.filter((guide) => guide.kind === "spacing");
    expect(spacing).toHaveLength(2);
    for (const guide of spacing) {
      expect(guide).toMatchObject({ kind: "spacing", axis: "z", gap: 2 });
    }
  });

  it("does not equalise spacing against parts in another row", () => {
    const project = makeProject([
      makePart(1, { x: -25, z: 0 }),
      makePart(2, { x: 15, z: 0 }),
      makePart(3),
    ]);
    const result = snapPartMove(project, 3, { x: -4.5, z: 50 }, opts());

    expect(result.x).toBeCloseTo(-4.5, 6);
    expect(result.z).toBeCloseTo(50, 6);
    expect(result.guides).toHaveLength(0);
  });
});

describe("snapPartMove — angle", () => {
  it("snaps the drag direction onto a 45° ray from another part", () => {
    const project = makeProject([
      makePart(1, { x: 0, z: 0 }),
      makePart(2),
    ]);
    const result = snapPartMove(project, 2, { x: 20, z: 19.2 }, opts());

    // Closest point on the 45° ray through (0, 0).
    const along =
      Math.hypot(20, 19.2) * Math.cos(Math.atan2(19.2, 20) - Math.PI / 4);
    const expected = along * Math.SQRT1_2;
    expect(result.angleSnapped).toBe(true);
    expect(result.x).toBeCloseTo(expected, 6);
    expect(result.z).toBeCloseTo(expected, 6);
    expect(result.guides).toHaveLength(1);
    expect(result.guides[0]).toMatchObject({
      kind: "angle",
      originX: 0,
      originZ: 0,
      angle: 45,
    });
  });

  it("reports negative diagonal rays in (-180, 180]", () => {
    const project = makeProject([
      makePart(1, { x: 0, z: 0 }),
      makePart(2),
    ]);
    // Above-right of the reference: -45° in screen coordinates.
    const result = snapPartMove(project, 2, { x: 20, z: -19.2 }, opts());

    expect(result.angleSnapped).toBe(true);
    expect(result.guides[0]).toMatchObject({ kind: "angle", angle: -45 });
  });

  it("still supports finer angle steps when configured", () => {
    const project = makeProject([makePart(1, { x: 0, z: 0 }), makePart(2)]);
    // 30° ray: (20, 11.4) is close to 30° at any threshold, far from 45°.
    const raw = { x: 20 * Math.cos(Math.PI / 6), z: 20 * Math.sin(Math.PI / 6) + 0.2 };
    const result = snapPartMove(
      project,
      2,
      { x: raw.x, z: raw.z },
      opts({ angleStepDeg: 15 }),
    );
    expect(result.angleSnapped).toBe(true);
    expect(result.guides[0]).toMatchObject({ kind: "angle", angle: 30 });
  });

  it("snaps to the crossing point of rays from two different parts", () => {
    const project = makeProject([
      makePart(1, { x: -20, z: 0 }),
      makePart(2, { x: 20, z: 0 }),
      makePart(3),
    ]);
    const result = snapPartMove(
      project,
      3,
      { x: 0.3, z: 19.7 },
      opts({ angleStepDeg: 45 }),
    );

    expect(result.x).toBeCloseTo(0, 6);
    expect(result.z).toBeCloseTo(20, 6);
    expect(result.angleSnapped).toBe(true);
    expect(result.snappedX).toBe(true);
    expect(result.snappedZ).toBe(true);
    const angles = result.guides.filter((guide) => guide.kind === "angle");
    expect(angles).toHaveLength(2);
  });

  it("snaps to the crossing of an alignment guide and an angle ray", () => {
    const project = makeProject([
      makePart(1, { x: -20, z: 20 }),
      makePart(2, { x: 0, z: 0 }),
      makePart(3),
    ]);
    const result = snapPartMove(project, 3, { x: 19.7, z: 20.2 }, opts());

    expect(result.x).toBeCloseTo(20, 6);
    expect(result.z).toBeCloseTo(20, 6);
    expect(result.angleSnapped).toBe(true);
    expect(guideKinds(result.guides).sort()).toEqual(["align-z", "angle"]);
  });

  it("leaves orthogonal rays to alignment (no duplicate angle guide)", () => {
    const project = makeProject([
      makePart(1, { x: 0, z: 0 }),
      makePart(2),
    ]);
    const result = snapPartMove(project, 2, { x: 20, z: 0.4 }, opts());

    expect(result.angleSnapped).toBe(false);
    expect(result.z).toBeCloseTo(0, 6);
    expect(guideKinds(result.guides)).toEqual(["align-z"]);
  });

  it("does not snap when the ray is outside the capture radius", () => {
    const project = makeProject([
      makePart(1, { x: 0, z: 0 }),
      makePart(2),
    ]);
    // ~2.5 mm away from the 45° ray and clear of every alignment anchor.
    const result = snapPartMove(project, 2, { x: 20, z: 16.5 }, opts());

    expect(result.angleSnapped).toBe(false);
    expect(result.x).toBeCloseTo(20, 6);
    expect(result.z).toBeCloseTo(16.5, 6);
    expect(result.guides).toHaveLength(0);
  });
});

describe("snapLabelMove", () => {
  it("snaps a label centre to a part's centre line", () => {
    const project = makeProject(
      [makePart(1, { x: -15, z: -20 })],
      [makeLabel(1)],
    );
    const result = snapLabelMove(project, 1, { x: -14.2, z: 0 }, opts());

    expect(result.x).toBeCloseTo(-15, 6);
    expect(result.z).toBeCloseTo(0, 6);
    expect(result.snappedX).toBe(true);
    expect(result.guides[0]).toMatchObject({ kind: "align", axis: "x", at: -15 });
  });

  it("snaps a label to another label", () => {
    const project = makeProject(
      [],
      [makeLabel(1, { x: -10, z: 0 }), makeLabel(2)],
    );
    const result = snapLabelMove(project, 2, { x: -9.4, z: 0 }, opts());

    expect(result.x).toBeCloseTo(-10, 6);
    expect(result.snappedX).toBe(true);
    expect(result.guides[0]).toMatchObject({ kind: "align", axis: "x", at: -10 });
  });

  it("snaps a label to the enclosure centre and bypasses when disabled", () => {
    const project = makeProject([], [makeLabel(1, { z: 10 })]);
    const result = snapLabelMove(project, 1, { x: 0.5, z: 10 }, opts());
    expect(result.x).toBeCloseTo(0, 6);
    expect(result.snappedX).toBe(true);

    const bypassed = snapLabelMove(
      project,
      1,
      { x: 0.5, z: 10 },
      opts({ enabled: false }),
    );
    expect(bypassed.x).toBeCloseTo(0.5, 6);
    expect(bypassed.guides).toHaveLength(0);
  });

  it("keeps the label anchor when the selection box is left-aligned", () => {
    const label = makeLabel(1, { text_align: "Left" });
    const box = labelSelectionBox(label);
    const anchorCenter = (box.x0 + box.x1) / 2;
    const project = makeProject([makePart(1, { x: 0, z: 0 })], [label]);
    const result = snapLabelMove(project, 1, { x: 0.6 - anchorCenter, z: 0 }, opts());
    expect(result.snappedX).toBe(true);
    // The snapped box centre lands on the part's centre line x = 0.
    expect(result.x + anchorCenter).toBeCloseTo(0, 6);
  });
});

describe("snapPartMove — axis lock & threshold helper", () => {
  it("holds the locked axis and skips angle snapping", () => {
    const project = makeProject([
      makePart(1, { x: 0, z: 0 }),
      makePart(2, { x: 20, z: 19.2 }),
    ]);
    const result = snapPartMove(project, 2, { x: 20, z: 19.2 }, opts());

    expect(result.angleSnapped).toBe(true);

    const locked = snapPartMove(
      project,
      2,
      { x: 20, z: 19.2 },
      opts({ lockAxis: "z" }),
    );
    expect(locked.x).toBeCloseTo(20, 6);
    expect(locked.z).toBeCloseTo(19.2, 6);
    expect(locked.angleSnapped).toBe(false);
    expect(locked.guides).toHaveLength(0);
  });

  it("converts the screen-pixel radius to millimetres", () => {
    // 800 px frame, 9.68 logical px/mm → 7.5625 screen px/mm → 9 px ≈ 1.19 mm.
    expect(snapThresholdMm(800, 9.68)).toBeCloseTo(9 / 7.5625, 4);
    expect(snapThresholdMm(0, 9.68)).toBe(2.5);
  });
});
