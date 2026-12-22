import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { COMPONENT_OPTIONS, componentsFor } from "@/lib/components";
import { HARDWARE_ART } from "@/lib/hardwareArt";
import { COMPONENT_BUILTIN_LABEL, COMPONENT_MODEL_LABEL } from "@/lib/labels";
import { HardwareModelGrid } from "./HardwareModelGrid";

afterEach(cleanup);

function radioChecked(radio: HTMLElement): boolean {
  return (radio as HTMLInputElement).checked;
}

describe("HardwareModelGrid", () => {
  it("offers the built-in hardware plus every model for the kind as a radio grid", () => {
    render(<HardwareModelGrid kind="Knob" value="" onChange={() => undefined} />);

    const group = screen.getByRole("radiogroup", { name: COMPONENT_MODEL_LABEL });
    const radios = within(group).getAllByRole("radio");
    const knobs = componentsFor("Knob");
    expect(radios).toHaveLength(knobs.length + 1);
    expect(radios[0]).toBe(
      within(group).getByRole("radio", { name: COMPONENT_BUILTIN_LABEL }),
    );
    expect(radioChecked(radios[0])).toBe(true);
    for (const option of knobs) {
      expect(within(group).getByRole("radio", { name: option.label })).toBeTruthy();
    }
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("draws each CAD model with its blueprint art and name caption", () => {
    render(
      <HardwareModelGrid kind="Knob" value="nkk-mrk112-a" onChange={() => undefined} />,
    );

    const selected = screen.getByRole("radio", { name: "NKK MRK knob" });
    expect(radioChecked(selected)).toBe(true);
    const card = selected.closest("label");
    expect(card).not.toBeNull();
    expect(card?.querySelector("svg path")?.getAttribute("d")).toBe(
      HARDWARE_ART["nkk-mrk112-a"].path,
    );
    expect(within(card as HTMLElement).getByText("NKK MRK")).toBeTruthy();
    expect(within(card as HTMLElement).getByText("knurled knob")).toBeTruthy();
    expect(card?.classList.contains("is-active")).toBe(true);
  });

  it("gives the built-in card line art for the part kind", () => {
    for (const kind of ["Knob", "Toggle", "Led", "Footswitch"] as const) {
      cleanup();
      render(<HardwareModelGrid kind={kind} value="" onChange={() => undefined} />);
      const builtIn = screen.getByRole("radio", { name: COMPONENT_BUILTIN_LABEL });
      const card = builtIn.closest("label");
      expect(card?.querySelector("svg path")).not.toBeNull();
      expect(within(card as HTMLElement).getByText("Built-in")).toBeTruthy();
      expect(
        within(card as HTMLElement).getByText(`procedural ${kind.toLowerCase()}`),
      ).toBeTruthy();
    }
  });

  it("reports selection changes for CAD models and for the built-in hardware", () => {
    const onChange = vi.fn();
    render(<HardwareModelGrid kind="Toggle" value="" onChange={onChange} />);

    const options = componentsFor("Toggle");
    fireEvent.click(screen.getByRole("radio", { name: options[0].label }));
    expect(onChange).toHaveBeenLastCalledWith(options[0].id);

    cleanup();
    render(<HardwareModelGrid kind="Toggle" value={options[0].id} onChange={onChange} />);
    fireEvent.click(screen.getByRole("radio", { name: COMPONENT_BUILTIN_LABEL }));
    expect(onChange).toHaveBeenLastCalledWith("");
  });

  it("lists every slider cap variant as a slider+cap assembly without a built-in card", () => {
    const sliders = componentsFor("Slider");
    expect(sliders.length).toBeGreaterThanOrEqual(4);
    render(<HardwareModelGrid kind="Slider" value={sliders[0].id} onChange={() => undefined} />);
    const group = screen.getByRole("radiogroup", { name: COMPONENT_MODEL_LABEL });
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(sliders.length);
    expect(within(group).queryByRole("radio", { name: COMPONENT_BUILTIN_LABEL })).toBeNull();
    for (const option of sliders) {
      expect(within(group).getByRole("radio", { name: option.label })).toBeTruthy();
      expect(radioChecked(within(group).getByRole("radio", { name: option.label }))).toBe(
        option.id === sliders[0].id,
      );
    }
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("only lists models belonging to the part kind and collapses grids taller than two rows", () => {
    render(<HardwareModelGrid kind="Footswitch" value="" onChange={() => undefined} />);
    const group = screen.getByRole("radiogroup", { name: COMPONENT_MODEL_LABEL });
    expect(within(group).getAllByRole("radio")).toHaveLength(4);
    expect(group.closest(".grid-clamp")?.classList.contains("is-collapsed")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(componentsFor("Footswitch").length + 1);
    expect(radios[1]).toBe(screen.getByRole("radio", { name: "3PDT LED footswitch" }));

    cleanup();
    render(<HardwareModelGrid kind="Led" value="" onChange={() => undefined} />);
    const ledGroup = screen.getByRole("radiogroup", { name: COMPONENT_MODEL_LABEL });
    const ledModels = componentsFor("Led");
    expect(ledModels.length).toBeGreaterThanOrEqual(7);
    expect(within(ledGroup).getAllByRole("radio")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    const ledRadios = within(ledGroup).getAllByRole("radio");
    expect(ledRadios).toHaveLength(ledModels.length + 1);
    expect(ledRadios[0]).toBe(
      within(ledGroup).getByRole("radio", { name: COMPONENT_BUILTIN_LABEL }),
    );
    for (const option of ledModels) {
      expect(within(ledGroup).getByRole("radio", { name: option.label })).toBeTruthy();
    }
    expect(
      within(ledGroup).getByRole("radio", { name: "Square 5 mm LED housing" }),
    ).toBeTruthy();
  });

  it("has blueprint art for every registered component model", () => {
    for (const option of COMPONENT_OPTIONS) {
      const art = HARDWARE_ART[option.id];
      expect(art, option.id).toBeDefined();
      expect(art.path.length, option.id).toBeGreaterThan(0);
      expect(art.title.length, option.id).toBeGreaterThan(0);
    }
  });
});
