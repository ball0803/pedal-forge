import type {
  ArtFit,
  EnclosureMaterial,
  Finish,
  LightKind,
  PartKind,
  TextAlign,
  TextTransform,
} from "./types";

/* Product identity ------------------------------------------------------- */

export const APP_NAME = "Pedal Forge";
export const APP_WORDMARK = "PEDAL FORGE";
export const APP_VERSION = "1.0.0";
export const APP_VERSION_SHORT = "v1.0";
export const APP_TAGLINE = "Pedal design studio";
export const BOOT_MESSAGE = "Starting Pedal Forge…";
export const BOOT_ERROR_TITLE = "Pedal Forge could not start";

export const ABOUT_DESCRIPTION =
  "Design guitar pedals and bake DSP-style asset bundles: faceplate, knob filmstrips, switch sprites, hero render, layout JSON and ZIP.";
export const ABOUT_STACK = "Rust core · Tauri 2 · React 19";
export const ABOUT_PREVIEW = "CPU rasterizer · Cycles path-traced export";

/* Part kinds ------------------------------------------------------------- */

export const PART_KINDS: readonly PartKind[] = [
  "Knob",
  "Toggle",
  "Led",
  "Footswitch",
  "Jack",
  "Asset",
  "Slider",
];

export const KIND_LABELS: Record<PartKind, string> = {
  Knob: "Knob",
  Toggle: "Toggle",
  Led: "LED",
  Footswitch: "Footswitch",
  Jack: "Jack",
  Asset: "Asset",
  Slider: "Slider",
};

export interface AddPartTile {
  key: PartKind | "Label" | "Light";
  label: string;
  hint: string;
}

export const ADD_PART_TILES: readonly AddPartTile[] = [
  { key: "Knob", label: "Knob", hint: "Add a knob to the top face" },
  { key: "Toggle", label: "Toggle", hint: "Add a toggle switch to the top face" },
  { key: "Led", label: "LED", hint: "Add an LED to the top face" },
  { key: "Footswitch", label: "Footswitch", hint: "Add a footswitch to the top face" },
  { key: "Slider", label: "Slider", hint: "Add a 60 mm slide potentiometer with its cap, sunk in a faceplate groove" },
  { key: "Jack", label: "Jack", hint: "Add a side-mounted 1/4\" jack" },
  { key: "Label", label: "Label", hint: "Add a text label to the faceplate" },
  { key: "Asset", label: "Asset", hint: "Import an SVG or transparent PNG symbol or icon" },
  { key: "Light", label: "Light", hint: "Add a scene light object (not part of the pedal)" },
];

/* Scene lights ----------------------------------------------------------- */

export const LIGHT_KINDS: readonly LightKind[] = ["Point", "Sun", "Spot", "Area"];

export const LIGHT_KIND_LABELS: Record<LightKind, string> = {
  Point: "Point",
  Sun: "Sun",
  Spot: "Spot",
  Area: "Area",
};

export const LIGHT_KIND_OPTIONS: readonly { value: LightKind; label: string }[] =
  LIGHT_KINDS.map((kind) => ({ value: kind, label: LIGHT_KIND_LABELS[kind] }));

export const LIGHT_KIND_HINTS: Record<LightKind, string> = {
  Point: "Omnidirectional light with inverse-square falloff",
  Sun: "Parallel directional light (strength, no falloff)",
  Spot: "Cone-shaped beam aimed along yaw / pitch",
  Area: "One-sided square panel emitting along yaw / pitch",
};

export const INDICATOR_STYLE_OPTIONS: readonly {
  value: number;
  label: string;
}[] = [
  { value: 0, label: "None" },
  { value: 1, label: "Henson · dot" },
  { value: 2, label: "Asato · bar" },
  { value: 3, label: "Forge · arrow" },
];

export const DIAL_SCALE_OPTIONS: readonly {
  value: number;
  label: string;
}[] = [
  { value: 0, label: "None" },
  { value: 1, label: "Classic · ticks + MIN/MAX" },
  { value: 2, label: "Numbered · 0–N ring" },
  { value: 3, label: "Dots · MIN/MAX ring" },
  { value: 4, label: "Full circle · numbered" },
  { value: 5, label: "Double ring · spokes" },
  { value: 6, label: "Block ring" },
  { value: 7, label: "Rim ring · inner ticks" },
  { value: 8, label: "Top arc · MIN/MAX" },
];

export const FADER_SCALE_OPTIONS: readonly {
  value: number;
  label: string;
}[] = [
  { value: 0, label: "None" },
  { value: 1, label: "Right ticks" },
  { value: 2, label: "Both sides" },
  { value: 3, label: "Dual labels" },
  { value: 4, label: "Detent band" },
  { value: 5, label: "Ruler · rails" },
];

/** Grayhill 947705-017 has a fixed triangle pointer bump on the model. */
export const GRAYHILL_COMPONENT = "grayhill-947705-017";
export const GRAYHILL_INDICATOR_STYLE_OPTIONS: readonly {
  value: number;
  label: string;
}[] = [
  { value: 0, label: "None" },
  { value: 3, label: "Triangle" },
];

export function indicatorStyleOptions(
  component: string,
): readonly { value: number; label: string }[] {
  return component === GRAYHILL_COMPONENT
    ? GRAYHILL_INDICATOR_STYLE_OPTIONS
    : INDICATOR_STYLE_OPTIONS;
}

/* Hardware options ------------------------------------------------------- */

export const FINISH_ORDER: readonly Finish[] = ["Brass", "Nickel", "BlackOxide"];

export const FINISH_LABELS: Record<Finish, string> = {
  Brass: "Brass (aged gold)",
  Nickel: "Nickel (chrome)",
  BlackOxide: "Black oxide",
};

export const FINISH_OPTIONS: readonly { value: Finish; label: string }[] =
  FINISH_ORDER.map((finish) => ({ value: finish, label: FINISH_LABELS[finish] }));

export const FINISH_LABEL = "Hardware finish";
export const FINISH_HINT = "Metal finish applied to the hardware.";

export const FINISH_CARD_TEXT: Record<Finish, { name: string; detail: string }> = {
  Brass: { name: "Brass", detail: "aged gold" },
  Nickel: { name: "Nickel", detail: "chrome" },
  BlackOxide: { name: "Black oxide", detail: "" },
};

export const ENCLOSURE_MATERIALS: readonly EnclosureMaterial[] = [
  "Powder",
  "Brushed",
  "DarkSteel",
  "Cream",
  "Gloss",
  "Rubber",
];

export const MATERIAL_LABELS: Record<EnclosureMaterial, string> = {
  Powder: "Powder coat (painted)",
  Brushed: "Brushed aluminium",
  DarkSteel: "Raw dark steel",
  Cream: "Cream · ivory",
  Gloss: "Gloss enamel",
  Rubber: "Textured rubber · tolex",
};

export const MATERIAL_OPTIONS: readonly { value: EnclosureMaterial; label: string }[] =
  ENCLOSURE_MATERIALS.map((material) => ({
    value: material,
    label: MATERIAL_LABELS[material],
  }));

export const MATERIAL_LABEL = "Material";
export const MATERIAL_HINT = "Enclosure surface finish.";

export const ENCLOSURE_PRESET_LABEL = "Preset";
export const ENCLOSURE_PRESET_HINT = "Enclosure size preset, drawn at true relative scale.";

/** Short card copy shown under each rendered enclosure material swatch. */
export const MATERIAL_CARD_TEXT: Record<EnclosureMaterial, { name: string; detail: string }> = {
  Powder: { name: "Powder coat", detail: "painted" },
  Brushed: { name: "Brushed", detail: "aluminium" },
  DarkSteel: { name: "Dark steel", detail: "raw milled" },
  Cream: { name: "Cream", detail: "ivory" },
  Gloss: { name: "Gloss", detail: "enamel" },
  Rubber: { name: "Rubber", detail: "tolex" },
};

/** Only these enclosure materials carry a paintable colour in the core. */
export const MATERIAL_USES_COLOR: Record<EnclosureMaterial, boolean> = {
  Powder: true,
  Brushed: false,
  DarkSteel: false,
  Cream: true,
  Gloss: true,
  Rubber: true,
};

export const MATERIAL_FIXED_COLOR_HINT = "This material has a fixed colour";

export interface NumberOption {
  value: number;
  label: string;
  disabled?: boolean;
}

export const KNOB_STYLE_OPTIONS: readonly NumberOption[] = [
  { value: 0, label: "Fluted · 26 flutes" },
  { value: 1, label: "Diamond knurl" },
  { value: 2, label: "Smooth" },
];

export const TOGGLE_STYLE_OPTIONS: readonly NumberOption[] = [
  { value: 0, label: "Asato · ball tip" },
  { value: 1, label: "Henson · brass bat" },
];

export const COMPONENT_BUILTIN_LABEL = "Built-in procedural";

export const COMPONENT_MODEL_LABEL = "Hardware model";
export const COMPONENT_MODEL_HINT =
  "Swap between the built-in procedural hardware and a standard CAD component.";
export const COMPONENT_EMBED_LABEL = "Embed depth";
export const COMPONENT_EMBED_HINT =
  "How far the component sinks below the panel surface. 0 = the model's mounting plane sits on the panel.";
export const COMPONENT_EMBED_UNIT = "mm";

export const JACK_SIDE_OPTIONS: readonly NumberOption[] = [
  { value: -1, label: "Left · Input" },
  { value: 1, label: "Right · Output" },
  { value: 0, label: "Any" },
];

export const FONT_OPTIONS: readonly NumberOption[] = [
  { value: 0, label: "Barlow Condensed SemiBold" },
  { value: 1, label: "Anton" },
  { value: 2, label: "Montserrat" },
  { value: 3, label: "Fredoka" },
  { value: 4, label: "Playfair Display" },
  { value: 5, label: "EB Garamond" },
  { value: 6, label: "Alfa Slab One" },
  { value: 7, label: "Rye" },
  { value: 8, label: "Space Mono" },
  { value: 9, label: "Kaushan Script" },
  { value: 10, label: "Righteous" },
  { value: 11, label: "Orbitron" },
  { value: 12, label: "Stardos Stencil" },
];

export const FONT_FAMILIES: Record<number, string> = {
  0: '"Barlow Condensed", sans-serif',
  1: '"Anton", Impact, sans-serif',
  2: '"Montserrat", sans-serif',
  3: '"Fredoka", sans-serif',
  4: '"Playfair Display", Georgia, serif',
  5: '"EB Garamond", Garamond, serif',
  6: '"Alfa Slab One", Georgia, serif',
  7: '"Rye", Georgia, serif',
  8: '"Space Mono", ui-monospace, monospace',
  9: '"Kaushan Script", cursive',
  10: '"Righteous", sans-serif',
  11: '"Orbitron", sans-serif',
  12: '"Stardos Stencil", Stencil, sans-serif',
};

export const FONT_WEIGHTS: Record<number, number> = {
  0: 600,
  1: 400,
  2: 400,
  3: 400,
  4: 400,
  5: 400,
  6: 400,
  7: 400,
  8: 400,
  9: 400,
  10: 400,
  11: 400,
  12: 400,
};

/** Short face description shown under each row in the font picker. */
export const FONT_DESCRIPTIONS: Record<number, string> = {
  0: "SemiBold · 600 · Industrial condensed sans",
  1: "Regular · 400 · Heavy impact display",
  2: "Regular / Bold · 400 / 700 · Modern geometric sans",
  3: "Regular / Bold · 400 / 700 · Friendly rounded sans",
  4: "Regular / Bold · 400 / 700 · Elegant high-contrast serif",
  5: "Regular / Bold · 400 / 700 · Classic old-style serif",
  6: "Regular · 400 · Bold slab display",
  7: "Regular · 400 · Western vintage",
  8: "Regular / Bold · 400 / 700 · Technical monospace",
  9: "Regular · 400 · Brush script signature",
  10: "Regular · 400 · Retro rounded display",
  11: "Regular / Bold · 400 / 700 · Sci-fi geometric",
  12: "Regular / Bold · 400 / 700 · Industrial stencil",
};

export const FONT_PICKER_TITLE = "Fonts";
export const FONT_PICKER_SEARCH = "Search fonts";
export const FONT_PICKER_EMPTY = "No fonts match your search";
export const FONT_PICKER_SAMPLE = "AaBbCcDdEeFfGgHhIiJjKkLlMmNn";
export const FONT_PICKER_CUSTOM_META = "Custom · Uploaded font";

export const FONT_WEIGHT_OPTIONS: readonly NumberOption[] = [
  { value: 0, label: "Auto (font default)" },
  { value: 100, label: "Thin · 100" },
  { value: 200, label: "ExtraLight · 200" },
  { value: 300, label: "Light · 300" },
  { value: 400, label: "Regular · 400" },
  { value: 500, label: "Medium · 500" },
  { value: 600, label: "SemiBold · 600" },
  { value: 700, label: "Bold · 700" },
  { value: 800, label: "ExtraBold · 800" },
  { value: 900, label: "Black · 900" },
];

export const TEXT_ALIGN_OPTIONS: readonly { value: TextAlign; label: string }[] = [
  { value: "Left", label: "Left" },
  { value: "Center", label: "Center" },
  { value: "Right", label: "Right" },
];

export const TEXT_TRANSFORM_OPTIONS: readonly { value: TextTransform; label: string }[] = [
  { value: "None", label: "Normal" },
  { value: "Uppercase", label: "UPPERCASE" },
  { value: "Lowercase", label: "lowercase" },
  { value: "Capitalize", label: "Capitalize" },
];

export const LABEL_LETTER_SPACING_MIN = -0.2;
export const LABEL_LETTER_SPACING_MAX = 1;
export const LABEL_LETTER_SPACING_DEFAULT = 0;
export const LABEL_LINE_HEIGHT_MIN = 0.5;
export const LABEL_LINE_HEIGHT_MAX = 3;
export const LABEL_LINE_HEIGHT_DEFAULT = 1.2;
export const LABEL_FONT_WEIGHT_MIN = 100;
export const LABEL_FONT_WEIGHT_MAX = 900;

export const LABEL_FONT_UPLOAD = "Upload font…";
export const LABEL_FONT_REPLACE = "Replace font…";
export const LABEL_FONT_REMOVE = "Remove custom font";
export const LABEL_FONT_CUSTOM = "Custom";

/* Inspector text --------------------------------------------------------- */

export const SECTION_PLACEMENT = "Placement";
export const SECTION_POSITION = "Position";
export const SECTION_ROTATION = "Rotation";
export const SECTION_MODEL = "Model";
export const SECTION_SIZE = "Size";
export const SECTION_BODY = "Body";
export const SECTION_POINTER = "Pointer";
export const SECTION_INDICATOR = "Indicator";
export const SECTION_DIAL_SCALE = "Dial scale";
export const SECTION_FADER_SCALE = "Fader scale";
export const SECTION_CAP = "Cap";
export const SECTION_RING = "Ring";
export const SECTION_FINISH = "Finish";
export const SECTION_COLOUR = "Colour";
export const SECTION_IMAGE = "Image";
export const SECTION_STATE = "State";
export const SECTION_TYPE = "Type";
export const SECTION_TYPOGRAPHY = "Typography";
export const SECTION_TEXT = "Text";
export const SECTION_FONT = "Font";
export const SECTION_FILL = "Fill";
export const SECTION_ENCLOSURE = "Enclosure";
export const SECTION_PROJECT = "Project";

export const INSPECTOR_PART_HINT =
  "Select a part on the canvas or in the outline to edit its hardware.";
export const INSPECTOR_MULTI_TITLE = "Multiple parts";
export const INSPECTOR_MULTI_HINT =
  "Box selection is active. Arrows nudge every selected part, Del removes them, Esc deselects.";
export const INSPECTOR_GROUP_TITLE = "Group";
export const INSPECTOR_GROUP_NAME = "Group name";
export const INSPECTOR_GROUP_VISIBLE = "Visible";
export const INSPECTOR_GROUP_LOCKED = "Locked";
export const INSPECTOR_GROUP_CONTENTS = "Contents";
export const INSPECTOR_GROUP_CONTENTS_HINT =
  "Deleting a group removes the folder and everything inside it.";
export const INSPECTOR_LAYERS_TITLE = "Multiple layers";
export const INSPECTOR_LAYERS_HINT =
  "Shift-click to select a range, Ctrl-click to toggle layers. Del removes the selected layers; deleting a folder removes its contents.";
export const INSPECTOR_PRESET_CUSTOM = "Custom";
export const INSPECTOR_EXPORT_LABEL = "Exports";
export const INSPECTOR_EXPORT_DESKTOP_ONLY =
  "Exports are available in the desktop application.";

/* Wrap dock -------------------------------------------------------------- */

export const WRAP_TITLE = "Wrap";
export const WRAP_EMPTY_META = "No artwork";
export const WRAP_EMPTY_TEXT =
  "Import any PNG, or drag one across the dashed box net to set what wraps where.";
export const WRAP_IMPORT = "Import PNG…";
export const WRAP_IMPORTING = "Importing…";
export const WRAP_REPLACE = "Replace";
export const WRAP_REMOVE = "Remove";
export const WRAP_HINT =
  "The dashed net is the unfolded enclosure: the lid sits in the middle and the four walls fold out around it. Preview and Cycles export share the same UVs.";
export const WRAP_MISSING = "Artwork file missing";
export const WRAP_FIT_LABEL = "Fit";
export const WRAP_ROTATION_LABEL = "Rotation";
export const WRAP_SIDES_LABEL = "Wrap sides";
export const WRAP_SIDES_HINT =
  "Let the unfolded wall flaps carry the artwork too; turn off to wrap only the lid.";
export const WRAP_ACTIVE_HINT =
  "Drag the image to line it up inside the dashed net; scroll or use Image size to resize it. Any PNG works — transparent pixels let the enclosure material show through.";
export const WRAP_EXPORT_BASE = "Export base PNG";
export const WRAP_EXPORT_BASE_BUSY = "Exporting…";
export const WRAP_EXPORT_BASE_HINT =
  "Download a dot-grid template of this enclosure's unfolded net to design an exact wrap.";
export const WRAP_EXPORT_BASE_SAVED = "Wrap base image exported.";
export const WRAP_RESET_POSITION = "Reset image";
export const WRAP_SCALE_LABEL = "Image size";
export const WRAP_DRAG_HINT = "Drag to move · scroll to resize";
export const WRAP_NET_FACES = {
  top: "TOP",
  back: "BACK",
  front: "FRONT",
  left: "LEFT",
  right: "RIGHT",
} as const;
export const WRAP_FIT_OPTIONS: readonly { value: ArtFit; label: string }[] = [
  { value: "Cover", label: "Cover · fill face, crop" },
  { value: "Contain", label: "Contain · show whole image" },
  { value: "Stretch", label: "Stretch · fill face" },
];
export const WRAP_ROTATION_OPTIONS: readonly { value: number; label: string }[] = [
  { value: 0, label: "0°" },
  { value: 90, label: "90° clockwise" },
  { value: 180, label: "180°" },
  { value: 270, label: "270° clockwise" },
];

/* Background layer ------------------------------------------------------- */

export const BACKGROUND_TITLE = "Background";
export const OUTLINE_BACKGROUND = BACKGROUND_TITLE;
export const SECTION_BACKDROP = "Backdrop";
export const SECTION_STUDIO_FLOOR = "Studio floor";
export const BACKGROUND_COLOR_LABEL = "Colour";
export const BACKGROUND_COLOR_HINT =
  "Solid colour, linear or radial gradient shared by the backdrop and studio floor; images take precedence.";
export const BACKGROUND_PRESET_LABEL = "Studio look";
export const BACKGROUND_FLOOR_LABEL = "Studio floor";
export const BACKGROUND_SHADOW_LABEL = "Cast shadow";
export const BACKGROUND_SUMMARY_COLOR = "Colour";
export const BACKGROUND_SUMMARY_GRADIENT = "Gradient";
export const BACKGROUND_SUMMARY_IMAGE = "Image";
export const BACKGROUND_SUMMARY_FLOOR = "Studio floor";
export const BACKGROUND_SUMMARY_NO_FLOOR = "No floor";
export const BACKGROUND_IMAGE_EMPTY =
  "Import a PNG to replace the colour backdrop and texture the studio floor.";
export const BACKGROUND_IMAGE_IMPORT = "Import PNG…";
export const BACKGROUND_IMAGE_IMPORTING = "Importing…";
export const BACKGROUND_IMAGE_REPLACE = "Replace";
export const BACKGROUND_IMAGE_REMOVE = "Remove";
export const BACKGROUND_IMAGE_MISSING = "Background image missing";
export const BACKGROUND_IMAGE_LOADING = "Loading…";
export const BACKGROUND_IMAGE_FIT_LABEL = "Fit";
export const BACKGROUND_IMAGE_HINT =
  "The image replaces the colour backdrop and textures the studio floor. Transparent pixels show the colour backdrop.";
export const BACKGROUND_FIT_OPTIONS: readonly { value: ArtFit; label: string }[] = [
  { value: "Cover", label: "Cover · fill frame, crop" },
  { value: "Contain", label: "Contain · show whole image" },
  { value: "Stretch", label: "Stretch · fill frame" },
];

/* Canvas hints ----------------------------------------------------------- */

export const STAGE_RESET_VIEW = "Reset view";
export const STAGE_RESET_VIEW_HINT = "Return the 3D preview to the default angled view";
export const STAGE_ORTHO = "Ortho";
export const STAGE_ORTHO_HINT = "Toggle orthographic projection in the 3D preview";
export const CANVAS_RENDERING = "Rendering preview…";
export const CANVAS_FAST_LABEL = "Pedal fast layout — drag parts to move";
export const STAGE_FAST_LIVE = "Live";
export const STAGE_FAST_LIVE_HINT = "Fast SVG layout — no rasterizer prerender";
export const STAGE_PREVIEW = "Preview 3D";
export const STAGE_PREVIEW_LOADING = "Rendering preview…";
export const STAGE_PREVIEW_CLOSE = "Close preview";
export const STAGE_PREVIEW_HINT = "Render a 3D preview once on demand (not live)";
export const STAGE_PREVIEW_TITLE = "3D preview";
export const STAGE_GRID_RULER = "Grid";
export const STAGE_GRID_RULER_HINT =
  "Toggle the millimetre grid and X / Y border rulers on the preview (G)";
export const STAGE_SNAP = "Snap";
export const STAGE_SNAP_HINT =
  "Smart snapping: align, angle and equal spacing (S) — hold Alt to bypass, Shift to lock an axis";

/* Status bar ------------------------------------------------------------- */

export const STATUS_BAKE_FALLBACK = "Baking with Cycles…";
export const STATUS_PREVIEW_PREFIX = "Preview";
export const BLENDER_READY = "Blender ready";
export const BLENDER_MISSING = "Blender not found";
export const OPEN_EXPORT_FOLDER = "Open export folder";
export const OPEN_PREVIEW = "Open preview";

/* Export dialog ---------------------------------------------------------- */

export const DESKTOP_ONLY_EXPORT =
  "Path-traced export runs in the desktop application.";
export const EXPORT_TITLE = "Export bundle with Cycles";
export const EXPORT_SUBTITLE = "Headless Blender Cycles render";
export const EXPORT_INTRO =
  "Path-traces the final faceplate, knob filmstrips, switch sprites, hero render and layout JSON in Blender (headless, GPU when available).";
export const EXPORT_BROWSER_NOTICE =
  "Path-traced export runs in the desktop application. It is not available in the browser preview.";
export const EXPORT_FOLDER_LABEL = "Export folder";
export const EXPORT_FOLDER_NOTE =
  "A project-named bundle folder is created inside the selected folder and replaced when the export finishes.";
export const EXPORT_FOLDER_CHOOSE = "Choose folder…";
export const EXPORT_FOLDER_CHOOSE_HINT = "Choose where the export bundle is created";
export const EXPORT_FOLDER_DEFAULT = "Use default";
export const EXPORT_FOLDER_DEFAULT_HINT =
  "Return to the default PedalForge exports folder";
export const EXPORT_RUNNING_NOTE =
  "You can close this dialog — the export keeps running.";
export const EXPORT_STARTING = "Starting Blender…";
export const EXPORT_WAITING = "Waiting for Blender to report progress…";
export const EXPORT_CHECKING = "Checking Blender…";
export const EXPORT_COMPLETE_TITLE = "Export complete";
export const EXPORT_FAILED_TITLE = "Export failed";
export const EXPORT_CANCELLED_TITLE = "Export cancelled.";
export const EXPORT_EMPTY_LOG = "The export failed without an error message.";
export const EXPORT_NO_FILES = "No files were reported.";
export const EXPORT_ELAPSED_LABEL = "Elapsed";
export const EXPORT_ESTIMATE_LABEL = "Estimated time";
export const EXPORT_ESTIMATE_HINT =
  "Rough estimate from the render size, quality and visible parts. Actual time depends on your GPU and CPU.";
export const EXPORT_OPEN_PREFERENCES = "Open Preferences";
export const EXPORT_BLENDER_HINT =
  "Install Blender 4.5 or later and set its path in Preferences.";
export const EXPORT_START = "Start export";
export const EXPORT_CANCEL = "Cancel export";
export const EXPORT_CANCELLING = "Cancelling…";
export const EXPORT_RETRY = "Retry";
export const EXPORT_COPY_LOG = "Copy log";
export const EXPORT_COPIED = "Copied";
export const EXPORT_CLOSE = "Close";
export const EXPORT_FILES_SUMMARY = "Files";

/* Preferences dialog ----------------------------------------------------- */

export const SETTINGS_TITLE = "Preferences";
export const SETTINGS_BLENDER_LABEL = "Blender executable";
export const SETTINGS_BLENDER_PLACEHOLDER = "Auto-discover Blender 4.5+";
export const SETTINGS_BLENDER_HINT = "Leave empty to auto-discover Blender 4.5+.";
export const SETTINGS_BLENDER_FOUND = "Blender found";
export const SETTINGS_BLENDER_MISSING_HINT =
  "Install Blender 4.5 or later, or set its path above.";
export const SETTINGS_EXPORT_LABEL = "Export folder";
export const SETTINGS_EXPORT_PLACEHOLDER = "~/PedalForge/exports";
export const SETTINGS_EXPORT_HINT = "Leave empty to use the default.";
export const SETTINGS_CURRENT_EXPORT = "Current export folder";
export const SETTINGS_PROJECTION_LABEL = "Render projection";
export const SETTINGS_PROJECTION_HINT =
  "Camera projection used by the Cycles faceplate, sprites and hero render.";
export const SETTINGS_PROJECTION_PERSPECTIVE = "Perspective";
export const SETTINGS_PROJECTION_ORTHOGRAPHIC = "Orthographic";
export const EXPORT_PROJECTION_LABEL = "Render projection";
export const EXPORT_ORIENTATION_LABEL = "Render orientation";
export const EXPORT_ORIENTATION_NOTE =
  "Drag the outline or type Yaw/Pitch to orbit the hero camera; faceplate, sprites and filmstrips keep the canonical 3/4 view. Projection applies to every Cycles shot.";
export const EXPORT_ORIENTATION_RESET = "Reset";
export const EXPORT_ORIENTATION_RESET_HINT =
  "Return the hero render camera to the default angled view";
export const EXPORT_ORIENTATION_USE_VIEW = "Use current view";
export const EXPORT_ORIENTATION_USE_VIEW_HINT =
  "Copy the current 3D preview orbit into the hero render";
export const EXPORT_YAW_LABEL = "Yaw";
export const EXPORT_PITCH_LABEL = "Pitch";
export const EXPORT_SIZE_LABEL = "Export image size";
export const EXPORT_SIZE_NOTE =
  "Pixel dimensions of pedal-hero.png; the faceplate, sprites and filmstrips scale by the same factor (presets: 0.5×, 1×, 2×, 3×; custom sizes use width ÷ 1200).";
export const EXPORT_SIZE_WIDTH_LABEL = "Width";
export const EXPORT_SIZE_HEIGHT_LABEL = "Height";
export const EXPORT_SIZE_UNIT = "px";
export const EXPORT_SIZE_PRESETS = [
  { value: "draft", width: 600, height: 450, label: "600×450" },
  { value: "standard", width: 1200, height: 900, label: "1200×900" },
  { value: "high", width: 2400, height: 1800, label: "2400×1800" },
  { value: "print", width: 3600, height: 2700, label: "3600×2700" },
] as const;
export const EXPORT_QUALITY_LABEL = "Render quality";
export const EXPORT_QUALITY_NOTE =
  "Cycles samples for every PNG pass. Draft is fastest; High is cleanest.";
export const EXPORT_BACKGROUND_LABEL = "Include background";
export const EXPORT_BACKGROUND_NOTE =
  "Render the studio backdrop and floor as a separate background.png asset and into the hero image. Faceplate, sprites and filmstrips stay transparent.";
export const EXPORT_BACKGROUND_HIDDEN_NOTE =
  "The Background layer is hidden, so no background asset is rendered and the hero image stays transparent.";
export const EXPORT_QUALITY_DRAFT = "Draft";
export const EXPORT_QUALITY_STANDARD = "Standard";
export const EXPORT_QUALITY_HIGH = "High";
export const SETTINGS_SAVED = "Preferences saved";
export const SETTINGS_CANCEL = "Cancel";
export const SETTINGS_SAVE = "Save";

/* Shortcuts dialog ------------------------------------------------------- */

export interface ShortcutEntry {
  keys: readonly string[];
  label: string;
}

export interface ShortcutGroup {
  title: string;
  entries: readonly ShortcutEntry[];
}

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: "Editing",
    entries: [
      { keys: ["Arrows"], label: "Nudge selection 0.5 mm (Shift: 2 mm)" },
      { keys: ["←", "→"], label: "Adjust selected knob or slider (Shift: coarse)" },
      { keys: ["Wheel"], label: "Adjust selected knob or slider" },
      { keys: ["Space"], label: "Toggle selected switch, LED or footswitch" },
      { keys: ["Del"], label: "Remove selected part or label" },
      { keys: ["Esc"], label: "Deselect (return to enclosure)" },
      { keys: ["Ctrl", "C"], label: "Copy selected part" },
      { keys: ["Ctrl", "V"], label: "Paste copied part" },
      { keys: ["Ctrl", "G"], label: "Group selection as one part" },
      { keys: ["Ctrl", "Shift", "G"], label: "Ungroup selection" },
      { keys: ["Ctrl", "Z"], label: "Undo" },
      { keys: ["Ctrl", "Shift", "Z"], label: "Redo" },
      { keys: ["Ctrl", "D"], label: "Duplicate selected part" },
      { keys: ["Ctrl", "A"], label: "Quick-add part at the pointer" },
      { keys: ["Shift", "drag"], label: "Lock drag to horizontal or vertical axis" },
      { keys: ["Alt", "drag"], label: "Temporarily bypass snapping" },
      { keys: ["Alt", "click"], label: "Select the exact layer inside a part group" },
    ],
  },
  {
    title: "View",
    entries: [
      { keys: ["2"], label: "3D Preview" },
      { keys: ["3"], label: "Fast · Edit" },
      { keys: ["Tab"], label: "Switch Fast · Edit / 3D Preview" },
      { keys: ["V"], label: "Switch view" },
      { keys: ["Ctrl", "R"], label: "Reset 3D view" },
      { keys: ["G"], label: "Toggle grid ruler" },
      { keys: ["S"], label: "Toggle smart snapping" },
      { keys: ["0"], label: "Fit preview to view" },
      { keys: ["Ctrl", "+"], label: "Zoom in" },
      { keys: ["Ctrl", "-"], label: "Zoom out" },
      { keys: ["Ctrl", "/"], label: "Keyboard shortcuts" },
    ],
  },
  {
    title: "File",
    entries: [
      { keys: ["Ctrl", "N"], label: "New project" },
      { keys: ["Ctrl", "O"], label: "Open project…" },
      { keys: ["Ctrl", "S"], label: "Save project" },
      { keys: ["Ctrl", "Shift", "S"], label: "Save project as…" },
      { keys: ["Ctrl", "E"], label: "Export bundle with Cycles…" },
    ],
  },
];

export const SHORTCUTS_TITLE = "Keyboard shortcuts";
export const SHORTCUTS_HINT = "Press Ctrl+/ or ? at any time to reopen this list.";

/* About dialog ----------------------------------------------------------- */

export const ABOUT_TITLE = "About Pedal Forge";
export const ABOUT_VERSION_LABEL = "Version";
export const ABOUT_EXPORT_LABEL = "Export folder";
export const ABOUT_BLENDER_LABEL = "Blender";
export const ABOUT_PREVIEW_LABEL = "Preview";
export const ABOUT_NOT_CONFIGURED = "Not configured";

/* New project template picker -------------------------------------------- */

export const NEW_PROJECT_TITLE = "New project";
export const NEW_PROJECT_SUBTITLE = "Choose a pedal template, or start with an empty enclosure.";
export const NEW_PROJECT_NOTE = "Every template stays fully editable.";
export const NEW_PROJECT_CANCEL = "Cancel";
export const NEW_PROJECT_LOADING = "Loading templates…";
export const NEW_PROJECT_PREVIEW_LOADING = "Rendering preview…";
export const NEW_PROJECT_PREVIEW_FAILED = "Preview unavailable";
export const NEW_PROJECT_BLANK_NAME = "Blank · 1590B";
export const NEW_PROJECT_BLANK_DESCRIPTION =
  "An empty 1590B enclosure — add only the parts and labels you need.";

/* Misc ------------------------------------------------------------------- */

export const ADD_PART_TITLE = "Add part";
export const OUTLINE_TITLE = "Outline";
export const INSPECTOR_TITLE = "Inspector";
export const PREVIEW_TITLE = "Preview";
export const OUTLINE_EMPTY_PARTS = "No parts yet — add one above.";
export const OUTLINE_EMPTY_LABELS = "No labels yet.";
export const OUTLINE_LIGHTS = "Scene lights";
export const OUTLINE_EMPTY_LIGHTS = "No lights yet — add a light to illuminate the pedal.";
export const SECTION_LIGHT = "Light";
export const SECTION_TRANSFORM = "Transform";
export const OUTLINE_EMPTY_LABEL_TEXT = "Empty label";
export const OUTLINE_ENCLOSURE = "Enclosure";
export const UNSAVED_LABEL = "Unsaved";

/* Layers panel ----------------------------------------------------------- */

export const LAYERS_TITLE = "Layers";
export const LAYERS_NEW_GROUP = "New group";
export const LAYERS_NEW_GROUP_INSIDE = "New group inside";
export const LAYERS_GROUP_IN_NEW = "Group in new folder";
export const LAYERS_PART_GROUP_BADGE = "Part";
export const LAYERS_PART_GROUP_TITLE = "Part group";
export const LAYERS_MOVE_TOP_LEVEL = "Move to top level";
export const LAYERS_UNGROUP = "Ungroup";
export const LAYERS_RENAME = "Rename";
export const LAYERS_DUPLICATE = "Duplicate";
export const LAYERS_DELETE = "Delete";
export const LAYERS_DELETE_GROUP = "Delete group and contents";
export const LAYERS_COLOR_TAG = "Color tag";
export const LAYERS_ROOT_DROP = "Drop to move to top level";
export const LAYERS_EMPTY = "No layers yet — add a part above.";
export const LAYERS_HIDE = "Hide";
export const LAYERS_SHOW = "Show";
export const LAYERS_LOCK = "Lock";
export const LAYERS_UNLOCK = "Unlock";
export const LAYERS_HIDDEN_BY_GROUP = "Hidden by a group";
export const LAYERS_LOCKED_BANNER_TITLE = "Layer locked";
export const LAYERS_LOCKED_BANNER_DETAIL =
  "Unlock this layer in the Layers panel to edit it.";
export const LAYERS_LOCKED_GROUP_TITLE = "Locked by a group";
export const LAYERS_LOCKED_GROUP_DETAIL =
  "Unlock the parent group in the Layers panel to edit this layer.";
export const LAYERS_UNLOCK_ACTION = "Unlock";
export const LAYERS_UNLOCK_GROUP_ACTION = "Unlock group";
