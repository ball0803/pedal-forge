/**
 * Helpers for the layer tree shared by the Layers panel, canvas picking,
 * rendering overlays and the inspector lock state.
 *
 * The tree is ordered front-to-back (index 0 is the top row in the panel).
 * Labels are drawn back-to-front, so their draw order is the reverse of the
 * tree order.
 */

import type {
  GroupKind,
  Label,
  LayerGroup,
  LayerNode,
  LayerRef,
  LayerTarget,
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

/** Stable key for any row in the Layers panel (including fixed rows). */
export function layerTargetKey(target: LayerTarget): string {
  if (target.kind === "background" || target.kind === "enclosure") {
    return target.kind;
  }
  return layerRefKey(target);
}

export function layerTargetsEqual(a: LayerTarget, b: LayerTarget): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (a.kind === "background" || a.kind === "enclosure") {
    return true;
  }
  return a.id === (b as { id: number }).id;
}

/** Every Layers-panel row addressed by a selection, in order. */
export function selectionTargets(selection: Selection): LayerTarget[] {
  if (selection.kind === "enclosure") {
    return [{ kind: "enclosure" }];
  }
  if (selection.kind === "background") {
    return [{ kind: "background" }];
  }
  if (selection.kind === "layers") {
    return selection.refs;
  }
  if (selection.kind === "parts") {
    return selection.ids.map((id) => ({ kind: "part", id }));
  }
  return [{ kind: selection.kind, id: selection.id }];
}

/** Builds a canonical selection from layer rows (single, part multi, or mixed). */
export function selectionFromTargets(targets: readonly LayerTarget[]): Selection {
  const unique: LayerTarget[] = [];
  const seen = new Set<string>();
  for (const target of targets) {
    const key = layerTargetKey(target);
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(target);
    }
  }
  if (unique.length === 0) {
    return { kind: "enclosure" };
  }
  if (unique.length === 1) {
    const only = unique[0];
    if (only.kind === "enclosure" || only.kind === "background") {
      return only;
    }
    if (only.kind === "part") {
      return { kind: "part", id: only.id };
    }
    if (only.kind === "label") {
      return { kind: "label", id: only.id };
    }
    if (only.kind === "light") {
      return { kind: "light", id: only.id };
    }
    return { kind: "group", id: only.id };
  }
  if (unique.every((target) => target.kind === "part")) {
    return { kind: "parts", ids: unique.map((target) => (target as { id: number }).id) };
  }
  return { kind: "layers", refs: unique };
}

/** Layer tree refs addressed by a selection (special rows excluded). */
export function selectionLayerRefs(selection: Selection): LayerRef[] {
  return selectionTargets(selection).filter(
    (target): target is LayerRef =>
      target.kind !== "enclosure" && target.kind !== "background",
  );
}

export function selectionLayerRef(selection: Selection): LayerRef | null {
  return selectionLayerRefs(selection)[0] ?? null;
}

/**
 * Resolves a selection to concrete leaf layers, expanding every selected
 * group into its descendants (recursively, in tree order).
 */
export function selectionLeafRefs(project: Project, selection: Selection): LayerRef[] {
  const out: LayerRef[] = [];
  const seen = new Set<string>();
  const addLeaf = (ref: LayerRef): void => {
    const key = layerRefKey(ref);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(ref);
    }
  };
  const addNode = (node: LayerNode): void => {
    if (node.kind === "group") {
      for (const child of node.group.children) {
        addNode(child);
      }
      return;
    }
    addLeaf({ kind: node.kind, id: node.id });
  };
  const addTarget = (target: LayerTarget): void => {
    if (target.kind === "enclosure" || target.kind === "background") {
      return;
    }
    if (target.kind === "group") {
      const group = findGroup(project.layers, target.id);
      if (group) {
        for (const child of group.children) {
          addNode(child);
        }
      }
      return;
    }
    addLeaf(target);
  };
  for (const target of selectionTargets(selection)) {
    addTarget(target);
  }
  return out;
}

/**
 * Part ids addressed by a selection, in selection order. When `project` is
 * supplied, selected groups expand to every part inside them.
 */
export function selectionPartIds(selection: Selection, project?: Project): number[] {
  const targets = project ? selectionLeafRefs(project, selection) : selectionTargets(selection);
  const ids: number[] = [];
  for (const target of targets) {
    if (target.kind === "part" && !ids.includes(target.id)) {
      ids.push(target.id);
    }
  }
  return ids;
}

/**
 * Toggles any layer target (part, label, light, group) in a selection
 * (Ctrl/Cmd-click): removes it when already selected, otherwise adds it.
 * Mixed selections are canonicalized through `selectionFromTargets`.
 */
export function toggleLayerTargetSelection(
  selection: Selection,
  target: LayerRef,
): Selection {
  const current = selectionTargets(selection).filter(
    (candidate): candidate is LayerRef =>
      candidate.kind !== "enclosure" && candidate.kind !== "background",
  );
  const key = layerTargetKey(target);
  const exists = current.some((candidate) => layerTargetKey(candidate) === key);
  const next = exists
    ? current.filter((candidate) => layerTargetKey(candidate) !== key)
    : [...current, target];
  return selectionFromTargets(next);
}

/** Toggles one part in a selection, preserving any other selected targets. */
export function togglePartSelection(selection: Selection, id: number): Selection {
  return toggleLayerTargetSelection(selection, { kind: "part", id });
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

/** True when the group places its children into one composite unit. */
export function isPartGroup(group: LayerGroup | null | undefined): boolean {
  return group?.group_type === "part";
}

/** Outermost part-group ancestor of a layer ref, or null when ungrouped. */
export function enclosingPartGroup(
  layers: readonly LayerNode[],
  target: LayerRef,
): LayerGroup | null {
  if (target.kind === "group") {
    return null;
  }
  for (const id of ancestorGroupIds(layers, target)) {
    const group = findGroup(layers, id);
    if (isPartGroup(group)) {
      return group;
    }
  }
  return null;
}

/**
 * Resolves a clicked/selected leaf to the part group that owns it, when that
 * group treats its contents as one composite item. Pass `exact` (Alt+click) to
 * bypass every enclosing part group and return the leaf itself.
 */
export function layerUnitRef(
  layers: readonly LayerNode[],
  target: LayerRef,
  exact = false,
): LayerRef {
  if (exact || target.kind === "group") {
    return target;
  }
  const group = enclosingPartGroup(layers, target);
  return group ? { kind: "group", id: group.id } : target;
}

export function groupKindLabel(kind: GroupKind): string {
  return kind === "part" ? "part group" : "organize group";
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

export function isTargetLocked(
  project: Project,
  target: LayerTarget,
  flags: LayerFlags = effectiveLayerFlags(project),
): boolean {
  if (target.kind === "background") {
    return project.background?.locked === true;
  }
  if (target.kind === "enclosure") {
    return false;
  }
  if (target.kind === "group") {
    return lockedAncestorGroupId(project.layers, target) !== null;
  }
  return isRefLocked(flags, target);
}

export function isSelectionLocked(project: Project, selection: Selection): boolean {
  const targets = selectionTargets(selection);
  if (targets.length === 0) {
    return false;
  }
  const flags = effectiveLayerFlags(project);
  return targets.some((target) => isTargetLocked(project, target, flags));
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
