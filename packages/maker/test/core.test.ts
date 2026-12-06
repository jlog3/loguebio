// Checks of the core against known answers. Run from the repo root:
//   npm test -w packages/maker
// Every check is written so that it can fail: values are compared with numbers
// worked out by hand or by a second, independent calculation.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  advise, blankTool, builtinDatasets, columnsIn, datasetCatalog, datasetState, datasetsVersion, loadDataset, registerDataset, draftFromDescription, emptyState, findDataset, fmt, histogram, magQuality, median, niceTicks, packTool,
  parseTable, payloadFromHash, pearson, profileTable, quantile, readTool, readToolFile, readyToPublish, remixTool, resolveData, runTool, sd, shareUrl,
  TEMPLATES, toCsv, toolFileText, unpackTool, type Advice, type BarsView, type Block, type ScatterView, type UserTool,
} from "../src/index";
import { expressionModule, magModule } from "../scripts/sync-datasets.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..");
const ids = (list: Advice[]) => list.map((a) => a.id);
const has = (list: Advice[], prefix: string) => list.some((a) => a.id === prefix || a.id.startsWith(prefix + ":"));

function toolWith(datasetId: string, blocks: Block[], extra: Partial<UserTool> = {}): UserTool {
  return { ...blankTool(), title: "T", summary: "S", data: { source: "builtin", datasetId }, blocks, ...extra };
}

// ─── Parsing ─────────────────────────────────────────────────────────────────

test("CSV: quotes, commas and line breaks inside quotes, doubled quotes", () => {
  const { table, format } = parseTable('name,note,len\n"Smith, J","said ""hi""\nthen left",12\nLee,plain,7.5\n');
  assert.equal(format, "csv");
  assert.equal(table.rows.length, 2);
  assert.deepEqual(table.rows[0], ["Smith, J", 'said "hi"\nthen left', 12]);
  assert.equal(table.rows[1][2], 7.5);
});

test("TSV and semicolon files are recognised; a byte-order mark is ignored", () => {
  assert.equal(parseTable("﻿a\tb\n1\t2\n").format, "tsv");
  assert.equal(parseTable("a\tb\n1\t2\n").table.columns[0].key, "a");
  assert.equal(parseTable("a;b\n1;2\n3;4\n").format, "semicolon");
});

test("column types: numbers, categories, text; missing-value words become empty", () => {
  const rows = Array.from({ length: 40 }, (_, i) => `id${i},${i % 3 === 0 ? "NA" : i * 1.5},${["x", "y"][i % 2]}`).join("\n");
  const { table } = parseTable(`id,value,group\n${rows}\n`);
  assert.deepEqual(table.columns.map((c) => c.type), ["text", "number", "category"]);
  assert.equal(table.rows[0][1], null);
  assert.equal(table.rows[1][1], 1.5);
  const p = profileTable(table);
  assert.equal(p[1].missing, 14);
  assert.equal(p[2].distinct, 2);
  const fish = parseTable("species,length_cm,habitat\nStickleback,6.5,stream\nPerch,25,lake\nRoach,20,lake\nMinnow,8,stream\nPike,70,lake\n").table;
  assert.deepEqual(fish.columns.map((c) => c.type), ["text", "number", "category"], "a column of all-different names labels rows; a column that repeats is a group");
});

test("a mostly-number column with stray words says how many were dropped", () => {
  const body = Array.from({ length: 20 }, (_, i) => `${i === 5 ? "about 3" : i}`).join("\n");
  const { table, notes } = parseTable(`n,m\n${body.split("\n").map((l) => `${l},1`).join("\n")}\n`);
  assert.equal(table.columns[0].type, "number");
  assert.equal(table.rows[5][0], null);
  assert.ok(notes.some((n) => n.includes("1 value(s) were not numbers")));
});

test("JSON: list of records, and ragged rows are reported", () => {
  const j = parseTable('[{"name":"A","len":12},{"name":"B","len":7,"wild":true}]');
  assert.equal(j.format, "json");
  assert.deepEqual(j.table.columns.map((c) => c.key), ["name", "len", "wild"]);
  assert.deepEqual(j.table.rows[1], ["B", 7, "yes"]);
  const r = parseTable("a,b,c\n1,2\n3,4,5,6\n");
  assert.ok(r.notes.some((n) => n.startsWith("2 row(s)")));
  assert.deepEqual(r.table.rows[0], [1, 2, null]);
});

test("unusable input gives a plain message, not a crash", () => {
  assert.throws(() => parseTable("   "), /empty/);
  assert.throws(() => parseTable("{not json"), /JSON/);
  assert.throws(() => parseTable("just one line"), /first row of column names/);
});

test("CSV export round-trips through the parser", () => {
  const { table } = parseTable('name,len\n"a,b",1\nc,2\n');
  const again = parseTable(toCsv(table).replace(/^#.*\n/gm, "")).table;
  assert.deepEqual(again.rows, table.rows);
  assert.ok(toCsv(table, ["Example data"]).startsWith("# Example data\n"));
});

// ─── Statistics against hand-worked values ───────────────────────────────────

test("median, quantile, standard deviation", () => {
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(quantile([1, 2, 3, 4, 5], 0.25), 2);
  assert.ok(Math.abs(sd([2, 4, 4, 4, 5, 5, 7, 9]) - 2.13809) < 1e-4);
  assert.ok(Number.isNaN(median([])));
});

test("Pearson correlation", () => {
  assert.ok(Math.abs(pearson([1, 2, 3, 4, 5], [2, 4, 5, 4, 5]) - 0.774597) < 1e-5);
  assert.ok(Math.abs(pearson([1, 2, 3], [6, 4, 2]) + 1) < 1e-12);
  assert.ok(Number.isNaN(pearson([1, 2], [1, 2])), "two points are not enough");
  assert.ok(Number.isNaN(pearson([1, 2, 3], [5, 5, 5])), "no spread");
});

test("histogram keeps every value and ticks cover the data", () => {
  const xs = [1, 2, 2, 3, 3, 3, 9.99, 10];
  const bins = histogram(xs);
  assert.equal(bins.reduce((a, b) => a + b.count, 0), xs.length);
  assert.ok(bins[0].lo <= 1 && bins[bins.length - 1].hi >= 10);
  const t = niceTicks(3, 97);
  assert.ok(t[0] <= 3 && t[t.length - 1] >= 97);
  assert.equal(fmt(1234567), "1,234,567");
  assert.equal(fmt(0.00012), "1.20e-4");
  assert.equal(fmt(null), "–");
});

// ─── Bundled data ────────────────────────────────────────────────────────────

test("bundled copies match the apps' own files (fails when an app's example data changes)", () => {
  assert.equal(readFileSync(join(here, "..", "src", "datasets", "mag.ts"), "utf8"), magModule(root));
  assert.equal(readFileSync(join(here, "..", "src", "datasets", "expression.ts"), "utf8"), expressionModule(root));
});

test("MAG sample: 30 genomes, tiers agree with a second count from the raw file", () => {
  const d = findDataset("mag-sample")!;
  assert.equal(d.table.rows.length, 30);
  const raw = readFileSync(join(root, "apps/mag/public/data/sample_MAG_data.tsv"), "utf8").trim().split("\n").slice(1).map((l) => l.split("\t"));
  const want = { High: 0, Medium: 0, Low: 0 };
  for (const r of raw) want[Number(r[1]) > 90 && Number(r[2]) < 5 ? "High" : Number(r[1]) > 50 && Number(r[2]) < 10 ? "Medium" : "Low"]++;
  const qi = d.table.columns.findIndex((c) => c.key === "Quality");
  const got = { High: 0, Medium: 0, Low: 0 };
  for (const r of d.table.rows) got[r[qi] as "High"]++;
  assert.deepEqual(got, want);
  assert.equal(got.High + got.Medium + got.Low, 30);
  assert.equal(magQuality(90, 1), "Medium", "exactly 90% is not above 90%, as in the Dashboard");
});

test("expression example: 105 genes, fold change recomputed from the app's file", () => {
  const d = findDataset("expression-example")!;
  assert.equal(d.table.rows.length, 105);
  const src = readFileSync(join(root, "apps/cancer-pathway-visualizer/src/data/example.ts"), "utf8");
  const tumour = JSON.parse(/EXAMPLE_TUMOR[^=]*=\s*(\{[^;]*\});/.exec(src)![1]);
  const normal = JSON.parse(/EXAMPLE_NORMAL[^=]*=\s*(\{[^;]*\});/.exec(src)![1]);
  for (const r of d.table.rows) {
    const g = r[0] as string;
    const t = (tumour[g][0] + tumour[g][1]) / 2;
    const n = (normal[g][0] + normal[g][1]) / 2;
    assert.ok(Math.abs((r[3] as number) - Math.log2((t + 1) / (n + 1))) < 1e-4, g);
  }
  assert.ok(builtinDatasets().every((x) => x.example && x.limits.length > 0), "every bundled table is labelled as example data with its limits");
});

// ─── Engine ──────────────────────────────────────────────────────────────────

test("filters cut the rows every view sees, and the summary says so", () => {
  const t = TEMPLATES[0].tool;
  const all = runTool(t);
  assert.equal(all.rows.length, 30);
  assert.equal(all.filterSummary, "Showing all 30 rows.");
  const s1 = runTool(t, { category: { "c-sample": "S1" }, range: {} });
  const d = findDataset("mag-sample")!;
  const want = d.table.rows.filter((r) => r[0] === "S1").length;
  assert.ok(want > 0 && want < 30);
  assert.equal(s1.rows.length, want);
  assert.equal(s1.filterSummary, `Showing ${want} of 30 rows: Sample is S1.`);
  const sc = s1.views.find((v) => v.kind === "scatter") as ScatterView;
  assert.equal(sc.points.length, want);
  const both = runTool(t, { category: { "c-sample": "S1" }, range: { "c-complete": [80, 100] } });
  assert.equal(both.rows.length, d.table.rows.filter((r) => r[0] === "S1" && (r[1] as number) >= 80).length);
});

test("a rule switches on only when the visitor's choice passes its value", () => {
  const t = TEMPLATES[0].tool;
  assert.equal(runTool(t).notes.length, 0);
  assert.equal(runTool(t, { category: {}, range: { "c-complete": [60, 100] } }).notes.length, 0);
  assert.equal(runTool(t, { category: {}, range: { "c-complete": [90, 100] } }).notes.length, 1);
  const e = TEMPLATES[1].tool;
  assert.equal(runTool(e, { category: { "c-direction": "Similar" }, range: {} }).notes.length, 0);
  assert.equal(runTool(e, { category: { "c-direction": "Higher in tumour" }, range: {} }).notes.length, 1);
});

test("scatter: log axes leave out zeros and say so; plain axes keep them", () => {
  const d = findDataset("expression-example")!;
  const zeros = d.table.rows.filter((r) => (r[1] as number) <= 0 || (r[2] as number) <= 0).length;
  const log = runTool(toolWith("expression-example", [{ id: "s", kind: "scatter", title: "", x: "normal", y: "tumour", logX: true, logY: true }])).views[0] as ScatterView;
  const plain = runTool(toolWith("expression-example", [{ id: "s", kind: "scatter", title: "", x: "normal", y: "tumour" }])).views[0] as ScatterView;
  assert.equal(log.points.length, 105 - zeros);
  assert.equal(log.dropped, zeros);
  assert.equal(plain.points.length, 105);
  if (zeros) assert.match(log.summary, /log scale cannot show/);
  assert.ok(log.x.ticks.every((k) => Number.isInteger(k.at)), "log ticks sit on powers of ten");
});

test("scatter correlation matches an independent calculation; bars match one too", () => {
  const d = findDataset("mag-sample")!;
  const v = runTool(toolWith("mag-sample", [{ id: "s", kind: "scatter", title: "", x: "Completeness", y: "N50" }, { id: "b", kind: "bars", title: "", category: "Taxonomy_Level", measure: "mean", value: "N50" }])).views;
  const xs = d.table.rows.map((r) => r[1] as number);
  const ys = d.table.rows.map((r) => r[5] as number);
  const mx = xs.reduce((a, b) => a + b) / 30, my = ys.reduce((a, b) => a + b) / 30;
  const r = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / Math.sqrt(xs.reduce((a, x) => a + (x - mx) ** 2, 0) * ys.reduce((a, y) => a + (y - my) ** 2, 0));
  assert.ok(Math.abs((v[0] as ScatterView).r - r) < 1e-12);
  const bars = v[1] as BarsView;
  for (const b of bars.bars) {
    const group = d.table.rows.filter((row) => row[6] === b.label).map((row) => row[5] as number);
    assert.equal(b.n, group.length);
    assert.ok(Math.abs(b.value - group.reduce((a, x) => a + x) / group.length) < 1e-9);
  }
});

test("a chart that cannot be drawn explains why instead of drawing something wrong", () => {
  const v = runTool(toolWith("mag-sample", [
    { id: "a", kind: "scatter", title: "", x: "Completeness", y: "Sample_ID" },
    { id: "b", kind: "bars", title: "", category: "N50", measure: "count" },
    { id: "c", kind: "histogram", title: "", column: "Taxonomy_Level" },
    { id: "d", kind: "bars", title: "", category: "Sample_ID", measure: "mean" },
  ])).views;
  assert.deepEqual(v.map((x) => x.kind), ["pending", "pending", "pending", "pending"]);
  assert.ok(v.every((x) => x.kind === "pending" && x.message.length > 20));
});

test("more groups than shapes: the largest are kept and the rest merged into Other", () => {
  const rows = Array.from({ length: 60 }, (_, i) => `${i},${i * 2},g${i % 12}`).join("\n");
  const { table } = parseTable(`x,y,g\n${rows}\n`);
  const t: UserTool = { ...blankTool(), data: { source: "inline", name: "d", origin: "made up", example: true, ...table }, blocks: [{ id: "s", kind: "scatter", title: "", x: "x", y: "y", groupBy: "g" }] };
  const v = runTool(t).views[0] as ScatterView;
  assert.equal(v.groups.length, 7);
  assert.equal(v.groups[6].name, "Other");
  assert.equal(v.groups.reduce((a, g) => a + g.count, 0), 60);
  assert.ok(has(advise(t), "groups"));
});

// ─── Templates ───────────────────────────────────────────────────────────────

test("every template runs with no unfinished parts and nothing to fix", () => {
  assert.ok(TEMPLATES.length >= 2);
  for (const { tool } of TEMPLATES) {
    const run = runTool(tool);
    assert.ok(!run.views.some((v) => v.kind === "pending"), tool.title);
    assert.ok(!run.controls.some((c) => c.kind === "broken"), tool.title);
    const notes = advise(tool);
    assert.deepEqual(notes.filter((a) => a.level !== "tip").map((a) => a.id), [], tool.title);
    assert.ok(readyToPublish(notes));
    assert.deepEqual(readTool(JSON.parse(JSON.stringify(tool))).tool, tool, "a template survives being read as untrusted input unchanged");
  }
});

test("what the templates tell visitors is true of the data", () => {
  const mag = findDataset("mag-sample")!.table.rows;
  assert.equal(magQuality(97, 12), "Low", "the MAG quiz answer");
  assert.equal(TEMPLATES[0].tool.blocks.find((b) => b.kind === "quiz")!.kind === "quiz" && (TEMPLATES[0].tool.blocks.find((b) => b.kind === "quiz") as { options: string[]; answer: number }).options[2], "Low");
  const complete = mag.filter((r) => (r[1] as number) >= 90);
  assert.ok(complete.length > 0 && complete.every((r) => r[7] === "High"), "rule text: every genome at least 90% complete is high quality in this sample");
  assert.match(findDataset("mag-sample")!.summary, /^30 metagenome-assembled genomes from 3 samples/);
  for (const s of ["S1", "S2", "S3"]) assert.ok(mag.some((r) => r[0] === s && r[7] === "High"), "bar takeaway: every sample has a high-quality genome");
  const fc = findDataset("expression-example")!.table.rows.map((r) => r[3] as number);
  assert.ok(fc.filter((x) => x > -1 && x < 1).length > fc.length / 2, "histogram takeaway: more than half within twofold");
  assert.equal(2 ** -2, 0.25, "the fold-change quiz answer");
  const up = fc.filter((x) => x > 1).length, down = fc.filter((x) => x < -1).length;
  assert.ok(up > 0 && down > 0 && up !== down, "the direction question has an answer");
});

// ─── Coach: each rule fires when it should and stays quiet when it should not ─

test("idea and data notes", () => {
  const empty = advise(blankTool());
  assert.ok(has(empty, "no-title") && has(empty, "no-summary") && has(empty, "no-data"));
  assert.ok(!readyToPublish(empty));
  const { table } = parseTable("a,b\n1,\n2,\n3,\n4,5\n");
  const t: UserTool = { ...blankTool(), title: "T", summary: "S", data: { source: "inline", name: "d", origin: "", example: false, ...table } };
  const n = advise(t);
  assert.ok(has(n, "no-origin") && has(n, "few-rows") && has(n, "missing:b") && has(n, "no-views"));
  const ok = advise({ ...t, data: { ...t.data, origin: "Measured in class" } as UserTool["data"] });
  assert.ok(!has(ok, "no-origin"));
  assert.ok(has(advise(toolWith("nope", [])), "data-missing"));
});

test("log-scale suggestion: offered for thousands-fold data, its fix applies, and it is not offered for narrow data", () => {
  const t = toolWith("expression-example", [{ id: "s", kind: "scatter", title: "", x: "normal", y: "tumour", takeaway: "Look." }]);
  const n = advise(t);
  const tip = n.find((a) => a.id === "log:s:y")!;
  assert.ok(tip && has(n, "log:s:x"));
  const fixed = tip.fix!.apply(t);
  assert.equal((fixed.blocks[0] as { logY?: boolean }).logY, true);
  assert.ok(!has(advise(fixed), "log:s:y"));
  assert.ok(!ids(advise(toolWith("mag-sample", [{ id: "s", kind: "scatter", title: "", x: "Completeness", y: "Contamination" }]))).some((i) => i.startsWith("log:")));
});

test("causal wording and unsupported trend claims are flagged; neutral wording is not", () => {
  const mk = (takeaway: string) => advise(toolWith("mag-sample", [{ id: "s", kind: "scatter", title: "", x: "Completeness", y: "N50", takeaway }]));
  assert.ok(has(mk("High completeness causes a longer N50."), "causal"));
  assert.ok(has(mk("N50 increases with completeness."), "trend"), "the sample data has no such trend");
  const quiet = mk("Find the genome with the longest pieces.");
  assert.ok(!has(quiet, "causal") && !has(quiet, "trend") && !has(quiet, "takeaway"));
  assert.ok(has(mk(""), "takeaway"));
});

test("mean on lopsided data suggests the median; totals of percentages are questioned", () => {
  const t = toolWith("expression-example", [{ id: "b", kind: "bars", title: "", category: "direction", measure: "mean", value: "tumour" }]);
  const tip = advise(t).find((a) => a.id === "skew:b")!;
  assert.ok(tip);
  assert.equal((tip.fix!.apply(t).blocks[0] as { measure: string }).measure, "median");
  assert.ok(!has(advise(toolWith("mag-sample", [{ id: "b", kind: "bars", title: "", category: "Sample_ID", measure: "mean", value: "Completeness" }])), "skew"));
  assert.ok(has(advise(toolWith("mag-sample", [{ id: "b", kind: "bars", title: "", category: "Sample_ID", measure: "sum", value: "Completeness" }])), "sum"));
  assert.ok(!has(advise(toolWith("mag-sample", [{ id: "b", kind: "bars", title: "", category: "Sample_ID", measure: "sum", value: "N50" }])), "sum"));
});

test("unfinished charts, questions, sections and rules block publishing; finished ones do not", () => {
  const bad = toolWith("mag-sample", [
    { id: "s", kind: "scatter", title: "", x: "", y: "" },
    { id: "q", kind: "quiz", question: "Why?", options: ["a", ""], answer: 0, explain: "" },
    { id: "w", kind: "why", body: "  " },
  ], { controls: [{ id: "c", kind: "category", column: "Sample_ID", label: "Sample" }], rules: [{ id: "r", controlId: "c", op: "is", value: "S99", say: "x" }] });
  const n = advise(bad);
  for (const p of ["pending:s", "quiz:q", "empty:w", "rule-never:r"]) assert.ok(n.some((a) => a.id === p && a.level === "fix"), p);
  const q2 = advise(toolWith("mag-sample", [{ id: "q", kind: "quiz", question: "Why?", options: ["a", "b"], answer: 1, explain: "" }]));
  assert.ok(!has(q2, "quiz:q") && has(q2, "quiz-explain"));
});

test("what the site knows about a column is offered once, and adding it silences the note", () => {
  const t = toolWith("mag-sample", [{ id: "s", kind: "scatter", title: "", x: "Completeness", y: "Contamination", takeaway: "Look." }]);
  const about = advise(t).find((a) => a.id === "about:Contamination")!;
  assert.match(about.body, /genes from another organism/);
  const added = about.fix!.apply(t);
  assert.equal(added.blocks.length, 2);
  assert.ok(!has(advise(added), "about:Contamination"));
  assert.ok(!ids(advise(toolWith("mag-sample", []))).some((i) => i.startsWith("about:")), "nothing is offered for columns that are not used");
});

test("unexplained terms: flagged for newcomers, capped at three, silent for researchers and once defined", () => {
  const body = "We compare N50 and BUSCO scores for each MAG under MIMAG, with log2 fold change.";
  const t = toolWith("mag-sample", [{ id: "w", kind: "why", body }]);
  const j = advise(t).filter((a) => a.id.startsWith("jargon:"));
  assert.equal(j.length, 3);
  assert.equal(advise({ ...t, audience: "researcher" }).filter((a) => a.id.startsWith("jargon:")).length, 0);
  const n50 = j.find((a) => a.id === "jargon:N50")!;
  const fixed = n50.fix!.apply(t);
  assert.ok(!has(advise(fixed), "jargon:N50"));
  assert.ok(!has(advise(toolWith("mag-sample", [{ id: "w", kind: "why", body: "A screen reader reads the chart aloud and the expression on her face changed." }])), "jargon"), "everyday uses of 'reads' and 'expression' are left alone");
});

test("long sentences and overloaded newcomer tools are noted", () => {
  const long = Array.from({ length: 40 }, (_, i) => `word${i}`).join(" ") + ". Short one.";
  assert.ok(has(advise(toolWith("mag-sample", [{ id: "w", kind: "why", body: long }])), "long"));
  assert.ok(!has(advise(toolWith("mag-sample", [{ id: "w", kind: "why", body: "Short. Also short." }])), "long"));
  const many = Array.from({ length: 10 }, (_, i): Block => ({ id: `t${i}`, kind: "text", heading: "h", body: "Body." }));
  assert.ok(has(advise(toolWith("mag-sample", many)), "too-much"));
  assert.ok(!has(advise(toolWith("mag-sample", many, { audience: "student" })), "too-much"));
});

// ─── Sharing and untrusted input ─────────────────────────────────────────────

test("a tool survives the trip through a link and through a file, unchanged", async () => {
  for (const { tool } of TEMPLATES) {
    const payload = await packTool(tool);
    assert.match(payload, /^z\.[A-Za-z0-9_-]+$/);
    const url = shareUrl("https://create.loguebio.com/view", payload);
    assert.deepEqual((await unpackTool(payload)).tool, tool);
    assert.equal(payloadFromHash(new URL(url).hash), payload);
    assert.deepEqual(readToolFile(toolFileText(tool)).tool, tool);
  }
});

test("uploaded data travels inside the link, including non-English text", async () => {
  const { table } = parseTable("espèce,longueur\nÉpinoche,6.5\n鱼,12\n");
  const t: UserTool = { ...blankTool(), title: "Poissons – été", data: { source: "inline", name: "d", origin: "classe", example: true, ...table } };
  assert.deepEqual((await unpackTool(await packTool(t))).tool, t);
});

test("damaged or hostile links are refused with a reason, never a crash", async () => {
  const good = await packTool(TEMPLATES[0].tool);
  for (const bad of ["", "x.abc", "z.!!!", good.slice(0, good.length - 40), "j.e30"]) {
    const r = await unpackTool(bad);
    assert.equal(r.tool, null, bad.slice(0, 12));
    assert.ok(r.problems[0].length > 10);
  }
  const bomb = new Uint8Array(6_000_000);
  const cs = new CompressionStream("deflate-raw");
  const w = cs.writable.getWriter();
  void w.write(bomb).then(() => w.close());
  const packed = new Uint8Array(await new Response(cs.readable).arrayBuffer());
  assert.ok(packed.length < 20_000, "6 MB of zeros packs into a few kilobytes");
  const r = await unpackTool("z." + Buffer.from(packed).toString("base64url"));
  assert.equal(r.tool, null, "a small link that unpacks to 6 MB is refused");
});

test("reading untrusted tools: unknown parts dropped and reported, text cut, numbers checked", () => {
  assert.equal(readTool({ hello: 1 }).tool, null);
  assert.equal(readTool({ format: "loguebio-tool", version: 99 }).tool, null);
  const r = readTool({
    format: "loguebio-tool", version: 1, title: "x".repeat(500), evil: "<script>", audience: "admin",
    data: { source: "inline", name: "d", origin: "o", example: "yes", columns: [{ key: "a", type: "number" }, { key: "a", type: "number" }, { key: "b", type: "weird" }], rows: [[1, "t", 9], ["NaN", 5], [Infinity, null]] },
    blocks: [{ kind: "scatter", id: "s", x: "a", y: "a", refLines: [{ axis: "z", value: "3" }, { axis: "x", value: 2, label: "ok" }], onclick: "x" }, { kind: "iframe", src: "http://x" }, { kind: "quiz", id: "s", question: "q", options: ["a", "b"], answer: 7 }],
    controls: [{ id: "c", kind: "category", column: "b" }, { kind: "category" }],
    rules: [{ controlId: "c", op: "is", value: "v", say: "s" }, { controlId: "ghost", op: "is", value: "v", say: "s" }],
  });
  const t = r.tool!;
  assert.equal(t.title.length, 120);
  assert.equal(t.audience, "newcomer");
  assert.ok(!("evil" in t));
  assert.equal(t.data.source, "inline");
  if (t.data.source === "inline") {
    assert.deepEqual(t.data.columns.map((c) => [c.key, c.type]), [["a", "number"], ["b", "text"]]);
    assert.deepEqual(t.data.rows, [[1, "t"], [null, "5"], [null, null]]);
    assert.equal(t.data.example, false);
  }
  assert.equal(t.blocks.length, 2);
  assert.ok(r.problems.some((p) => p.includes("1 part(s)")));
  const s = t.blocks[0];
  assert.ok(s.kind === "scatter" && s.refLines?.length === 1 && !("onclick" in s));
  const q = t.blocks[1];
  assert.ok(q.kind === "quiz" && q.answer === 0 && q.id !== "s", "duplicate ids are replaced and a bad answer index is reset");
  assert.equal(t.controls.length, 1);
  assert.equal(t.rules.length, 1);
});

test("remixing makes an independent copy that remembers its source", () => {
  const src = TEMPLATES[0].tool;
  const copy = remixTool(src);
  assert.notEqual(copy.id, src.id);
  assert.deepEqual(copy.origin, { kind: "remix", fromId: src.id, fromTitle: src.title });
  copy.blocks.pop();
  assert.equal(src.blocks.length, copy.blocks.length + 1);
});

// ─── Describe-it parser ──────────────────────────────────────────────────────

test("column names are found in a sentence, longest match first", () => {
  const p = profileTable(findDataset("mag-sample")!.table);
  assert.deepEqual(columnsIn("plot contamination against completeness coloured by quality tier", p).map((c) => c.column.key), ["Contamination", "Completeness", "Quality"]);
  assert.deepEqual(columnsIn("nothing here", p), []);
});

test("descriptions become drafts, and what was not understood is handed back", () => {
  const table = findDataset("mag-sample")!.table;
  const d = draftFromDescription("Plot contamination against completeness coloured by quality tier. Show the average N50 for each genus. Let people filter by sample and completeness. Show the spread of N50; add a quiz and a table. Make it sparkle", table);
  const kinds = d.blocks.map((b) => b.kind);
  assert.deepEqual(kinds, ["scatter", "bars", "histogram", "table", "quiz"]);
  const s = d.blocks[0];
  assert.ok(s.kind === "scatter" && s.y === "Contamination" && s.x === "Completeness" && s.groupBy === "Quality");
  const b = d.blocks[1];
  assert.ok(b.kind === "bars" && b.category === "Taxonomy_Level" && b.measure === "mean" && b.value === "N50");
  assert.deepEqual(d.controls.map((c) => [c.kind, c.column]), [["category", "Sample_ID"], ["range", "Completeness"]]);
  assert.deepEqual(d.unsure, ["Make it sparkle"]);
  assert.equal(d.understood.length, 7);
  const t = toolWith("mag-sample", d.blocks, { controls: d.controls });
  assert.ok(!runTool(t).views.some((v) => v.kind === "pending" && v.block.kind !== "quiz"), "everything drafted can be drawn");
  const count = draftFromDescription("how many genomes per sample", table).blocks[0];
  assert.ok(count.kind === "bars" && count.measure === "count" && count.category === "Sample_ID");
  assert.equal(draftFromDescription("plot things", { columns: [], rows: [] }).unsure.length, 1);
});

test("resolveData and the empty state", () => {
  assert.equal(resolveData({ source: "none" }).table.rows.length, 0);
  assert.deepEqual(emptyState(), { category: {}, range: {} });
});

// ─── Datasets fetched on demand ──────────────────────────────────────────────

test("a dataset registered with a loader is fetched once, on demand, and tools using it then run", async () => {
  let calls = 0;
  registerDataset({
    id: "test-lazy", title: "Lazy", summary: "s", origin: "made for this test", example: true, limits: ["none"], teach: { len: "Length matters." }, columnNames: ["name", "len"], rowCount: 3,
    load: async () => { calls++; return parseTable("name,len\na,1\nb,2\nc,3\n").table; },
  });
  const tool = toolWith("test-lazy", [{ id: "h", kind: "histogram", title: "", column: "len" }]);
  assert.equal(datasetState("test-lazy"), "idle");
  assert.equal(resolveData(tool.data).loading, true);
  assert.deepEqual(advise(tool), [], "the coach says nothing about data it has not seen");
  assert.equal(datasetCatalog().find((d) => d.id === "test-lazy")!.rowCount, 3, "the catalogue can describe it before it is fetched");
  const v0 = datasetsVersion();
  const [a, b] = await Promise.all([loadDataset("test-lazy"), loadDataset("test-lazy")]);
  assert.ok(a && b);
  assert.equal(calls, 1, "two requests at once share one fetch");
  assert.ok(datasetsVersion() > v0);
  assert.equal(datasetState("test-lazy"), "ready");
  const run = runTool(tool);
  assert.equal(run.total, 3);
  assert.equal(run.views[0].kind, "bars");
  assert.ok(has(advise(tool), "about:len"));
});

test("a dataset that cannot be fetched says so, and one that does not exist is not confused with it", async () => {
  registerDataset({ id: "test-broken", title: "Broken", summary: "s", origin: "o", example: false, limits: [], teach: {}, load: async () => { throw new Error("offline"); } });
  assert.equal(await loadDataset("test-broken"), false);
  assert.equal(datasetState("test-broken"), "failed");
  assert.match(resolveData({ source: "builtin", datasetId: "test-broken" }).missing!, /could not be fetched \(offline\)/);
  assert.equal(datasetState("no-such"), "unknown");
  assert.equal(await loadDataset("no-such"), false);
  assert.match(resolveData({ source: "builtin", datasetId: "no-such" }).missing!, /does not have/);
});
