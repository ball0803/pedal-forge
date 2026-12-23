import { Channel, invoke } from "@tauri-apps/api/core";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import type {
  Action,
  BakeEvent,
  Bootstrap,
  EnclosureArt,
  FontInfo,
  Preflight,
  PreviewFrame,
  PreviewMeta,
  Project,
  RenderRequest,
  Selection,
  Settings,
  SymbolInfo,
} from "./types";

/**
 * The single boundary between the interface and the Rust core.
 *
 * In the desktop application every call is a Tauri command. In the browser
 * preview (served by `scripts/browser.sh` next to the Rust dev bridge) the
 * same calls travel to `/api/*`, which Vite proxies to the bridge. The bridge
 * runs the exact same core functions, so the layout and preview behave the
 * same; only the desktop-only features (Cycles export, settings, file
 * dialogs) are missing there and report that plainly.
 */
export const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function bridgeJson<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    let message = `The development bridge answered ${response.status}`;
    try {
      const data = (await response.json()) as { error?: string };
      if (data.error) {
        message = data.error;
      }
    } catch {
      // The body was not JSON; keep the status message.
    }
    throw new Error(message);
  }
  if (response.status === 204) {
    return null as T;
  }
  return (await response.json()) as T;
}

async function bridgeBytes(path: string, body: unknown): Promise<ArrayBuffer> {
  const response = await fetch(`/api${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`The development bridge answered ${response.status}`);
  }
  return response.arrayBuffer();
}

/** Splits the binary preview payload: u32 LE meta length, JSON meta, RGBA. */
export function parsePreviewBuffer(buffer: ArrayBuffer): PreviewFrame {
  if (buffer.byteLength < 4) {
    throw new Error("The preview response was empty");
  }
  const view = new DataView(buffer);
  const metaLength = view.getUint32(0, true);
  if (4 + metaLength > buffer.byteLength) {
    throw new Error("The preview response was truncated");
  }
  const metaBytes = new Uint8Array(buffer, 4, metaLength);
  const meta = JSON.parse(new TextDecoder().decode(metaBytes)) as PreviewMeta;
  const offset = 4 + metaLength;
  const expected = meta.width * meta.height * 4;
  if (buffer.byteLength - offset < expected) {
    throw new Error("The preview pixels were truncated");
  }
  const pixels = new Uint8ClampedArray(buffer, offset, expected);
  return { meta, pixels };
}

export const ipc = {
  /** Loads the initial project, presets, settings and Blender discovery. */
  async bootstrap(): Promise<Bootstrap> {
    if (isTauri) {
      return invoke<Bootstrap>("bootstrap");
    }
    return bridgeJson<Bootstrap>("/bootstrap");
  },

  /** Applies one domain action in the Rust core and returns the new project. */
  async applyAction(project: Project, action: Action): Promise<Project> {
    if (isTauri) {
      return invoke<Project>("apply_action", { project, action });
    }
    return bridgeJson<Project>("/apply_action", { project, action });
  },

  /** Finds the part under a top-view point, in normalized preview coordinates. */
  async pick(project: Project, u: number, v: number): Promise<Selection | null> {
    if (isTauri) {
      return invoke<Selection | null>("pick", { project, u, v });
    }
    return bridgeJson<Selection | null>("/pick", { project, u, v });
  },

  /** Renders the fast CPU preview and returns its metadata and raw pixels. */
  async renderPreview(request: RenderRequest): Promise<PreviewFrame> {
    const buffer = isTauri
      ? await invoke<ArrayBuffer>("render_preview", { request })
      : await bridgeBytes("/render", request);
    return parsePreviewBuffer(buffer);
  },

  /** Runs the Blender Cycles bake on a project snapshot, streaming progress. */
  async startBake(
    project: Project,
    onEvent: (event: BakeEvent) => void,
  ): Promise<void> {
    if (!isTauri) {
      throw new Error("Path-traced export runs in the desktop application.");
    }
    const channel = new Channel<BakeEvent>();
    channel.onmessage = onEvent;
    await invoke("start_bake", { project, onEvent: channel });
  },

  async cancelBake(): Promise<void> {
    if (!isTauri) {
      return;
    }
    await invoke("cancel_bake");
  },

  /** Refreshes Blender discovery and the export folder before a bake. */
  async preflight(): Promise<Preflight> {
    if (isTauri) {
      return invoke<Preflight>("preflight");
    }
    return bridgeJson<Preflight>("/preflight");
  },

  /** Persists settings and returns the refreshed bootstrap payload. */
  async saveSettings(settings: Settings): Promise<Bootstrap> {
    if (isTauri) {
      return invoke<Bootstrap>("save_settings", { settings });
    }
    return bridgeJson<Bootstrap>("/save_settings", { settings });
  },

  /** Lets the user pick the folder that receives export bundles. */
  async chooseExportFolder(defaultPath?: string): Promise<string | null> {
    if (!isTauri) {
      return null;
    }
    const selected = await openDialog({
      title: "Choose export folder",
      directory: true,
      multiple: false,
      defaultPath,
    });
    return typeof selected === "string" ? selected : null;
  },

  /** Built-in symbol library for the Asset picker. */
  async symbols(): Promise<SymbolInfo[]> {
    if (isTauri) {
      return invoke<SymbolInfo[]>("symbol_library");
    }
    return bridgeJson<SymbolInfo[]>("/symbols");
  },

  /**
   * Lets the user choose an SVG or PNG for an Asset part. Returns an absolute
   * path the core can read (desktop) or a temp path uploaded to the dev bridge.
   */
  async pickAssetPath(): Promise<string | null> {
    if (isTauri) {
      const selected = await openDialog({
        title: "Import symbol or icon",
        multiple: false,
        filters: [{ name: "SVG or PNG image", extensions: ["svg", "png"] }],
      });
      if (!selected || Array.isArray(selected)) {
        return null;
      }
      return selected;
    }
    return new Promise((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".svg,.png,image/svg+xml,image/png";
      input.style.display = "none";
      input.onchange = () => {
        const file = input.files?.[0];
        input.remove();
        if (!file) {
          resolve(null);
          return;
        }
        file
          .arrayBuffer()
          .then(async (buffer) => {
            const response = await fetch(
              `/api/asset/upload?name=${encodeURIComponent(file.name)}`,
              { method: "POST", headers: { "content-type": "application/octet-stream" }, body: buffer },
            );
            if (!response.ok) {
              let message = `Asset upload failed (${response.status})`;
              try {
                const data = (await response.json()) as { error?: string };
                if (data.error) message = data.error;
              } catch {
                // keep default message
              }
              throw new Error(message);
            }
            const data = (await response.json()) as { path: string };
            resolve(data.path);
          })
          .catch(reject);
      };
      document.body.appendChild(input);
      input.click();
    });
  },

  /**
   * Lets the user pick a PNG and imports it into the core's managed artwork
   * folder. Returns null when the picker is cancelled.
   */
  async importArtwork(): Promise<EnclosureArt | null> {
    if (isTauri) {
      const selected = await openDialog({
        title: "Import enclosure artwork",
        multiple: false,
        filters: [{ name: "PNG image", extensions: ["png"] }],
      });
      if (!selected || Array.isArray(selected)) {
        return null;
      }
      return invoke<EnclosureArt>("import_artwork", { path: selected });
    }
    return new Promise((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/png,.png";
      input.style.display = "none";
      input.onchange = () => {
        const file = input.files?.[0];
        input.remove();
        if (!file) {
          resolve(null);
          return;
        }
        file
          .arrayBuffer()
          .then(async (buffer) => {
            const response = await fetch(
              `/api/artwork/import?name=${encodeURIComponent(file.name)}`,
              {
                method: "POST",
                headers: { "content-type": "image/png" },
                body: buffer,
              },
            );
            if (!response.ok) {
              let message = `Artwork import failed (${response.status})`;
              try {
                const data = (await response.json()) as { error?: string };
                if (data.error) {
                  message = data.error;
                }
              } catch {
                // Keep the status message when the body was not JSON.
              }
              throw new Error(message);
            }
            resolve((await response.json()) as EnclosureArt);
          })
          .catch(reject);
      };
      document.body.appendChild(input);
      input.click();
    });
  },

  /**
   * Resolves an `<img src>` for a managed artwork file: a data URL on desktop
   * (the core reads the managed folder) or a dev-bridge URL in the browser.
   */
  async artworkSrc(file: string): Promise<string> {
    if (isTauri) {
      return invoke<string>("artwork_data_url", { file });
    }
    return `/api/artwork?file=${encodeURIComponent(file)}`;
  },

  /**
   * Exports the enclosure's unfolded box net as a dot-grid PNG base image that
   * artists can paint over. Returns the saved path/name, or null if cancelled.
   */
  async exportWrapTemplate(project: Project): Promise<string | null> {
    const { w, d, h, preset } = project.enclosure;
    const stem = `wrap-base-${slugify(preset)}-${Math.round(w)}x${Math.round(d)}x${Math.round(h)}`;
    const suggested = `${stem}.png`;
    if (isTauri) {
      const path = await saveDialog({
        title: "Export wrap base image",
        defaultPath: suggested,
        filters: [{ name: "PNG image", extensions: ["png"] }],
      });
      if (!path) {
        return null;
      }
      await invoke("write_wrap_template", { path, w, d, h });
      return path;
    }
    const response = await fetch(`/api/wrap-template?w=${w}&d=${d}&h=${h}`);
    if (!response.ok) {
      let message = `Wrap base export failed (${response.status})`;
      try {
        const data = (await response.json()) as { error?: string };
        if (data.error) {
          message = data.error;
        }
      } catch {
        // Keep the status message when the body was not JSON.
      }
      throw new Error(message);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = suggested;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return suggested;
  },

  /**
   * Lets the user choose a font file and imports it into the core's managed
   * fonts folder. Returns null when the picker is cancelled.
   */
  async importFont(): Promise<FontInfo | null> {
    if (isTauri) {
      const selected = await openDialog({
        title: "Import font",
        multiple: false,
        filters: [{ name: "Font files", extensions: ["ttf", "otf", "woff", "woff2"] }],
      });
      if (!selected || Array.isArray(selected)) {
        return null;
      }
      return invoke<FontInfo>("import_font", { path: selected });
    }
    return new Promise((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2";
      input.style.display = "none";
      input.onchange = () => {
        const file = input.files?.[0];
        input.remove();
        if (!file) {
          resolve(null);
          return;
        }
        file
          .arrayBuffer()
          .then(async (buffer) => {
            const response = await fetch(
              `/api/font/import?name=${encodeURIComponent(file.name)}`,
              {
                method: "POST",
                headers: { "content-type": "application/octet-stream" },
                body: buffer,
              },
            );
            if (!response.ok) {
              let message = `Font import failed (${response.status})`;
              try {
                const data = (await response.json()) as { error?: string };
                if (data.error) {
                  message = data.error;
                }
              } catch {
                // Keep the status message when the body was not JSON.
              }
              throw new Error(message);
            }
            resolve((await response.json()) as FontInfo);
          })
          .catch(reject);
      };
      document.body.appendChild(input);
      input.click();
    });
  },

  /**
   * Resolves a URL for a managed custom font file: a data URL on desktop or a
   * dev-bridge URL in the browser.
   */
  async fontSrc(file: string): Promise<string> {
    if (isTauri) {
      return invoke<string>("font_data_url", { file });
    }
    return `/api/font?file=${encodeURIComponent(file)}`;
  },

  async openFolder(path: string): Promise<void> {
    if (!isTauri) {
      return;
    }
    await invoke("open_folder", { path });
  },

  async openFile(path: string): Promise<void> {
    if (!isTauri) {
      return;
    }
    await invoke("open_file", { path });
  },

  /**
   * Writes the project to `existingPath` when given, otherwise asks for a
   * destination. Returns the written path, or null if the user cancelled.
   */
  async saveProject(project: Project, existingPath?: string | null): Promise<string | null> {
    const suggested = `${slugify(project.name)}.pedalforge.json`;
    if (isTauri) {
      const path =
        existingPath ??
        (await saveDialog({
          title: "Save Pedal Forge project",
          defaultPath: suggested,
          filters: [{ name: "Pedal Forge project", extensions: ["json"] }],
        }));
      if (!path) {
        return null;
      }
      await invoke("write_project", { path, project });
      return path;
    }
    const blob = new Blob([JSON.stringify(project, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = suggested;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return suggested;
  },

  /**
   * Reads a project file through the core. When `path` is omitted the user is
   * asked to choose one. Returns null if the user cancelled.
   */
  async openProject(path?: string): Promise<{ project: Project; path: string } | null> {
    if (isTauri) {
      const selected =
        path ??
        (await openDialog({
          title: "Open Pedal Forge project",
          multiple: false,
          filters: [{ name: "Pedal Forge project", extensions: ["json"] }],
        }));
      if (!selected || Array.isArray(selected)) {
        return null;
      }
      const project = await invoke<Project>("read_project", { path: selected });
      return { project, path: selected };
    }
    if (path) {
      throw new Error("Recent projects are only available in the desktop application.");
    }
    return new Promise((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".json,application/json";
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) {
          resolve(null);
          return;
        }
        file
          .text()
          .then((text) => {
            const parsed: unknown = JSON.parse(text);
            if (!isProject(parsed)) {
              throw new Error("That file is not a Pedal Forge project.");
            }
            resolve({ project: parsed, path: file.name });
          })
          .catch(reject);
      };
      input.click();
    });
  },
};

/** The file-name stem used for projects and exports. */
export function slugify(name: string): string {
  const out = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return out || "pedal";
}

/** A light structural check for project files opened in the browser preview. */
export function isProject(value: unknown): value is Project {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<Project>;
  if (typeof candidate.name !== "string") {
    return false;
  }
  if (!Array.isArray(candidate.parts) || !Array.isArray(candidate.labels)) {
    return false;
  }
  if (typeof candidate.enclosure !== "object" || candidate.enclosure === null) {
    return false;
  }
  return true;
}
