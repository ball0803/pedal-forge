import type { AddPartTile } from "@/lib/labels";
import {
  IconAsset,
  IconFootswitch,
  IconJack,
  IconKnob,
  IconLabel,
  IconLed,
  IconLight,
  IconSlider,
  IconToggle,
} from "./icons";

/** The glyph shared by the Add part palette and the Ctrl+A quick-add popup. */
export function AddPartIcon({
  tile,
  size = 22,
}: {
  tile: AddPartTile;
  size?: number;
}) {
  switch (tile.key) {
    case "Label":
      return <IconLabel size={size} />;
    case "Knob":
      return <IconKnob size={size} />;
    case "Toggle":
      return <IconToggle size={size} />;
    case "Led":
      return <IconLed size={size} />;
    case "Footswitch":
      return <IconFootswitch size={size} />;
    case "Slider":
      return <IconSlider size={size} />;
    case "Jack":
      return <IconJack size={size} />;
    case "Asset":
      return <IconAsset size={size} />;
    case "Light":
      return <IconLight size={size} />;
  }
}
