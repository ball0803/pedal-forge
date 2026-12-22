import { memo } from "react";
import { useAppStore } from "@/state/store";
import { ADD_PART_TILES, ADD_PART_TITLE, type AddPartTile } from "@/lib/labels";
import { AddPartIcon } from "./AddPartIcon";
import { IconPlus } from "./icons";
import { LayersPanel } from "./LayersPanel";

const AddPartCard = memo(function AddPartCard() {
  const onTile = (tile: AddPartTile): void => {
    const store = useAppStore.getState();
    if (tile.key === "Label") {
      void store.dispatch({ type: "addLabel" });
    } else if (tile.key === "Asset") {
      store.openDialog("assetPicker");
    } else if (tile.key === "Light") {
      void store.dispatch({ type: "addLight", kind: "Point" });
    } else {
      void store.dispatch({ type: "addPart", kind: tile.key });
    }
  };

  return (
    <section className="dock addpart-card" aria-label="Add part">
      <header className="dock-head">
        <h2 className="dock-title">
          <span className="dock-title-icon">
            <IconPlus size={13} />
          </span>
          {ADD_PART_TITLE}
        </h2>
      </header>
      <div className="addpart-grid">
        {ADD_PART_TILES.map((tile) => (
          <button
            key={tile.key}
            type="button"
            className="addpart-tile"
            title={tile.hint}
            aria-label={tile.hint}
            onClick={() => onTile(tile)}
          >
            <span className="addpart-icon">
              <AddPartIcon tile={tile} />
            </span>
            <span className="addpart-label">{tile.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
});

export function LeftPanel() {
  const project = useAppStore((s) => s.project);

  if (!project) {
    return null;
  }

  return (
    <aside className="left-column" aria-label="Parts and layers">
      <AddPartCard />
      <LayersPanel project={project} />
    </aside>
  );
}
