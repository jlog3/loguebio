# @repo/maker

Tools that people build in Create, and everything needed to run one.

A **UserTool** is plain JSON with no code in it: a data source, filters the
visitor can change, an ordered list of blocks (scatter plot, bar chart,
histogram, table, explanation, "why this matters", question) and
"when… show…" rules, plus optional `prepare` steps that shape the data first
(keep rows, work out a column, sort into ranges, summarise groups, hide
columns, bring in columns from another site dataset). A tool records the
fingerprint of each dataset it uses, so the viewer and the coach can say when
the site's copy has changed since. Saved tools, share links, the starter templates and the
community collection are all this one shape.

```
src/model.ts      the UserTool types; readTool() rebuilds one from untrusted input
src/data.ts       CSV / TSV / JSON parsing, column typing, statistics, CSV export
src/datasets.ts   the dataset catalogue (bundled, or hosted copies fetched on demand and kept
                  on the device), search and topics, and resolveData()
src/wrangle.ts    shaping steps: prepareTable(), and toolData(), the data every view sees
src/engine.ts     runTool(): definition + data + filter choices -> views with their words
src/advise.ts     the coach: fixed rules on the science, the teaching and the data
src/intent.ts     "describe what you want" -> a draft, by keyword matching (not an AI)
src/share.ts      share links (the tool rides in the address's # part) and tool files
src/templates.ts  starter tools
src/viewer/       ToolViewer and its accessible SVG figures (React)
viewer.css        styles for the viewer, on the shared tokens
```

```tsx
// app/layout.tsx, after the tokens and kit styles
import "@repo/maker/viewer.css";

import { TEMPLATES, advise, runTool } from "@repo/maker";      // no React
import { ToolViewer } from "@repo/maker/viewer";                // React
<ToolViewer tool={TEMPLATES[0].tool} provenance="official" />
```

Every chart is four things built from one View object: the picture, a text
summary, keyboard reading of each mark, and a sortable table. Groups differ by
shape as well as colour. Exports (SVG with title and description, CSV with its
source in comment lines) say when the data is example data.

Uses `@repo/access` (settings, palette, announcer) and `@repo/kit` (table).
TypeScript source exported as is, like `@repo/kit`.

## Adding datasets

Public datasets for Create are fixed copies hosted with the site: add two files
to `apps/create/datasets/` (see the README there). Nothing else is needed.

Under the hood, tools refer to a dataset by id, so a large public dataset is
never copied into a tool or a share link. `registerHosted()` registers the
generated index; a copy is fetched the first time a tool needs it and kept in
the browser's cache (`DATASET_CACHE`), so it works offline afterwards. To
register a dataset some other way:

```ts
import { parseTable, registerDataset } from "@repo/maker";

registerDataset({
  id: "fish-traits", title: "Fish traits", summary: "…",
  origin: "FishBase, fetched 2026-11", licence: "CC BY-NC 4.0",
  example: false, limits: ["…what it cannot tell you…"],
  teach: { trophic_level: "Trophic level says where a species feeds in the food web…" },
  columnNames: ["Species", "Trophic level"], rowCount: 3000,   // shown before it is fetched
  load: () => fetch("/data/fish-traits.csv").then((r) => r.text()).then((t) => parseTable(t).table),
});
```

`teach` is what the coach offers when a maker first uses a column, and `limits`
is shown under every tool built on the data, so write both with care.

## Bundled data

`src/datasets/*.ts` are copies of the apps' own example files. After changing
either source, run `node packages/maker/scripts/sync-datasets.mjs`. The tests
fail if the copies and the apps disagree.

## Shaping the data

`tool.prepare` is an ordered list of plain-JSON steps. `toolData(tool)` runs
them on the resolved table, and the engine, the coach and the viewer all use
its result. Each step reports one sentence (with row counts) and the table it
received; a step that cannot run is reported and skipped, and the coach lists
it as something to fix. New columns are keyed by their step's id, so renaming
one never breaks a chart. The viewer tells visitors every step and offers the
data both before and after.

## Tests

```bash
npm test -w packages/maker
```

`test/wrangle.test.ts`: every shaping step against answers worked out
separately from the real Palmer penguins file (including the published species
means), share-link reading of steps, search and topics, hosted loading.

`test/core.test.ts`: 39 checks: parsing, statistics against hand-worked values, the bundled data
against the apps' files, the engine against independent calculations, every
statement the templates make against the data, each coach rule firing and
staying quiet, share links (including damaged and oversized ones), reading
untrusted tools, and datasets fetched on demand (including one that fails).
