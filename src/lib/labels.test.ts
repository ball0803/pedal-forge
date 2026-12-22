import { describe, expect, it } from "vitest";
import { indicatorStyleOptions } from "@/lib/labels";

describe("indicatorStyleOptions", () => {
  it("offers only the triangle indicator for the Grayhill knob", () => {
    expect(indicatorStyleOptions("grayhill-947705-017")).toEqual([
      { value: 0, label: "None" },
      { value: 3, label: "Triangle" },
    ]);
  });

  it("keeps every indicator style for other components", () => {
    expect(indicatorStyleOptions("nkk-mrk112-a").map((o) => o.value)).toEqual([
      0, 1, 2, 3,
    ]);
  });
});
