import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { GridRuler, pickGridSpacing } from "./GridRuler";

describe("GridRuler", () => {
  it("picks readable minor and major steps for the top-face scale", () => {
    expect(pickGridSpacing(4.5)).toEqual({ minor: 2, major: 10, factor: 5 });
    expect(pickGridSpacing(9.7)).toEqual({ minor: 1, major: 5, factor: 5 });
    expect(pickGridSpacing(0.5)).toEqual({ minor: 20, major: 100, factor: 5 });
  });

  it("draws millimetre grid lines and rulers on the preview border axes", () => {
    const { container } = render(
      <svg>
        <GridRuler
          enclosure={{ w: 60.5, d: 112 }}
          project={(x, z) => ({ x: 512 + x * 4.5, y: 375 + z * 4.5 })}
          scale={4.5}
          frameScale={{ x: 4.5, y: 4.5 }}
          width={1024}
          height={750}
        />
      </svg>,
    );
    const group = container.querySelector("[data-grid-ruler]");
    expect(group).not.toBeNull();
    expect(group?.getAttribute("data-grid-minor")).toBe("2");
    expect(group?.getAttribute("data-grid-major")).toBe("10");

    expect(group?.querySelectorAll(".grid-ruler-line").length).toBeGreaterThan(50);
    expect(group?.querySelectorAll(".grid-ruler-line.is-major").length).toBeGreaterThan(10);
    expect(container.querySelector('[data-grid-ruler-edge="x"]')).not.toBeNull();
    expect(container.querySelector('[data-grid-ruler-edge="y"]')).not.toBeNull();

    // The X ruler spans the whole top border, centred on the enclosure origin.
    const topLabels = Array.from(
      container.querySelectorAll('[data-grid-ruler-edge="x"] .grid-ruler-label'),
    ).map((node) => node.textContent);
    expect(topLabels).toContain("-100");
    expect(topLabels).toContain("0");
    expect(topLabels).toContain("110");

    const leftLabels = Array.from(
      container.querySelectorAll('[data-grid-ruler-edge="y"] .grid-ruler-label'),
    ).map((node) => node.textContent);
    expect(leftLabels).toContain("-70");
    expect(leftLabels).toContain("0");
    expect(leftLabels).toContain("80");
  });

  it("renders nothing when the enclosure has no top face", () => {
    const { container } = render(
      <svg>
        <GridRuler
          enclosure={{ w: 0, d: 112 }}
          project={(x, z) => ({ x: 512 + x, y: 375 + z })}
          scale={4}
          frameScale={{ x: 4, y: 4 }}
          width={1024}
          height={750}
        />
      </svg>,
    );
    expect(container.querySelector("[data-grid-ruler]")).toBeNull();
  });
});
