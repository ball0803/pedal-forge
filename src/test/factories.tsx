import { vi } from "vitest";
import { DEFAULT_BACKGROUND } from "@/lib/background";
import { useKeyboard } from "@/hooks/useKeyboard";
import { ipc } from "@/lib/ipc";
import type {
  Background,
  BakeEvent,
  Bootstrap,
  CameraMeta,
  Enclosure,
  Label,
  Light,
  Part,
  PresetInfo,
  PreviewFrame,
  PreviewMeta,
  Project,
} from "@/lib/types";

/** The mocked IPC boundary used by component, hook and store tests. */
export const mocked = vi.mocked(ipc);
export const mockedApply = vi.mocked(ipc.applyAction);

/** Fixed 800×600 bounding box returned by mocked layout measurements. */
export const rect = {
  x: 0,
  y: 0,
  width: 800,
  height: 600,
  top: 0,
  left: 0,
  right: 800,
  bottom: 600,
  toJSON: () => ({}),
} as DOMRect;

/** Perspective preview camera shared by overlay interaction tests. */
export const angledCamera: CameraMeta = {
  origin: [0, 100, 60],
  right: [1, 0, 0],
  up: [0, 0.6, -0.8],
  fwd: [0, -0.8, -0.6],
  tan_w: 0.36586,
  tan_h: 0.26795,
  orthographic: false,
};

export const ASSET_DATA_URL = "data:image/png;base64,AAAA";

export const ASSET_SVG_DATA_URL =
  "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjxwYXRoIGQ9Ik0wIDBoOCIvPjwvc3ZnPg==";

export const PRESETS: PresetInfo[] = [
  { name: "1590B · 60.5 × 112 × 31", w: 60.5, d: 112, h: 31, corner: 4.2 },
  { name: "125B · 66 × 121 × 36", w: 66, d: 121, h: 36, corner: 4.6 },
  { name: "1590A · 38.5 × 92.5 × 31", w: 38.5, d: 92.5, h: 31, corner: 3.6 },
  { name: "1590BB · 94 × 119 × 34", w: 94, d: 119, h: 34, corner: 4.4 },
  { name: "1590B landscape · 112 × 60.5 × 31", w: 112, d: 60.5, h: 31, corner: 4.2 },
];

export function makeEnclosure(overrides: Partial<Enclosure> = {}): Enclosure {
  return {
    preset: "1590B",
    w: 60.5,
    d: 112,
    h: 31,
    corner: 5,
    material: "Powder",
    color: [0.1, 0.1, 0.1],
    screws: true,
    ...overrides,
  };
}

export const ENCLOSURE: Enclosure = makeEnclosure();

export function makePart(id: number, overrides: Partial<Part> = {}): Part {
  return {
    id,
    kind: "Knob",
    name: `Knob ${id}`,
    x: 0,
    z: 0,
    size: 18,
    style: 0,
    finish: "Brass",
    color: [0.1, 0.1, 0.1],
    aux_color: [0.9, 0.9, 0.9],
    on: false,
    side: 0,
    value: 0.5,
    component: "",
    embed: 0,
    scale: 1,
    pointer_scale: 1,
    cap_top_color: true,
    color_metallic: 0,
    color_roughness: 0.36,
    aux_metallic: 0,
    aux_roughness: 0.4,
    rotation: 0,
    asset_data: "",
    asset_aspect: 1,
    indicator_style: 0,
    dial_scale_style: 0,
    dial_scale_steps: 10,
    dial_scale_labels: true,
    dial_scale_size: 1,
    dial_scale_color: null,
    fader_scale_style: 0,
    fader_scale_steps: 10,
    fader_scale_labels: true,
    fader_scale_size: 1,
    fader_scale_color: null,
    visible: true,
    locked: false,
    color_tag: 0,
    ...overrides,
  };
}

export function makeKnob(id: number, overrides: Partial<Part> = {}): Part {
  return makePart(id, overrides);
}

export function makeLabel(id: number, overrides: Partial<Label> = {}): Label {
  return {
    id,
    text: "GAIN",
    x: 0,
    z: -20,
    size: 2.4,
    color: [0.95, 0.95, 0.9],
    rotation: 0,
    font: 0,
    visible: true,
    locked: false,
    color_tag: 0,
    ...overrides,
  };
}

export function makeAsset(id: number, overrides: Partial<Part> = {}): Part {
  return {
    id,
    kind: "Asset",
    name: `Asset ${id}`,
    x: 0,
    z: 0,
    size: 20,
    style: 0,
    finish: "Brass",
    color: [0.1, 0.1, 0.1],
    aux_color: [0.9, 0.9, 0.9],
    on: false,
    side: 0,
    value: 0.5,
    component: "",
    embed: 0,
    scale: 1,
    pointer_scale: 1,
    cap_top_color: true,
    color_metallic: 0,
    color_roughness: 0.36,
    aux_metallic: 0,
    aux_roughness: 0.4,
    rotation: 20,
    asset_data: ASSET_DATA_URL,
    asset_aspect: 1.5,
    indicator_style: 0,
    dial_scale_style: 0,
    dial_scale_steps: 10,
    dial_scale_labels: true,
    dial_scale_size: 1,
    dial_scale_color: null,
    fader_scale_style: 0,
    fader_scale_steps: 10,
    fader_scale_labels: true,
    fader_scale_size: 1,
    fader_scale_color: null,
    visible: true,
    locked: false,
    color_tag: 0,
    ...overrides,
  };
}

export function makeLight(id: number, overrides: Partial<Light> = {}): Light {
  return {
    id,
    name: `Light ${id}`,
    kind: "Point",
    x: 45,
    y: 80,
    z: 55,
    yaw: -37,
    pitch: 43,
    color: [1, 0.96, 0.9],
    power: 60,
    size: 25,
    spot_angle: 45,
    spot_blend: 0.15,
    enabled: true,
    visible: true,
    locked: false,
    color_tag: 0,
    ...overrides,
  };
}

export type ProjectOverrides = Partial<Omit<Project, "enclosure" | "background">> & {
  enclosure?: Partial<Enclosure>;
  background?: Partial<Background>;
};

export function makeProject(overrides: ProjectOverrides = {}): Project {
  const { enclosure, background, ...rest } = overrides;
  return {
    schema_version: 1,
    next_id: 1,
    name: "Screamer",
    enclosure: makeEnclosure({ color: [0.05, 0.06, 0.08], ...enclosure }),
    background: { ...DEFAULT_BACKGROUND, ...background },
    parts: [],
    labels: [],
    lights: [],
    layers: [],
    ...rest,
  };
}

export function makePreviewFrame(meta: Partial<PreviewMeta> = {}): PreviewFrame {
  return {
    meta: {
      width: 2,
      height: 2,
      render_ms: 1,
      top_ppm: 8,
      labels: [],
      camera: null,
      ...meta,
    },
    pixels: new Uint8ClampedArray(16),
  };
}

export function makeBootstrap(
  project: Project = makeProject(),
  overrides: Partial<Bootstrap> = {},
): Bootstrap {
  return {
    project,
    presets: [{ name: "1590B", w: 60.5, d: 112, h: 31, corner: 5 }],
    templates: [],
    settings: {
      blender_path: null,
      export_dir: null,
      render_projection: "orthographic",
      render_yaw: 0,
      render_pitch: 72,
      render_width: 1200,
      render_height: 900,
      render_quality: "standard",
    },
    blender: { found: true, path: "/opt/blender/blender", error: null },
    export_root: "/exports",
    view3d: false,
    is_desktop: true,
    ...overrides,
  };
}

export function radioChecked(radio: HTMLElement): boolean {
  return (radio as HTMLInputElement).checked;
}

export class ImageDataStub {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data;
    this.width = width;
    this.height = height;
  }
}

export function Harness() {
  useKeyboard();
  return null;
}

export interface BakeControl {
  emit: ((event: BakeEvent) => void) | null;
  finish: (() => void) | null;
}

export interface BakeControlWithProject extends BakeControl {
  project: Project | null;
}

export function controlBake(recordProject: true): BakeControlWithProject;
export function controlBake(recordProject?: false): BakeControl;
export function controlBake(recordProject = false): BakeControl | BakeControlWithProject {
  const control: BakeControl | BakeControlWithProject = recordProject
    ? { emit: null, finish: null, project: null }
    : { emit: null, finish: null };
  mocked.startBake.mockImplementation((project, onEvent) => {
    if ("project" in control) {
      control.project = project;
    }
    control.emit = onEvent;
    return Promise.resolve();
  });
  return control;
}
