import { useEffect, useState, type ReactNode } from "react";
import clsx from "clsx";
import { useAppStore } from "@/state/store";
import { commandHint } from "@/lib/commands";
import { componentDef } from "@/lib/components";
import { ipc } from "@/lib/ipc";
import { rgbCss, toErrorMessage } from "@/lib/format";
import { gradientFromPaint, gradientPaintFromGradient } from "@/lib/gradient";
import { jackWall } from "@/lib/jackPlacement";
import {
  LAYER_COLOR_LABELS,
  LAYER_COLOR_SWATCHES,
  countNodeItems,
  findGroup,
  findLayerNode,
  lockedAncestorGroupId,
  selectionTargets,
} from "@/lib/layers";
import {
  BACKGROUND_PRESETS,
  backgroundPaintGradient,
  backgroundSummary,
  paintToBackgroundGradient,
  resolveBackground,
} from "@/lib/background";
import { LED_COLOR_CUSTOM, ledColorPreset, matchLedColorPreset } from "@/lib/ledColors";
import { matchMaterialPreset, materialPreset } from "@/lib/materials";
import {
  BACKGROUND_COLOR_HINT,
  BACKGROUND_COLOR_LABEL,
  BACKGROUND_FIT_OPTIONS,
  BACKGROUND_FLOOR_LABEL,
  BACKGROUND_IMAGE_EMPTY,
  BACKGROUND_IMAGE_FIT_LABEL,
  BACKGROUND_IMAGE_HINT,
  BACKGROUND_IMAGE_IMPORT,
  BACKGROUND_IMAGE_IMPORTING,
  BACKGROUND_IMAGE_LOADING,
  BACKGROUND_IMAGE_MISSING,
  BACKGROUND_IMAGE_REMOVE,
  BACKGROUND_IMAGE_REPLACE,
  BACKGROUND_PRESET_LABEL,
  BACKGROUND_SHADOW_LABEL,
  BACKGROUND_TITLE,
  COMPONENT_EMBED_HINT,
  COMPONENT_EMBED_LABEL,
  COMPONENT_EMBED_UNIT,
  FONT_OPTIONS,
  FONT_WEIGHT_OPTIONS,
  INSPECTOR_EXPORT_DESKTOP_ONLY,
  INSPECTOR_EXPORT_LABEL,
  INSPECTOR_GROUP_CONTENTS,
  INSPECTOR_GROUP_CONTENTS_HINT,
  INSPECTOR_GROUP_LOCKED,
  INSPECTOR_GROUP_NAME,
  INSPECTOR_GROUP_TITLE,
  INSPECTOR_GROUP_VISIBLE,
  INSPECTOR_LAYERS_HINT,
  INSPECTOR_LAYERS_TITLE,
  INSPECTOR_MULTI_HINT,
  INSPECTOR_MULTI_TITLE,
  INSPECTOR_PART_HINT,
  INSPECTOR_TITLE,
  JACK_SIDE_OPTIONS,
  KIND_LABELS,
  KNOB_STYLE_OPTIONS,
  LABEL_FONT_REMOVE,
  LABEL_FONT_REPLACE,
  LABEL_FONT_UPLOAD,
  LABEL_LETTER_SPACING_DEFAULT,
  LABEL_LETTER_SPACING_MAX,
  LABEL_LETTER_SPACING_MIN,
  LABEL_LINE_HEIGHT_DEFAULT,
  LABEL_LINE_HEIGHT_MAX,
  LABEL_LINE_HEIGHT_MIN,
  LAYERS_DELETE_GROUP,
  LAYERS_LOCKED_BANNER_DETAIL,
  LAYERS_LOCKED_BANNER_TITLE,
  LAYERS_LOCKED_GROUP_DETAIL,
  LAYERS_LOCKED_GROUP_TITLE,
  LAYERS_PART_GROUP_TITLE,
  LAYERS_UNGROUP,
  LAYERS_UNLOCK_ACTION,
  LAYERS_UNLOCK_GROUP_ACTION,
  LIGHT_KIND_HINTS,
  LIGHT_KIND_LABELS,
  LIGHT_KIND_OPTIONS,
  MATERIAL_FIXED_COLOR_HINT,
  MATERIAL_USES_COLOR,
  SECTION_BACKDROP,
  SECTION_BODY,
  SECTION_CAP,
  SECTION_COLOUR,
  SECTION_DIAL_SCALE,
  SECTION_ENCLOSURE,
  SECTION_FADER_SCALE,
  SECTION_FILL,
  SECTION_FINISH,
  SECTION_IMAGE,
  SECTION_INDICATOR,
  SECTION_LIGHT,
  SECTION_MODEL,
  SECTION_PLACEMENT,
  SECTION_POINTER,
  SECTION_POSITION,
  SECTION_PROJECT,
  SECTION_ROTATION,
  SECTION_RING,
  SECTION_SIZE,
  SECTION_STATE,
  SECTION_STUDIO_FLOOR,
  SECTION_TRANSFORM,
  SECTION_TYPOGRAPHY,
  TEXT_ALIGN_OPTIONS,
  TEXT_TRANSFORM_OPTIONS,
  TOGGLE_STYLE_OPTIONS,
} from "@/lib/labels";
import { ensureCustomFont } from "@/lib/customFonts";
import type {
  Action,
  BackgroundGradient,
  BackgroundPatch,
  EnclosureArt,
  EnclosureArtPatch,
  EnclosurePatch,
  Gradient,
  GradientSlot,
  Label,
  LabelPatch,
  LayerGroup,
  LayerGroupPatch,
  LayerRef,
  Light,
  LightKind,
  LightPatch,
  Part,
  PartPatch,
  Rgb,
  Selection,
  TextAlign,
} from "@/lib/types";
import {
  Button,
  ColorField,
  Field,
  NumberField,
  Segmented,
  SelectField,
  SliderField,
  Switch,
  TextAreaField,
  TextField,
} from "./ui";
import { EnclosureMaterialGrid } from "./EnclosureMaterialGrid";
import { EnclosurePresetGrid } from "./EnclosurePresetGrid";
import { FontList } from "./FontList";
import { HardwareFinishGrid } from "./HardwareFinishGrid";
import { HardwareModelGrid } from "./HardwareModelGrid";
import { LedColorPresetGrid } from "./LedColorPresetGrid";
import { MaterialPresetGrid } from "./MaterialPresetGrid";
import { DialScaleGrid, FaderScaleGrid, IndicatorStyleGrid } from "./StylePreviewGrids";
import {
  IconArea,
  IconBox,
  IconCopy,
  IconCrosshair,
  IconDroplet,
  IconFolder,
  IconHorizon,
  IconImage,
  IconLabel,
  IconLayers,
  IconLight,
  IconLock,
  IconMove,
  IconPalette,
  IconReset,
  IconRuler,
  IconSliders,
  IconSpot,
  IconSun,
  IconTrash,
  IconType,
  IconUngroup,
  IconUnlock,
  IconUpload,
  IconWarning,
  IconX,
  PartIcon,
} from "./icons";

/* Small inspector building blocks ----------------------------------------- */

const SECTION_ICONS: Record<string, ReactNode> = {
  [SECTION_PLACEMENT]: <IconCrosshair size={12} />,
  [SECTION_POSITION]: <IconCrosshair size={12} />,
  [SECTION_ROTATION]: <IconMove size={12} />,
  [SECTION_MODEL]: <IconBox size={12} />,
  [SECTION_SIZE]: <IconRuler size={12} />,
  [SECTION_BODY]: <IconSliders size={12} />,
  [SECTION_POINTER]: <IconMove size={12} />,
  [SECTION_INDICATOR]: <IconCrosshair size={12} />,
  [SECTION_DIAL_SCALE]: <IconRuler size={12} />,
  [SECTION_FADER_SCALE]: <IconRuler size={12} />,
  [SECTION_CAP]: <IconBox size={12} />,
  [SECTION_RING]: <IconDroplet size={12} />,
  [SECTION_FINISH]: <IconPalette size={12} />,
  [SECTION_COLOUR]: <IconDroplet size={12} />,
  [SECTION_IMAGE]: <IconImage size={12} />,
  [SECTION_STATE]: <IconSliders size={12} />,
  [SECTION_TYPOGRAPHY]: <IconType size={12} />,
  [SECTION_FILL]: <IconDroplet size={12} />,
  [SECTION_LIGHT]: <IconLight size={12} />,
  [SECTION_TRANSFORM]: <IconMove size={12} />,
  [INSPECTOR_GROUP_TITLE]: <IconFolder size={12} />,
  [LAYERS_PART_GROUP_TITLE]: <IconBox size={12} />,
  [INSPECTOR_GROUP_CONTENTS]: <IconFolder size={12} />,
  [INSPECTOR_LAYERS_TITLE]: <IconLayers size={12} />,
  [SECTION_ENCLOSURE]: <IconBox size={12} />,
  [SECTION_PROJECT]: <IconFolder size={12} />,
  [SECTION_BACKDROP]: <IconImage size={12} />,
  [SECTION_STUDIO_FLOOR]: <IconHorizon size={12} />,
  [INSPECTOR_MULTI_TITLE]: <IconBox size={12} />,
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  const icon = SECTION_ICONS[title];
  return (
    <section className="inspector-section">
      <h3 className="inspector-section-title">
        {icon && (
          <span className="inspector-section-icon" aria-hidden="true">
            {icon}
          </span>
        )}
        {title}
      </h3>
      <div className="inspector-section-body">{children}</div>
    </section>
  );
}

function LabeledNumber({
  label,
  value,
  onCommit,
  min,
  max,
  step,
  decimals,
  suffix,
  ariaLabel,
  className,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  suffix?: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <Field label={label} className={className}>
      <NumberField
        value={value}
        onCommit={onCommit}
        min={min}
        max={max}
        step={step}
        decimals={decimals}
        suffix={suffix}
        ariaLabel={ariaLabel ?? label}
      />
    </Field>
  );
}

/**
 * A slider bound to the store: dragging is one history gesture, while typing
 * a number or nudging the range with the keyboard commits as a coalesced edit.
 */
function InspectorSlider({
  label,
  value,
  min,
  max,
  step,
  unit,
  decimals = 0,
  coalesceKey,
  build,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  decimals?: number;
  coalesceKey: string;
  build: (value: number) => Action;
}) {
  return (
    <SliderField
      label={label}
      value={value}
      min={min}
      max={max}
      step={step}
      unit={unit}
      decimals={decimals}
      onGestureStart={() => useAppStore.getState().beginGesture()}
      onGestureChange={(next) => {
        void useAppStore.getState().gestureAction(build(next));
      }}
      onGestureEnd={() => {
        void useAppStore.getState().endGesture();
      }}
      onCommit={(next) => {
        void useAppStore.getState().dispatch(build(next), { coalesce: coalesceKey });
      }}
    />
  );
}

/** Colour + PBR surface controls with common metal/plastic presets. */
function MaterialControls({
  label,
  partId,
  field,
  color,
  gradient,
  onGradientChange,
  metallic,
  roughness,
  update,
}: {
  label: string;
  partId: number;
  field: "color" | "aux";
  color: Rgb;
  gradient?: Gradient | null;
  onGradientChange: (gradient: Gradient | null) => void;
  metallic: number;
  roughness: number;
  update: (patch: PartPatch, coalesce?: string) => void;
}) {
  const presetId = matchMaterialPreset(color, metallic, roughness);
  const applyPreset = (id: string): void => {
    const preset = materialPreset(id);
    if (!preset) {
      return;
    }
    if (gradient) {
      onGradientChange(null);
    }
    update(
      field === "color"
        ? {
            color: preset.color,
            color_metallic: preset.metallic,
            color_roughness: preset.roughness,
          }
        : {
            aux_color: preset.color,
            aux_metallic: preset.metallic,
            aux_roughness: preset.roughness,
          },
    );
  };
  return (
    <>
      <MaterialPresetGrid label={label} value={presetId} onChange={applyPreset} />
      <ColorField
        label={label}
        value={color}
        gradient={gradientPaintFromGradient(gradient)}
        onGradientChange={(paint) => onGradientChange(gradientFromPaint(paint))}
        onChange={(next) =>
          update(
            field === "color" ? { color: next } : { aux_color: next },
            `part:${partId}:${field}:color`,
          )
        }
      />
      <InspectorSlider
        label="Metallic"
        value={Math.round(metallic * 100)}
        min={0}
        max={100}
        step={1}
        unit="%"
        decimals={0}
        coalesceKey={`part:${partId}:${field}:metallic`}
        build={(value) => ({
          type: "updatePart",
          id: partId,
          patch:
            field === "color" ? { color_metallic: value / 100 } : { aux_metallic: value / 100 },
        })}
      />
      <InspectorSlider
        label="Roughness"
        value={Math.round(roughness * 100)}
        min={0}
        max={100}
        step={1}
        unit="%"
        decimals={0}
        coalesceKey={`part:${partId}:${field}:roughness`}
        build={(value) => ({
          type: "updatePart",
          id: partId,
          patch:
            field === "color" ? { color_roughness: value / 100 } : { aux_roughness: value / 100 },
        })}
      />
    </>
  );
}

function ResetSizeButtons({
  onResetSize,
  onResetAllSizes,
}: {
  onResetSize: () => void;
  onResetAllSizes: () => void;
}) {
  return (
    <div className="field-grid-2">
      <Button
        variant="ghost"
        size="sm"
        icon={<IconReset size={13} />}
        onClick={onResetSize}
        title="Reset this part's size to the default"
      >
        Reset size
      </Button>
      <Button
        variant="ghost"
        size="sm"
        icon={<IconReset size={13} />}
        onClick={onResetAllSizes}
        title="Reset every part's size to the default"
      >
        Reset all sizes
      </Button>
    </div>
  );
}

/* Part inspector ---------------------------------------------------------- */

function PartInspector({ part }: { part: Part }) {
  const id = part.id;
  const enclosure = useAppStore((s) => s.project?.enclosure);
  const jackAlongAxis: "x" | "z" =
    part.kind === "Jack" &&
    enclosure &&
    (jackWall(part, enclosure) === "top" || jackWall(part, enclosure) === "bottom")
      ? "x"
      : "z";
  const comp = part.component ? componentDef(part.component) : undefined;
  const hasComponent = comp !== undefined;
  const componentSelectable =
    part.kind === "Knob" ||
    part.kind === "Toggle" ||
    part.kind === "Led" ||
    part.kind === "Footswitch" ||
    part.kind === "Slider";

  const update = (patch: PartPatch, coalesce?: string): void => {
    void useAppStore
      .getState()
      .dispatch({ type: "updatePart", id, patch }, coalesce ? { coalesce } : undefined);
  };

  const setComponent = (component: string): void => {
    void useAppStore.getState().dispatch({ type: "setComponent", id, component });
  };

  const setGradient = (slot: GradientSlot, gradient: Gradient | null): void => {
    void useAppStore
      .getState()
      .dispatch(
        { type: "setPartGradient", id, slot, gradient },
        { coalesce: `part:${id}:${slot}:gradient` },
      );
  };

  const resetSize = (): void => {
    void useAppStore.getState().dispatch({ type: "resetPartSize", id });
  };
  const resetAllSizes = (): void => {
    void useAppStore.getState().dispatch({ type: "resetAllSizes" });
  };

  const replaceAssetImage = (): void => {
    ipc
      .pickAssetPath()
      .then((path) => {
        if (path) {
          return useAppStore.getState().dispatch({ type: "replaceAsset", id, path });
        }
        return undefined;
      })
      .catch((error: unknown) => {
        useAppStore
          .getState()
          .setStatus(
            "error",
            error instanceof Error ? error.message : "Could not import asset",
          );
      });
  };

  const commitName = (value: string): boolean => {
    const name = value.trim().slice(0, 80);
    if (!name) {
      return false;
    }
    if (name !== part.name) {
      update({ name }, `part:${id}:name`);
      return true;
    }
    return name === value;
  };

  return (
    <div className="inspector-content">
      <div className="inspector-head">
        <span className="inspector-tile">
          <PartIcon kind={part.kind} size={20} />
        </span>
        <div className="inspector-head-main">
          <TextField
            value={part.name}
            onCommit={commitName}
            maxLength={80}
            ariaLabel="Part name"
            placeholder="Part name"
          />
          <span className="inspector-sub">{KIND_LABELS[part.kind]}</span>
        </div>
      </div>

      {(part.kind === "Knob" || part.kind === "Slider") && (
        <Section title={SECTION_STATE}>
          <InspectorSlider
            label="Value"
            value={Math.round(part.value * 100)}
            min={0}
            max={100}
            step={1}
            unit="%"
            decimals={0}
            coalesceKey={`part:${id}:value`}
            build={(value) => ({ type: "updatePart", id, patch: { value: value / 100 } })}
          />
        </Section>
      )}

      {part.kind === "Toggle" && (
        <Section title={SECTION_STATE}>
          <Switch
            label="Tilted right"
            checked={part.on}
            onChange={(on) => update({ on })}
          />
        </Section>
      )}

      {part.kind === "Led" && (
        <Section title={SECTION_STATE}>
          <Switch label="Lit" checked={part.on} onChange={(on) => update({ on })} />
        </Section>
      )}

      {part.kind === "Footswitch" && (
        <Section title={SECTION_STATE}>
          <Switch label="Pressed" checked={part.on} onChange={(on) => update({ on })} />
        </Section>
      )}

      {(part.kind === "Knob" ||
        part.kind === "Slider" ||
        part.kind === "Toggle" ||
        part.kind === "Led" ||
        part.kind === "Footswitch" ||
        part.kind === "Asset") && (
        <Section title={SECTION_SIZE}>
          {part.kind === "Knob" && !hasComponent && (
            <InspectorSlider
              label="Diameter"
              value={part.size}
              min={10}
              max={28}
              step={0.5}
              unit="mm"
              decimals={1}
              coalesceKey={`part:${id}:size`}
              build={(value) => ({ type: "updatePart", id, patch: { size: value } })}
            />
          )}
          {part.kind === "Knob" && hasComponent && (
            <InspectorSlider
              label="Scale"
              value={Math.round(part.scale * 100)}
              min={50}
              max={200}
              step={1}
              unit="%"
              decimals={0}
              coalesceKey={`part:${id}:scale`}
              build={(value) => ({ type: "updatePart", id, patch: { scale: value / 100 } })}
            />
          )}
          {part.kind === "Slider" && (
            <InspectorSlider
              label="Scale"
              value={Math.round(part.scale * 100)}
              min={50}
              max={200}
              step={1}
              unit="%"
              decimals={0}
              coalesceKey={`part:${id}:scale`}
              build={(value) => ({ type: "updatePart", id, patch: { scale: value / 100 } })}
            />
          )}
          {part.kind === "Toggle" && (
            <InspectorSlider
              label="Scale"
              value={Math.round(part.scale * 100)}
              min={50}
              max={200}
              step={1}
              unit="%"
              decimals={0}
              coalesceKey={`part:${id}:scale`}
              build={(value) => ({ type: "updatePart", id, patch: { scale: value / 100 } })}
            />
          )}
          {part.kind === "Led" && !hasComponent && (
            <InspectorSlider
              label="Size"
              value={part.size}
              min={4}
              max={12}
              step={0.5}
              unit="mm"
              decimals={1}
              coalesceKey={`part:${id}:size`}
              build={(value) => ({ type: "updatePart", id, patch: { size: value } })}
            />
          )}
          {part.kind === "Led" && hasComponent && (
            <InspectorSlider
              label="Scale"
              value={Math.round(part.scale * 100)}
              min={50}
              max={200}
              step={1}
              unit="%"
              decimals={0}
              coalesceKey={`part:${id}:scale`}
              build={(value) => ({ type: "updatePart", id, patch: { scale: value / 100 } })}
            />
          )}
          {part.kind === "Footswitch" && (
            <InspectorSlider
              label="Scale"
              value={Math.round(part.scale * 100)}
              min={50}
              max={200}
              step={1}
              unit="%"
              decimals={0}
              coalesceKey={`part:${id}:scale`}
              build={(value) => ({ type: "updatePart", id, patch: { scale: value / 100 } })}
            />
          )}
          {part.kind === "Asset" && (
            <InspectorSlider
              label="Height"
              value={part.size}
              min={2}
              max={40}
              step={0.5}
              unit="mm"
              decimals={1}
              coalesceKey={`part:${id}:size`}
              build={(value) => ({ type: "updatePart", id, patch: { size: value } })}
            />
          )}
          <ResetSizeButtons onResetSize={resetSize} onResetAllSizes={resetAllSizes} />
        </Section>
      )}

      <Section title={SECTION_ROTATION}>
        <LabeledNumber
          label="Rotation"
          value={part.rotation}
          onCommit={(rotation) =>
            update(
              { rotation: (((rotation + 180) % 360) + 360) % 360 - 180 },
              `part:${id}:rotation`,
            )
          }
          min={-180}
          max={180}
          step={15}
          decimals={1}
          suffix="°"
          ariaLabel="Part rotation"
        />
      </Section>

      <Section title={SECTION_POSITION}>
        {part.kind === "Jack" ? (
          <LabeledNumber
            label="Position along side"
            value={jackAlongAxis === "x" ? part.x : part.z}
            onCommit={(value) =>
              update({ [jackAlongAxis]: value }, `part:${id}:${jackAlongAxis}`)
            }
            step={0.5}
            decimals={2}
            suffix="mm"
            ariaLabel={`Position along side (${jackAlongAxis.toUpperCase()})`}
          />
        ) : (
          <div className="field-grid-2">
            <LabeledNumber
              label="X"
              value={part.x}
              onCommit={(value) => update({ x: value }, `part:${id}:x`)}
              step={0.5}
              decimals={2}
              suffix="mm"
              ariaLabel="Position X"
            />
            <LabeledNumber
              label="Z"
              value={part.z}
              onCommit={(value) => update({ z: value }, `part:${id}:z`)}
              step={0.5}
              decimals={2}
              suffix="mm"
              ariaLabel="Position Z"
            />
          </div>
        )}
        {part.kind === "Jack" && (
          <Field label="Side">
            <Segmented<number>
              block
              ariaLabel="Jack side"
              options={JACK_SIDE_OPTIONS.map((option) => ({
                value: option.value,
                label: option.label,
              }))}
              value={part.side}
              onChange={(side) => update({ side })}
            />
          </Field>
        )}
      </Section>

      {componentSelectable && (
        <Section title={SECTION_MODEL}>
          <HardwareModelGrid kind={part.kind} value={part.component} onChange={setComponent} />
          {hasComponent && (
            <>
              <LabeledNumber
                label={COMPONENT_EMBED_LABEL}
                value={part.embed}
                onCommit={(embed) => update({ embed }, `part:${id}:embed`)}
                min={-20}
                max={40}
                step={0.1}
                decimals={2}
                suffix={COMPONENT_EMBED_UNIT}
                ariaLabel="Embed depth in millimetres"
              />
              <span className="field-hint">
                {COMPONENT_EMBED_HINT} Model default: {comp?.defaultEmbed ?? 0} mm.
              </span>
            </>
          )}
          {part.kind === "Toggle" && !hasComponent && (
            <SelectField
              label="Style"
              value={part.style}
              options={TOGGLE_STYLE_OPTIONS}
              onChange={(style) => update({ style })}
            />
          )}
        </Section>
      )}

      {part.kind === "Asset" && (
        <Section title={SECTION_IMAGE}>
          <Button
            variant="ghost"
            size="sm"
            icon={<IconImage size={14} />}
            onClick={replaceAssetImage}
            title="Choose another SVG or PNG"
          >
            Replace image…
          </Button>
          <ColorField
            label="Colour"
            value={part.color}
            onChange={(color) => update({ color }, `part:${id}:color`)}
          />
        </Section>
      )}

      {part.kind === "Knob" && (
        <>
          <Section title={SECTION_BODY}>
            {!hasComponent && (
              <SelectField
                label="Body style"
                value={part.style}
                options={KNOB_STYLE_OPTIONS}
                onChange={(style) => update({ style })}
              />
            )}
            <MaterialControls
              label="Body colour"
              partId={id}
              field="color"
              color={part.color}
              gradient={part.color_gradient}
              onGradientChange={(gradient) => setGradient("color", gradient)}
              metallic={part.color_metallic}
              roughness={part.color_roughness}
              update={update}
            />
          </Section>
          {!hasComponent && (
            <Section title={SECTION_POINTER}>
              <InspectorSlider
                label="Pointer size"
                value={Math.round(part.pointer_scale * 100)}
                min={30}
                max={250}
                step={1}
                unit="%"
                decimals={0}
                coalesceKey={`part:${id}:pointer`}
                build={(value) => ({
                  type: "updatePart",
                  id,
                  patch: { pointer_scale: value / 100 },
                })}
              />
              <MaterialControls
                label="Pointer colour"
                partId={id}
                field="aux"
                color={part.aux_color}
                gradient={part.aux_gradient}
                onGradientChange={(gradient) => setGradient("aux", gradient)}
                metallic={part.aux_metallic}
                roughness={part.aux_roughness}
                update={update}
              />
            </Section>
          )}
          {hasComponent && (
            <Section title={SECTION_INDICATOR}>
              <IndicatorStyleGrid
                component={part.component}
                value={part.indicator_style}
                onChange={(indicator_style) => update({ indicator_style })}
              />
              {part.indicator_style > 0 && (
                <MaterialControls
                  label="Indicator colour"
                  partId={id}
                  field="aux"
                  color={part.aux_color}
                  gradient={part.aux_gradient}
                  onGradientChange={(gradient) => setGradient("aux", gradient)}
                  metallic={part.aux_metallic}
                  roughness={part.aux_roughness}
                  update={update}
                />
              )}
            </Section>
          )}
          <Section title={SECTION_DIAL_SCALE}>
            <DialScaleGrid
              value={part.dial_scale_style}
              steps={part.dial_scale_steps}
              labels={part.dial_scale_labels}
              size={part.dial_scale_size}
              onChange={(dial_scale_style) => update({ dial_scale_style })}
            />
            {part.dial_scale_style > 0 && (
              <>
                <InspectorSlider
                  label="Scale steps"
                  value={part.dial_scale_steps}
                  min={2}
                  max={20}
                  step={1}
                  decimals={0}
                  coalesceKey={`part:${id}:dialSteps`}
                  build={(value) => ({
                    type: "updatePart",
                    id,
                    patch: { dial_scale_steps: value },
                  })}
                />
                <InspectorSlider
                  label="Scale size"
                  value={Math.round(part.dial_scale_size * 100)}
                  min={70}
                  max={150}
                  step={1}
                  unit="%"
                  decimals={0}
                  coalesceKey={`part:${id}:dialSize`}
                  build={(value) => ({
                    type: "updatePart",
                    id,
                    patch: { dial_scale_size: value / 100 },
                  })}
                />
                <Switch
                  label="Scale labels"
                  checked={part.dial_scale_labels}
                  onChange={(dial_scale_labels) => update({ dial_scale_labels })}
                />
                <ColorField
                  label="Scale colour"
                  value={part.dial_scale_color ?? part.aux_color}
                  onChange={(dial_scale_color) =>
                    update({ dial_scale_color }, `part:${id}:dial_scale_color`)
                  }
                />
              </>
            )}
          </Section>
        </>
      )}

      {part.kind === "Slider" && (
        <>
          <Section title={SECTION_CAP}>
            <MaterialControls
              label="Cap colour"
              partId={id}
              field="color"
              color={part.color}
              gradient={part.color_gradient}
              onGradientChange={(gradient) => setGradient("color", gradient)}
              metallic={part.color_metallic}
              roughness={part.color_roughness}
              update={update}
            />
            <MaterialControls
              label="Pointer colour"
              partId={id}
              field="aux"
              color={part.aux_color}
              gradient={part.aux_gradient}
              onGradientChange={(gradient) => setGradient("aux", gradient)}
              metallic={part.aux_metallic}
              roughness={part.aux_roughness}
              update={update}
            />
          </Section>
          <Section title={SECTION_FADER_SCALE}>
            <FaderScaleGrid
              component={part.component}
              value={part.fader_scale_style}
              steps={part.fader_scale_steps}
              labels={part.fader_scale_labels}
              size={part.fader_scale_size}
              onChange={(fader_scale_style) => update({ fader_scale_style })}
            />
            {part.fader_scale_style > 0 && (
              <>
                <InspectorSlider
                  label="Scale steps"
                  value={part.fader_scale_steps}
                  min={2}
                  max={20}
                  step={1}
                  decimals={0}
                  coalesceKey={`part:${id}:faderSteps`}
                  build={(value) => ({
                    type: "updatePart",
                    id,
                    patch: { fader_scale_steps: value },
                  })}
                />
                <InspectorSlider
                  label="Scale size"
                  value={Math.round(part.fader_scale_size * 100)}
                  min={70}
                  max={150}
                  step={1}
                  unit="%"
                  decimals={0}
                  coalesceKey={`part:${id}:faderSize`}
                  build={(value) => ({
                    type: "updatePart",
                    id,
                    patch: { fader_scale_size: value / 100 },
                  })}
                />
                <Switch
                  label="Scale labels"
                  checked={part.fader_scale_labels}
                  onChange={(fader_scale_labels) => update({ fader_scale_labels })}
                />
                <ColorField
                  label="Scale colour"
                  value={part.fader_scale_color ?? part.aux_color}
                  onChange={(fader_scale_color) =>
                    update({ fader_scale_color }, `part:${id}:fader_scale_color`)
                  }
                />
              </>
            )}
          </Section>
        </>
      )}

      {part.kind === "Led" && (
        <Section title={SECTION_COLOUR}>
          <LedColorPresetGrid
            label="LED colour"
            value={part.color_gradient ? LED_COLOR_CUSTOM : matchLedColorPreset(part.color)}
            onChange={(presetId) => {
              const preset = ledColorPreset(presetId);
              if (!preset) {
                return;
              }
              if (part.color_gradient) {
                setGradient("color", null);
              }
              if (part.aux_gradient) {
                setGradient("aux", null);
              }
              update({ color: preset.color, aux_color: preset.offColor });
            }}
          />
          <ColorField
            label="LED colour"
            value={part.color}
            gradient={gradientPaintFromGradient(part.color_gradient)}
            onGradientChange={(paint) => setGradient("color", gradientFromPaint(paint))}
            onChange={(color) => update({ color }, `part:${id}:color`)}
          />
          <ColorField
            label="Off colour"
            value={part.aux_color}
            gradient={gradientPaintFromGradient(part.aux_gradient)}
            onGradientChange={(paint) => setGradient("aux", gradientFromPaint(paint))}
            onChange={(aux_color) => update({ aux_color }, `part:${id}:aux_color`)}
          />
        </Section>
      )}

      {part.kind === "Footswitch" && (
        <>
          <Section title={SECTION_CAP}>
            <Switch
              label="Colour cap top"
              checked={part.cap_top_color}
              onChange={(cap_top_color) => update({ cap_top_color })}
            />
            {part.cap_top_color && (
              <MaterialControls
                label="Cap top colour"
                partId={id}
                field="color"
                color={part.color}
                gradient={part.color_gradient}
                onGradientChange={(gradient) => setGradient("color", gradient)}
                metallic={part.color_metallic}
                roughness={part.color_roughness}
                update={update}
              />
            )}
          </Section>
          <Section title={SECTION_RING}>
            <MaterialControls
              label="Ring colour"
              partId={id}
              field="aux"
              color={part.aux_color}
              gradient={part.aux_gradient}
              onGradientChange={(gradient) => setGradient("aux", gradient)}
              metallic={part.aux_metallic}
              roughness={part.aux_roughness}
              update={update}
            />
          </Section>
        </>
      )}

      {(part.kind === "Toggle" ||
        part.kind === "Led" ||
        part.kind === "Footswitch" ||
        part.kind === "Slider" ||
        part.kind === "Jack") && (
        <Section title={SECTION_FINISH}>
          <HardwareFinishGrid value={part.finish} onChange={(finish) => update({ finish })} />
        </Section>
      )}

      <div className="inspector-footer">
        <Button
          variant="ghost"
          icon={<IconCopy size={15} />}
          title={commandHint("edit.duplicate")}
          onClick={() => {
            void useAppStore.getState().dispatch({ type: "duplicatePart", id });
          }}
        >
          Duplicate
        </Button>
        <span className="inspector-footer-spacer" />
        <Button
          variant="danger"
          icon={<IconTrash size={15} />}
          title={commandHint("edit.delete")}
          onClick={() => {
            void useAppStore.getState().dispatch({ type: "deletePart", id });
          }}
        >
          Delete
        </Button>
      </div>
    </div>
  );
}

/* Label inspector --------------------------------------------------------- */

function LightKindIcon({ kind }: { kind: LightKind }) {
  switch (kind) {
    case "Point":
      return <IconLight size={14} />;
    case "Sun":
      return <IconSun size={14} />;
    case "Spot":
      return <IconSpot size={14} />;
    case "Area":
      return <IconArea size={14} />;
  }
}

function AlignIcon({ align }: { align: TextAlign }) {
  const widths = [12, 8, 11, 7];
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      {widths.map((width, index) => {
        const x =
          align === "Left" ? 2 : align === "Right" ? 14 - width : (16 - width) / 2;
        return (
          <rect
            key={index}
            x={x}
            y={2.2 + index * 3.1}
            width={width}
            height={1.5}
            rx={0.75}
            fill="currentColor"
          />
        );
      })}
    </svg>
  );
}

function LabelInspector({ label }: { label: Label }) {
  const id = label.id;
  const [uploading, setUploading] = useState(false);

  const update = (patch: LabelPatch, coalesce?: string): void => {
    void useAppStore
      .getState()
      .dispatch({ type: "updateLabel", id, patch }, coalesce ? { coalesce } : undefined);
  };

  const setGradient = (gradient: Gradient | null): void => {
    void useAppStore
      .getState()
      .dispatch(
        { type: "setLabelGradient", id, gradient },
        { coalesce: `label:${id}:gradient` },
      );
  };

  const customFont = !!label.font_file;
  const customFontInfo = customFont
    ? { file: label.font_file!, name: label.font_name || "Uploaded font" }
    : null;
  const bold = (label.font_weight ?? 0) >= 700;
  const italic = label.italic ?? false;
  const underline = label.underline ?? false;
  const strikethrough = label.strikethrough ?? false;
  const alignOptions = TEXT_ALIGN_OPTIONS.map((option) => ({
    value: option.value,
    label: "",
    icon: <AlignIcon align={option.value} />,
    ariaLabel: option.label,
    title: `Align ${option.label.toLowerCase()}`,
  }));

  const fontLabel = customFont
    ? label.font_name || "Custom font"
    : FONT_OPTIONS.find((option) => option.value === label.font)?.label ?? "Label";

  const uploadFont = async (): Promise<void> => {
    setUploading(true);
    try {
      const info = await ipc.importFont();
      if (!info) {
        return;
      }
      await useAppStore.getState().dispatch(
        {
          type: "setLabelFont",
          id,
          file: info.file,
          name: info.name,
        },
        undefined,
      );
      void ensureCustomFont(info.file);
      useAppStore.getState().setStatus("success", `Imported font ${info.name}`);
    } catch (error) {
      useAppStore.getState().setStatus("error", toErrorMessage(error));
    } finally {
      setUploading(false);
    }
  };

  const removeCustomFont = (): void => {
    void useAppStore
      .getState()
      .dispatch({ type: "setLabelFont", id, file: null, name: null }, undefined);
  };

  return (
    <div className="inspector-content">
      <div className="inspector-head">
        <span className="inspector-tile">
          <IconLabel size={20} />
        </span>
        <div className="inspector-head-main">
          <TextAreaField
            value={label.text}
            onCommit={(text) => {
              update({ text }, `label:${id}:text`);
              return true;
            }}
            rows={2}
            maxLength={120}
            ariaLabel="Label text"
            placeholder="Label text"
          />
          <span className="inspector-sub">{fontLabel}</span>
        </div>
      </div>

      <Section title={SECTION_PLACEMENT}>
        <div className="field-grid-2">
          <LabeledNumber
            label="X"
            value={label.x}
            onCommit={(value) => update({ x: value }, `label:${id}:x`)}
            step={0.5}
            decimals={2}
            suffix="mm"
            ariaLabel="Label X"
          />
          <LabeledNumber
            label="Z"
            value={label.z}
            onCommit={(value) => update({ z: value }, `label:${id}:z`)}
            step={0.5}
            decimals={2}
            suffix="mm"
            ariaLabel="Label Z"
          />
        </div>
        <LabeledNumber
          label="Rotation"
          value={label.rotation}
          onCommit={(value) => update({ rotation: value }, `label:${id}:rotation`)}
          min={-180}
          max={180}
          step={1}
          decimals={1}
          suffix="°"
          ariaLabel="Label rotation in degrees"
        />
      </Section>

      <Section title={SECTION_TYPOGRAPHY}>
        <div className="typo-panel">
          <FontList
            value={customFont ? -1 : label.font}
            custom={customFontInfo}
            weight={label.font_weight ?? 0}
            italic={italic}
            onChange={(font) => update({ font })}
          />
          {customFont ? (
            <div className="typo-custom-row">
              <div className="typo-custom-actions">
                <Button
                  size="sm"
                  icon={<IconUpload size={13} />}
                  disabled={uploading}
                  title={LABEL_FONT_REPLACE}
                  onClick={() => {
                    void uploadFont();
                  }}
                >
                  {LABEL_FONT_REPLACE}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  icon={<IconTrash size={13} />}
                  title={LABEL_FONT_REMOVE}
                  onClick={removeCustomFont}
                >
                  {LABEL_FONT_REMOVE}
                </Button>
              </div>
            </div>
          ) : (
            <Button
              size="sm"
              className="typo-upload-btn"
              disabled={uploading}
              icon={<IconUpload size={13} />}
              title={LABEL_FONT_UPLOAD}
              onClick={() => {
                void uploadFont();
              }}
            >
              {LABEL_FONT_UPLOAD}
            </Button>
          )}

          <div className="typo-row">
            <SelectField
              label="Weight"
              value={label.font_weight ?? 0}
              options={FONT_WEIGHT_OPTIONS}
              onChange={(weight) => update({ font_weight: weight })}
            />
            <LabeledNumber
              label="Size"
              value={label.size}
              onCommit={(value) => update({ size: value }, `label:${id}:size`)}
              min={0.8}
              max={8}
              step={0.1}
              decimals={1}
              suffix="mm"
              ariaLabel="Label size"
            />
          </div>

          <div className="typo-row">
            <LabeledNumber
              label="Line height"
              value={label.line_height ?? LABEL_LINE_HEIGHT_DEFAULT}
              onCommit={(value) => update({ line_height: value }, `label:${id}:line_height`)}
              min={LABEL_LINE_HEIGHT_MIN}
              max={LABEL_LINE_HEIGHT_MAX}
              step={0.05}
              decimals={2}
              suffix="×"
              ariaLabel="Line height"
            />
            <LabeledNumber
              label="Letter spacing"
              value={label.letter_spacing ?? LABEL_LETTER_SPACING_DEFAULT}
              onCommit={(value) =>
                update({ letter_spacing: value }, `label:${id}:letter_spacing`)
              }
              min={LABEL_LETTER_SPACING_MIN}
              max={LABEL_LETTER_SPACING_MAX}
              step={0.01}
              decimals={2}
              suffix="em"
              ariaLabel="Letter spacing"
            />
          </div>

          <div className="typo-toggles" role="group" aria-label="Text style">
            <button
              type="button"
              className={clsx("typo-toggle typo-toggle--bold", bold && "is-active")}
              aria-label="Bold"
              aria-pressed={bold}
              title="Bold"
              onClick={() => update({ font_weight: bold ? 400 : 700 })}
            >
              B
            </button>
            <button
              type="button"
              className={clsx("typo-toggle typo-toggle--italic", italic && "is-active")}
              aria-label="Italic"
              aria-pressed={italic}
              title="Italic"
              onClick={() => update({ italic: !italic })}
            >
              I
            </button>
            <button
              type="button"
              className={clsx("typo-toggle typo-toggle--underline", underline && "is-active")}
              aria-label="Underline"
              aria-pressed={underline}
              title="Underline"
              onClick={() => update({ underline: !underline })}
            >
              U
            </button>
            <button
              type="button"
              className={clsx("typo-toggle typo-toggle--strike", strikethrough && "is-active")}
              aria-label="Strikethrough"
              aria-pressed={strikethrough}
              title="Strikethrough"
              onClick={() => update({ strikethrough: !strikethrough })}
            >
              S
            </button>
          </div>

          <div className="typo-row">
            <Field label="Alignment">
              <Segmented<TextAlign>
                ariaLabel="Text alignment"
                block
                value={label.text_align ?? "Center"}
                options={alignOptions}
                onChange={(align) => update({ text_align: align })}
              />
            </Field>
            <SelectField
              label="Case"
              value={label.text_transform ?? "None"}
              options={TEXT_TRANSFORM_OPTIONS}
              onChange={(transform) => update({ text_transform: transform })}
            />
          </div>
        </div>
      </Section>

      <Section title={SECTION_FILL}>
        <ColorField
          label="Colour"
          value={label.color}
          gradient={gradientPaintFromGradient(label.gradient)}
          onGradientChange={(paint) => setGradient(gradientFromPaint(paint))}
          onChange={(color) => update({ color }, `label:${id}:color`)}
        />
      </Section>

      <div className="inspector-footer">
        <span className="inspector-footer-spacer" />
        <Button
          variant="danger"
          icon={<IconTrash size={15} />}
          title={commandHint("edit.delete")}
          onClick={() => {
            void useAppStore.getState().dispatch({ type: "deleteLabel", id });
          }}
        >
          Delete
        </Button>
      </div>
    </div>
  );
}

/* Light inspector --------------------------------------------------------- */

function LightInspector({ light }: { light: Light }) {
  const id = light.id;

  const update = (patch: LightPatch, coalesce?: string): void => {
    void useAppStore
      .getState()
      .dispatch({ type: "updateLight", id, patch }, coalesce ? { coalesce } : undefined);
  };

  const commitName = (value: string): boolean => {
    const name = value.trim().slice(0, 80);
    if (!name) {
      return false;
    }
    if (name !== light.name) {
      update({ name }, `light:${id}:name`);
      return true;
    }
    return name === value;
  };

  const isSun = light.kind === "Sun";
  const hasSize = light.kind !== "Sun";
  const kindLabel = LIGHT_KIND_LABELS[light.kind];

  return (
    <div className="inspector-content">
      <div className="inspector-head">
        <span className="inspector-tile">
          <IconLight size={20} />
        </span>
        <div className="inspector-head-main">
          <TextField
            value={light.name}
            onCommit={commitName}
            maxLength={80}
            ariaLabel="Light name"
            placeholder="Light name"
          />
          <span className="inspector-sub">{kindLabel} light</span>
        </div>
      </div>

      <Section title={SECTION_LIGHT}>
        <Segmented<LightKind>
          block
          ariaLabel="Light type"
          options={LIGHT_KIND_OPTIONS.map((option) => ({
            value: option.value,
            label: option.label,
            icon: <LightKindIcon kind={option.value} />,
            title: LIGHT_KIND_HINTS[option.value],
          }))}
          value={light.kind}
          onChange={(kind) => update({ kind })}
        />
        <span className="field-hint">{LIGHT_KIND_HINTS[light.kind]}</span>
        <Switch
          label="Light on"
          checked={light.enabled}
          onChange={(enabled) => update({ enabled })}
        />
        <ColorField
          label="Colour"
          value={light.color}
          onChange={(color) => update({ color }, `light:${id}:color`)}
        />
        <InspectorSlider
          label={isSun ? "Strength" : "Power"}
          value={light.power}
          min={0}
          max={isSun ? 20 : 500}
          step={isSun ? 0.1 : 1}
          unit={isSun ? undefined : "W"}
          decimals={isSun ? 1 : 0}
          coalesceKey={`light:${id}:power`}
          build={(power) => ({ type: "updateLight", id, patch: { power } })}
        />
        {hasSize && (
          <InspectorSlider
            label={light.kind === "Area" ? "Size" : "Radius"}
            value={light.size}
            min={1}
            max={300}
            step={1}
            unit="mm"
            decimals={0}
            coalesceKey={`light:${id}:size`}
            build={(size) => ({ type: "updateLight", id, patch: { size } })}
          />
        )}
        {light.kind === "Spot" && (
          <>
            <InspectorSlider
              label="Spot angle"
              value={light.spot_angle}
              min={5}
              max={170}
              step={1}
              unit="°"
              decimals={0}
              coalesceKey={`light:${id}:spot_angle`}
              build={(spot_angle) => ({ type: "updateLight", id, patch: { spot_angle } })}
            />
            <InspectorSlider
              label="Spot blend"
              value={Math.round(light.spot_blend * 100)}
              min={0}
              max={100}
              step={1}
              unit="%"
              decimals={0}
              coalesceKey={`light:${id}:spot_blend`}
              build={(value) => ({ type: "updateLight", id, patch: { spot_blend: value / 100 } })}
            />
          </>
        )}
      </Section>

      <Section title={SECTION_TRANSFORM}>
        <div className="field-grid-3">
          <LabeledNumber
            label="X"
            value={light.x}
            onCommit={(x) => update({ x }, `light:${id}:x`)}
            min={-500}
            max={500}
            step={1}
            decimals={1}
            suffix="mm"
            ariaLabel="Light position X"
          />
          <LabeledNumber
            label="Y"
            value={light.y}
            onCommit={(y) => update({ y }, `light:${id}:y`)}
            min={0}
            max={500}
            step={1}
            decimals={1}
            suffix="mm"
            ariaLabel="Light height Y"
          />
          <LabeledNumber
            label="Z"
            value={light.z}
            onCommit={(z) => update({ z }, `light:${id}:z`)}
            min={-500}
            max={500}
            step={1}
            decimals={1}
            suffix="mm"
            ariaLabel="Light position Z"
          />
        </div>
        <div className="field-grid-2">
          <LabeledNumber
            label="Yaw"
            value={light.yaw}
            onCommit={(yaw) => update({ yaw }, `light:${id}:yaw`)}
            min={-360}
            max={360}
            step={1}
            decimals={1}
            suffix="°"
            ariaLabel="Light yaw in degrees"
          />
          <LabeledNumber
            label="Pitch"
            value={light.pitch}
            onCommit={(pitch) => update({ pitch }, `light:${id}:pitch`)}
            min={-89}
            max={89}
            step={1}
            decimals={1}
            suffix="°"
            ariaLabel="Light pitch in degrees"
          />
        </div>
        <span className="field-hint">
          Drag the light in the preview to move it, or drag its aim handle to rotate it.
        </span>
      </Section>

      <div className="inspector-footer">
        <Button
          variant="ghost"
          icon={<IconCopy size={15} />}
          title={commandHint("edit.duplicate")}
          onClick={() => {
            void useAppStore.getState().dispatch({ type: "duplicateLight", id });
          }}
        >
          Duplicate
        </Button>
        <span className="inspector-footer-spacer" />
        <Button
          variant="danger"
          icon={<IconTrash size={15} />}
          title={commandHint("edit.delete")}
          onClick={() => {
            void useAppStore.getState().dispatch({ type: "deleteLight", id });
          }}
        >
          Delete
        </Button>
      </div>
    </div>
  );
}

/* Enclosure inspector ----------------------------------------------------- */

function GroupInspector({ group, count }: { group: LayerGroup; count: number }) {
  const id = group.id;

  const update = (patch: LayerGroupPatch, coalesce?: string): void => {
    void useAppStore
      .getState()
      .dispatch({ type: "updateLayerGroup", id, patch }, coalesce ? { coalesce } : undefined);
  };

  const commitName = (value: string): boolean => {
    const name = value.trim().slice(0, 80);
    if (!name) {
      return false;
    }
    if (name !== group.name) {
      update({ name }, `group:${id}:name`);
      return true;
    }
    return name === value;
  };

  const kindTitle =
    group.group_type === "part" ? LAYERS_PART_GROUP_TITLE : INSPECTOR_GROUP_TITLE;

  return (
    <div className="inspector-content">
      <div className="inspector-head">
        <span className="inspector-tile">
          {group.group_type === "part" ? <IconBox size={20} /> : <IconFolder size={20} />}
        </span>
        <div className="inspector-head-main">
          <TextField
            value={group.name}
            onCommit={commitName}
            maxLength={80}
            ariaLabel={INSPECTOR_GROUP_NAME}
            placeholder={INSPECTOR_GROUP_TITLE}
          />
          <span className="inspector-sub">
            {kindTitle} · {count} {count === 1 ? "layer" : "layers"}
          </span>
        </div>
      </div>

      <Section title={kindTitle}>
        <Switch
          label={INSPECTOR_GROUP_VISIBLE}
          checked={group.visible}
          onChange={(visible) => update({ visible })}
        />
        <Switch
          label={INSPECTOR_GROUP_LOCKED}
          checked={group.locked}
          onChange={(locked) => update({ locked })}
        />
        <div className="field">
          <span className="field-label">Color tag</span>
          <div className="layer-menu-swatches" role="group" aria-label="Color tag">
            <button
              type="button"
              className={`layer-swatch layer-swatch--none${group.color_tag === 0 ? " is-active" : ""}`}
              title={LAYER_COLOR_LABELS[0]}
              aria-label={LAYER_COLOR_LABELS[0]}
              aria-pressed={group.color_tag === 0}
              onClick={() => update({ color_tag: 0 })}
            >
              <IconX size={9} />
            </button>
            {LAYER_COLOR_SWATCHES.map((swatch, index) => {
              const tag = index + 1;
              const label = LAYER_COLOR_LABELS[tag];
              return (
                <button
                  key={tag}
                  type="button"
                  className={`layer-swatch${group.color_tag === tag ? " is-active" : ""}`}
                  style={{ background: swatch }}
                  title={label}
                  aria-label={label}
                  aria-pressed={group.color_tag === tag}
                  onClick={() => update({ color_tag: tag })}
                />
              );
            })}
          </div>
        </div>
      </Section>

      <Section title={INSPECTOR_GROUP_CONTENTS}>
        <p className="inspector-hint">{INSPECTOR_GROUP_CONTENTS_HINT}</p>
        <div className="wrap-actions">
          <Button
            variant="default"
            size="sm"
            icon={<IconUngroup size={13} />}
            onClick={() => {
              void useAppStore.getState().dispatch({ type: "ungroupLayer", id });
            }}
          >
            {LAYERS_UNGROUP}
          </Button>
          <Button
            variant="danger"
            size="sm"
            icon={<IconTrash size={14} />}
            onClick={() => {
              void useAppStore.getState().dispatch({ type: "deleteLayerGroup", id });
            }}
          >
            {LAYERS_DELETE_GROUP}
          </Button>
        </div>
      </Section>
    </div>
  );
}

function LayersInspector({
  selection,
}: {
  selection: Extract<Selection, { kind: "layers" }>;
}) {
  const project = useAppStore((s) => s.project);
  const refs = selectionTargets(selection);
  const names: string[] = [];
  if (project) {
    for (const target of refs) {
      if (target.kind === "enclosure") {
        names.push("Enclosure");
      } else if (target.kind === "background") {
        names.push("Background");
      } else if (target.kind === "group") {
        const group = findGroup(project.layers, target.id);
        if (group) {
          names.push(group.name.trim() || "Group");
        }
      } else if (target.kind === "part") {
        const part = project.parts.find((candidate) => candidate.id === target.id);
        if (part) {
          names.push(part.name);
        }
      } else if (target.kind === "label") {
        const label = project.labels.find((candidate) => candidate.id === target.id);
        if (label) {
          names.push(label.text.trim() || "Empty label");
        }
      } else {
        const light = (project.lights ?? []).find((candidate) => candidate.id === target.id);
        if (light) {
          names.push(light.name);
        }
      }
    }
  }
  return (
    <div className="inspector-content">
      <div className="inspector-head">
        <span className="inspector-tile">
          <IconFolder size={20} />
        </span>
        <div className="inspector-head-main">
          <span className="inspector-title">{INSPECTOR_LAYERS_TITLE}</span>
          <span className="inspector-sub">{refs.length} layers selected</span>
        </div>
      </div>
      <Section title={INSPECTOR_LAYERS_TITLE}>
        <p className="inspector-hint">{INSPECTOR_LAYERS_HINT}</p>
        {names.length > 0 && (
          <ul className="inspector-hint" style={{ paddingLeft: 16, margin: 0 }}>
            {names.slice(0, 12).map((name, index) => (
              <li key={`${name}-${index}`}>{name}</li>
            ))}
            {names.length > 12 && <li>…and {names.length - 12} more</li>}
          </ul>
        )}
      </Section>
    </div>
  );
}

function EnclosureInspector() {
  const presets = useAppStore((s) => s.presets);
  const enclosure = useAppStore((s) => s.project?.enclosure ?? null);
  const exportRoot = useAppStore((s) => s.exportRoot);
  const isDesktop = useAppStore((s) => s.isDesktop);

  if (!enclosure) {
    return null;
  }

  const setEnclosure = (patch: EnclosurePatch, coalesce?: string): void => {
    void useAppStore
      .getState()
      .dispatch({ type: "setEnclosure", patch }, coalesce ? { coalesce } : undefined);
  };

  const setEnclosureGradient = (gradient: Gradient | null): void => {
    void useAppStore
      .getState()
      .dispatch(
        { type: "setEnclosureGradient", gradient },
        { coalesce: "enclosure:gradient" },
      );
  };

  const usesColor = MATERIAL_USES_COLOR[enclosure.material];

  return (
    <div className="inspector-content">
      <div className="inspector-head">
        <span className="inspector-tile">
          <IconBox size={20} />
        </span>
        <div className="inspector-head-main">
          <span className="inspector-title">Enclosure</span>
          <span className="inspector-sub">{enclosure.preset}</span>
        </div>
      </div>

      <Section title={SECTION_ENCLOSURE}>
        <EnclosurePresetGrid
          presets={presets}
          value={enclosure.preset}
          onChange={(preset) => {
            if (preset !== enclosure.preset) {
              void useAppStore.getState().dispatch({ type: "applyPreset", preset });
            }
          }}
        />
        <EnclosureMaterialGrid
          value={enclosure.material}
          onChange={(material) => setEnclosure({ material })}
        />
        <ColorField
          label="Colour"
          value={enclosure.color}
          gradient={
            usesColor ? gradientPaintFromGradient(enclosure.gradient) : null
          }
          onGradientChange={(paint) => setEnclosureGradient(gradientFromPaint(paint))}
          disabled={!usesColor}
          title={MATERIAL_FIXED_COLOR_HINT}
          onChange={(color) => setEnclosure({ color }, "enclosure:color")}
        />
        <div className="field">
          <span className="field-label">Dimensions</span>
          <div className="field-grid-3">
            <LabeledNumber
              label="W"
              value={enclosure.w}
              min={35}
              max={200}
              step={0.5}
              decimals={1}
              suffix="mm"
              ariaLabel="Enclosure width"
              onCommit={(w) => setEnclosure({ w }, "enclosure:w")}
            />
            <LabeledNumber
              label="D"
              value={enclosure.d}
              min={35}
              max={200}
              step={0.5}
              decimals={1}
              suffix="mm"
              ariaLabel="Enclosure depth"
              onCommit={(d) => setEnclosure({ d }, "enclosure:d")}
            />
            <LabeledNumber
              label="H"
              value={enclosure.h}
              min={18}
              max={70}
              step={0.5}
              decimals={1}
              suffix="mm"
              ariaLabel="Enclosure height"
              onCommit={(h) => setEnclosure({ h }, "enclosure:h")}
            />
          </div>
        </div>
        <Switch
          label="Corner-lid screws"
          checked={enclosure.screws}
          onChange={(screws) => setEnclosure({ screws })}
        />
      </Section>

      <Section title={SECTION_PROJECT}>
        <p className="inspector-hint">{INSPECTOR_PART_HINT}</p>
        <div className="inspector-export">
          <span className="field-label">{INSPECTOR_EXPORT_LABEL}</span>
          {isDesktop ? (
            <>
              <code className="inspector-export-path" title={exportRoot}>
                {exportRoot || "Not configured"}
              </code>
              <Button
                variant="ghost"
                size="sm"
                className="inspector-export-btn"
                icon={<IconFolder size={14} />}
                disabled={!exportRoot}
                title={commandHint("file.openExports")}
                onClick={() => {
                  if (exportRoot) {
                    void useAppStore.getState().openFolder(exportRoot);
                  }
                }}
              >
                Open exports folder
              </Button>
            </>
          ) : (
            <span className="field-hint">{INSPECTOR_EXPORT_DESKTOP_ONLY}</span>
          )}
        </div>
      </Section>
    </div>
  );
}

function BackgroundInspector() {
  const background = useAppStore((s) => resolveBackground(s.project?.background));
  const [thumb, setThumb] = useState<string | null>(null);
  const [thumbError, setThumbError] = useState(false);
  const [busy, setBusy] = useState(false);

  const image = background.image ?? null;
  const imageFile = image?.file ?? null;

  useEffect(() => {
    let cancelled = false;
    setThumb(null);
    setThumbError(false);
    if (!imageFile) {
      return;
    }
    ipc
      .artworkSrc(imageFile)
      .then((src) => {
        if (!cancelled) {
          setThumb(src);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setThumbError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [imageFile]);

  const setBackground = (patch: BackgroundPatch, coalesce?: string): void => {
    void useAppStore
      .getState()
      .dispatch({ type: "setBackground", patch }, coalesce ? { coalesce } : undefined);
  };

  const setBackgroundGradient = (
    gradient: BackgroundGradient | null,
    coalesce?: string,
  ): void => {
    void useAppStore
      .getState()
      .dispatch(
        { type: "setBackgroundGradient", gradient },
        coalesce ? { coalesce } : undefined,
      );
  };

  const onImport = async (): Promise<void> => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const imported = await ipc.importArtwork();
      if (!imported) {
        return;
      }
      const current = useAppStore.getState().project?.background?.image ?? null;
      const next: EnclosureArt = current
        ? {
            ...imported,
            fit: current.fit,
            rotation: current.rotation,
            wrap_sides: current.wrap_sides,
          }
        : imported;
      await useAppStore.getState().dispatch({ type: "setBackgroundImage", art: next });
    } catch (error) {
      useAppStore.getState().setStatus("error", toErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const updateImage = (patch: EnclosureArtPatch): void => {
    void useAppStore.getState().dispatch({ type: "updateBackgroundImage", patch });
  };

  return (
    <div className="inspector-content">
      <div className="inspector-head">
        <span className="inspector-tile">
          <IconImage size={20} />
        </span>
        <div className="inspector-head-main">
          <span className="inspector-title">{BACKGROUND_TITLE}</span>
          <span className="inspector-sub">{backgroundSummary(background)}</span>
        </div>
      </div>

      <Section title={SECTION_BACKDROP}>
        <div>
          <span className="field-label">{BACKGROUND_PRESET_LABEL}</span>
          <div
            className="background-presets"
            role="group"
            aria-label={BACKGROUND_PRESET_LABEL}
          >
            {BACKGROUND_PRESETS.map((preset) => (
              <Button
                key={preset.id}
                size="sm"
                variant="default"
                icon={
                  preset.patch.color ? (
                    <span
                      className="background-preset-swatch"
                      style={{ background: rgbCss(preset.patch.color) }}
                    />
                  ) : undefined
                }
                onClick={() => {
                  if (background.gradient) {
                    setBackgroundGradient(null);
                  }
                  setBackground({ ...preset.patch });
                }}
              >
                {preset.label}
              </Button>
            ))}
          </div>
        </div>
        <ColorField
          label={BACKGROUND_COLOR_LABEL}
          value={background.color}
          gradient={backgroundPaintGradient(background)}
          onChange={(color) => setBackground({ color }, "background:color")}
          onGradientChange={(gradient) =>
            setBackgroundGradient(
              paintToBackgroundGradient(gradient),
              "background:gradient",
            )
          }
        />
        <p className="inspector-hint">{BACKGROUND_COLOR_HINT}</p>
        {!image ? (
          <div className="background-image-empty">
            <p className="inspector-hint">{BACKGROUND_IMAGE_EMPTY}</p>
            <Button
              variant="primary"
              icon={<IconImage size={15} />}
              disabled={busy}
              onClick={() => {
                void onImport();
              }}
            >
              {busy ? BACKGROUND_IMAGE_IMPORTING : BACKGROUND_IMAGE_IMPORT}
            </Button>
          </div>
        ) : (
          <>
            <div className={thumbError ? "wrap-preview is-missing" : "wrap-preview"}>
              {thumb ? (
                <img
                  src={thumb}
                  alt={`Background image ${image.name}`}
                  draggable={false}
                />
              ) : thumbError ? (
                <span className="wrap-preview-message">
                  <IconWarning size={16} />
                  {BACKGROUND_IMAGE_MISSING}
                </span>
              ) : (
                <span className="wrap-preview-message">{BACKGROUND_IMAGE_LOADING}</span>
              )}
            </div>
            <div className="wrap-file">
              <span className="wrap-file-name" title={image.name}>
                {image.name}
              </span>
              <span className="wrap-file-dims">
                {image.width} × {image.height} px
              </span>
            </div>
            <div className="wrap-actions">
              <Button
                variant="default"
                size="sm"
                icon={<IconImage size={14} />}
                disabled={busy}
                onClick={() => {
                  void onImport();
                }}
              >
                {busy ? BACKGROUND_IMAGE_IMPORTING : BACKGROUND_IMAGE_REPLACE}
              </Button>
              <Button
                variant="danger"
                size="sm"
                icon={<IconTrash size={14} />}
                onClick={() => {
                  void useAppStore
                    .getState()
                    .dispatch({ type: "clearBackgroundImage" });
                }}
              >
                {BACKGROUND_IMAGE_REMOVE}
              </Button>
            </div>
            <div className="wrap-fields">
              <SelectField
                label={BACKGROUND_IMAGE_FIT_LABEL}
                value={image.fit}
                options={BACKGROUND_FIT_OPTIONS}
                onChange={(fit) => updateImage({ fit })}
              />
              <p className="wrap-hint">{BACKGROUND_IMAGE_HINT}</p>
            </div>
          </>
        )}
      </Section>

      <Section title={SECTION_STUDIO_FLOOR}>
        <Switch
          label={BACKGROUND_FLOOR_LABEL}
          checked={background.floor}
          onChange={(floor) => setBackground({ floor })}
        />
        <InspectorSlider
          label={BACKGROUND_SHADOW_LABEL}
          value={Math.round(background.shadow * 100)}
          min={0}
          max={100}
          step={1}
          unit="%"
          decimals={0}
          coalesceKey="background:shadow"
          build={(value) => ({
            type: "setBackground",
            patch: { shadow: value / 100 },
          })}
        />
      </Section>
    </div>
  );
}

/* Inspector shell --------------------------------------------------------- */

export function InspectorPanel() {
  const project = useAppStore((s) => s.project);
  const selection = useAppStore((s) => s.selection);

  if (!project) {
    return null;
  }

  let key: string;
  let content: ReactNode;
  let selectedRef: LayerRef | null = null;
  let ownLocked = false;
  if (selection.kind === "part") {
    const part = project.parts.find((candidate) => candidate.id === selection.id);
    key = `part-${selection.id}`;
    content = part ? <PartInspector part={part} /> : <EnclosureInspector />;
    selectedRef = part ? { kind: "part", id: part.id } : null;
    ownLocked = part?.locked ?? false;
  } else if (selection.kind === "parts") {
    key = `parts-${selection.ids.join("-")}`;
    const count = selection.ids.length;
    content = (
      <div className="inspector-content">
        <div className="inspector-head">
          <span className="inspector-tile">
            <IconBox size={20} />
          </span>
          <div className="inspector-head-main">
            <span className="inspector-title">{INSPECTOR_MULTI_TITLE}</span>
            <span className="inspector-sub">{count} parts selected</span>
          </div>
        </div>
        <Section title={INSPECTOR_MULTI_TITLE}>
          <div className="inspector-hint">{INSPECTOR_MULTI_HINT}</div>
        </Section>
      </div>
    );
  } else if (selection.kind === "label") {
    const label = project.labels.find((candidate) => candidate.id === selection.id);
    key = `label-${selection.id}`;
    content = label ? <LabelInspector label={label} /> : <EnclosureInspector />;
    selectedRef = label ? { kind: "label", id: label.id } : null;
    ownLocked = label?.locked ?? false;
  } else if (selection.kind === "light") {
    const light = (project.lights ?? []).find((candidate) => candidate.id === selection.id);
    key = `light-${selection.id}`;
    content = light ? <LightInspector light={light} /> : <EnclosureInspector />;
    selectedRef = light ? { kind: "light", id: light.id } : null;
    ownLocked = light?.locked ?? false;
  } else if (selection.kind === "group") {
    const group = findGroup(project.layers, selection.id);
    const node = findLayerNode(project.layers, { kind: "group", id: selection.id });
    key = `group-${selection.id}`;
    content =
      group && node ? (
        <GroupInspector group={group} count={countNodeItems(node)} />
      ) : (
        <EnclosureInspector />
      );
    selectedRef = group ? { kind: "group", id: group.id } : null;
    ownLocked = group?.locked ?? false;
  } else if (selection.kind === "layers") {
    key = `layers-${selection.refs.length}`;
    content = <LayersInspector selection={selection} />;
  } else if (selection.kind === "background") {
    key = "background";
    content = <BackgroundInspector />;
    ownLocked = project.background?.locked === true;
  } else {
    key = "enclosure";
    content = <EnclosureInspector />;
  }

  const lockedGroupId =
    selectedRef && !ownLocked ? lockedAncestorGroupId(project.layers, selectedRef) : null;
  const lockSource: "self" | "group" | null = ownLocked
    ? "self"
    : lockedGroupId !== null
      ? "group"
      : null;

  const unlock = (): void => {
    const store = useAppStore.getState();
    if (lockSource === "self" && selection.kind === "background") {
      void store.dispatch({
        type: "setBackground",
        patch: { locked: false },
      });
    } else if (lockSource === "self" && selectedRef) {
      void store.dispatch({
        type: "updateLayer",
        node: selectedRef,
        patch: { locked: false },
      });
    } else if (lockSource === "group" && lockedGroupId !== null) {
      void store.dispatch({
        type: "updateLayerGroup",
        id: lockedGroupId,
        patch: { locked: false },
      });
    }
  };

  return (
    <aside className="dock inspector-card" aria-label="Inspector">
      <header className="dock-head">
        <h2 className="dock-title">
          <span className="dock-title-icon">
            <IconSliders size={13} />
          </span>
          {INSPECTOR_TITLE}
        </h2>
      </header>
      <div className="inspector-scroll" key={key}>
        {lockSource !== null && (
          <div className="banner banner--locked inspector-lock" role="status">
            <IconLock size={15} />
            <div className="banner-text">
              <span className="banner-title">
                {lockSource === "self"
                  ? LAYERS_LOCKED_BANNER_TITLE
                  : LAYERS_LOCKED_GROUP_TITLE}
              </span>
              <span className="banner-detail">
                {lockSource === "self"
                  ? LAYERS_LOCKED_BANNER_DETAIL
                  : LAYERS_LOCKED_GROUP_DETAIL}
              </span>
            </div>
            <Button size="sm" variant="default" icon={<IconUnlock size={13} />} onClick={unlock}>
              {lockSource === "self"
                ? LAYERS_UNLOCK_ACTION
                : LAYERS_UNLOCK_GROUP_ACTION}
            </Button>
          </div>
        )}
        <div className="inspector-body" inert={lockSource !== null ? true : undefined}>
          {content}
        </div>
      </div>
    </aside>
  );
}
