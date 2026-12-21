import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from "@/lib/types";

export interface MarqueeBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Dashed selection rectangle drawn over a stage while box-selecting parts. */
export function SelectionMarquee({ box }: { box: MarqueeBox }) {
  const x = Math.min(box.x0, box.x1);
  const y = Math.min(box.y0, box.y1);
  const width = Math.abs(box.x1 - box.x0);
  const height = Math.abs(box.y1 - box.y0);
  return (
    <svg
      className="stage-marquee"
      viewBox={`0 0 ${LOGICAL_WIDTH} ${LOGICAL_HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <rect x={x} y={y} width={width} height={height} />
    </svg>
  );
}
