import { useId, type ReactNode } from "react";
import clsx from "clsx";
import { componentDef } from "@/lib/components";
import {
  DIAL_SCALE_OPTIONS,
  FADER_SCALE_OPTIONS,
  GRAYHILL_COMPONENT,
  indicatorStyleOptions,
} from "@/lib/labels";
import { dialScaleGeometry, faderScaleGeometry, type ScaleGeometry } from "@/lib/scales";
import { CollapsibleGrid } from "./CollapsibleGrid";

interface StyleOption {
  value: number;
  label: string;
}

/** Split "Classic · ticks + MIN/MAX" into a short name and a secondary detail. */
function splitStyleLabel(label: string): { name: string; detail: string | null } {
  const separator = label.indexOf(" · ");
  if (separator === -1) {
    return { name: label, detail: null };
  }
  return { name: label.slice(0, separator), detail: label.slice(separator + 3) };
}

function StylePickerGrid({
  label,
  value,
  options,
  onChange,
  columns,
  renderPreview,
  moreTitle,
  lessTitle,
}: {
  label: string;
  value: number;
  options: readonly StyleOption[];
  onChange: (value: number) => void;
  columns: 2 | 3;
  renderPreview: (style: number) => ReactNode;
  moreTitle: string;
  lessTitle: string;
}) {
  const groupName = useId();
  const activeIndex = options.findIndex((option) => option.value === value);
  return (
    <div className="field hardware-field">
      <span className="field-label">{label}</span>
      <CollapsibleGrid
        gridClassName={clsx(
          "style-picker-grid",
          columns === 2 ? "style-picker-grid--two" : "style-picker-grid--three",
        )}
        columns={columns}
        items={options}
        getKey={(option) => String(option.value)}
        ariaLabel={label}
        activeIndex={activeIndex}
        moreTitle={moreTitle}
        lessTitle={lessTitle}
        renderItem={(option) => {
          const active = option.value === value;
          const { name, detail } = splitStyleLabel(option.label);
          return (
            <label
              className={clsx("style-picker-card", active && "is-active")}
              title={option.label}
              data-style-value={option.value}
            >
              <input
                type="radio"
                className="style-picker-card-input"
                name={groupName}
                value={String(option.value)}
                checked={active}
                onChange={() => onChange(option.value)}
                aria-label={option.label}
              />
              <span className="style-picker-card-art" aria-hidden="true">
                {renderPreview(option.value)}
              </span>
              <span className="style-picker-card-text">
                <span className="style-picker-card-name">{name}</span>
                {detail && <span className="style-picker-card-detail">{detail}</span>}
              </span>
            </label>
          );
        }}
      />
    </div>
  );
}

function ScaleGeometryPreview({
  geom,
  viewBox,
  backdrop,
  overlay,
}: {
  geom: ScaleGeometry;
  viewBox: string;
  backdrop?: ReactNode;
  overlay?: ReactNode;
}) {
  return (
    <svg
      className="style-picker-svg"
      viewBox={viewBox}
      aria-hidden="true"
      focusable="false"
    >
      {backdrop}
      {geom.circles.map((circle, index) => (
        <circle
          key={`circle-${index}`}
          cx={circle.cx}
          cy={circle.cy}
          r={circle.r}
          fill={circle.fill ? "currentColor" : "none"}
          stroke={circle.fill ? undefined : "currentColor"}
          strokeWidth={circle.fill ? undefined : Math.max(0.32, circle.width)}
        />
      ))}
      {geom.lines.map((line, index) => (
        <line
          key={`line-${index}`}
          x1={line.x1}
          y1={line.y1}
          x2={line.x2}
          y2={line.y2}
          stroke="currentColor"
          strokeWidth={Math.max(0.32, line.width)}
          strokeLinecap="round"
        />
      ))}
      {geom.labels.map((label, index) => (
        <text
          key={`label-${index}`}
          x={label.x}
          y={label.y}
          fill="currentColor"
          fontSize={label.size * 1.38}
          textAnchor={
            label.align === "left" ? "start" : label.align === "right" ? "end" : "middle"
          }
          dominantBaseline="central"
        >
          {label.text}
        </text>
      ))}
      {overlay}
    </svg>
  );
}

function IndicatorPreview({ component, style }: { component: string; style: number }) {
  const radius = component === GRAYHILL_COMPONENT ? 4.7 : 5.4;
  const angle = (-90 * Math.PI) / 180;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let mark: ReactNode = null;
  if (style > 0) {
    if (component === GRAYHILL_COMPONENT) {
      const sa = Math.sin(angle);
      const ca = Math.cos(angle);
      const at = (lx: number, ly: number): string => {
        const ox = -sa * lx + ca * ly;
        const oy = ca * lx + sa * ly;
        return `${ox.toFixed(2)},${oy.toFixed(2)}`;
      };
      mark = (
        <polygon
          points={`${at(0, 4.7244)} ${at(-1.1938, 2.921)} ${at(1.1938, 2.921)}`}
          fill="currentColor"
        />
      );
    } else if (style === 1) {
      mark = (
        <circle
          cx={dx * radius * 0.62}
          cy={dy * radius * 0.62}
          r={Math.max(0.45, radius * 0.16)}
          fill="currentColor"
        />
      );
    } else if (style === 2) {
      mark = (
        <line
          x1={dx * radius * 0.1}
          y1={dy * radius * 0.1}
          x2={dx * radius * 0.72}
          y2={dy * radius * 0.72}
          stroke="currentColor"
          strokeWidth={Math.max(0.9, 2 * radius * 0.065)}
          strokeLinecap="round"
        />
      );
    } else {
      const perpX = -dy;
      const perpY = dx;
      const tipX = dx * radius * 0.82;
      const tipY = dy * radius * 0.82;
      const baseX = dx * radius * 0.3;
      const baseY = dy * radius * 0.3;
      const halfWidth = radius * 0.24;
      mark = (
        <polygon
          points={`${tipX.toFixed(2)},${tipY.toFixed(2)} ${(baseX + perpX * halfWidth).toFixed(2)},${(baseY + perpY * halfWidth).toFixed(2)} ${(baseX - perpX * halfWidth).toFixed(2)},${(baseY - perpY * halfWidth).toFixed(2)}`}
          fill="currentColor"
        />
      );
    }
  }
  return (
    <svg
      className="style-picker-svg"
      viewBox="-7 -7 14 14"
      aria-hidden="true"
      focusable="false"
    >
      <circle className="style-preview-body" cx={0} cy={0} r={radius} />
      <circle className="style-preview-rim" cx={0} cy={0} r={radius * 0.76} />
      {mark}
    </svg>
  );
}

/** Knob indicator picker: preview cards instead of a select. */
export function IndicatorStyleGrid({
  component,
  value,
  onChange,
}: {
  component: string;
  value: number;
  onChange: (style: number) => void;
}) {
  return (
    <StylePickerGrid
      label="Indicator"
      value={value}
      options={indicatorStyleOptions(component)}
      onChange={onChange}
      columns={2}
      moreTitle="Show every indicator style"
      lessTitle="Collapse indicator styles"
      renderPreview={(style) => <IndicatorPreview component={component} style={style} />}
    />
  );
}

/** Knob dial scale picker: preview cards drawn with the shared scale geometry. */
export function DialScaleGrid({
  value,
  steps,
  labels,
  size,
  onChange,
}: {
  value: number;
  steps: number;
  labels: boolean;
  size: number;
  onChange: (style: number) => void;
}) {
  return (
    <StylePickerGrid
      label="Dial scale"
      value={value}
      options={DIAL_SCALE_OPTIONS}
      onChange={onChange}
      columns={3}
      moreTitle="Show every dial scale style"
      lessTitle="Collapse dial scale styles"
      renderPreview={(style) => {
        const geom = dialScaleGeometry({
          component: "",
          size: 18,
          scale: 1,
          dial_scale_style: style,
          dial_scale_steps: steps,
          dial_scale_labels: labels,
          dial_scale_size: size,
        });
        return (
          <ScaleGeometryPreview
            geom={geom}
            viewBox="-22 -22 44 44"
            backdrop={
              <>
                <circle className="style-preview-body" cx={0} cy={0} r={9} />
                <circle className="style-preview-rim" cx={0} cy={0} r={7.4} />
              </>
            }
          />
        );
      }}
    />
  );
}

/** Slider fader scale picker: preview cards drawn with the shared scale geometry. */
export function FaderScaleGrid({
  component,
  value,
  steps,
  labels,
  size,
  onChange,
}: {
  component: string;
  value: number;
  steps: number;
  labels: boolean;
  size: number;
  onChange: (style: number) => void;
}) {
  return (
    <StylePickerGrid
      label="Fader scale"
      value={value}
      options={FADER_SCALE_OPTIONS}
      onChange={onChange}
      columns={3}
      moreTitle="Show every fader scale style"
      lessTitle="Collapse fader scale styles"
      renderPreview={(style) => {
        const def = componentDef(component);
        const grooveHalfW = def?.grooveHalfW ?? 1.25;
        const grooveHalfL = def?.grooveHalfL ?? 26;
        const capHalfW = def?.capHalfW ?? 6.5;
        const capHalfL = def?.capHalfL ?? 12.3;
        const geom = faderScaleGeometry({
          component,
          scale: 1,
          fader_scale_style: style,
          fader_scale_steps: steps,
          fader_scale_labels: labels,
          fader_scale_size: size,
        });
        return (
          <ScaleGeometryPreview
            geom={geom}
            viewBox="-24 -28 48 56"
            overlay={
              <>
                <rect
                  className="style-preview-slot"
                  x={-grooveHalfW}
                  y={-grooveHalfL}
                  width={grooveHalfW * 2}
                  height={grooveHalfL * 2}
                  rx={grooveHalfW}
                />
                <rect
                  className="style-preview-cap"
                  x={-capHalfW}
                  y={-capHalfL}
                  width={capHalfW * 2}
                  height={capHalfL * 2}
                  rx={Math.min(capHalfW, 2.2)}
                />
                <line
                  className="style-preview-cap-line"
                  x1={-capHalfW * 0.6}
                  y1={0}
                  x2={capHalfW * 0.6}
                  y2={0}
                />
              </>
            }
          />
        );
      }}
    />
  );
}
