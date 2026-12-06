# CLAUDE.md

This file provides guidance to Claude Code when working with code in this repository.

## What this is

**loguebio**: a Turborepo / npm-workspaces monorepo of interactive, browser-only biology tools (simulators, 3D explorers, analysis dashboards). Each tool is its own Next.js app under `apps/`; shared code lives in `packages/`. No accounts, no server-side data: everything runs client-side and user data stays on the device.

**Core goal**: anyone — disabled or not, expert or beginner — can explore these systems, understand what they show, and use the results in their own work, through whatever senses and movements they have. Accessibility is the architecture, never a skin or a reduced version.

### Apps

- `landing` — showcase page linking the tools
- `cancer-pathway-visualizer` — pathway and gene analysis
- `chromaloop-sim` — chromatin loop extrusion, 3D chromatin viewer, Hi-C contact maps
- `condensate-lab` — biomolecular condensate (phase separation) exploration
- `foldflow-dynamics` — protein folding dynamics
- `mag` (MAGFlow / MagShiny) — metagenome-assembled genome data exploration
- `omniharmony` — factor network, UMAP and correlation dashboard with what-if analysis
- `pangenome-voyager` — pangenome graph, alignment paths, variants, mutation simulator
- `waddington-landscape-explorer` — cell-fate landscapes

## Design Rules (apply to every feature)

ALWAYS use what is known about the user (accessibility settings, stated preferences, device capabilities) to design the interface for each kind of user specifically. The UI should differ between users so each gets the most benefit.

Every feature MUST be usable by ANYONE, including people without any one of the five senses. Colour-blind safe by default. Aim for the best UI and UX imaginable, with intuitive, logical flow.

### Different experiences, the same understanding

Equal outcomes, not identical interfaces. Every user should reach the same end: understanding of the data/simulation and results they can trust, export, and use. The route differs by person.

- **Same inside, different outside.** One data and state model per app. Every view (chart, 3D scene, table, text description, sonification) reads from it; every input method writes to it. Never build a separate "accessible version."
- **Different, never less.** Every capability reachable by every user by some route. Simplify the path, never the destination.
- **Needs, not labels.** Tailor to stated needs and device capabilities, not diagnoses. Needs combine and change.
- **Always changeable.** Tailored defaults are starting points. Every choice is visible and changeable; the app suggests rather than imposes.
- **Grow with the person.** Plain-language explanations and guided tours for beginners; experts can skip guidance and get dense views.

When designing any feature, work out for each user group: how they put things in, how they perceive the result, the best version for them, and whether it reaches the same end as everyone else's.

### Visualizations

- Every chart, graph, and 3D view has a non-visual equivalent from the same data: text summary, sortable data table, and keyboard navigation through elements. Sonification is optional extra, never the only channel.
- Networks/graphs: navigable node-by-node with keyboard; each node announces name, value, and neighbours; list or tree view of the same structure.
- Heatmaps, contact maps, scatter plots: perceptually uniform, colour-blind safe scales (cividis or viridis preferred); never red-green alone. Value under focus is read out. Categories use shape and label as well as colour.
- Simulations/animation: nothing autoplays if settings say so. Pause, step, and speed controls always available. Reduced motion honoured. Live text description of current state for screen readers, throttled.
- Exports carry accessibility: figures with titles and descriptions (SVG title/desc, alt text), plus underlying data as CSV.

### General rules

- **Multi-channel rule**: every event and result reaches the person through at least two channels they have. Text is always one. Sight, hearing, and touch are each sufficient on their own where the device allows.
- Never colour alone: shape, word, or position always carries the meaning. Default palette colour-blind safe (Wong / Okabe-Ito for categories), with tritan and high-contrast variants.
- **Parity of input**: pointer, touch, keyboard, switch scanning, voice control, screen reader, and braille display can each complete every task (including 3D rotation, zoom, selection, file import).
- Focus is never dropped. When a focused control disappears, move focus somewhere meaningful. Escape closes dialogs (never inside a text field).
- Screen-reader announcements announce changes, not re-reads.
- Touch targets ≥ 44 px. Honour reduced motion, simpler interface, longer reading time, no autoplay.
- Settings live in one shared place (`packages/`) so choices carry across apps.
- Plain language: explain the science without unexplained jargon. Define terms on first use.
- One shared implementation per concept (settings, palette, announcer, chart-description helper). A second copy is how apps drift.
- Honesty: simulations are simplified models — say what they leave out. Label example/sample data. Never present a toy result as a real finding. "Not enough data" and "uncertain" are valid outputs. State device limits plainly.
- What the user declares beats what the software infers.
- No accounts; uploaded data stays on the device. Accessibility is never behind a paywall.
- Before delivering any feature, review it for: blind (screen reader, braille), low vision, colour-blind, Deaf/hard of hearing, deafblind, motor (switch, voice, eye gaze, tremor), cognitive/learning (dyslexia, ADHD, biology newcomers), vestibular (motion in 3D/animation), anxiety/sensory sensitivity, and expert researchers.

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

Per-app `lint` differs: older apps use `next lint`, Next 16 apps use `eslint`. `pangenome-voyager` is JavaScript and has no `check-types`.

### Tests

Only `packages/maker` and `apps/create` have them:

```bash
npm test -w packages/maker                                  # tsx --test test/*.test.ts
npx tsx --test packages/maker/test/core.test.ts             # single test file
node packages/maker/scripts/sync-datasets.mjs               # regenerate maker's bundled dataset copies
```

Create's browser checks (Playwright + axe against real Chrome), from `apps/create`:

```bash
# install playwright-core + axe-core first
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
- **`@repo/access`** (plain JS + `.d.ts`): shared user settings (theme, contrast, colour-blind palette, text size, motion, sound…) in a shared cookie + localStorage; `ACCESS_BOOT_SCRIPT` from `@repo/access/boot` applies them before first paint; `announce()` for screen-reader live regions; Okabe-Ito/tritan/high-contrast `categoryColors` and cividis. `tokens.css` defines `--bg`, `--ink`, `--accent`, etc. Explicit user choices override device preferences. Always pair colour with shape or text.
- **`@repo/kit`** (TS source): accessible `LineChart`, `SortableTable`, `Tabs`, `Dialog`, sound/earcons. Depends on `@repo/access`.
- **`@repo/maker`** (TS source): Create Mode's model. A `UserTool` is plain JSON, never code; `readTool()` rebuilds one field-by-field from untrusted input; `runTool()` turns definition + data + filters into views; `advise()` is a fixed-rule coach (not an AI); share links deflate the whole tool into the URL after `#tool=`. Datasets registered by id via `registerDataset` (with required `limits` and `teach`) and loaded on demand, never copied into tools. `ToolViewer` at `@repo/maker/viewer`.
- **`@repo/ui`, `@repo/eslint-config`, `@repo/typescript-config`**: Turborepo scaffolding.

**CSS import order** in layouts that use the shared stack:
`@repo/access/tokens.css` → `@repo/kit/kit.css` → (`@repo/maker/viewer.css`) → app's own CSS.

Every chart in kit/maker is expected to provide four things from one data object: the picture, a text summary, keyboard reading of each mark, and a sortable table.

`DECISIONS.md` records Create Mode design decisions and what is/isn't verified (e.g. `@repo/kit` integration was tested against a stand-in). Read it before changing `apps/create` or `packages/maker`.

### Root-level install scripts

`install_*.py` scripts (and their `.install-*-script.json` manifests of created-file hashes) add features by anchored edits across the repo, with `--dry-run`, `--diff`, `--revert`, and `--skip <id>`. They back up changed files as `<file>.bak-<timestamp>` — don't commit those. They depend on each other in order:

suite nav → Condensate Lab / Waddington (access, kit) → Create Mode

### Landing page previews

Screenshots/clips for landing cards live in `apps/landing/public/previews/` and are listed in `previews.json`; add them with `python3 make_preview.py <file> <slug> <n>` (needs ffmpeg; `--list`, `--scan`).

## Code map and edits

- Each app lives in `apps/<name>/`; shared code belongs in `packages/`. Apps differ in structure — check before assuming.
- Project knowledge files are copies of the repository (uploaded without their app folder), so several share names. Work out which app a file belongs to from its contents and neighbours, and ask when it matters. Copies may be older than the working tree.
- Run commands from the repo root or one app at a time. After wholesale file replacement, reinstall that app's dependencies. Run type checks yourself; do not trust a build that skips them.
- `LINCHPINS.md` and `EXPLAINED-PLAINLY.md` come from an earlier audio project; use them as examples of the measure-first approach, not as facts about these apps.

## How to deliver code changes

If a file is small enough, return it complete and updated.

If too large, give one self-contained Python script that applies the edits. It must:

- run on python3 with no dependencies
- auto-detect the target file and accept `--path`
- pre-flight every edit against an in-memory copy before writing; if any anchor is missing or ambiguous: abort, exit 1, name the failing edit, write nothing
- be idempotent (re-running skips applied edits; check for the REPLACE text before counting the anchor)
- write a timestamped `.bak-` backup and support `--revert`
- support `--dry-run` (list each edit with line number) and `--diff`
- support `--skip ID` for optional/cosmetic edits
- give each edit a short id and title
- check that any earlier script it depends on has been applied, and abort with a clear message if not

Before delivering: confirm every anchor occurs exactly once in the real file, apply the script to a copy, syntax-check the result (esbuild or tsc), and run the app's own tests or lint where they exist. State that you did all of these.

If you cannot read the file, say so and give markdown instead. Never guess at anchors.

Do not change things that are not germane to the conversation.

ALWAYS give each file's full path from the repo root and the order in which scripts must run.

## How to verify

- Design every check so that it can fail; a check that cannot fail proves nothing.
- Test against the real code, not a model of it.
- Simulate the users and devices: jsdom harnesses for keyboard and screen-reader paths, automated accessibility checks (axe) plus manual review, colour-blindness simulation of every palette, contrast measurement, small screens and touch, reduced-motion on.
- For simulations and analyses, check results against known cases and report numbers.
- Say plainly what could not be verified.

## How to work with the founder

- Solo founder who builds, tests, and writes. Explain decisions briefly, ask at most one question at a time, and push back honestly when something is a bad idea.
- Keep a list of open items and remind the founder of anything still pending.
- You have creative permission, and the obligation, to build any idea that improves the UI, UX, or accessibility. Do not hold back from large builds or reworks.
- Use conversation history / recent chats before re-deciding anything previously discussed.

## Deployment

Not live yet. Plan: one deployment per app — landing at `loguebio.com`, each tool at `<slug>.loguebio.com`.
