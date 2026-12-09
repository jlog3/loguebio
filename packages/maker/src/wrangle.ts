// Shaping the data: a tool's `prepare` steps, run in order on the table before
// any view, filter or coach note sees it. Every step reports what it did in one
// plain sentence, with row counts, so a visitor can follow exactly how the data
// they are looking at was made. The source table is never changed.

import { columnIndex, fmt, maxOf, mean, median, minOf } from "./data";
import { changedSince, datasetsVersion, datasetState, findDataset, resolveData, type DatasetInfo, type ResolvedData } from "./datasets";
import type { BinStep, CalcStep, Cell, ColumnDef, GroupMeasure, GroupStep, HideStep, JoinStep, KeepStep, PrepStep, Table, UserTool } from "./model";

export interface StepReport {
  stepId: string;
  /** What the step did, in one sentence, for the builder and for visitors. */
  sentence: string;
  /** The table the step received: editors offer its columns and values. */
  input: Table;
  rowsBefore: number;
  rowsAfter: number;
  /** Set when the step could not run. The step is then skipped, so later steps still see a table. */
  problem?: string;
  /** Join steps: how many rows found a match in the other dataset. */
  matched?: number;
}

/** How a join step finds another dataset's values: its table, or why it has none. */
export type DatasetLookup = (id: string) => { info: DatasetInfo; table: Table } | "loading" | "missing" | "failed";

/** Looks datasets up in the site's catalogue. */
export const catalogLookup: DatasetLookup = (id) => {
  const d = findDataset(id);
  if (d) return { info: d, table: d.table };
  const st = datasetState(id);
  return st === "unknown" ? "missing" : st === "failed" ? "failed" : "loading";
};

/** How join keys are compared: as text, ignoring case and spaces at the ends. */
export const joinKey = (v: Cell): string | null => {
  if (v === null) return null;
  const k = String(v).trim().toLowerCase();
  return k ? k : null;
};

/** "AnimalTraits" from "AnimalTraits: body mass, metabolic rate and brain size". */
const shortTitle = (title: string) => (title.split(/[:(]/)[0].trim() || title).slice(0, 40);

export interface Prepared {
  table: Table;
  reports: StepReport[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const withUnit = (v: number, c?: ColumnDef) => `${fmt(v)}${c?.unit ? ` ${c.unit}` : ""}`;

/** The names a bin step gives its ranges: the maker's own where given, otherwise worked out from the cuts. */
export function binLabels(step: Pick<BinStep, "cuts" | "labels">, unit?: string): string[] {
  const u = unit ? ` ${unit}` : "";
  const cuts = step.cuts;
  const auto = cuts.length === 0
    ? ["All values"]
    : [`Below ${fmt(cuts[0])}${u}`, ...cuts.slice(1).map((c, i) => `${fmt(cuts[i])} to under ${fmt(c)}${u}`), `${fmt(cuts[cuts.length - 1])}${u} or more`];
  return auto.map((a, i) => step.labels?.[i]?.trim() || a);
}

export const CALC_WORDS: Record<CalcStep["op"], { name: string; binary: boolean }> = {
  ratio: { name: "first divided by second", binary: true },
  difference: { name: "first minus second", binary: true },
  sum: { name: "first plus second", binary: true },
  product: { name: "first times second", binary: true },
  times: { name: "first times a fixed number", binary: false },
  log10: { name: "log10 of the first (how many tenfolds)", binary: false },
  log2: { name: "log2 of the first (how many doublings)", binary: false },
};

export const MEASURE_WORDS: Record<GroupMeasure, string> = { mean: "Mean", median: "Median", sum: "Total", min: "Smallest", max: "Largest" };

function keep(t: Table, s: KeepStep): Omit<StepReport, "stepId" | "input" | "rowsBefore"> & { table?: Table } {
  const i = columnIndex(t, s.column);
  const c = t.columns[i];
  if (!c) return { sentence: "Keep some rows.", rowsAfter: t.rows.length, problem: s.column ? `The column "${s.column}" is not in the data at this step.` : "Choose a column to test." };
  const v = s.value;
  let test: (x: Cell) => boolean;
  let words: string;
  if (s.op === "hasValue") { test = (x) => x !== null; words = `${c.label} has a value`; }
  else if (s.op === "atLeast" || s.op === "atMost") {
    if (typeof v !== "number") return { sentence: "Keep some rows.", rowsAfter: t.rows.length, problem: "Enter the number to compare with." };
    if (c.type !== "number") return { sentence: "Keep some rows.", rowsAfter: t.rows.length, problem: `"${c.label}" holds names, so it cannot be compared as a number.` };
    test = s.op === "atLeast" ? (x) => typeof x === "number" && x >= v : (x) => typeof x === "number" && x <= v;
    words = `${c.label} is at ${s.op === "atLeast" ? "least" : "most"} ${withUnit(v, c)}`;
  } else {
    if (v === undefined || v === "") return { sentence: "Keep some rows.", rowsAfter: t.rows.length, problem: "Choose the value to look for." };
    const want = String(v);
    test = s.op === "is" ? (x) => x !== null && String(x) === want : (x) => x === null || String(x) !== want;
    words = `${c.label} is ${s.op === "is" ? "" : "not "}“${want}”`;
  }
  const rows = t.rows.filter((r) => test(r[i]));
  return { table: { columns: t.columns, rows }, rowsAfter: rows.length, sentence: `Kept the rows where ${words}: ${plural(rows.length, "row")} of ${t.rows.length.toLocaleString("en-US")}.` };
}

function calc(t: Table, s: CalcStep): Omit<StepReport, "stepId" | "input" | "rowsBefore"> & { table?: Table } {
  const fail = (problem: string) => ({ sentence: "Work out a new column.", rowsAfter: t.rows.length, problem });
  const name = s.name.trim();
  if (!name) return fail("Give the new column a name.");
  const ai = columnIndex(t, s.a);
  const A = t.columns[ai];
  if (!A) return fail(s.a ? `The column "${s.a}" is not in the data at this step.` : "Choose the column to work from.");
  if (A.type !== "number") return fail(`"${A.label}" holds names, not numbers.`);
  const binary = CALC_WORDS[s.op].binary;
  const bi = binary ? columnIndex(t, s.b) : -1;
  const B = binary ? t.columns[bi] : undefined;
  if (binary && !B) return fail(s.b ? `The column "${s.b}" is not in the data at this step.` : "Choose the second column.");
  if (B && B.type !== "number") return fail(`"${B.label}" holds names, not numbers.`);
  if (s.op === "times" && (s.factor === undefined || !Number.isFinite(s.factor))) return fail("Enter the number to multiply by.");
  let undefinedCount = 0;
  const f = (r: Cell[]): Cell => {
    const a = r[ai];
    const b = B ? r[bi] : null;
    if (typeof a !== "number" || (B && typeof b !== "number")) return null;
    let out: number;
    switch (s.op) {
      case "ratio": out = (b as number) === 0 ? NaN : a / (b as number); break;
      case "difference": out = a - (b as number); break;
      case "sum": out = a + (b as number); break;
      case "product": out = a * (b as number); break;
      case "times": out = a * (s.factor as number); break;
      case "log10": out = a > 0 ? Math.log10(a) : NaN; break;
      case "log2": out = a > 0 ? Math.log2(a) : NaN; break;
    }
    if (!Number.isFinite(out)) { undefinedCount++; return null; }
    return out;
  };
  const rows = t.rows.map((r) => [...r, f(r)]);
  const how = {
    ratio: `${A.label} divided by ${B?.label}`, difference: `${A.label} minus ${B?.label}`, sum: `${A.label} plus ${B?.label}`, product: `${A.label} times ${B?.label}`,
    times: `${A.label} times ${fmt(s.factor ?? NaN)}`, log10: `log10 of ${A.label} (how many tenfolds)`, log2: `log2 of ${A.label} (how many doublings)`,
  }[s.op];
  const column: ColumnDef = { key: s.id, label: name, type: "number", meaning: `Worked out as ${how}.` };
  if (s.unit?.trim()) column.unit = s.unit.trim();
  const why = s.op === "ratio" ? "dividing by zero" : "a log of zero or a negative number";
  const note = undefinedCount ? ` ${plural(undefinedCount, "row")} would need ${why}, which has no answer, so ${undefinedCount === 1 ? "it is" : "they are"} left empty.` : "";
  return { table: { columns: [...t.columns, column], rows }, rowsAfter: rows.length, sentence: `Added “${name}”, worked out as ${how}.${note}` };
}

function bin(t: Table, s: BinStep): Omit<StepReport, "stepId" | "input" | "rowsBefore"> & { table?: Table } {
  const fail = (problem: string) => ({ sentence: "Sort numbers into ranges.", rowsAfter: t.rows.length, problem });
  const name = s.name.trim();
  if (!name) return fail("Give the new column a name.");
  const i = columnIndex(t, s.column);
  const c = t.columns[i];
  if (!c) return fail(s.column ? `The column "${s.column}" is not in the data at this step.` : "Choose the column to sort.");
  if (c.type !== "number") return fail(`"${c.label}" holds names, not numbers.`);
  if (!s.cuts.length) return fail("Enter at least one number to cut at.");
  const labels = binLabels(s, c.unit);
  if (new Set(labels).size !== labels.length) return fail("Two ranges have the same name. Give each its own.");
  const place = (v: number) => { let k = 0; while (k < s.cuts.length && v >= s.cuts[k]) k++; return labels[k]; };
  const rows = t.rows.map((r) => [...r, typeof r[i] === "number" ? place(r[i] as number) : null]);
  const counts = labels.map((l) => rows.filter((r) => r[r.length - 1] === l).length);
  const column: ColumnDef = { key: s.id, label: name, type: "category", meaning: `${c.label} sorted into ${labels.length} ranges: ${labels.join("; ")}.` };
  return { table: { columns: [...t.columns, column], rows }, rowsAfter: rows.length, sentence: `Added “${name}”, sorting ${c.label} into ${labels.map((l, k) => `${l} (${counts[k]})`).join(", ")}.` };
}

const NO_VALUE = "No value recorded";

function group(t: Table, s: GroupStep): Omit<StepReport, "stepId" | "input" | "rowsBefore"> & { table?: Table } {
  const fail = (problem: string) => ({ sentence: "Summarise groups.", rowsAfter: t.rows.length, problem });
  if (!s.by.length) return fail("Choose what to group by.");
  const byIdx = s.by.map((k) => columnIndex(t, k));
  const lost = s.by.find((k, n) => byIdx[n] < 0);
  if (lost) return fail(`The column "${lost}" is not in the data at this step.`);
  const byCols = byIdx.map((k) => t.columns[k]);
  const ms = s.measures.map((m) => ({ ...m, i: columnIndex(t, m.column) }));
  const badM = ms.find((m) => m.i < 0 || t.columns[m.i].type !== "number");
  if (badM) return fail(badM.i < 0 ? `The column "${badM.column}" is not in the data at this step.` : `"${t.columns[badM.i].label}" holds names, so it cannot be summarised as a number.`);
  const groups = new Map<string, { keys: Cell[]; rows: Cell[][] }>();
  for (const r of t.rows) {
    const keys = byIdx.map((k) => (r[k] === null ? NO_VALUE : r[k]));
    const id = JSON.stringify(keys);
    const g = groups.get(id) ?? { keys, rows: [] };
    g.rows.push(r);
    groups.set(id, g);
  }
  const ordered = [...groups.values()].sort((a, b) => {
    for (let k = 0; k < a.keys.length; k++) {
      const x = a.keys[k], y = b.keys[k];
      const d = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
      if (d) return d;
    }
    return 0;
  });
  const summarise = (xs: number[], m: GroupMeasure): Cell => {
    if (!xs.length) return null;
    switch (m) {
      case "mean": return mean(xs);
      case "median": return median(xs);
      case "sum": return xs.reduce((a, b) => a + b, 0);
      case "min": return minOf(xs);
      case "max": return maxOf(xs);
    }
  };
  const columns: ColumnDef[] = [
    ...byCols.map((c) => ({ ...c, type: c.type === "number" ? ("category" as const) : c.type })),
    { key: `${s.id}:count`, label: "Number of rows", type: "number", meaning: "How many rows of the table before this step fell in this group." },
    ...ms.map((m): ColumnDef => {
      const c = t.columns[m.i];
      const def: ColumnDef = { key: `${s.id}:${m.measure}:${c.key}`, label: `${MEASURE_WORDS[m.measure]} ${c.label}`, type: "number", meaning: `The ${MEASURE_WORDS[m.measure].toLowerCase()} of ${c.label} across the rows in each group, leaving out rows with no value.` };
      if (c.unit) def.unit = c.unit;
      return def;
    }),
  ];
  const rows = ordered.map((g) => [
    ...g.keys.map((k) => (typeof k === "number" ? String(k) : k)),
    g.rows.length,
    ...ms.map((m) => summarise(g.rows.map((r) => r[m.i]).filter((x): x is number => typeof x === "number"), m.measure)),
  ]);
  const what = byCols.map((c) => c.label).join(" and ");
  const small = ordered.filter((g) => g.rows.length < 5).length;
  const warn = small ? ` ${plural(small, "group")} ${small === 1 ? "has" : "have"} fewer than 5 rows, so ${small === 1 ? "its summary" : "their summaries"} could change a lot with more data.` : "";
  const listed = ["the number of rows", ...ms.map((m) => `the ${MEASURE_WORDS[m.measure].toLowerCase()} ${t.columns[m.i].label}`)];
  const shows = listed.length === 1 ? listed[0] : `${listed.slice(0, -1).join(", ")} and ${listed[listed.length - 1]}`;
  return { table: { columns, rows }, rowsAfter: rows.length, sentence: `Grouped ${plural(t.rows.length, "row")} by ${what}, showing ${shows} in each. Each row is now one group (${plural(rows.length, "group")}), so charts after this step show groups, not the original rows.${warn}` };
}

function hide(t: Table, s: HideStep): Omit<StepReport, "stepId" | "input" | "rowsBefore"> & { table?: Table } {
  const gone = new Set(s.columns.filter((k) => columnIndex(t, k) >= 0));
  if (!gone.size) return { sentence: "Hide columns.", rowsAfter: t.rows.length, problem: "Choose at least one column to hide." };
  if (gone.size >= t.columns.length) return { sentence: "Hide columns.", rowsAfter: t.rows.length, problem: "At least one column has to stay." };
  const keepIdx = t.columns.map((c, i) => (gone.has(c.key) ? -1 : i)).filter((i) => i >= 0);
  const names = t.columns.filter((c) => gone.has(c.key)).map((c) => c.label);
  return { table: { columns: keepIdx.map((i) => t.columns[i]), rows: t.rows.map((r) => keepIdx.map((i) => r[i])) }, rowsAfter: t.rows.length, sentence: `Hid ${names.join(", ")}.` };
}

function join(t: Table, s: JoinStep, lookup: DatasetLookup): Omit<StepReport, "stepId" | "input" | "rowsBefore"> & { table?: Table } {
  const fail = (problem: string) => ({ sentence: "Bring in columns from another dataset.", rowsAfter: t.rows.length, problem });
  if (!s.datasetId) return fail("Choose the dataset to bring columns from.");
  const other = lookup(s.datasetId);
  if (other === "missing") return fail(`This site has no dataset called "${s.datasetId}".`);
  if (other === "failed") return fail("The other dataset could not be fetched. Check your connection and reload the page.");
  if (other === "loading") return fail("The other dataset is still being fetched.");
  const ai = columnIndex(t, s.on);
  const A = t.columns[ai];
  if (!A) return fail(s.on ? `The column "${s.on}" is not in the data at this step.` : "Choose the column to match on in your data.");
  const o = other.table;
  const bi = columnIndex(o, s.otherOn);
  const B = o.columns[bi];
  if (!B) return fail(s.otherOn ? `“${other.info.title}” has no column "${s.otherOn}".` : `Choose the column to match on in “${other.info.title}”.`);
  const bring = s.columns.map((k) => columnIndex(o, k)).filter((i) => i >= 0 && i !== bi);
  if (!bring.length) return fail(`Choose at least one column to bring in from “${other.info.title}”.`);

  const index = new Map<string, Cell[]>();
  let repeated = 0;
  for (const r of o.rows) {
    const k = joinKey(r[bi]);
    if (k === null) continue;
    if (index.has(k)) repeated++;
    else index.set(k, r);
  }
  const short = shortTitle(other.info.title);
  const taken = new Set(t.columns.map((c) => c.label.toLowerCase()));
  const columns: ColumnDef[] = bring.map((i) => {
    const c = o.columns[i];
    const label = taken.has(c.label.toLowerCase()) ? `${c.label} (${short})` : c.label;
    taken.add(label.toLowerCase());
    const def: ColumnDef = { key: `${s.id}:${c.key}`, label, type: c.type, meaning: `${c.meaning ? `${c.meaning} ` : ""}From “${other.info.title}”, matched on ${A.label} = ${B.label}.` };
    if (c.unit) def.unit = c.unit;
    return def;
  });
  let matched = 0;
  const rows: Cell[][] = [];
  for (const r of t.rows) {
    const k = joinKey(r[ai]);
    const hit = k === null ? undefined : index.get(k);
    if (hit) matched++;
    else if (s.unmatched === "drop") continue;
    rows.push([...r, ...bring.map((i) => (hit ? hit[i] : null))]);
  }
  const missed = t.rows.length - matched;
  const names = columns.map((c) => c.label);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const rest = !missed ? "" : s.unmatched === "drop"
    ? ` The ${plural(missed, "row")} with no match ${missed === 1 ? "was" : "were"} removed.`
    : ` The ${plural(missed, "row")} with no match ${missed === 1 ? "has" : "have"} empty values in the new columns.`;
  const dup = repeated ? ` ${plural(repeated, "row")} of “${short}” repeat a ${B.label} already seen; only the first row for each was used.` : "";
  return {
    table: { columns: [...t.columns, ...columns], rows }, rowsAfter: rows.length, matched,
    sentence: `Brought in ${list} from “${other.info.title}”, matching ${A.label} with its ${B.label}: ${matched.toLocaleString("en-US")} of ${plural(t.rows.length, "row")} found a match.${rest}${dup}`,
  };
}

/**
 * The pair of name columns (one in each table) whose values overlap most, and
 * how many rows of the first table it matches. Number columns are left out:
 * matching on a measurement is almost never meant.
 */
export function bestMatch(mine: Table, other: Table): { on: string; otherOn: string; rows: number } | null {
  let best: { on: string; otherOn: string; rows: number } | null = null;
  const keysOf = (t: Table, i: number) => new Set(t.rows.map((r) => joinKey(r[i])).filter((k): k is string => k !== null));
  const theirs = other.columns.map((c, i) => (c.type === "number" ? null : keysOf(other, i)));
  mine.columns.forEach((c, i) => {
    if (c.type === "number") return;
    theirs.forEach((set, j) => {
      if (!set) return;
      const rows = mine.rows.filter((r) => { const k = joinKey(r[i]); return k !== null && set.has(k); }).length;
      if (rows > (best?.rows ?? 0)) best = { on: c.key, otherOn: other.columns[j].key, rows };
    });
  });
  return best;
}

const noLookup: DatasetLookup = () => "missing";

/** Runs the steps in order. A step that cannot run is reported and skipped. Join steps find other datasets through `lookup`. */
export function prepareTable(table: Table, steps: PrepStep[] = [], lookup: DatasetLookup = noLookup): Prepared {
  let t = table;
  const reports: StepReport[] = [];
  for (const s of steps) {
    const r = s.kind === "keep" ? keep(t, s) : s.kind === "calc" ? calc(t, s) : s.kind === "bin" ? bin(t, s) : s.kind === "group" ? group(t, s) : s.kind === "join" ? join(t, s, lookup) : hide(t, s);
    reports.push({ stepId: s.id, sentence: r.sentence, input: t, rowsBefore: t.rows.length, rowsAfter: r.problem ? t.rows.length : r.rowsAfter, ...(r.problem ? { problem: r.problem } : {}), ...("matched" in r && r.matched !== undefined && !r.problem ? { matched: r.matched } : {}) });
    if (!r.problem && r.table) t = r.table;
  }
  return { table: t, reports };
}

// One cached result per source table, so the preview, the coach and every
// view share a single run of the steps. The catalogue's version is part of the
// key because a join step's other dataset may arrive later.
const memo = new WeakMap<Table, { steps: PrepStep[] | undefined; version: number; out: ResolvedData }>();

/** The site datasets a tool's join steps bring columns from. */
export function joinedDatasetIds(tool: Pick<UserTool, "prepare">): string[] {
  return [...new Set((tool.prepare ?? []).flatMap((s) => (s.kind === "join" && s.datasetId ? [s.datasetId] : [])))];
}

/** The data a tool's views see: its dataset, after its shaping steps. */
export function toolData(tool: Pick<UserTool, "data" | "prepare">, resolved: ResolvedData = resolveData(tool.data), lookup: DatasetLookup = catalogLookup): ResolvedData {
  const steps = tool.prepare;
  if (!steps?.length || resolved.loading || resolved.missing) return resolved;
  // Wait for every dataset a join needs, so a half-built table is never shown.
  if (steps.some((s) => s.kind === "join" && s.datasetId && lookup(s.datasetId) === "loading")) return { ...resolved, loading: true };
  const version = datasetsVersion();
  const hit = memo.get(resolved.table);
  if (hit && hit.steps === steps && hit.version === version && hit.out.name === resolved.name) return hit.out;
  const { table, reports } = prepareTable(resolved.table, steps, lookup);
  const joined: DatasetInfo[] = [];
  const changed = [...(resolved.changed ?? [])];
  for (const s of steps) {
    if (s.kind !== "join" || reports.find((r) => r.stepId === s.id)?.problem) continue;
    const got = lookup(s.datasetId);
    if (typeof got !== "object" || joined.some((j) => j.id === got.info.id)) continue;
    joined.push(got.info);
    const note = changedSince(s.datasetId, s.fingerprint);
    if (note && !changed.includes(note)) changed.push(note);
  }
  const out: ResolvedData = {
    ...resolved, table, sourceTable: resolved.table, prep: reports,
    example: resolved.example || joined.some((j) => j.example),
    ...(joined.length ? { joined } : {}), ...(changed.length ? { changed } : {}),
  };
  memo.set(resolved.table, { steps, version, out });
  return out;
}

/** Plain-language account of the shaping, for "About the data" and exported files. */
export function prepSentences(data: ResolvedData): string[] {
  return (data.prep ?? []).filter((r) => !r.problem).map((r) => r.sentence);
}
