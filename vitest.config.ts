import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

/**
 * The test runner.
 *
 * The application config in `vite.config.ts` is deliberately not imported:
 * it carries the Tauri build target, the dev server port and the bridge
 * proxy, none of which a test run wants. The plugin and the `@` alias are
 * mirrored so a test sees the same module graph the application does.
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    globals: false,
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    setupFiles: ["src/test/setup.ts"],
    passWithNoTests: true,
  },
});
