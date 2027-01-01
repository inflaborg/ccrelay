import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

// Same values as packages/core/src/server/internalUiHeaders.ts (dev-proxy only).
const CCRELAY_UI_HEADER_NAME = "X-CCRelay-Internal-UI";
const CCRELAY_UI_HEADER_VALUE = "ccrelay-internal-1";

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    {
      name: "ccrelay-vscode-desktop-boundary",
      apply: (_, env) => env.command === "build" && env.mode === "vscode",
      generateBundle(_, bundle) {
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== "chunk") continue;
          if (
            Object.keys(chunk.modules).some(
              id => id.includes("/features/muse/") && chunk.modules[id].renderedLength > 0
            ) ||
            chunk.code.includes("/muse/events")
          ) {
            this.error(`Desktop-only Muse code in VS Code webview: ${chunk.fileName}`);
          }
        }
      },
    },
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@ccrelay/shared": path.resolve(__dirname, "../packages/core/src/shared"),
      "@ccrelay/model-meta": path.resolve(
        __dirname,
        "../packages/core/src/converter/model-meta/browser.ts"
      ),
    },
  },
  base: "/ccrelay/",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        entryFileNames: "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash].[ext]",
      },
    },
  },
  server: {
    proxy: {
      "/ccrelay/api": {
        target: "http://127.0.0.1:7575",
        changeOrigin: true,
        rewrite: p => p.replace(/^\/ccrelay\/api/, "/ccrelay/api"),
        configure: proxy => {
          proxy.on("proxyReq", proxyReq => {
            proxyReq.setHeader(CCRELAY_UI_HEADER_NAME, CCRELAY_UI_HEADER_VALUE);
            const token = process.env.CCRELAY_DEV_API_BEARER;
            if (token?.trim()) {
              proxyReq.setHeader("Authorization", `Bearer ${token.trim()}`);
            }
          });
        },
      },
      // Chat tab calls the LLM proxy directly (same as clients).
      "/openai": {
        target: "http://127.0.0.1:7575",
        changeOrigin: true,
      },
      "/anthropic": {
        target: "http://127.0.0.1:7575",
        changeOrigin: true,
      },
    },
  },
});
