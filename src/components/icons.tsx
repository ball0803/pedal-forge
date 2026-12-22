import type { ReactNode, SVGProps } from "react";
import clsx from "clsx";
import type { PartKind } from "@/lib/types";

/**
 * Hand-drawn inline icons. Every glyph shares one 24 × 24 grid, a 1.6 stroke,
 * round caps and joins, and inherits `currentColor`, so they stay crisp from
 * 12 px status indicators up to 22 px palette tiles without any icon font.
 */
export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "children"> {
  size?: number;
}

function IconBase({ size = 18, children, className, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={clsx("icon", className)}
      {...rest}
    >
      {children}
    </svg>
  );
}

/* Hardware ---------------------------------------------------------------- */

export function IconKnob(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="13" r="6.8" />
      <path d="M12 13l3.4-3.9" />
      <path d="M12 3.2v2" />
      <path d="M4.6 6.4L6 7.8" />
      <path d="M19.4 6.4L18 7.8" />
    </IconBase>
  );
}

export function IconToggle(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M5 19.5h14" />
      <path d="M8.6 19.5l1.1-3h4.6l1.1 3" />
      <path d="M12 16.5l3.9-8.8" />
      <circle cx="16.7" cy="5.9" r="1.9" />
    </IconBase>
  );
}

export function IconLed(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="10.2" r="4.4" />
      <path d="M9.6 16.2h4.8" />
      <path d="M10.4 19h3.2" />
      <path d="M12 2.4v1.5" />
      <path d="M4.9 5.2l1.1 1.1" />
      <path d="M19.1 5.2l-1.1 1.1" />
      <path d="M2.4 10.2h1.5" />
      <path d="M20.1 10.2h1.5" />
    </IconBase>
  );
}

export function IconFootswitch(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="8.6" />
      <circle cx="12" cy="12" r="4.9" />
      <circle cx="12" cy="12" r="0.9" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function IconJack(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="8.6" />
      <circle cx="12" cy="12" r="3.9" />
      <path d="M12 3.4v4.7" />
    </IconBase>
  );
}

export function IconSlider(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="9.2" y="3.2" width="5.6" height="17.6" rx="1.4" />
      <rect x="6" y="8.4" width="12" height="5.6" rx="1.6" fill="currentColor" fillOpacity="0.12" />
      <path d="M12 11.2v2" />
    </IconBase>
  );
}

export function IconLabel(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M5 7.2V4.8h14v2.4" />
      <path d="M12 4.8v14.4" />
      <path d="M9.2 19.2h5.6" />
    </IconBase>
  );
}

export function IconBox(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="3.6" y="4.6" width="16.8" height="14.8" rx="2.6" />
      <path d="M3.6 8.8h16.8" />
      <circle cx="7.2" cy="12.6" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="16.8" cy="12.6" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="7.2" cy="16.2" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="16.8" cy="16.2" r="0.9" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

/** The icon for a part kind, used by the palette, outline and inspector. */
export function IconAsset(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <circle cx="8.6" cy="9.4" r="1.4" />
      <path d="M4.5 17l4.6-4.4 3.1 2.8 3.4-3.4 4.2 4.2" />
    </IconBase>
  );
}

/** A Blender-style light object: a glowing core with rays. */
export function IconLight(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <path d="M12 2.6v2.2" />
      <path d="M12 19.2v2.2" />
      <path d="M2.6 12h2.2" />
      <path d="M19.2 12h2.2" />
      <path d="M5.3 5.3l1.6 1.6" />
      <path d="M17.1 17.1l1.6 1.6" />
      <path d="M18.7 5.3l-1.6 1.6" />
      <path d="M6.9 17.1l-1.6 1.6" />
    </IconBase>
  );
}

export function PartIcon({ kind, ...rest }: IconProps & { kind: PartKind }) {
  switch (kind) {
    case "Knob":
      return <IconKnob {...rest} />;
    case "Toggle":
      return <IconToggle {...rest} />;
    case "Led":
      return <IconLed {...rest} />;
    case "Footswitch":
      return <IconFootswitch {...rest} />;
    case "Jack":
      return <IconJack {...rest} />;
    case "Asset":
      return <IconAsset {...rest} />;
    case "Slider":
      return <IconSlider {...rest} />;
  }
}

/* Layers ------------------------------------------------------------------ */

export function IconEye(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M2.8 12S6.1 5.8 12 5.8 21.2 12 21.2 12 17.9 18.2 12 18.2 2.8 12 2.8 12z" />
      <circle cx="12" cy="12" r="2.7" />
    </IconBase>
  );
}

export function IconEyeOff(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.4 7.4C3.2 8.7 2.8 12 2.8 12s3.3 6.2 9.2 6.2c1.5 0 2.8-.3 3.9-.8" />
      <path d="M9.4 6.1c.8-.2 1.7-.3 2.6-.3 5.9 0 9.2 6.2 9.2 6.2s-.8 1.5-2.3 3" />
      <path d="M9.9 9.9a2.9 2.9 0 0 0 4.1 4.1" />
      <path d="M4.2 4.2l15.6 15.6" />
    </IconBase>
  );
}

export function IconLock(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="5.2" y="10.6" width="13.6" height="9.4" rx="2" />
      <path d="M8.2 10.6V7.8a3.8 3.8 0 0 1 7.6 0v2.8" />
      <circle cx="12" cy="15.2" r="1.1" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function IconUnlock(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="5.2" y="10.6" width="13.6" height="9.4" rx="2" />
      <path d="M8.2 10.6V7.8a3.8 3.8 0 0 1 7.2-1.7" />
      <circle cx="12" cy="15.2" r="1.1" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function IconFolderPlus(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M3.4 7.6a2 2 0 0 1 2-2h3.9l2.1 2.3h7.2a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2H5.4a2 2 0 0 1-2-2z" />
      <path d="M12 11.4v4.6" />
      <path d="M9.7 13.7h4.6" />
    </IconBase>
  );
}

export function IconMore(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="5.6" cy="12" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="18.4" cy="12" r="1.15" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

/* Editing and files ------------------------------------------------------- */

export function IconUndo(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M8.6 4.8L4 9.4l4.6 4.6" />
      <path d="M4 9.4h10.2a5.4 5.4 0 0 1 0 10.8h-2.8" />
    </IconBase>
  );
}

export function IconRedo(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M15.4 4.8L20 9.4l-4.6 4.6" />
      <path d="M20 9.4H9.8a5.4 5.4 0 0 0 0 10.8h2.8" />
    </IconBase>
  );
}

export function IconSave(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M5 4.6h10.8L19.4 8v11.4H5z" />
      <path d="M8.2 4.6v4.8h6.6V4.6" />
      <rect x="8.2" y="13" width="7.6" height="4.2" rx="1" />
    </IconBase>
  );
}

export function IconSpark(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 3.2l1.9 5.7L19.6 11l-5.7 2.1L12 18.8l-1.9-5.7L4.4 11l5.7-2.1z" />
      <path d="M18.4 16.6v3.2" />
      <path d="M16.8 18.2h3.2" />
    </IconBase>
  );
}

export function IconCube(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 3.2l8 4.4v8.8l-8 4.4-8-4.4V7.6z" />
      <path d="M12 12l8-4.4" />
      <path d="M12 12L4 7.6" />
      <path d="M12 12v8.8" />
    </IconBase>
  );
}

export function IconBolt(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M13 2.8L5.6 13.2h5.2L10.4 21.2 18.4 10.4h-5.4L13 2.8z" />
    </IconBase>
  );
}

export function IconFolder(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M3.4 7.6a2 2 0 0 1 2-2h3.9l2.1 2.3h7.2a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2H5.4a2 2 0 0 1-2-2z" />
    </IconBase>
  );
}

export function IconFile(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M6.4 3.6h7.2l4 4v12.8H6.4z" />
      <path d="M13.6 3.6v4h4" />
    </IconBase>
  );
}

export function IconImage(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="3.4" y="4.6" width="17.2" height="14.8" rx="2.6" />
      <circle cx="8.8" cy="9.6" r="1.5" />
      <path d="M4.4 17l4.8-4.4 3.6 3.2 2.9-2.6 4 3.6" />
    </IconBase>
  );
}

export function IconArchive(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="3.8" y="4" width="16.4" height="4.8" rx="1.4" />
      <path d="M5.6 8.8v9.6a1.6 1.6 0 0 0 1.6 1.6h9.6a1.6 1.6 0 0 0 1.6-1.6V8.8" />
      <path d="M10 12.8h4" />
    </IconBase>
  );
}

/* Controls and indicators ------------------------------------------------- */

export function IconX(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M6.2 6.2l11.6 11.6" />
      <path d="M17.8 6.2L6.2 17.8" />
    </IconBase>
  );
}

export function IconPlus(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 5.2v13.6" />
      <path d="M5.2 12h13.6" />
    </IconBase>
  );
}

export function IconMinus(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M5.2 12h13.6" />
    </IconBase>
  );
}

export function IconCheck(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.8 12.6l4.6 4.6L19.2 7.2" />
    </IconBase>
  );
}

export function IconChevronDown(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M6.5 9.2L12 14.8l5.5-5.6" />
    </IconBase>
  );
}

export function IconChevronUp(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M6.5 14.8L12 9.2l5.5 5.6" />
    </IconBase>
  );
}

export function IconChevronRight(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M9.2 6.5L14.8 12l-5.6 5.5" />
    </IconBase>
  );
}

export function IconChevronLeft(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M14.8 6.5L9.2 12l5.6 5.5" />
    </IconBase>
  );
}

export function IconWarning(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 4.4l8.8 15.2H3.2z" />
      <path d="M12 9.8v3.8" />
      <circle cx="12" cy="16.6" r="0.9" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function IconInfo(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 11.2v5" />
      <circle cx="12" cy="7.9" r="0.9" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function IconSpinner({ size = 16, className, ...rest }: IconProps) {
  return (
    <IconBase size={size} className={clsx("icon-spinner", className)} strokeWidth={2.2} {...rest}>
      <circle cx="12" cy="12" r="8.6" opacity="0.22" />
      <path d="M12 3.4a8.6 8.6 0 0 1 8.6 8.6" />
    </IconBase>
  );
}

export function IconCopy(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="8.6" y="8.6" width="11" height="11" rx="2.2" />
      <path d="M15.6 8.6V6.4a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2.2" />
    </IconBase>
  );
}

export function IconTrash(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.6 7h14.8" />
      <path d="M9.4 7V4.8h5.2V7" />
      <path d="M6.6 7l.8 12.2h9.2L17.4 7" />
      <path d="M10.2 10.6v5.4" />
      <path d="M13.8 10.6v5.4" />
    </IconBase>
  );
}

export function IconKeyboard(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="2.6" y="6" width="18.8" height="12" rx="2.4" />
      <path d="M6.2 10h.01" strokeWidth={2.3} />
      <path d="M9.5 10h.01" strokeWidth={2.3} />
      <path d="M12.9 10h.01" strokeWidth={2.3} />
      <path d="M16.3 10h.01" strokeWidth={2.3} />
      <path d="M7.6 14h8.8" />
    </IconBase>
  );
}

export function IconSliders(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 7h7.2" />
      <path d="M16.8 7H20" />
      <circle cx="14" cy="7" r="2.2" />
      <path d="M4 12h2.2" />
      <path d="M11.8 12H20" />
      <circle cx="9" cy="12" r="2.2" />
      <path d="M4 17h8.2" />
      <path d="M15.8 17H20" />
      <circle cx="14" cy="17" r="2.2" />
    </IconBase>
  );
}

/* View, tools and inspector ----------------------------------------------- */

export function IconFit(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 9V5.4A1.4 1.4 0 0 1 5.4 4H9" />
      <path d="M15 4h3.6A1.4 1.4 0 0 1 20 5.4V9" />
      <path d="M20 15v3.6a1.4 1.4 0 0 1-1.4 1.4H15" />
      <path d="M9 20H5.4A1.4 1.4 0 0 1 4 18.6V15" />
      <rect x="8" y="8" width="8" height="8" rx="1.2" />
    </IconBase>
  );
}

export function IconGrid(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="3.6" y="3.6" width="16.8" height="16.8" rx="2" />
      <path d="M9.2 3.6v16.8" />
      <path d="M14.8 3.6v16.8" />
      <path d="M3.6 9.2h16.8" />
      <path d="M3.6 14.8h16.8" />
    </IconBase>
  );
}

export function IconMagnet(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M5.4 4.4v8.6a6.6 6.6 0 0 0 13.2 0V4.4" />
      <path d="M8.4 4.4v8.6a3.6 3.6 0 0 0 7.2 0V4.4" />
      <path d="M5.4 4.4h3" />
      <path d="M15.6 4.4h3" />
    </IconBase>
  );
}

export function IconOrtho(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="3.8" y="8.4" width="11.4" height="11.4" rx="1.4" />
      <path d="M7.4 8.4V4.2h12v11.8h-4.2" />
      <path d="M7.4 4.2l4.4 4.2" />
      <path d="M19.4 4.2l-4.2 4.2" />
    </IconBase>
  );
}

export function IconPerspective(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="3.6" y="5.8" width="16.8" height="12.4" rx="1.6" />
      <path d="M8.2 9.2h7.6v5.6H8.2z" />
      <path d="M3.6 5.8L8.2 9.2" />
      <path d="M20.4 5.8l-4.6 3.4" />
      <path d="M3.6 18.2l4.6-3.4" />
      <path d="M20.4 18.2l-4.6-3.4" />
    </IconBase>
  );
}

export function IconReset(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.6 12a7.4 7.4 0 1 0 7.4-7.4 8 8 0 0 0-5.5 2.3L4.6 8.8" />
      <path d="M4.6 4.6v4.2h4.2" />
    </IconBase>
  );
}

export function IconLayers(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 4.2l8.4 4.4L12 13 3.6 8.6z" />
      <path d="M4.4 12.2L12 16.2l7.6-4" />
      <path d="M4.4 15.8L12 19.8l7.6-4" />
    </IconBase>
  );
}

export function IconCrosshair(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="7.2" />
      <path d="M12 2.8v4" />
      <path d="M12 17.2v4" />
      <path d="M2.8 12h4" />
      <path d="M17.2 12h4" />
      <circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function IconMove(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 3.4v17.2" />
      <path d="M3.4 12h17.2" />
      <path d="M9.4 6l2.6-2.6L14.6 6" />
      <path d="M9.4 18l2.6 2.6L14.6 18" />
      <path d="M6 9.4l-2.6 2.6L6 14.6" />
      <path d="M18 9.4l2.6 2.6L18 14.6" />
    </IconBase>
  );
}

export function IconRuler(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="2.8" y="8.4" width="18.4" height="7.2" rx="1.6" />
      <path d="M6.4 8.4v3" />
      <path d="M9.6 8.4v4.4" />
      <path d="M12.8 8.4v3" />
      <path d="M16 8.4v4.4" />
      <path d="M19.2 8.4v3" />
    </IconBase>
  );
}

export function IconPalette(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 3.6a8.4 8.4 0 0 0 0 16.8c1.3 0 1.9-.9 1.9-1.8 0-1.2-.9-1.7-.9-2.7 0-1 .7-1.7 1.8-1.7h1.8a3.8 3.8 0 0 0 3.8-3.8c0-3.6-3.6-6.8-8.4-6.8z" />
      <circle cx="7.8" cy="11.2" r="1" fill="currentColor" stroke="none" />
      <circle cx="10.2" cy="7.8" r="1" fill="currentColor" stroke="none" />
      <circle cx="14.2" cy="7.6" r="1" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function IconType(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.4 18.2L8 6.4h1.2l3.6 11.8" />
      <path d="M5.8 14.2h5.6" />
      <circle cx="16.6" cy="14" r="3" />
      <path d="M19.6 11v6.8" />
    </IconBase>
  );
}

export function IconDroplet(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 3.2c3.1 3.5 6.2 6.6 6.2 10.4a6.2 6.2 0 0 1-12.4 0C5.8 9.8 8.9 6.7 12 3.2z" />
    </IconBase>
  );
}

export function IconHorizon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M3.6 17.8h16.8" />
      <path d="M5.2 17.8l2.6-7h8.4l2.6 7" />
      <path d="M12 10.8v7" />
      <path d="M8.4 14.2h7.2" />
    </IconBase>
  );
}

export function IconPencil(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.4 19.6l1-4.4L16.2 4.4a1.6 1.6 0 0 1 2.3 0l1.1 1.1a1.6 1.6 0 0 1 0 2.3L8.8 18.6z" />
      <path d="M14.6 6l3.4 3.4" />
    </IconBase>
  );
}

export function IconUpload(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 15.4V4.6" />
      <path d="M8.4 8.2L12 4.6l3.6 3.6" />
      <path d="M4.4 15.2v2.6a1.8 1.8 0 0 0 1.8 1.8h11.6a1.8 1.8 0 0 0 1.8-1.8v-2.6" />
    </IconBase>
  );
}

export function IconClipboard(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="5.2" y="5.4" width="13.6" height="14.8" rx="2" />
      <path d="M8.8 5.4V4.4a1.2 1.2 0 0 1 1.2-1.2h4a1.2 1.2 0 0 1 1.2 1.2v1" />
      <path d="M8.8 10.4h6.4" />
      <path d="M8.8 14h5" />
    </IconBase>
  );
}

export function IconFilePlus(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M6.4 3.6h7.2l4 4v12.8H6.4z" />
      <path d="M13.6 3.6v4h4" />
      <path d="M12 11.6v4.8" />
      <path d="M9.6 14h4.8" />
    </IconBase>
  );
}

export function IconFolderOpen(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M3.4 7.6a2 2 0 0 1 2-2h3.9l2.1 2.3h7.2a2 2 0 0 1 2 2v1.2" />
      <path d="M4.6 11.1h16.8l-1.6 7.4a1.8 1.8 0 0 1-1.8 1.4H6.1a1.8 1.8 0 0 1-1.8-1.8z" />
    </IconBase>
  );
}

export function IconGroup(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="3.8" y="3.8" width="16.4" height="16.4" rx="2.2" strokeDasharray="3 2.6" />
      <rect x="7.2" y="7.2" width="5" height="5" rx="1" />
      <rect x="11.8" y="11.8" width="5" height="5" rx="1" />
    </IconBase>
  );
}

export function IconUngroup(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="4" y="4" width="6.2" height="6.2" rx="1.2" />
      <rect x="13.8" y="13.8" width="6.2" height="6.2" rx="1.2" />
      <path d="M13.8 4.8h4.2a1.5 1.5 0 0 1 1.5 1.5v4.2" strokeDasharray="2.4 2.4" />
      <path d="M10.2 19.2H6a1.5 1.5 0 0 1-1.5-1.5v-4.2" strokeDasharray="2.4 2.4" />
    </IconBase>
  );
}

export function IconSolid(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="4.6" y="4.6" width="14.8" height="14.8" rx="2.6" fill="currentColor" fillOpacity="0.88" />
    </IconBase>
  );
}

export function IconLinear(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="4.4" y="4.4" width="15.2" height="15.2" rx="2.4" />
      <path d="M7.4 16.6L16.6 7.4" />
      <path d="M5.2 13.2L12.2 6.2" opacity="0.55" />
      <path d="M10.4 18.4L17.4 11.4" opacity="0.55" />
    </IconBase>
  );
}

export function IconRadial(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="7.8" />
      <circle cx="12" cy="12" r="4.8" opacity="0.6" />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function IconSun(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.8v2.2" />
      <path d="M12 19v2.2" />
      <path d="M2.8 12H5" />
      <path d="M19 12h2.2" />
      <path d="M5.5 5.5l1.6 1.6" />
      <path d="M16.9 16.9l1.6 1.6" />
      <path d="M18.5 5.5l-1.6 1.6" />
      <path d="M7.1 16.9l-1.6 1.6" />
    </IconBase>
  );
}

export function IconSpot(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="3.8" y="8.8" width="6.4" height="6.4" rx="1.6" />
      <path d="M10.2 9.8L20.2 6.2v11.6l-10-3.6z" />
    </IconBase>
  );
}

export function IconArea(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="4.4" y="4.4" width="15.2" height="8.6" rx="1.8" />
      <path d="M7.6 15.6v2.6" />
      <path d="M12 15.6v3.8" />
      <path d="M16.4 15.6v2.6" />
    </IconBase>
  );
}

/* Brand ------------------------------------------------------------------- */

/** The Pedal Forge mark: a brass plate carrying a single dark knob. */
export function LogoMark({ size = 18, className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={clsx("logo-mark", className)}
      {...rest}
    >
      <rect x="2" y="2" width="20" height="20" rx="6" fill="var(--accent, #e3a640)" />
      <rect
        x="2.6"
        y="2.6"
        width="18.8"
        height="18.8"
        rx="5.4"
        stroke="rgba(27, 19, 5, 0.35)"
        strokeWidth="0.8"
      />
      <circle cx="12" cy="12.6" r="5.4" fill="#1b1305" />
      <path
        d="M12 12.6l2.8-2.9"
        stroke="var(--accent, #e3a640)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="12" cy="12.6" r="1.3" fill="var(--accent, #e3a640)" />
    </svg>
  );
}
