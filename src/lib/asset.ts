import { rgbToHex } from "./format";
import type { Rgb } from "./types";

const PAINT_ATTRS = "fill|stroke|stop-color|flood-color|lighting-color";
const PAINT_STYLE_KEYS = new Set([
  "fill",
  "stroke",
  "stop-color",
  "flood-color",
  "lighting-color",
]);
const NON_PAINT = new Set(["none", "transparent", "inherit", "initial", "unset"]);

function isRecolorablePaint(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }
  const lower = trimmed.toLowerCase();
  if (NON_PAINT.has(lower)) {
    return false;
  }
  return !lower.startsWith("url(");
}

function recolorStyle(style: string, color: string): string {
  return style
    .split(";")
    .map((decl) => {
      const colon = decl.indexOf(":");
      if (colon < 0) {
        return decl;
      }
      const name = decl.slice(0, colon);
      const value = decl.slice(colon + 1);
      return PAINT_STYLE_KEYS.has(name.trim().toLowerCase()) && isRecolorablePaint(value)
        ? `${name}:${color}`
        : decl;
    })
    .join(";");
}

function recolorAttributes(tag: string, color: string): string {
  const attrPattern = new RegExp(
    `(^|[^A-Za-z0-9_:-])(${PAINT_ATTRS}|style)(\\s*=\\s*)("([^"]*)"|'([^']*)')`,
    "gi",
  );
  return tag.replace(
    attrPattern,
    (
      _match: string,
      prefix: string,
      name: string,
      equals: string,
      quoted: string,
      doubleQuoted: string | undefined,
      singleQuoted: string | undefined,
    ) => {
      const quote = quoted[0];
      const value = doubleQuoted ?? singleQuoted ?? "";
      const replacement =
        name.toLowerCase() === "style"
          ? recolorStyle(value, color)
          : isRecolorablePaint(value)
            ? color
            : value;
      return `${prefix}${name}${equals}${quote}${replacement}${quote}`;
    },
  );
}

/** Recolours an SVG document, preserving `none` and `url(...)` paints. */
export function recolorSvg(svg: string, color: string): string {
  let out = "";
  let rootDone = false;
  let i = 0;
  while (i < svg.length) {
    if (svg[i] !== "<") {
      out += svg[i];
      i += 1;
      continue;
    }
    if (svg.startsWith("<!--", i)) {
      const end = svg.indexOf("-->", i + 4);
      const next = end < 0 ? svg.length : end + 3;
      out += svg.slice(i, next);
      i = next;
      continue;
    }
    if (svg.startsWith("<![CDATA[", i)) {
      const end = svg.indexOf("]]>", i + 9);
      const next = end < 0 ? svg.length : end + 3;
      out += svg.slice(i, next);
      i = next;
      continue;
    }
    if (svg.startsWith("<?", i)) {
      const end = svg.indexOf("?>", i + 2);
      const next = end < 0 ? svg.length : end + 2;
      out += svg.slice(i, next);
      i = next;
      continue;
    }
    let j = i + 1;
    let quote: string | null = null;
    while (j < svg.length) {
      const ch = svg[j];
      if (quote) {
        if (ch === quote) {
          quote = null;
        }
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        j += 1;
        break;
      }
      j += 1;
    }
    let tag = svg.slice(i, j);
    const isRoot = !rootDone && /^<svg(?=[\s/>]|$)/i.test(tag);
    let processed = recolorAttributes(tag, color);
    if (isRoot) {
      rootDone = true;
      if (!/(?:^|[^A-Za-z0-9_:-])fill\s*=/i.test(processed)) {
        const insertAt = processed.endsWith("/>")
          ? processed.length - 2
          : processed.length - 1;
        processed = `${processed.slice(0, insertAt)} fill="${color}"${processed.slice(insertAt)}`;
      }
    }
    out += processed;
    i = j;
  }
  return out;
}

function decodeBase64Utf8(base64: string): string {
  const binary = atob(base64.trim());
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  if (typeof TextDecoder !== "undefined") {
    return new TextDecoder().decode(bytes);
  }
  let text = "";
  for (const byte of bytes) {
    text += String.fromCharCode(byte);
  }
  return decodeURIComponent(escape(text));
}

function encodeBase64Utf8(text: string): string {
  let binary = "";
  if (typeof TextEncoder !== "undefined") {
    for (const byte of new TextEncoder().encode(text)) {
      binary += String.fromCharCode(byte);
    }
  } else {
    binary = unescape(encodeURIComponent(text));
  }
  return btoa(binary);
}

function decodeSvgDataUrl(dataUrl: string): string | null {
  const match = /^data:image\/svg\+xml([^,]*),(.*)$/s.exec(dataUrl);
  if (!match) {
    return null;
  }
  const [, params, body] = match;
  try {
    if (params.split(";").some((part) => part.trim().toLowerCase() === "base64")) {
      return decodeBase64Utf8(body);
    }
    return decodeURIComponent(body);
  } catch {
    return null;
  }
}

const tintCache = new Map<string, string>();

/**
 * Returns a copy of an SVG asset data URL recoloured with `color`.
 * Raster PNG data URLs are returned unchanged.
 */
export function tintAssetDataUrl(dataUrl: string, color: Rgb): string {
  if (!dataUrl.startsWith("data:image/svg+xml")) {
    return dataUrl;
  }
  const hex = rgbToHex(color);
  const key = `${hex}\n${dataUrl}`;
  const cached = tintCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const svg = decodeSvgDataUrl(dataUrl);
  if (svg === null) {
    return dataUrl;
  }
  const tinted = `data:image/svg+xml;base64,${encodeBase64Utf8(recolorSvg(svg, hex))}`;
  if (tintCache.size >= 128) {
    tintCache.clear();
  }
  tintCache.set(key, tinted);
  return tinted;
}
