import { afterEach, vi } from "vitest";

/** Minimal browser APIs that jsdom does not provide. */

class ResizeObserverStub implements ResizeObserver {
  observe(): void {
    // No layout in jsdom.
  }

  unobserve(): void {
    // No layout in jsdom.
  }

  disconnect(): void {
    // No layout in jsdom.
  }
}

if (typeof globalThis.ResizeObserver === "undefined") {
  Object.defineProperty(globalThis, "ResizeObserver", {
    writable: true,
    configurable: true,
    value: ResizeObserverStub,
  });
}

if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
}

if (typeof URL.createObjectURL !== "function") {
  URL.createObjectURL = () => "blob:test";
  URL.revokeObjectURL = () => undefined;
}

afterEach(() => {
  vi.clearAllMocks();
});
