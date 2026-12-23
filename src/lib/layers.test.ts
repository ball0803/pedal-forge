import { describe, expect, it } from "vitest";
import {
  ancestorGroupIds,
  countNodeItems,
  effectiveLayerFlags,
  enclosingPartGroup,
  findLayerLocation,
  findGroup,
  groupContainsGroup,
  labelsInDrawOrder,
  layerColor,
  layerRefKey,
  layerUnitRef,
  lockedAncestorGroupId,
  selectionLeafRefs,
  selectionPartIds,
} from "./layers";
import type { Label, LayerNode, Project } from "./types";
import {
  makeLabel as makeLabelFixture,
  makePart,
  makeProject as makeProjectFixture,
} from "@/test/factories";

function makeLabel(id: number, text: string): Label {
  return makeLabelFixture(id, { text, z: 0, color: [0.1, 0.1, 0.1] });
}

const TREE: LayerNode[] = [
  {
    kind: "group",
    group: {
      group_type: "organize",
      id: 10,
      name: "Hardware",
      collapsed: false,
      visible: true,
      locked: true,
      color_tag: 2,
      children: [
        { kind: "part", id: 2 },
        {
          kind: "group",
          group: {
            group_type: "organize",
            id: 11,
            name: "Inner",
            collapsed: false,
            visible: false,
            locked: false,
            color_tag: 0,
            children: [{ kind: "part", id: 1 }],
          },
        },
      ],
    },
  },
  { kind: "label", id: 3 },
  {
    kind: "group",
    group: {
      group_type: "organize",
      id: 12,
      name: "Extra",
      collapsed: true,
      visible: true,
      locked: false,
      color_tag: 0,
      children: [{ kind: "label", id: 4 }],
    },
  },
];

function makeProject(): Project {
  return makeProjectFixture({
    next_id: 5,
    name: "Layers",
    enclosure: { corner: 4.2, color: [0.5, 0.5, 0.5] },
    parts: [makePart(1), makePart(2, { visible: false })],
    labels: [makeLabel(3, "TOP"), makeLabel(4, "BOTTOM")],
    layers: TREE,
  });
}

describe("layer tree helpers", () => {
  it("finds node locations, ancestors and group containment", () => {
    expect(findLayerLocation(TREE, { kind: "part", id: 1 })).toEqual({
      parent: 11,
      index: 0,
    });
    expect(findLayerLocation(TREE, { kind: "label", id: 4 })).toEqual({
      parent: 12,
      index: 0,
    });
    expect(findLayerLocation(TREE, { kind: "part", id: 99 })).toBeNull();
    expect(ancestorGroupIds(TREE, { kind: "part", id: 1 })).toEqual([10, 11]);
    expect(groupContainsGroup(TREE, 10, 11)).toBe(true);
    expect(groupContainsGroup(TREE, 11, 10)).toBe(false);
    expect(findGroup(TREE, 11)?.name).toBe("Inner");
    expect(layerRefKey({ kind: "group", id: 10 })).toBe("group:10");
    expect(countNodeItems(TREE[0])).toBe(2);
  });

  it("resolves canvas clicks to the outermost enclosing part group", () => {
    const tree: LayerNode[] = [
      {
        kind: "group",
        group: {
          group_type: "organize",
          id: 1,
          name: "Root",
          collapsed: false,
          visible: true,
          locked: false,
          color_tag: 0,
          children: [
            { kind: "part", id: 1 },
            {
              kind: "group",
              group: {
                group_type: "part",
                id: 2,
                name: "Unit",
                collapsed: false,
                visible: true,
                locked: false,
                color_tag: 0,
                children: [
                  { kind: "part", id: 2 },
                  {
                    kind: "group",
                    group: {
                      group_type: "organize",
                      id: 3,
                      name: "Nested",
                      collapsed: false,
                      visible: true,
                      locked: false,
                      color_tag: 0,
                      children: [{ kind: "part", id: 3 }],
                    },
                  },
                ],
              },
            },
          ],
        },
      },
    ];
    expect(enclosingPartGroup(tree, { kind: "part", id: 1 })).toBeNull();
    expect(enclosingPartGroup(tree, { kind: "part", id: 2 })?.id).toBe(2);
    expect(enclosingPartGroup(tree, { kind: "part", id: 3 })?.id).toBe(2);
    expect(layerUnitRef(tree, { kind: "part", id: 1 })).toEqual({
      kind: "part",
      id: 1,
    });
    expect(layerUnitRef(tree, { kind: "part", id: 3 })).toEqual({
      kind: "group",
      id: 2,
    });
    expect(layerUnitRef(tree, { kind: "part", id: 3 }, true)).toEqual({
      kind: "part",
      id: 3,
    });
  });

  it("derives effective visibility and lock state through groups", () => {
    const flags = effectiveLayerFlags(makeProject());
    // Part 2 is hidden by its own flag and locked by group 10.
    expect(flags.hiddenParts.has(2)).toBe(true);
    expect(flags.lockedParts.has(2)).toBe(true);
    // Part 1 is hidden by group 11 and locked by ancestor group 10.
    expect(flags.hiddenParts.has(1)).toBe(true);
    expect(flags.lockedParts.has(1)).toBe(true);
    // Label 3 is top-level and free.
    expect(flags.hiddenLabels.has(3)).toBe(false);
    expect(flags.lockedLabels.has(3)).toBe(false);
    expect(lockedAncestorGroupId(TREE, { kind: "part", id: 1 })).toBe(10);
    expect(lockedAncestorGroupId(TREE, { kind: "label", id: 3 })).toBeNull();
  });

  it("orders labels back-to-front from the layer tree", () => {
    const project = makeProject();
    // Tree front-to-back: label 3, then label 4 inside Extra. Draw order is reversed.
    expect(labelsInDrawOrder(project).map((label) => label.id)).toEqual([4, 3]);
    // A label missing from the tree is kept on top.
    project.labels.push(makeLabel(5, "MISSING"));
    expect(labelsInDrawOrder(project).map((label) => label.id)).toEqual([4, 3, 5]);
  });

  it("maps colour tags into the palette", () => {
    expect(layerColor(0)).toBeNull();
    expect(layerColor(1)).toBe("#ef5f63");
    expect(layerColor(8)).toBe("#f07ab5");
    expect(layerColor(9)).toBeNull();
  });

  it("expands selected groups into their descendant leaves", () => {
    const project = makeProject();
    expect(selectionPartIds({ kind: "group", id: 10 }, project)).toEqual([2, 1]);
    expect(selectionLeafRefs(project, { kind: "group", id: 10 })).toEqual([
      { kind: "part", id: 2 },
      { kind: "part", id: 1 },
    ]);
    expect(
      selectionLeafRefs(project, {
        kind: "layers",
        refs: [
          { kind: "group", id: 12 },
          { kind: "label", id: 3 },
        ],
      }),
    ).toEqual([
      { kind: "label", id: 4 },
      { kind: "label", id: 3 },
    ]);
  });
});
