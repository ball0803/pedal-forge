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
  const clipId = `material-clip-${uid}`;
  const vignetteId = `material-vignette-${uid}`;
  const rimId = `material-rim-${uid}`;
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
          <clipPath id={clipId}>
            <circle cx="60" cy="43" r="30" />
          </clipPath>
          <radialGradient id={vignetteId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#000000" stopOpacity="0" />
            <stop offset="68%" stopColor="#000000" stopOpacity="0" />
            <stop offset="88%" stopColor="#000000" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.55" />
          </radialGradient>
          <linearGradient id={rimId} x1="0.1" y1="0" x2="0.9" y2="1">
            <stop offset="0%" stopColor={render.specular} stopOpacity="0.5" />
            <stop offset="35%" stopColor={render.specular} stopOpacity="0" />
            <stop offset="65%" stopColor={render.bounce} stopOpacity="0" />
            <stop
              offset="100%"
              stopColor={render.bounce}
              stopOpacity={Math.min(1, render.bounceOpacity + 0.15)}
            />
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
        <ellipse cx="60" cy="76" rx="28" ry="4.5" fill={`url(#${shadowId})`} />
        <ellipse cx="60" cy="73" rx="19" ry="3" fill="#000000" opacity="0.35" />
        <circle cx="60" cy="43" r="30" fill={`url(#${sphereId})`} />
        <g clipPath={`url(#${clipId})`}>
          {/* The horizon wraps around the ball as a curved band, not a flat stripe. */}
          <path
            d="M 16 38 Q 58 72 106 34"
            fill="none"
            stroke="#000000"
            strokeOpacity={render.bandOpacity * 0.55}
            strokeWidth="17"
            strokeLinecap="round"
          />
          <path
            d="M 18 39 Q 58 71 104 35"
            fill="none"
            stroke="#000000"
            strokeOpacity={render.bandOpacity * 0.5}
            strokeWidth="9"
            strokeLinecap="round"
          />
          {/* Curved floor bounce tucked under the horizon reflection. */}
          <path
            d="M 18 61 Q 58 84 104 55"
            fill="none"
            stroke={render.bounce}
            strokeOpacity={render.bounceOpacity}
            strokeWidth="13"
            strokeLinecap="round"
          />
          <circle
            cx="60"
            cy="43"
            r="30"
            fill={`url(#${grainId})`}
            opacity={render.grainOpacity * 0.25}
          />
          <circle cx="60" cy="43" r="30" fill={`url(#${vignetteId})`} />
          <ellipse
            cx="43"
            cy="29"
            rx={render.specularRadius[0]}
            ry={render.specularRadius[1]}
            transform="rotate(-28 43 29)"
            fill={`url(#${specId})`}
          />
          <ellipse
            cx="43"
            cy="29"
            rx={render.specularRadius[0] * 0.34}
            ry={render.specularRadius[1] * 0.38}
            transform="rotate(-28 43 29)"
            fill={render.specular}
            opacity={render.specularOpacity * 0.85}
          />
        </g>
        <circle
          cx="60"
          cy="43"
          r="29.4"
          fill="none"
          stroke={`url(#${rimId})`}
          strokeWidth="1.2"
        />
      </svg>
    </span>
  );
}
