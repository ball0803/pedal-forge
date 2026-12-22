import { Fragment, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import clsx from "clsx";
import { Button } from "./ui";
import { IconChevronDown, IconChevronUp } from "./icons";

/** Full rows mounted before the grid is clipped behind its Show more button. */
const KEPT_ROWS = 2;
/** Rows visible while collapsed: one full row plus the faded top half of the next. */
const VISIBLE_ROWS = 1.5;

type ClampStyle = CSSProperties & { "--grid-fade-start"?: string };

export interface CollapsibleGridProps<T> {
  /** Class on the inner grid, which defines its columns and gaps. */
  gridClassName: string;
  /** Column count of the grid. */
  columns: number;
  /** Every option in the full grid. */
  items: readonly T[];
  /** Stable key for an item. */
  getKey: (item: T, index: number) => string;
  /** Accessible name for the radiogroup. */
  ariaLabel: string;
  /** Selected item index; when it lives past the collapsed rows, start expanded. */
  activeIndex?: number;
  /** Tooltip for the expand button. */
  moreTitle?: string;
  /** Tooltip for the collapse button. */
  lessTitle?: string;
  renderItem: (item: T, index: number) => ReactNode;
}

/**
 * A radio-card grid that stays silent up to two rows, and collapses taller
 * grids to 1.5 rows (one full row plus a faded half row) with a Show more
 * button. The grid is clipped rather than sliced so the half row teases the
 * hidden options instead of jumping straight to the next section.
 */
export function CollapsibleGrid<T>({
  gridClassName,
  columns,
  items,
  getKey,
  ariaLabel,
  activeIndex = -1,
  moreTitle = "Show every option",
  lessTitle = "Collapse options",
  renderItem,
}: CollapsibleGridProps<T>) {
  const keptCount = columns * KEPT_ROWS;
  const hasOverflow = items.length > keptCount;
  const [expanded, setExpanded] = useState(() => hasOverflow && activeIndex >= keptCount);
  const collapsed = hasOverflow && !expanded;
  const visibleItems = collapsed ? items.slice(0, keptCount) : items;

  const gridRef = useRef<HTMLDivElement>(null);
  const [clamp, setClamp] = useState<{ maxHeight: number; fadeStart: number } | null>(null);

  useLayoutEffect(() => {
    if (!collapsed) {
      setClamp(null);
      return;
    }
    const grid = gridRef.current;
    if (!grid) return;
    const measure = () => {
      const firstCard = grid.firstElementChild as HTMLElement | null;
      const cardHeight = firstCard?.offsetHeight ?? 0;
      if (cardHeight <= 0) return;
      const styles = getComputedStyle(grid);
      const parsedGap = parseFloat(styles.rowGap || styles.columnGap || "0");
      const gap = Number.isFinite(parsedGap) ? parsedGap : 0;
      const maxHeight = cardHeight * VISIBLE_ROWS + gap;
      const fadeStart = ((cardHeight + gap) / maxHeight) * 100;
      setClamp((current) =>
        current &&
        Math.abs(current.maxHeight - maxHeight) < 0.5 &&
        Math.abs(current.fadeStart - fadeStart) < 0.01
          ? current
          : { maxHeight, fadeStart },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    if (grid.firstElementChild) observer.observe(grid.firstElementChild as HTMLElement);
    return () => observer.disconnect();
  }, [collapsed, columns, items.length]);

  const style: ClampStyle | undefined =
    collapsed && clamp
      ? { maxHeight: `${clamp.maxHeight}px`, "--grid-fade-start": `${clamp.fadeStart}%` }
      : undefined;

  return (
    <>
      <div
        className={clsx("grid-clamp", collapsed && "is-collapsed")}
        style={style}
        data-collapsed={collapsed ? "true" : "false"}
      >
        <div ref={gridRef} className={gridClassName} role="radiogroup" aria-label={ariaLabel}>
          {visibleItems.map((item, index) => (
            <Fragment key={getKey(item, index)}>{renderItem(item, index)}</Fragment>
          ))}
        </div>
      </div>
      {hasOverflow && (
        <Button
          variant="ghost"
          size="sm"
          className="preset-more"
          icon={expanded ? <IconChevronUp size={13} /> : <IconChevronDown size={13} />}
          aria-expanded={expanded}
          title={expanded ? lessTitle : moreTitle}
          onClick={() => setExpanded((open) => !open)}
        >
          {expanded ? "Show less" : "Show more"}
        </Button>
      )}
    </>
  );
}
