import type { Part, PartKind } from "./types";

/**
 * Standard hardware components backed by real CAD models in `assets/components/`.
 * Mirrors `COMPONENTS` in `src-tauri/src/components.rs`.
 */
export interface ComponentOption {
  id: string;
  label: string;
  kind: PartKind;
  /** Outer diameter in mm for knob models (0 when the model has a fixed size). */
  diameter: number;
  /** Default sink depth below the panel surface in mm. */
  defaultEmbed: number;
  /** Slider models: cap travel along the panel (mm, unscaled). */
  slideTravel?: number;
  /** Slider models: half width / half length of the routed faceplate groove (mm). */
  grooveHalfW?: number;
  grooveHalfL?: number;
  /** Slider models: cap footprint half extents (mm). */
  capHalfW?: number;
  capHalfL?: number;
}

/** Slider placement footprint: cap over its full travel, scaled. */
export function sliderHalfExtents(
  part: Pick<Part, "component" | "scale">,
): { hx: number; hz: number } | null {
  const def = part.component ? componentDef(part.component) : undefined;
  if (!def || def.kind !== "Slider") {
    return null;
  }
  const s = clampScale(part.scale);
  return {
    hx: Math.max(def.grooveHalfW ?? 8, def.capHalfW ?? 0) * s,
    hz: Math.max(def.grooveHalfL ?? 36, (def.slideTravel ?? 46) * 0.5 + (def.capHalfL ?? 0)) * s,
  };
}

/** Slider routed groove footprint: hugs the slide-pot body, scaled. */
export function sliderGrooveHalfExtents(
  part: Pick<Part, "component" | "scale">,
): { hx: number; hz: number } | null {
  const def = part.component ? componentDef(part.component) : undefined;
  if (!def || def.kind !== "Slider") {
    return null;
  }
  const s = clampScale(part.scale);
  return {
    hx: (def.grooveHalfW ?? 1.25) * s,
    hz: (def.grooveHalfL ?? 26.0) * s,
  };
}

function clampScale(scale: number | undefined): number {
  const value = scale ?? 1;
  return Math.min(2, Math.max(0.5, value));
}

export const COMPONENT_OPTIONS: readonly ComponentOption[] = [
  {
    id: "grayhill-947705-017",
    label: "Grayhill 947705-017 knob",
    kind: "Knob",
    diameter: 9.4,
    defaultEmbed: 0,
  },
  {
    id: "nkk-mrk112-a",
    label: "NKK MRK knob",
    kind: "Knob",
    diameter: 19.0,
    defaultEmbed: 0,
  },
  {
    id: "rotary-switch-knob",
    label: "Rotary switch wing knob",
    kind: "Knob",
    diameter: 27.0,
    defaultEmbed: 0,
  },
  {
    id: "mts-102-a2",
    label: "MTS-102-A2 mini toggle",
    kind: "Toggle",
    diameter: 0,
    defaultEmbed: 0,
  },
  {
    id: "3pdt-led-footswitch",
    label: "3PDT LED footswitch",
    kind: "Footswitch",
    diameter: 0,
    defaultEmbed: 0,
  },
  {
    id: "3pdt-footswitch",
    label: "3PDT footswitch",
    kind: "Footswitch",
    diameter: 0,
    defaultEmbed: 0,
  },
  {
    id: "3pdt-nut-footswitch",
    label: "3PDT footswitch with hex nut",
    kind: "Footswitch",
    diameter: 0,
    defaultEmbed: 0,
  },
  {
    id: "momentary-footswitch",
    label: "Momentary footswitch cover",
    kind: "Footswitch",
    diameter: 0,
    defaultEmbed: 0,
  },
  {
    id: "led-bezel-round-5mm",
    label: "Round 5 mm LED housing",
    kind: "Led",
    diameter: 9.5,
    defaultEmbed: 0,
  },
  {
    id: "led-bezel-round-3mm",
    label: "Round 3 mm LED housing",
    kind: "Led",
    diameter: 6.4,
    defaultEmbed: 0,
  },
  {
    id: "led-bezel-domed-5mm",
    label: "Domed 5 mm LED housing",
    kind: "Led",
    diameter: 9.9,
    defaultEmbed: 0,
  },
  {
    id: "led-bezel-square-5mm",
    label: "Square 5 mm LED housing",
    kind: "Led",
    diameter: 10.5,
    defaultEmbed: 0,
  },
  {
    id: "led-bezel-square-3mm",
    label: "Square 3 mm LED housing",
    kind: "Led",
    diameter: 8.0,
    defaultEmbed: 0,
  },
  {
    id: "led-holder-plastic-5mm",
    label: "Raised 5 mm LED holder",
    kind: "Led",
    diameter: 9.2,
    defaultEmbed: 0,
  },
  {
    id: "led-bezel-hex-5mm",
    label: "Hex 5 mm LED housing",
    kind: "Led",
    diameter: 10.6,
    defaultEmbed: 0,
  },
  {
    id: "slidepot-60mm-alps",
    label: "60 mm slide pot + ALPS fader knob",
    kind: "Slider",
    diameter: 0,
    defaultEmbed: 2,
    slideTravel: 46.0,
    grooveHalfW: 1.25,
    grooveHalfL: 26.0,
    capHalfW: 6.5,
    capHalfL: 12.3,
  },
  {
    id: "slidepot-60mm-akai",
    label: "60 mm slide pot + Akai APC40 cap",
    kind: "Slider",
    diameter: 0,
    defaultEmbed: 2,
    slideTravel: 46.0,
    grooveHalfW: 1.25,
    grooveHalfL: 26.0,
    capHalfW: 9.5,
    capHalfL: 6.425,
  },
  {
    id: "slidepot-60mm-grove",
    label: "60 mm slide pot + Grove fader cap",
    kind: "Slider",
    diameter: 0,
    defaultEmbed: 2,
    slideTravel: 46.0,
    grooveHalfW: 1.25,
    grooveHalfL: 26.0,
    capHalfW: 5.115,
    capHalfL: 10.765,
  },
  {
    id: "slidepot-60mm-bouton",
    label: "60 mm slide pot + Bouton fader cap",
    kind: "Slider",
    diameter: 0,
    defaultEmbed: 2,
    slideTravel: 46.0,
    grooveHalfW: 1.25,
    grooveHalfL: 26.0,
    capHalfW: 7.5,
    capHalfL: 12.7,
  },
];

/** Default hardware model for kinds without a procedural fallback. */
export const DEFAULT_SLIDER_COMPONENT = "slidepot-60mm-alps";

export function componentsFor(kind: PartKind): ComponentOption[] {
  return COMPONENT_OPTIONS.filter((c) => c.kind === kind);
}

export function componentDef(id: string): ComponentOption | undefined {
  return COMPONENT_OPTIONS.find((c) => c.id === id);
}
