import { useId } from "react";
import clsx from "clsx";
import {
  FINISH_CARD_TEXT,
  FINISH_HINT,
  FINISH_LABEL,
  FINISH_LABELS,
  FINISH_ORDER,
} from "@/lib/labels";
import type { MaterialRender } from "@/lib/materialRender";
import type { Finish } from "@/lib/types";
import { MaterialSwatch } from "./MaterialSwatch";

/**
 * Roughness and base tone follow `hardware_mat` in the Rust renderer:
 * brass is warm and satin, nickel is bright and polished, black oxide is
 * dark with a broad, soft sheen.
 */
const FINISH_RENDERS: Record<Finish, MaterialRender> = {
  Brass: {
    stops: [
      [0, "#fff6d6"],
      [0.12, "#f1ce7d"],
      [0.38, "#c6984a"],
      [0.62, "#946c2d"],
      [0.84, "#553713"],
      [1, "#251706"],
    ],
    specular: "#fffdf2",
    specularOpacity: 0.95,
    specularRadius: [10, 6.5],
    bounce: "#ffd898",
    bounceOpacity: 0.42,
    bandOpacity: 0.38,
    grainOpacity: 0.5,
  },
  Nickel: {
    stops: [
      [0, "#ffffff"],
      [0.09, "#f1f5f8"],
      [0.34, "#c5ccd3"],
      [0.58, "#8c959f"],
      [0.82, "#48515b"],
      [1, "#181c22"],
    ],
    specular: "#ffffff",
    specularOpacity: 1,
    specularRadius: [8, 5],
    bounce: "#d9e7ff",
    bounceOpacity: 0.52,
    bandOpacity: 0.5,
    grainOpacity: 0.2,
  },
  BlackOxide: {
    stops: [
      [0, "#c2c8d2"],
      [0.18, "#737a85"],
      [0.44, "#33373e"],
      [0.68, "#1a1c20"],
      [0.88, "#090a0c"],
      [1, "#020203"],
    ],
    specular: "#e5ecf7",
    specularOpacity: 0.55,
    specularRadius: [12, 8],
    bounce: "#7d899b",
    bounceOpacity: 0.24,
    bandOpacity: 0.26,
    grainOpacity: 0.45,
  },
};


/**
 * Hardware finish picker: a grid of rendered metal swatches, each labelled
 * with the finish name underneath.
 */
export function HardwareFinishGrid({
  value,
  onChange,
}: {
  value: Finish;
  onChange: (finish: Finish) => void;
}) {
  const groupName = useId();
  return (
    <div className="field hardware-field" title={FINISH_HINT}>
      <span className="field-label">{FINISH_LABEL}</span>
      <div className="finish-grid" role="radiogroup" aria-label={FINISH_LABEL}>
        {FINISH_ORDER.map((finish) => {
          const active = finish === value;
          const card = FINISH_CARD_TEXT[finish];
          return (
            <label
              key={finish}
              className={clsx("finish-card", active && "is-active")}
              title={FINISH_LABELS[finish]}
              data-finish={finish}
            >
              <input
                type="radio"
                className="finish-card-input"
                name={groupName}
                value={finish}
                checked={active}
                onChange={() => onChange(finish)}
                aria-label={FINISH_LABELS[finish]}
              />
              <span className="finish-card-art" aria-hidden="true">
                <MaterialSwatch
                  render={FINISH_RENDERS[finish]}
                  className="finish-swatch"
                  dataFinish={finish}
                />
              </span>
              <span className="finish-card-text">
                <span className="finish-card-name">{card.name}</span>
                {card.detail && <span className="finish-card-detail">{card.detail}</span>}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
