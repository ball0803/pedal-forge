import { useId, useState } from "react";
import clsx from "clsx";
import { MATERIAL_PRESETS } from "@/lib/materials";
import { Button } from "./ui";

/** Presets shown before the grid collapses behind a Show more button. */
const COLLAPSED_COUNT = 6;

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
  const [expanded, setExpanded] = useState(activeIndex >= COLLAPSED_COUNT);
  const hasOverflow = MATERIAL_PRESETS.length > COLLAPSED_COUNT;
  const visiblePresets =
    expanded || !hasOverflow ? MATERIAL_PRESETS : MATERIAL_PRESETS.slice(0, COLLAPSED_COUNT);

  return (
    <div className="field hardware-field" title="Apply a common metal or plastic surface preset">
      <span className="field-label">{groupLabel}</span>
      <div className="preset-grid" role="radiogroup" aria-label={groupLabel}>
        {visiblePresets.map((preset) => {
          const active = preset.id === value;
          return (
            <label
              key={preset.id}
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
        })}
      </div>
      {hasOverflow && (
        <Button
          variant="ghost"
          size="sm"
          className="preset-more"
          aria-expanded={expanded}
          title={expanded ? "Collapse colour presets" : "Show every colour preset"}
          onClick={() => setExpanded((open) => !open)}
        >
          {expanded ? "Show less" : "Show more"}
        </Button>
      )}
    </div>
  );
}
