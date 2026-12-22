import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { FINISH_LABELS, FINISH_ORDER } from "@/lib/labels";
import { HardwareFinishGrid } from "./HardwareFinishGrid";

afterEach(cleanup);

function radioChecked(radio: HTMLElement): boolean {
  return (radio as HTMLInputElement).checked;
}

describe("HardwareFinishGrid", () => {
  it("offers every hardware finish as a radio card in the group", () => {
    render(<HardwareFinishGrid value="Brass" onChange={() => undefined} />);

    const group = screen.getByRole("radiogroup", { name: "Hardware finish" });
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(FINISH_ORDER.length);
    for (const finish of FINISH_ORDER) {
      const radio = within(group).getByRole("radio", { name: FINISH_LABELS[finish] });
      expect(radioChecked(radio)).toBe(finish === "Brass");
    }
  });

  it("renders each finish as a shaded metallic render instead of a flat colour", () => {
    render(<HardwareFinishGrid value="Nickel" onChange={() => undefined} />);

    const group = screen.getByRole("radiogroup", { name: "Hardware finish" });
    for (const finish of FINISH_ORDER) {
      const radio = within(group).getByRole("radio", { name: FINISH_LABELS[finish] });
      const card = radio.closest("label") as HTMLElement;
      expect(card).not.toBeNull();
      const swatch = card.querySelector(".finish-swatch");
      expect(swatch?.getAttribute("data-finish")).toBe(finish);
      // Layered shading, reflections and highlights — not a single flat fill.
      expect(swatch?.querySelectorAll("linearGradient, radialGradient").length).toBeGreaterThanOrEqual(3);
      expect(swatch?.querySelectorAll("circle, ellipse").length).toBeGreaterThanOrEqual(4);
    }

    const active = group.querySelector(".finish-card.is-active") as HTMLElement;
    expect(active).not.toBeNull();
    expect(within(active).getByRole("radio", { name: FINISH_LABELS.Nickel })).toBeTruthy();
  });

  it("puts the readable finish name at the bottom of each card", () => {
    render(<HardwareFinishGrid value="Brass" onChange={() => undefined} />);

    const brass = screen.getByRole("radio", { name: FINISH_LABELS.Brass }).closest("label") as HTMLElement;
    expect(within(brass).getByText("Brass")).toBeTruthy();
    expect(within(brass).getByText("aged gold")).toBeTruthy();
    const art = brass.querySelector(".finish-card-art") as HTMLElement;
    const text = brass.querySelector(".finish-card-text") as HTMLElement;
    expect(art.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const oxide = screen
      .getByRole("radio", { name: FINISH_LABELS.BlackOxide })
      .closest("label") as HTMLElement;
    expect(within(oxide).getByText("Black oxide")).toBeTruthy();
  });

  it("reports selection changes for a picked finish", () => {
    const onChange = vi.fn();
    render(<HardwareFinishGrid value="Brass" onChange={onChange} />);

    fireEvent.click(screen.getByRole("radio", { name: FINISH_LABELS.BlackOxide }));
    expect(onChange).toHaveBeenLastCalledWith("BlackOxide");
  });
});
