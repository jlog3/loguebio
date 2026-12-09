// Shaping steps, the dataset catalogue's search, and hosted copies.
// Known answers come from the real Palmer penguins file, worked out separately
// in Python, and from the published palmerpenguins group means.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  advise, binLabels, blankTool, catalogTopics, datasetCatalog, describeColumns, loadDataset, parseTable, prepareTable, readTool, registerHosted, runTool, searchCatalog,
  toolData, type BarsView, type HostedDataset, type PrepStep, type Table, type UserTool,
} from "../src/index";

const CSV = readFileSync(new URL("../../../apps/create/datasets/penguins.csv", import.meta.url), "utf8");
const META = JSON.parse(readFileSync(new URL("../../../apps/create/datasets/penguins.json", import.meta.url), "utf8"));
const COLUMNS: HostedDataset["columns"] = Object.entries(META.columns as Record<string, { label: string; type: "number" | "category" | "text"; unit?: string; meaning: string }>).map(([key, c]) => ({ key, ...c }));
const PENGUINS: Table = describeColumns(parseTable(CSV).table, COLUMNS);

const col = (t: Table, key: string) => t.columns.findIndex((c) => c.key === key);
const run = (steps: PrepStep[]) => prepareTable(PENGUINS, steps);

test("the penguin file is read with the index's column descriptions", () => {
  assert.equal(PENGUINS.rows.length, 344);
  assert.deepEqual(PENGUINS.columns.map((c) => c.type), ["category", "category", "number", "number", "number", "number", "category", "category"]);
  assert.equal(PENGUINS.rows[0][col(PENGUINS, "year")], "2007", "a number column described as groups becomes text");
  assert.equal(PENGUINS.columns[col(PENGUINS, "body_mass_g")].unit, "g");
  assert.equal(PENGUINS.rows[3][col(PENGUINS, "bill_length_mm")], null, "NA is a missing value");
});

test("keep: category, number and has-a-value conditions", () => {
  const g = run([{ id: "k", kind: "keep", column: "species", op: "is", value: "Gentoo" }]);
  assert.equal(g.table.rows.length, 124);
  assert.match(g.reports[0].sentence, /Species is “Gentoo”: 124 rows of 344/);
  assert.equal(run([{ id: "k", kind: "keep", column: "species", op: "isNot", value: "Gentoo" }]).table.rows.length, 220);
  const heavy = run([{ id: "k", kind: "keep", column: "body_mass_g", op: "atLeast", value: 5000 }]);
  assert.equal(heavy.table.rows.length, 67);
  assert.match(heavy.reports[0].sentence, /at least 5,000 g/);
  assert.equal(run([{ id: "k", kind: "keep", column: "sex", op: "hasValue" }]).table.rows.length, 333);
});

test("calc: ratio, unit change, and values with no answer", () => {
  const r = run([{ id: "c", kind: "calc", name: "Bill shape", op: "ratio", a: "bill_length_mm", b: "bill_depth_mm" }]);
  const i = col(r.table, "c");
  assert.ok(Math.abs((r.table.rows[0][i] as number) - 39.1 / 18.7) < 1e-12);
  assert.equal(r.table.columns[i].label, "Bill shape");
  assert.match(r.table.columns[i].meaning!, /Bill length divided by Bill depth/);
  const kg = run([{ id: "c", kind: "calc", name: "Mass (kg)", op: "times", a: "body_mass_g", factor: 0.001, unit: "kg" }]);
  assert.equal(kg.table.rows[0][col(kg.table, "c")], 3.75);
  assert.equal(kg.table.columns[col(kg.table, "c")].unit, "kg");
  const zero: Table = { columns: [{ key: "a", label: "A", type: "number" }, { key: "b", label: "B", type: "number" }], rows: [[1, 0], [0, 2], [-1, 1], [4, 2]] };
  const div = prepareTable(zero, [{ id: "c", kind: "calc", name: "A/B", op: "ratio", a: "a", b: "b" }]);
  assert.deepEqual(div.table.rows.map((x) => x[2]), [null, 0, -1, 2]);
  assert.match(div.reports[0].sentence, /1 row would need dividing by zero/);
  const lg = prepareTable(zero, [{ id: "c", kind: "calc", name: "log", op: "log10", a: "a" }]);
  assert.deepEqual(lg.table.rows.map((x) => x[2]), [0, null, null, Math.log10(4)]);
  assert.match(lg.reports[0].sentence, /2 rows would need a log of zero or a negative number/);
});

test("bin: ranges, edges and names", () => {
  const b = run([{ id: "b", kind: "bin", name: "Flipper size", column: "flipper_length_mm", cuts: [190, 210] }]);
  const i = col(b.table, "b");
  const counts = ["Below 190 mm", "190 to under 210 mm", "210 mm or more"].map((l) => b.table.rows.filter((r) => r[i] === l).length);
  assert.deepEqual(counts, [77, 151, 114], "a value equal to a cut starts the next range");
  assert.equal(b.table.rows.filter((r) => r[i] === null).length, 2);
  assert.equal(b.table.columns[i].type, "category");
  assert.deepEqual(binLabels({ cuts: [190, 210], labels: ["Short", "", "Long"] }), ["Short", "190 to under 210", "Long"]);
  assert.match(run([{ id: "b", kind: "bin", name: "x", column: "flipper_length_mm", cuts: [190], labels: ["Same", "Same"] }]).reports[0].problem!, /same name/);
});

test("group: the published species means, counts, and missing groups", () => {
  const g = run([{ id: "g", kind: "group", by: ["species"], measures: [{ column: "body_mass_g", measure: "mean" }, { column: "body_mass_g", measure: "max" }] }]);
  assert.deepEqual(g.table.rows.map((r) => r[0]), ["Adelie", "Chinstrap", "Gentoo"]);
  assert.deepEqual(g.table.rows.map((r) => r[1]), [152, 68, 124], "the count includes rows with no mass");
  const means = g.table.rows.map((r) => Math.round((r[2] as number) * 100) / 100);
  assert.deepEqual(means, [3700.66, 3733.09, 5076.02]);
  assert.deepEqual(g.table.rows.map((r) => r[3]), [4775, 4800, 6300]);
  assert.equal(g.table.columns[2].label, "Mean Body mass");
  assert.equal(g.table.columns[2].unit, "g");
  assert.match(g.reports[0].sentence, /Grouped 344 rows by Species, showing the number of rows, the mean Body mass and the largest Body mass in each\. Each row is now one group \(3 groups\)/);

  const two = run([{ id: "g", kind: "group", by: ["species", "sex"], measures: [{ column: "body_mass_g", measure: "median" }] }]);
  assert.equal(two.table.rows.length, 8, "3 species × 2 sexes, plus no-sex groups for Adelie and Gentoo");
  const gf = two.table.rows.find((r) => r[0] === "Gentoo" && r[1] === "female")!;
  assert.deepEqual([gf[2], gf[3]], [58, 4700]);
  assert.ok(two.table.rows.some((r) => r[1] === "No value recorded"));
  assert.doesNotMatch(two.reports[0].sentence, /fewer than 5/, "the smallest group here has 5 rows");
  const tiny: Table = { columns: [{ key: "g", label: "G", type: "category" }, { key: "v", label: "V", type: "number" }], rows: [["a", 1], ["a", 2], ["b", 3], ["b", 4], ["b", 5], ["b", 6], ["b", 7]] };
  assert.match(prepareTable(tiny, [{ id: "g", kind: "group", by: ["g"], measures: [] }]).reports[0].sentence, /1 group has fewer than 5 rows/);
});

test("steps chain, and a broken step is reported and skipped", () => {
  const steps: PrepStep[] = [
    { id: "k", kind: "keep", column: "species", op: "is", value: "Gentoo" },
    { id: "x", kind: "keep", column: "no_such_column", op: "hasValue" },
    { id: "c", kind: "calc", name: "Mass (kg)", op: "times", a: "body_mass_g", factor: 0.001 },
    { id: "g", kind: "group", by: ["sex"], measures: [{ column: "c", measure: "mean" }] },
    { id: "h", kind: "hide", columns: ["g:count"] },
  ];
  const r = run(steps);
  assert.equal(r.reports[1].problem, 'The column "no_such_column" is not in the data at this step.');
  assert.equal(r.reports[2].rowsBefore, 124, "the step after a broken one sees the table from before it");
  assert.equal(r.reports[0].input, PENGUINS, "each step reports the table it received");
  assert.deepEqual(r.table.columns.map((c) => c.label), ["Sex", "Mean Mass (kg)"]);
  const f = r.table.rows.find((x) => x[0] === "female")!;
  assert.ok(Math.abs((f[1] as number) - 4.679741379310345) < 1e-12);
  assert.match(run([{ id: "h", kind: "hide", columns: PENGUINS.columns.map((c) => c.key) }]).reports[0].problem!, /At least one column/);
});

test("views, the coach and the memo all use the shaped table", () => {
  registerHosted([{ ...META, id: "penguins-test", url: "/datasets/penguins-test.csv", bytes: CSV.length, rowCount: 344, columns: COLUMNS }]);
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response(CSV)) as typeof fetch;
  return loadDataset("penguins-test").then((ok) => {
    globalThis.fetch = real;
    assert.ok(ok);
    const prepare: PrepStep[] = [{ id: "g", kind: "group", by: ["species"], measures: [{ column: "body_mass_g", measure: "mean" }] }];
    const tool: UserTool = { ...blankTool(), title: "t", data: { source: "builtin", datasetId: "penguins-test" }, prepare, blocks: [{ id: "b", kind: "bars", title: "Mass", category: "species", measure: "mean", value: "g:mean:body_mass_g" }] };
    const v = runTool(tool).views[0] as BarsView;
    assert.deepEqual(v.bars.map((b) => Math.round(b.value)), [3701, 3733, 5076]);
    assert.equal(toolData(tool), toolData(tool), "one run of the steps is shared until the tool changes");
    assert.notEqual(toolData({ ...tool, prepare: [...prepare] }), toolData(tool));
    assert.equal(toolData(tool).sourceTable!.rows.length, 344);

    const ids = (t: UserTool) => advise(t).map((a) => a.id);
    assert.ok(ids({ ...tool, prepare: [{ id: "x", kind: "keep", column: "nope", op: "hasValue" }] }).includes("prep-broken:x"));
    assert.ok(ids({ ...tool, prepare: [{ id: "x", kind: "keep", column: "body_mass_g", op: "atLeast", value: 1e9 }] }).includes("prep-empty:x"));
    assert.ok(!ids(tool).some((i) => i.startsWith("prep-")));
  });
});

test("shaping steps survive a share link's reading, and junk does not", () => {
  const steps = [
    { id: "a", kind: "keep", column: "species", op: "is", value: "Gentoo" },
    { id: "b", kind: "bin", name: "n", column: "x", cuts: [3, "bad", 1, 1, Infinity] },
    { id: "c", kind: "calc", name: "n", op: "eval", a: "x", factor: "2" },
    { id: "d", kind: "script", code: "alert(1)" },
    { id: "e", kind: "group", by: ["a", "b", "c"], measures: [{ column: "x", measure: "variance" }, { measure: "mean" }] },
  ];
  const { tool, problems } = readTool({ ...blankTool(), prepare: steps });
  const p = tool!.prepare!;
  assert.equal(p.length, 4);
  assert.deepEqual(p[0], steps[0]);
  assert.deepEqual((p[1] as { cuts: number[] }).cuts, [1, 3], "cuts are finite, unique and sorted");
  assert.equal((p[2] as { op: string }).op, "ratio", "an unknown calculation becomes a known one");
  assert.equal((p[2] as { factor?: number }).factor, undefined, "a factor must be a number");
  assert.deepEqual((p[3] as { by: string[] }).by, ["a", "b"], "at most two group columns");
  assert.deepEqual((p[3] as { measures: unknown[] }).measures, [{ column: "x", measure: "mean" }]);
  assert.match(problems.join(" "), /1 step\(s\) shaping the data could not be read/);
  assert.equal(readTool(blankTool()).tool!.prepare, undefined, "a tool without steps stays without them");
});

test("catalogue search and topics", () => {
  const all = datasetCatalog();
  assert.ok(catalogTopics(all).includes("Animals"));
  assert.deepEqual(searchCatalog("penguin", null, all).map((d) => d.id), ["penguins-test"]);
  assert.deepEqual(searchCatalog("BILL depth", null, all).map((d) => d.id), ["penguins-test"], "column names count, case ignored");
  assert.deepEqual(searchCatalog("penguin gene", null, all), [], "every word has to match");
  assert.deepEqual(searchCatalog("", "Microbes", all).map((d) => d.id), ["mag-sample"]);
  assert.equal(searchCatalog("", null, all).length, all.length);
  const gene = searchCatalog("gene", null, all).map((d) => d.id);
  assert.ok(gene.includes("mag-sample"), "the MAG table matches through a column name");
  assert.equal(gene[0], "expression-example", "but the dataset with the word in its title comes first");
});
