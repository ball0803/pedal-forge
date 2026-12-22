/** Top-face placement point in millimetres. */
export interface StagePoint {
  x: number;
  z: number;
}

export type StagePointResolver = (clientX: number, clientY: number) => StagePoint | null;

let activeResolver: StagePointResolver | null = null;

/**
 * Registers how the active stage maps a screen pointer position onto the
 * enclosure top face. Returns a cleanup that only clears its own resolver, so
 * switching between Fast · Edit and the 3D preview cannot drop the new one.
 */
export function registerStagePointResolver(resolver: StagePointResolver): () => void {
  activeResolver = resolver;
  return () => {
    if (activeResolver === resolver) {
      activeResolver = null;
    }
  };
}

/** Maps a screen pointer position to the top face, or null when unavailable. */
export function resolveStagePoint(clientX: number, clientY: number): StagePoint | null {
  return activeResolver ? activeResolver(clientX, clientY) : null;
}
