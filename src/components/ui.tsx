import {
  memo,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { clamp, formatNumber, hexToRgb, rgbCss, rgbToHex } from "@/lib/format";
import { gradientCss, type GradientPaint } from "@/lib/color";
import type { Rgb } from "@/lib/types";
import { ColorPicker } from "./ColorPicker";
import { IconChevronDown, IconX } from "./icons";

/**
 * The shared interface primitives.
 *
 * Every panel and dialog is assembled from these pieces. Their look lives in
 * global.css and is driven entirely by the tokens in tokens.css.
 */

/* Button ------------------------------------------------------------------ */

export type ButtonVariant = "default" | "primary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  active?: boolean;
  icon?: ReactNode;
}

export const Button = memo(function Button({
  variant = "default",
  size = "md",
  active = false,
  icon,
  className,
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      {...rest}
      className={clsx(
        "btn",
        `btn--${variant}`,
        size === "sm" && "btn--sm",
        active && "is-active",
        className,
      )}
    >
      {icon && <span className="btn-icon">{icon}</span>}
      {children}
    </button>
  );
});

/* IconButton -------------------------------------------------------------- */

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title" | "aria-label"> {
  /** Accessible name; also the default tooltip. */
  label: string;
  title?: string;
  active?: boolean;
  size?: "sm" | "md";
}

export const IconButton = memo(function IconButton({
  label,
  title,
  active = false,
  size = "md",
  className,
  children,
  type = "button",
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      {...rest}
      aria-label={label}
      title={title ?? label}
      className={clsx("icon-btn", size === "sm" && "icon-btn--sm", active && "is-active", className)}
    >
      {children}
    </button>
  );
});

/* Segmented --------------------------------------------------------------- */

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  title?: string;
  ariaLabel?: string;
  disabled?: boolean;
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
  block = false,
}: {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
  block?: boolean;
}) {
  return (
    <div
      className={clsx("segmented", block && "segmented--block", className)}
      role="group"
      aria-label={ariaLabel}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            className={clsx("segmented-item", active && "is-active")}
            aria-pressed={active}
            aria-label={option.ariaLabel}
            title={option.title}
            disabled={option.disabled}
            onClick={() => {
              if (!active) {
                onChange(option.value);
              }
            }}
          >
            {option.icon && <span className="segmented-icon">{option.icon}</span>}
            <span className="segmented-text">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* Switch ------------------------------------------------------------------ */

export const Switch = memo(function Switch({
  checked,
  onChange,
  label,
  disabled = false,
  title,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <div className={clsx("switch-row", disabled && "is-disabled")} title={title}>
      <span className="switch-row-label">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        className={clsx("switch", checked && "is-on")}
        onClick={() => onChange(!checked)}
      >
        <span className="switch-thumb" aria-hidden="true" />
      </button>
    </div>
  );
});

/* Chip, Divider, Kbd ------------------------------------------------------ */

export type ChipTone = "default" | "accent" | "success" | "danger" | "info";

export const Chip = memo(function Chip({
  children,
  title,
  onClick,
  icon,
  tone = "default",
  className,
}: {
  children: ReactNode;
  title?: string;
  onClick?: () => void;
  icon?: ReactNode;
  tone?: ChipTone;
  className?: string;
}) {
  const classes = clsx("chip", tone !== "default" && `chip--${tone}`, className);
  if (onClick) {
    return (
      <button type="button" className={clsx(classes, "chip--action")} title={title} onClick={onClick}>
        {icon}
        {children}
      </button>
    );
  }
  return (
    <span className={classes} title={title}>
      {icon}
      {children}
    </span>
  );
});

export const Divider = memo(function Divider({
  vertical = false,
  className,
}: {
  vertical?: boolean;
  className?: string;
}) {
  return (
    <div
      className={clsx("divider", vertical && "divider--vertical", className)}
      role="separator"
      aria-orientation={vertical ? "vertical" : "horizontal"}
    />
  );
});

export const Kbd = memo(function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
});

/* Field ------------------------------------------------------------------- */

export const Field = memo(function Field({
  label,
  hint,
  className,
  children,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={clsx("field", className)}>
      {label !== undefined && <span className="field-label">{label}</span>}
      {children}
      {hint !== undefined && <span className="field-hint">{hint}</span>}
    </div>
  );
});

/* TextField --------------------------------------------------------------- */

export interface TextFieldProps {
  value: string;
  /**
   * Called on blur and Enter when the draft differs. Returning `false` tells
   * the field the edit was rejected, so the draft snaps back to the prop.
   */
  onCommit: (value: string) => boolean | void;
  maxLength?: number;
  placeholder?: string;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
  id?: string;
}

export const TextField = memo(function TextField({
  value,
  onCommit,
  maxLength,
  placeholder,
  ariaLabel,
  disabled = false,
  className,
  id,
}: TextFieldProps) {
  const [draft, setDraft] = useState(value);
  // Set when we blur the field ourselves: "keep" preserves the committed
  // draft until the prop catches up, "revert" restores the prop value.
  const skipBlurRef = useRef<"keep" | "revert" | null>(null);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const commit = (): void => {
    if (draft === value) {
      return;
    }
    const accepted = onCommit(draft);
    if (accepted === false) {
      setDraft(value);
    }
  };

  return (
    <input
      id={id}
      className={clsx("text-input", className)}
      type="text"
      value={draft}
      maxLength={maxLength}
      placeholder={placeholder}
      disabled={disabled}
      aria-label={ariaLabel}
      spellCheck={false}
      autoComplete="off"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        const skip = skipBlurRef.current;
        skipBlurRef.current = null;
        if (skip === "revert") {
          setDraft(value);
          return;
        }
        if (skip === "keep") {
          return;
        }
        commit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
          // Enter finishes a rename: drop focus so global shortcuts work again.
          skipBlurRef.current = "keep";
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          skipBlurRef.current = "revert";
          setDraft(value);
          event.currentTarget.blur();
        }
      }}
    />
  );
});

/* TextAreaField ----------------------------------------------------------- */

export interface TextAreaFieldProps {
  value: string;
  /**
   * Called on blur and Ctrl/Cmd+Enter when the draft differs. Returning
   * `false` tells the field the edit was rejected, so the draft snaps back.
   */
  onCommit: (value: string) => boolean | void;
  maxLength?: number;
  placeholder?: string;
  ariaLabel: string;
  disabled?: boolean;
  rows?: number;
  className?: string;
  id?: string;
}

export const TextAreaField = memo(function TextAreaField({
  value,
  onCommit,
  maxLength,
  placeholder,
  ariaLabel,
  disabled = false,
  rows = 2,
  className,
  id,
}: TextAreaFieldProps) {
  const [draft, setDraft] = useState(value);
  const skipBlurRef = useRef<"keep" | "revert" | null>(null);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const commit = (): void => {
    if (draft === value) {
      return;
    }
    const accepted = onCommit(draft);
    if (accepted === false) {
      setDraft(value);
    }
  };

  return (
    <textarea
      id={id}
      className={clsx("text-input", "text-area", className)}
      rows={rows}
      value={draft}
      maxLength={maxLength}
      placeholder={placeholder}
      disabled={disabled}
      aria-label={ariaLabel}
      spellCheck={false}
      autoComplete="off"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        const skip = skipBlurRef.current;
        skipBlurRef.current = null;
        if (skip === "revert") {
          setDraft(value);
          return;
        }
        if (skip === "keep") {
          return;
        }
        commit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          commit();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          skipBlurRef.current = "revert";
          setDraft(value);
          event.currentTarget.blur();
        }
      }}
    />
  );
});

/* NumberField ------------------------------------------------------------- */

function roundTo(value: number, decimals: number): number {
  const digits = Math.max(0, Math.min(6, Math.trunc(decimals)));
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Parses a numeric draft. Returns null for anything that is not a number. */
export function parseNumericDraft(text: string): number | null {
  const trimmed = text.trim().replace(",", ".");
  if (trimmed === "" || !/^[+-]?(\d+\.?\d*|\.\d+)$/.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

export interface NumberFieldProps {
  value: number;
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Digits kept when stepping and typing. Defaults to 2. */
  decimals?: number;
  suffix?: string;
  prefix?: string;
  disabled?: boolean;
  ariaLabel: string;
  title?: string;
  className?: string;
  id?: string;
}

export const NumberField = memo(function NumberField({
  value,
  onCommit,
  min,
  max,
  step = 1,
  decimals = 2,
  suffix,
  prefix,
  disabled = false,
  ariaLabel,
  title,
  className,
  id,
}: NumberFieldProps) {
  const format = useCallback((next: number) => formatNumber(next, decimals), [decimals]);
  const [draft, setDraft] = useState(() => format(value));
  const skipBlurRef = useRef(false);

  useEffect(() => {
    setDraft(format(value));
  }, [value, format]);

  const parsedDraft = parseNumericDraft(draft);
  const invalid = parsedDraft === null;

  const bounds = (next: number): number => {
    let result = next;
    if (min !== undefined) {
      result = Math.max(min, result);
    }
    if (max !== undefined) {
      result = Math.min(max, result);
    }
    return result;
  };

  const commit = (): void => {
    const parsed = parseNumericDraft(draft);
    if (parsed === null) {
      setDraft(format(value));
      return;
    }
    const next = roundTo(bounds(parsed), decimals);
    if (next !== value) {
      onCommit(next);
    }
    setDraft(format(next));
  };

  const stepBy = (direction: 1 | -1, coarse: boolean): void => {
    const parsed = parseNumericDraft(draft);
    const base = parsed ?? value;
    const increment = step * (coarse ? 4 : 1) * direction;
    const next = roundTo(bounds(base + increment), Math.max(decimals, 6));
    const rounded = roundTo(next, decimals);
    if (rounded !== value) {
      onCommit(rounded);
    }
    setDraft(format(rounded));
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
      event.currentTarget.select();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      skipBlurRef.current = true;
      setDraft(format(value));
      event.currentTarget.blur();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      stepBy(1, event.shiftKey);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      stepBy(-1, event.shiftKey);
    }
  };

  return (
    <div
      className={clsx(
        "number-field",
        invalid && "is-invalid",
        disabled && "is-disabled",
        className,
      )}
      title={title}
    >
      {prefix && <span className="number-affix">{prefix}</span>}
      <input
        id={id}
        className="number-input"
        type="text"
        inputMode="decimal"
        value={draft}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => setDraft(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={() => {
          if (skipBlurRef.current) {
            skipBlurRef.current = false;
            return;
          }
          commit();
        }}
        onKeyDown={onKeyDown}
      />
      {suffix && <span className="number-affix">{suffix}</span>}
    </div>
  );
});

/* ColorField -------------------------------------------------------------- */

export interface ColorFieldProps {
  label: string;
  value: Rgb;
  onChange: (value: Rgb) => void;
  gradient?: GradientPaint | null;
  onGradientChange?: (gradient: GradientPaint | null) => void;
  disabled?: boolean;
  title?: string;
  className?: string;
}

export const ColorField = memo(function ColorField({
  label,
  value,
  onChange,
  gradient,
  onGradientChange,
  disabled = false,
  title,
  className,
}: ColorFieldProps) {
  const hex = rgbToHex(value);
  const [draft, setDraft] = useState(hex);
  const skipBlurRef = useRef(false);
  const swatchRef = useRef<HTMLButtonElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    setDraft(hex);
  }, [hex]);

  useEffect(() => {
    if (disabled) {
      setPickerOpen(false);
    }
  }, [disabled]);

  const commit = (): void => {
    const parsed = hexToRgb(draft);
    if (!parsed) {
      setDraft(hex);
      return;
    }
    const normalized = rgbToHex(parsed);
    if (normalized !== hex) {
      onChange(parsed);
    }
    setDraft(normalized);
  };

  return (
    <div
      className={clsx("field color-field", disabled && "is-disabled", className)}
      title={title}
    >
      <span className="field-label">{label}</span>
      <div className="color-row">
        <button
          ref={swatchRef}
          type="button"
          className="color-swatch"
          style={
            gradient
              ? { background: gradientCss(gradient.stops, gradient.mode, gradient.angle) }
              : { backgroundColor: rgbCss(value) }
          }
          disabled={disabled}
          aria-label={`${label} picker`}
          aria-haspopup="dialog"
          aria-expanded={pickerOpen}
          title={title ?? `Choose ${label.toLowerCase()}`}
          onClick={() => setPickerOpen((open) => !open)}
        />
        <input
          className="text-input color-hex"
          type="text"
          value={draft}
          disabled={disabled}
          aria-label={label}
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => setDraft(event.target.value)}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={() => {
            if (skipBlurRef.current) {
              skipBlurRef.current = false;
              setDraft(hex);
              return;
            }
            commit();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
              event.currentTarget.select();
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              skipBlurRef.current = true;
              setDraft(hex);
              event.currentTarget.blur();
            }
          }}
        />
      </div>
      {pickerOpen && !disabled && (
        <ColorPicker
          label={label}
          value={value}
          onChange={onChange}
          gradient={gradient}
          onGradientChange={onGradientChange}
          onClose={() => setPickerOpen(false)}
          anchorRef={swatchRef}
        />
      )}
      {disabled && title && <span className="field-hint">{title}</span>}
    </div>
  );
});

/* SelectField ------------------------------------------------------------- */

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SelectFieldProps<T extends string | number> {
  label?: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  ariaLabel?: string;
  title?: string;
  className?: string;
  id?: string;
}

export function SelectField<T extends string | number>({
  label,
  value,
  options,
  onChange,
  disabled = false,
  ariaLabel,
  title,
  className,
  id,
}: SelectFieldProps<T>) {
  const known = options.some((option) => option.value === value);
  const control = (
    <div className={clsx("select-wrap", disabled && "is-disabled")} title={title}>
      <select
        id={id}
        className="select"
        value={String(value)}
        disabled={disabled}
        aria-label={ariaLabel ?? label}
        onChange={(event) => {
          const next = options.find((option) => String(option.value) === event.target.value);
          if (next && next.value !== value) {
            onChange(next.value);
          }
        }}
      >
        {!known && (
          <option value={String(value)} disabled>
            {String(value)}
          </option>
        )}
        {options.map((option) => (
          <option key={String(option.value)} value={String(option.value)} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      <IconChevronDown className="select-chevron" size={14} />
    </div>
  );
  if (label !== undefined) {
    return (
      <div className={clsx("field", className)}>
        <span className="field-label">{label}</span>
        {control}
      </div>
    );
  }
  return <div className={className}>{control}</div>;
}

/* SliderField ------------------------------------------------------------- */

export interface SliderFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  decimals?: number;
  ariaLabel?: string;
  disabled?: boolean;
  /** Pointer pressed on the range: start a coalesced gesture. */
  onGestureStart: () => void;
  /** Value changed while dragging. */
  onGestureChange: (value: number) => void;
  /** Pointer released (or gesture cancelled). */
  onGestureEnd: () => void;
  /** Direct commit: number field or keyboard steps on the range. */
  onCommit: (value: number) => void;
}

export function SliderField({
  label,
  value,
  min,
  max,
  step,
  unit,
  decimals = 0,
  ariaLabel,
  disabled = false,
  onGestureStart,
  onGestureChange,
  onGestureEnd,
  onCommit,
}: SliderFieldProps) {
  const draggingRef = useRef(false);

  const finish = useCallback(() => {
    if (draggingRef.current) {
      draggingRef.current = false;
      onGestureEnd();
    }
  }, [onGestureEnd]);

  const fill =
    max > min ? clamp((value - min) / (max - min), 0, 1) * 100 : 0;

  return (
    <div className={clsx("field slider-field", disabled && "is-disabled")}>
      <div className="slider-head">
        <span className="field-label">{label}</span>
        <div className="slider-number">
          <NumberField
            value={value}
            onCommit={(next) => {
              if (!disabled) {
                onCommit(next);
              }
            }}
            min={min}
            max={max}
            step={step}
            decimals={decimals}
            suffix={unit}
            disabled={disabled}
            ariaLabel={`${ariaLabel ?? label} value`}
          />
        </div>
      </div>
      <input
        type="range"
        className="slider-range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel ?? label}
        style={{ "--slider-fill": `${fill}%` } as CSSProperties}
        onPointerDown={() => {
          if (disabled || draggingRef.current) {
            return;
          }
          draggingRef.current = true;
          onGestureStart();
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        onBlur={finish}
        onChange={(event) => {
          const next = Number(event.currentTarget.value);
          if (draggingRef.current) {
            onGestureChange(next);
          } else {
            onCommit(next);
          }
        }}
      />
    </div>
  );
}

/* Modal ------------------------------------------------------------------- */

const FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "[href]",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      !element.hasAttribute("hidden") &&
      element.getAttribute("aria-hidden") !== "true" &&
      element.closest("[hidden]") === null,
  );
}

export interface ModalProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  dismissible?: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Fixed action bar pinned below the scrollable body. */
  footer?: ReactNode;
  bodyRef?: RefObject<HTMLDivElement | null>;
}

export function Modal({
  title,
  subtitle,
  icon,
  size = "md",
  dismissible = true,
  onClose,
  children,
  footer,
  bodyRef,
}: ModalProps) {
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);
  onCloseRef.current = onClose;
  dismissibleRef.current = dismissible;

  useEffect(() => {
    const previous = document.activeElement;
    restoreRef.current = previous instanceof HTMLElement ? previous : null;
    const card = cardRef.current;
    if (card) {
      const first = getFocusable(card)[0];
      (first ?? card).focus();
    }
    return () => {
      const target = restoreRef.current;
      if (target && document.contains(target)) {
        target.focus();
      }
    };
  }, []);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.stopPropagation();
      if (dismissibleRef.current) {
        event.preventDefault();
        onCloseRef.current();
      }
      return;
    }
    if (event.key !== "Tab") {
      return;
    }
    const card = cardRef.current;
    if (!card) {
      return;
    }
    const items = getFocusable(card);
    if (items.length === 0) {
      event.preventDefault();
      card.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    const inside = active instanceof Node && card.contains(active);
    if (event.shiftKey) {
      if (!inside || active === first || active === card) {
        event.preventDefault();
        last.focus();
      }
    } else if (!inside || active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div
      className="modal-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && dismissibleRef.current) {
          onCloseRef.current();
        }
      }}
    >
      <div
        ref={cardRef}
        className={clsx("modal", `modal--${size}`)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <header className="modal-head">
          <div className="modal-head-main">
            {icon && <span className="modal-icon">{icon}</span>}
            <div className="modal-head-text">
              <h2 id={titleId} className="modal-title">
                {title}
              </h2>
              {subtitle && <p className="modal-subtitle">{subtitle}</p>}
            </div>
          </div>
          {dismissible && (
            <IconButton
              label="Close dialog"
              className="modal-close"
              onClick={() => onCloseRef.current()}
            >
              <IconX size={16} />
            </IconButton>
          )}
        </header>
        <div className="modal-body" ref={bodyRef}>
          {children}
        </div>
        {footer !== undefined && <div className="modal-footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
