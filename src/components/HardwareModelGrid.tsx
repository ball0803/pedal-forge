import { useId } from "react";
import clsx from "clsx";
import { componentsFor } from "@/lib/components";
import { HARDWARE_ART, HARDWARE_ART_VIEWBOX } from "@/lib/hardwareArt";
import {
  COMPONENT_BUILTIN_LABEL,
  COMPONENT_MODEL_HINT,
  COMPONENT_MODEL_LABEL,
} from "@/lib/labels";
import type { PartKind } from "@/lib/types";
import { CollapsibleGrid } from "./CollapsibleGrid";

interface ModelCard {
  /** Component id, or "" for the built-in procedural hardware. */
  id: string;
  /** Full accessible label. */
  label: string;
  /** Name shown under the blueprint drawing. */
  title: string;
  /** Small caption under the name. */
  detail: string;
}

function modelCards(kind: PartKind): ModelCard[] {
  // Sliders have no procedurally drawn fallback: every card is a CAD assembly (slider + integral cap).
  const builtIn: ModelCard[] =
    kind === "Slider"
      ? []
      : [
          {
            id: "",
            label: COMPONENT_BUILTIN_LABEL,
            title: "Built-in",
            detail: `procedural ${kind.toLowerCase()}`,
          },
        ];
  return [
    ...builtIn,
    ...componentsFor(kind).map((option) => {
      const art = HARDWARE_ART[option.id];
      return {
        id: option.id,
        label: option.label,
        title: art?.title ?? option.label,
        detail: art?.detail ?? "",
      };
    }),
  ];
}

/** Blueprint line art for the built-in procedural hardware, matched to each kind's reading angle. */
function BuiltInArt({ kind }: { kind: PartKind }) {
  let drawing = null;
  switch (kind) {
    case "Knob":
      drawing = (
        <>
          <path className="hardware-art-dash" d="M46 70 A34 12 0 0 1 114 70" />
          <path d="M46 46 V70 M114 46 V70 M114 70 A34 12 0 0 1 46 70" />
          <path d="M49.5 54.4 V78.4 M58.8 60.4 V84.4 M80 63 V87 M101.2 60.4 V84.4 M110.5 54.4 V78.4" />
          <ellipse cx="80" cy="46" rx="34" ry="12" />
          <ellipse cx="80" cy="46" rx="29" ry="10.2" />
          <path className="hardware-art-thick" d="M84.4 44.6 L99.3 39.8" />
        </>
      );
      break;
    case "Toggle":
      drawing = (
        <>
          <path className="hardware-art-dash" d="M48 89 A32 10 0 0 1 112 89" />
          <path d="M48 84 V89 M112 84 V89 M112 89 A32 10 0 0 1 48 89" />
          <ellipse cx="80" cy="84" rx="32" ry="10" />
          <path d="M61 83 A19 6 0 0 0 99 83 M61 78 V83 M99 78 V83" />
          <ellipse cx="80" cy="78" rx="19" ry="6" />
          <path d="M68 76 A12 4 0 0 0 92 76 M68 72 V76 M92 72 V76" />
          <ellipse cx="80" cy="72" rx="12" ry="4" />
          <path d="M77 43 L76.5 72 M83 43 L83.5 72 M77 43 L83 43" />
          <circle cx="80" cy="33" r="10" />
          <path d="M74.5 27.5 A7.5 7.5 0 0 1 82 24.5" />
        </>
      );
      break;
    case "Footswitch":
      drawing = (
        <>
          <path className="hardware-art-dash" d="M42 64 A38 14 0 0 1 118 64" />
          <path d="M42 58 V64 M118 58 V64 M118 64 A38 14 0 0 1 42 64" />
          <ellipse cx="80" cy="58" rx="38" ry="14" />
          <ellipse cx="80" cy="58" rx="30" ry="11" />
          <path d="M57 50 V58 M103 50 V58 M103 58 A23 8.5 0 0 1 57 58" />
          <ellipse cx="80" cy="50" rx="23" ry="8.5" />
          <ellipse cx="80" cy="48.5" rx="15" ry="5.5" />
          <ellipse cx="80" cy="47.5" rx="6" ry="2.2" />
        </>
      );
      break;
    case "Led":
      drawing = (
        <>
          <path className="hardware-art-dash" d="M52 78 A28 9 0 0 1 108 78" />
          <path d="M52 73 V78 M108 73 V78 M108 78 A28 9 0 0 1 52 78" />
          <ellipse cx="80" cy="73" rx="28" ry="9" />
          <ellipse cx="80" cy="70" rx="20" ry="6.4" />
          <path d="M64 67 V58 M96 67 V58" />
          <path d="M64 58 C64 40 96 40 96 58" />
          <ellipse cx="80" cy="58" rx="16" ry="5.2" />
          <path d="M71 51 A10 3.2 0 0 1 82 48" />
        </>
      );
      break;
    default:
      break;
  }
  if (!drawing) {
    return null;
  }
  return (
    <svg
      className="hardware-art-svg"
      viewBox={HARDWARE_ART_VIEWBOX}
      aria-hidden="true"
      focusable="false"
    >
      {drawing}
    </svg>
  );
}

/**
 * Hardware model picker: a grid of blueprint-style thumbnails, each drawn from
 * its best viewing angle with the model name underneath.
 */
export function HardwareModelGrid({
  kind,
  value,
  onChange,
}: {
  kind: PartKind;
  /** Selected component id, or "" for the built-in procedural hardware. */
  value: string;
  onChange: (component: string) => void;
}) {
  const groupName = useId();
  const cards = modelCards(kind);
  const activeIndex = cards.findIndex((card) => card.id === value);
  return (
    <div className="field hardware-field" title={COMPONENT_MODEL_HINT}>
      <span className="field-label">{COMPONENT_MODEL_LABEL}</span>
      <CollapsibleGrid
        gridClassName="hardware-grid"
        columns={2}
        items={cards}
        getKey={(card) => card.id || "builtin"}
        ariaLabel={COMPONENT_MODEL_LABEL}
        activeIndex={activeIndex}
        moreTitle="Show every hardware model"
        lessTitle="Collapse hardware models"
        renderItem={(card) => {
          const active = card.id === value;
          const art = card.id ? HARDWARE_ART[card.id] : undefined;
          return (
            <label
              className={clsx("hardware-card", active && "is-active")}
              title={card.label}
              data-model={card.id || "builtin"}
            >
              <input
                type="radio"
                className="hardware-card-input"
                name={groupName}
                value={card.id}
                checked={active}
                onChange={() => onChange(card.id)}
                aria-label={card.label}
              />
              <span className="hardware-card-art" aria-hidden="true">
                {art ? (
                  <svg
                    className="hardware-art-svg"
                    viewBox={HARDWARE_ART_VIEWBOX}
                    aria-hidden="true"
                    focusable="false"
                  >
                    <path d={art.path} />
                  </svg>
                ) : (
                  <BuiltInArt kind={kind} />
                )}
              </span>
              <span className="hardware-card-text">
                <span className="hardware-card-title">{card.title}</span>
                {card.detail && <span className="hardware-card-detail">{card.detail}</span>}
              </span>
            </label>
          );
        }}
      />
    </div>
  );
}
