import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import {
  FONT_DESCRIPTIONS,
  FONT_FAMILIES,
  FONT_OPTIONS,
  FONT_PICKER_CUSTOM_META,
  FONT_PICKER_EMPTY,
  FONT_PICKER_SAMPLE,
  FONT_PICKER_SEARCH,
  FONT_PICKER_TITLE,
  FONT_WEIGHTS,
  LABEL_FONT_CUSTOM,
} from "@/lib/labels";
import { customFontFamily, ensureCustomFont } from "@/lib/customFonts";
import { IconCheck, IconChevronDown } from "./icons";

export interface FontListCustom {
  file: string;
  name: string;
}

export interface FontListProps {
  /** Built-in font index, or -1 when a custom font is active. */
  value: number;
  custom?: FontListCustom | null;
  /** 0 = automatic, else 100..900; used to preview the current style. */
  weight?: number;
  italic?: boolean;
  onChange: (font: number) => void;
  disabled?: boolean;
}

interface FontChoice {
  value: number;
  label: string;
  meta: string;
  family: string;
  weight: number;
  italic: boolean;
  custom: boolean;
}

/**
 * Collapsible inline font dropdown for the label inspector. The trigger sits
 * in the inspector flow; expanding it reveals the preview list inline with a
 * local search field, and selecting a face applies it and collapses again.
 */
export function FontList({
  value,
  custom = null,
  weight = 0,
  italic = false,
  onChange,
  disabled = false,
}: FontListProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (custom?.file) {
      void ensureCustomFont(custom.file);
    }
  }, [custom?.file]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (rootRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const isCustom = value < 0 && !!custom;

  const choices = useMemo<FontChoice[]>(() => {
    const builtIn: FontChoice[] = FONT_OPTIONS.map((option) => ({
      value: option.value,
      label: option.label,
      meta: FONT_DESCRIPTIONS[option.value] ?? "Built-in",
      family: FONT_FAMILIES[option.value] ?? FONT_FAMILIES[0],
      weight: weight > 0 ? weight : FONT_WEIGHTS[option.value] ?? 400,
      italic,
      custom: false,
    }));
    if (!custom) {
      return builtIn;
    }
    const fallback = FONT_FAMILIES[value >= 0 ? value : 0] ?? FONT_FAMILIES[0];
    return [
      {
        value: -1,
        label: custom.name,
        meta: FONT_PICKER_CUSTOM_META,
        family: `"${customFontFamily(custom.file)}", ${fallback}`,
        weight: weight > 0 ? weight : 400,
        italic,
        custom: true,
      },
      ...builtIn,
    ];
  }, [custom, italic, value, weight]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      return choices;
    }
    return choices.filter(
      (choice) =>
        choice.label.toLowerCase().includes(needle) ||
        choice.meta.toLowerCase().includes(needle),
    );
  }, [choices, query]);

  const selectedLabel = isCustom
    ? custom?.name || "Uploaded font"
    : FONT_OPTIONS.find((option) => option.value === value)?.label ?? "Font";
  const selectedFamily = isCustom
    ? `"${customFontFamily(custom?.file ?? "")}", ${FONT_FAMILIES[0]}`
    : FONT_FAMILIES[value] ?? FONT_FAMILIES[0];
  const selectedWeight = weight > 0 ? weight : FONT_WEIGHTS[value] ?? 400;

  const choose = (choice: FontChoice): void => {
    if (!choice.custom && choice.value !== value) {
      onChange(choice.value);
    }
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  return (
    <div className="font-list-field" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="font-list-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Font"
        disabled={disabled}
        onClick={() => setOpen((next) => !next)}
      >
        <span
          className="font-list-trigger-sample"
          aria-hidden="true"
          style={{
            fontFamily: selectedFamily,
            fontWeight: selectedWeight,
            fontStyle: italic ? "italic" : "normal",
          }}
        >
          Ag
        </span>
        <span className="font-list-trigger-label">{selectedLabel}</span>
        <IconChevronDown
          className={clsx("font-list-trigger-chevron", open && "is-open")}
          size={14}
        />
      </button>
      {open && (
        <div className="font-list">
          <div className="font-list-head">
            <span className="font-list-title">{FONT_PICKER_TITLE}</span>
            <span className="font-list-count">
              {filtered.length} {filtered.length === 1 ? "font" : "fonts"}
            </span>
          </div>
          <div className="font-list-search">
            <input
              className="text-input font-list-search-input"
              type="search"
              value={query}
              placeholder={FONT_PICKER_SEARCH}
              aria-label={FONT_PICKER_SEARCH}
              spellCheck={false}
              autoComplete="off"
              autoFocus
              disabled={disabled}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && filtered[0]) {
                  event.preventDefault();
                  choose(filtered[0]);
                }
              }}
            />
          </div>
          <div className="font-list-items" role="listbox" aria-label="Fonts">
            {filtered.length === 0 ? (
              <div className="font-list-empty">{FONT_PICKER_EMPTY}</div>
            ) : (
              filtered.map((choice) => {
                const selected = choice.custom ? isCustom : choice.value === value;
                return (
                  <button
                    key={choice.custom ? `custom-${custom?.file ?? "font"}` : choice.value}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    aria-label={choice.label}
                    className={clsx("font-list-option", selected && "is-selected")}
                    disabled={disabled}
                    onClick={() => choose(choice)}
                  >
                    <span
                      className="font-list-option-sample"
                      style={{
                        fontFamily: choice.family,
                        fontWeight: choice.weight,
                        fontStyle: choice.italic ? "italic" : "normal",
                      }}
                    >
                      {FONT_PICKER_SAMPLE}
                    </span>
                    <span className="font-list-option-meta">
                      <span className="font-list-option-name">
                        {choice.label}
                        {choice.custom ? ` · ${LABEL_FONT_CUSTOM}` : ""}
                      </span>
                      <span className="font-list-option-sub">· {choice.meta}</span>
                      {selected && (
                        <IconCheck className="font-list-option-check" size={13} />
                      )}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
