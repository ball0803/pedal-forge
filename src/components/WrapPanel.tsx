import { useEffect, useState } from "react";
import clsx from "clsx";
import { useAppStore } from "@/state/store";
import { ipc } from "@/lib/ipc";
import { toErrorMessage } from "@/lib/format";
import {
  WRAP_ACTIVE_HINT,
  WRAP_EMPTY_META,
  WRAP_EMPTY_TEXT,
  WRAP_FIT_LABEL,
  WRAP_FIT_OPTIONS,
  WRAP_HINT,
  WRAP_IMPORT,
  WRAP_IMPORTING,
  WRAP_MISSING,
  WRAP_REMOVE,
  WRAP_REPLACE,
  WRAP_ROTATION_LABEL,
  WRAP_ROTATION_OPTIONS,
  WRAP_SIDES_HINT,
  WRAP_SIDES_LABEL,
  WRAP_TITLE,
} from "@/lib/labels";
import type { EnclosureArt, EnclosureArtPatch } from "@/lib/types";
import { Button, SelectField, Switch } from "./ui";
import { IconImage, IconTrash, IconWarning } from "./icons";

/**
 * Wrap dock: imports a PNG as the enclosure artwork and controls how it is
 * fitted, rotated and bled onto the enclosure walls. The actual wrapping is
 * done by the Rust core (preview + Cycles) from the shared UV projection.
 */
export function WrapPanel() {
  const art = useAppStore((s) => s.project?.enclosure.art ?? null);
  const [thumb, setThumb] = useState<string | null>(null);
  const [thumbError, setThumbError] = useState(false);
  const [busy, setBusy] = useState(false);

  const artFile = art?.file ?? null;
  useEffect(() => {
    let cancelled = false;
    setThumb(null);
    setThumbError(false);
    if (!artFile) {
      return;
    }
    ipc
      .artworkSrc(artFile)
      .then((src) => {
        if (!cancelled) {
          setThumb(src);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setThumbError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [artFile]);

  const onImport = async (): Promise<void> => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const imported = await ipc.importArtwork();
      if (!imported) {
        return;
      }
      const current = useAppStore.getState().project?.enclosure.art ?? null;
      const next: EnclosureArt = current
        ? {
            ...imported,
            fit: current.fit,
            rotation: current.rotation,
            wrap_sides: current.wrap_sides,
          }
        : imported;
      await useAppStore.getState().dispatch({ type: "setEnclosureArt", art: next });
    } catch (error) {
      useAppStore.getState().setStatus("error", toErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const update = (patch: EnclosureArtPatch): void => {
    void useAppStore.getState().dispatch({ type: "updateEnclosureArt", patch });
  };

  return (
    <section className="dock wrap-card" aria-label={WRAP_TITLE}>
      <header className="dock-head">
        <h2 className="dock-title">{WRAP_TITLE}</h2>
        <span className="dock-head-meta">
          {art ? `${art.width} × ${art.height} px` : WRAP_EMPTY_META}
        </span>
      </header>
      <div className="wrap-scroll">
        {!art ? (
          <div className="wrap-empty">
            <span className="wrap-empty-icon">
              <IconImage size={26} />
            </span>
            <p className="wrap-empty-text">{WRAP_EMPTY_TEXT}</p>
            <Button
              variant="primary"
              icon={<IconImage size={15} />}
              disabled={busy}
              onClick={() => {
                void onImport();
              }}
            >
              {busy ? WRAP_IMPORTING : WRAP_IMPORT}
            </Button>
            <p className="wrap-hint">{WRAP_HINT}</p>
          </div>
        ) : (
          <>
            <div className={clsx("wrap-preview", thumbError && "is-missing")}>
              {thumb ? (
                <img src={thumb} alt={`Enclosure artwork ${art.name}`} draggable={false} />
              ) : thumbError ? (
                <span className="wrap-preview-message">
                  <IconWarning size={16} />
                  {WRAP_MISSING}
                </span>
              ) : (
                <span className="wrap-preview-message">Loading…</span>
              )}
            </div>
            <div className="wrap-file">
              <span className="wrap-file-name" title={art.name}>
                {art.name}
              </span>
              <span className="wrap-file-dims">
                {art.width} × {art.height} px
              </span>
            </div>
            <div className="wrap-actions">
              <Button
                variant="default"
                size="sm"
                icon={<IconImage size={14} />}
                disabled={busy}
                onClick={() => {
                  void onImport();
                }}
              >
                {busy ? WRAP_IMPORTING : WRAP_REPLACE}
              </Button>
              <Button
                variant="danger"
                size="sm"
                icon={<IconTrash size={14} />}
                onClick={() => {
                  void useAppStore.getState().dispatch({ type: "clearEnclosureArt" });
                }}
              >
                {WRAP_REMOVE}
              </Button>
            </div>
            <div className="wrap-fields">
              <SelectField
                label={WRAP_FIT_LABEL}
                value={art.fit}
                options={WRAP_FIT_OPTIONS}
                onChange={(fit) => update({ fit })}
              />
              <SelectField
                label={WRAP_ROTATION_LABEL}
                value={art.rotation}
                options={WRAP_ROTATION_OPTIONS}
                onChange={(rotation) => update({ rotation })}
              />
              <Switch
                label={WRAP_SIDES_LABEL}
                checked={art.wrap_sides}
                onChange={(wrap_sides) => update({ wrap_sides })}
                title={WRAP_SIDES_HINT}
              />
            </div>
            <p className="wrap-hint">{WRAP_ACTIVE_HINT}</p>
          </>
        )}
      </div>
    </section>
  );
}
