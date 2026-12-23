import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { rgbCss } from "@/lib/format";
import { LED_COLOR_CUSTOM, LED_COLOR_PRESETS } from "@/lib/ledColors";
import { LedColorPresetGrid } from "./LedColorPresetGrid";

afterEach(cleanup);

describe("LedColorPresetGrid", () => {
  it("renders one swatch per preset and marks the matching radio", () => {
    render(<LedColorPresetGrid label="LED colour" value="red" onChange={() => undefined} />);

    const group = screen.getByRole("radiogroup", { name: "LED colour preset" });
    expect(within(group).getAllByRole("radio")).toHaveLength(LED_COLOR_PRESETS.length);
    for (const preset of LED_COLOR_PRESETS) {
      const radio = within(group).getByRole("radio", { name: preset.label }) as HTMLInputElement;
      expect(radio.checked).toBe(preset.id === "red");
      const card = radio.closest("label") as HTMLElement;
      expect(card.classList.contains("is-active")).toBe(preset.id === "red");
      expect(card.getAttribute("data-preset")).toBe(preset.id);
      const swatch = card.querySelector(".led-preset-swatch") as HTMLElement;
      expect(swatch.style.backgroundColor).toBe(rgbCss(preset.color));
      expect(within(card).getByText(preset.label)).toBeTruthy();
    }
  });

  it("leaves every swatch unselected for a custom colour", () => {
    render(
      <LedColorPresetGrid label="LED colour" value={LED_COLOR_CUSTOM} onChange={() => undefined} />,
    );
    const group = screen.getByRole("radiogroup", { name: "LED colour preset" });
    for (const radio of within(group).getAllByRole("radio")) {
      expect((radio as HTMLInputElement).checked).toBe(false);
    }
    expect(group.querySelector(".led-preset.is-active")).toBeNull();
  });

  it("reports the picked preset id", () => {
    const onChange = vi.fn();
    render(
      <LedColorPresetGrid label="LED colour" value="red" onChange={onChange} />,
    );
    const group = screen.getByRole("radiogroup", { name: "LED colour preset" });
    fireEvent.click(within(group).getByRole("radio", { name: "Green" }));
    expect(onChange).toHaveBeenLastCalledWith("green");
  });
});
