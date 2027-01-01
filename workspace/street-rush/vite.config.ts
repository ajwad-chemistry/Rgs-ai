import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig({
  // build stamp lets the app detect a stale cached index.html and self-refresh once
  define: { __SR_BUILD__: JSON.stringify(`b${Date.now().toString(36)}`) },
  plugins: [
    react(),
    tailwindcss(),
    // single-file output only for the offline play.html deliverable (SR_SINGLE=1);
    // normal builds stay code-split so the heavy glTF loader loads on demand
    ...(process.env.SR_SINGLE ? [viteSingleFile()] : []),
  ],
  server: {
    // allow the sandbox preview host (subdomains of e2b.app) and any other dev host
    allowedHosts: true,
    host: "0.0.0.0",
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
