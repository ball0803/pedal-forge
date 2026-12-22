import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { useAppStore } from "@/state/store";
import {
  formatEnclosureDims,
  formatLabelSummary,
  rgbCss,
  shortPresetName,
} from "@/lib/format";
import {
  KIND_LABELS,
  LAYERS_COLOR_TAG,
  LAYERS_DELETE,
  LAYERS_DELETE_GROUP,
  LAYERS_DUPLICATE,
  LAYERS_EMPTY,
  LAYERS_GROUP_IN_NEW,
  LAYERS_HIDE,
  LAYERS_HIDDEN_BY_GROUP,
  LAYERS_LOCK,
  LAYERS_MOVE_TOP_LEVEL,
  LAYERS_NEW_GROUP,
  LAYERS_NEW_GROUP_INSIDE,
  LAYERS_PART_GROUP_BADGE,
  LAYERS_PART_GROUP_TITLE,
  LAYERS_RENAME,
  LAYERS_ROOT_DROP,
  LAYERS_SHOW,
  LAYERS_TITLE,
  LAYERS_UNGROUP,
  LAYERS_UNLOCK,
  LIGHT_KIND_LABELS,
  OUTLINE_BACKGROUND,
  OUTLINE_EMPTY_LABEL_TEXT,
  OUTLINE_ENCLOSURE,
} from "@/lib/labels";
import { backgroundSummary, resolveBackground } from "@/lib/background";
import {
  LAYER_COLOR_LABELS,
  LAYER_COLOR_SWATCHES,
  ancestorGroupIds,
  collectGroupIds,
  countNodeItems,
  effectiveLayerFlags,
  findGroup,
  findLayerLocation,
  findLayerNode,
  groupContainsGroup,
  groupKindLabel,
  isRefLocked,
  layerColor,
  layerRefKey,
  layerRefsEqual,
  layerTargetsEqual,
  selectionFromTargets,
  selectionLayerRefs,
  selectionTargets,
  type LayerFlags,
} from "@/lib/layers";
import type {
  Action,
  Label,
  LayerGroup,
  LayerNode,
  LayerRef,
  LayerTarget,
  Light,
  Part,
  Project,
  Selection,
} from "@/lib/types";
import {
  IconBox,
  IconChevronDown,
  IconChevronRight,
  IconEye,
  IconEyeOff,
  IconFolder,
  IconFolderPlus,
  IconImage,
  IconLayers,
  IconLabel,
  IconLight,
  IconLock,
  IconPencil,
  IconTrash,
  IconUngroup,
  IconUnlock,
  IconX,
  IconCopy,
  IconChevronUp,
  IconGroup,
  PartIcon,
} from "./icons";

type DropPosition = "before" | "after" | "inside";

interface DropTarget {
  target: LayerRef;
  position: DropPosition;
}

type DropState = DropTarget | "root" | null;

interface EditingState {
  ref: LayerRef;
  value: string;
}

interface MenuState {
  ref: LayerRef;
  x: number;
  y: number;
}

interface RowInfo {
  ref: LayerRef;
  node: LayerNode;
  group?: LayerGroup;
  part?: Part;
  label?: Label;
  light?: Light;
  name: string;
  emptyLabel: boolean;
  colorTag: number;
  ownVisible: boolean;
  ownLocked: boolean;
}

function describeNode(project: Project, node: LayerNode): RowInfo | null {
  if (node.kind === "group") {
    const group = node.group;
    return {
      ref: { kind: "group", id: group.id },
      node,
      group,
      name: group.name.trim() === "" ? "Group" : group.name,
      emptyLabel: false,
      colorTag: group.color_tag,
      ownVisible: group.visible,
      ownLocked: group.locked,
    };
  }
  if (node.kind === "part") {
    const part = project.parts.find((candidate) => candidate.id === node.id);
    if (!part) {
      return null;
    }
    return {
      ref: { kind: "part", id: part.id },
      node,
      part,
      name: part.name,
      emptyLabel: false,
      colorTag: part.color_tag,
      ownVisible: part.visible,
      ownLocked: part.locked,
    };
  }
  if (node.kind === "label") {
    const label = project.labels.find((candidate) => candidate.id === node.id);
    if (!label) {
      return null;
    }
    const emptyLabel = label.text.trim() === "";
    return {
      ref: { kind: "label", id: label.id },
      node,
      label,
      name: emptyLabel ? OUTLINE_EMPTY_LABEL_TEXT : label.text,
      emptyLabel,
      colorTag: label.color_tag,
      ownVisible: label.visible,
      ownLocked: label.locked,
    };
  }
  const light = (project.lights ?? []).find((candidate) => candidate.id === node.id);
  if (!light) {
    return null;
  }
  return {
    ref: { kind: "light", id: light.id },
    node,
    light,
    name: light.name,
    emptyLabel: false,
    colorTag: light.color_tag,
    ownVisible: light.visible,
    ownLocked: light.locked,
  };
}

function describeRef(project: Project, ref: LayerRef): RowInfo | null {
  const node = findLayerNode(project.layers, ref);
  return node ? describeNode(project, node) : null;
}

function renameValue(info: RowInfo): string {
  if (info.group) {
    return info.group.name;
  }
  if (info.part) {
    return info.part.name;
  }
  if (info.label) {
    return info.label.text;
  }
  return info.light?.name ?? "";
}

function rowTooltip(info: RowInfo): string {
  if (info.group) {
    const count = countNodeItems(info.node);
    return `${info.group.name} — ${groupKindLabel(info.group.group_type)} · ${count} ${count === 1 ? "layer" : "layers"}`;
  }
  if (info.part) {
    return `${info.part.name} — ${KIND_LABELS[info.part.kind]}`;
  }
  if (info.label) {
    return info.emptyLabel
      ? OUTLINE_EMPTY_LABEL_TEXT
      : `${info.label.text} — ${formatLabelSummary(info.label)}`;
  }
  if (info.light) {
    return `${info.light.name} — ${LIGHT_KIND_LABELS[info.light.kind]} light${
      info.light.enabled ? "" : " (off)"
    }`;
  }
  return info.name;
}

function rowIcon(info: RowInfo, size: number): ReactNode {
  if (info.group) {
    return info.group.group_type === "part" ? (
      <IconBox size={size} />
    ) : (
      <IconFolder size={size} />
    );
  }
  if (info.part) {
    return <PartIcon kind={info.part.kind} size={size} />;
  }
  if (info.label) {
    return <IconLabel size={size} />;
  }
  if (info.light) {
    return <IconLight size={size} />;
  }
  return null;
}

function canDropLayer(
  layers: readonly LayerNode[],
  drag: LayerRef,
  target: LayerRef,
  position: DropPosition,
): boolean {
  if (layerRefsEqual(drag, target)) {
    return false;
  }
  if (position === "inside") {
    if (target.kind !== "group") {
      return false;
    }
    if (
      drag.kind === "group" &&
      (target.id === drag.id || groupContainsGroup(layers, drag.id, target.id))
    ) {
      return false;
    }
    return true;
  }
  const location = findLayerLocation(layers, target);
  if (!location) {
    return false;
  }
  if (
    drag.kind === "group" &&
    location.parent !== null &&
    (location.parent === drag.id || groupContainsGroup(layers, drag.id, location.parent))
  ) {
    return false;
  }
  return true;
}

function itemCountLabel(count: number): string {
  return `${count} ${count === 1 ? "layer" : "layers"}`;
}

/** Rows in the order they appear in the panel, including collapsed roots. */
function visibleTargetsInOrder(
  project: Project,
  enclosureCollapsed: boolean,
): LayerTarget[] {
  const out: LayerTarget[] = [{ kind: "enclosure" }];
  if (!enclosureCollapsed) {
    const walk = (nodes: readonly LayerNode[]): void => {
      for (const node of nodes) {
        out.push(layerNodeTarget(node));
        if (node.kind === "group" && !node.group.collapsed) {
          walk(node.group.children);
        }
      }
    };
    walk(project.layers);
  }
  out.push({ kind: "background" });
  return out;
}

function layerNodeTarget(node: LayerNode): LayerRef {
  return node.kind === "group"
    ? { kind: "group", id: node.group.id }
    : { kind: node.kind, id: node.id };
}

export function LayersPanel({ project }: { project: Project }) {
  const selection = useAppStore((s) => s.selection);
  const flags: LayerFlags = effectiveLayerFlags(project);
  const selTargets = selectionTargets(selection);

  const [editing, setEditing] = useState<EditingState | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [drag, setDrag] = useState<LayerRef | null>(null);
  const [drop, setDrop] = useState<DropState>(null);
  const [enclosureCollapsed, setEnclosureCollapsed] = useState(false);

  const dragRef = useRef<LayerRef | null>(null);
  const dropRef = useRef<DropState>(null);
  const editingRef = useRef<EditingState | null>(null);
  const cancelEditRef = useRef(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollKey = useRef<string | null>(null);
  const lastRevealedSelection = useRef<Selection | null>(null);
  const anchorRef = useRef<LayerTarget | null>(null);
  const visibleTargetsRef = useRef<LayerTarget[]>([]);
  visibleTargetsRef.current = visibleTargetsInOrder(project, enclosureCollapsed);

  const setEditingState = (next: EditingState | null): void => {
    editingRef.current = next;
    setEditing(next);
  };

  const setDropState = (next: DropState): void => {
    dropRef.current = next;
    setDrop(next);
  };

  useEffect(() => {
    editingRef.current = editing;
  }, [editing]);

  /* Reveal the selected layer when it is picked on the canvas while its group is collapsed. */
  useEffect(() => {
    if (selection.kind === "enclosure" || selection.kind === "background") {
      lastRevealedSelection.current = selection;
      pendingScrollKey.current = null;
      return;
    }
    if (lastRevealedSelection.current === selection) {
      return;
    }
    lastRevealedSelection.current = selection;
    const current = useAppStore.getState().project;
    if (!current) {
      return;
    }
    const refs = selectionLayerRefs(selection);
    if (refs.length === 0) {
      pendingScrollKey.current = null;
      return;
    }
    pendingScrollKey.current = layerRefKey(refs[0]);
    if (enclosureCollapsed) {
      setEnclosureCollapsed(false);
    }
    const collapsed = new Set<number>();
    for (const ref of refs) {
      for (const id of ancestorGroupIds(current.layers, ref)) {
        if (findGroup(current.layers, id)?.collapsed) {
          collapsed.add(id);
        }
      }
    }
    for (const id of collapsed) {
      void useAppStore
        .getState()
        .dispatch(
          { type: "updateLayerGroup", id, patch: { collapsed: false } },
          { coalesce: "reveal-layer" },
        );
    }
  }, [selection]);

  /* Scroll the layer dock to the selected row once its ancestors are expanded. */
  useEffect(() => {
    const key = pendingScrollKey.current;
    if (!key) {
      return;
    }
    const row = scrollRef.current?.querySelector<HTMLElement>(
      `[data-layer-key="${key}"]`,
    );
    if (!row) {
      return;
    }
    pendingScrollKey.current = null;
    row.scrollIntoView?.({ block: "nearest" });
  });

  /* Close the context menu on outside press, Escape, scroll or resize. */
  useEffect(() => {
    if (!menu) {
      return;
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (
        menuRef.current &&
        event.target instanceof Node &&
        menuRef.current.contains(event.target)
      ) {
        return;
      }
      setMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setMenu(null);
      }
    };
    const onDismiss = (): void => setMenu(null);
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
  }, [menu]);

  const dispatch = (action: Action): void => {
    void useAppStore.getState().dispatch(action);
  };

  const selectTargets = (targets: readonly LayerTarget[]): void => {
    useAppStore.getState().select(selectionFromTargets(targets));
  };

  const selectTarget = (target: LayerTarget): void => {
    selectTargets([target]);
  };

  const selectRef = (ref: LayerRef): void => {
    selectTarget(ref);
  };

  const handleTargetClick = (
    event: ReactMouseEvent,
    target: LayerTarget,
  ): void => {
    const isSelected = (candidate: LayerTarget): boolean =>
      selTargets.some((selected) => layerTargetsEqual(selected, candidate));
    const multi = event.ctrlKey || event.metaKey;
    if (event.shiftKey) {
      const order = visibleTargetsRef.current;
      const targetIndex = order.findIndex((candidate) =>
        layerTargetsEqual(candidate, target),
      );
      if (targetIndex < 0) {
        return;
      }
      const currentTargets = selectionTargets(useAppStore.getState().selection);
      const anchor = anchorRef.current ?? currentTargets[0] ?? target;
      const anchorIndex = order.findIndex((candidate) =>
        layerTargetsEqual(candidate, anchor),
      );
      if (anchorIndex < 0) {
        anchorRef.current = target;
        selectTargets([target]);
        return;
      }
      const lo = Math.min(anchorIndex, targetIndex);
      const hi = Math.max(anchorIndex, targetIndex);
      const range = order.slice(lo, hi + 1);
      if (multi) {
        for (const selected of currentTargets) {
          if (!range.some((candidate) => layerTargetsEqual(candidate, selected))) {
            range.push(selected);
          }
        }
      }
      selectTargets(range);
      return;
    }
    if (multi) {
      const currentTargets = selectionTargets(useAppStore.getState().selection);
      const next = isSelected(target)
        ? currentTargets.filter((candidate) => !layerTargetsEqual(candidate, target))
        : [...currentTargets, target];
      anchorRef.current = target;
      selectTargets(next);
      return;
    }
    anchorRef.current = target;
    selectTarget(target);
  };

  const toggleBackgroundVisible = (): void => {
    dispatch({
      type: "setBackground",
      patch: { visible: !(project.background?.visible ?? true) },
    });
  };

  const toggleBackgroundLocked = (): void => {
    dispatch({
      type: "setBackground",
      patch: { locked: !(project.background?.locked ?? false) },
    });
  };

  const toggleGroup = (group: LayerGroup): void => {
    dispatch({
      type: "updateLayerGroup",
      id: group.id,
      patch: { collapsed: !group.collapsed },
    });
  };

  const toggleVisible = (info: RowInfo): void => {
    dispatch({
      type: "updateLayer",
      node: info.ref,
      patch: { visible: !info.ownVisible },
    });
  };

  const toggleLocked = (info: RowInfo): void => {
    dispatch({
      type: "updateLayer",
      node: info.ref,
      patch: { locked: !info.ownLocked },
    });
  };

  const startEditing = (info: RowInfo): void => {
    if (info.ref.kind !== "group" && isRefLocked(flags, info.ref)) {
      return;
    }
    cancelEditRef.current = false;
    setEditingState({ ref: info.ref, value: renameValue(info) });
  };

  const commitEditing = (): void => {
    const current = editingRef.current;
    if (!current) {
      return;
    }
    setEditingState(null);
    const value = current.value;
    if (current.ref.kind === "group") {
      const name = value.trim().slice(0, 80);
      if (name) {
        dispatch({ type: "updateLayerGroup", id: current.ref.id, patch: { name } });
      }
    } else if (current.ref.kind === "part") {
      const name = value.trim().slice(0, 80);
      if (name) {
        dispatch({ type: "updatePart", id: current.ref.id, patch: { name } });
      }
    } else if (current.ref.kind === "light") {
      const name = value.trim().slice(0, 80);
      if (name) {
        dispatch({ type: "updateLight", id: current.ref.id, patch: { name } });
      }
    } else {
      dispatch({
        type: "updateLabel",
        id: current.ref.id,
        patch: { text: value.slice(0, 120) },
      });
    }
  };

  const createGroup = async (parent: number | null): Promise<void> => {
    setMenu(null);
    const before = useAppStore.getState().project;
    if (!before) {
      return;
    }
    const known = new Set(collectGroupIds(before.layers));
    await useAppStore.getState().dispatch({ type: "addLayerGroup", parent });
    const after = useAppStore.getState().project;
    if (!after) {
      return;
    }
    const created = collectGroupIds(after.layers).find((id) => !known.has(id));
    if (created === undefined) {
      return;
    }
    const group = findGroup(after.layers, created);
    cancelEditRef.current = false;
    setEditingState({
      ref: { kind: "group", id: created },
      value: group?.name ?? "Group",
    });
  };

  const groupNode = async (ref: LayerRef): Promise<void> => {
    setMenu(null);
    const before = useAppStore.getState().project;
    if (!before) {
      return;
    }
    const known = new Set(collectGroupIds(before.layers));
    await useAppStore.getState().dispatch({ type: "groupLayer", node: ref });
    const after = useAppStore.getState().project;
    if (!after) {
      return;
    }
    const created = collectGroupIds(after.layers).find((id) => !known.has(id));
    if (created === undefined) {
      return;
    }
    const group = findGroup(after.layers, created);
    cancelEditRef.current = false;
    setEditingState({
      ref: { kind: "group", id: created },
      value: group?.name ?? "Group",
    });
  };

  const startDrag = (event: ReactDragEvent<HTMLDivElement>, ref: LayerRef): void => {
    if (editingRef.current) {
      event.preventDefault();
      return;
    }
    dragRef.current = ref;
    setDrag(ref);
    setDropState(null);
    setMenu(null);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", layerRefKey(ref));
    }
  };

  const endDrag = (): void => {
    dragRef.current = null;
    setDrag(null);
    setDropState(null);
  };

  const handleRowDragOver = (
    event: ReactDragEvent<HTMLDivElement>,
    info: RowInfo,
  ): void => {
    const dragged = dragRef.current;
    if (!dragged) {
      return;
    }
    const current = useAppStore.getState().project;
    if (!current) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientY - rect.top) / Math.max(rect.height, 1);
    let position: DropPosition;
    if (info.group) {
      if (ratio < 0.3) {
        position = "before";
      } else if (ratio > 0.7) {
        position = "after";
      } else {
        position = "inside";
      }
    } else {
      position = ratio < 0.5 ? "before" : "after";
    }
    const target = info.ref;
    if (!canDropLayer(current.layers, dragged, target, position)) {
      if (dropRef.current !== null) {
        setDropState(null);
      }
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "move";
    }
    const previous = dropRef.current;
    if (
      previous === null ||
      previous === "root" ||
      !layerRefsEqual(previous.target, target) ||
      previous.position !== position
    ) {
      setDropState({ target, position });
    }
  };

  const handleRowDrop = (event: ReactDragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    const dragged = dragRef.current;
    const target = dropRef.current;
    const current = useAppStore.getState().project;
    if (!dragged || !target || target === "root" || !current) {
      endDrag();
      return;
    }
    let parent: number | null;
    let index: number;
    if (target.position === "inside") {
      if (target.target.kind !== "group") {
        endDrag();
        return;
      }
      parent = target.target.id;
      index = 0;
    } else {
      const location = findLayerLocation(current.layers, target.target);
      if (!location) {
        endDrag();
        return;
      }
      parent = location.parent;
      index = location.index + (target.position === "after" ? 1 : 0);
    }
    dispatch({ type: "moveLayer", node: dragged, parent, index });
    endDrag();
  };

  const handleRootDragOver = (event: ReactDragEvent<HTMLDivElement>): void => {
    if (!dragRef.current) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "move";
    }
    if (dropRef.current !== "root") {
      setDropState("root");
    }
  };

  const handleRootDrop = (event: ReactDragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    const dragged = dragRef.current;
    if (dragged) {
      dispatch({ type: "moveLayer", node: dragged, parent: null, index: 0 });
    }
    endDrag();
  };

  const openMenu = (event: ReactMouseEvent, ref: LayerRef): void => {
    event.preventDefault();
    event.stopPropagation();
    if (!selTargets.some((selected) => layerTargetsEqual(selected, ref))) {
      anchorRef.current = ref;
      selectTarget(ref);
    }
    setMenu({ ref, x: event.clientX, y: event.clientY });
  };

  const openMenuFromKeyboard = (element: HTMLElement, ref: LayerRef): void => {
    const rect = element.getBoundingClientRect();
    if (!selTargets.some((selected) => layerTargetsEqual(selected, ref))) {
      anchorRef.current = ref;
      selectTarget(ref);
    }
    setMenu({ ref, x: rect.left + 28, y: rect.bottom - 2 });
  };

  const handleRowKeyDown = (
    event: ReactKeyboardEvent<HTMLDivElement>,
    info: RowInfo,
  ): void => {
    if (event.target !== event.currentTarget) {
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      anchorRef.current = info.ref;
      selectRef(info.ref);
      return;
    }
    if (event.key === "F2") {
      event.preventDefault();
      startEditing(info);
      return;
    }
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      openMenuFromKeyboard(event.currentTarget, info.ref);
      return;
    }
    if (info.group && event.key === "ArrowRight" && info.group.collapsed) {
      event.preventDefault();
      toggleGroup(info.group);
    } else if (info.group && event.key === "ArrowLeft" && !info.group.collapsed) {
      event.preventDefault();
      toggleGroup(info.group);
    }
  };

  const renderRow = (
    info: RowInfo,
    depth: number,
    inheritedHidden: boolean,
    inheritedLocked: boolean,
  ): ReactNode => {
    const ref = info.ref;
    const key = layerRefKey(ref);
    const selected = selTargets.some((selectedRef) =>
      layerTargetsEqual(selectedRef, ref),
    );
    const effectivelyHidden = inheritedHidden || !info.ownVisible;
    const effectivelyLocked = inheritedLocked || info.ownLocked;
    const isEditing = editing !== null && layerRefsEqual(editing.ref, ref);
    const dropPosition =
      drop !== null && drop !== "root" && layerRefsEqual(drop.target, ref)
        ? drop.position
        : null;
    const color = layerColor(info.colorTag);
    const count = info.group ? countNodeItems(info.node) : null;

    return (
      <Fragment key={key}>
        <div
          role="treeitem"
          aria-level={depth + 1}
          aria-selected={selected}
          aria-expanded={info.group ? !info.group.collapsed : undefined}
          tabIndex={0}
          data-layer-key={key}
          data-group-type={info.group?.group_type}
          className={clsx(
            "layer-row",
            info.group && "layer-row--group",
            info.group?.group_type === "part" && "layer-row--part-group",
            selected && "is-selected",
            effectivelyHidden && "is-hidden",
            effectivelyLocked && "is-locked",
            !info.ownVisible && "is-own-hidden",
            dropPosition && `is-drop-${dropPosition}`,
          )}
          style={{ paddingLeft: 4 + depth * 14 }}
          title={rowTooltip(info)}
          draggable={!isEditing}
          onClick={(event) => {
            handleTargetClick(event, ref);
          }}
          onDoubleClick={(event) => {
            if (
              event.target instanceof HTMLElement &&
              event.target.closest("button, input")
            ) {
              return;
            }
            startEditing(info);
          }}
          onContextMenu={(event) => openMenu(event, ref)}
          onKeyDown={(event) => handleRowKeyDown(event, info)}
          onDragStart={(event) => startDrag(event, ref)}
          onDragOver={(event) => handleRowDragOver(event, info)}
          onDrop={handleRowDrop}
          onDragEnd={endDrag}
        >
          {info.group ? (
            <button
              type="button"
              className="layer-chevron"
              tabIndex={-1}
              draggable={false}
              aria-label={
                info.group.collapsed
                  ? `Expand ${info.group.name}`
                  : `Collapse ${info.group.name}`
              }
              onClick={(event) => {
                event.stopPropagation();
                toggleGroup(info.group!);
              }}
              onDoubleClick={(event) => event.stopPropagation()}
              onPointerDown={(event) => event.stopPropagation()}
            >
              {info.group.collapsed ? (
                <IconChevronRight size={13} />
              ) : (
                <IconChevronDown size={13} />
              )}
            </button>
          ) : (
            <span className="layer-chevron-spacer" aria-hidden="true" />
          )}

          <span
            className={clsx("layer-color", color && "is-set")}
            style={color ? { background: color } : undefined}
            aria-hidden="true"
          />

          <span
            className={clsx("layer-icon", info.light && "layer-icon--light")}
            style={info.light ? { color: rgbCss(info.light.color) } : undefined}
          >
            {rowIcon(info, 15)}
          </span>

          <span className="layer-main">
            {isEditing ? (
              <input
                className="layer-rename"
                autoFocus
                value={editing.value}
                aria-label={`Rename ${info.name}`}
                onChange={(event) =>
                  setEditingState({ ref, value: event.target.value })
                }
                onFocus={(event) => event.currentTarget.select()}
                onClick={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
                onPointerDown={(event) => event.stopPropagation()}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Enter") {
                    event.preventDefault();
                    event.currentTarget.blur();
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    cancelEditRef.current = true;
                    event.currentTarget.blur();
                  }
                }}
                onBlur={() => {
                  if (cancelEditRef.current) {
                    cancelEditRef.current = false;
                    setEditingState(null);
                    return;
                  }
                  commitEditing();
                }}
              />
            ) : (
              <span
                className={clsx(
                  "layer-title",
                  info.emptyLabel && "is-empty",
                  info.group && "is-group-title",
                )}
              >
                {info.name}
              </span>
            )}
            {info.group?.group_type === "part" && (
              <span className="layer-group-badge" title={LAYERS_PART_GROUP_TITLE}>
                {LAYERS_PART_GROUP_BADGE}
              </span>
            )}
          </span>

          {count !== null && count > 0 && (
            <span className="layer-count" aria-hidden="true">
              {count}
            </span>
          )}

          <button
            type="button"
            className={clsx("layer-icon-btn", !info.ownVisible && "is-off")}
            draggable={false}
            aria-label={`${info.ownVisible ? LAYERS_HIDE : LAYERS_SHOW} ${info.name}`}
            aria-pressed={!info.ownVisible}
            title={
              info.ownVisible
                ? effectivelyHidden
                  ? LAYERS_HIDDEN_BY_GROUP
                  : LAYERS_HIDE
                : LAYERS_SHOW
            }
            onClick={(event) => {
              event.stopPropagation();
              toggleVisible(info);
            }}
            onDoubleClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            {info.ownVisible ? <IconEye size={14} /> : <IconEyeOff size={14} />}
          </button>
          <button
            type="button"
            className={clsx("layer-icon-btn", info.ownLocked && "is-on")}
            draggable={false}
            aria-label={`${info.ownLocked ? LAYERS_UNLOCK : LAYERS_LOCK} ${info.name}`}
            aria-pressed={info.ownLocked}
            title={
              info.ownLocked
                ? LAYERS_UNLOCK
                : effectivelyLocked
                  ? "Locked by a group"
                  : LAYERS_LOCK
            }
            onClick={(event) => {
              event.stopPropagation();
              toggleLocked(info);
            }}
            onDoubleClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            {info.ownLocked ? <IconLock size={14} /> : <IconUnlock size={14} />}
          </button>
        </div>
        {info.group && !info.group.collapsed && info.group.children.length > 0 && (
          <div role="group" className="layer-children">
            {renderNodes(info.group.children, depth + 1, effectivelyHidden, effectivelyLocked)}
          </div>
        )}
      </Fragment>
    );
  };

  const renderNodes = (
    nodes: readonly LayerNode[],
    depth: number,
    inheritedHidden: boolean,
    inheritedLocked: boolean,
  ): ReactNode[] =>
    nodes.map((node) => {
      const info = describeNode(project, node);
      if (!info) {
        return null;
      }
      return renderRow(info, depth, inheritedHidden, inheritedLocked);
    });

  const renderMenu = (): ReactNode => {
    if (!menu) {
      return null;
    }
    const info = describeRef(project, menu.ref);
    if (!info) {
      return null;
    }
    const ref = info.ref;
    const locked = ref.kind === "group" ? false : isRefLocked(flags, ref);
    const location = findLayerLocation(project.layers, ref);
    const closeAnd = (action: () => void) => () => {
      setMenu(null);
      action();
    };
    const left = Math.max(8, Math.min(menu.x, window.innerWidth - 212));
    const top = Math.max(8, Math.min(menu.y, window.innerHeight - 344));

    const deleteAction = (): void => {
      if (ref.kind === "part") {
        dispatch({ type: "deletePart", id: ref.id });
      } else if (ref.kind === "label") {
        dispatch({ type: "deleteLabel", id: ref.id });
      } else if (ref.kind === "light") {
        dispatch({ type: "deleteLight", id: ref.id });
      } else {
        dispatch({ type: "deleteLayerGroup", id: ref.id });
      }
    };

    const duplicateAction = (): void => {
      if (ref.kind === "part") {
        dispatch({ type: "duplicatePart", id: ref.id });
      } else if (ref.kind === "label") {
        dispatch({ type: "duplicateLabel", id: ref.id });
      } else if (ref.kind === "light") {
        dispatch({ type: "duplicateLight", id: ref.id });
      }
    };

    return createPortal(
      <div
        ref={menuRef}
        className="layer-menu"
        role="menu"
        aria-label={`Layer actions for ${info.name}`}
        style={{ left, top }}
        onContextMenu={(event) => event.preventDefault()}
      >
        <button
          type="button"
          role="menuitem"
          className="layer-menu-item"
          disabled={locked}
          onClick={closeAnd(() => startEditing(info))}
        >
          <span className="layer-menu-icon" aria-hidden="true">
            <IconPencil size={13} />
          </span>
          {LAYERS_RENAME}
        </button>
        <button
          type="button"
          role="menuitem"
          className="layer-menu-item"
          onClick={closeAnd(() => void groupNode(ref))}
        >
          <span className="layer-menu-icon" aria-hidden="true">
            <IconGroup size={13} />
          </span>
          {LAYERS_GROUP_IN_NEW}
        </button>
        {info.group && (
          <button
            type="button"
            role="menuitem"
            className="layer-menu-item"
            onClick={closeAnd(() => void createGroup(info.group!.id))}
          >
            <span className="layer-menu-icon" aria-hidden="true">
              <IconFolderPlus size={13} />
            </span>
            {LAYERS_NEW_GROUP_INSIDE}
          </button>
        )}
        {location !== null && location.parent !== null && (
          <button
            type="button"
            role="menuitem"
            className="layer-menu-item"
            onClick={closeAnd(() =>
              dispatch({ type: "moveLayer", node: ref, parent: null, index: 0 }),
            )}
          >
            <span className="layer-menu-icon" aria-hidden="true">
              <IconChevronUp size={13} />
            </span>
            {LAYERS_MOVE_TOP_LEVEL}
          </button>
        )}
        {info.group && (
          <button
            type="button"
            role="menuitem"
            className="layer-menu-item"
            onClick={closeAnd(() =>
              dispatch({ type: "ungroupLayer", id: info.group!.id }),
            )}
          >
            <span className="layer-menu-icon" aria-hidden="true">
              <IconUngroup size={13} />
            </span>
            {LAYERS_UNGROUP}
          </button>
        )}
        {!info.group && (
          <button
            type="button"
            role="menuitem"
            className="layer-menu-item"
            onClick={closeAnd(duplicateAction)}
          >
            <span className="layer-menu-icon" aria-hidden="true">
              <IconCopy size={13} />
            </span>
            {LAYERS_DUPLICATE}
          </button>
        )}
        <div className="layer-menu-sep" role="separator" />
        <div className="layer-menu-label">{LAYERS_COLOR_TAG}</div>
        <div
          className="layer-menu-swatches"
          role="group"
          aria-label={LAYERS_COLOR_TAG}
        >
          <button
            type="button"
            className={clsx(
              "layer-swatch",
              "layer-swatch--none",
              info.colorTag === 0 && "is-active",
            )}
            title={LAYER_COLOR_LABELS[0]}
            aria-label={LAYER_COLOR_LABELS[0]}
            aria-pressed={info.colorTag === 0}
            onClick={closeAnd(() =>
              dispatch({ type: "updateLayer", node: ref, patch: { color_tag: 0 } }),
            )}
          >
            <IconX size={9} />
          </button>
          {LAYER_COLOR_SWATCHES.map((swatch, index) => {
            const tag = index + 1;
            const label = LAYER_COLOR_LABELS[tag];
            return (
              <button
                key={tag}
                type="button"
                className={clsx("layer-swatch", info.colorTag === tag && "is-active")}
                style={{ background: swatch }}
                title={label}
                aria-label={label}
                aria-pressed={info.colorTag === tag}
                onClick={closeAnd(() =>
                  dispatch({
                    type: "updateLayer",
                    node: ref,
                    patch: { color_tag: tag },
                  }),
                )}
              />
            );
          })}
        </div>
        <div className="layer-menu-sep" role="separator" />
        <button
          type="button"
          role="menuitem"
          className="layer-menu-item layer-menu-item--danger"
          disabled={!info.group && locked}
          onClick={closeAnd(deleteAction)}
        >
          <span className="layer-menu-icon" aria-hidden="true">
            <IconTrash size={13} />
          </span>
          {info.group ? LAYERS_DELETE_GROUP : LAYERS_DELETE}
        </button>
      </div>,
      document.body,
    );
  };

  const rootNodes = renderNodes(project.layers, 1, false, false);
  const totalItems =
    project.parts.length + project.labels.length + (project.lights?.length ?? 0) + 2;
  const enclosure = project.enclosure;
  const enclosureSelected = selTargets.some((target) => target.kind === "enclosure");
  const background = resolveBackground(project.background);
  const backgroundSelected = selTargets.some((target) => target.kind === "background");
  const backgroundVisible = background.visible !== false;
  const backgroundLocked = background.locked === true;
  const backgroundSub = backgroundSummary(background);

  return (
    <section className="dock layers-card" aria-label={LAYERS_TITLE}>
      <header className="dock-head layers-head">
        <h2 className="dock-title">
          <span className="dock-title-icon">
            <IconLayers size={13} />
          </span>
          {LAYERS_TITLE}
        </h2>
        <span className="dock-head-meta" title={itemCountLabel(totalItems)}>
          {totalItems} items
        </span>
        <div className="layers-head-actions">
          <button
            type="button"
            className="layers-head-btn"
            title={LAYERS_NEW_GROUP}
            aria-label={LAYERS_NEW_GROUP}
            onClick={() => void createGroup(null)}
          >
            <IconFolderPlus size={15} />
          </button>
        </div>
      </header>
      <div className="layers-scroll" ref={scrollRef}>
        <div className="layers-tree" role="tree" aria-label={LAYERS_TITLE}>
          <div
            role="treeitem"
            aria-level={1}
            aria-selected={enclosureSelected}
            aria-expanded={!enclosureCollapsed}
            tabIndex={0}
            data-layer-key="enclosure"
            className={clsx(
              "layer-row",
              "layer-row--enclosure",
              enclosureSelected && "is-selected",
            )}
            title={`${OUTLINE_ENCLOSURE} — ${enclosure.preset} · ${formatEnclosureDims(enclosure)}`}
            onClick={(event) => handleTargetClick(event, { kind: "enclosure" })}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget) {
                return;
              }
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                anchorRef.current = { kind: "enclosure" };
                selectTarget({ kind: "enclosure" });
              } else if (event.key === "ArrowLeft" && !enclosureCollapsed) {
                event.preventDefault();
                setEnclosureCollapsed(true);
              } else if (event.key === "ArrowRight" && enclosureCollapsed) {
                event.preventDefault();
                setEnclosureCollapsed(false);
              }
            }}
          >
            <button
              type="button"
              className="layer-chevron"
              tabIndex={-1}
              draggable={false}
              aria-label={
                enclosureCollapsed ? `Expand ${OUTLINE_ENCLOSURE}` : `Collapse ${OUTLINE_ENCLOSURE}`
              }
              onClick={(event) => {
                event.stopPropagation();
                setEnclosureCollapsed((collapsed) => !collapsed);
              }}
              onDoubleClick={(event) => event.stopPropagation()}
              onPointerDown={(event) => event.stopPropagation()}
            >
              {enclosureCollapsed ? (
                <IconChevronRight size={13} />
              ) : (
                <IconChevronDown size={13} />
              )}
            </button>
            <span className="layer-color" aria-hidden="true" />
            <span className="layer-icon">
              <IconBox size={16} />
            </span>
            <span className="layer-main layer-main--stack">
              <span className="layer-title">{OUTLINE_ENCLOSURE}</span>
              <span className="layer-sub">
                {shortPresetName(enclosure.preset)} · {formatEnclosureDims(enclosure)}
              </span>
            </span>
          </div>
          {!enclosureCollapsed && (
            <div role="group" className="layer-children">
              {rootNodes.length === 0 ? (
                <p className="layers-empty">{LAYERS_EMPTY}</p>
              ) : (
                rootNodes
              )}
            </div>
          )}
          {drag !== null && (
            <div
              className={clsx("layers-root-drop", drop === "root" && "is-over")}
              role="presentation"
              onDragOver={handleRootDragOver}
              onDrop={handleRootDrop}
            >
              <IconFolder size={14} />
              <span>{LAYERS_ROOT_DROP}</span>
            </div>
          )}
        </div>
      </div>
      <div className="layers-base">
        <div
          role="treeitem"
          aria-level={1}
          aria-selected={backgroundSelected}
          tabIndex={0}
          data-layer-key="background"
          className={clsx(
            "layer-row",
            "layer-row--background",
            backgroundSelected && "is-selected",
            !backgroundVisible && "is-hidden",
            !backgroundVisible && "is-own-hidden",
            backgroundLocked && "is-locked",
          )}
          title={`${OUTLINE_BACKGROUND} — ${backgroundSub}`}
          onClick={(event) => handleTargetClick(event, { kind: "background" })}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) {
              return;
            }
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              anchorRef.current = { kind: "background" };
              selectTarget({ kind: "background" });
            }
          }}
        >
          <span className="layer-chevron-spacer" aria-hidden="true" />
          <span className="layer-color" aria-hidden="true" />
          <span className="layer-icon">
            <IconImage size={16} />
          </span>
          <span className="layer-main layer-main--stack">
            <span className="layer-title">{OUTLINE_BACKGROUND}</span>
            <span className="layer-sub">{backgroundSub}</span>
          </span>
          <button
            type="button"
            className={clsx("layer-icon-btn", !backgroundVisible && "is-off")}
            draggable={false}
            aria-label={`${backgroundVisible ? LAYERS_HIDE : LAYERS_SHOW} ${OUTLINE_BACKGROUND}`}
            aria-pressed={!backgroundVisible}
            title={backgroundVisible ? LAYERS_HIDE : LAYERS_SHOW}
            onClick={(event) => {
              event.stopPropagation();
              toggleBackgroundVisible();
            }}
            onDoubleClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            {backgroundVisible ? <IconEye size={14} /> : <IconEyeOff size={14} />}
          </button>
          <button
            type="button"
            className={clsx("layer-icon-btn", backgroundLocked && "is-on")}
            draggable={false}
            aria-label={`${backgroundLocked ? LAYERS_UNLOCK : LAYERS_LOCK} ${OUTLINE_BACKGROUND}`}
            aria-pressed={backgroundLocked}
            title={backgroundLocked ? LAYERS_UNLOCK : LAYERS_LOCK}
            onClick={(event) => {
              event.stopPropagation();
              toggleBackgroundLocked();
            }}
            onDoubleClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            {backgroundLocked ? <IconLock size={14} /> : <IconUnlock size={14} />}
          </button>
        </div>
      </div>
      {menu && renderMenu()}
    </section>
  );
}
