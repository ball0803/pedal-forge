import { useId } from "react";
import clsx from "clsx";
import {
  FINISH_CARD_TEXT,
  FINISH_HINT,
  FINISH_LABEL,
  FINISH_LABELS,
  FINISH_ORDER,
} from "@/lib/labels";
import type { Finish } from "@/lib/types";

interface FinishRender {
  /** Radial shading of the metal ball, from key light to shadow. */
  stops: readonly (readonly [offset: number, color: string])[];
  /** Colour of the studio key-light reflection. */
  specular: string;
  specularOpacity: number;
  /** Radius of the focused highlight, in viewBox units. */
  specularRadius: readonly [number, number];
  /** Colour of the light bouncing off the studio floor. */
  bounce: string;
  bounceOpacity: number;
  /** Strength of the dark horizon reflected across the middle of the ball. */
  bandOpacity: number;
  grainOpacity: number;
}

/**
 * Roughness and base tone follow `hardware_mat` in the Rust renderer:
 * brass is warm and satin, nickel is bright and polished, black oxide is
 * dark with a broad, soft sheen.
 */
const FINISH_RENDERS: Record<Finish, FinishRender> = {
  Brass: {
    stops: [
      [0, "#fff6d6"],
      [0.12, "#f1ce7d"],
      [0.38, "#c6984a"],
      [0.62, "#946c2d"],
      [0.84, "#553713"],
      [1, "#251706"],
    ],
    specular: "#fffdf2",
    specularOpacity: 0.95,
    specularRadius: [10, 6.5],
    bounce: "#ffd898",
    bounceOpacity: 0.42,
    bandOpacity: 0.38,
    grainOpacity: 0.5,
  },
  Nickel: {
    stops: [
      [0, "#ffffff"],
      [0.09, "#f1f5f8"],
      [0.34, "#c5ccd3"],
      [0.58, "#8c959f"],
      [0.82, "#48515b"],
      [1, "#181c22"],
    ],
    specular: "#ffffff",
    specularOpacity: 1,
    specularRadius: [8, 5],
    bounce: "#d9e7ff",
    bounceOpacity: 0.52,
    bandOpacity: 0.5,
    grainOpacity: 0.2,
  },
  BlackOxide: {
    stops: [
      [0, "#c2c8d2"],
      [0.18, "#737a85"],
      [0.44, "#33373e"],
      [0.68, "#1a1c20"],
      [0.88, "#090a0c"],
      [1, "#020203"],
    ],
    specular: "#e5ecf7",
    specularOpacity: 0.55,
    specularRadius: [12, 8],
    bounce: "#7d899b",
    bounceOpacity: 0.24,
    bandOpacity: 0.26,
    grainOpacity: 0.45,
  },
};

/**
 * Studio render of the metal finish: a lit ball with a key-light specular,
 * a dark horizon reflection, floor bounce and a fine brushed grain. Kept in
 * SVG so the swatch scales crisply at any card width.
 */
function FinishSwatch({ finish }: { finish: Finish }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const render = FINISH_RENDERS[finish];
  const bgId = `finish-bg-${uid}`;
  const sphereId = `finish-sphere-${uid}`;
  const specId = `finish-spec-${uid}`;
  const bandId = `finish-band-${uid}`;
  const shadowId = `finish-shadow-${uid}`;
  const grainId = `finish-grain-${uid}`;

  return (
    <span className="finish-swatch" data-finish={finish}>
      <svg
        className="finish-swatch-svg"
        viewBox="0 0 120 90"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <linearGradient id={bgId} x1="0" y1="0" x2="0.35" y2="1">
            <stop offset="0%" stopColor="#1b202a" />
            <stop offset="55%" stopColor="#12161d" />
            <stop offset="100%" stopColor="#090b0f" />
          </linearGradient>
          <radialGradient id={sphereId} cx="50%" cy="50%" r="58%" fx="37%" fy="27%">
            {render.stops.map(([offset, color]) => (
              <stop key={offset} offset={`${offset * 100}%`} stopColor={color} />
            ))}
          </radialGradient>
          <radialGradient id={specId} cx="50%" cy="50%" r="50%">
            <stop
              offset="0%"
              stopColor={render.specular}
              stopOpacity={render.specularOpacity}
            />
            <stop
              offset="45%"
              stopColor={render.specular}
              stopOpacity={render.specularOpacity * 0.34}
            />
            <stop offset="100%" stopColor={render.specular} stopOpacity={0} />
          </radialGradient>
          <linearGradient id={bandId} x1="0.15" y1="0" x2="0.85" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.14" />
            <stop offset="30%" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="45%" stopColor="#000000" stopOpacity={render.bandOpacity} />
            <stop
              offset="57%"
              stopColor="#000000"
              stopOpacity={render.bandOpacity * 0.72}
            />
            <stop offset="66%" stopColor="#000000" stopOpacity="0" />
            <stop offset="82%" stopColor={render.bounce} stopOpacity={render.bounceOpacity} />
            <stop offset="100%" stopColor={render.bounce} stopOpacity="0" />
          </linearGradient>
          <radialGradient id={shadowId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#000000" stopOpacity="0.55" />
            <stop offset="60%" stopColor="#000000" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </radialGradient>
          <pattern
            id={grainId}
            width="3"
            height="3"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(24)"
          >
            <line
              x1="0"
              y1="0.5"
              x2="3"
              y2="0.5"
              stroke="#ffffff"
              strokeWidth="0.5"
              strokeOpacity="0.55"
            />
          </pattern>
        </defs>
        <rect width="120" height="90" fill={`url(#${bgId})`} />
        <ellipse cx="60" cy="77" rx="27" ry="4.5" fill={`url(#${shadowId})`} />
        <circle cx="60" cy="43" r="30" fill={`url(#${sphereId})`} />
        <circle cx="60" cy="43" r="30" fill={`url(#${bandId})`} />
        <circle
          cx="60"
          cy="43"
          r="30"
          fill={`url(#${grainId})`}
          opacity={render.grainOpacity * 0.25}
        />
        <ellipse
          cx="43"
          cy="29"
          rx={render.specularRadius[0]}
          ry={render.specularRadius[1]}
          transform="rotate(-28 43 29)"
          fill={`url(#${specId})`}
        />
        <circle
          cx="60"
          cy="43"
          r="29.5"
          fill="none"
          stroke={render.bounce}
          strokeOpacity="0.2"
          strokeWidth="1"
        />
      </svg>
    </span>
  );
}

/**
 * Hardware finish picker: a grid of rendered metal swatches, each labelled
 * with the finish name underneath.
 */
export function HardwareFinishGrid({
  value,
  onChange,
}: {
  value: Finish;
  onChange: (finish: Finish) => void;
}) {
  const groupName = useId();
  return (
    <div className="field hardware-field" title={FINISH_HINT}>
      <span className="field-label">{FINISH_LABEL}</span>
      <div className="finish-grid" role="radiogroup" aria-label={FINISH_LABEL}>
        {FINISH_ORDER.map((finish) => {
          const active = finish === value;
          const card = FINISH_CARD_TEXT[finish];
          return (
            <label
              key={finish}
              className={clsx("finish-card", active && "is-active")}
              title={FINISH_LABELS[finish]}
              data-finish={finish}
            >
              <input
                type="radio"
                className="finish-card-input"
                name={groupName}
                value={finish}
                checked={active}
                onChange={() => onChange(finish)}
                aria-label={FINISH_LABELS[finish]}
              />
              <span className="finish-card-art" aria-hidden="true">
                <FinishSwatch finish={finish} />
              </span>
              <span className="finish-card-text">
                <span className="finish-card-name">{card.name}</span>
                {card.detail && <span className="finish-card-detail">{card.detail}</span>}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
