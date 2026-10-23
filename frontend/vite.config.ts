import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "url";
import { resolve, dirname } from "path";
import { spawn, execFile } from "node:child_process";
import fs from "node:fs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, ".");
const srcDir = resolve(__dirname, "src");
/** The Python detector project lives one level above the frontend. */
const projectRoot = resolve(__dirname, "..");
const pythonBin = resolve(projectRoot, ".venv/bin/python");
const logDir = resolve(projectRoot, ".freebuff/logs");

const PROJECT_ROOT_FILES = new Set([
  "package.json",
  "tsconfig.json",
  "tsconfig.node.json",
  "components.json",
  "vite.config.ts",
  "index.html",
]);

const noHmr = process.env.VITE_NO_HMR === "1";

/* ────────────────────────────────────────────────────────────────────────
   Backend control (dev only).

   The browser cannot spawn processes, so the dev server exposes a local
   POST /api/start that launches the detector stack on this machine:
     - phase4_api.py     → FastAPI on 127.0.0.1:8000
     - phase2_detector.py→ webcam detector (logs an error if macOS camera
                           permission is not granted — see its log file)
   Everything is bound to localhost. Do not run `vite --host` with this
   enabled, and don't rely on it in production.
   ──────────────────────────────────────────────────────────────────────── */

const API_HEALTH_URL = "http://127.0.0.1:8000/health";

async function apiAlive(timeoutMs = 1200): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(API_HEALTH_URL, { signal: ctrl.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function pidsMatching(pattern: string, timeoutMs = 2000): Promise<string[]> {
  return new Promise((resolveDone) => {
    execFile("pgrep", ["-f", pattern], { timeout: timeoutMs }, (err, stdout) => {
      resolveDone(err ? [] : stdout.trim().split("\n").filter(Boolean));
    });
  });
}

function processComm(pid: string, timeoutMs = 2000): Promise<string> {
  return new Promise((resolveDone) => {
    execFile("ps", ["-p", pid, "-o", "comm="], { timeout: timeoutMs }, (err, stdout) => {
      resolveDone(err ? "" : stdout.trim());
    });
  });
}

/** Is the detector really running? pgrep alone self-matches command lines that
 *  merely contain the script name (shell wrappers, editors), so every match is
 *  verified against its actual executable. */
async function detectorRunning(timeoutMs = 2000): Promise<boolean> {
  const pids = await pidsMatching("phase2_detector.py", timeoutMs);
  for (const pid of pids) {
    const comm = await processComm(pid, timeoutMs);
    if (/python/i.test(comm)) return true;
  }
  return false;
}

function spawnScript(script: string): boolean {
  const scriptPath = resolve(projectRoot, script);
  if (!fs.existsSync(scriptPath) || !fs.existsSync(pythonBin)) return false;
  try {
    fs.mkdirSync(logDir, { recursive: true });
    const logName = script.replace(/\.py$/, "").replace(/[^a-z0-9_-]/gi, "");
    const out = fs.openSync(resolve(logDir, `${logName}.log`), "a");
    const child = spawn(pythonBin, [scriptPath], {
      cwd: projectRoot,
      detached: true,
      stdio: ["ignore", out, out],
    });
    child.unref();
    return child.pid != null;
  } catch {
    return false;
  }
}

function waitForApi(seconds = 6): Promise<boolean> {
  return new Promise((resolveDone) => {
    const deadline = Date.now() + seconds * 1000;
    const tick = async () => {
      if (await apiAlive(800)) return resolveDone(true);
      if (Date.now() > deadline) return resolveDone(false);
      setTimeout(tick, 500);
    };
    tick();
  });
}

function backendControlPlugin() {
  return {
    name: "ambient-backend-control",
    configureServer(server: {
      middlewares: {
        use: (
          path: string,
          cb: (req: { method?: string; on: (ev: string, cb: () => void) => void }, res: {
            statusCode: number;
            setHeader: (k: string, v: string) => void;
            end: (body?: string) => void;
          }, next: () => void) => void,
        ) => void;
      },
    }) {
      server.middlewares.use("/api/start", (req, res, next) => {
        if (req.method !== "POST") return next();

        void (async () => {
          const started: string[] = [];
          const already: string[] = [];
          const failed: string[] = [];

          if (await apiAlive()) {
            already.push("phase4_api.py");
          } else if (spawnScript("phase4_api.py")) {
            started.push("phase4_api.py");
            const up = await waitForApi();
            if (!up) failed.push("phase4_api.py (did not answer /health)");
          } else {
            failed.push("phase4_api.py (could not spawn)");
          }

          const detUp = await detectorRunning();
          if (detUp) {
            already.push("phase2_detector.py");
          } else if (spawnScript("phase2_detector.py")) {
            started.push("phase2_detector.py");
          } else {
            failed.push("phase2_detector.py (could not spawn)");
          }

          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-store");
          res.end(JSON.stringify({
            started,
            already_running: already,
            failed,
            note: "If the detector log shows black frames, grant the terminal camera access in macOS privacy settings.",
          }));
        })();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), backendControlPlugin(), {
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
  }],
  resolve: {
    alias: { "@": resolve(__dirname, "./src") },
  },
  server: {
    fs: { allow: [root] },
    hmr: noHmr ? false : undefined,
  },
});
