import { useId } from "react";
import clsx from "clsx";
import { rgbCss } from "@/lib/format";
import { LED_COLOR_PRESETS } from "@/lib/ledColors";

/**
 * Quick LED light-colour picker: one swatch per classic indicator colour.
 * Picking a preset also applies its matching dark off colour.
 */
export function LedColorPresetGrid({
  label,
  value,
  onChange,
}: {
  /** Field name, e.g. "LED colour"; the group is labelled "<label> preset". */
  label: string;
  /** Matching preset id, or "custom" when the lit colour is hand-edited. */
  value: string;
  onChange: (presetId: string) => void;
}) {
  const groupName = useId();
  const groupLabel = `${label} preset`;

  return (
    <div className="field led-preset-field">
      <span className="field-label">{groupLabel}</span>
      <div className="led-preset-grid" role="radiogroup" aria-label={groupLabel}>
        {LED_COLOR_PRESETS.map((preset) => {
          const active = preset.id === value;
          const swatch = rgbCss(preset.color);
          return (
            <label
              key={preset.id}
              className={clsx("led-preset", active && "is-active")}
              title={preset.label}
              data-preset={preset.id}
            >
              <input
                type="radio"
                className="led-preset-input"
                name={groupName}
                value={preset.id}
                checked={active}
                onChange={() => onChange(preset.id)}
                aria-label={preset.label}
              />
              <span
                className="led-preset-swatch"
                style={{
                  backgroundColor: swatch,
                  boxShadow: `inset 0 1px 2px rgba(255, 255, 255, 0.35), 0 0 6px ${swatch}`,
                }}
                aria-hidden="true"
              />
              <span className="led-preset-name">{preset.label}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
