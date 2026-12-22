import { useId } from "react";
import clsx from "clsx";
import type { MaterialRender } from "@/lib/materialRender";

/**
 * Studio render of a metal or plastic material: a lit ball with a key-light
 * specular, a dark horizon reflection, floor bounce and a fine brushed grain.
 * Kept in SVG so the swatch scales crisply at any card width.
 */
export function MaterialSwatch({
  render,
  className,
  dataFinish,
  dataPreset,
}: {
  render: MaterialRender;
  className?: string;
  /** Value for the `data-finish` attribute on the finish swatch root. */
  dataFinish?: string;
  /** Value for the `data-preset` attribute on a colour preset swatch root. */
  dataPreset?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const bgId = `material-bg-${uid}`;
  const sphereId = `material-sphere-${uid}`;
  const specId = `material-spec-${uid}`;
  const bandId = `material-band-${uid}`;
  const shadowId = `material-shadow-${uid}`;
  const grainId = `material-grain-${uid}`;

  return (
    <span
      className={clsx("material-swatch", className)}
      data-finish={dataFinish}
      data-preset={dataPreset}
    >
      <svg
        className="material-swatch-svg"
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
