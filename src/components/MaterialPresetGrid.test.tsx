import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MATERIAL_CUSTOM, MATERIAL_PRESETS } from "@/lib/materials";
import { MaterialPresetGrid } from "./MaterialPresetGrid";

afterEach(cleanup);

describe("MaterialPresetGrid", () => {
  it("offers the first presets and reveals the rest with Show more", () => {
    render(<MaterialPresetGrid label="Body colour" value="brass" onChange={() => undefined} />);

    const group = screen.getByRole("radiogroup", { name: "Body colour preset" });
    expect(within(group).getAllByRole("radio")).toHaveLength(6);
    expect(group.closest(".grid-clamp")?.classList.contains("is-collapsed")).toBe(true);
    const brass = within(group).getByRole("radio", { name: "Brass" }) as HTMLInputElement;
    expect(brass.checked).toBe(true);
    expect(within(group).queryByRole("radio", { name: "Anodized red" })).toBeNull();

    const more = screen.getByRole("button", { name: "Show more" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    expect(group.closest(".grid-clamp")?.classList.contains("is-collapsed")).toBe(false);
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(MATERIAL_PRESETS.length);
    for (const preset of MATERIAL_PRESETS) {
      const radio = within(group).getByRole("radio", { name: preset.label }) as HTMLInputElement;
      expect(radio.checked).toBe(preset.id === "brass");
    }
    expect(screen.getByRole("button", { name: "Show less" }).getAttribute("aria-expanded")).toBe(
      "true",
    );

    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(within(group).getAllByRole("radio")).toHaveLength(6);
    expect(screen.getByRole("button", { name: "Show more" })).toBeTruthy();
  });

  it("opens the full grid when the active preset is in the hidden rows", () => {
    render(
      <MaterialPresetGrid label="Body colour" value="anodized-red" onChange={() => undefined} />,
    );

    const group = screen.getByRole("radiogroup", { name: "Body colour preset" });
    expect(within(group).getAllByRole("radio")).toHaveLength(MATERIAL_PRESETS.length);
    const active = within(group).getByRole("radio", { name: "Anodized red" }) as HTMLInputElement;
    expect(active.checked).toBe(true);
    expect(screen.getByRole("button", { name: "Show less" })).toBeTruthy();
  });

  it("renders each preset as a photoreal rendered swatch image with its name underneath", () => {
    render(<MaterialPresetGrid label="Body colour" value="chrome" onChange={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));

    const group = screen.getByRole("radiogroup", { name: "Body colour preset" });
    for (const preset of MATERIAL_PRESETS) {
      const radio = within(group).getByRole("radio", { name: preset.label });
      const card = radio.closest("label") as HTMLElement;
      expect(card).not.toBeNull();
      const swatch = card.querySelector(".preset-swatch") as HTMLImageElement;
      expect(swatch).not.toBeNull();
      expect(swatch.tagName).toBe("IMG");
      expect(swatch.getAttribute("data-preset")).toBe(preset.id);
      expect(swatch.getAttribute("src")).toBe(`/presets/${preset.id}.webp`);
      expect(swatch.getAttribute("alt")).toBe("");
      const art = card.querySelector(".preset-card-art") as HTMLElement;
      const text = card.querySelector(".preset-card-text") as HTMLElement;
      expect(within(text).getByText(preset.label)).toBeTruthy();
      expect(art.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }

    const active = group.querySelector(".preset-card.is-active") as HTMLElement;
    expect(active).not.toBeNull();
    expect(within(active).getByRole("radio", { name: "Chrome" })).toBeTruthy();
  });

  it("leaves every card unselected for a custom surface", () => {
    render(
      <MaterialPresetGrid label="Body colour" value={MATERIAL_CUSTOM} onChange={() => undefined} />,
    );

    const group = screen.getByRole("radiogroup", { name: "Body colour preset" });
    for (const radio of within(group).getAllByRole("radio")) {
      expect((radio as HTMLInputElement).checked).toBe(false);
    }
    expect(group.querySelector(".preset-card.is-active")).toBeNull();
  });

  it("reports selection changes for a picked preset", () => {
    const onChange = vi.fn();
    render(
      <MaterialPresetGrid label="Pointer colour" value={MATERIAL_CUSTOM} onChange={onChange} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    const group = screen.getByRole("radiogroup", { name: "Pointer colour preset" });
    fireEvent.click(within(group).getByRole("radio", { name: "Anodized red" }));
    expect(onChange).toHaveBeenLastCalledWith("anodized-red");
  });
});
