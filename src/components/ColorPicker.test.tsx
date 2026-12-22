import { useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { ColorField } from "@/components/ui";
import { rgbToHex } from "@/lib/format";
import {
  readRecentColors,
  writeRecentColors,
  type GradientPaint,
} from "@/lib/color";
import type { Rgb } from "@/lib/types";

const INITIAL: Rgb = [0.5, 0.25, 0.75];

const LINEAR_GRADIENT: GradientPaint = {
  mode: "linear",
  angle: 180,
  stops: [
    { position: 0, color: "#ff0000" },
    { position: 50, color: "#00ff00" },
    { position: 100, color: "#0000ff" },
  ],
};

const EXTERNAL_RADIAL: GradientPaint = {
  mode: "radial",
  angle: 45,
  stops: [
    { position: 0, color: "#ffffff" },
    { position: 100, color: "#000000" },
  ],
};

function Harness({ label = "Colour", initial = INITIAL }: { label?: string; initial?: Rgb }) {
  const [value, setValue] = useState<Rgb>(initial);
  return (
    <>
      <ColorField label={label} value={value} onChange={setValue} />
      <output data-testid="value">{rgbToHex(value)}</output>
    </>
  );
}

function GradientHarness({
  initialGradient = null,
  onGradientChange,
}: {
  initialGradient?: GradientPaint | null;
  onGradientChange?: (gradient: GradientPaint | null) => void;
}) {
  const [value, setValue] = useState<Rgb>(INITIAL);
  const [gradient, setGradient] = useState<GradientPaint | null>(initialGradient);
  return (
    <>
      <ColorField
        label="Colour"
        value={value}
        onChange={setValue}
        gradient={gradient}
        onGradientChange={(next) => {
          setGradient(next);
          onGradientChange?.(next);
        }}
      />
      <output data-testid="value">{rgbToHex(value)}</output>
      <output data-testid="gradient">{JSON.stringify(gradient)}</output>
      <button type="button" onClick={() => setGradient(null)}>
        External solid
      </button>
      <button type="button" onClick={() => setGradient(EXTERNAL_RADIAL)}>
        External radial
      </button>
    </>
  );
}

let lagValueQueue: Rgb[] = [];
let lagGradientQueue: (GradientPaint | null)[] = [];

/** Simulates the app store: prop updates arrive later, one at a time. */
function LagEchoHarness({ initialGradient = null }: { initialGradient?: GradientPaint | null }) {
  const [value, setValue] = useState<Rgb>(INITIAL);
  const [gradient, setGradient] = useState<GradientPaint | null>(initialGradient);
  return (
    <>
      <ColorField
        label="Colour"
        value={value}
        onChange={(next) => {
          lagValueQueue.push(next);
        }}
        gradient={gradient}
        onGradientChange={(next) => {
          lagGradientQueue.push(next);
        }}
      />
      <output data-testid="value">{rgbToHex(value)}</output>
      <button
        type="button"
        onClick={() => {
          const next = lagValueQueue.shift();
          if (next) {
            setValue(next);
          }
        }}
      >
        Echo colour
      </button>
      <button
        type="button"
        onClick={() => {
          const next = lagGradientQueue.shift();
          if (next !== undefined) {
            setGradient(next);
          }
        }}
      >
        Echo gradient
      </button>
      <button type="button" onClick={() => setGradient(EXTERNAL_RADIAL)}>
        Lag external radial
      </button>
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
  lagValueQueue = [];
  lagGradientQueue = [];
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

  it("omits gradient paint modes when the field cannot store a gradient", () => {
    const view = render(<Harness />);
    const dialog = openPicker(view);
    expect(within(dialog).queryByRole("button", { name: "Solid" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Linear" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Radial" })).toBeNull();
    expect(within(dialog).queryByRole("group", { name: "Colour mode" })).toBeNull();
  });

  it("switches between Solid, Linear and Radial paint modes", () => {
    const view = render(<GradientHarness />);
    const dialog = openPicker(view);
    const solid = within(dialog).getByRole("button", { name: "Solid" });
    const linear = within(dialog).getByRole("button", { name: "Linear" });
    const radial = within(dialog).getByRole("button", { name: "Radial" });

    expect(solid.getAttribute("aria-pressed")).toBe("true");
    expect(within(dialog).queryByRole("group", { name: "Gradient stops" })).toBeNull();
    expect(within(dialog).queryByRole("group", { name: "Gradient presets" })).toBeNull();
    expect(within(dialog).queryByRole("slider", { name: "Gradient angle" })).toBeNull();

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

    // Dragging the dial upward increases the angle; dragging downward decreases it.
    const dial = within(dialog).getByRole("slider", { name: "Gradient angle" });
    expect(dial.getAttribute("aria-valuenow")).toBe("180");
    expect(dial.getAttribute("aria-disabled")).toBeNull();
    expect(dial.textContent).toContain("180°");
    expect(dial.querySelector(".cp-rotate-dial")).toBeTruthy();
    expect(dial.style.getPropertyValue("--cp-dial-angle")).toBe("180deg");

    fireEvent.pointerDown(dial, { clientY: 100, button: 0, pointerId: 31 });
    fireEvent.pointerMove(dial, { clientY: 60, pointerId: 31 });
    expect(dial.getAttribute("aria-valuenow")).toBe("220");
    expect(dial.textContent).toContain("220°");
    expect(dial.style.getPropertyValue("--cp-dial-angle")).toBe("220deg");
    expect(strip.style.background).toContain("220deg");
    const rotatedBrass = within(presets).getByRole("button", {
      name: "Use Brass gradient",
    }) as HTMLElement;
    expect(rotatedBrass.style.backgroundImage).toContain("220deg");

    fireEvent.pointerMove(dial, { clientY: 130, pointerId: 31 });
    expect(dial.getAttribute("aria-valuenow")).toBe("150");
    expect(dial.style.getPropertyValue("--cp-dial-angle")).toBe("150deg");
    expect(strip.style.background).toContain("150deg");
    fireEvent.pointerUp(dial, { clientY: 130, pointerId: 31 });
    fireEvent.pointerMove(dial, { clientY: 0, pointerId: 31 });
    expect(dial.getAttribute("aria-valuenow")).toBe("150");
    expect(dial.style.getPropertyValue("--cp-dial-angle")).toBe("150deg");

    // Keyboard adjustments use the same angle value.
    fireEvent.keyDown(dial, { key: "ArrowUp" });
    expect(dial.getAttribute("aria-valuenow")).toBe("151");
    fireEvent.keyDown(dial, { key: "ArrowDown" });
    expect(dial.getAttribute("aria-valuenow")).toBe("150");
    fireEvent.keyDown(dial, { key: "End" });
    expect(dial.getAttribute("aria-valuenow")).toBe("359");
    fireEvent.keyDown(dial, { key: "ArrowUp" });
    expect(dial.getAttribute("aria-valuenow")).toBe("0");

    // Entering a gradient mode keeps the current colour on the active stop.
    expect(view.getByTestId("value").textContent).toBe("#8040bf");

    fireEvent.click(radial);
    expect(radial.getAttribute("aria-pressed")).toBe("true");
    expect(strip.style.background).toContain("radial-gradient");
    expect(within(dialog).getByRole("group", { name: "Gradient presets" })).toBeTruthy();
    expect(dial.getAttribute("aria-disabled")).toBe("true");
    expect(dial.tabIndex).toBe(-1);
    fireEvent.pointerDown(dial, { clientY: 100, button: 0, pointerId: 32 });
    fireEvent.pointerMove(dial, { clientY: 40, pointerId: 32 });
    expect(dial.getAttribute("aria-valuenow")).toBe("0");
    fireEvent.pointerUp(dial, { pointerId: 32 });
    expect(view.getByTestId("value").textContent).toBe("#8040bf");

    fireEvent.click(solid);
    expect(solid.getAttribute("aria-pressed")).toBe("true");
    expect(within(dialog).queryByRole("group", { name: "Gradient stops" })).toBeNull();
    expect(within(dialog).queryByRole("group", { name: "Gradient presets" })).toBeNull();
    expect(within(dialog).queryByRole("slider", { name: "Gradient angle" })).toBeNull();
  });

  it("ignores stale host echoes so dragging does not jump", () => {
    const view = render(<LagEchoHarness initialGradient={LINEAR_GRADIENT} />);
    const dialog = openPicker(view);
    const dial = within(dialog).getByRole("slider", { name: "Gradient angle" });

    fireEvent.pointerDown(dial, { clientY: 200, button: 0, pointerId: 61 });
    fireEvent.pointerMove(dial, { clientY: 190, pointerId: 61 });
    fireEvent.pointerMove(dial, { clientY: 180, pointerId: 61 });
    fireEvent.pointerMove(dial, { clientY: 170, pointerId: 61 });
    fireEvent.pointerUp(dial, { pointerId: 61 });
    expect(dial.getAttribute("aria-valuenow")).toBe("210");

    fireEvent.click(within(dialog).getByRole("button", { name: "Use palette colour #e3a640" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Use palette colour #d94f55" }));
    expect(lagGradientQueue).toHaveLength(5);
    expect(lagValueQueue).toHaveLength(2);

    const hexInput = within(dialog).getByLabelText("Colour hex value") as HTMLInputElement;
    const echoGradient = () =>
      fireEvent.click(view.getByRole("button", { name: "Echo gradient" }));
    const activeStopText = () =>
      within(dialog)
        .getAllByRole("slider")
        .find((slider) => slider.className.includes("cp-stop-handle") && slider.className.includes("is-active"))
        ?.getAttribute("aria-valuetext");

    expect(hexInput.value).toBe("#d94f55");
    expect(activeStopText()).toContain("#d94f55");

    // Earlier angle echoes arrive while the picker is already at 210°.
    echoGradient();
    echoGradient();
    echoGradient();
    expect(dial.getAttribute("aria-valuenow")).toBe("210");

    // Palette-change echoes (including an unchanged prop rerender) are skipped.
    echoGradient();
    expect(dial.getAttribute("aria-valuenow")).toBe("210");
    expect(hexInput.value).toBe("#d94f55");
    expect(activeStopText()).toContain("#d94f55");
    echoGradient();
    expect(hexInput.value).toBe("#d94f55");
    expect(activeStopText()).toContain("#d94f55");

    fireEvent.click(view.getByRole("button", { name: "Echo colour" }));
    expect(hexInput.value).toBe("#d94f55");
    expect(activeStopText()).toContain("#d94f55");
    fireEvent.click(view.getByRole("button", { name: "Echo colour" }));
    expect(view.getByTestId("value").textContent).toBe("#d94f55");
    expect(hexInput.value).toBe("#d94f55");
    expect(activeStopText()).toContain("#d94f55");

    // A genuine external change is still accepted after the echoes settle.
    fireEvent.click(view.getByRole("button", { name: "Lag external radial" }));
    expect(within(dialog).getByRole("button", { name: "Radial" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(dial.getAttribute("aria-valuenow")).toBe("45");
  });

  it("edits gradient presets, stops and the vertical rail", () => {
    const view = render(<GradientHarness />);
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

  it("initializes from a gradient prop and emits edits through onGradientChange", () => {
    const onGradientChange = vi.fn();
    const view = render(
      <GradientHarness
        initialGradient={LINEAR_GRADIENT}
        onGradientChange={onGradientChange}
      />,
    );
    const dialog = openPicker(view);
    const linear = within(dialog).getByRole("button", { name: "Linear" });
    expect(linear.getAttribute("aria-pressed")).toBe("true");

    const rail = within(dialog).getByRole("group", { name: "Gradient stops" });
    let handles = within(rail).getAllByRole("slider");
    expect(handles).toHaveLength(3);
    expect(handles[0].getAttribute("aria-valuetext")).toBe("0% · #ff0000");
    expect(handles[1].getAttribute("aria-valuetext")).toBe("50% · #00ff00");
    expect(handles[2].getAttribute("aria-valuetext")).toBe("100% · #0000ff");
    const rotate = within(dialog).getByRole("slider", { name: "Gradient angle" });
    expect(rotate.textContent).toContain("180°");
    expect(onGradientChange).not.toHaveBeenCalled();

    // Recolouring the active stop emits hex stops without internal ids.
    fireEvent.click(within(dialog).getByRole("button", { name: "Use palette colour #d94f55" }));
    expect(view.getByTestId("value").textContent).toBe("#d94f55");
    expect(onGradientChange).toHaveBeenCalledTimes(1);
    expect(onGradientChange).toHaveBeenLastCalledWith({
      mode: "linear",
      angle: 180,
      stops: [
        { position: 0, color: "#d94f55" },
        { position: 50, color: "#00ff00" },
        { position: 100, color: "#0000ff" },
      ],
    });
    const emitted = onGradientChange.mock.calls[0][0] as GradientPaint;
    for (const stop of emitted.stops) {
      expect(Object.keys(stop).sort()).toEqual(["color", "position"]);
    }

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

    // Adding and moving a stop emits sorted stops on every step.
    fireEvent.pointerDown(rail, { clientX: 14, clientY: 25, button: 0, pointerId: 31 });
    expect((onGradientChange.mock.calls.at(-1)?.[0] as GradientPaint).stops).toHaveLength(4);
    expect(
      (onGradientChange.mock.calls.at(-1)?.[0] as GradientPaint).stops.map(
        (stop) => stop.position,
      ),
    ).toEqual([0, 25, 50, 100]);
    fireEvent.pointerMove(rail, { clientX: 14, clientY: 40, pointerId: 31 });
    expect(
      (onGradientChange.mock.calls.at(-1)?.[0] as GradientPaint).stops.map(
        (stop) => stop.position,
      ),
    ).toEqual([0, 40, 50, 100]);
    fireEvent.pointerUp(rail, { clientX: 14, clientY: 40, pointerId: 31 });

    handles = within(rail).getAllByRole("slider");
    const activeHandle = handles.find((handle) => handle.className.includes("is-active"));
    expect(activeHandle).toBeTruthy();
    fireEvent.keyDown(activeHandle as HTMLElement, { key: "Delete" });
    expect((onGradientChange.mock.calls.at(-1)?.[0] as GradientPaint).stops).toHaveLength(3);

    // Presets, rotation and mode switches all report the new paint.
    fireEvent.click(within(dialog).getByRole("button", { name: "Use Brass gradient" }));
    expect(onGradientChange).toHaveBeenLastCalledWith({
      mode: "linear",
      angle: 180,
      stops: [
        { position: 0, color: "#f2ba57" },
        { position: 50, color: "#e3a640" },
        { position: 100, color: "#5f3f12" },
      ],
    });
    fireEvent.pointerDown(rotate, { clientY: 200, button: 0, pointerId: 41 });
    fireEvent.pointerMove(rotate, { clientY: 110, pointerId: 41 });
    fireEvent.pointerUp(rotate, { clientY: 110, pointerId: 41 });
    expect(onGradientChange).toHaveBeenLastCalledWith({
      mode: "linear",
      angle: 270,
      stops: [
        { position: 0, color: "#f2ba57" },
        { position: 50, color: "#e3a640" },
        { position: 100, color: "#5f3f12" },
      ],
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Radial" }));
    expect(onGradientChange).toHaveBeenLastCalledWith({
      mode: "radial",
      angle: 270,
      stops: [
        { position: 0, color: "#f2ba57" },
        { position: 50, color: "#e3a640" },
        { position: 100, color: "#5f3f12" },
      ],
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Solid" }));
    expect(onGradientChange).toHaveBeenLastCalledWith(null);
    const callsAfterSolid = onGradientChange.mock.calls.length;
    fireEvent.click(within(dialog).getByRole("button", { name: "Solid" }));
    expect(onGradientChange).toHaveBeenCalledTimes(callsAfterSolid);
  });

  it("syncs external gradient prop changes without echoing", () => {
    const onGradientChange = vi.fn();
    const view = render(
      <GradientHarness
        initialGradient={LINEAR_GRADIENT}
        onGradientChange={onGradientChange}
      />,
    );
    const dialog = openPicker(view);
    expect(within(dialog).getByRole("button", { name: "Linear" }).getAttribute("aria-pressed")).toBe(
      "true",
    );

    fireEvent.click(view.getByRole("button", { name: "External solid" }));
    expect(within(dialog).getByRole("button", { name: "Solid" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(within(dialog).queryByRole("group", { name: "Gradient stops" })).toBeNull();
    expect(onGradientChange).not.toHaveBeenCalled();

    fireEvent.click(view.getByRole("button", { name: "External radial" }));
    expect(within(dialog).getByRole("button", { name: "Radial" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    const rail = within(dialog).getByRole("group", { name: "Gradient stops" });
    const handles = within(rail).getAllByRole("slider");
    expect(handles).toHaveLength(2);
    expect(handles[0].getAttribute("aria-valuetext")).toBe("0% · #ffffff");
    expect(handles[1].getAttribute("aria-valuetext")).toBe("100% · #000000");
    const rotate = within(dialog).getByRole("slider", { name: "Gradient angle" });
    expect(rotate.textContent).toContain("45°");
    expect(rotate.getAttribute("aria-disabled")).toBe("true");
    expect(onGradientChange).not.toHaveBeenCalled();
  });

  it("starts controlled pickers solid and emits mode switches once", () => {
    const onGradientChange = vi.fn();
    const view = render(
      <GradientHarness initialGradient={null} onGradientChange={onGradientChange} />,
    );
    const dialog = openPicker(view);
    expect(within(dialog).getByRole("button", { name: "Solid" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(onGradientChange).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Linear" }));
    expect(onGradientChange).toHaveBeenCalledTimes(1);
    const paint = onGradientChange.mock.calls[0][0] as GradientPaint;
    expect(paint.mode).toBe("linear");
    expect(paint.angle).toBe(180);
    expect(paint.stops.map((stop) => stop.position)).toEqual([0, 100]);
    expect(paint.stops[0].color).toBe("#8040bf");
    for (const stop of paint.stops) {
      expect(Object.keys(stop).sort()).toEqual(["color", "position"]);
    }
    expect(view.getByTestId("value").textContent).toBe("#8040bf");

    fireEvent.click(within(dialog).getByRole("button", { name: "Solid" }));
    expect(onGradientChange).toHaveBeenCalledTimes(2);
    expect(onGradientChange.mock.calls[1][0]).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Solid" }));
    expect(onGradientChange).toHaveBeenCalledTimes(2);

    fireEvent.click(within(dialog).getByRole("button", { name: "Use palette colour #e3a640" }));
    expect(view.getByTestId("value").textContent).toBe("#e3a640");
    expect(onGradientChange).toHaveBeenCalledTimes(2);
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
