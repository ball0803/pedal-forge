import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

// The Tauri command sets TAURI_DEV_HOST when developing on a device.
const host = process.env.TAURI_DEV_HOST;
// The browser preview talks to the Rust dev bridge through this Vite proxy,
// so the page never makes a cross-origin request.
const bridgePort = process.env.BRIDGE_PORT ?? "1433";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  clearScreen: false,
  server: {
    port: 1430,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1431 } : undefined,
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${bridgePort}`,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: {
    target: process.env.TAURI_ENV_PLATFORM == "windows" ? "chrome105" : "safari13",
    minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (id.includes("react") || id.includes("scheduler")) {
              return "react";
            }
            if (id.includes("@tauri-apps")) {
              return "tauri";
            }
            return "vendor";
          }
          if (id.includes("/src/lib/hardwareArt")) {
            return "hardware-art";
          }
        },
      },
    },
  },
});
