import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AxisGizmo } from "@/components/AxisGizmo";
import { AXIS_VIEW_LABELS, type AxisDir } from "@/lib/viewAxes";

afterEach(() => {
  cleanup();
});

describe("AxisGizmo", () => {
  it("renders clickable bubbles for all six axis directions", () => {
    const onSnap = vi.fn();
    render(<AxisGizmo yaw={0} pitch={72} onSnap={onSnap} />);
    for (const dir of Object.keys(AXIS_VIEW_LABELS) as AxisDir[]) {
      expect(screen.getByRole("button", { name: AXIS_VIEW_LABELS[dir] })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("button", { name: "Top view (Z+)" }));
    expect(onSnap).toHaveBeenCalledWith("+z");
    fireEvent.click(screen.getByRole("button", { name: "Bottom view (Z-)" }));
    expect(onSnap).toHaveBeenCalledWith("-z");
  });

  it("marks the active snapped view and activates with the keyboard", () => {
    const onSnap = vi.fn();
    render(<AxisGizmo yaw={0} pitch={90} onSnap={onSnap} />);
    const top = screen.getByRole("button", { name: "Top view (Z+)" });
    expect(top.getAttribute("aria-pressed")).toBe("true");
    // Clicking the centred active axis flips to the opposite view.
    fireEvent.click(top);
    expect(onSnap).toHaveBeenCalledWith("-z");
    const left = screen.getByRole("button", { name: "Left view (X-)" });
    expect(left.getAttribute("aria-pressed")).toBe("false");
    fireEvent.keyDown(left, { key: "Enter" });
    expect(onSnap).toHaveBeenCalledWith("-x");
  });
});
