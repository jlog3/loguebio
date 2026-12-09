// Runs a tool: definition + data + the visitor's filter choices -> everything a
// view needs, including the words. The chart, its text summary, its table and
// its keyboard readout all come from the same View object, so they cannot
// disagree.

import { columnIndex, columnTitle, fmt, histogram, maxOf, mean, median, minOf, niceTicks, pearson, type Bin } from "./data";
import type { ResolvedData } from "./datasets";
import { toolData } from "./wrangle";
import type { BarsBlock, Block, Cell, ColumnDef, Control, HistogramBlock, QuizBlock, RefLine, ScatterBlock, Table, TableBlock, TextBlock, UserTool, WhyBlock } from "./model";

/** What the visitor has chosen. Missing or null means "everything". */
export interface ViewState {
  category: Record<string, string | null>;
  range: Record<string, [number, number] | null>;
}

export const emptyState = (): ViewState => ({ category: {}, range: {} });

export type ControlView =
  | { control: Control; kind: "category"; label: string; options: { value: string; count: number }[]; value: string | null }
  | { control: Control; kind: "range"; label: string; unit: string; min: number; max: number; step: number; value: [number, number] }
  | { control: Control; kind: "broken"; label: string; message: string };

export interface Axis {
  title: string;
  log: boolean;
  /** Ends of the axis in plot space (log10 of the value when log is true). */
  lo: number;
  hi: number;
  ticks: { at: number; label: string }[];
}

/** Position of a value along an axis, 0 at the low end and 1 at the high end. */
export function along(axis: Axis, value: number): number {
  const v = axis.log ? Math.log10(value) : value;
  return axis.hi === axis.lo ? 0.5 : (v - axis.lo) / (axis.hi - axis.lo);
}

export interface ScatterPoint {
  /** Row number in the full table (0-based). */
  row: number;
  x: number;
  y: number;
  /** Index into groups. */
  group: number;
  /** What a readout calls this point, e.g. a gene ID, or "Row 12". */
  name: string;
  /** When the plot is drawn as a grid: which of grid.cells holds this point. */
  cell?: number;
}

/** Up to this many points, a scatter plot draws one mark per row (unless the maker chose a grid). */
export const DENSE_POINTS = 3000;
/** Even when the maker asks for points, more than this are drawn as a grid: a page cannot draw them all smoothly. */
export const MAX_POINTS = 20000;
/** Squares across and up. Fixed, so the same data always gives the same picture and the same numbers. */
export const GRID_SIZE = { cols: 40, rows: 28 } as const;

/** One square of a density grid. Edges are in data units (not logs), low edge included. */
export interface GridCell {
  col: number; row: number;
  x0: number; x1: number; y0: number; y1: number;
  count: number;
  /** Rows per group, in the order of ScatterView.groups. */
  groups: number[];
}

/** A scatter plot with too many points to draw one by one: the rows counted in a grid of squares. */
export interface DensityGrid {
  cols: number; rows: number;
  /** Squares holding at least one row, left to right, then bottom to top. */
  cells: GridCell[];
  /** Rows in the fullest square. */
  max: number;
  /** Squares holding a single row. */
  singles: number;
  /** Why it is a grid, in plain words. */
  why: string;
}

/** As many groups as the shared palette has colours; each also gets its own shape. */
export const MAX_GROUPS = 7;

export interface ScatterView {
  kind: "scatter"; block: ScatterBlock; title: string;
  x: Axis; y: Axis;
  points: ScatterPoint[];
  groups: { name: string; count: number }[];
  groupTitle: string;
  refLines: (RefLine & { sentence: string })[];
  /** Rows left out because a value was missing, or zero/negative on a log axis. */
  dropped: number;
  /** Pearson correlation of the plotted positions; NaN when it cannot be judged. */
  r: number;
  /** Set when the rows are counted in squares instead of drawn one by one. */
  grid: DensityGrid | null;
  summary: string;
}

export interface Bar { label: string; value: number; n: number; detail: string }

export interface BarsView {
  kind: "bars"; block: BarsBlock | HistogramBlock; title: string;
  /** histogram: bars are number ranges in order. bars: categories. */
  shape: "categories" | "ranges";
  bars: Bar[];
  /** ranges only: the edges between bars, one more than there are bars. */
  edges: number[];
  categoryTitle: string;
  valueTitle: string;
  ticks: number[];
  summary: string;
}

export interface TableView { kind: "table"; block: TableBlock; title: string; columns: ColumnDef[]; rows: Cell[][]; summary: string }
export interface ProseView { kind: "prose"; block: TextBlock | WhyBlock }
export interface QuizView { kind: "quiz"; block: QuizBlock }
/** A block that cannot be drawn yet, with the reason in plain words. */
export interface PendingView { kind: "pending"; block: Block; message: string }

export type View = ScatterView | BarsView | TableView | ProseView | QuizView | PendingView;

export interface ToolRun {
  data: ResolvedData;
  controls: ControlView[];
  /** Table rows that pass the filters. */
  rows: Cell[][];
  /** Their row numbers in the full table. */
  rowNumbers: number[];
  total: number;
  filterSummary: string;
  views: View[];
  /** Explanations switched on by the visitor's choices. */
  notes: { ruleId: string; say: string }[];
}

function buildControls(tool: UserTool, table: Table, state: ViewState): ControlView[] {
  return tool.controls.map((control): ControlView => {
    const i = columnIndex(table, control.column);
    const col = table.columns[i];
    const label = control.label || (col ? col.label : "Filter");
    if (!col) return { control, kind: "broken", label, message: "This filter's column is no longer in the data." };
    if (control.kind === "category") {
      const counts = new Map<string, number>();
      for (const r of table.rows) if (r[i] !== null) counts.set(String(r[i]), (counts.get(String(r[i])) ?? 0) + 1);
      const options = [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => a.value.localeCompare(b.value, undefined, { numeric: true }));
      const chosen = state.category[control.id] ?? null;
      return { control, kind: "category", label, options, value: chosen !== null && counts.has(chosen) ? chosen : null };
    }
    if (col.type !== "number") return { control, kind: "broken", label, message: `A range filter needs a number column; "${col.label}" holds names.` };
    const xs = table.rows.map((r) => r[i]).filter((v): v is number => typeof v === "number");
    if (!xs.length) return { control, kind: "broken", label, message: `"${col.label}" has no values to filter.` };
    const lo = minOf(xs);
    const hi = maxOf(xs);
    const ticks = niceTicks(lo, hi, 100);
    const step = ticks.length > 1 ? ticks[1] - ticks[0] : 1;
    const min = Math.floor(lo / step) * step;
    const max = Math.ceil(hi / step) * step;
    const chosen = state.range[control.id];
    const value: [number, number] = chosen ? [Math.max(min, Math.min(chosen[0], max)), Math.min(max, Math.max(chosen[1], min))] : [min, max];
    return { control, kind: "range", label, unit: col.unit ?? "", min: Number(min.toPrecision(12)), max: Number(max.toPrecision(12)), step: Number(step.toPrecision(12)), value };
  });
}

function makeAxis(col: ColumnDef, values: number[], log: boolean, extra: number[]): Axis {
  const title = columnTitle(col) + (log ? ", log scale" : "");
  if (!values.length) return { title, log, lo: 0, hi: 1, ticks: [] };
  const all = values.concat(extra.filter((v) => !log || v > 0));
  if (log) {
    const lo = Math.floor(Math.log10(minOf(all)) + 1e-9);
    let hi = Math.ceil(Math.log10(maxOf(all)) - 1e-9);
    if (hi === lo) hi = lo + 1;
    const ticks = [];
    for (let e = lo; e <= hi; e++) ticks.push({ at: e, label: fmt(10 ** e) });
    return { title, log, lo, hi, ticks };
  }
  const t = niceTicks(minOf(all), maxOf(all));
  return { title, log, lo: t[0], hi: t[t.length - 1], ticks: t.map((v) => ({ at: v, label: fmt(v) })) };
}

/** Words for a correlation. Kept in one place so every view says the same thing. */
export function trendSentence(r: number, n: number, xName: string, yName: string, logNote: string): string {
  if (n < 5 || Number.isNaN(r)) return "There are too few points to judge a trend.";
  const a = Math.abs(r);
  if (a < 0.2) return `There is no clear straight-line link between ${xName} and ${yName}${logNote} (r = ${r.toFixed(2)}).`;
  const strength = a < 0.5 ? "weakly" : a < 0.8 ? "moderately" : "strongly";
  return `As ${xName} goes up, ${yName} tends to go ${r > 0 ? "up" : "down"}, ${strength}${logNote} (r = ${r.toFixed(2)}).`;
}

function nameColumn(table: Table): number {
  const text = table.columns.findIndex((c) => c.type === "text");
  return text;
}

function scatterView(block: ScatterBlock, table: Table, rows: Cell[][], rowNumbers: number[]): ScatterView | PendingView {
  const xi = columnIndex(table, block.x);
  const yi = columnIndex(table, block.y);
  if (xi < 0 || yi < 0) return { kind: "pending", block, message: "Choose a number column for each axis." };
  const xc = table.columns[xi];
  const yc = table.columns[yi];
  if (xc.type !== "number" || yc.type !== "number") return { kind: "pending", block, message: "A scatter plot needs a number column on each axis." };
  const gi = columnIndex(table, block.groupBy);
  const gc = gi >= 0 ? table.columns[gi] : null;
  const ni = nameColumn(table);
  const logX = block.logX === true;
  const logY = block.logY === true;

  const tally = new Map<string, number>();
  const kept: { row: number; x: number; y: number; g: string; name: string }[] = [];
  let dropped = 0;
  rows.forEach((r, k) => {
    const x = r[xi];
    const y = r[yi];
    if (typeof x !== "number" || typeof y !== "number" || (logX && x <= 0) || (logY && y <= 0)) { dropped++; return; }
    const g = gc ? (r[gi] === null ? "Not recorded" : String(r[gi])) : "";
    tally.set(g, (tally.get(g) ?? 0) + 1);
    kept.push({ row: rowNumbers[k], x, y, g, name: ni >= 0 && r[ni] !== null ? String(r[ni]) : `Row ${rowNumbers[k] + 1}` });
  });
  let names = [...tally.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (names.length > MAX_GROUPS) {
    const top = [...tally].sort((a, b) => b[1] - a[1]).slice(0, MAX_GROUPS - 1).map(([n]) => n);
    names = names.filter((n) => top.includes(n)).concat("Other");
  }
  const groupOf = (g: string) => { const i = names.indexOf(g); return i >= 0 ? i : names.length - 1; };
  const points: ScatterPoint[] = kept.map((p) => ({ row: p.row, x: p.x, y: p.y, group: gc ? groupOf(p.g) : 0, name: p.name }));
  points.sort((a, b) => a.x - b.x || a.y - b.y);
  const groups = gc ? names.map((name, i) => ({ name, count: points.filter((p) => p.group === i).length })) : [{ name: "", count: points.length }];

  const lines = block.refLines ?? [];
  const x = makeAxis(xc, points.map((p) => p.x), logX, lines.filter((l) => l.axis === "x").map((l) => l.value));
  const y = makeAxis(yc, points.map((p) => p.y), logY, lines.filter((l) => l.axis === "y").map((l) => l.value));
  const px = points.map((p) => (logX ? Math.log10(p.x) : p.x));
  const py = points.map((p) => (logY ? Math.log10(p.y) : p.y));
  const r = pearson(px, py);
  const grid = densityGrid(block, points, groups.length, x, y);
  const refLines = lines.map((l) => {
    const col = l.axis === "x" ? xc : yc;
    const above = points.filter((p) => (l.axis === "x" ? p.x : p.y) > l.value).length;
    return { ...l, sentence: `${above} of ${points.length} points are above ${l.label || `${col.label} ${fmt(l.value)}`} (${col.label} ${fmt(l.value)}${col.unit ? ` ${col.unit}` : ""}).` };
  });

  const parts: string[] = [];
  if (!points.length) parts.push("No points to show with the current filters.");
  else {
    if (grid) {
      const top = grid.cells.reduce((a, c) => (c.count > a.count ? c : a));
      parts.push(`${points.length.toLocaleString("en-US")} points, one for each row, shown as a grid of ${grid.cols} by ${grid.rows} squares. ${grid.why} Each square's shade shows how many rows fall in it; ${grid.cells.length.toLocaleString("en-US")} squares hold at least one.`);
      parts.push(`The fullest square holds ${top.count.toLocaleString("en-US")} rows (${cellWords(top, xc, yc)}).`);
      if (grid.singles) parts.push(`${grid.singles.toLocaleString("en-US")} square${grid.singles === 1 ? " holds" : "s hold"} a single row: these show where unusual rows lie.`);
    } else parts.push(`${points.length} point${points.length === 1 ? "" : "s"}, one for each row.`);
    parts.push(`${xc.label} runs from ${fmt(minOf(points.map((p) => p.x)))} to ${fmt(maxOf(points.map((p) => p.x)))}; ${yc.label} from ${fmt(minOf(points.map((p) => p.y)))} to ${fmt(maxOf(points.map((p) => p.y)))}.`);
    parts.push(trendSentence(r, points.length, xc.label, yc.label, logX || logY ? " on the log scale" : ""));
    if (gc) parts.push(`Groups by ${gc.label}: ${groups.filter((g) => g.count).map((g) => `${g.name} (${g.count})`).join(", ")}.`);
    for (const l of refLines) parts.push(l.sentence);
  }
  if (dropped) parts.push(`${dropped} row${dropped === 1 ? " is" : "s are"} not drawn because a value is missing${logX || logY ? " or is zero or below, which a log scale cannot show" : ""}.`);
  return { kind: "scatter", block, title: block.title || `${yc.label} against ${xc.label}`, x, y, points, groups, groupTitle: gc ? gc.label : "", refLines, dropped, r, grid, summary: parts.join(" ") };
}

/** "Body mass 10 to 20 g, Metabolic rate 0.1 to 0.2 W" */
export function cellWords(c: GridCell, xc: { label: string; unit?: string }, yc: { label: string; unit?: string }): string {
  const u = (col: { unit?: string }) => (col.unit ? ` ${col.unit}` : "");
  return `${xc.label} ${fmt(c.x0)} to ${fmt(c.x1)}${u(xc)}, ${yc.label} ${fmt(c.y0)} to ${fmt(c.y1)}${u(yc)}`;
}

/** Whether to count the points in squares, and if so the squares. Marks each point with its square. */
function densityGrid(block: ScatterBlock, points: ScatterPoint[], groupCount: number, x: Axis, y: Axis): DensityGrid | null {
  const n = points.length;
  const mode = block.draw ?? "auto";
  if (!n || (mode === "points" && n <= MAX_POINTS) || (mode === "auto" && n <= DENSE_POINTS)) return null;
  const why = mode === "grid" ? "The maker chose to show the rows as counts."
    : mode === "points" ? `The maker asked for one mark per row, but ${n.toLocaleString("en-US")} is more than this page can draw smoothly (${MAX_POINTS.toLocaleString("en-US")}).`
    : `With more than ${DENSE_POINTS.toLocaleString("en-US")} rows, single marks would pile on top of each other and hide how many there are.`;
  const { cols, rows } = GRID_SIZE;
  const edge = (axis: Axis, k: number, of: number) => { const v = axis.lo + (k / of) * (axis.hi - axis.lo); return axis.log ? 10 ** v : v; };
  const at = (f: number, of: number) => Math.min(of - 1, Math.max(0, Math.floor(f * of)));
  const byKey = new Map<number, GridCell>();
  const keyOf: number[] = [];
  for (const p of points) {
    const col = at(along(x, p.x), cols), row = at(along(y, p.y), rows);
    const key = col * rows + row;
    let c = byKey.get(key);
    if (!c) { c = { col, row, x0: edge(x, col, cols), x1: edge(x, col + 1, cols), y0: edge(y, row, rows), y1: edge(y, row + 1, rows), count: 0, groups: new Array(groupCount).fill(0) }; byKey.set(key, c); }
    c.count++;
    c.groups[p.group]++;
    keyOf.push(key);
  }
  const keys = [...byKey.keys()].sort((a, b) => a - b);
  const index = new Map(keys.map((k, i) => [k, i]));
  points.forEach((p, i) => { p.cell = index.get(keyOf[i]); });
  const cells = keys.map((k) => byKey.get(k)!);
  return { cols, rows, cells, max: cells.reduce((m, c) => Math.max(m, c.count), 0), singles: cells.filter((c) => c.count === 1).length, why };
}

const MEASURE_WORD = { count: "Number of rows", mean: "Mean", median: "Median", sum: "Total" } as const;
export const MAX_BARS = 20;

function barsView(block: BarsBlock, table: Table, rows: Cell[][]): BarsView | PendingView {
  const ci = columnIndex(table, block.category);
  if (ci < 0) return { kind: "pending", block, message: "Choose the column whose groups you want to compare." };
  const cc = table.columns[ci];
  if (cc.type === "number") return { kind: "pending", block, message: `"${cc.label}" is a number column. Bars compare named groups; for the spread of a number, use a histogram.` };
  const vi = columnIndex(table, block.value);
  const vc = vi >= 0 ? table.columns[vi] : null;
  if (block.measure !== "count" && (!vc || vc.type !== "number")) return { kind: "pending", block, message: "Choose the number column to summarise for each group." };
  const groups = new Map<string, number[]>();
  const sizes = new Map<string, number>();
  for (const r of rows) {
    if (r[ci] === null) continue;
    const key = String(r[ci]);
    sizes.set(key, (sizes.get(key) ?? 0) + 1);
    const v = vc ? r[vi] : null;
    if (!groups.has(key)) groups.set(key, []);
    if (typeof v === "number") groups.get(key)!.push(v);
  }
  let keys = [...groups.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const hidden = Math.max(0, keys.length - MAX_BARS);
  if (hidden) keys = [...sizes].sort((a, b) => b[1] - a[1]).slice(0, MAX_BARS).map(([k]) => k);
  const bars: Bar[] = keys.map((label) => {
    const xs = groups.get(label)!;
    const n = block.measure === "count" ? sizes.get(label)! : xs.length;
    const value = block.measure === "count" ? n : !xs.length ? NaN : block.measure === "mean" ? mean(xs) : block.measure === "median" ? median(xs) : xs.reduce((a, b) => a + b, 0);
    const detail = block.measure === "count" ? `${n} row${n === 1 ? "" : "s"}` : Number.isNaN(value) ? "no values" : `${fmt(value)}${vc?.unit ? ` ${vc.unit}` : ""}, from ${n} value${n === 1 ? "" : "s"}`;
    return { label, value, n, detail };
  });
  const valueTitle = block.measure === "count" ? MEASURE_WORD.count : `${MEASURE_WORD[block.measure]} ${columnTitle(vc!)}`;
  const drawn = bars.filter((b) => !Number.isNaN(b.value));
  const parts: string[] = [];
  if (!drawn.length) parts.push("Nothing to show with the current filters.");
  else {
    const hi = drawn.reduce((a, b) => (b.value > a.value ? b : a));
    const lo = drawn.reduce((a, b) => (b.value < a.value ? b : a));
    parts.push(`${valueTitle} for each ${cc.label}, ${drawn.length} group${drawn.length === 1 ? "" : "s"}.`);
    if (drawn.length > 1 && hi.value !== lo.value) parts.push(`Highest: ${hi.label} (${fmt(hi.value)}). Lowest: ${lo.label} (${fmt(lo.value)}).`);
    else if (drawn.length > 1) parts.push(`Every group has the same value (${fmt(hi.value)}).`);
    const thin = block.measure === "count" ? [] : drawn.filter((b) => b.n < 3);
    if (thin.length) parts.push(`${thin.map((b) => b.label).join(", ")} ${thin.length === 1 ? "has" : "have"} fewer than 3 values, so ${thin.length === 1 ? "its" : "their"} ${MEASURE_WORD[block.measure].toLowerCase()} is not dependable.`);
    if (hidden) parts.push(`Only the ${MAX_BARS} largest groups are shown; ${hidden} more are left out.`);
  }
  const top = drawn.length ? Math.max(0, ...drawn.map((b) => b.value)) : 1;
  const bottom = drawn.length ? Math.min(0, ...drawn.map((b) => b.value)) : 0;
  return { kind: "bars", block, title: block.title || `${valueTitle} by ${cc.label}`, shape: "categories", bars, edges: [], categoryTitle: cc.label, valueTitle, ticks: niceTicks(bottom, top), summary: parts.join(" ") };
}

function rangeLabel(b: Bin): string { return `${fmt(b.lo)} to ${fmt(b.hi)}`; }

function histogramView(block: HistogramBlock, table: Table, rows: Cell[][]): BarsView | PendingView {
  const i = columnIndex(table, block.column);
  if (i < 0) return { kind: "pending", block, message: "Choose the number column whose spread you want to show." };
  const col = table.columns[i];
  if (col.type !== "number") return { kind: "pending", block, message: `"${col.label}" holds names, not numbers. To count names, use a bar chart.` };
  const xs = rows.map((r) => r[i]).filter((v): v is number => typeof v === "number");
  const bins = histogram(xs);
  const bars: Bar[] = bins.map((b) => ({ label: rangeLabel(b), value: b.count, n: b.count, detail: `${b.count} value${b.count === 1 ? "" : "s"}` }));
  const parts: string[] = [];
  if (!xs.length) parts.push("No values to show with the current filters.");
  else {
    const peak = bins.reduce((a, b) => (b.count > a.count ? b : a));
    parts.push(`${xs.length} value${xs.length === 1 ? "" : "s"} of ${col.label}, from ${fmt(minOf(xs))} to ${fmt(maxOf(xs))}${col.unit ? ` ${col.unit}` : ""}. The middle value (median) is ${fmt(median(xs))}.`);
    if (bins.length > 1) parts.push(`The fullest range is ${rangeLabel(peak)}, with ${peak.count}.`);
    if (xs.length < 20) parts.push("With fewer than 20 values, the shape could change a lot with more data.");
  }
  return { kind: "bars", block, title: block.title || `Spread of ${col.label}`, shape: "ranges", bars, edges: bins.length ? [...bins.map((b) => b.lo), bins[bins.length - 1].hi] : [], categoryTitle: columnTitle(col), valueTitle: "Number of rows", ticks: niceTicks(0, Math.max(1, ...bins.map((b) => b.count))), summary: parts.join(" ") };
}

function tableView(block: TableBlock, table: Table, rows: Cell[][]): TableView {
  const wanted = block.columns?.length ? block.columns.map((k) => columnIndex(table, k)).filter((i) => i >= 0) : table.columns.map((_, i) => i);
  const idx = wanted.length ? wanted : table.columns.map((_, i) => i);
  return { kind: "table", block, title: block.title || "The data", columns: idx.map((i) => table.columns[i]), rows: rows.map((r) => idx.map((i) => r[i])), summary: `${rows.length} row${rows.length === 1 ? "" : "s"} and ${idx.length} column${idx.length === 1 ? "" : "s"}.` };
}

function buildView(block: Block, table: Table, rows: Cell[][], rowNumbers: number[]): View {
  switch (block.kind) {
    case "text": case "why": return { kind: "prose", block };
    case "quiz": return { kind: "quiz", block };
    case "scatter": return scatterView(block, table, rows, rowNumbers);
    case "bars": return barsView(block, table, rows);
    case "histogram": return histogramView(block, table, rows);
    case "table": return tableView(block, table, rows);
  }
}

/** Everything the viewer shows for this tool with these filter choices. */
export function runTool(tool: UserTool, state: ViewState = emptyState(), resolved?: ResolvedData): ToolRun {
  const data = resolved ?? toolData(tool);
  const table = data.table;
  const controls = buildControls(tool, table, state);
  const tests: ((r: Cell[]) => boolean)[] = [];
  const said: string[] = [];
  for (const c of controls) {
    const i = columnIndex(table, c.control.column);
    if (c.kind === "category" && c.value !== null) {
      const want = c.value;
      tests.push((r) => r[i] !== null && String(r[i]) === want);
      said.push(`${c.label} is ${want}`);
    } else if (c.kind === "range" && (c.value[0] > c.min || c.value[1] < c.max)) {
      const [lo, hi] = c.value;
      tests.push((r) => typeof r[i] === "number" && (r[i] as number) >= lo && (r[i] as number) <= hi);
      said.push(`${c.label} from ${fmt(lo)} to ${fmt(hi)}`);
    }
  }
  const rows: Cell[][] = [];
  const rowNumbers: number[] = [];
  table.rows.forEach((r, k) => { if (tests.every((t) => t(r))) { rows.push(r); rowNumbers.push(k); } });
  const total = table.rows.length;
  const filterSummary = said.length ? `Showing ${rows.length} of ${total} rows: ${said.join("; ")}.` : `Showing all ${total} rows.`;
  const notes = tool.rules.flatMap((rule) => {
    const c = controls.find((x) => x.control.id === rule.controlId);
    if (!c || !rule.say.trim()) return [];
    const on = c.kind === "category" ? rule.op === "is" && c.value !== null && c.value === String(rule.value)
      : c.kind === "range" && typeof rule.value === "number" ? (rule.op === "atLeast" ? c.value[0] >= rule.value && c.value[0] > c.min : rule.op === "atMost" ? c.value[1] <= rule.value && c.value[1] < c.max : false)
      : false;
    return on ? [{ ruleId: rule.id, say: rule.say }] : [];
  });
  return { data, controls, rows, rowNumbers, total, filterSummary, views: tool.blocks.map((b) => buildView(b, table, rows, rowNumbers)), notes };
}

/** One row read aloud: "Sample S1, Completeness 86.6 %, …". Used by chart readouts. */
export function describeRow(table: Table, row: Cell[], only?: string[]): string {
  return table.columns
    .filter((c) => !only || only.includes(c.key))
    .map((c) => { const v = row[table.columns.indexOf(c)]; return `${c.label} ${v === null ? "not recorded" : typeof v === "number" ? fmt(v) + (c.unit ? ` ${c.unit}` : "") : v}`; })
    .join(", ");
}
