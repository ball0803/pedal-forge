/**
 * Helpers for the layer tree shared by the Layers panel, canvas picking,
 * rendering overlays and the inspector lock state.
 *
 * The tree is ordered front-to-back (index 0 is the top row in the panel).
 * Labels are drawn back-to-front, so their draw order is the reverse of the
 * tree order.
 */

import type {
  Label,
  LayerGroup,
  LayerNode,
  LayerRef,
  Project,
  Selection,
} from "./types";

/* Colour tags ------------------------------------------------------------- */

export const LAYER_COLOR_LABELS = [
  "No color",
  "Red",
  "Orange",
  "Amber",
  "Green",
  "Teal",
  "Blue",
  "Violet",
  "Pink",
] as const;

/** Palette for colour tags 1..=8. */
export const LAYER_COLOR_SWATCHES = [
  "#ef5f63",
  "#f28b5c",
  "#e3c14a",
  "#55c98a",
  "#3fc4b2",
  "#6ea8ff",
  "#b58cff",
  "#f07ab5",
] as const;

/** CSS colour of a colour tag, or null for tag 0 / out of range. */
export function layerColor(tag: number): string | null {
  if (!Number.isFinite(tag)) {
    return null;
  }
  const index = Math.round(tag) - 1;
  return index >= 0 && index < LAYER_COLOR_SWATCHES.length
    ? LAYER_COLOR_SWATCHES[index]
    : null;
}

/* References -------------------------------------------------------------- */

export function layerRefKey(ref: LayerRef): string {
  return `${ref.kind}:${ref.id}`;
}

export function layerRefsEqual(a: LayerRef, b: LayerRef): boolean {
  return a.kind === b.kind && a.id === b.id;
}

export function layerNodeRef(node: LayerNode): LayerRef {
  if (node.kind === "group") {
    return { kind: "group", id: node.group.id };
  }
  return { kind: node.kind, id: node.id };
}

/** Every layer node addressed by a selection (empty for special rows). */
export function selectionLayerRefs(selection: Selection): LayerRef[] {
  if (selection.kind === "enclosure" || selection.kind === "background") {
    return [];
  }
  if (selection.kind === "parts") {
    return selection.ids.map((id) => ({ kind: "part", id }));
  }
  return [{ kind: selection.kind, id: selection.id }];
}

export function selectionLayerRef(selection: Selection): LayerRef | null {
  return selectionLayerRefs(selection)[0] ?? null;
}

/** Part ids addressed by a selection, in selection order. */
export function selectionPartIds(selection: Selection): number[] {
  if (selection.kind === "part") {
    return [selection.id];
  }
  if (selection.kind === "parts") {
    return selection.ids;
  }
  return [];
}

/* Tree lookup -------------------------------------------------------------- */

export interface LayerLocation {
  /** Parent group id, or null for the project root. */
  parent: number | null;
  index: number;
}

export function findLayerLocation(
  layers: readonly LayerNode[],
  target: LayerRef,
): LayerLocation | null {
  const walk = (
    nodes: readonly LayerNode[],
    parent: number | null,
  ): LayerLocation | null => {
    for (let index = 0; index < nodes.length; index += 1) {
      const node = nodes[index];
      if (layerRefsEqual(layerNodeRef(node), target)) {
        return { parent, index };
      }
      if (node.kind === "group") {
        const found = walk(node.group.children, node.group.id);
        if (found) {
          return found;
        }
      }
    }
    return null;
  };
  return walk(layers, null);
}

export function findLayerNode(
  layers: readonly LayerNode[],
  target: LayerRef,
): LayerNode | null {
  for (const node of layers) {
    if (layerRefsEqual(layerNodeRef(node), target)) {
      return node;
    }
    if (node.kind === "group") {
      const found = findLayerNode(node.group.children, target);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

export function findGroup(
  layers: readonly LayerNode[],
  id: number,
): LayerGroup | null {
  for (const node of layers) {
    if (node.kind === "group") {
      if (node.group.id === id) {
        return node.group;
      }
      const found = findGroup(node.group.children, id);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

export function collectGroupIds(layers: readonly LayerNode[]): number[] {
  const ids: number[] = [];
  const walk = (nodes: readonly LayerNode[]): void => {
    for (const node of nodes) {
      if (node.kind === "group") {
        ids.push(node.group.id);
        walk(node.group.children);
      }
    }
  };
  walk(layers);
  return ids;
}

/** True when `needleId` is `rootId` or lives anywhere inside group `rootId`. */
export function groupContainsGroup(
  layers: readonly LayerNode[],
  rootId: number,
  needleId: number,
): boolean {
  const nodeContains = (node: LayerNode, needle: number): boolean => {
    if (node.kind !== "group") {
      return false;
    }
    return (
      node.group.id === needle ||
      node.group.children.some((child) => nodeContains(child, needle))
    );
  };
  const walk = (nodes: readonly LayerNode[]): boolean => {
    for (const node of nodes) {
      if (node.kind === "group") {
        if (node.group.id === rootId) {
          return nodeContains(node, needleId);
        }
        if (walk(node.group.children)) {
          return true;
        }
      }
    }
    return false;
  };
  return walk(layers);
}

/** Group ids from the outermost ancestor to the immediate parent. */
export function ancestorGroupIds(
  layers: readonly LayerNode[],
  target: LayerRef,
): number[] {
  const walk = (nodes: readonly LayerNode[], path: number[]): number[] | null => {
    for (const node of nodes) {
      if (layerRefsEqual(layerNodeRef(node), target)) {
        return path;
      }
      if (node.kind === "group") {
        const found = walk(node.group.children, [...path, node.group.id]);
        if (found) {
          return found;
        }
      }
    }
    return null;
  };
  return walk(layers, []) ?? [];
}

/** The first (outermost) locked ancestor group, or null. */
export function lockedAncestorGroupId(
  layers: readonly LayerNode[],
  target: LayerRef,
): number | null {
  const contains = (nodes: readonly LayerNode[]): boolean => {
    for (const node of nodes) {
      if (layerRefsEqual(layerNodeRef(node), target)) {
        return true;
      }
      if (node.kind === "group" && contains(node.group.children)) {
        return true;
      }
    }
    return false;
  };
  const walk = (nodes: readonly LayerNode[]): number | null => {
    for (const node of nodes) {
      if (node.kind === "group") {
        if (node.group.locked && contains([node])) {
          return node.group.id;
        }
        const found = walk(node.group.children);
        if (found !== null) {
          return found;
        }
      }
    }
    return null;
  };
  return walk(layers);
}

/* Effective visibility / lock --------------------------------------------- */

export interface LayerFlags {
  hiddenParts: Set<number>;
  hiddenLabels: Set<number>;
  hiddenLights: Set<number>;
  lockedParts: Set<number>;
  lockedLabels: Set<number>;
  lockedLights: Set<number>;
}

export function effectiveLayerFlags(project: Project): LayerFlags {
  const flags: LayerFlags = {
    hiddenParts: new Set(),
    hiddenLabels: new Set(),
    hiddenLights: new Set(),
    lockedParts: new Set(),
    lockedLabels: new Set(),
    lockedLights: new Set(),
  };
  for (const part of project.parts) {
    if (!part.visible) {
      flags.hiddenParts.add(part.id);
    }
    if (part.locked) {
      flags.lockedParts.add(part.id);
    }
  }
  for (const label of project.labels) {
    if (!label.visible) {
      flags.hiddenLabels.add(label.id);
    }
    if (label.locked) {
      flags.lockedLabels.add(label.id);
    }
  }
  for (const light of project.lights ?? []) {
    if (!light.visible) {
      flags.hiddenLights.add(light.id);
    }
    if (light.locked) {
      flags.lockedLights.add(light.id);
    }
  }
  const walk = (nodes: readonly LayerNode[], hidden: boolean, locked: boolean): void => {
    for (const node of nodes) {
      if (node.kind === "group") {
        walk(
          node.group.children,
          hidden || !node.group.visible,
          locked || node.group.locked,
        );
      } else if (node.kind === "part") {
        if (hidden) {
          flags.hiddenParts.add(node.id);
        }
        if (locked) {
          flags.lockedParts.add(node.id);
        }
      } else if (node.kind === "label") {
        if (hidden) {
          flags.hiddenLabels.add(node.id);
        }
        if (locked) {
          flags.lockedLabels.add(node.id);
        }
      } else {
        if (hidden) {
          flags.hiddenLights.add(node.id);
        }
        if (locked) {
          flags.lockedLights.add(node.id);
        }
      }
    }
  };
  walk(project.layers, false, false);
  return flags;
}

export function isRefHidden(flags: LayerFlags, ref: LayerRef): boolean {
  if (ref.kind === "part") {
    return flags.hiddenParts.has(ref.id);
  }
  if (ref.kind === "label") {
    return flags.hiddenLabels.has(ref.id);
  }
  if (ref.kind === "light") {
    return flags.hiddenLights.has(ref.id);
  }
  return false;
}

export function isRefLocked(flags: LayerFlags, ref: LayerRef): boolean {
  if (ref.kind === "part") {
    return flags.lockedParts.has(ref.id);
  }
  if (ref.kind === "label") {
    return flags.lockedLabels.has(ref.id);
  }
  if (ref.kind === "light") {
    return flags.lockedLights.has(ref.id);
  }
  return false;
}

export function isSelectionLocked(project: Project, selection: Selection): boolean {
  const refs = selectionLayerRefs(selection);
  if (refs.length === 0) {
    return false;
  }
  const flags = effectiveLayerFlags(project);
  return refs.some((ref) => isRefLocked(flags, ref));
}

/* Label draw order -------------------------------------------------------- */

/** Labels in draw order (back-to-front), following the layer tree. */
export function labelsInDrawOrder(project: Project): Label[] {
  const ids: number[] = [];
  const walk = (nodes: readonly LayerNode[]): void => {
    for (const node of nodes) {
      if (node.kind === "group") {
        walk(node.group.children);
      } else if (node.kind === "label") {
        ids.push(node.id);
      }
    }
  };
  walk(project.layers);
  const byId = new Map(project.labels.map((label) => [label.id, label]));
  const seen = new Set<number>();
  const out: Label[] = [];
  for (const id of ids.reverse()) {
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    const label = byId.get(id);
    if (label) {
      out.push(label);
    }
  }
  // Defensive: labels absent from the tree stay in array order on top.
  for (const label of project.labels) {
    if (!seen.has(label.id)) {
      seen.add(label.id);
      out.push(label);
    }
  }
  return out;
}

/** Counts all item leaves (parts, labels, lights) inside a layer node. */
export function countNodeItems(node: LayerNode): number {
  if (node.kind !== "group") {
    return 1;
  }
  return node.group.children.reduce((sum, child) => sum + countNodeItems(child), 0);
}
