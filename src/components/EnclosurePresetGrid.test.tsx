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
  it("clamps the grid to two mounted rows and reveals the rest with Show more", () => {
    render(<EnclosurePresetGrid presets={PRESETS} value={PRESETS[0].name} onChange={() => undefined} />);

    const group = screen.getByRole("radiogroup", { name: "Preset" });
    expect(within(group).getAllByRole("radio")).toHaveLength(4);
    expect(group.closest(".grid-clamp")?.classList.contains("is-collapsed")).toBe(true);
    expect(within(group).getByRole("radio", { name: PRESETS[0].name })).toBeTruthy();
    expect(within(group).queryByRole("radio", { name: PRESETS[4].name })).toBeNull();

    const more = screen.getByRole("button", { name: "Show more" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);

    expect(group.closest(".grid-clamp")?.classList.contains("is-collapsed")).toBe(false);
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(PRESETS.length);
    for (const preset of PRESETS) {
      const radio = within(group).getByRole("radio", { name: preset.name });
      expect(radioChecked(radio)).toBe(preset.name === PRESETS[0].name);
    }
    expect(screen.getByRole("button", { name: "Show less" }).getAttribute("aria-expanded")).toBe(
      "true",
    );

    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(within(group).getAllByRole("radio")).toHaveLength(4);
  });

  it("keeps an exact two-row grid fully visible without Show more", () => {
    const twoRows = PRESETS.slice(0, 4);
    render(<EnclosurePresetGrid presets={twoRows} value={twoRows[0].name} onChange={() => undefined} />);

    const group = screen.getByRole("radiogroup", { name: "Preset" });
    expect(within(group).getAllByRole("radio")).toHaveLength(twoRows.length);
    expect(group.closest(".grid-clamp")?.classList.contains("is-collapsed")).toBe(false);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("starts expanded when the selected preset is in the hidden rows", () => {
    render(<EnclosurePresetGrid presets={PRESETS} value={PRESETS[4].name} onChange={() => undefined} />);

    const group = screen.getByRole("radiogroup", { name: "Preset" });
    expect(within(group).getAllByRole("radio")).toHaveLength(PRESETS.length);
    expect(radioChecked(within(group).getByRole("radio", { name: PRESETS[4].name }))).toBe(true);
    expect(screen.getByRole("button", { name: "Show less" })).toBeTruthy();
  });

  it("draws each preset as a blueprint model with its name and dimensions underneath", () => {
    render(<EnclosurePresetGrid presets={PRESETS} value={PRESETS[0].name} onChange={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));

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
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));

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
