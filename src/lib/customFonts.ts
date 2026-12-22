import { ipc } from "./ipc";

const loaded = new Set<string>();
const loading = new Map<string, Promise<void>>();

/** Deterministic CSS font-family name for a managed custom font file. */
export function customFontFamily(file: string): string {
  return "pf-font-" + file.replace(/[^a-zA-Z0-9_-]/g, "-");
}

/**
 * Loads a managed custom font through the FontFace API so label overlays can
 * reference its family name. Failures are swallowed so the built-in fallback
 * font remains in use; a later call may retry.
 */
export function ensureCustomFont(file: string): Promise<void> {
  if (loaded.has(file)) {
    return Promise.resolve();
  }
  const existing = loading.get(file);
  if (existing) {
    return existing;
  }
  if (
    typeof FontFace === "undefined" ||
    typeof document === "undefined" ||
    !("fonts" in document)
  ) {
    loaded.add(file);
    return Promise.resolve();
  }
  const task = (async () => {
    try {
      const src = await ipc.fontSrc(file);
      const face = new FontFace(customFontFamily(file), `url("${src}")`);
      const loadedFace = await face.load();
      document.fonts.add(loadedFace);
      loaded.add(file);
    } catch {
      // Keep the fallback font; allow a later retry.
    } finally {
      loading.delete(file);
    }
  })();
  loading.set(file, task);
  return task;
}
