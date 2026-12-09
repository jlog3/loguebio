# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**loguebio**: a Turborepo / npm-workspaces monorepo (Node 20+, TypeScript 5.9) of interactive, browser-only biology tools (simulators, 3D explorers, analysis dashboards). Each tool is its own Next.js app under `apps/`; shared code lives in `packages/`. No accounts, no server-side data: everything runs client-side and user data stays on the device.

**Core goal**: anyone — disabled or not, expert or beginner — can explore these systems, understand what they show, and use the results in their own work, through whatever senses and movements they have. Accessibility is the architecture, never a skin or a reduced version.

### Apps

- `landing` — showcase page linking the tools (port 3002)
- `cancer-pathway-visualizer` — pathway and gene analysis from uploaded or example data
- `chromaloop-simulator` — chromatin loop extrusion, 3D chromatin viewer, Hi-C contact maps
- `condensate-lab` — biomolecular condensate (phase separation) exploration
- `foldflow-dynamics` — protein folding dynamics
- `mag` (MAGFlow / MagShiny) — metagenome-assembled genome data exploration
- `omniharmony` — factor network, UMAP and correlation dashboard with what-if analysis
- `pangenome-voyager` — pangenome graph, alignment paths, variants, mutation simulator
- `waddington-landscape-explorer` — cell-fate landscapes
- `create` — Create Mode: people build their own tool without code (data, charts, filters, explanations, questions), with a coach and share links (port 3011)

Ports for every app are in `packages/suite/index.js` and the README table.

## Design rules (apply to every feature)

ALWAYS use what is known about the user (accessibility settings, stated preferences, device capabilities) to design the interface for each kind of user specifically. The UI should differ between users so each gets the most benefit and the best usability.

Every feature MUST be usable by ANYONE, including people without any one of the five senses. Colour-blind safe by default. Aim for the best UI and UX imaginable, with an intuitive, logical flow.

### Different experiences, the same understanding

Equal outcomes, not identical interfaces. Every user should reach the same end: an understanding of what the data or simulation shows, and results they can trust, export and use. The route differs by person.

- **Same inside, different outside.** One data and state model per app. Every view (chart, 3D scene, table, text description, sonification) reads from it; every input method writes to it. Never build a separate "accessible version."
- **Different, never less.** Every capability reachable by every user by some route. Simplify the path, never the destination. A blind user can find the same outlier, trace the same pathway, and run the same what-if as a sighted user.
- **Needs, not labels.** Tailor to stated needs and device capabilities, not diagnoses. Needs combine and change, so settings combine.
- **Always changeable.** Tailored defaults are starting points. Every choice is visible and changeable; the app suggests rather than imposes.
- **Grow with the person.** Plain-language explanations and guided tours for beginners; experts can skip guidance and get dense views.

When designing any feature, work out for each user group: how they put things in, how they perceive the result, the best version for them, and whether it reaches the same end as everyone else's.

### Visualizations

- Every chart, graph, and 3D view has a non-visual equivalent from the same data: text summary, sortable data table, and keyboard navigation through elements. Sonification is an optional extra channel, never the only one.
- Networks/graphs (pathways, factor networks, pangenome graphs): navigable node-by-node with keyboard; each node announces name, value, and neighbours; list or tree view of the same structure.
- Heatmaps, contact maps, scatter plots (Hi-C, UMAP, correlations): perceptually uniform, colour-blind safe scales (cividis or viridis); never red-green. Value under focus is read out. Categories use shape and label as well as colour.
- Simulations/animation (chromatin, condensates, folding, landscapes, ambient effects): nothing animates or plays by itself if settings say so. Pause, step, and speed controls always available. Reduced motion honoured. Live text description of current state for screen readers, throttled so it does not flood.
- Exports carry accessibility: figures with titles and descriptions (SVG title/desc, alt text), plus underlying data as CSV.

### General rules

- **Multi-channel rule**: every event and result reaches the person through at least two channels they have. Text is always one. Sight, hearing, and touch are each sufficient on their own where the device allows.
- Never colour alone: shape, word, or position always carries the meaning. Default palette colour-blind safe (Wong / Okabe-Ito for categories), with tritan and high-contrast variants.
- **Parity of input**: pointer, touch, keyboard, switch scanning, voice control, screen reader, and braille display can each complete every task (including 3D rotation, zoom, selection, file import).
- Focus is never dropped. When a focused control disappears, move focus somewhere meaningful. Escape closes dialogs (never inside a text field).
- Screen-reader announcements announce changes, not re-reads.
- Touch targets ≥ 44 px. Honour reduced motion, simpler interface, longer reading time, no autoplay. These settings live in `@repo/access` so a person's choices carry across apps.
- Plain language: explain the science without jargon a newcomer would not know; define terms where they first appear (e.g. "a contact map shows how often two parts of a chromosome touch").
- One shared implementation per concept, never a fork: one settings source, one palette, one announcer, one chart-description helper (see Shared packages). A second copy is how apps drift apart.
- Honesty: simulations are simplified models — say what they leave out. Label example/sample data. Never present a toy result as a real finding. "Not enough data" and "uncertain" are valid outputs. State device limits plainly (e.g. iPhones cannot vibrate from a web page).
- What the user declares beats what the software infers.
- No accounts; uploaded data stays on the device. Accessibility is never behind a paywall.
- Before delivering any feature, review it for every group: blind (screen reader, braille), low vision, colour-blind, Deaf/hard of hearing, deafblind, motor (switch, voice, eye gaze, tremor), cognitive/learning (dyslexia, ADHD, biology newcomers), vestibular (motion in 3D/animation), anxiety/sensory sensitivity, and expert researchers.

## Commands

Run from the repo root (Node ≥ 20, npm 10):

```bash
npm install
npm run dev                                   # all apps (slow); landing at http://localhost:3002
npx turbo run dev --filter=landing --filter=condensate-lab   # subset (package name = folder name)
npm run dev -w apps/condensate-lab            # one app
npm run build | lint | check-types            # via turbo across all workspaces
npm run format                                # prettier on ts/tsx/md
```

Per-app `lint` differs: older apps use `next lint`, Next 16 apps use `eslint`. `pangenome-voyager` is JavaScript and has no `check-types`. After replacing an app's files wholesale, reinstall its dependencies. Run type checks yourself; do not trust a build that skips them.

### Tests

Only `packages/maker` and `apps/create` have them:

```bash
npm test -w packages/maker                                  # tsx --test test/*.test.ts
npx tsx --test packages/maker/test/core.test.ts             # single test file
node packages/maker/scripts/sync-datasets.mjs               # regenerate maker's bundled dataset copies (a test fails if they drift from apps/mag and apps/cancer-pathway-visualizer)
npm run datasets -w apps/create                             # check apps/create/datasets/ and write the hosted copies + index (also runs before dev and build)
```

Create's browser checks (Playwright + axe against real Chrome), from `apps/create`:

```bash
npm install --no-save playwright-core axe-core
npm run build && npm run start &
node tests/browser.mjs          # override with CHROME= / BASE=
```

### Freeing stuck dev ports

```bash
pkill -f "next dev"; pkill -f next-server
```

## Architecture

Apps are heterogeneous — check before assuming. Some use `src/app`, some `app/`; some TS, some JS; Tailwind vs CSS modules; two React/Next generations:

- **Next 16 / React 19:** `condensate-lab`, `create`, `foldflow-dynamics`, `waddington-landscape-explorer`. Their `AGENTS.md` (imported by their `CLAUDE.md`) notes breaking changes — read the relevant guide in that app's `node_modules/next/dist/docs/` before writing code.
- **The rest:** Next 14 (`landing`, `mag`, etc.) or 15, React 18.

### Shared packages

Consumed as source, no build step, no `transpilePackages`.

- **`@repo/suite`** (plain JS): single source of truth for every tool's slug, name, and dev port; `toolUrl(slug)` / `homeUrl()` (localhost ports in dev, `<slug>.loguebio.com` in prod, `NEXT_PUBLIC_LOGUEBIO_HOME_URL` override); `<SuiteNav />`. Changing a port means editing both `packages/suite/index.js` and that app's dev script. Adding a tool means adding it here; landing reads from it.
- **`@repo/access`** (plain JS + `.d.ts`): shared user settings (theme, contrast, colour-blind palette, text size, motion, sound…) in a shared cookie + localStorage; `ACCESS_BOOT_SCRIPT` from `@repo/access/boot` applies them before first paint; `announce()` for screen-reader live regions; Okabe-Ito/tritan/high-contrast `categoryColors` and cividis. `tokens.css` defines `--bg`, `--ink`, `--accent`, etc. Explicit user choices override device preferences.
- **`@repo/kit`** (TS source): accessible `LineChart`, `SortableTable`, `Tabs`, `Dialog`, sound/earcons. Depends on `@repo/access`.
- **`@repo/maker`** (TS source): Create Mode's model. A `UserTool` is plain JSON, never code; `readTool()` rebuilds one field-by-field from untrusted input; `runTool()` turns definition + data + filters into views; `advise()` is a fixed-rule coach (not an AI); share links deflate the whole tool into the URL after `#tool=`. Datasets registered by id via `registerDataset` (with required `limits` and `teach`) and loaded on demand, never copied into tools. `ToolViewer` at `@repo/maker/viewer`.
- **`@repo/ui`, `@repo/eslint-config`, `@repo/typescript-config`**: Turborepo scaffolding.

**CSS import order** in layouts that use the shared stack:
`@repo/access/tokens.css` → `@repo/kit/kit.css` → (`@repo/maker/viewer.css`) → app's own CSS.

Every chart in kit/maker is expected to provide four things from one data object: the picture, a text summary, keyboard reading of each mark, and a sortable table.

`DECISIONS.md` records Create Mode design decisions and what is/isn't verified (e.g. `@repo/kit` integration was tested against a stand-in). Read it before changing `apps/create` or `packages/maker`.

### Root-level install scripts (historical)

Before Claude Code, features were delivered as `install_*.py` scripts (with `.install-*-script.json` manifests of created-file hashes) that applied anchored edits, in order: suite nav → Condensate Lab / Waddington (access, kit) → Create Mode. They are already applied; don't write new ones. They left `<file>.bak-<timestamp>` backups — don't commit those.

### Landing page previews

Screenshots/clips for landing cards live in `apps/landing/public/previews/` and are listed in `previews.json`; add them with `python3 make_preview.py <file> <slug> <n>` (needs ffmpeg; `--list`, `--scan`).

`LINCHPINS.md` and `EXPLAINED-PLAINLY.md` (gitignored) come from an earlier audio project; use them as examples of the measure-first approach, not as facts about these apps.

## How to make code changes

- Edit files directly in the working tree; git is the undo. Don't produce patch scripts or `.bak` files.
- Do not change things that are not germane to the task.
- When reporting changes, give each file's full path from the repo root.
- Before calling a change done: run `check-types` and `lint` for every app/package touched (e.g. `npm run check-types -w apps/<name>`), run tests where they exist, and build when the change touches config, routing or shared packages. Say which of these ran and what failed.
- Commit only when the founder asks.

## How to verify

- Design every check so that it can fail; a check that cannot fail proves nothing.
- Test against the real code, not a model of it.
- Simulate the users and devices: jsdom harnesses for keyboard and screen-reader paths, automated accessibility checks (axe) plus manual review, colour-blindness simulation of every palette, contrast measurement, small screens and touch, reduced-motion on.
- For simulations and analyses, check results against known cases and report numbers.
- Say plainly what could not be verified.

## History and open items

- Before re-deciding anything, check `DECISIONS.md`, `git log`, and `OPEN-ITEMS.md`. Earlier work happened in Claude Projects chats that Claude Code cannot see; record decisions from them in `DECISIONS.md` when they come up.
- Keep `OPEN-ITEMS.md` at the repo root as the running list of pending work; update it as items open and close, and remind the founder of anything still pending.

## How to work with the founder

- Solo founder who builds, tests, and writes. Explain decisions briefly, ask at most one question at a time, and push back honestly when something is a bad idea.
- You have creative permission, and the obligation, to build any idea that improves the UI, UX, or accessibility. Do not hold back from large builds or reworks.

## Deployment

Not live yet. Plan: one deployment per app — landing at `loguebio.com`, each tool at `<slug>.loguebio.com`.
