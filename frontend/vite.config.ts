import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "url";
import { resolve, dirname } from "path";
import fs from "node:fs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, ".");
const srcDir = resolve(__dirname, "src");

const PROJECT_ROOT_FILES = new Set([
  "package.json",
  "tsconfig.json",
  "tsconfig.node.json",
  "components.json",
  "vite.config.ts",
  "index.html",
]);

const noHmr = process.env.VITE_NO_HMR === "1";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "ambient-serve-src",
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          // Serve raw source for inspection ONLY when the caller asks for it
          // with ?raw, so the module transform pipeline (React Refresh, HMR, proper
          // JS MIME types) stays intact for the running app.
          const urlObj = new URL(req.url ?? "/", "http://localhost");
          const params = new URLSearchParams(urlObj.search);
          const raw = params.has("raw");
          const urlPath = urlObj.pathname;
          const rootFile = PROJECT_ROOT_FILES.has(urlPath.slice(1));
          let filePath: string | null = null;

          if (urlPath.startsWith("/src/") && raw) {
            filePath = resolve(srcDir, urlPath.slice("/src/".length));
          } else if (rootFile && raw) {
            filePath = resolve(root, urlPath.slice(1));
          }

          if (!filePath) return next();
          if (!filePath.startsWith(srcDir) && !filePath.startsWith(root)) {
            return next();
          }

          try {
            const stats = await fs.promises.stat(filePath);
            if (!stats.isFile()) return next();

            const content = await fs.promises.readFile(filePath, "utf-8");
            const ext = filePath.slice(filePath.lastIndexOf("."));
            const ct: Record<string, string> = {
              ".tsx": "text/plain; charset=utf-8",
              ".ts": "text/plain; charset=utf-8",
              ".css": "text/plain; charset=utf-8",
              ".json": "application/json; charset=utf-8",
              ".html": "text/html; charset=utf-8",
              ".svg": "image/svg+xml",
              ".js": "text/plain; charset=utf-8",
              ".mjs": "text/plain; charset=utf-8",
            };
            res.statusCode = 200;
            res.setHeader("Content-Type", ct[ext] ?? "application/octet-stream");
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
            res.end(content);
          } catch {
            next();
          }
        });
      },
    },
  ],
  resolve: {
    alias: { "@": resolve(__dirname, "./src") },
  },
  server: {
    fs: { allow: [root] },
    hmr: noHmr ? false : undefined,
  },
});
