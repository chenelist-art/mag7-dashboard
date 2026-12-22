import { defineConfig } from "vitest/config";

// GitHub Pages serves this project from /mag7-dashboard/, so every asset URL needs that prefix.
export default defineConfig({
  base: "/mag7-dashboard/",
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 800, // three.js alone is large; it only loads when the Options tab opens
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes("node_modules/three")) return "three";
          if (id.includes("node_modules/chart.js") || id.includes("node_modules/@kurkle")) return "chart";
          return undefined;
        },
      },
    },
  },
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
});
