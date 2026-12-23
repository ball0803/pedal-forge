import { useEffect } from "react";
import { useAppStore } from "@/state/store";
import { deleteSelection, runCommand, ZOOM_STEP } from "@/lib/commands";
import {
  effectiveLayerFlags,
  isSelectionLocked,
  selectionPartIds,
  selectionTargets,
} from "@/lib/layers";
import {
  SLIDER_VALUE_COARSE_STEP,
  SLIDER_VALUE_STEP,
  stepPartValuePatch,
} from "@/lib/partTransform";
import { resolveStagePoint } from "@/lib/stagePoint";

const NUDGE_STEP = 0.5;
const NUDGE_COARSE_STEP = 2;

/* Inputs that don't take typed text let global shortcuts keep working while
   focused (a slider keeps focus after a drag); text entry owns its keys. */
const NON_TEXT_INPUT_TYPES = new Set([
  "range",
  "checkbox",
  "radio",
  "color",
  "button",
  "submit",
  "reset",
  "file",
  "image",
]);

function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  if (tag === "INPUT") {
    const type = (target as HTMLInputElement).type.toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

/* A pointer press whose default is prevented (stage drags, canvas controls)
   never moves focus, so a focused text field would keep swallowing every
   shortcut. Blur it when the press lands outside, matching normal focus. */
function blurTextEntryOnPress(target: EventTarget | null): void {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !isTextEntry(active)) {
    return;
  }
  if (target instanceof Node && active.contains(target)) {
    return;
  }
  active.blur();
}

function isRangeInput(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement && target.type === "range";
}

function isInteractiveControl(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest("input, textarea, select, button, [contenteditable='true']") !== null
  );
}

function selectedValuePartId(
  selection: ReturnType<typeof useAppStore.getState>["selection"],
  project: NonNullable<ReturnType<typeof useAppStore.getState>["project"]>,
): number | null {
  const ids = selectionPartIds(selection, project);
  if (ids.length !== 1) {
    return null;
  }
  const part = project.parts.find((candidate) => candidate.id === ids[0]);
  return part && (part.kind === "Slider" || part.kind === "Knob") ? part.id : null;
}

function roundMm(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function nudge(event: KeyboardEvent, key: string, coarse: boolean): void {
  const store = useAppStore.getState();
  const selection = store.selection;
  const project = store.project;
  if (
    !project ||
    (selection.kind !== "part" &&
      selection.kind !== "parts" &&
      selection.kind !== "label" &&
      selection.kind !== "light")
  ) {
    return;
  }
  if (isSelectionLocked(project, selection)) {
    return;
  }

  const step = coarse ? NUDGE_COARSE_STEP : NUDGE_STEP;
  let dx = 0;
  let dz = 0;
  switch (key) {
    case "ArrowLeft":
      dx = -step;
      break;
    case "ArrowRight":
      dx = step;
      break;
    case "ArrowUp":
      dz = -step;
      break;
    case "ArrowDown":
      dz = step;
      break;
    default:
      return;
  }

  if (selection.kind === "part" || selection.kind === "parts") {
    const parts = [];
    for (const id of selectionPartIds(selection, project)) {
      const part = project.parts.find((candidate) => candidate.id === id);
      if (part) {
        parts.push(part);
      }
    }
    if (parts.length === 0) {
      return;
    }
    event.preventDefault();
    for (const part of parts) {
      const id = part.id;
      // Offsets are applied to the latest project once earlier keys have landed,
      // so fast repeated presses never overwrite one another.
      void store.applyLatest(
        (latest) => {
          const target = latest.parts.find((candidate) => candidate.id === id);
          if (!target) {
            return null;
          }
          const patch = {
            x: roundMm(target.x + dx),
            z: roundMm(target.z + dz),
          };
          return { type: "updatePart", id: target.id, patch };
        },
        { coalesce: `nudge:${id}` },
      );
    }
    return;
  }

  if (selection.kind === "light") {
    const light = project.lights.find((candidate) => candidate.id === selection.id);
    if (!light) {
      return;
    }
    event.preventDefault();
    const id = light.id;
    void store.applyLatest(
      (latest) => {
        const target = latest.lights.find((candidate) => candidate.id === id);
        if (!target) {
          return null;
        }
        return {
          type: "updateLight",
          id: target.id,
          patch: { x: roundMm(target.x + dx), z: roundMm(target.z + dz) },
        };
      },
      { coalesce: `nudge-light:${id}` },
    );
    return;
  }

  const label = project.labels.find((candidate) => candidate.id === selection.id);
  if (!label) {
    return;
  }
  event.preventDefault();
  const id = label.id;
  void store.applyLatest(
    (latest) => {
      const target = latest.labels.find((candidate) => candidate.id === id);
      if (!target) {
        return null;
      }
      return {
        type: "updateLabel",
        id: target.id,
        patch: { x: roundMm(target.x + dx), z: roundMm(target.z + dz) },
      };
    },
    { coalesce: `nudge-label:${id}` },
  );
}

/**
 * Global editor shortcuts. Fields keep their own keys (Escape reverts and
 * blurs inside the field); dialogs handle their own Escape and focus traps.
 */
export function useKeyboard(): void {
  useEffect(() => {
    /* Track the pointer so Ctrl+A can anchor both the popup and the new part. */
    const pointer = {
      x: Math.round(window.innerWidth / 2),
      y: Math.round(window.innerHeight / 2),
    };
    const onPointerMove = (event: PointerEvent): void => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    };
    const onPointerDown = (event: PointerEvent): void => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      blurTextEntryOnPress(event.target);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || isTextEntry(event.target)) {
        return;
      }
      const store = useAppStore.getState();
      if (store.dialog !== null || store.project === null || event.altKey) {
        return;
      }
      const key = event.key;
      const lower = key.toLowerCase();
      const mod = event.ctrlKey || event.metaKey;

      if (mod) {
        if (lower === "z") {
          event.preventDefault();
          if (event.shiftKey) {
            useAppStore.getState().redo();
          } else {
            useAppStore.getState().undo();
          }
          return;
        }
        if (lower === "y") {
          event.preventDefault();
          useAppStore.getState().redo();
          return;
        }
        if (lower === "c") {
          event.preventDefault();
          if (!event.repeat) {
            runCommand("edit.copy");
          }
          return;
        }
        if (lower === "v") {
          event.preventDefault();
          if (!event.repeat) {
            runCommand("edit.paste");
          }
          return;
        }
        if (lower === "g") {
          event.preventDefault();
          if (!event.repeat) {
            runCommand(event.shiftKey ? "edit.ungroup" : "edit.group");
          }
          return;
        }
        if (lower === "d") {
          event.preventDefault();
          if (!event.repeat) {
            runCommand("edit.duplicate");
          }
          return;
        }
        if (lower === "a") {
          event.preventDefault();
          if (!event.repeat) {
            useAppStore.getState().openQuickAdd({
              x: pointer.x,
              y: pointer.y,
              world: resolveStagePoint(pointer.x, pointer.y),
            });
          }
          return;
        }
        if (lower === "r") {
          event.preventDefault();
          if (!event.repeat) {
            runCommand("view.reset");
          }
          return;
        }
        if (lower === "n") {
          event.preventDefault();
          if (!event.repeat) {
            runCommand("file.new");
          }
          return;
        }
        if (lower === "o") {
          event.preventDefault();
          if (!event.repeat) {
            runCommand("file.open");
          }
          return;
        }
        if (lower === "s") {
          event.preventDefault();
          if (!event.repeat) {
            runCommand(event.shiftKey ? "file.saveAs" : "file.save");
          }
          return;
        }
        if (lower === "e") {
          event.preventDefault();
          if (!event.repeat) {
            runCommand("file.export");
          }
          return;
        }
        if (key === "/" || key === "?") {
          event.preventDefault();
          if (!event.repeat) {
            runCommand("view.shortcuts");
          }
          return;
        }
        if (key === "=" || key === "+") {
          event.preventDefault();
          const current = useAppStore.getState();
          current.setZoom(current.zoom + ZOOM_STEP);
          return;
        }
        if (key === "-" || key === "_") {
          event.preventDefault();
          const current = useAppStore.getState();
          current.setZoom(current.zoom - ZOOM_STEP);
          return;
        }
        return;
      }

      if (store.quickAdd) {
        // The quick-add popup consumes its own Escape and outside presses.
        return;
      }

      if ((key === " " || event.code === "Space") && !isInteractiveControl(event.target)) {
        const project = store.project;
        if (!project) {
          return;
        }
        const flags = effectiveLayerFlags(project);
        const toggleIds: number[] = [];
        for (const id of selectionPartIds(store.selection, project)) {
          const part = project.parts.find((candidate) => candidate.id === id);
          if (
            !part ||
            flags.hiddenParts.has(id) ||
            flags.lockedParts.has(id)
          ) {
            continue;
          }
          if (
            part.kind === "Toggle" ||
            part.kind === "Led" ||
            part.kind === "Footswitch"
          ) {
            toggleIds.push(id);
          }
        }
        if (toggleIds.length > 0) {
          event.preventDefault();
          if (event.repeat) {
            return;
          }
          void store.applyLatest((latest) => {
            const latestFlags = effectiveLayerFlags(latest);
            const updates: { id: number; patch: { on: boolean } }[] = [];
            for (const id of toggleIds) {
              const part = latest.parts.find((candidate) => candidate.id === id);
              if (
                !part ||
                latestFlags.hiddenParts.has(id) ||
                latestFlags.lockedParts.has(id) ||
                (part.kind !== "Toggle" &&
                  part.kind !== "Led" &&
                  part.kind !== "Footswitch")
              ) {
                continue;
              }
              updates.push({ id, patch: { on: !part.on } });
            }
            return updates.length > 0
              ? { type: "updateParts" as const, updates }
              : null;
          });
          return;
        }
      }

      if (key === "Delete" || key === "Backspace") {
        const deletable = selectionTargets(store.selection).some(
          (target) =>
            target.kind === "part" ||
            target.kind === "label" ||
            target.kind === "light" ||
            target.kind === "group",
        );
        if (
          deletable &&
          !(store.project && isSelectionLocked(store.project, store.selection))
        ) {
          event.preventDefault();
          deleteSelection();
        }
        return;
      }

      if (key === "Escape") {
        if (store.selection.kind !== "enclosure") {
          event.preventDefault();
          useAppStore.getState().select({ kind: "enclosure" });
        }
        return;
      }

      if (key.startsWith("Arrow")) {
        // A focused slider owns its arrow keys for native stepping.
        if (isRangeInput(event.target)) {
          return;
        }
        const valuePartId = selectedValuePartId(store.selection, store.project);
        if (
          valuePartId !== null &&
          (key === "ArrowLeft" || key === "ArrowRight")
        ) {
          event.preventDefault();
          const delta =
            (key === "ArrowRight" ? 1 : -1) *
            (event.shiftKey ? SLIDER_VALUE_COARSE_STEP : SLIDER_VALUE_STEP);
          void store.applyLatest(
            (latest) => {
              const part = latest.parts.find((candidate) => candidate.id === valuePartId);
              if (!part || (part.kind !== "Slider" && part.kind !== "Knob")) {
                return null;
              }
              const patch = stepPartValuePatch(part, delta);
              return patch ? { type: "updatePart", id: valuePartId, patch } : null;
            },
            { coalesce: `value-part:${valuePartId}` },
          );
          return;
        }
        nudge(event, key, event.shiftKey);
        return;
      }

      if (key === "Tab" && !event.shiftKey) {
        event.preventDefault();
        if (!event.repeat) {
          runCommand("view.toggle");
        }
        return;
      }

      if (event.repeat) {
        return;
      }

      if (key === "2") {
        event.preventDefault();
        useAppStore.getState().setViewMode("3d");
        return;
      }
      if (key === "3") {
        event.preventDefault();
        useAppStore.getState().setViewMode("fast");
        return;
      }
      if (lower === "v") {
        event.preventDefault();
        runCommand("view.toggle");
        return;
      }
      if (lower === "g") {
        event.preventDefault();
        runCommand("view.gridRuler");
        return;
      }
      if (lower === "s") {
        event.preventDefault();
        runCommand("view.snap");
        return;
      }
      if (key === "0") {
        event.preventDefault();
        runCommand("view.fit");
        return;
      }
      if (key === "?") {
        event.preventDefault();
        runCommand("view.shortcuts");
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);
}
