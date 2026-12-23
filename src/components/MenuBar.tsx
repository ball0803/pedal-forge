import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import clsx from "clsx";
import { useAppStore } from "@/state/store";
import {
  COMMANDS,
  commandAccelerator,
  commandDisabledReason,
  runCommand,
  type CommandContext,
  type CommandId,
} from "@/lib/commands";
import { APP_VERSION, APP_VERSION_SHORT, APP_WORDMARK, UNSAVED_LABEL } from "@/lib/labels";
import type { Projection, ViewMode } from "@/lib/types";
import { IconCheck, IconFile, LogoMark } from "./icons";
import { CommandIcon } from "./CommandIcon";

type MenuId = "file" | "edit" | "view" | "help";

const MENU_ORDER: readonly MenuId[] = ["file", "edit", "view", "help"];
/** Stable empty list so the recent-projects selector keeps a cached snapshot. */
const EMPTY_RECENT_PROJECTS: string[] = [];
const MENU_LABELS: Record<MenuId, string> = {
  file: "File",
  edit: "Edit",
  view: "View",
  help: "Help",
};

interface MenuItemDef {
  kind: "item";
  id: CommandId;
  checked?: boolean;
}

interface MenuSeparatorDef {
  kind: "separator";
}

interface MenuSectionDef {
  kind: "section";
  text: string;
}

interface MenuRecentDef {
  kind: "recent";
  path: string;
}

type MenuEntry = MenuItemDef | MenuSeparatorDef | MenuSectionDef | MenuRecentDef;

/** The file name shown for a recent project, with the full path kept as a tooltip. */
function recentProjectName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

function buildMenu(
  menu: MenuId,
  viewMode: ViewMode,
  snapEnabled: boolean,
  gridRulerEnabled: boolean,
  projection: Projection,
  recentProjects: readonly string[],
): MenuEntry[] {
  switch (menu) {
    case "file":
      return [
        { kind: "item", id: "file.new" },
        { kind: "item", id: "file.open" },
        ...(recentProjects.length > 0
          ? [
              { kind: "section" as const, text: "Recent projects" },
              ...recentProjects.map((path) => ({ kind: "recent" as const, path })),
              { kind: "item" as const, id: "file.clearRecent" as const },
            ]
          : []),
        { kind: "separator" },
        { kind: "item", id: "file.save" },
        { kind: "item", id: "file.saveAs" },
        { kind: "separator" },
        { kind: "item", id: "file.export" },
        { kind: "item", id: "file.openExports" },
        { kind: "separator" },
        { kind: "item", id: "file.preferences" },
      ];
    case "edit":
      return [
        { kind: "item", id: "edit.undo" },
        { kind: "item", id: "edit.redo" },
        { kind: "separator" },
        { kind: "item", id: "edit.copy" },
        { kind: "item", id: "edit.paste" },
        { kind: "item", id: "edit.duplicate" },
        { kind: "item", id: "edit.group" },
        { kind: "item", id: "edit.ungroup" },
        { kind: "item", id: "edit.delete" },
        { kind: "separator" },
        { kind: "item", id: "edit.deselect" },
      ];
    case "view":
      return [
        { kind: "item", id: "view.fast", checked: viewMode === "fast" },
        { kind: "item", id: "view.preview3d", checked: viewMode === "3d" },
        { kind: "item", id: "view.projection", checked: projection === "orthographic" },
        { kind: "item", id: "view.reset" },
        { kind: "separator" },
        { kind: "item", id: "view.zoomIn" },
        { kind: "item", id: "view.zoomOut" },
        { kind: "item", id: "view.fit" },
        { kind: "separator" },
        { kind: "item", id: "view.gridRuler", checked: gridRulerEnabled },
        { kind: "item", id: "view.snap", checked: snapEnabled },
        { kind: "item", id: "view.shortcuts" },
      ];
    case "help":
      return [
        { kind: "item", id: "help.shortcuts" },
        { kind: "item", id: "help.about" },
      ];
  }
}

export function MenuBar() {
  const canUndo = useAppStore((s) => s.canUndo);
  const canRedo = useAppStore((s) => s.canRedo);
  const selection = useAppStore((s) => s.selection);
  const isDesktop = useAppStore((s) => s.isDesktop);
  const exportRoot = useAppStore((s) => s.exportRoot);
  const viewMode = useAppStore((s) => s.viewMode);
  const projection = useAppStore((s) => s.projection);
  const snapEnabled = useAppStore((s) => s.snapEnabled);
  const gridRulerEnabled = useAppStore((s) => s.gridRulerEnabled);
  const isDirty = useAppStore((s) => s.isDirty);
  const recentProjects = useAppStore(
    (s) => s.settings.recent_projects ?? EMPTY_RECENT_PROJECTS,
  );

  const [open, setOpen] = useState<MenuId | null>(null);
  /* Which item to focus once a keyboard-opened menu has rendered. */
  const focusEdgeRef = useRef<"first" | "last" | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRefs = useRef<Record<MenuId, HTMLButtonElement | null>>({
    file: null,
    edit: null,
    view: null,
    help: null,
  });

  const ctx: CommandContext = { canUndo, canRedo, isDesktop, exportRoot, selection };

  useEffect(() => {
    if (!open) {
      return;
    }
    const edge = focusEdgeRef.current;
    if (!edge) {
      return;
    }
    focusEdgeRef.current = null;
    const items = menuRef.current?.querySelectorAll<HTMLButtonElement>(
      "button.menubar-item:not(:disabled)",
    );
    if (!items || items.length === 0) {
      return;
    }
    items[edge === "first" ? 0 : items.length - 1].focus();
  }, [open]);

  const closeMenu = (restoreFocus: boolean): void => {
    const current = open;
    setOpen(null);
    if (restoreFocus && current) {
      triggerRefs.current[current]?.focus();
    }
  };

  const openFromKeyboard = (menu: MenuId, edge: "first" | "last"): void => {
    const items = menuRef.current?.querySelectorAll<HTMLButtonElement>(
      "button.menubar-item:not(:disabled)",
    );
    if (open === menu && items && items.length > 0) {
      // Already open: move focus into the list immediately.
      items[edge === "first" ? 0 : items.length - 1].focus();
      return;
    }
    focusEdgeRef.current = edge;
    setOpen(menu);
  };

  const onTriggerKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    menu: MenuId,
  ): void => {
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openFromKeyboard(menu, "first");
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      openFromKeyboard(menu, "last");
    } else if (event.key === "Escape" && open === menu) {
      event.preventDefault();
      closeMenu(true);
    }
  };

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (!open) {
      return;
    }
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        "button.menubar-item:not(:disabled)",
      ) ?? [],
    );
    const activeIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    switch (event.key) {
      case "ArrowDown": {
        event.preventDefault();
        if (items.length > 0) {
          items[(activeIndex + 1 + items.length) % items.length].focus();
        }
        break;
      }
      case "ArrowUp": {
        event.preventDefault();
        if (items.length > 0) {
          items[(activeIndex - 1 + items.length) % items.length].focus();
        }
        break;
      }
      case "Home": {
        event.preventDefault();
        items[0]?.focus();
        break;
      }
      case "End": {
        event.preventDefault();
        items[items.length - 1]?.focus();
        break;
      }
      case "ArrowRight":
      case "ArrowLeft": {
        event.preventDefault();
        const direction = event.key === "ArrowRight" ? 1 : -1;
        const next =
          MENU_ORDER[
            (MENU_ORDER.indexOf(open) + direction + MENU_ORDER.length) % MENU_ORDER.length
          ];
        focusEdgeRef.current = "first";
        setOpen(next);
        break;
      }
      case "Escape": {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
        break;
      }
      case "Tab": {
        setOpen(null);
        break;
      }
      default:
        break;
    }
  };

  const selectItem = (menu: MenuId, id: CommandId): void => {
    setOpen(null);
    triggerRefs.current[menu]?.focus();
    runCommand(id);
  };

  const selectRecent = (menu: MenuId, path: string): void => {
    setOpen(null);
    triggerRefs.current[menu]?.focus();
    void useAppStore.getState().openProject(path);
  };

  return (
    <header className="menubar">
      <div className="menubar-brand" aria-label="Pedal Forge">
        <LogoMark size={18} />
        <span className="menubar-wordmark">{APP_WORDMARK}</span>
      </div>
      <span className="menubar-rule" aria-hidden="true" />

      <nav className="menubar-menus" role="menubar" aria-label="Main menu">
        {MENU_ORDER.map((menu) => {
          const isOpen = open === menu;
          const entries = buildMenu(
            menu,
            viewMode,
            snapEnabled,
            gridRulerEnabled,
            projection,
            isDesktop ? recentProjects : [],
          );
          return (
            <div className="menubar-wrap" key={menu}>
              <button
                ref={(element) => {
                  triggerRefs.current[menu] = element;
                }}
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={isOpen}
                className={clsx("menubar-title", isOpen && "is-open")}
                onClick={() => {
                  focusEdgeRef.current = null;
                  setOpen(isOpen ? null : menu);
                }}
                onMouseEnter={() => {
                  if (open && open !== menu) {
                    focusEdgeRef.current = null;
                    setOpen(menu);
                  }
                }}
                onKeyDown={(event) => onTriggerKeyDown(event, menu)}
              >
                {MENU_LABELS[menu]}
              </button>
              {isOpen && (
                <div
                  ref={menuRef}
                  className="menubar-menu"
                  role="menu"
                  aria-label={MENU_LABELS[menu]}
                  onKeyDown={onMenuKeyDown}
                >
                  {entries.map((entry, index) => {
                    if (entry.kind === "separator") {
                      return (
                        <div
                          key={`separator-${index}`}
                          className="menubar-separator"
                          role="separator"
                        />
                      );
                    }
                    if (entry.kind === "section") {
                      return (
                        <div
                          key={`section-${index}`}
                          className="menubar-section-label"
                          role="presentation"
                        >
                          {entry.text}
                        </div>
                      );
                    }
                    if (entry.kind === "recent") {
                      return (
                        <button
                          key={`recent-${entry.path}`}
                          type="button"
                          role="menuitem"
                          className="menubar-item"
                          title={entry.path}
                          onClick={() => selectRecent(menu, entry.path)}
                        >
                          <span className="menubar-item-icon" aria-hidden="true">
                            <IconFile size={14} />
                          </span>
                          <span className="menubar-item-label menubar-recent-label">
                            {recentProjectName(entry.path)}
                          </span>
                        </button>
                      );
                    }
                    const definition = COMMANDS[entry.id];
                    const reason = commandDisabledReason(entry.id, ctx);
                    const disabled = reason !== null;
                    const accelerator = commandAccelerator(entry.id);
                    const checked = entry.checked;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        role={checked !== undefined ? "menuitemcheckbox" : "menuitem"}
                        aria-checked={checked}
                        className={clsx("menubar-item", disabled && "is-disabled")}
                        disabled={disabled}
                        title={reason ?? undefined}
                        onClick={() => selectItem(menu, entry.id)}
                      >
                        <span className="menubar-item-icon" aria-hidden="true">
                          <CommandIcon id={entry.id} />
                        </span>
                        <span className="menubar-item-label">{definition.label}</span>
                        {checked && (
                          <span className="menubar-check" aria-hidden="true">
                            <IconCheck size={13} />
                          </span>
                        )}
                        {accelerator && <span className="menubar-shortcut">{accelerator}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="menubar-spacer" />

      <div className="menubar-right">
        {isDirty && (
          <span className="menubar-chip menubar-chip--dirty" title="This project has unsaved changes">
            <span className="dirty-dot" aria-hidden="true" />
            {UNSAVED_LABEL}
          </span>
        )}
        <span className="menubar-chip" title={`Pedal Forge ${APP_VERSION}`}>
          {APP_VERSION_SHORT}
        </span>
      </div>

      {open && <div className="menubar-scrim" onMouseDown={() => setOpen(null)} />}
    </header>
  );
}
