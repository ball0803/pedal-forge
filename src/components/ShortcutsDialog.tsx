import { useAppStore } from "@/state/store";
import {
  SHORTCUTS_HINT,
  SHORTCUTS_TITLE,
  SHORTCUT_GROUPS,
} from "@/lib/labels";
import { Button, Kbd, Modal } from "./ui";
import { IconKeyboard, IconX } from "./icons";

export function ShortcutsDialog() {
  const closeDialog = useAppStore((s) => s.closeDialog);

  return (
    <Modal
      title={SHORTCUTS_TITLE}
      subtitle={SHORTCUTS_HINT}
      icon={<IconKeyboard size={18} />}
      size="md"
      dismissible
      onClose={closeDialog}
    >
      <div className="shortcuts">
        {SHORTCUT_GROUPS.map((group) => (
          <section className="shortcuts-group" key={group.title}>
            <h3 className="shortcuts-group-title">{group.title}</h3>
            <dl className="shortcuts-list">
              {group.entries.map((entry) => (
                <div className="shortcuts-row" key={`${group.title}-${entry.label}`}>
                  <dt className="shortcuts-label">{entry.label}</dt>
                  <dd className="shortcuts-keys">
                    {entry.keys.map((key, index) => (
                      <Kbd key={`${key}-${index}`}>{key}</Kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <div className="modal-actions">
        <Button variant="primary" icon={<IconX size={15} />} onClick={closeDialog}>
          Close
        </Button>
      </div>
    </Modal>
  );
}
