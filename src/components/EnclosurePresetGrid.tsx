import { useId, useMemo } from "react";
import clsx from "clsx";
import { buildEnclosureArt, ENCLOSURE_ART_VIEWBOX } from "@/lib/enclosureArt";
import { formatEnclosureDims, shortPresetName } from "@/lib/format";
import { ENCLOSURE_PRESET_HINT, ENCLOSURE_PRESET_LABEL } from "@/lib/labels";
import type { PresetInfo } from "@/lib/types";
import { CollapsibleGrid } from "./CollapsibleGrid";

/**
 * Enclosure size preset picker: a grid of blueprint-style enclosure models,
 * all projected from the same view and drawn at one shared scale so their
 * real relative sizes (1590A vs 1590BB vs landscape 1590B) are visible.
 */
export function EnclosurePresetGrid({
  presets,
  value,
  onChange,
}: {
  presets: readonly PresetInfo[];
  /** Selected preset name, or "Custom" when the dimensions are hand-edited. */
  value: string;
  onChange: (preset: string) => void;
}) {
  const groupName = useId();
  const art = useMemo(() => buildEnclosureArt(presets), [presets]);
  const activeIndex = presets.findIndex((preset) => preset.name === value);
  return (
    <div className="field hardware-field" title={ENCLOSURE_PRESET_HINT}>
      <span className="field-label">{ENCLOSURE_PRESET_LABEL}</span>
      <CollapsibleGrid
        gridClassName="enclosure-grid"
        columns={2}
        items={presets}
        getKey={(preset) => preset.name}
        ariaLabel={ENCLOSURE_PRESET_LABEL}
        activeIndex={activeIndex}
        moreTitle="Show every enclosure preset"
        lessTitle="Collapse enclosure presets"
        renderItem={(preset) => {
          const active = preset.name === value;
          const drawing = art[preset.name];
          return (
            <label
              className={clsx("enclosure-card", active && "is-active")}
              title={preset.name}
              data-preset={preset.name}
            >
              <input
                type="radio"
                className="enclosure-card-input"
                name={groupName}
                value={preset.name}
                checked={active}
                onChange={() => onChange(preset.name)}
                aria-label={preset.name}
              />
              <span className="enclosure-card-art" aria-hidden="true">
                <svg
                  className="enclosure-art-svg"
                  viewBox={ENCLOSURE_ART_VIEWBOX}
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d={drawing?.path ?? ""} />
                </svg>
              </span>
              <span className="enclosure-card-text">
                <span className="enclosure-card-title">{shortPresetName(preset.name)}</span>
                <span className="enclosure-card-detail">{formatEnclosureDims(preset)}</span>
              </span>
            </label>
          );
        }}
      />
    </div>
  );
}
