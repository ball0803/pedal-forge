import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { PresetInfo } from "@/lib/types";
import { EnclosurePresetGrid } from "./EnclosurePresetGrid";

afterEach(cleanup);

const PRESETS: PresetInfo[] = [
  { name: "1590B · 60.5 × 112 × 31", w: 60.5, d: 112, h: 31, corner: 4.2 },
  { name: "125B · 66 × 121 × 36", w: 66, d: 121, h: 36, corner: 4.6 },
  { name: "1590A · 38.5 × 92.5 × 31", w: 38.5, d: 92.5, h: 31, corner: 3.6 },
  { name: "1590BB · 94 × 119 × 34", w: 94, d: 119, h: 34, corner: 4.4 },
  { name: "1590B landscape · 112 × 60.5 × 31", w: 112, d: 60.5, h: 31, corner: 4.2 },
];

function radioChecked(radio: HTMLElement): boolean {
  return (radio as HTMLInputElement).checked;
}

describe("EnclosurePresetGrid", () => {
  it("offers every enclosure preset as a radio card in the group", () => {
    render(<EnclosurePresetGrid presets={PRESETS} value={PRESETS[0].name} onChange={() => undefined} />);

    const group = screen.getByRole("radiogroup", { name: "Preset" });
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(PRESETS.length);
    for (const preset of PRESETS) {
      const radio = within(group).getByRole("radio", { name: preset.name });
      expect(radioChecked(radio)).toBe(preset.name === PRESETS[0].name);
    }
  });

  it("draws each preset as a blueprint model with its name and dimensions underneath", () => {
    render(<EnclosurePresetGrid presets={PRESETS} value={PRESETS[0].name} onChange={() => undefined} />);

    const group = screen.getByRole("radiogroup", { name: "Preset" });
    for (const preset of PRESETS) {
      const radio = within(group).getByRole("radio", { name: preset.name });
      const card = radio.closest("label") as HTMLElement;
      expect(card).not.toBeNull();
      expect(card.getAttribute("data-preset")).toBe(preset.name);
      const svg = card.querySelector("svg.enclosure-art-svg");
      expect(svg?.getAttribute("viewBox")).toBe("0 0 160 120");
      expect(svg?.querySelector("path")?.getAttribute("d")).toBeTruthy();
      const art = card.querySelector(".enclosure-card-art") as HTMLElement;
      const text = card.querySelector(".enclosure-card-text") as HTMLElement;
      expect(art.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }

    const active = group.querySelector(".enclosure-card.is-active") as HTMLElement;
    expect(active).not.toBeNull();
    expect(within(active).getByText("1590B")).toBeTruthy();
    expect(within(active).getByText("60.5 × 112 × 31 mm")).toBeTruthy();

    const landscape = screen
      .getByRole("radio", { name: "1590B landscape · 112 × 60.5 × 31" })
      .closest("label") as HTMLElement;
    expect(within(landscape).getByText("1590B landscape")).toBeTruthy();
    expect(within(landscape).getByText("112 × 60.5 × 31 mm")).toBeTruthy();
  });

  it("leaves every card unselected for a custom enclosure", () => {
    render(<EnclosurePresetGrid presets={PRESETS} value="Custom" onChange={() => undefined} />);

    const group = screen.getByRole("radiogroup", { name: "Preset" });
    for (const radio of within(group).getAllByRole("radio")) {
      expect(radioChecked(radio)).toBe(false);
    }
    expect(group.querySelector(".enclosure-card.is-active")).toBeNull();
  });

  it("reports selection changes for a picked preset", () => {
    const onChange = vi.fn();
    render(<EnclosurePresetGrid presets={PRESETS} value={PRESETS[0].name} onChange={onChange} />);

    fireEvent.click(screen.getByRole("radio", { name: "1590BB · 94 × 119 × 34" }));
    expect(onChange).toHaveBeenLastCalledWith("1590BB · 94 × 119 × 34");
  });
});
