import clsx from "clsx";
import type { MouseButton, MouseMotion, StageHint } from "@/lib/hints";

/**
 * A small top-down mouse glyph whose active button (or wheel) is filled with
 * the app accent, mirroring the compact mouse diagrams used in mouse manuals.
 */
export function MouseGlyph({
  active,
  motion,
}: {
  active: MouseButton;
  motion?: MouseMotion;
}) {
  const vertical = motion === "scroll";
  const side = motion === "orbit";
  const viewBox = vertical ? "0 -4 24 40" : "0 0 24 34";
  const width = vertical ? 15 : 18;
  const height = 26;

  const body =
    "M12 2 A7.5 7.5 0 0 1 19.5 9.5 V24.5 A7.5 7.5 0 0 1 4.5 24.5 V9.5 A7.5 7.5 0 0 1 12 2 Z";
  const leftButton = "M12 2 A7.5 7.5 0 0 0 4.5 9.5 V13.5 H12 Z";
  const rightButton = "M12 2 A7.5 7.5 0 0 1 19.5 9.5 V13.5 H12 Z";

  return (
    <svg
      className={clsx("mouse-glyph", `mouse-glyph--${active}`)}
      width={width}
      height={height}
      viewBox={viewBox}
      aria-hidden="true"
      focusable="false"
    >
      <path className="mouse-body" d={body} />
      {active === "left" && <path className="mouse-active" d={leftButton} />}
      {active === "right" && <path className="mouse-active" d={rightButton} />}
      <rect
        className={clsx("mouse-wheel-fill", active === "wheel" && "is-active")}
        x="10.35"
        y="4.2"
        width="3.3"
        height="7"
        rx="1.65"
      />
      <path className="mouse-stroke" d={body} />
      <path className="mouse-stroke" d="M4.5 13.5 H19.5" />
      <path className="mouse-stroke" d="M12 2 V4.2" />
      <path className="mouse-stroke" d="M12 11.2 V13.5" />
      <rect
        className="mouse-wheel-stroke"
        x="10.35"
        y="4.2"
        width="3.3"
        height="7"
        rx="1.65"
      />
      {vertical && (
        <>
          <path className="mouse-arrow" d="M9.6 -1.8 L12 -3.4 L14.4 -1.8" />
          <path className="mouse-arrow" d="M9.6 33.4 L12 35 L14.4 33.4" />
        </>
      )}
      {side && (
        <>
          <path className="mouse-arrow" d="M2.7 14.8 L1.2 17 L2.7 19.2" />
          <path className="mouse-arrow" d="M21.3 14.8 L22.8 17 L21.3 19.2" />
        </>
      )}
    </svg>
  );
}

/** Bottom-left preview legend: mouse diagrams for pointer gestures and keycaps for modifiers. */
export function StageHintBar({ hints }: { hints: readonly StageHint[] }) {
  return (
    <div className="stage-hint" role="note">
      {hints.map((hint, index) => (
        <span className="stage-hint-item" key={`${hint.label}-${index}`}>
          {hint.keys?.map((key) => (
            <kbd className="hint-key" key={key}>
              {key}
            </kbd>
          ))}
          {hint.keys && hint.mouse && (
            <span className="stage-hint-plus" aria-hidden="true">
              +
            </span>
          )}
          {hint.mouse && (
            <MouseGlyph active={hint.mouse.active} motion={hint.mouse.motion} />
          )}
          <span className="stage-hint-label">{hint.label}</span>
        </span>
      ))}
    </div>
  );
}
