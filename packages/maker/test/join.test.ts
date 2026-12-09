// Joining a second dataset, and noticing when a dataset changes under a tool.
// Known answers: the real Palmer penguins file has 152 Adelie, 68 Chinstrap and
// 124 Gentoo rows (published counts, also checked in wrangle.test.ts).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  acceptCurrentData, advise, bestMatch, blankTool, changedSince, datasetFingerprint, describeColumns, joinKey, parseTable, prepareTable, readTool, registerDataset,
  tableFingerprint, toolData, type DatasetLookup, type HostedDataset, type JoinStep, type Table, type UserTool,
} from "../src/index";

const CSV = readFileSync(new URL("../../../apps/create/datasets/penguins.csv", import.meta.url), "utf8");
const META = JSON.parse(readFileSync(new URL("../../../apps/create/datasets/penguins.json", import.meta.url), "utf8"));
const COLUMNS: HostedDataset["columns"] = Object.entries(META.columns as Record<string, { label: string; type: "number" | "category" | "text"; unit?: string; meaning: string }>).map(([key, c]) => ({ key, ...c }));
const PENGUINS: Table = describeColumns(parseTable(CSV).table, COLUMNS);

// A second table with differently written names: case, spaces, one missing species, one repeated row.
const FACTS: Table = {
  columns: [
    { key: "name", label: "Species", type: "category" },
    { key: "status", label: "Conservation status", type: "category" },
    { key: "colony", label: "Colony size", type: "number", unit: "pairs" },
  ],
  rows: [["  adelie ", "Least concern", 100], ["GENTOO", "Least concern", 50], ["Gentoo", "Repeated row", 999], ["Emperor", "Near threatened", 7]],
};
const INFO = { id: "facts", title: "Penguin facts: made up for this test", summary: "", origin: "Test table.", example: true, limits: ["Made up."], teach: {}, topics: [] };
const lookup: DatasetLookup = (id) => (id === "facts" ? { info: INFO, table: FACTS } : "missing");
const step = (p: Partial<JoinStep> = {}): JoinStep => ({ id: "j", kind: "join", datasetId: "facts", on: "species", otherOn: "name", columns: ["status", "colony"], unmatched: "keep", ...p });
const col = (t: Table, key: string) => t.columns.findIndex((c) => c.key === key);

test("join keeps every row, fills matches, and leaves the rest empty", () => {
  const r = prepareTable(PENGUINS, [step()], lookup);
  assert.equal(r.reports[0].problem, undefined);
  assert.equal(r.table.rows.length, 344);
  assert.equal(r.reports[0].matched, 152 + 124);
  const sp = col(r.table, "species"), st = col(r.table, "j:status"), cs = col(r.table, "j:colony");
  const bySpecies = (s: string) => r.table.rows.filter((x) => x[sp] === s);
  assert.ok(bySpecies("Adelie").every((x) => x[st] === "Least concern" && x[cs] === 100));
  assert.ok(bySpecies("Gentoo").every((x) => x[cs] === 50), "the first matching row wins over a repeat");
  assert.ok(bySpecies("Chinstrap").every((x) => x[st] === null && x[cs] === null));
  assert.equal(r.table.columns[cs].unit, "pairs");
  assert.equal(r.table.columns[cs].type, "number");
  assert.match(r.reports[0].sentence, /276 of 344 rows found a match\. The 68 rows with no match have empty values/);
  assert.match(r.reports[0].sentence, /1 row of “Penguin facts” repeat/);
});

test("join can drop rows with no match", () => {
  const r = prepareTable(PENGUINS, [step({ unmatched: "drop" })], lookup);
  assert.equal(r.table.rows.length, 276);
  assert.match(r.reports[0].sentence, /The 68 rows with no match were removed/);
});

test("a brought-in column whose name is taken gets the dataset's short name", () => {
  const r = prepareTable(PENGUINS, [step({ columns: ["name"], otherOn: "status" }), step({ id: "j2", columns: ["name"], otherOn: "colony" })], lookup);
  // Matching species against status or colony finds nothing, but the columns still arrive.
  assert.equal(r.reports[0].matched, 0);
  assert.equal(r.table.columns[col(r.table, "j:name")].label, "Species (Penguin facts)");
});

test("join reports what it needs instead of guessing", () => {
  assert.match(prepareTable(PENGUINS, [step({ datasetId: "" })], lookup).reports[0].problem!, /Choose the dataset/);
  assert.match(prepareTable(PENGUINS, [step({ datasetId: "nope" })], lookup).reports[0].problem!, /no dataset called "nope"/);
  assert.match(prepareTable(PENGUINS, [step({ on: "gone" })], lookup).reports[0].problem!, /"gone" is not in the data/);
  assert.match(prepareTable(PENGUINS, [step({ columns: [] })], lookup).reports[0].problem!, /at least one column/);
  assert.match(prepareTable(PENGUINS, [step()]).reports[0].problem!, /no dataset/, "without a lookup nothing is joined");
  assert.equal(joinKey("  Gentoo "), "gentoo");
  assert.equal(joinKey("   "), null);
});

test("bestMatch finds the species columns, not a number column", () => {
  const m = bestMatch(PENGUINS, FACTS);
  assert.deepEqual(m, { on: "species", otherOn: "name", rows: 276 });
  assert.equal(bestMatch(PENGUINS, { columns: [{ key: "x", label: "X", type: "number" }], rows: [[1]] }), null);
});

test("readTool keeps a join step and its fingerprint, and refuses a fingerprint that is not hex", () => {
  const t: UserTool = { ...blankTool(), title: "J", data: { source: "builtin", datasetId: "penguins", fingerprint: "abcdef012345" }, prepare: [{ ...step(), fingerprint: "0123456789ab" }] };
  const back = readTool(JSON.parse(JSON.stringify(t))).tool!;
  assert.deepEqual(back.prepare, t.prepare);
  assert.deepEqual(back.data, t.data);
  const bad = readTool({ ...JSON.parse(JSON.stringify(t)), data: { source: "builtin", datasetId: "penguins", fingerprint: "<script>" } }).tool!;
  assert.deepEqual(bad.data, { source: "builtin", datasetId: "penguins" });
});

test("fingerprints change with the values and a tool notices", () => {
  const a = tableFingerprint(FACTS);
  assert.match(a, /^[0-9a-f]{12}$/);
  assert.equal(tableFingerprint(JSON.parse(JSON.stringify(FACTS))), a, "same values, same fingerprint");
  const edited: Table = { ...FACTS, rows: FACTS.rows.map((r, i) => (i === 0 ? [r[0], r[1], 101] : r)) };
  assert.notEqual(tableFingerprint(edited), a, "one changed number changes it");

  registerDataset({ ...INFO, id: "fp-test", table: FACTS, fingerprint: a });
  assert.equal(datasetFingerprint("fp-test"), a);
  assert.equal(changedSince("fp-test", a), "");
  assert.equal(changedSince("fp-test", undefined), "", "older tools without a fingerprint are not warned");
  const tool: UserTool = { ...blankTool(), title: "T", data: { source: "builtin", datasetId: "fp-test", fingerprint: a } };
  assert.equal(toolData(tool).changed, undefined);

  registerDataset({ ...INFO, id: "fp-test", table: edited, fingerprint: tableFingerprint(edited) });
  const d = toolData(tool);
  assert.equal(d.changed?.length, 1);
  assert.match(d.changed![0], /has been updated since this tool was made/);
  const notes = advise(tool, d).filter((n) => n.id.startsWith("data-changed"));
  assert.equal(notes.length, 1);
  const fixed = notes[0].fix!.apply(tool);
  assert.equal(fixed.data.source === "builtin" && fixed.data.fingerprint, tableFingerprint(edited));
  assert.equal(toolData(fixed).changed, undefined, "after checking, the notice goes");
  assert.deepEqual(acceptCurrentData(fixed).data, fixed.data, "accepting twice changes nothing more");
});

test("a changed joined dataset is noticed too, and joined example data marks the tool as example", () => {
  registerDataset({ ...INFO, id: "join-src", table: PENGUINS, example: false, fingerprint: "aaaaaaaaaaaa" });
  registerDataset({ ...INFO, id: "facts", table: FACTS, fingerprint: "bbbbbbbbbbbb" });
  const tool: UserTool = { ...blankTool(), title: "T", data: { source: "builtin", datasetId: "join-src", fingerprint: "aaaaaaaaaaaa" }, prepare: [{ ...step(), fingerprint: "cccccccccccc" }] };
  const d = toolData(tool);
  assert.equal(d.table.rows.length, 344);
  assert.equal(d.joined?.[0].id, "facts");
  assert.equal(d.example, true);
  assert.equal(d.changed?.length, 1);
  const fixed = acceptCurrentData(tool);
  assert.equal(fixed.prepare![0].kind === "join" && fixed.prepare![0].fingerprint, "bbbbbbbbbbbb");
  assert.equal(toolData(fixed).changed, undefined);
});

test("the tool waits while a joined dataset is still being fetched", async () => {
  let release!: (t: Table) => void;
  registerDataset({ ...INFO, id: "slow", load: () => new Promise<Table>((r) => { release = r; }) });
  registerDataset({ ...INFO, id: "join-src2", table: PENGUINS, example: false });
  const { loadDataset } = await import("../src/index");
  const job = loadDataset("slow");
  const tool: UserTool = { ...blankTool(), title: "T", data: { source: "builtin", datasetId: "join-src2" }, prepare: [step({ datasetId: "slow" })] };
  assert.equal(toolData(tool).loading, true);
  assert.equal(advise(tool, toolData(tool)).length, 0, "no coach notes about a half-built table");
  await new Promise((r) => setTimeout(r, 0));
  release(FACTS);
  await job;
  const d = toolData(tool);
  assert.equal(d.loading, undefined);
  assert.equal(d.prep?.[0].matched, 276);
});

test("the coach flags a join where most rows find no match", () => {
  registerDataset({ ...INFO, id: "join-src3", table: PENGUINS, example: false });
  registerDataset({ ...INFO, id: "facts", table: { ...FACTS, rows: [["Chinstrap", "x", 1]] } });
  const tool: UserTool = { ...blankTool(), title: "T", data: { source: "builtin", datasetId: "join-src3" }, prepare: [step()] };
  const n = advise(tool).find((a) => a.id === "join-few:j");
  assert.ok(n, "68 of 344 matched");
  assert.match(n!.title, /Only 68 of 344 rows found a match/);
});
