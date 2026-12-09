// The UserTool: one plain-JSON description of a tool someone built in Create.
// It holds no code. The engine (engine.ts) turns it plus a table of data into
// views; the viewer draws them. Saved tools, share links, templates and the
// community collection are all this one shape.

export const TOOL_FORMAT = "loguebio-tool";
export const TOOL_VERSION = 1;

/** One value in a table. null means "no value recorded". */
export type Cell = string | number | null;

/** number: can be plotted and averaged. category: a small set of names. text: free text or IDs. */
export type ColumnType = "number" | "category" | "text";

export interface ColumnDef {
  key: string;
  /** Name shown to visitors. */
  label: string;
  type: ColumnType;
  unit?: string;
  /** One plain sentence on what the column measures. */
  meaning?: string;
}

export interface Table {
  columns: ColumnDef[];
  rows: Cell[][];
}

/** Data the maker uploaded or pasted. It travels inside the tool. */
export interface InlineData extends Table {
  source: "inline";
  name: string;
  /** Where the data came from, in the maker's words. Shown to visitors. */
  origin: string;
  /** True for made-up, sample or simulated data. Shown as a label on every view. */
  example: boolean;
}

/** One of the datasets the site ships (datasets.ts). */
export interface BuiltinData {
  source: "builtin";
  datasetId: string;
  /**
   * Fingerprint of the dataset's contents when the maker last chose or checked it.
   * If the site's copy changes, the viewer and the coach say so. Missing in tools
   * made before fingerprints were recorded: then no comparison is made.
   */
  fingerprint?: string;
}

export type DataRef = { source: "none" } | BuiltinData | InlineData;

export type Audience = "newcomer" | "student" | "researcher";

// ─── Shaping the data ────────────────────────────────────────────────────────
// Steps that run in order on the table before any view sees it. Each is plain
// data. The source table is never changed; removing a step undoes it.

export type KeepOp = "is" | "isNot" | "atLeast" | "atMost" | "hasValue";
export type CalcOp = "ratio" | "difference" | "sum" | "product" | "times" | "log10" | "log2";
export type GroupMeasure = "mean" | "median" | "sum" | "min" | "max";

/** Keep only the rows that meet a condition. */
export interface KeepStep { id: string; kind: "keep"; column: string; op: KeepOp; value?: string | number }
/** A new number column worked out from one or two others. */
export interface CalcStep { id: string; kind: "calc"; name: string; op: CalcOp; a: string; b?: string; factor?: number; unit?: string }
/** A new named-groups column from a number column cut at fixed points. */
export interface BinStep { id: string; kind: "bin"; name: string; column: string; cuts: number[]; labels?: string[] }
/** One row per group, with a count and summaries of number columns. */
export interface GroupStep { id: string; kind: "group"; by: string[]; measures: { column: string; measure: GroupMeasure }[] }
/** Leave columns out. */
export interface HideStep { id: string; kind: "hide"; columns: string[] }
/**
 * Bring columns in from one of the site's datasets, matching rows on a shared
 * column (a join). Each row takes the values of the first row of the other
 * dataset whose key matches, ignoring case and spaces at the ends.
 */
export interface JoinStep {
  id: string; kind: "join";
  /** The site dataset to bring columns from. */
  datasetId: string;
  /** Column in the table at this step… */
  on: string;
  /** …matched against this column of the other dataset. */
  otherOn: string;
  /** Columns of the other dataset to bring in. */
  columns: string[];
  /** keep: rows with no match stay, with empty new columns. drop: they are removed. */
  unmatched: "keep" | "drop";
  /** Fingerprint of the other dataset when the maker set the step up. */
  fingerprint?: string;
}

export type PrepStep = KeepStep | CalcStep | BinStep | GroupStep | HideStep | JoinStep;
export type PrepKind = PrepStep["kind"];

export const PREP_NAMES: Record<PrepKind, string> = {
  keep: "Keep some rows",
  calc: "Work out a new column",
  bin: "Sort numbers into ranges",
  group: "Summarise groups",
  hide: "Hide columns",
  join: "Bring in columns from another dataset",
};

/** A filter the visitor can change. */
export type Control =
  | { id: string; kind: "category"; column: string; label: string }
  | { id: string; kind: "range"; column: string; label: string };

/** A labelled line across a chart, such as a quality threshold. */
export interface RefLine {
  axis: "x" | "y";
  value: number;
  label: string;
}

export type Measure = "count" | "mean" | "median" | "sum";

export interface TextBlock { id: string; kind: "text"; heading: string; body: string }
/** "Why this matters": the point of the tool in the maker's words. */
export interface WhyBlock { id: string; kind: "why"; body: string }
export interface ScatterBlock {
  id: string; kind: "scatter"; title: string; x: string; y: string;
  /** A category column: each group gets its own shape and colour. */
  groupBy?: string;
  logX?: boolean; logY?: boolean;
  refLines?: RefLine[];
  /** What to look for, or a question to answer by looking. */
  takeaway?: string;
  /**
   * How to draw it. auto (the default): one mark per row up to 3,000 rows, then a
   * grid that counts the rows in each square. points / grid: always that.
   */
  draw?: "auto" | "points" | "grid";
}
export interface BarsBlock {
  id: string; kind: "bars"; title: string; category: string; measure: Measure;
  /** The number column to summarise. Not used when measure is "count". */
  value?: string;
  takeaway?: string;
}
export interface HistogramBlock { id: string; kind: "histogram"; title: string; column: string; takeaway?: string }
export interface TableBlock { id: string; kind: "table"; title: string; columns?: string[] }
export interface QuizBlock {
  id: string; kind: "quiz"; question: string; options: string[];
  /** Index of the right option. */
  answer: number;
  /** Shown after any answer: why the right option is right. */
  explain: string;
}

export type Block = TextBlock | WhyBlock | ScatterBlock | BarsBlock | HistogramBlock | TableBlock | QuizBlock;
export type BlockKind = Block["kind"];
export type ChartBlock = ScatterBlock | BarsBlock | HistogramBlock;

/**
 * "When the visitor chooses X, show this explanation."
 * is: a category filter is set to exactly `value`.
 * atLeast / atMost: a range filter's lower / upper end has passed `value`.
 */
export interface Rule {
  id: string;
  controlId: string;
  op: "is" | "atLeast" | "atMost";
  value: string | number;
  say: string;
}

export interface UserTool {
  format: typeof TOOL_FORMAT;
  version: typeof TOOL_VERSION;
  id: string;
  title: string;
  /** One sentence: what a visitor will find out. */
  summary: string;
  audience: Audience;
  /** Optional display name. Never an account. */
  author: string;
  origin: { kind: "blank" | "template" | "remix"; fromId?: string; fromTitle?: string };
  data: DataRef;
  /** Steps that shape the data before any view sees it. Missing means none. */
  prepare?: PrepStep[];
  controls: Control[];
  blocks: Block[];
  rules: Rule[];
  updatedAt: string;
}

export const LIMITS = { title: 120, line: 300, body: 4000, blocks: 40, controls: 8, rules: 20, options: 6, rows: 20000, hostedRows: 100000, columns: 60, refLines: 4, steps: 12, cuts: 6, measures: 6, groupBy: 2 } as const;

export const BLOCK_NAMES: Record<BlockKind, string> = {
  text: "Explanation",
  why: "Why this matters",
  scatter: "Scatter plot",
  bars: "Bar chart",
  histogram: "Histogram",
  table: "Table",
  quiz: "Question",
};

let counter = 0;
/** Short unique id. Random where the platform allows, counted otherwise. */
export function newId(prefix: string): string {
  counter += 1;
  const rand = typeof crypto !== "undefined" && "getRandomValues" in crypto ? Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, "0")).join("") : String(Date.now() % 1e8);
  return `${prefix}-${rand}${counter.toString(36)}`;
}

export function blankTool(): UserTool {
  return {
    format: TOOL_FORMAT, version: TOOL_VERSION, id: newId("tool"), title: "", summary: "", audience: "newcomer", author: "",
    origin: { kind: "blank" }, data: { source: "none" }, controls: [], blocks: [], rules: [], updatedAt: new Date().toISOString(),
  };
}

/** A copy to edit, remembering where it came from. */
export function remixTool(tool: UserTool): UserTool {
  const copy: UserTool = JSON.parse(JSON.stringify(tool));
  return { ...copy, id: newId("tool"), author: "", origin: { kind: "remix", fromId: tool.id, fromTitle: tool.title }, updatedAt: new Date().toISOString() };
}

// ─── Reading untrusted input ─────────────────────────────────────────────────
// Share links and files come from anyone. Everything is rebuilt field by field:
// unknown fields are dropped, text is cut to length, numbers must be finite.
// Text is only ever shown as text, so nothing in a tool can run.

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\u0000/g, "").slice(0, max) : "");
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const obj = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** A dataset fingerprint: hex only, so nothing else can travel in it. */
const fingerprintOf = (v: unknown): string => (typeof v === "string" && /^[0-9a-f]{6,64}$/.test(v) ? v : "");
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);

function cleanColumns(v: unknown): ColumnDef[] {
  const seen = new Set<string>();
  const out: ColumnDef[] = [];
  for (const c of arr(v).slice(0, LIMITS.columns)) {
    const o = obj(c);
    const key = o ? str(o.key, 80) : "";
    if (!o || !key || seen.has(key)) continue;
    seen.add(key);
    const col: ColumnDef = { key, label: str(o.label, 80) || key, type: oneOf(o.type, ["number", "category", "text"] as const, "text") };
    const unit = str(o.unit, 24);
    const meaning = str(o.meaning, LIMITS.line);
    if (unit) col.unit = unit;
    if (meaning) col.meaning = meaning;
    out.push(col);
  }
  return out;
}

function cleanData(v: unknown, problems: string[]): DataRef {
  const o = obj(v);
  if (!o) return { source: "none" };
  if (o.source === "builtin") {
    const fp = fingerprintOf(o.fingerprint);
    return { source: "builtin", datasetId: str(o.datasetId, 60), ...(fp ? { fingerprint: fp } : {}) };
  }
  if (o.source !== "inline") return { source: "none" };
  const columns = cleanColumns(o.columns);
  const all = arr(o.rows);
  if (all.length > LIMITS.rows) problems.push(`The data had ${all.length} rows; only the first ${LIMITS.rows} were kept.`);
  const rows: Cell[][] = [];
  for (const r of all.slice(0, LIMITS.rows)) {
    const cells = arr(r);
    rows.push(columns.map((c, i) => {
      const x = cells[i];
      if (c.type === "number") return num(x);
      return typeof x === "string" ? x.slice(0, 200) : typeof x === "number" && Number.isFinite(x) ? String(x) : null;
    }));
  }
  return { source: "inline", name: str(o.name, 80) || "My data", origin: str(o.origin, LIMITS.line), example: o.example === true, columns, rows };
}

function cleanBlock(v: unknown, ids: Set<string>): Block | null {
  const o = obj(v);
  if (!o) return null;
  let id = str(o.id, 40);
  if (!id || ids.has(id)) id = newId("b");
  ids.add(id);
  const takeaway = str(o.takeaway, LIMITS.line);
  const title = str(o.title, LIMITS.title);
  switch (o.kind) {
    case "text": return { id, kind: "text", heading: str(o.heading, LIMITS.title), body: str(o.body, LIMITS.body) };
    case "why": return { id, kind: "why", body: str(o.body, LIMITS.body) };
    case "scatter": {
      const b: ScatterBlock = { id, kind: "scatter", title, x: str(o.x, 80), y: str(o.y, 80) };
      const g = str(o.groupBy, 80);
      if (g) b.groupBy = g;
      if (o.logX === true) b.logX = true;
      if (o.logY === true) b.logY = true;
      if (o.draw === "points" || o.draw === "grid") b.draw = o.draw;
      const lines: RefLine[] = [];
      for (const l of arr(o.refLines).slice(0, LIMITS.refLines)) {
        const lo = obj(l);
        const value = lo ? num(lo.value) : null;
        if (lo && value !== null) lines.push({ axis: lo.axis === "x" ? "x" : "y", value, label: str(lo.label, 60) });
      }
      if (lines.length) b.refLines = lines;
      if (takeaway) b.takeaway = takeaway;
      return b;
    }
    case "bars": {
      const b: BarsBlock = { id, kind: "bars", title, category: str(o.category, 80), measure: oneOf(o.measure, ["count", "mean", "median", "sum"] as const, "count") };
      const value = str(o.value, 80);
      if (value) b.value = value;
      if (takeaway) b.takeaway = takeaway;
      return b;
    }
    case "histogram": {
      const b: HistogramBlock = { id, kind: "histogram", title, column: str(o.column, 80) };
      if (takeaway) b.takeaway = takeaway;
      return b;
    }
    case "table": {
      const b: TableBlock = { id, kind: "table", title };
      const cols = arr(o.columns).map((c) => str(c, 80)).filter(Boolean).slice(0, LIMITS.columns);
      if (cols.length) b.columns = cols;
      return b;
    }
    case "quiz": {
      const options = arr(o.options).map((x) => str(x, LIMITS.line)).slice(0, LIMITS.options);
      const answer = num(o.answer);
      return { id, kind: "quiz", question: str(o.question, LIMITS.line), options, answer: answer !== null && Number.isInteger(answer) && answer >= 0 && answer < options.length ? answer : 0, explain: str(o.explain, LIMITS.body) };
    }
    default: return null;
  }
}

function cleanStep(v: unknown, ids: Set<string>): PrepStep | null {
  const o = obj(v);
  if (!o) return null;
  let id = str(o.id, 40);
  if (!id || ids.has(id)) id = newId("p");
  ids.add(id);
  const col = (x: unknown) => str(x, 80);
  switch (o.kind) {
    case "keep": {
      const s: KeepStep = { id, kind: "keep", column: col(o.column), op: oneOf(o.op, ["is", "isNot", "atLeast", "atMost", "hasValue"] as const, "hasValue") };
      const value = typeof o.value === "number" ? num(o.value) : str(o.value, 200);
      if (value !== null && s.op !== "hasValue") s.value = value;
      return s;
    }
    case "calc": {
      const s: CalcStep = { id, kind: "calc", name: str(o.name, 80), op: oneOf(o.op, ["ratio", "difference", "sum", "product", "times", "log10", "log2"] as const, "ratio"), a: col(o.a) };
      const b = col(o.b);
      const factor = num(o.factor);
      const unit = str(o.unit, 24);
      if (b) s.b = b;
      if (factor !== null) s.factor = factor;
      if (unit) s.unit = unit;
      return s;
    }
    case "bin": {
      const cuts = arr(o.cuts).map(num).filter((x): x is number => x !== null).slice(0, LIMITS.cuts).sort((a, b) => a - b);
      const s: BinStep = { id, kind: "bin", name: str(o.name, 80), column: col(o.column), cuts: [...new Set(cuts)] };
      const labels = arr(o.labels).map((x) => str(x, 60)).slice(0, LIMITS.cuts + 1);
      if (labels.some(Boolean)) s.labels = labels;
      return s;
    }
    case "group": {
      const by = arr(o.by).map(col).filter(Boolean).slice(0, LIMITS.groupBy);
      const measures: GroupStep["measures"] = [];
      for (const m of arr(o.measures).slice(0, LIMITS.measures)) {
        const mo = obj(m);
        if (mo && col(mo.column)) measures.push({ column: col(mo.column), measure: oneOf(mo.measure, ["mean", "median", "sum", "min", "max"] as const, "mean") });
      }
      return { id, kind: "group", by, measures };
    }
    case "hide": return { id, kind: "hide", columns: arr(o.columns).map(col).filter(Boolean).slice(0, LIMITS.columns) };
    case "join": {
      const s: JoinStep = { id, kind: "join", datasetId: str(o.datasetId, 60), on: col(o.on), otherOn: col(o.otherOn), columns: [...new Set(arr(o.columns).map(col).filter(Boolean))].slice(0, LIMITS.columns), unmatched: o.unmatched === "drop" ? "drop" : "keep" };
      const fp = fingerprintOf(o.fingerprint);
      if (fp) s.fingerprint = fp;
      return s;
    }
    default: return null;
  }
}

export interface ReadResult {
  tool: UserTool | null;
  /** Plain sentences about anything that was dropped or changed. */
  problems: string[];
}

/** Rebuilds a tool from anything (a parsed link, a file, old storage). Returns null if it is not a tool at all. */
export function readTool(input: unknown): ReadResult {
  const problems: string[] = [];
  const o = obj(input);
  if (!o || o.format !== TOOL_FORMAT) return { tool: null, problems: ["This is not a LogueBio tool file."] };
  if (typeof o.version !== "number" || o.version > TOOL_VERSION) return { tool: null, problems: ["This tool was made with a newer version of Create than this one can read."] };
  const ids = new Set<string>();
  const blocks: Block[] = [];
  const rawBlocks = arr(o.blocks);
  for (const b of rawBlocks.slice(0, LIMITS.blocks)) {
    const clean = cleanBlock(b, ids);
    if (clean) blocks.push(clean);
  }
  if (blocks.length < rawBlocks.length) problems.push(`${rawBlocks.length - blocks.length} part(s) of the tool could not be read and were left out.`);
  const controls: Control[] = [];
  for (const c of arr(o.controls).slice(0, LIMITS.controls)) {
    const co = obj(c);
    const column = co ? str(co.column, 80) : "";
    if (!co || !column) continue;
    let id = str(co.id, 40);
    if (!id || ids.has(id)) id = newId("c");
    ids.add(id);
    controls.push({ id, kind: co.kind === "range" ? "range" : "category", column, label: str(co.label, 80) });
  }
  const prepare: PrepStep[] = [];
  const rawSteps = arr(o.prepare);
  for (const p of rawSteps.slice(0, LIMITS.steps)) {
    const clean = cleanStep(p, ids);
    if (clean) prepare.push(clean);
  }
  if (prepare.length < rawSteps.length) problems.push(`${rawSteps.length - prepare.length} step(s) shaping the data could not be read and were left out.`);
  const rules: Rule[] = [];
  for (const r of arr(o.rules).slice(0, LIMITS.rules)) {
    const ro = obj(r);
    if (!ro) continue;
    const controlId = str(ro.controlId, 40);
    const value = typeof ro.value === "number" ? num(ro.value) : str(ro.value, 200);
    if (!controls.some((c) => c.id === controlId) || value === null) continue;
    let id = str(ro.id, 40);
    if (!id || ids.has(id)) id = newId("r");
    ids.add(id);
    rules.push({ id, controlId, op: oneOf(ro.op, ["is", "atLeast", "atMost"] as const, "is"), value, say: str(ro.say, LIMITS.body) });
  }
  const origin = obj(o.origin);
  const tool: UserTool = {
    format: TOOL_FORMAT, version: TOOL_VERSION,
    id: str(o.id, 60) || newId("tool"),
    title: str(o.title, LIMITS.title), summary: str(o.summary, LIMITS.line),
    audience: oneOf(o.audience, ["newcomer", "student", "researcher"] as const, "newcomer"),
    author: str(o.author, 60),
    origin: { kind: oneOf(origin?.kind, ["blank", "template", "remix"] as const, "blank"), ...(origin && str(origin.fromId, 60) ? { fromId: str(origin.fromId, 60) } : {}), ...(origin && str(origin.fromTitle, LIMITS.title) ? { fromTitle: str(origin.fromTitle, LIMITS.title) } : {}) },
    data: cleanData(o.data, problems), ...(prepare.length ? { prepare } : {}), controls, blocks, rules,
    updatedAt: str(o.updatedAt, 40) || new Date().toISOString(),
  };
  return { tool, problems };
}

export function isChart(b: Block): b is ChartBlock {
  return b.kind === "scatter" || b.kind === "bars" || b.kind === "histogram";
}

/** What a block is called in lists: its own title where it has one. */
export function blockLabel(b: Block): string {
  const own = b.kind === "text" ? b.heading : b.kind === "why" ? "" : b.kind === "quiz" ? b.question : b.title;
  return own ? `${BLOCK_NAMES[b.kind]}: ${own}` : BLOCK_NAMES[b.kind];
}
