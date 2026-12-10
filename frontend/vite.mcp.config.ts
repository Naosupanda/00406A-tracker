import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  define: {
    "import.meta.env.VITE_MCP_APP": JSON.stringify("true"),
  },
  build: {
    outDir: "dist-mcp",
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(__dirname, "index.mcp.html"),
    },
  },
});
