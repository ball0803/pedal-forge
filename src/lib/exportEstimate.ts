import { effectiveLayerFlags } from "@/lib/layers";
import {
  RENDER_SIZE_MAX,
  RENDER_SIZE_MIN,
  type Part,
  type Project,
  type RenderQuality,
  type Settings,
} from "@/lib/types";

/**
 * Approximate export duration for the Cycles bake.
 *
 * The coefficients were measured on a desktop GPU for the standard preset:
 * the large passes are sample-bound while the 101-frame filmstrips are mostly
 * bounded by per-render overhead. The result is deliberately a rough estimate
 * because actual speed depends heavily on the machine's GPU.
 */
const QUALITY_SAMPLES: Record<
  RenderQuality,
  { hero: number; faceplate: number; sprite: number; frame: number }
> = {
  draft: { hero: 32, faceplate: 24, sprite: 24, frame: 12 },
  standard: { hero: 128, faceplate: 96, sprite: 64, frame: 28 },
  high: { hero: 256, faceplate: 192, sprite: 128, frame: 56 },
};

const STARTUP_SECONDS = 4;
const SECONDS_PER_RENDER = 0.6;
const SECONDS_PER_RENDERED_PART = 0.8;
const SECONDS_PER_FILMSTRIP_ASSEMBLY = 1.2;
const SAMPLE_PIXELS_PER_SECOND = 14_000_000;
/** Small buffer so the estimate leans slightly conservative. */
const SAFETY_FACTOR = 1.05;

const FILMSTRIP_FRAMES = 101;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

function positiveOr(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

/** Mirrors `px_per_mm` in the Rust core: fits the enclosure in the 1024×750 canvas. */
function pxPerMm(width: number, depth: number): number {
  return Math.min((1024 - 90) / (width + 36), (750 - 84) / (depth + 36));
}

/**
 * Approximates the square render window used for a part's sprite or filmstrip
 * frame, in logical units. Mirrors the clamp and even rounding in `sprite_metrics`.
 */
function frameLogical(part: Part, ppm: number): number {
  const scale = positiveOr(part.scale, 1);
  let extentMm: number;
  if (part.kind === "Slider") {
    extentMm = 36 * scale;
  } else if (part.kind === "Knob") {
    const diameter = positiveOr(part.size, 17);
    extentMm = diameter * (part.component ? scale : 1);
  } else {
    extentMm = positiveOr(part.size, 15) * scale;
  }
  const logical = extentMm * ppm * 1.44;
  return clamp(Math.round(logical / 2) * 2, 24, 420);
}

function framePixels(part: Part, ppm: number, assetScale: number): number {
  return Math.max(16, Math.round(frameLogical(part, ppm) * 2 * assetScale));
}

/** Estimated Cycles export time, in seconds. */
export function estimateExportSeconds(project: Project, settings: Settings): number {
  const quality = settings.render_quality ?? "standard";
  const samples = QUALITY_SAMPLES[quality] ?? QUALITY_SAMPLES.standard;
  const width = clamp(
    Math.round(settings.render_width),
    RENDER_SIZE_MIN,
    RENDER_SIZE_MAX,
  );
  const height = clamp(
    Math.round(settings.render_height),
    RENDER_SIZE_MIN,
    RENDER_SIZE_MAX,
  );
  const assetScale = clamp(width / 1200, 0.1, 8);

  const ppm = pxPerMm(
    positiveOr(project.enclosure?.w, 60.5),
    positiveOr(project.enclosure?.d, 112),
  );

  // Faceplate plus hero.
  let renderCount = 2;
  let samplePixels = width * height * samples.hero;
  const faceWidth = Math.max(64, Math.round(2048 * assetScale));
  const faceHeight = Math.max(64, Math.round(1500 * assetScale));
  samplePixels += faceWidth * faceHeight * samples.faceplate;
  const flags = effectiveLayerFlags(project);
  // Labels are rendered to their own faceplate-sized transparent overlay.
  if (project.labels.some((label) => !flags.hiddenLabels.has(label.id))) {
    renderCount += 1;
    samplePixels += faceWidth * faceHeight * samples.faceplate;
  }
  // The optional separate background plate uses the faceplate camera/size.
  if (
    (settings.render_background ?? true) &&
    project.background?.visible !== false
  ) {
    renderCount += 1;
    samplePixels += faceWidth * faceHeight * samples.faceplate;
  }

  let renderedParts = 0;
  let filmstrips = 0;
  for (const part of project.parts) {
    if (flags.hiddenParts.has(part.id)) {
      continue;
    }
    const px = framePixels(part, ppm, assetScale);
    if (part.kind === "Knob" || part.kind === "Slider") {
      samplePixels += px * px * samples.frame * FILMSTRIP_FRAMES;
      renderCount += FILMSTRIP_FRAMES;
      renderedParts += 1;
      filmstrips += 1;
    } else if (
      part.kind === "Toggle" ||
      part.kind === "Led" ||
      part.kind === "Footswitch"
    ) {
      samplePixels += px * px * samples.sprite * 2;
      renderCount += 2;
      renderedParts += 1;
    }
  }

  const seconds =
    STARTUP_SECONDS +
    renderCount * SECONDS_PER_RENDER +
    samplePixels / SAMPLE_PIXELS_PER_SECOND +
    renderedParts * SECONDS_PER_RENDERED_PART +
    filmstrips * SECONDS_PER_FILMSTRIP_ASSEMBLY;
  return seconds * SAFETY_FACTOR;
}
