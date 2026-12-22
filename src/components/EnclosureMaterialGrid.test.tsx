import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ENCLOSURE_MATERIALS, MATERIAL_LABELS } from "@/lib/labels";
import { EnclosureMaterialGrid } from "./EnclosureMaterialGrid";

afterEach(cleanup);

function radioChecked(radio: HTMLElement): boolean {
  return (radio as HTMLInputElement).checked;
}

describe("EnclosureMaterialGrid", () => {
  it("offers every enclosure material as a radio card in the group", () => {
    render(<EnclosureMaterialGrid value="Powder" onChange={() => undefined} />);

    const group = screen.getByRole("radiogroup", { name: "Material" });
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(ENCLOSURE_MATERIALS.length);
    expect(group.closest(".grid-clamp")?.classList.contains("is-collapsed")).toBe(false);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    for (const material of ENCLOSURE_MATERIALS) {
      const radio = within(group).getByRole("radio", { name: MATERIAL_LABELS[material] });
      expect(radioChecked(radio)).toBe(material === "Powder");
    }
  });

  it("shows a rendered material swatch image on each card", () => {
    render(<EnclosureMaterialGrid value="Brushed" onChange={() => undefined} />);

    const group = screen.getByRole("radiogroup", { name: "Material" });
    for (const material of ENCLOSURE_MATERIALS) {
      const radio = within(group).getByRole("radio", { name: MATERIAL_LABELS[material] });
      const card = radio.closest("label") as HTMLElement;
      expect(card).not.toBeNull();
      expect(card.getAttribute("data-material")).toBe(material);
      const image = card.querySelector(".material-card-image") as HTMLImageElement;
      expect(image).not.toBeNull();
      expect(image.getAttribute("src")).toMatch(/^\/materials\/.+\.webp$/);
      expect(image.getAttribute("alt")).toBe("");
    }

    const active = group.querySelector(".material-card.is-active") as HTMLElement;
    expect(active).not.toBeNull();
    expect(within(active).getByRole("radio", { name: MATERIAL_LABELS.Brushed })).toBeTruthy();
  });

  it("puts the readable finish name at the bottom of each card", () => {
    render(<EnclosureMaterialGrid value="Powder" onChange={() => undefined} />);

    const powder = screen
      .getByRole("radio", { name: MATERIAL_LABELS.Powder })
      .closest("label") as HTMLElement;
    expect(within(powder).getByText("Powder coat")).toBeTruthy();
    expect(within(powder).getByText("painted")).toBeTruthy();
    const art = powder.querySelector(".material-card-art") as HTMLElement;
    const text = powder.querySelector(".material-card-text") as HTMLElement;
    expect(art.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const rubber = screen
      .getByRole("radio", { name: MATERIAL_LABELS.Rubber })
      .closest("label") as HTMLElement;
    expect(within(rubber).getByText("Rubber")).toBeTruthy();
    expect(within(rubber).getByText("tolex")).toBeTruthy();
  });

  it("reports selection changes for a picked material", () => {
    const onChange = vi.fn();
    render(<EnclosureMaterialGrid value="Powder" onChange={onChange} />);

    fireEvent.click(screen.getByRole("radio", { name: MATERIAL_LABELS.Gloss }));
    expect(onChange).toHaveBeenLastCalledWith("Gloss");
  });
});
