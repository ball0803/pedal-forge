import { useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { ColorField } from "@/components/ui";
import { rgbToHex } from "@/lib/format";
import { readRecentColors, writeRecentColors } from "@/lib/color";
import type { Rgb } from "@/lib/types";

const INITIAL: Rgb = [0.5, 0.25, 0.75];

function Harness({ label = "Colour", initial = INITIAL }: { label?: string; initial?: Rgb }) {
  const [value, setValue] = useState<Rgb>(initial);
  return (
    <>
      <ColorField label={label} value={value} onChange={setValue} />
      <output data-testid="value">{rgbToHex(value)}</output>
    </>
  );
}

function openPicker(view: ReturnType<typeof render>): HTMLElement {
  fireEvent.click(view.getByRole("button", { name: "Colour picker" }));
  return view.getByRole("dialog", { name: "Choose colour" });
}

beforeAll(() => {
  // jsdom has no canvas backend; the picker treats a null context as "nothing to draw".
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

beforeEach(() => {
  cleanup();
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("ColorPicker", () => {
  it("opens a custom triangle picker instead of the native colour input", () => {
    const view = render(<Harness />);
    expect(view.container.querySelector('input[type="color"]')).toBeNull();

    const dialog = openPicker(view);
    const hue = within(dialog).getByRole("slider", { name: "Hue" });
    expect(hue).toBeTruthy();
    expect(document.activeElement).toBe(hue);
    expect(within(dialog).getByRole("slider", { name: "Saturation and brightness" })).toBeTruthy();
    expect(within(dialog).getByRole("img", { name: "Current colour #8040bf" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Use recent colour #8040bf" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Use palette colour #e3a640" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Colour picker" }).getAttribute("aria-expanded")).toBe(
      "true",
    );
  });

  it("switches between Solid, Linear and Radial paint modes", () => {
    const view = render(<Harness />);
    const dialog = openPicker(view);
    const solid = within(dialog).getByRole("button", { name: "Solid" });
    const linear = within(dialog).getByRole("button", { name: "Linear" });
    const radial = within(dialog).getByRole("button", { name: "Radial" });

    expect(solid.getAttribute("aria-pressed")).toBe("true");
    expect(within(dialog).queryByRole("group", { name: "Gradient stops" })).toBeNull();
    expect(within(dialog).queryByRole("group", { name: "Gradient presets" })).toBeNull();
    expect(
      within(dialog).queryByRole("button", { name: "Rotate gradient 90 degrees" }),
    ).toBeNull();

    fireEvent.click(linear);
    expect(linear.getAttribute("aria-pressed")).toBe("true");
    expect(solid.getAttribute("aria-pressed")).toBe("false");
    const rail = within(dialog).getByRole("group", { name: "Gradient stops" });
    const handles = within(rail).getAllByRole("slider");
    expect(handles).toHaveLength(2);
    expect(handles[0].getAttribute("aria-valuenow")).toBe("0");
    expect(handles[1].getAttribute("aria-valuenow")).toBe("100");
    expect(handles[0].className).toContain("is-active");
    const strip = dialog.querySelector(".cp-gradient-strip") as HTMLElement;
    expect(strip.style.background).toContain("linear-gradient");
    expect(strip.style.background).toContain("180deg");
    const presets = within(dialog).getByRole("group", { name: "Gradient presets" });
    expect(within(presets).getAllByRole("button")).toHaveLength(5);
    const brass = within(presets).getByRole("button", { name: "Use Brass gradient" }) as HTMLElement;
    expect(brass.style.backgroundImage).toContain("180deg");

    // The rotate button turns the linear gradient in 90° steps.
    const rotate = within(dialog).getByRole("button", {
      name: "Rotate gradient 90 degrees",
    }) as HTMLButtonElement;
    expect(rotate.disabled).toBe(false);
    expect(rotate.textContent).toContain("180°");
    expect(rotate.querySelector(".cp-rotate-dial")).toBeTruthy();
    expect(rotate.style.getPropertyValue("--cp-dial-angle")).toBe("180deg");
    fireEvent.click(rotate);
    expect(rotate.textContent).toContain("270°");
    expect(rotate.style.getPropertyValue("--cp-dial-angle")).toBe("270deg");
    expect(strip.style.background).toContain("270deg");
    const rotatedBrass = within(presets).getByRole("button", {
      name: "Use Brass gradient",
    }) as HTMLElement;
    expect(rotatedBrass.style.backgroundImage).toContain("270deg");
    fireEvent.click(rotate);
    expect(rotate.textContent).toContain("0°");
    expect(strip.style.background).toContain("0deg");
    // Entering a gradient mode keeps the current colour on the active stop.
    expect(view.getByTestId("value").textContent).toBe("#8040bf");

    fireEvent.click(radial);
    expect(radial.getAttribute("aria-pressed")).toBe("true");
    expect(strip.style.background).toContain("radial-gradient");
    expect(within(dialog).getByRole("group", { name: "Gradient presets" })).toBeTruthy();
    expect(rotate.disabled).toBe(true);
    expect(view.getByTestId("value").textContent).toBe("#8040bf");

    fireEvent.click(solid);
    expect(solid.getAttribute("aria-pressed")).toBe("true");
    expect(within(dialog).queryByRole("group", { name: "Gradient stops" })).toBeNull();
    expect(within(dialog).queryByRole("group", { name: "Gradient presets" })).toBeNull();
    expect(
      within(dialog).queryByRole("button", { name: "Rotate gradient 90 degrees" }),
    ).toBeNull();
  });

  it("edits gradient presets, stops and the vertical rail", () => {
    const view = render(<Harness />);
    const dialog = openPicker(view);
    fireEvent.click(within(dialog).getByRole("button", { name: "Linear" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Use Brass gradient" }));

    expect(view.getByTestId("value").textContent).toBe("#f2ba57");
    expect(
      within(dialog).getByRole("button", { name: "Use Brass gradient" }).getAttribute("aria-pressed"),
    ).toBe("true");

    const rail = within(dialog).getByRole("group", { name: "Gradient stops" });
    rail.getBoundingClientRect = () =>
      ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 28,
        bottom: 100,
        width: 28,
        height: 100,
        toJSON: () => ({}),
      }) as DOMRect;

    let handles = within(rail).getAllByRole("slider");
    expect(handles).toHaveLength(3);
    expect(handles[0].className).toContain("is-active");

    // Selecting another stop makes it active and applies its colour.
    fireEvent.pointerDown(handles[2], { button: 0, pointerId: 11 });
    expect(handles[2].className).toContain("is-active");
    expect(view.getByTestId("value").textContent).toBe("#5f3f12");
    expect(
      within(dialog).getByRole("button", { name: "Use Brass gradient" }).getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.pointerUp(rail, { pointerId: 11 });

    // Clicking the rail inserts an interpolated stop; dragging moves it.
    fireEvent.pointerDown(rail, { clientX: 14, clientY: 25, button: 0, pointerId: 12 });
    handles = within(rail).getAllByRole("slider");
    expect(handles).toHaveLength(4);
    const added = handles.find((handle) => handle.getAttribute("aria-valuenow") === "25");
    expect(added).toBeTruthy();
    expect(added?.className).toContain("is-active");
    expect(
      within(dialog).getByRole("button", { name: "Use Brass gradient" }).getAttribute("aria-pressed"),
    ).toBe("false");

    fireEvent.pointerMove(rail, { clientX: 14, clientY: 40, pointerId: 12 });
    handles = within(rail).getAllByRole("slider");
    expect(handles.find((handle) => handle.getAttribute("aria-valuenow") === "40")).toBeTruthy();
    fireEvent.pointerUp(rail, { clientX: 14, clientY: 40, pointerId: 12 });

    // Palette clicks recolour the active stop, not the whole field directly.
    fireEvent.click(within(dialog).getByRole("button", { name: "Use palette colour #d94f55" }));
    expect(view.getByTestId("value").textContent).toBe("#d94f55");
    let edited = within(rail)
      .getAllByRole("slider")
      .find((handle) => handle.getAttribute("aria-valuetext")?.includes("#d94f55"));
    expect(edited).toBeTruthy();
    expect(edited?.className).toContain("is-active");

    // Keyboard nudging and deletion operate on the selected stop.
    fireEvent.keyDown(edited as HTMLElement, { key: "ArrowDown" });
    edited = within(rail)
      .getAllByRole("slider")
      .find((handle) => handle.getAttribute("aria-valuetext")?.includes("#d94f55"));
    expect(edited?.getAttribute("aria-valuenow")).toBe("41");
    fireEvent.keyDown(edited as HTMLElement, { key: "Delete" });
    expect(within(rail).getAllByRole("slider")).toHaveLength(3);

    const remove = within(dialog).getByRole("button", {
      name: "Remove selected gradient stop",
    }) as HTMLButtonElement;
    expect(remove.disabled).toBe(false);
    fireEvent.click(remove);
    expect(within(rail).getAllByRole("slider")).toHaveLength(2);
    expect(remove.disabled).toBe(true);
  });

  it("changes hue, saturation and value from the keyboard", () => {
    const view = render(<Harness />);
    const dialog = openPicker(view);
    const hue = within(dialog).getByRole("slider", { name: "Hue" });
    expect(hue.getAttribute("aria-valuenow")).toBe("270");

    fireEvent.keyDown(hue, { key: "ArrowRight" });
    expect(hue.getAttribute("aria-valuenow")).toBe("271");
    expect(view.getByTestId("value").textContent).not.toBe("#8040bf");

    const sv = within(dialog).getByRole("slider", { name: "Saturation and brightness" });
    const before = view.getByTestId("value").textContent;
    fireEvent.keyDown(sv, { key: "ArrowRight" });
    expect(view.getByTestId("value").textContent).not.toBe(before);

    fireEvent.keyDown(sv, { key: "Home" });
    expect(within(dialog).getByRole("img", { name: /Current colour/ })).toBeTruthy();
    expect(sv.getAttribute("aria-valuetext")).toContain("Saturation 0%");
  });

  it("drives the wheel with pointer coordinates", () => {
    const view = render(<Harness />);
    const dialog = openPicker(view);
    const wheel = dialog.querySelector(".cp-wheel") as HTMLDivElement;
    wheel.getBoundingClientRect = () =>
      ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 240,
        bottom: 240,
        width: 240,
        height: 240,
        toJSON: () => ({}),
      }) as DOMRect;

    // Top of the hue ring is 0° (red).
    fireEvent.pointerDown(wheel, { clientX: 120, clientY: 13, button: 0, pointerId: 1 });
    fireEvent.pointerUp(wheel, { clientX: 120, clientY: 13, pointerId: 1 });
    expect(within(dialog).getByRole("slider", { name: "Hue" }).getAttribute("aria-valuenow")).toBe(
      "0",
    );
    expect(view.getByTestId("value").textContent).toBe("#bf4040");

    // The centroid of the triangle at hue 0 is 50% saturation, 66.7% value.
    fireEvent.pointerDown(wheel, { clientX: 120, clientY: 120, button: 0, pointerId: 2 });
    fireEvent.pointerMove(wheel, { clientX: 120, clientY: 120, pointerId: 2 });
    expect(view.getByTestId("value").textContent).toBe("#aa5555");
    fireEvent.pointerUp(wheel, { clientX: 120, clientY: 120, pointerId: 2 });
    expect(readRecentColors()).toContain("#aa5555");
  });

  it("applies palette and history swatches and persists recent colours", () => {
    const view = render(<Harness />);
    const dialog = openPicker(view);

    fireEvent.click(within(dialog).getByRole("button", { name: "Use palette colour #e3a640" }));
    expect(view.getByTestId("value").textContent).toBe("#e3a640");
    expect(
      within(dialog)
        .getByRole("button", { name: "Use palette colour #e3a640" })
        .classList.contains("is-active"),
    ).toBe(true);
    expect(
      within(dialog).getByRole("button", { name: "Use recent colour #e3a640" }),
    ).toBeTruthy();
    expect(readRecentColors()[0]).toBe("#e3a640");

    fireEvent.click(within(dialog).getByRole("button", { name: "Clear history" }));
    expect(within(dialog).queryByRole("button", { name: /Use recent colour/ })).toBeNull();
    expect(within(dialog).getByText("Picked colours will appear here.")).toBeTruthy();
    expect(readRecentColors()).toEqual([]);
  });

  it("commits typed hex values and restores the previous colour", () => {
    const view = render(<Harness />);
    const dialog = openPicker(view);
    const input = within(dialog).getByLabelText("Colour hex value") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "#ff0000" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(view.getByTestId("value").textContent).toBe("#ff0000");
    expect(within(dialog).getByRole("slider", { name: "Hue" }).getAttribute("aria-valuenow")).toBe(
      "0",
    );

    fireEvent.change(input, { target: { value: "#00ff00" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(view.getByTestId("value").textContent).toBe("#ff0000");
    expect(input.value).toBe("#ff0000");
    expect(view.queryByRole("dialog")).toBeTruthy();

    fireEvent.change(input, { target: { value: "not-hex" } });
    fireEvent.blur(input);
    expect(input.value).toBe("#ff0000");

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Restore previous colour #8040bf" }),
    );
    expect(view.getByTestId("value").textContent).toBe("#8040bf");
  });

  it("loads saved history from a previous session and closes on Escape or outside press", () => {
    writeRecentColors(["#112233", "#445566"]);
    const view = render(<Harness />);
    const dialog = openPicker(view);
    expect(within(dialog).getByRole("button", { name: "Use recent colour #112233" })).toBeTruthy();

    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(view.queryByRole("dialog")).toBeNull();
    const swatch = view.getByRole("button", { name: "Colour picker" });
    expect(swatch.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(swatch);

    const reopened = openPicker(view);
    fireEvent.pointerDown(document.body);
    expect(view.queryByRole("dialog")).toBeNull();
    expect(reopened.isConnected).toBe(false);
  });

  it("disables opening while the field is disabled", () => {
    const view = render(
      <ColorField label="Colour" value={INITIAL} onChange={() => undefined} disabled />,
    );
    const swatch = view.getByRole("button", { name: "Colour picker" }) as HTMLButtonElement;
    expect(swatch.disabled).toBe(true);
    fireEvent.click(swatch);
    expect(view.queryByRole("dialog")).toBeNull();
  });
});
