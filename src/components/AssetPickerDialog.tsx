import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "@/state/store";
import { ipc } from "@/lib/ipc";
import type { SymbolInfo } from "@/lib/types";
import { Button, Modal } from "./ui";
import { IconAsset, IconUpload, IconX } from "./icons";

function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function AssetPickerDialog() {
  const closeDialog = useAppStore((s) => s.closeDialog);
  const dispatch = useAppStore((s) => s.dispatch);
  const [symbols, setSymbols] = useState<SymbolInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    ipc
      .symbols()
      .then((list) => {
        if (!cancelled) {
          setSymbols(list);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Could not load symbols");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectLastAsset = (): void => {
    const store = useAppStore.getState();
    const parts = store.project?.parts ?? [];
    const asset = [...parts].reverse().find((p) => p.kind === "Asset");
    if (asset) {
      store.select({ kind: "part", id: asset.id });
    }
  };

  const addSymbol = async (sym: SymbolInfo): Promise<void> => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const placement = useAppStore.getState().pendingPlacement;
      await dispatch({
        type: "addSymbol",
        id: sym.id,
        ...(placement ? { x: placement.x, z: placement.z } : {}),
      });
      selectLastAsset();
      closeDialog();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not add symbol");
      setBusy(false);
    }
  };

  const importFile = async (): Promise<void> => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const path = await ipc.pickAssetPath();
      if (!path) {
        setBusy(false);
        return;
      }
      const placement = useAppStore.getState().pendingPlacement;
      await dispatch({
        type: "addAsset",
        path,
        ...(placement ? { x: placement.x, z: placement.z } : {}),
      });
      selectLastAsset();
      closeDialog();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not import image");
      setBusy(false);
    }
  };

  const groups = useMemo(() => {
    const map = new Map<string, SymbolInfo[]>();
    for (const sym of symbols ?? []) {
      const list = map.get(sym.category) ?? [];
      list.push(sym);
      map.set(sym.category, list);
    }
    return [...map.entries()];
  }, [symbols]);

  return (
    <Modal
      title="Choose a symbol"
      subtitle="Pick a built-in symbol, or import your own SVG / transparent PNG."
      icon={<IconAsset size={18} />}
      size="lg"
      dismissible
      onClose={closeDialog}
    >
      <div className="asset-picker">
        {error && (
          <div className="asset-picker-error" role="alert">
            {error}
          </div>
        )}
        {!symbols && !error && <div className="asset-picker-loading">Loading symbols…</div>}
        {groups.map(([category, list]) => (
          <section key={category} className="asset-picker-group">
            <h3 className="asset-picker-group-title">{category}</h3>
            <div className="asset-picker-grid">
              {list.map((sym) => (
                <button
                  key={sym.id}
                  type="button"
                  className="asset-picker-card"
                  disabled={busy}
                  onClick={() => void addSymbol(sym)}
                  title={`Add ${sym.name}`}
                  aria-label={`Add ${sym.name} symbol`}
                >
                  <span className="asset-picker-thumb">
                    <img src={svgDataUrl(sym.svg)} alt="" draggable={false} />
                  </span>
                  <span className="asset-picker-name">{sym.name}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      <div className="modal-actions modal-actions--split">
        <Button
          variant="ghost"
          icon={<IconUpload size={15} />}
          onClick={() => void importFile()}
          disabled={busy}
        >
          Import SVG / PNG from file…
        </Button>
        <div className="modal-actions-group">
          <Button variant="ghost" icon={<IconX size={15} />} onClick={closeDialog}>
            Cancel
          </Button>
        </div>
      </div>
    </Modal>
  );
}
