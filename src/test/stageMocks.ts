import { cleanup, type RenderResult } from "@testing-library/react";
import { expect } from "vitest";
import { topPpm } from "@/lib/format";
import { createInitialData, useAppStore } from "@/state/store";
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from "@/lib/types";
import type { Action, GroupKind, LayerNode, Project } from "@/lib/types";
import { mocked, rect } from "@/test/factories";

type View = Pick<RenderResult, "container">;

/** Controllable in-memory applyAction reducer shared by the stage tests. */
export async function reduceStageAction(
  project: Project,
  action: Action,
): Promise<Project> {
  if (action.type === "movePart") {
    return {
      ...project,
      parts: project.parts.map((part) =>
        part.id === action.id ? { ...part, x: action.x, z: action.z } : part,
      ),
    };
  }
  if (action.type === "updatePart") {
    return {
      ...project,
      parts: project.parts.map((part) =>
        part.id === action.id ? { ...part, ...action.patch } : part,
      ),
    };
  }
  if (action.type === "updateParts") {
    return {
      ...project,
      parts: project.parts.map((part) => {
        const update = action.updates.find((entry) => entry.id === part.id);
        return update ? { ...part, ...update.patch } : part;
      }),
    };
  }
  if (action.type === "updateLabel") {
    return {
      ...project,
      labels: project.labels.map((label) =>
        label.id === action.id ? { ...label, ...action.patch } : label,
      ),
    };
  }
  return project;
}

/** Resets the stage store to a fresh app state for one test. */
export function resetStageStore(
  project: Project,
  viewMode: "fast" | "3d",
): void {
  cleanup();
  useAppStore.setState(createInitialData());
  useAppStore.setState({ project, viewMode });
}

/**
 * Resets the mocked IPC layer used by both stage suites. `pendingPreview`
 * keeps `renderPreview` unresolved, as the 3D stage expects until a frame is
 * supplied; `resetArtworkSrc` is optional because the 3D stage does not touch
 * artwork thumbnails in its shared setup.
 */
export function installStageIpcMock(
  options: { pendingPreview?: boolean; resetArtworkSrc?: boolean } = {},
): void {
  if (options.resetArtworkSrc !== false) {
    mocked.artworkSrc.mockReset().mockResolvedValue("data:image/png;base64,");
  }
  mocked.renderPreview.mockReset();
  if (options.pendingPreview) {
    mocked.renderPreview.mockReturnValue(new Promise(() => undefined));
  }
  mocked.applyAction.mockReset().mockImplementation(reduceStageAction);
}

/** Last action passed to the mocked IPC `applyAction`. */
export function lastApplyAction(): Action | undefined {
  return mocked.applyAction.mock.calls.at(-1)?.[1];
}

/** The preview stage frame element. */
export function frameOf(view: View): HTMLElement {
  return view.container.querySelector(".stage-frame") as HTMLElement;
}

/** Label overlay span by label id. */
export function labelSpanOf(view: View, id = 1): HTMLElement {
  return view.container.querySelector(`[data-label-id="${id}"]`) as HTMLElement;
}

export function groupSelectionOf(view: View): Element | null {
  return view.container.querySelector('[data-group-selection="true"]');
}

/** Parses a `translate(x y)` SVG transform and asserts it was present. */
export function translateOf(element: Element): { x: number; y: number } {
  const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
    element.getAttribute("transform") ?? "",
  );
  expect(match).not.toBeNull();
  return { x: Number(match?.[1]), y: Number(match?.[2]) };
}

export function partResizeHandle(
  view: View,
  partId: number,
  handle: number,
): SVGGElement {
  return view.container.querySelector(
    `[data-resize-part="${partId}"][data-resize-handle="${handle}"]`,
  ) as SVGGElement;
}

export function groupResizeHandle(view: View, handle: number): SVGGElement {
  return view.container.querySelector(
    `[data-resize-group="true"][data-resize-handle="${handle}"]`,
  ) as SVGGElement;
}

export function rotatePartHandle(view: View, partId: number): SVGGElement {
  return view.container.querySelector(
    `[data-rotate-handle="${partId}"]`,
  ) as SVGGElement;
}

export function groupRotateHandle(view: View): SVGGElement {
  return view.container.querySelector(
    '[data-rotate-group="true"]',
  ) as SVGGElement;
}

/** Client-space position of an SVG transform point on the shared stage rect. */
export function stageTranslatePoint(view: View, handle: number): {
  element: SVGGElement;
  x: number;
  y: number;
} {
  const element = groupResizeHandle(view, handle);
  const { x, y } = translateOf(element);
  return {
    element,
    x: (x / LOGICAL_WIDTH) * rect.width,
    y: (y / LOGICAL_HEIGHT) * rect.height,
  };
}

/** Maps a world-space point to client coordinates for the fast stage. */
export function stageClient(
  project: Project,
  worldX: number,
  worldZ: number,
): { clientX: number; clientY: number } {
  const ppm = topPpm(project.enclosure);
  return {
    clientX: rect.left + (0.5 + (worldX * ppm) / LOGICAL_WIDTH) * rect.width,
    clientY: rect.top + (0.5 + (worldZ * ppm) / LOGICAL_HEIGHT) * rect.height,
  };
}

/** Builds an expanded layer group fixture. */
export function makeGroupLayer(
  id: number,
  name: string,
  children: LayerNode[],
  group_type: GroupKind = "organize",
): LayerNode {
  return {
    kind: "group",
    group: {
      group_type,
      id,
      name,
      collapsed: false,
      visible: true,
      locked: false,
      color_tag: 0,
      children,
    },
  };
}
