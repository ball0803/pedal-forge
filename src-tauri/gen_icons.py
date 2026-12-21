#!/usr/bin/env python3
"""Generate the Pedal Forge app icons (dark square, brass knob, teal centre)."""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
ICONS = ROOT / "icons"


def draw_icon(size: int = 1024) -> Image.Image:
    # Supersample for smooth edges.
    s = size * 2
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    def sc(v: float) -> float:
        return v * s

    # Rounded dark square (#14171d).
    radius = sc(0.2)
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=radius, fill=(0x14, 0x17, 0x1D, 255))

    cx = cy = s / 2.0

    # Soft shadow under the knob.
    sh = sc(0.34)
    d.ellipse([cx - sh, cy - sh + sc(0.03), cx + sh, cy + sh + sc(0.03)], fill=(0x0B, 0x0D, 0x11, 255))

    # Brass knob ring (#e3a640).
    r_outer = sc(0.32)
    d.ellipse([cx - r_outer, cy - r_outer, cx + r_outer, cy + r_outer], fill=(0xE3, 0xA6, 0x40, 255))

    # Subtle inner bevel highlight on the ring.
    r_inner = sc(0.255)
    d.ellipse([cx - r_inner, cy - r_inner, cx + r_inner, cy + r_inner], fill=(0xC9, 0x8E, 0x30, 255))

    # Teal centre (#2f5f5c).
    r_teal = sc(0.235)
    d.ellipse([cx - r_teal, cy - r_teal, cx + r_teal, cy + r_teal], fill=(0x2F, 0x5F, 0x5C, 255))

    # Pointer notch: dark slot from the centre up across the teal into the ring.
    notch_w = sc(0.045)
    notch_top = cy - r_outer + sc(0.045)
    notch_bottom = cy + sc(0.04)
    d.rounded_rectangle(
        [cx - notch_w / 2, notch_top, cx + notch_w / 2, notch_bottom],
        radius=notch_w / 2,
        fill=(0x14, 0x17, 0x1D, 255),
    )

    # Central brass dot at the pivot of the notch.
    r_dot = sc(0.05)
    d.ellipse([cx - r_dot, cy - r_dot, cx + r_dot, cy + r_dot], fill=(0xE3, 0xA6, 0x40, 255))

    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    ICONS.mkdir(parents=True, exist_ok=True)
    master = draw_icon(1024)
    targets = {
        "icon.png": 512,
        "128x128@2x.png": 256,
        "128x128.png": 128,
        "32x32.png": 32,
    }
    for name, px in targets.items():
        out = master.resize((px, px), Image.LANCZOS)
        out.save(ICONS / name, "PNG")
        print(f"wrote {ICONS / name} ({px}x{px})")


if __name__ == "__main__":
    main()
