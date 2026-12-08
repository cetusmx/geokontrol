# AGENTS.md

## Current state

- This is a greenfield BMAD/spec-driven workspace, not an app yet. There is no source code, package manifest, build, test, lint, or typecheck setup, and it is currently not a git repository. Do not invent or assume commands.
- The only project inputs are `logistica.pdf` and `Documento de Lineamientos Arquitectónicos.docx`. They contain the same Spanish architecture brief (verified identical); read one, not both.
- The source brief is in Spanish; write artifacts in the user's language unless told otherwise.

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
