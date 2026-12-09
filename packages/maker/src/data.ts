// Reading tables (CSV, TSV, JSON), working out what each column is, and the
// statistics every view and description is built from.

import { LIMITS, type Cell, type ColumnDef, type ColumnType, type Table } from "./model";

// ─── Parsing ─────────────────────────────────────────────────────────────────

export interface ParsedTable {
  table: Table;
  format: "csv" | "tsv" | "semicolon" | "json";
  /** Plain sentences about anything odd: ragged rows, rows cut off, empty columns. */
  notes: string[];
}

const MISSING = new Set(["", "na", "n/a", "nan", "null", "none", "-", "--", "?", "."]);

function splitDelimited(text: string, delim: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === delim) { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      rows.push(row); row = [];
    } else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

function countOutsideQuotes(line: string, ch: string): number {
  let n = 0;
  let q = false;
  for (const c of line) { if (c === '"') q = !q; else if (c === ch && !q) n++; }
  return n;
}

function toNumber(s: string): number | null {
  const t = s.trim();
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

function uniqueKeys(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((raw, i) => {
    const base = raw.trim() || `Column ${i + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base} (${n})`;
  });
}

/** Works out each column's type from its values and converts the cells. */
export function typeColumns(header: string[], raw: (string | number | null)[][], notes: string[] = []): Table {
  const keys = uniqueKeys(header).slice(0, LIMITS.columns);
  if (header.length > LIMITS.columns) notes.push(`Only the first ${LIMITS.columns} of ${header.length} columns were kept.`);
  const columns: ColumnDef[] = [];
  const cols: Cell[][] = [];
  keys.forEach((key, ci) => {
    const values = raw.map((r) => {
      const v = r[ci];
      if (v === null || v === undefined) return null;
      if (typeof v === "number") return Number.isFinite(v) ? v : null;
      return MISSING.has(String(v).trim().toLowerCase()) ? null : String(v).trim();
    });
    const present = values.filter((v) => v !== null);
    const numeric = present.map((v) => (typeof v === "number" ? v : toNumber(v as string)));
    const numericShare = present.length ? numeric.filter((v) => v !== null).length / present.length : 0;
    let type: ColumnType;
    if (present.length > 0 && numericShare >= 0.9) {
      type = "number";
      const dropped = numeric.filter((v) => v === null).length;
      if (dropped) notes.push(`"${key}": ${dropped} value(s) were not numbers and are treated as missing.`);
      let k = 0;
      cols.push(values.map((v) => (v === null ? null : numeric[k++])));
    } else {
      const distinct = new Set(present.map(String)).size;
      // Named groups repeat. A column where every value is different (species names, IDs) labels rows instead.
      const repeats = distinct < present.length || present.length <= 2;
      type = repeats && distinct <= 30 && (present.length <= 12 || distinct <= present.length * 0.6) ? "category" : "text";
      cols.push(values.map((v) => (v === null ? null : String(v).slice(0, 200))));
    }
    if (!present.length) notes.push(`"${key}" has no values.`);
    columns.push({ key, label: key.replace(/_/g, " "), type });
  });
  const rows = raw.map((_, ri) => cols.map((c) => c[ri]));
  return { columns, rows };
}

/** Reads pasted or uploaded text. Throws a plain-language Error when nothing usable is found. */
export function parseTable(text: string, maxRows: number = LIMITS.rows): ParsedTable {
  const clean = text.replace(/^﻿/, "");
  const trimmed = clean.trim();
  if (!trimmed) throw new Error("The file is empty.");
  const notes: string[] = [];
  if (trimmed[0] === "[" || trimmed[0] === "{") {
    let json: unknown;
    try { json = JSON.parse(trimmed); } catch { throw new Error("This looks like JSON but could not be read. Check for a missing bracket or comma."); }
    const list = Array.isArray(json) ? json : json && typeof json === "object" && Array.isArray((json as { rows?: unknown }).rows) ? (json as { rows: unknown[] }).rows : null;
    if (!list || !list.length) throw new Error("JSON data needs to be a list of records, for example [{\"name\": \"A\", \"length\": 12}].");
    let header: string[];
    let raw: (string | number | null)[][];
    if (list.every((r) => Array.isArray(r))) {
      const declared = (json as { columns?: unknown }).columns;
      const rowsAll = list as unknown[][];
      header = Array.isArray(declared) ? declared.map((c) => (typeof c === "string" ? c : c && typeof c === "object" ? String((c as { key?: unknown }).key ?? "") : String(c))) : rowsAll[0].map(String);
      raw = (Array.isArray(declared) ? rowsAll : rowsAll.slice(1)).map((r) => r.map((v) => (typeof v === "number" || typeof v === "string" ? v : v === null || v === undefined ? null : String(v))));
    } else {
      const records = list.filter((r): r is Record<string, unknown> => r !== null && typeof r === "object" && !Array.isArray(r));
      if (!records.length) throw new Error("JSON data needs to be a list of records, for example [{\"name\": \"A\", \"length\": 12}].");
      header = [];
      for (const r of records) for (const k of Object.keys(r)) if (!header.includes(k)) header.push(k);
      raw = records.map((r) => header.map((k) => { const v = r[k]; return typeof v === "number" || typeof v === "string" ? v : v === null || v === undefined ? null : typeof v === "boolean" ? (v ? "yes" : "no") : JSON.stringify(v); }));
    }
    if (raw.length > maxRows) { notes.push(`Only the first ${maxRows.toLocaleString("en-US")} of ${raw.length.toLocaleString("en-US")} rows were kept.`); raw = raw.slice(0, maxRows); }
    return { table: typeColumns(header, raw, notes), format: "json", notes };
  }
  const firstLine = clean.split(/\r?\n/).find((l) => l.trim() !== "") ?? "";
  const counts = { "\t": countOutsideQuotes(firstLine, "\t"), ",": countOutsideQuotes(firstLine, ","), ";": countOutsideQuotes(firstLine, ";") };
  const delim = counts["\t"] > 0 && counts["\t"] >= counts[","] ? "\t" : counts[","] >= counts[";"] && counts[","] > 0 ? "," : counts[";"] > 0 ? ";" : ",";
  const grid = splitDelimited(clean, delim);
  if (grid.length < 2) throw new Error("A table needs a first row of column names and at least one row of values.");
  const header = grid[0];
  if (header.length < 2 && grid.length < 3) throw new Error("Only one column was found. Columns should be separated by commas or tabs.");
  let body = grid.slice(1);
  const ragged = body.filter((r) => r.length !== header.length).length;
  if (ragged) notes.push(`${ragged} row(s) had a different number of values from the column names; missing values were left empty and extras ignored.`);
  if (body.length > maxRows) { notes.push(`Only the first ${maxRows.toLocaleString("en-US")} of ${body.length.toLocaleString("en-US")} rows were kept.`); body = body.slice(0, maxRows); }
  const raw = body.map((r) => header.map((_, i) => (i < r.length ? r[i] : null)));
  return { table: typeColumns(header, raw, notes), format: delim === "\t" ? "tsv" : delim === ";" ? "semicolon" : "csv", notes };
}

/** A table as CSV text, with optional comment lines first (each starts with #). */
export function toCsv(table: Table, comments: string[] = []): string {
  const esc = (v: Cell) => { if (v === null) return ""; const s = String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = comments.map((c) => `# ${c}`);
  lines.push(table.columns.map((c) => esc(c.unit ? `${c.label} (${c.unit})` : c.label)).join(","));
  for (const r of table.rows) lines.push(r.map(esc).join(","));
  return lines.join("\n") + "\n";
}

// ─── Statistics ──────────────────────────────────────────────────────────────

/** Smallest value, without spreading the array into arguments (which fails on very large tables). NaN when empty. */
export function minOf(xs: readonly number[]): number { if (!xs.length) return NaN; let m = Infinity; for (const x of xs) if (x < m) m = x; return m; }
/** Largest value; see minOf. */
export function maxOf(xs: readonly number[]): number { if (!xs.length) return NaN; let m = -Infinity; for (const x of xs) if (x > m) m = x; return m; }

export function mean(xs: number[]): number { return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN; }

/** Linear-interpolated quantile of sorted or unsorted values (the common "type 7" rule). */
export function quantile(xs: number[], q: number): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
export const median = (xs: number[]): number => quantile(xs, 0.5);

/** Sample standard deviation (divides by n − 1). */
export function sd(xs: number[]): number {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

/** Pearson correlation. NaN when there are fewer than 3 pairs or no spread. */
export function pearson(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return NaN;
  const mx = mean(xs.slice(0, n));
  const my = mean(ys.slice(0, n));
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const dx = xs[i] - mx; const dy = ys[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
  return sxx === 0 || syy === 0 ? NaN : sxy / Math.sqrt(sxx * syy);
}

/** Round axis ticks covering [lo, hi]. */
export function niceTicks(lo: number, hi: number, target = 5): number[] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [];
  if (lo === hi) { const pad = Math.abs(lo) > 0 ? Math.abs(lo) * 0.1 : 1; lo -= pad; hi += pad; }
  const raw = (hi - lo) / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10) * mag;
  const start = Math.floor(lo / step + 1e-9) * step;
  const count = Math.max(1, Math.ceil((hi - start) / step - 1e-9));
  const ticks: number[] = [];
  for (let i = 0; i <= Math.min(count, 60); i++) ticks.push(Number((start + i * step).toPrecision(12)));
  return ticks;
}

export interface Bin { lo: number; hi: number; count: number }

/** Equal-width bins with round edges. The last bin includes its upper edge. */
export function histogram(xs: number[]): Bin[] {
  if (!xs.length) return [];
  const lo = minOf(xs);
  const hi = maxOf(xs);
  const target = Math.max(4, Math.min(20, Math.ceil(Math.log2(xs.length) + 1)));
  const ticks = niceTicks(lo, hi, target);
  if (ticks.length < 2) return [{ lo, hi, count: xs.length }];
  const bins: Bin[] = [];
  for (let i = 0; i < ticks.length - 1; i++) bins.push({ lo: ticks[i], hi: ticks[i + 1], count: 0 });
  const step = ticks[1] - ticks[0];
  for (const x of xs) bins[Math.min(bins.length - 1, Math.max(0, Math.floor((x - ticks[0]) / step)))].count++;
  return bins;
}

/** A number as people write it: no trailing noise, thousands separators for big values. */
export function fmt(v: number | null | undefined, digits = 3): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  if (a !== 0 && (a < 0.001 || a >= 1e9)) return v.toExponential(2).replace("e+", "e");
  if (Number.isInteger(v)) return v.toLocaleString("en-US");
  const places = a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? Math.min(2, digits) : digits;
  return Number(v.toFixed(places)).toLocaleString("en-US", { maximumFractionDigits: places });
}

// ─── Column profiles ─────────────────────────────────────────────────────────

export interface ColumnProfile {
  column: ColumnDef;
  index: number;
  n: number;
  missing: number;
  distinct: number;
  /** Category and text columns: values with counts, most common first. */
  levels: { value: string; count: number }[];
  /** Number columns only. */
  min: number; max: number; mean: number; median: number;
  /** True when every value is above zero (so a log scale can show all of them). */
  positive: boolean;
  /** How many powers of ten the positive values span. */
  orders: number;
  /** Mean and median more than a fifth of a standard deviation apart: a few extreme values pull the mean. */
  skewed: boolean;
}

export function profileColumn(table: Table, index: number): ColumnProfile {
  const column = table.columns[index];
  const values = table.rows.map((r) => r[index]).filter((v): v is string | number => v !== null);
  const counts = new Map<string, number>();
  for (const v of values) counts.set(String(v), (counts.get(String(v)) ?? 0) + 1);
  const levels = [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  const p: ColumnProfile = { column, index, n: values.length, missing: table.rows.length - values.length, distinct: counts.size, levels, min: NaN, max: NaN, mean: NaN, median: NaN, positive: false, orders: 0, skewed: false };
  if (column.type === "number") {
    const xs = values as number[];
    if (xs.length) {
      p.min = minOf(xs); p.max = maxOf(xs); p.mean = mean(xs); p.median = median(xs);
      p.positive = p.min > 0;
      const pos = xs.filter((x) => x > 0);
      p.orders = pos.length ? Math.log10(maxOf(pos) / minOf(pos)) : 0;
      // Nonparametric skew: (mean − median) / sd, always between −1 and 1. Beyond ±0.2 the mean is a poor "typical value".
      const spread = sd(xs);
      p.skewed = xs.length >= 8 && spread > 0 && Math.abs(p.mean - p.median) / spread > 0.2;
    }
  }
  return p;
}

export function profileTable(table: Table): ColumnProfile[] {
  return table.columns.map((_, i) => profileColumn(table, i));
}

export function columnIndex(table: Table, key: string | undefined): number {
  return key ? table.columns.findIndex((c) => c.key === key) : -1;
}

/** "Completeness (%)" */
export function columnTitle(c: ColumnDef): string {
  return c.unit ? `${c.label} (${c.unit})` : c.label;
}
