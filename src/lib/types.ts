/**
 * The contract between the React interface and the Rust core.
 *
 * Every type in this file mirrors a serde-serialized structure in
 * `src-tauri/src/model.rs`, `actions.rs`, `commands.rs` or `preview.rs`.
 * Field names stay in snake_case to match the Rust structs verbatim; action
 * variant names are camelCase because the Rust enum is tagged with
 * `rename_all = "camelCase"`.
 */

export type ViewMode = "fast" | "3d";

/** Camera projection for the 3D preview and the Cycles export renders. */
export type Projection = "perspective" | "orthographic";

/** Cycles sampling preset shared by every PNG in an export bundle. */
export type RenderQuality = "draft" | "standard" | "high";

/** Default hero render camera, matching the 3D preview's default orbit. */
export const DEFAULT_RENDER_YAW = 0;
export const DEFAULT_RENDER_PITCH = 72;
export const DEFAULT_RENDER_WIDTH = 1200;
export const DEFAULT_RENDER_HEIGHT = 900;
export const DEFAULT_RENDER_QUALITY: RenderQuality = "standard";
/** Bounds for the hero PNG, matching the Rust core and the Blender script. */
export const RENDER_SIZE_MIN = 256;
export const RENDER_SIZE_MAX = 4096;

export type PartKind = "Knob" | "Toggle" | "Led" | "Footswitch" | "Jack" | "Asset" | "Slider";
export type Finish = "Brass" | "Nickel" | "BlackOxide";
export type EnclosureMaterial =
  | "Powder"
  | "Brushed"
  | "DarkSteel"
  | "Cream"
  | "Gloss"
  | "Rubber";

export type ArtFit = "Cover" | "Contain" | "Stretch";

/**
 * Enclosure artwork: an imported PNG wrapped onto the UV-mapped enclosure.
 * `file` names a managed file in the core's artwork folder; the core resolves
 * it for preview and Cycles export.
 */
export interface EnclosureArt {
  file: string;
  name: string;
  width: number;
  height: number;
  fit: ArtFit;
  /** Clockwise rotation on the face: 0, 90, 180 or 270. */
  rotation: number;
  /** Bleed the edge pixels of the art down the enclosure walls. */
  wrap_sides: boolean;
  /** Pan of the image across the unfolded box net, in millimetres. */
  offset_x: number;
  /** Vertical pan of the image across the unfolded box net, in millimetres. */
  offset_y: number;
  /** Resize multiplier on top of the chosen fit (1 = fit as chosen). */
  scale: number;
}

/** An sRGB colour, each channel in 0..1. */
export type Rgb = [number, number, number];

export interface Part {
  /** Stable identity, unique within a project. */
  id: number;
  kind: PartKind;
  name: string;
  /** Position across the top face, millimetres (jacks: along the top/bottom wall). */
  x: number;
  /** Position down the top face, millimetres (jacks: along the left/right wall). */
  z: number;
  /** Knob diameter, LED size, or 0 where the part has a fixed size. */
  size: number;
  /** Knob body style, toggle style, or 0. */
  style: number;
  finish: Finish;
  color: Rgb;
  aux_color: Rgb;
  /** Optional gradient paint for `color`; takes precedence over it. */
  color_gradient?: Gradient | null;
  /** Optional gradient paint for `aux_color`; takes precedence over it. */
  aux_gradient?: Gradient | null;
  /** Toggle right, LED lit, footswitch pressed. */
  on: boolean;
  /** Jack placement mode: -1 left/input half, 1 right/output half, 0 any wall; non-jacks 0. */
  side: number;
  /** Knob rotation, 0..1. */
  value: number;
  /** Standard component model id, or "" for the built-in procedural style. */
  component: string;
  /** How far the component sinks below the panel surface, millimetres. */
  embed: number;
  /** Visual scale of standard components / footswitch (1 = model default). */
  scale: number;
  /** Size multiplier for the built-in knob pointer bar (1 = default). */
  pointer_scale: number;
  /** Footswitch: colour only the circular top insert (false = pure hardware finish). */
  cap_top_color: boolean;
  /** Surface response for `color`. */
  color_metallic: number;
  color_roughness: number;
  /** Surface response for `aux_color`. */
  aux_metallic: number;
  aux_roughness: number;
  /** Rotation in degrees (Asset symbols). */
  rotation: number;
  /** Embedded SVG (or legacy PNG) data URL for Asset symbols/icons. */
  asset_data: string;
  /** Natural aspect ratio (width / height) of the embedded image. */
  asset_aspect: number;
  /** Knob indicator mark: 0 none, 1 Henson dot, 2 Asato bar, 3 Forge arrow. */
  indicator_style: number;
  /** Dial scale style around a knob: 0 none, 1..8 built-in styles. */
  dial_scale_style: number;
  /** Dial scale: number of major steps around the sweep (2..20). */
  dial_scale_steps: number;
  /** Dial scale: draw labels where the style supports them. */
  dial_scale_labels: boolean;
  /** Dial scale size multiplier (0.7..1.5). */
  dial_scale_size: number;
  /** Optional solid colour override for the dial scale; null uses aux_color. */
  dial_scale_color: Rgb | null;
  /** Fader scale style beside a slider: 0 none, 1..5 built-in styles. */
  fader_scale_style: number;
  /** Fader scale: number of major steps along the travel (2..20). */
  fader_scale_steps: number;
  /** Fader scale: draw numeric labels where the style supports them. */
  fader_scale_labels: boolean;
  /** Fader scale size multiplier (0.7..1.5). */
  fader_scale_size: number;
  /** Optional solid colour override for the fader scale; null uses aux_color. */
  fader_scale_color: Rgb | null;
  /** Layer visibility; hidden layers are skipped by previews, picking and exports. */
  visible: boolean;
  /** Locked layers stay selectable in the Layers panel but cannot be edited. */
  locked: boolean;
  /** Layers panel colour tag: 0 = none, 1..=8 = palette slot. */
  color_tag: number;
}

export interface Enclosure {
  preset: string;
  /** Width across, depth down and height, millimetres. */
  w: number;
  d: number;
  h: number;
  corner: number;
  material: EnclosureMaterial;
  color: Rgb;
  /** Optional gradient paint for the enclosure colour; takes precedence over it. */
  gradient?: Gradient | null;
  screws: boolean;
  art?: EnclosureArt | null;
}

/** Direction of a paint gradient. */
export type GradientKind = "linear" | "radial";

/** One colour stop of a gradient (position 0..100, sRGB 0..1). */
export interface GradientStop {
  position: number;
  color: Rgb;
}

/**
 * A linear or radial paint gradient. Angles use CSS degrees (180 = top to
 * bottom, 90 = left to right); radial gradients ignore the angle.
 */
export interface Gradient {
  kind: GradientKind;
  angle: number;
  stops: GradientStop[];
}

/** Backwards-compatible alias for gradients stored on the background layer. */
export type BackgroundGradient = Gradient;

/** Which colour slot of a part a gradient edit targets. */
export type GradientSlot = "color" | "aux";

/**
 * The special Photoshop-style background layer: a studio backdrop behind the
 * pedal plus an optional floor that catches the pedal's cast shadow. Backdrop
 * and floor share one colour, gradient or imported image.
 */
export interface Background {
  /** Fallback studio colour shared by the backdrop and the floor (sRGB 0..1). */
  color: Rgb;
  /** Optional gradient paint; takes precedence over `color`. */
  gradient?: BackgroundGradient | null;
  /** Optional imported PNG; when present it replaces the paint and textures the floor. */
  image?: EnclosureArt | null;
  /** Draw a studio floor beneath the pedal that receives cast shadows. */
  floor: boolean;
  /** Cast shadow strength, 0..1. */
  shadow: number;
  /** Layer visibility; hidden backgrounds are skipped by previews and exports. */
  visible: boolean;
  /** Locked layers stay selectable in the Layers panel but cannot be edited. */
  locked: boolean;
}

export type TextAlign = "Left" | "Center" | "Right";
export type TextTransform = "None" | "Uppercase" | "Lowercase" | "Capitalize";

/** A custom font imported into the core's managed fonts folder. */
export interface FontInfo {
  file: string;
  name: string;
}

export interface Label {
  id: number;
  text: string;
  x: number;
  z: number;
  /** Glyph height, millimetres. */
  size: number;
  color: Rgb;
  /** Optional gradient paint for the label ink; takes precedence over `color`. */
  gradient?: Gradient | null;
  /** Degrees. */
  rotation: number;
  /** Built-in font index (0..12). */
  font: number;
  /** Managed custom font file; takes precedence over `font` when present. */
  font_file?: string | null;
  font_name?: string | null;
  /** 0 = natural/auto weight, otherwise 100..900. */
  font_weight?: number;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  /** Tracking in em units, -0.2..1.0. */
  letter_spacing?: number;
  /** Line height multiplier, 0.5..3.0. */
  line_height?: number;
  text_align?: TextAlign;
  text_transform?: TextTransform;
  /** Layer visibility; hidden layers are skipped by previews and exports. */
  visible: boolean;
  /** Locked layers stay selectable in the Layers panel but cannot be edited. */
  locked: boolean;
  /** Layers panel colour tag: 0 = none, 1..=8 = palette slot. */
  color_tag: number;
}

/** Blender-style light types. Lights are scene objects, not parts of the pedal. */
export type LightKind = "Point" | "Sun" | "Spot" | "Area";

/**
 * A light object illuminating the pedal. Coordinates are world millimetres
 * (x across, y up from the pedal base, z toward the footswitch). `yaw` rotates
 * around the vertical axis (0° looks along −Z toward the back of the pedal) and
 * `pitch` tilts the beam down from horizontal (90° points straight down).
 */
export interface Light {
  id: number;
  name: string;
  kind: LightKind;
  x: number;
  y: number;
  z: number;
  /** Azimuth in degrees around the vertical axis. */
  yaw: number;
  /** Downward tilt in degrees from horizontal. */
  pitch: number;
  color: Rgb;
  /** Watts for Point/Spot/Area, Strength for Sun. */
  power: number;
  /** Emitter size in millimetres (point/spot radius, area square side). */
  size: number;
  /** Spot cone opening angle in degrees (Spot only). */
  spot_angle: number;
  /** Spot edge softness, 0 (hard) .. 1 (soft). */
  spot_blend: number;
  enabled: boolean;
  /** Layer visibility; hidden lights are skipped by previews and exports. */
  visible: boolean;
  /** Locked layers stay selectable in the Layers panel but cannot be edited. */
  locked: boolean;
  /** Layers panel colour tag: 0 = none, 1..=8 = palette slot. */
  color_tag: number;
}

/** Identifies any layer node in the layer tree. */
export type LayerRef =
  | { kind: "part"; id: number }
  | { kind: "label"; id: number }
  | { kind: "light"; id: number }
  | { kind: "group"; id: number };

/**
 * How a layer group behaves when its children are interacted with.
 *
 * - `organize` is a plain folder: clicking a child on the canvas selects that
 *   individual item. Clicking the folder row selects the whole folder.
 * - `part` treats its contents as one composite part: clicking any child on
 *   the canvas selects the whole group and shows the group outline.
 */
export type GroupKind = "organize" | "part";

export interface LayerGroup {
  id: number;
  group_type: GroupKind;
  name: string;
  collapsed: boolean;
  /** When false, every child is hidden on canvas and in exports. */
  visible: boolean;
  /** When true, every child is locked for editing. */
  locked: boolean;
  /** Colour tag: 0 = none, 1..=8 = palette slot. */
  color_tag: number;
  children: LayerNode[];
}

/** One node in the Layers panel tree, ordered front-to-back. */
export type LayerNode =
  | { kind: "group"; group: LayerGroup }
  | { kind: "part"; id: number }
  | { kind: "label"; id: number }
  | { kind: "light"; id: number };

export interface LayerPatch {
  visible?: boolean;
  locked?: boolean;
  color_tag?: number;
}

export interface LayerGroupPatch {
  name?: string;
  collapsed?: boolean;
  visible?: boolean;
  locked?: boolean;
  color_tag?: number;
}

export interface Project {
  schema_version: number;
  next_id: number;
  name: string;
  enclosure: Enclosure;
  /** Special background layer (backdrop + studio floor). */
  background: Background;
  parts: Part[];
  labels: Label[];
  /** Scene lights (not part of the pedal geometry). */
  lights: Light[];
  /** Layers panel organization tree. */
  layers: LayerNode[];
}

export interface PresetInfo {
  name: string;
  w: number;
  d: number;
  h: number;
  corner: number;
}

export interface Settings {
  blender_path: string | null;
  export_dir: string | null;
  /** Projection used by the Cycles export cameras. */
  render_projection: Projection;
  /** Hero render camera yaw, in degrees. */
  render_yaw: number;
  /** Hero render camera elevation, in degrees (-90..90). */
  render_pitch: number;
  /** Hero PNG width in pixels. */
  render_width: number;
  /** Hero PNG height in pixels. */
  render_height: number;
  /** Cycles sampling quality for every PNG pass. */
  render_quality: RenderQuality;
  /** Render the studio background and floor into the exported images. */
  render_background?: boolean;
  /** Recently opened or saved project files, newest first. */
  recent_projects?: string[];
}

export interface BlenderInfo {
  found: boolean;
  path: string | null;
  error: string | null;
}

/** One built-in starting layout offered by the New project dialog. */
export interface PedalTemplate {
  id: string;
  name: string;
  description: string;
  project: Project;
}

export interface Bootstrap {
  project: Project;
  presets: PresetInfo[];
  templates: PedalTemplate[];
  settings: Settings;
  blender: BlenderInfo;
  export_root: string;
  /** False when the app was started with the legacy `--top` flag. */
  view3d: boolean;
  /** False in the browser preview. */
  is_desktop: boolean;
}

export interface Preflight {
  ok: boolean;
  blender: BlenderInfo;
  export_root: string;
  error: string | null;
}

/** Any row in the Layers panel, including the fixed Enclosure and Background rows. */
export type LayerTarget =
  | LayerRef
  | { kind: "enclosure" }
  | { kind: "background" };

export type Selection =
  | { kind: "part"; id: number }
  | { kind: "parts"; ids: number[] }
  | { kind: "label"; id: number }
  | { kind: "light"; id: number }
  | { kind: "group"; id: number }
  | { kind: "layers"; refs: LayerTarget[] }
  | { kind: "enclosure" }
  | { kind: "background" };

export interface PartPatch {
  name?: string;
  x?: number;
  z?: number;
  size?: number;
  style?: number;
  finish?: Finish;
  color?: Rgb;
  aux_color?: Rgb;
  on?: boolean;
  side?: number;
  value?: number;
  embed?: number;
  scale?: number;
  pointer_scale?: number;
  cap_top_color?: boolean;
  color_metallic?: number;
  color_roughness?: number;
  aux_metallic?: number;
  aux_roughness?: number;
  rotation?: number;
  indicator_style?: number;
  dial_scale_style?: number;
  dial_scale_steps?: number;
  dial_scale_labels?: boolean;
  dial_scale_size?: number;
  dial_scale_color?: Rgb | null;
  fader_scale_style?: number;
  fader_scale_steps?: number;
  fader_scale_labels?: boolean;
  fader_scale_size?: number;
  fader_scale_color?: Rgb | null;
}

export interface LabelPatch {
  text?: string;
  x?: number;
  z?: number;
  size?: number;
  color?: Rgb;
  rotation?: number;
  font?: number;
  font_weight?: number;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  letter_spacing?: number;
  line_height?: number;
  text_align?: TextAlign;
  text_transform?: TextTransform;
}

export interface LightPatch {
  name?: string;
  kind?: LightKind;
  x?: number;
  y?: number;
  z?: number;
  yaw?: number;
  pitch?: number;
  color?: Rgb;
  power?: number;
  size?: number;
  spot_angle?: number;
  spot_blend?: number;
  enabled?: boolean;
}

export interface EnclosurePatch {
  preset?: string;
  w?: number;
  d?: number;
  h?: number;
  corner?: number;
  material?: EnclosureMaterial;
  color?: Rgb;
  screws?: boolean;
}

export interface EnclosureArtPatch {
  fit?: ArtFit;
  rotation?: number;
  wrap_sides?: boolean;
  offset_x?: number;
  offset_y?: number;
  scale?: number;
}

export interface BackgroundPatch {
  color?: Rgb;
  floor?: boolean;
  shadow?: number;
  visible?: boolean;
  locked?: boolean;
}

/** One part patch inside a batch `updateParts` action. */
export interface PartUpdate {
  id: number;
  patch: PartPatch;
}

export type Action =
  | { type: "setProjectName"; name: string }
  | { type: "applyPreset"; preset: string }
  | { type: "setEnclosure"; patch: EnclosurePatch }
  | { type: "setEnclosureGradient"; gradient: Gradient | null }
  | { type: "setEnclosureArt"; art: EnclosureArt }
  | { type: "updateEnclosureArt"; patch: EnclosureArtPatch }
  | { type: "clearEnclosureArt" }
  | { type: "setBackground"; patch: BackgroundPatch }
  | { type: "setBackgroundGradient"; gradient: BackgroundGradient | null }
  | { type: "setBackgroundImage"; art: EnclosureArt }
  | { type: "updateBackgroundImage"; patch: EnclosureArtPatch }
  | { type: "clearBackgroundImage" }
  | { type: "addPart"; kind: PartKind; x?: number; z?: number }
  | { type: "addLabel"; x?: number; z?: number }
  | { type: "duplicatePart"; id: number }
  | { type: "deletePart"; id: number }
  | { type: "movePart"; id: number; x: number; z: number }
  | { type: "updatePart"; id: number; patch: PartPatch }
  | { type: "updateParts"; updates: PartUpdate[] }
  | { type: "setPartGradient"; id: number; slot: GradientSlot; gradient: Gradient | null }
  | { type: "setComponent"; id: number; component: string }
  | { type: "resetPartSize"; id: number }
  | { type: "resetAllSizes" }
  | { type: "addAsset"; path: string; x?: number; z?: number }
  | { type: "replaceAsset"; id: number; path: string }
  | { type: "addSymbol"; id: string; x?: number; z?: number }
  | { type: "deleteLabel"; id: number }
  | { type: "updateLabel"; id: number; patch: LabelPatch }
  | { type: "setLabelGradient"; id: number; gradient: Gradient | null }
  | { type: "setLabelFont"; id: number; file: string | null; name: string | null }
  | { type: "addLight"; kind: LightKind; x?: number; z?: number }
  | { type: "duplicateLight"; id: number }
  | { type: "deleteLight"; id: number }
  | { type: "updateLight"; id: number; patch: LightPatch }
  | { type: "duplicateLabel"; id: number }
  | { type: "addLayerGroup"; parent: number | null }
  | { type: "groupLayer"; node: LayerRef }
  | { type: "groupLayers"; nodes: LayerRef[]; name?: string; group_type: GroupKind }
  | { type: "pasteParts"; parts: Part[] }
  | { type: "updateLayerGroup"; id: number; patch: LayerGroupPatch }
  | { type: "ungroupLayer"; id: number }
  | { type: "deleteLayerGroup"; id: number }
  | { type: "moveLayer"; node: LayerRef; parent: number | null; index: number }
  | { type: "updateLayer"; node: LayerRef; patch: LayerPatch };

export interface RenderRequest {
  project: Project;
  view3d: boolean;
  width: number;
  height: number;
  /** Horizontal orbit angle in degrees for the 3D preview (omitted = default 3/4 view). */
  yaw?: number;
  /** Camera elevation in degrees for the 3D preview (clamped to -90..90 by the core). */
  pitch?: number;
  /** Use an orthographic projection for the 3D preview. */
  orthographic?: boolean;
}

export interface LabelMeta {
  id: number;
  text: string;
  /** Normalized position on the preview image, 0..1, y down. */
  u: number;
  v: number;
  /** Font size as a fraction of the preview width. */
  font_rel: number;
  /** Degrees. */
  rotation: number;
  /** Built-in font index (0..12). */
  font: number;
  font_file?: string | null;
  font_weight?: number;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  letter_spacing?: number;
  line_height?: number;
  text_align?: TextAlign;
  text_transform?: TextTransform;
  color: Rgb;
  visible: boolean;
}

/** Camera of the 3D preview (world millimetres, y up, z toward the footswitch). */
export interface CameraMeta {
  origin: [number, number, number];
  right: [number, number, number];
  up: [number, number, number];
  fwd: [number, number, number];
  tan_w: number;
  tan_h: number;
  /** True when the 3D preview uses the orthographic projection. */
  orthographic?: boolean;
  /** Half extents of the orthographic view at the target plane, in mm. */
  ortho_half_w?: number;
  ortho_half_h?: number;
}

/** A built-in symbol available in the Asset picker. */
export interface SymbolInfo {
  id: string;
  name: string;
  category: string;
  /** Complete SVG document markup for a thumbnail. */
  svg: string;
}

/** A symbol/icon image projected for the interface overlay. */
export interface AssetMeta {
  id: number;
  u: number;
  v: number;
  /** Width and height as a fraction of the preview frame width. */
  w_rel: number;
  h_rel: number;
  rotation: number;
  data_url: string;
  visible: boolean;
}

export interface PreviewMeta {
  width: number;
  height: number;
  /** Rasterizer time in milliseconds. */
  render_ms: number;
  /** Pixels per millimetre in the top view's 1024 × 750 logical frame. */
  top_ppm: number;
  labels: LabelMeta[];
  assets?: AssetMeta[];
  /** Present for the 3D preview only. */
  camera?: CameraMeta | null;
}

export interface PreviewFrame {
  meta: PreviewMeta;
  /** RGBA8 pixels, width * height * 4. */
  pixels: Uint8ClampedArray<ArrayBuffer>;
}

export interface BakeFile {
  path: string;
  bytes: number;
}

export type BakeEvent =
  | { type: "progress"; message: string }
  | {
      type: "done";
      ok: boolean;
      out_dir: string | null;
      summary: string | null;
      zip_path: string | null;
      files: BakeFile[];
      error: string | null;
      cancelled: boolean;
    };

/** Logical preview frame: every rendered preview keeps this aspect ratio. */
export const PREVIEW_ASPECT = 1024 / 750;
/** Logical canvas dimensions, in the core's coordinate system. */
export const LOGICAL_WIDTH = 1024;
export const LOGICAL_HEIGHT = 750;
/** Preview render sizes. Both are exact halves/quarters of the logical frame. */
export const DRAFT_SIZE = { width: 512, height: 375 } as const;
export const FULL_SIZE = { width: 1024, height: 750 } as const;
