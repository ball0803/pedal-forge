import { describe, expect, it } from "vitest";
import { hexToRgb } from "./format";
import {
  LED_COLOR_CUSTOM,
  LED_COLOR_PRESETS,
  ledColorPreset,
  matchLedColorPreset,
} from "./ledColors";

describe("ledColors", () => {
  it("pairs the built-in default red LED with its dark off colour", () => {
    const red = ledColorPreset("red");
    expect(red?.color).toEqual(hexToRgb("#ff3b2f"));
    expect(red?.offColor).toEqual(hexToRgb("#4a0b08"));
  });

  it("defines unique ids and in-range sRGB channels", () => {
    const ids = new Set<string>();
    for (const preset of LED_COLOR_PRESETS) {
      expect(preset.id).not.toBe("");
      expect(preset.label).not.toBe("");
      expect(ids.has(preset.id)).toBe(false);
      ids.add(preset.id);
      for (const channel of [...preset.color, ...preset.offColor]) {
        expect(channel).toBeGreaterThanOrEqual(0);
        expect(channel).toBeLessThanOrEqual(1);
      }
    }
  });

  it("matches preset colours within tolerance and reports custom otherwise", () => {
    const blue = ledColorPreset("blue");
    expect(blue).toBeDefined();
    expect(matchLedColorPreset(blue!.color)).toBe("blue");
    expect(
      matchLedColorPreset([blue!.color[0] + 0.01, blue!.color[1], blue!.color[2]]),
    ).toBe("blue");
    expect(matchLedColorPreset([0.5, 0.5, 0.5])).toBe(LED_COLOR_CUSTOM);
  });
});
