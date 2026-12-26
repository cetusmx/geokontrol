# AGENTS.md

## Current state

- This is a working pnpm monorepo, not a greenfield workspace. `pnpm-workspace.yaml` covers `apps/*` and `packages/*`: `apps/api` (Fastify + PostgreSQL), `apps/web` (React + Vite), `apps/worker` (telemetry sweep, partitions and hourly jobs, same image as the API), `apps/mobile` (React Native + Expo for Android, offline queue and delivery signatures), `packages/core` (Zod schemas, error codes), `packages/telemetry` (normalizer, geofences, alerts, closing and verdict), `packages/fuel` (fuel attribution and reference calculations) and `packages/analysis` (planned-vs-actual trip summary). It is a git repository on `main`.
- PostgreSQL 18, OSRM, a Caddy proxy and Traccar live in `infra/docker-compose.yml`; migrations are dbmate-style files in `infra/migrations/` (39 so far, up to `202612260006`). Never edit an applied migration: add a new one. The application timezone is `America/Mexico_City`.
- The only original project inputs are `logistica.pdf` and `Documento de Lineamientos Arquitectónicos.docx` (identical copies of the same Spanish brief). The source brief is in Spanish; write artifacts and code comments in the user's language.

## Working in this repo

- Commands, from the repo root: `pnpm install`; `pnpm -r typecheck`; `pnpm build`; `pnpm test`; `pnpm --filter @geokontrol/<pkg> test`; `pnpm --filter @geokontrol/api dev`; `pnpm --filter @geokontrol/web dev`; `pnpm seed:admin`. There is no lint script wired yet.
- Tests are Vitest everywhere. The API integration suite only runs with `TEST_DATABASE_URL`; without it those cases skip. Compose does **not** publish PostgreSQL to the host, so run a throwaway database instead: `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine`, then `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable`. The suite applies every migration down and up, so it resets that database.
- `pnpm --filter @geokontrol/api test` compiles `core` and `telemetry` first through its `pretest`; if you run a package's suite directly after changing a shared schema, build `core` first or the API will use a stale `dist`.
- The E02-S5 and E05 midnight API tests were made clock-independent on 2026-12-16; the full API suite should pass at any local time.
- Planning artifacts, tickets and retrospectives live in `_bmad-output/`; accepted decision records live in `docs/decisions/`. Keep new planning files there, not at the repo root.

## BMAD setup

- BMad is set up: `_bmad/config.toml` holds the project settings (`project_name = Geokontrol`, `output_folder = _bmad-output`, `repo_topology = monorepo`, `design_system` empty). Planning artifacts go to `_bmad-output/`; keep them there, not at the repo root.
- BMad is exposed as skills, not slash commands. Invoke it with `@bmad` or natural language; `/bmad` only works if a command wrapper is added under `.opencode/commands/`.
- BMad skills are vendored in `.agents/skills/` and pinned by `skills-lock.json` (source: `bmad-code-org/BMAD-METHOD`). Do not hand-edit either; the `bmad` skill manages installs/updates via `npx skills`. BMAD scripts require `uv`.
- Route work to the specialist skills instead of improvising: `bmad-agent-pm` (product discovery/PRD), `bmad-agent-analyst` (pre-PRD brief), `bmad-agent-architect` (architecture), `bmad-agent-po` (epics/stories/tickets), `bmad-build` (implementation), `bmad-review` / `bmad-code-review` (review).

## Architecture facts from the brief

- Domain: end-to-end traceability of deliveries and vehicles within ~100 km of a distribution center, including satellite towns and mixed urban/regional routes.
- Stack: React web (sales, dispatch, live monitoring), React Native driver app, Node.js REST + real-time backend, self-hosted OSRM in Docker on an Ubuntu VPS, Google Maps Platform for map/pin capture, relational DB plus GPS telemetry storage.
- The brief does not choose a relational DB engine, auth model, or repo layout; treat those as open architecture decisions, not settled defaults.
- Non-obvious constraints:
  - OSRM is internal and stateless; only the Node.js API may call it, never web/mobile clients.
  - Capture and persist verified lat/lng once when creating a customer/order; do not re-geocode on every dispatch.
  - Keep the planned route/ETA separate from actual telemetry so deviations can be audited.
  - The mobile app must queue GPS points and stop events offline and sync on reconnect.
  - ETA calculation and delay alerts live only in the Node.js backend, never on the device.
  - Rebuilding the OSRM map extract (`.osm.pbf`) is periodic offline administration, not part of the dispatch flow.

## Reading the source documents

- The model cannot read the PDF directly here. Extract its text instead, for example:
  `$env:PYTHONIOENCODING='utf-8'; uv run --with pypdf python -c "from pypdf import PdfReader; print('\n'.join(p.extract_text() or '' for p in PdfReader('logistica.pdf').pages))"`
  Without `PYTHONIOENCODING=utf-8`, Windows PowerShell fails on ligature characters in this PDF.
- `.docx` is a zip; extract `word/document.xml` or convert it before reading.
