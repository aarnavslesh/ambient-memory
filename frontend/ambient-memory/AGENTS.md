# AGENTS.md — Ambient Memory

**Remember where everything is.** A local, single-user web app that makes a room detector's logs
findable: live telemetry, a movement diary, a browsable catalog, and named zones. This repo is a
**pure frontend** — data comes from a separate FastAPI backend at `http://127.0.0.1:8000`.

## Commands

- Install: `npm install` (this environment has **no Bun** — always use npm)
- Dev server: `npm run dev` → http://localhost:5173
- Typecheck: `npx tsc -b --noEmit`
- Lint: `npm run lint`

## Architecture (30 seconds)

- `src/ambient/types.ts` — `Backend` interface + API types. **Everything hangs off this interface.**
- `src/ambient/api.ts` — real HTTP client for the FastAPI backend; normalizers defend against odd payloads.
- `src/ambient/simulator.ts` — in-browser simulated backend implementing the **same** `Backend` interface.
- `src/ambient/use-backend.tsx` — provider: probes `GET /health`, picks live ⇄ sim, re-probes every 8 s.
- `src/hooks/use-poll.ts` — interval polling that pauses when the tab is hidden.
- `src/pages/*` — Dashboard (`/`), Catalog (`/catalog`), Diary (`/appearances`), Zones (`/zones`).
- Routes live in `src/main.tsx` (react-router v7); shell in `src/components/AppShell.tsx`.

Pages never know which backend they're using — they just call `useBackend()` + `usePoll`. Keep it that way.

## Hard rules

1. **Never modify** `phase4_api.py`, `phase3_database.py`, or `memory.db` — they belong to the Python
   detector project and are not in this repo.
2. **Zones are the only write path** (`POST`/`DELETE /zones`). Do not add other writes.
3. **Keep the `Backend` interface in sync** — anything you change in `api.ts` must be mirrored in
   `simulator.ts`, or the fallback breaks.
4. **Preserve the live ⇄ sim fallback** in `use-backend.tsx`. A blank screen when the backend is off
   is a bug; the app must always render, demo mode included.
5. **Do not reintroduce auth or the template's convex scaffold** (`src/convex/*`, `use-auth.ts`,
   `RequireAuth.tsx`, `pages/Auth.tsx` are vestigial and excluded from the TS build). This app is
   deliberately local, single-user, auth-free.
6. **Design language is dark neobrutalism minimalism**: square corners (radius 0), 2 px pure-black
   borders, hard offset shadows, flat color blocks (signal orange primary, acid lime accent), Space
   Grotesk display, mono timestamps, restrained color. Tokens live in `src/index.css` (Tailwind v4
   `@theme`). Don't drift toward generic gradient/grey UI.
7. **Typecheck before finishing:** `npx tsc -b --noEmit` must pass clean.

## Verify without the backend

The simulator makes every view testable with no Python running: the status pill will read **DEMO**
and a banner explains it. When the user's real detector is up, the pill flips to **LIVE** — both
modes must look identical in behavior.

## Useful payload shapes

```jsonc
// GET /stats
{ "total_detections": 536, "unique_objects": 13, "most_frequent": "person",
  "most_frequent_count": 293, "first_detection": "2026-08-10 03:46:07", "last_detection": "2026-08-10 03:49:05" }

// GET /appearances (zones added by the API)
{ "label": "person", "first_seen": "2026-08-10 03:49:00", "last_seen": "2026-08-10 03:49:03",
  "left_at": "2026-08-10 03:49:03", "zone_first": "middle-center", "zone_last": "middle-right",
  "times_seen": 15, "avg_conf": 0.87 }

// GET /zones
{ "name": "my desk", "x": 120, "y": 200, "w": 300, "h": 240 }   // 640×480 camera space
```

See `src/ambient/types.ts` and `README.md` for the full contract.
