import { describe, expect, it } from "vitest";
import { customFontFamily } from "./customFonts";
import {
  applyLabelTextTransform,
  labelFontFamily,
  labelFontWeight,
  labelTextAlign,
  labelTextDecoration,
  labelTypographyStyle,
} from "./labelStyle";

describe("applyLabelTextTransform", () => {
  it("applies case transforms and leaves None untouched", () => {
    expect(applyLabelTextTransform("Gain Drive", "None")).toBe("Gain Drive");
    expect(applyLabelTextTransform("Gain Drive", undefined)).toBe("Gain Drive");
    expect(applyLabelTextTransform("Gain Drive", "Uppercase")).toBe("GAIN DRIVE");
    expect(applyLabelTextTransform("Gain Drive", "Lowercase")).toBe("gain drive");
    expect(applyLabelTextTransform("gain drive", "Capitalize")).toBe("Gain Drive");
    expect(applyLabelTextTransform("fuzz-face/low_end", "Capitalize")).toBe(
      "Fuzz-Face/Low_End",
    );
  });
});

describe("label typography helpers", () => {
  it("resolves built-in and custom font families", () => {
    expect(labelFontFamily({ font: 0 })).toBe('"Barlow Condensed", sans-serif');
    expect(labelFontFamily({ font: 2 })).toBe('"Montserrat", sans-serif');
    expect(labelFontFamily({ font: 2, font_file: "my font.ttf" })).toBe(
      `"${customFontFamily("my font.ttf")}", "Montserrat", sans-serif`,
    );
    expect(customFontFamily("my font.ttf")).toBe("pf-font-my-font-ttf");
  });

  it("uses the built-in natural weight unless an explicit weight is set", () => {
    expect(labelFontWeight({ font: 0 })).toBe(600);
    expect(labelFontWeight({ font: 1 })).toBe(400);
    expect(labelFontWeight({ font: 2 })).toBe(400);
    expect(labelFontWeight({ font: 0, font_weight: 0 })).toBe(600);
    expect(labelFontWeight({ font: 0, font_weight: 700 })).toBe(700);
    expect(labelFontWeight({ font: 99 })).toBe(400);
  });

  it("resolves alignment and decoration defaults", () => {
    expect(labelTextAlign({})).toBe("Center");
    expect(labelTextAlign({ text_align: "Left" })).toBe("Left");
    expect(labelTextDecoration({})).toBe("none");
    expect(labelTextDecoration({ underline: true })).toBe("underline");
    expect(labelTextDecoration({ strikethrough: true })).toBe("line-through");
    expect(labelTextDecoration({ underline: true, strikethrough: true })).toBe(
      "underline line-through",
    );
  });

  it("builds the CSS typography style", () => {
    const style = labelTypographyStyle({
      font: 0,
      font_file: null,
      font_weight: 700,
      italic: true,
      underline: true,
      strikethrough: false,
      letter_spacing: 0.1,
      line_height: 1.5,
      text_align: "Right",
      text_transform: "Uppercase",
    });
    expect(style).toEqual({
      fontFamily: '"Barlow Condensed", sans-serif',
      fontWeight: 700,
      fontStyle: "italic",
      textDecorationLine: "underline",
      letterSpacing: "0.1em",
      lineHeight: 1.5,
      textAlign: "right",
      textTransform: "uppercase",
      whiteSpace: "pre",
    });
  });

  it("applies defaults when typography options are omitted", () => {
    const style = labelTypographyStyle({ font: 2 });
    expect(style).toMatchObject({
      fontFamily: '"Montserrat", sans-serif',
      fontWeight: 400,
      fontStyle: "normal",
      textDecorationLine: "none",
      letterSpacing: "0em",
      lineHeight: 1.2,
      textAlign: "center",
      textTransform: "none",
      whiteSpace: "pre",
    });
  });
});
