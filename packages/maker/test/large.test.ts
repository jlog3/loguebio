// Large tables: scatter plots drawn as a grid of counts, and every step of a
// tool working on 150,000 rows. Expected counts are worked out by hand below.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  advise, blankTool, DENSE_POINTS, GRID_SIZE, LIMITS, MAX_POINTS, parseTable, prepareTable, readTool, runTool,
  type ScatterBlock, type ScatterView, type Table, type UserTool,
} from "../src/index";

/** n rows on a regular lattice: x = i mod 100, y = floor(i / 100), and a group by parity of x. */
function lattice(n: number): Table {
  return {
    columns: [{ key: "x", label: "X", type: "number" }, { key: "y", label: "Y", type: "number" }, { key: "g", label: "Parity", type: "category" }],
    rows: Array.from({ length: n }, (_, i) => [i % 100, Math.floor(i / 100), i % 2 ? "odd" : "even"]),
  };
}
const tool = (t: Table, b: Partial<ScatterBlock> = {}): UserTool => ({
  ...blankTool(), title: "Big",
  data: { source: "inline", name: "Lattice", origin: "Made up for a test.", example: true, columns: t.columns, rows: t.rows },
  blocks: [{ id: "s", kind: "scatter", title: "", x: "x", y: "y", ...b }],
});
const scatter = (u: UserTool) => runTool(u).views[0] as ScatterView;

test("up to 3,000 points are drawn one by one; one more becomes a grid", () => {
  assert.equal(scatter(tool(lattice(DENSE_POINTS))).grid, null);
  const v = scatter(tool(lattice(DENSE_POINTS + 1)));
  assert.ok(v.grid);
  assert.match(v.summary, /3,001 points, one for each row, shown as a grid of 40 by 28 squares\. With more than 3,000 rows/);
});

test("grid counts: every row in exactly one square, and a hand-worked square", () => {
  const v = scatter(tool(lattice(10000)));
  const g = v.grid!;
  assert.equal(g.cells.reduce((a, c) => a + c.count, 0), 10000);
  assert.equal(v.points.filter((p) => p.cell === undefined).length, 0);
  g.cells.forEach((c, i) => assert.equal(v.points.filter((p) => p.cell === i).length, c.count));
  // Both axes run 0 to 100. A square is 100/40 = 2.5 wide and 100/28 ≈ 3.57 tall,
  // so the bottom-left square holds x 0, 1, 2 and y 0, 1, 2, 3: 12 rows.
  assert.deepEqual([v.x.lo, v.x.hi, v.y.lo, v.y.hi], [0, 100, 0, 100]);
  const first = g.cells[0];
  assert.deepEqual([first.col, first.row, first.count], [0, 0, 12]);
  assert.equal(first.x1, 2.5);
  assert.ok(Math.abs(first.y1 - 100 / 28) < 1e-12);
  assert.equal(g.cells.length, 40 * 28, "a lattice fills every square");
});

test("squares keep a count per group, and a single unusual row stays visible", () => {
  const t = lattice(5000);
  t.rows.push([1000, 1000, "odd"]);
  const v = scatter(tool(t, { groupBy: "g" }));
  const g = v.grid!;
  const lone = g.cells.find((c) => c.col === GRID_SIZE.cols - 1 && c.row === GRID_SIZE.rows - 1)!;
  assert.equal(lone.count, 1, "the outlier has a square of its own");
  assert.equal(g.singles, 1);
  assert.match(v.summary, /1 square holds a single row: these show where unusual rows lie/);
  const total = g.cells.reduce((a, c) => a.map((x, k) => x + c.groups[k]), [0, 0]);
  assert.deepEqual(total, [2500, 2501], "even, odd");
});

test("the maker can force points or a grid; points have a ceiling", () => {
  assert.equal(scatter(tool(lattice(5000), { draw: "points" })).grid, null);
  const small = scatter(tool(lattice(50), { draw: "grid" }));
  assert.ok(small.grid);
  assert.match(small.grid!.why, /The maker chose/);
  const huge = scatter(tool(lattice(MAX_POINTS + 1), { draw: "points" }));
  assert.ok(huge.grid);
  assert.match(huge.grid!.why, /more than this page can draw smoothly \(20,000\)/);
  assert.equal(readTool(JSON.parse(JSON.stringify(tool(lattice(5), { draw: "grid" })))).tool!.blocks[0].kind === "scatter" && (readTool(JSON.parse(JSON.stringify(tool(lattice(5), { draw: "grid" })))).tool!.blocks[0] as ScatterBlock).draw, "grid");
  assert.equal((readTool({ ...JSON.parse(JSON.stringify(tool(lattice(5)))), blocks: [{ id: "s", kind: "scatter", title: "", x: "x", y: "y", draw: "sideways" }] }).tool!.blocks[0] as ScatterBlock).draw, undefined);
});

test("log axes: square edges are in data units", () => {
  const t: Table = { columns: [{ key: "x", label: "X", type: "number" }, { key: "y", label: "Y", type: "number" }], rows: Array.from({ length: 4000 }, (_, i) => [1 + i, 1 + (i % 50)]) };
  const v = scatter(tool(t, { logX: true }));
  // x spans 1 to 4,000, so the log axis runs 10^0 to 10^4 and each of 40 columns is a tenth of a power of ten.
  assert.deepEqual([v.x.lo, v.x.hi], [0, 4]);
  const c = v.grid!.cells[0];
  assert.equal(c.x0, 1);
  assert.ok(Math.abs(c.x1 - 10 ** 0.1) < 1e-12);
});

test("filters bring a grid back to points when few enough rows are left", () => {
  const u = { ...tool(lattice(10000)), controls: [{ id: "c", kind: "range" as const, column: "y", label: "Y" }] };
  const v = runTool(u, { category: {}, range: { c: [0, 9] } }).views[0] as ScatterView;
  assert.equal(v.points.length, 1000);
  assert.equal(v.grid, null);
});

test("the coach offers a group filter when squares mix groups", () => {
  const u = tool(lattice(5000), { groupBy: "g" });
  const n = advise(u).find((a) => a.id === "grid-groups:s");
  assert.ok(n);
  const fixed = n!.fix!.apply(u);
  assert.deepEqual(fixed.controls.map((c) => [c.kind, c.column]), [["category", "g"]]);
  assert.equal(advise(fixed).find((a) => a.id === "grid-groups:s"), undefined, "once the filter exists the tip goes");
});

test("150,000 rows: shaping, every chart kind, filters and the coach all run", () => {
  const n = 150000;
  const t: Table = { columns: [{ key: "x", label: "X", type: "number" }, { key: "y", label: "Y", type: "number" }, { key: "g", label: "G", type: "category" }], rows: Array.from({ length: n }, (_, i) => [i, (i * 7919) % 1000, `g${i % 5}`]) };
  const started = Date.now();
  const shaped = prepareTable(t, [{ id: "grp", kind: "group", by: ["g"], measures: [{ column: "x", measure: "min" }, { column: "x", measure: "max" }] }]);
  assert.deepEqual(shaped.table.rows[0], ["g0", 30000, 0, 149995]);
  // Shaping, views and the coach work on any size of table, although a tool carrying its own data keeps at most LIMITS.rows.
  const u: UserTool = { ...blankTool(), title: "Huge", data: { source: "inline", name: "H", origin: "Test.", example: true, columns: t.columns, rows: [] }, controls: [{ id: "c", kind: "range", column: "x", label: "X" }],
    blocks: [{ id: "s", kind: "scatter", title: "", x: "x", y: "y", groupBy: "g" }, { id: "h", kind: "histogram", title: "", column: "y" }, { id: "b", kind: "bars", title: "", category: "g", measure: "mean", value: "y" }, { id: "t", kind: "table", title: "" }] };
  const resolved = { table: t, name: "H", origin: "Test.", example: true, limits: [], teach: {}, builtin: null };
  const run = runTool(u, undefined, resolved);
  const s = run.views[0] as ScatterView;
  assert.equal(s.points.length, n);
  assert.equal(s.grid!.cells.reduce((a, c) => a + c.count, 0), n);
  assert.equal(run.controls[0].kind, "range");
  assert.ok(advise(u, resolved).length >= 0);
  const ms = Date.now() - started;
  assert.ok(ms < 5000, `took ${ms} ms`);
});

test("hosted copies may be larger than a tool's own data", () => {
  const csv = "a,b\n" + Array.from({ length: LIMITS.rows + 10 }, (_, i) => `${i},${i * 2}`).join("\n");
  assert.equal(parseTable(csv).table.rows.length, LIMITS.rows);
  assert.match(parseTable(csv).notes[0], /Only the first 20,000 of 20,010 rows were kept/);
  assert.equal(parseTable(csv, LIMITS.hostedRows).table.rows.length, LIMITS.rows + 10);
});
