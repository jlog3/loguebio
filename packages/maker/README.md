# @repo/maker

Tools that people build in Create, and everything needed to run one.

A **UserTool** is plain JSON with no code in it: a data source, filters the
visitor can change, an ordered list of blocks (scatter plot, bar chart,
histogram, table, explanation, "why this matters", question) and
"when… show…" rules. Saved tools, share links, the starter templates and the
community collection are all this one shape.

```
src/model.ts      the UserTool types; readTool() rebuilds one from untrusted input
src/data.ts       CSV / TSV / JSON parsing, column typing, statistics, CSV export
src/datasets.ts   the dataset catalogue (bundled or fetched on demand), and resolveData()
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

Tools refer to a dataset by id, so a large public dataset is never copied into
a tool or a share link. Register it once, with a loader that runs the first
time a tool needs it:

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

## Tests

```bash
npm test -w packages/maker
```

39 checks: parsing, statistics against hand-worked values, the bundled data
against the apps' files, the engine against independent calculations, every
statement the templates make against the data, each coach rule firing and
staying quiet, share links (including damaged and oversized ones), reading
untrusted tools, and datasets fetched on demand (including one that fails).
