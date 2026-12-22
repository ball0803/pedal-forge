import type { CSSProperties } from "react";
import { customFontFamily } from "./customFonts";
import { FONT_FAMILIES, FONT_WEIGHTS } from "./labels";
import type { TextAlign, TextTransform } from "./types";

export type LabelStyleInput = {
  font: number;
  font_file?: string | null;
  font_weight?: number;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  letter_spacing?: number;
  line_height?: number;
  text_align?: TextAlign;
  text_transform?: TextTransform;
};

export function applyLabelTextTransform(text: string, transform?: TextTransform): string {
  switch (transform) {
    case "Uppercase":
      return text.toUpperCase();
    case "Lowercase":
      return text.toLowerCase();
    case "Capitalize":
      return text.replace(/(^|[\s\-_/])([a-z])/g, (_, gap: string, letter: string) =>
        gap + letter.toUpperCase(),
      );
    case "None":
    case undefined:
      return text;
  }
}

export function labelFontFamily(
  label: Pick<LabelStyleInput, "font" | "font_file">,
): string {
  if (label.font_file) {
    const fallback = FONT_FAMILIES[label.font] ?? "sans-serif";
    return `"${customFontFamily(label.font_file)}", ${fallback}`;
  }
  return FONT_FAMILIES[label.font] ?? FONT_FAMILIES[0];
}

export function labelFontWeight(
  label: Pick<LabelStyleInput, "font" | "font_weight">,
): number {
  const weight = label.font_weight ?? 0;
  return weight > 0 ? weight : FONT_WEIGHTS[label.font] ?? 400;
}

export function labelTextAlign(label: Pick<LabelStyleInput, "text_align">): TextAlign {
  return label.text_align ?? "Center";
}

export function labelTextDecoration(
  label: Pick<LabelStyleInput, "underline" | "strikethrough">,
): string {
  const lines: string[] = [];
  if (label.underline) {
    lines.push("underline");
  }
  if (label.strikethrough) {
    lines.push("line-through");
  }
  return lines.length > 0 ? lines.join(" ") : "none";
}

const CSS_TEXT_TRANSFORM: Record<TextTransform, NonNullable<CSSProperties["textTransform"]>> = {
  None: "none",
  Uppercase: "uppercase",
  Lowercase: "lowercase",
  Capitalize: "capitalize",
};

export function labelTypographyStyle(label: LabelStyleInput): CSSProperties {
  const align = labelTextAlign(label);
  return {
    fontFamily: labelFontFamily(label),
    fontWeight: labelFontWeight(label),
    fontStyle: label.italic ? "italic" : "normal",
    textDecorationLine: labelTextDecoration(label),
    letterSpacing: `${label.letter_spacing ?? 0}em`,
    lineHeight: label.line_height ?? 1.2,
    textAlign: align.toLowerCase() as CSSProperties["textAlign"],
    textTransform: CSS_TEXT_TRANSFORM[label.text_transform ?? "None"],
    whiteSpace: "pre",
  };
}
