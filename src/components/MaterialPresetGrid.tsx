import { useId } from "react";
import clsx from "clsx";
import { MATERIAL_PRESETS } from "@/lib/materials";
import { CollapsibleGrid } from "./CollapsibleGrid";

/**
 * Colour preset picker: a grid of photoreal rendered material swatches, each
 * labelled with the preset name underneath. The Cycles renders in
 * `public/presets/<id>.webp` are baked from the preset's base colour,
 * metallic and roughness so metals, paints and plastics look distinct.
 */
export function MaterialPresetGrid({
  label,
  value,
  onChange,
}: {
  /** Field name, e.g. "Body colour"; the group is labelled "<label> preset". */
  label: string;
  /** Matching preset id, or "custom" when the surface is hand-edited. */
  value: string;
  onChange: (presetId: string) => void;
}) {
  const groupName = useId();
  const groupLabel = `${label} preset`;
  const activeIndex = MATERIAL_PRESETS.findIndex((preset) => preset.id === value);

  return (
    <div className="field hardware-field" title="Apply a common metal or plastic surface preset">
      <span className="field-label">{groupLabel}</span>
      <CollapsibleGrid
        gridClassName="preset-grid"
        columns={3}
        items={MATERIAL_PRESETS}
        getKey={(preset) => preset.id}
        ariaLabel={groupLabel}
        activeIndex={activeIndex}
        moreTitle="Show every colour preset"
        lessTitle="Collapse colour presets"
        renderItem={(preset) => {
          const active = preset.id === value;
          return (
            <label
              className={clsx("preset-card", active && "is-active")}
              title={preset.label}
              data-preset={preset.id}
            >
              <input
                type="radio"
                className="preset-card-input"
                name={groupName}
                value={preset.id}
                checked={active}
                onChange={() => onChange(preset.id)}
                aria-label={preset.label}
              />
              <span className="preset-card-art" aria-hidden="true">
                <img
                  className="preset-swatch preset-card-image"
                  src={`/presets/${preset.id}.webp`}
                  data-preset={preset.id}
                  alt=""
                  width={640}
                  height={480}
                  draggable={false}
                  decoding="async"
                />
              </span>
              <span className="preset-card-text">
                <span className="preset-card-name">{preset.label}</span>
              </span>
            </label>
          );
        }}
      />
    </div>
  );
}
