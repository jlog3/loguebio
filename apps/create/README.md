# Create

Build an interactive biology tool without writing code: pick data, add charts,
filters, explanations and questions, watch a live preview, and share the result
with a link. A coach comments on the science and the teaching as you go.

```bash
npm run dev -w apps/create      # from the repo root, port 3011
```

## How it works

- **A tool is data, not code.** Everything a maker builds is one `UserTool`
  JSON object, defined in `@repo/maker`. The same object is what gets saved,
  shared and published, and `ToolViewer` (also in `@repo/maker`) is the only
  thing that draws it, so the preview is exactly what visitors get.
- **Five steps:** Idea, Data, Views, Teaching, Review and share. Each step is a
  form that writes to one store (`lib/studio.ts`); the preview and the coach
  read from it. Undo and redo cover every change.
- **The coach** (`advise()` in `@repo/maker`) is a set of fixed rules: it
  measures the data behind each chart and the wording of each text. It shows
  two notes at a time where they apply, many with a one-step fix, and "Got it"
  puts a note away.
- **No accounts, no server.** Tools are saved in this browser. A share link
  carries the whole tool after the `#`, which browsers never send anywhere.
  Tools too large for a link travel as a `.loguebio-tool.json` file.
- **The collection.** "Offer it to the collection" opens a pre-filled GitHub
  issue. A maintainer reviews the tool against `community/REVIEW.md` and adds
  it to `community/index.ts`; that is the only way in.

## Layout

```
app/              page (the studio), view/ (a shared tool), layout, styles
components/       Studio (start screen, builder, shell), Steps (Idea, Data, Views,
                  Teaching), Share (Review and share), Parts (the list of blocks,
                  filters, "when… show…"), Coach, Fields, SharedView
lib/studio.ts     the one state model: the tool, the step, saved tools, undo
lib/config.ts     the submission address and the upload size limit
community/        reviewed community tools and the review checklist
tests/            browser checks
```

## Tests

- Core: `npm test -w packages/maker` (39 checks).
- Browser: `tests/browser.mjs` drives real Chrome through the whole app
  (128 checks: axe in every theme and contrast mode, keyboard-only building,
  chart reading by keyboard, filters, share-link round trip, a phone screen,
  200% text). How to run it is at the top of the file.

## What this version does not do

Simulations, 3D views, networks and trees cannot be built here yet. The
hand-coded tools (ChromaLoop, FoldFlow and the rest) cannot be remixed whole;
their example data and the kinds of view they use are offered as starters.
The bundled datasets are examples, and the tools built on them say so.
