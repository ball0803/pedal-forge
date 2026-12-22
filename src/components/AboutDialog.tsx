import { useAppStore } from "@/state/store";
import {
  ABOUT_BLENDER_LABEL,
  ABOUT_DESCRIPTION,
  ABOUT_EXPORT_LABEL,
  ABOUT_NOT_CONFIGURED,
  ABOUT_PREVIEW,
  ABOUT_PREVIEW_LABEL,
  ABOUT_STACK,
  ABOUT_TITLE,
  ABOUT_VERSION_LABEL,
  APP_VERSION,
  APP_WORDMARK,
  BLENDER_MISSING,
  BLENDER_READY,
} from "@/lib/labels";
import { Button, Modal } from "./ui";
import { IconX, LogoMark } from "./icons";

export function AboutDialog() {
  const closeDialog = useAppStore((s) => s.closeDialog);
  const exportRoot = useAppStore((s) => s.exportRoot);
  const blender = useAppStore((s) => s.blender);

  return (
    <Modal
      title={ABOUT_TITLE}
      icon={<LogoMark size={20} />}
      size="md"
      dismissible
      onClose={closeDialog}
    >
      <div className="about">
        <div className="about-hero">
          <LogoMark size={46} />
          <div className="about-hero-text">
            <div className="about-wordmark">{APP_WORDMARK}</div>
            <div className="about-version">
              {ABOUT_VERSION_LABEL} {APP_VERSION}
            </div>
          </div>
        </div>

        <p className="about-description selectable">{ABOUT_DESCRIPTION}</p>
        <div className="about-stack">{ABOUT_STACK}</div>

        <dl className="about-rows">
          <div className="about-row">
            <dt className="about-row-label">{ABOUT_EXPORT_LABEL}</dt>
            <dd className="about-row-value selectable" title={exportRoot || undefined}>
              {exportRoot ? <code>{exportRoot}</code> : <span className="is-muted">{ABOUT_NOT_CONFIGURED}</span>}
            </dd>
          </div>
          <div className="about-row">
            <dt className="about-row-label">{ABOUT_BLENDER_LABEL}</dt>
            <dd className="about-row-value">
              <span
                className={`status-dot ${blender.found ? "status-dot--success" : "status-dot--warn"}`}
                aria-hidden="true"
              />
              <span title={blender.found ? (blender.path ?? undefined) : (blender.error ?? undefined)}>
                {blender.found ? BLENDER_READY : BLENDER_MISSING}
              </span>
            </dd>
          </div>
          <div className="about-row">
            <dt className="about-row-label">{ABOUT_PREVIEW_LABEL}</dt>
            <dd className="about-row-value">{ABOUT_PREVIEW}</dd>
          </div>
        </dl>

        <div className="modal-actions">
          <Button variant="primary" icon={<IconX size={15} />} onClick={closeDialog}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
}
