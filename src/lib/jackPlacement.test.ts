import { describe, expect, it } from "vitest";
import { jackPlacement, projectJackPosition } from "./jackPlacement";
import { clampPartPosition } from "./partGeometry";
import type { Enclosure, Part } from "./types";

const ENCLOSURE: Enclosure = {
  preset: "1590B",
  w: 60.5,
  d: 112,
  h: 31,
  corner: 4.2,
  material: "Powder",
  color: [0.1, 0.1, 0.1],
  screws: true,
};

function jack(overrides: Partial<Part> = {}): Part {
  return {
    id: 1,
    kind: "Jack",
    name: "Input jack",
    x: -30.25,
    z: 12,
    size: 0,
    style: 0,
    finish: "Brass",
    color: [0.8, 0.65, 0.4],
    aux_color: [0.02, 0.02, 0.02],
    on: false,
    side: -1,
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

describe("jack placement", () => {
  it("locks input jacks to the left half of the perimeter", () => {
    expect(projectJackPosition(-1, 25, 0, ENCLOSURE.w, ENCLOSURE.d)).toMatchObject({
      x: -ENCLOSURE.w / 2,
      z: 0,
      wall: "left",
    });
    // Left halves of the top and bottom walls belong to input.
    expect(projectJackPosition(-1, -5, -500, ENCLOSURE.w, ENCLOSURE.d)).toMatchObject({
      x: -5,
      z: -ENCLOSURE.d / 2,
      wall: "top",
    });
    expect(projectJackPosition(-1, -5, 500, ENCLOSURE.w, ENCLOSURE.d)).toMatchObject({
      x: -5,
      z: ENCLOSURE.d / 2,
      wall: "bottom",
    });
    // The half boundary stops input from crossing onto the right half.
    expect(projectJackPosition(-1, 5, -500, ENCLOSURE.w, ENCLOSURE.d)).toMatchObject({
      x: 0,
      z: -ENCLOSURE.d / 2,
      wall: "top",
    });
    // Along the left wall the corner margin clamps z.
    expect(projectJackPosition(-1, -500, 500, ENCLOSURE.w, ENCLOSURE.d)).toMatchObject({
      x: -ENCLOSURE.w / 2,
      z: ENCLOSURE.d / 2 - 20,
      wall: "left",
    });
  });

  it("mirrors the right half for output jacks", () => {
    expect(projectJackPosition(1, 5, 500, ENCLOSURE.w, ENCLOSURE.d)).toMatchObject({
      x: 5,
      z: ENCLOSURE.d / 2,
      wall: "bottom",
    });
    expect(projectJackPosition(1, -25, 0, ENCLOSURE.w, ENCLOSURE.d)).toMatchObject({
      x: ENCLOSURE.w / 2,
      z: 0,
      wall: "right",
    });
    expect(projectJackPosition(1, -5, -500, ENCLOSURE.w, ENCLOSURE.d)).toMatchObject({
      x: 0,
      z: -ENCLOSURE.d / 2,
      wall: "top",
    });
  });

  it("allows any mode on every wall", () => {
    expect(projectJackPosition(0, 500, 10, ENCLOSURE.w, ENCLOSURE.d)).toMatchObject({
      x: ENCLOSURE.w / 2,
      z: 10,
      wall: "right",
    });
    expect(projectJackPosition(0, -500, 10, ENCLOSURE.w, ENCLOSURE.d)).toMatchObject({
      x: -ENCLOSURE.w / 2,
      z: 10,
      wall: "left",
    });
    expect(projectJackPosition(0, 5, -500, ENCLOSURE.w, ENCLOSURE.d)).toMatchObject({
      x: 5,
      z: -ENCLOSURE.d / 2,
      wall: "top",
    });
    expect(projectJackPosition(0, -5, 500, ENCLOSURE.w, ENCLOSURE.d)).toMatchObject({
      x: -5,
      z: ENCLOSURE.d / 2,
      wall: "bottom",
    });
  });

  it("keeps legacy x=0 jacks on their old left/right wall", () => {
    expect(jackPlacement(jack({ x: 0, z: 12, side: -1 }), ENCLOSURE)).toMatchObject({
      x: -ENCLOSURE.w / 2,
      z: 12,
      wall: "left",
    });
    expect(jackPlacement(jack({ x: 0, z: 12, side: 1 }), ENCLOSURE)).toMatchObject({
      x: ENCLOSURE.w / 2,
      z: 12,
      wall: "right",
    });
  });

  it("clamps jack moves through the shared part clamp", () => {
    const part = jack({ x: 0, z: 12, side: -1 });
    expect(clampPartPosition(part, 5, -500, ENCLOSURE)).toEqual({
      x: 0,
      z: -ENCLOSURE.d / 2,
    });
  });
});
