import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useAppStore } from "@/state/store";
import { ADD_PART_TILES, type AddPartTile } from "@/lib/labels";
import { AddPartIcon } from "./AddPartIcon";

/* 3 × 34 px tiles + 2 × 4 px gaps + 2 × 6 px padding = 122 px. */
const MENU_SIZE = 122;
const EDGE = 8;
const OFFSET = 10;

/**
 * Icon-only add-part palette anchored to the pointer position captured when
 * Ctrl+A was pressed. Picking a tile adds it at the top-face point recorded at
 * that moment, so moving the mouse to the tile never changes the placement.
 */
export function QuickAddMenu() {
  const quickAdd = useAppStore((s) => s.quickAdd);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const open = quickAdd !== null;

  useEffect(() => {
    if (!open) {
      return;
    }
    const close = (): void => {
      useAppStore.getState().closeQuickAdd();
    };
    const onPointerDown = (event: PointerEvent): void => {
      if (
        menuRef.current &&
        event.target instanceof Node &&
        menuRef.current.contains(event.target)
      ) {
        return;
      }
      close();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    const onDismiss = (): void => close();
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", onDismiss, true);
    window.addEventListener("resize", onDismiss);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("scroll", onDismiss, true);
      window.removeEventListener("resize", onDismiss);
    };
  }, [open]);

  if (!quickAdd) {
    return null;
  }

  const left = Math.max(
    EDGE,
    Math.min(quickAdd.x + OFFSET, window.innerWidth - MENU_SIZE - EDGE),
  );
  const top = Math.max(
    EDGE,
    Math.min(quickAdd.y + OFFSET, window.innerHeight - MENU_SIZE - EDGE),
  );

  const pick = (tile: AddPartTile): void => {
    const store = useAppStore.getState();
    const placement = store.quickAdd?.world ?? null;
    store.closeQuickAdd();
    const position = placement ? { x: placement.x, z: placement.z } : {};
    if (tile.key === "Label") {
      void store.dispatch({ type: "addLabel", ...position });
    } else if (tile.key === "Asset") {
      store.setPendingPlacement(placement);
      store.openDialog("assetPicker");
    } else if (tile.key === "Light") {
      void store.dispatch({ type: "addLight", kind: "Point", ...position });
    } else {
      void store.dispatch({ type: "addPart", kind: tile.key, ...position });
    }
  };

  return createPortal(
    <div
      ref={menuRef}
      className="quick-add"
      role="menu"
      aria-label="Add part"
      style={{ left, top }}
    >
      {ADD_PART_TILES.map((tile) => (
        <button
          key={tile.key}
          type="button"
          role="menuitem"
          className="quick-add-tile"
          title={`${tile.label} — ${tile.hint}`}
          aria-label={tile.hint}
          onClick={() => pick(tile)}
        >
          <AddPartIcon tile={tile} size={20} />
        </button>
      ))}
    </div>,
    document.body,
  );
}
