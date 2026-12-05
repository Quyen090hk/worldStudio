import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    watch: {
      // Generated reports must not trigger HMR or reload an open draft.
      ignored: ["**/playwright-report/**", "**/test-results/**", "**/blob-report/**"],
    },
  },
  build: {
    manifest: true,
    // These small, scoped styles share tokens; one stylesheet compresses better
    // and avoids another CSS request when opening the writing assistant.
    cssCodeSplit: false,
    chunkSizeWarningLimit: 550,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              // Every domain store is hydrated at startup. Keep their shared
              // runtime together instead of emitting many tiny initial chunks.
              name: "workspace-stores",
              test: /src[\\/]features[\\/].*[\\/]stores[\\/]/,
              priority: 4,
            },
            {
              name: "tiptap-core",
              test: /node_modules[\\/]@tiptap[\\/](?:core|pm|starter-kit|extension-(?:blockquote|bold|bullet-list|code|code-block|document|dropcursor|gapcursor|hard-break|heading|horizontal-rule|italic|link|list|list-item|ordered-list|paragraph|strike|table|text|trailing-node|underline))[\\/]/,
              priority: 3,
            },
            {
              name: "cytoscape",
              test: /node_modules[\\/]cytoscape[\\/]/,
              priority: 2,
            },
            {
              name: "graph-layout",
              test: /node_modules[\\/](?:cytoscape-fcose|cose-base|layout-base)[\\/]/,
              priority: 1,
            },
          ],
        },
      },
    },
  },
});
