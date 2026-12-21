import type { PartKind } from "./types";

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
    label: "NKK MRK112-A rotary switch + knob",
    kind: "Knob",
    diameter: 19.0,
    defaultEmbed: 0,
  },
  {
    id: "nkk-mrk206-a",
    label: "NKK MRK206-A rotary switch + knob",
    kind: "Knob",
    diameter: 19.0,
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
];

export function componentsFor(kind: PartKind): ComponentOption[] {
  return COMPONENT_OPTIONS.filter((c) => c.kind === kind);
}

export function componentDef(id: string): ComponentOption | undefined {
  return COMPONENT_OPTIONS.find((c) => c.id === id);
}
