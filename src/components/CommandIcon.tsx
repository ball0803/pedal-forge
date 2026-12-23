import type { CommandId } from "@/lib/commands";
import {
  IconBolt,
  IconClipboard,
  IconCopy,
  IconCube,
  IconFilePlus,
  IconFit,
  IconFolder,
  IconFolderOpen,
  IconGrid,
  IconGroup,
  IconKeyboard,
  IconMagnet,
  IconMinus,
  IconOrtho,
  IconPlus,
  IconRedo,
  IconReset,
  IconSave,
  IconSliders,
  IconSpark,
  IconTrash,
  IconUndo,
  IconUngroup,
  IconX,
  LogoMark,
} from "./icons";

/**
 * One glyph per command, shared by the menu bar and any other command surface
 * so the same action always reads the same way.
 */
export function CommandIcon({ id, size = 14 }: { id: CommandId; size?: number }) {
  switch (id) {
    case "file.new":
      return <IconFilePlus size={size} />;
    case "file.open":
      return <IconFolderOpen size={size} />;
    case "file.clearRecent":
      return <IconTrash size={size} />;
    case "file.save":
    case "file.saveAs":
      return <IconSave size={size} />;
    case "file.export":
      return <IconSpark size={size} />;
    case "file.openExports":
      return <IconFolder size={size} />;
    case "file.preferences":
      return <IconSliders size={size} />;
    case "edit.undo":
      return <IconUndo size={size} />;
    case "edit.redo":
      return <IconRedo size={size} />;
    case "edit.copy":
      return <IconCopy size={size} />;
    case "edit.paste":
      return <IconClipboard size={size} />;
    case "edit.duplicate":
      return <IconCopy size={size} />;
    case "edit.delete":
      return <IconTrash size={size} />;
    case "edit.deselect":
      return <IconX size={size} />;
    case "edit.group":
      return <IconGroup size={size} />;
    case "edit.ungroup":
      return <IconUngroup size={size} />;
    case "view.fast":
      return <IconBolt size={size} />;
    case "view.preview3d":
    case "view.toggle":
      return <IconCube size={size} />;
    case "view.projection":
      return <IconOrtho size={size} />;
    case "view.reset":
      return <IconReset size={size} />;
    case "view.zoomIn":
      return <IconPlus size={size} />;
    case "view.zoomOut":
      return <IconMinus size={size} />;
    case "view.fit":
      return <IconFit size={size} />;
    case "view.gridRuler":
      return <IconGrid size={size} />;
    case "view.snap":
      return <IconMagnet size={size} />;
    case "view.shortcuts":
    case "help.shortcuts":
      return <IconKeyboard size={size} />;
    case "help.about":
      return <LogoMark size={size} />;
  }
}
