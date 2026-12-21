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
