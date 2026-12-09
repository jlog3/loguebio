// The catalogue of data that user-made tools can build on, and the one place a
// tool's data reference is turned into a table.
//
// A dataset is registered with its description and either its table (the two
// small examples bundled here) or a `load` function that fetches it when a tool
// first needs it. Tools refer to a dataset by id, so a large public dataset is
// never copied into a tool or a share link. To add one:
//
//   registerDataset({
//     id: "fish-traits", title: "…", summary: "…", origin: "…", licence: "CC BY 4.0",
//     example: false, limits: ["…"], teach: { trophic_level: "…" },
//     columnNames: ["Species", "Trophic level", …], rowCount: 3000,
//     load: () => fetch("/data/fish-traits.csv").then((r) => r.text()).then((t) => parseTable(t).table),
//   });
//
// The bundled values are copies of the apps' own example files, made by
// scripts/sync-datasets.mjs; test/core.test.ts fails if they drift apart.

import { parseTable } from "./data";
import { LIMITS } from "./model";
import { EXPRESSION_ROWS } from "./datasets/expression";
import { MAG_SAMPLE_TSV } from "./datasets/mag";
import type { Cell, ColumnDef, DataRef, Table } from "./model";
import type { StepReport } from "./wrangle";

/** What the catalogue shows about a dataset, known before its values are loaded. */
export interface DatasetInfo {
  id: string;
  title: string;
  /** One sentence on what is in it. */
  summary: string;
  /** The LogueBio tool it comes from, if any. */
  fromTool?: { slug: string; name: string };
  /** Where the values come from, shown to visitors. */
  origin: string;
  /** How it may be reused, for data from outside the site. */
  licence?: string;
  /** True for made-up, sample or simulated data: labelled on every view and export. */
  example: boolean;
  /** What the data cannot tell you. Shown in the builder and under every tool that uses it. */
  limits: string[];
  /** Per column key: why it matters. The coach offers these when the column is first used. */
  teach: Record<string, string>;
  /** Column names and row count for the catalogue, so a dataset can be chosen before it is fetched. */
  columnNames?: string[];
  rowCount?: number;
  /** Subjects it belongs to, for browsing: "Animals", "Genes"… */
  topics: string[];
  /** Extra words people might search for that are not in the title or columns. */
  keywords?: string[];
  /** How to cite it. */
  citation?: string;
  /** For hosted copies: the address of the file, and its size in bytes. */
  url?: string;
  bytes?: number;
  /**
   * Short fingerprint of the dataset's contents. It changes whenever the values
   * change, so a tool can record which version it was built on.
   */
  fingerprint?: string;
}

/** A dataset as registered: with its table, or with a way to fetch it on demand. */
export type DatasetSource = DatasetInfo & ({ table: Table } | { load: () => Promise<Table> });

/** A dataset whose values are in memory. */
export interface BuiltinDataset extends DatasetInfo {
  table: Table;
}

export type DatasetState = "unknown" | "idle" | "loading" | "ready" | "failed";

const sources = new Map<string, DatasetSource>();
const tables = new Map<string, Table>();
const failures = new Map<string, string>();
const inflight = new Map<string, Promise<boolean>>();
const listeners = new Set<() => void>();
let version = 0;
let bundled = false;

function changed() {
  version++;
  listeners.forEach((l) => l());
}

/** Adds a dataset to the catalogue, or replaces the one with the same id. */
export function registerDataset(source: DatasetSource) {
  sources.set(source.id, source);
  failures.delete(source.id);
  if ("table" in source) tables.set(source.id, source.table);
  else tables.delete(source.id);
  changed();
}

function ensureBundled() {
  if (bundled) return;
  bundled = true;
  for (const d of [buildMag(), buildExpression()]) registerDataset({ ...d, fingerprint: d.fingerprint ?? ("table" in d ? tableFingerprint(d.table) : undefined) });
}

/**
 * A 12-hex-digit fingerprint of a table's columns and values (two FNV-1a passes).
 * Not for security: only to notice that a dataset is no longer the one a tool was built on.
 */
export function tableFingerprint(t: Table): string {
  const text = JSON.stringify([t.columns.map((c) => [c.key, c.type, c.unit ?? ""]), t.rows]);
  let a = 0x811c9dc5, b = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x0100019d) >>> 0;
  }
  return (a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0")).slice(0, 12);
}

/** The fingerprint of the site's current copy of a dataset, if known. */
export function datasetFingerprint(id: string): string | undefined {
  ensureBundled();
  return sources.get(id)?.fingerprint;
}

/**
 * Plain words for a dataset that changed since a tool recorded it, or "" when it
 * has not (or when either side has no fingerprint, so nothing can be compared).
 */
export function changedSince(id: string, recorded: string | undefined): string {
  const now = datasetFingerprint(id);
  if (!recorded || !now || recorded === now) return "";
  const title = sources.get(id)?.title ?? id;
  return `“${title}” has been updated since this tool was made. The charts are drawn from the current copy, so numbers may differ from what the maker saw, and the maker's own words may no longer match them.`;
}

/** Changes whenever a dataset is registered, loaded or fails. For useSyncExternalStore. */
export function datasetsVersion(): number {
  return version;
}

export function subscribeDatasets(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function datasetState(id: string): DatasetState {
  ensureBundled();
  if (!sources.has(id)) return "unknown";
  if (tables.has(id)) return "ready";
  if (inflight.has(id)) return "loading";
  return failures.has(id) ? "failed" : "idle";
}

/** Fetches a dataset's values if they are not in memory yet. Resolves to whether they now are. Never rejects. */
export function loadDataset(id: string): Promise<boolean> {
  ensureBundled();
  const source = sources.get(id);
  if (!source) return Promise.resolve(false);
  if (tables.has(id)) return Promise.resolve(true);
  const running = inflight.get(id);
  if (running) return running;
  if (!("load" in source)) return Promise.resolve(false);
  failures.delete(id);
  const job = Promise.resolve()
    .then(() => source.load())
    .then((table) => { tables.set(id, table); return true; })
    .catch((e: unknown) => { failures.set(id, e instanceof Error && e.message ? e.message : "The data could not be fetched."); return false; })
    .finally(() => { inflight.delete(id); changed(); });
  inflight.set(id, job);
  changed();
  return job;
}

/** Every dataset on offer, with what is known about it before loading. */
export function datasetCatalog(): DatasetInfo[] {
  ensureBundled();
  return [...sources.values()].map((s) => {
    const table = tables.get(s.id);
    return table ? { ...s, columnNames: table.columns.map((c) => c.label), rowCount: table.rows.length } : s;
  });
}

/** Datasets whose values are in memory now. */
export function builtinDatasets(): BuiltinDataset[] {
  ensureBundled();
  return [...sources.values()].flatMap((s) => { const table = tables.get(s.id); return table ? [{ ...s, table }] : []; });
}

/** A dataset, if its values are in memory. Use loadDataset first for ones fetched on demand. */
export function findDataset(id: string): BuiltinDataset | undefined {
  ensureBundled();
  const s = sources.get(id);
  const table = tables.get(id);
  return s && table ? { ...s, table } : undefined;
}

/** Quality tier exactly as the MAG Dashboard assigns it. */
export function magQuality(completeness: number, contamination: number): "High" | "Medium" | "Low" {
  if (completeness > 90 && contamination < 5) return "High";
  if (completeness > 50 && contamination < 10) return "Medium";
  return "Low";
}

function buildMag(): DatasetSource {
  const parsed = parseTable(MAG_SAMPLE_TSV).table;
  const at = (key: string) => parsed.columns.findIndex((c) => c.key === key);
  const describe: Record<string, Partial<ColumnDef>> = {
    Sample_ID: { label: "Sample", type: "category", meaning: "Which sample the genome was assembled from." },
    Completeness: { label: "Completeness", unit: "%", meaning: "How much of the expected genome was recovered, judged by genes almost every microbe has." },
    Contamination: { label: "Contamination", unit: "%", meaning: "How much of the genome seems to come from other organisms, judged by genes that should appear once but appear more often." },
    Complete_SCO: { label: "Complete single-copy genes", unit: "%", meaning: "Share of a standard set of single-copy genes (BUSCO) found whole." },
    CSS: { label: "Chimerism score", meaning: "GUNC's clade separation score, from 0 to 1. Above 0.45 suggests the genome is stitched together from different organisms." },
    N50: { label: "N50", unit: "bp", meaning: "A measure of how long the assembled pieces are: half the genome sits in pieces at least this long." },
    Taxonomy_Level: { label: "Genus", type: "category", meaning: "The genus the genome was assigned to." },
  };
  const columns: ColumnDef[] = parsed.columns.map((c) => ({ ...c, ...describe[c.key] }));
  columns.push({ key: "Quality", label: "Quality tier", type: "category", meaning: "High: completeness above 90% and contamination below 5%. Medium: above 50% and below 10%. Low: anything else." });
  const ci = at("Completeness");
  const xi = at("Contamination");
  const rows: Cell[][] = parsed.rows.map((r) => [...r, magQuality(r[ci] as number, r[xi] as number)]);
  return {
    id: "mag-sample",
    title: "Genomes rebuilt from a microbial community (sample data)",
    summary: `${rows.length} metagenome-assembled genomes from ${new Set(rows.map((r) => r[at("Sample_ID")])).size} samples, with the quality measures researchers use to decide which to keep.`,
    fromTool: { slug: "mag", name: "MAG Dashboard" },
    topics: ["Microbes", "Genomes"],
    keywords: ["metagenome", "MAG", "bacteria", "quality", "MIMAG", "CheckM", "GUNC"],
    origin: "The sample table bundled with the MAG Dashboard. It is made-up data in a realistic layout, not results from a real community.",
    example: true,
    limits: [
      "These are made-up values: patterns in them say nothing about real microbes.",
      "The full MIMAG standard also asks for rRNA and tRNA genes before calling a genome high quality. This table does not have them, so the tiers here use completeness and contamination only.",
    ],
    teach: {
      Completeness: "Completeness matters because a genome with pieces missing can make an organism look as if it lacks abilities it really has.",
      Contamination: "Contamination matters because genes from another organism can make a genome look as if it can do things it cannot.",
      N50: "N50 tells you how broken up an assembly is. Longer pieces keep neighbouring genes together, which is how gene clusters are found.",
      CSS: "Completeness and contamination both look for marker genes, so they can miss a genome stitched from two relatives. The chimerism score is a second, independent check.",
      Quality: "Tiers turn two numbers into a keep-or-drop decision. The cut-offs are conventions, so a genome at 89.9% is not meaningfully worse than one at 90.1%.",
      Sample_ID: "Comparing samples shows whether quality depends on where the genome came from, for example a sample that was sequenced less deeply.",
    },
    table: { columns, rows },
  };
}

function buildExpression(): DatasetSource {
  const columns: ColumnDef[] = [
    { key: "gene", label: "Gene", type: "text", meaning: "Ensembl gene ID." },
    { key: "tumour", label: "Tumour expression", type: "number", unit: "mean reads", meaning: "Average number of sequencing reads from this gene in the two tumour samples." },
    { key: "normal", label: "Normal expression", type: "number", unit: "mean reads", meaning: "Average number of sequencing reads from this gene in the two normal samples." },
    { key: "log2fc", label: "Fold change", type: "number", unit: "log2", meaning: "How many times the reads doubled (positive) or halved (negative) in tumour compared with normal. +1 is double, −1 is half, 0 is no change." },
    { key: "direction", label: "Direction", type: "category", meaning: "Higher in tumour: more than double. Lower in tumour: less than half. Similar: within twofold." },
  ];
  const rows: Cell[][] = EXPRESSION_ROWS.map(([gene, t, n, fc]) => [gene, t, n, fc, fc > 1 ? "Higher in tumour" : fc < -1 ? "Lower in tumour" : "Similar"]);
  return {
    id: "expression-example",
    title: "Gene activity in tumour and normal tissue (example data)",
    summary: "105 genes with their average read counts in two tumour and two normal samples, and the fold change between them.",
    fromTool: { slug: "cancer-pathway-visualizer", name: "Cancer Pathway Visualizer" },
    topics: ["Genes", "Health"],
    keywords: ["expression", "RNA-seq", "TCGA", "melanoma", "kidney", "fold change", "cancer"],
    origin: "The example bundled with the Cancer Pathway Visualizer: counts from TCGA melanoma tumours (SKCM) and TCGA normal kidney tissue (KIRC), 105 genes, two samples each.",
    example: true,
    limits: [
      "The tumour samples are skin melanoma and the normal samples are kidney. Differences between them mix cancer with tissue type, so no gene here can be called a cancer gene from this table.",
      "With two samples a side there is no way to tell a real difference from chance. This table shows sizes of differences, not evidence for them.",
      "Counts are raw reads, not corrected for how deeply each sample was sequenced.",
    ],
    teach: {
      log2fc: "Fold change is shown in doublings (log2) so that doubling and halving sit the same distance from zero. On a plain scale, halving would be squeezed between 0.5 and 1 while doubling stretches from 1 to 2.",
      tumour: "Read counts span from a handful to tens of thousands. On a plain axis nearly every gene piles up near zero, which is why expression is usually drawn on a log scale.",
      normal: "Read counts span from a handful to tens of thousands. On a plain axis nearly every gene piles up near zero, which is why expression is usually drawn on a log scale.",
      direction: "A twofold cut-off is a convention for 'big enough to notice'. It says nothing about whether the difference is reliable.",
    },
    table: { columns, rows },
  };
}

export interface ResolvedData {
  table: Table;
  name: string;
  origin: string;
  example: boolean;
  limits: string[];
  teach: Record<string, string>;
  builtin: BuiltinDataset | null;
  /** When the tool shapes its data: the table before the steps, and what each step did. */
  sourceTable?: Table;
  prep?: StepReport[];
  /** Set when the tool points at data this site does not have, or that could not be fetched. */
  missing?: string;
  /** True while a dataset that is fetched on demand has not arrived yet. Call loadDataset(id). */
  loading?: boolean;
  /** Set when a dataset the tool uses has changed since the maker built on it, in plain words. One per dataset. */
  changed?: string[];
  /** Other site datasets brought in by shaping steps, so their source, licence and limits can be shown. */
  joined?: DatasetInfo[];
}

const EMPTY: Table = { columns: [], rows: [] };

/** The table behind a tool, wherever it lives. */
export function resolveData(ref: DataRef): ResolvedData {
  if (ref.source === "builtin") {
    const state = datasetState(ref.datasetId);
    const d = findDataset(ref.datasetId);
    const changed = changedSince(ref.datasetId, ref.fingerprint);
    if (d) return { table: d.table, name: d.title, origin: d.origin, example: d.example, limits: d.limits, teach: d.teach, builtin: d, ...(changed ? { changed: [changed] } : {}) };
    const info = sources.get(ref.datasetId);
    const none = { table: EMPTY, name: info?.title ?? "", origin: info?.origin ?? "", example: info?.example ?? false, limits: info?.limits ?? [], teach: info?.teach ?? {}, builtin: null };
    if (state === "unknown") return { ...none, missing: `This tool uses a dataset called "${ref.datasetId}" that this site does not have.` };
    if (state === "failed") return { ...none, missing: `The data for "${info?.title}" could not be fetched (${failures.get(ref.datasetId)}). Check your connection and reload the page.` };
    return { ...none, loading: true };
  }
  if (ref.source === "inline") return { table: { columns: ref.columns, rows: ref.rows }, name: ref.name, origin: ref.origin, example: ref.example, limits: [], teach: {}, builtin: null };
  return { table: EMPTY, name: "", origin: "", example: false, limits: [], teach: {}, builtin: null };
}

// ─── Browsing ────────────────────────────────────────────────────────────────

/** Every topic in the catalogue, A to Z. */
export function catalogTopics(list: DatasetInfo[] = datasetCatalog()): string[] {
  return [...new Set(list.flatMap((d) => d.topics))].sort((a, b) => a.localeCompare(b));
}

/**
 * Datasets matching every word of a search (in the title, summary, topics,
 * keywords or column names, ignoring case) and, if given, a topic. Title matches first.
 */
export function searchCatalog(query: string, topic: string | null = null, list: DatasetInfo[] = datasetCatalog()): DatasetInfo[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (d: DatasetInfo) => [d.title, d.summary, ...d.topics, ...(d.keywords ?? []), ...(d.columnNames ?? []), d.fromTool?.name ?? ""].join(" ").toLowerCase();
  return list
    .filter((d) => (!topic || d.topics.includes(topic)) && words.every((w) => hay(d).includes(w)))
    .map((d, i) => ({ d, i, title: words.filter((w) => d.title.toLowerCase().includes(w)).length }))
    .sort((a, b) => b.title - a.title || a.i - b.i)
    .map((x) => x.d);
}

// ─── Hosted copies ───────────────────────────────────────────────────────────
// Public datasets are fixed copies served with the site, each file named in a
// generated index (see apps/create/scripts/datasets.ts). Once fetched, a copy is
// kept in the browser's cache so it opens without a connection. Its address
// carries a fingerprint of its contents, so a changed file is a new address and
// an old copy is never served in its place.

/** The cache that holds dataset copies on this device. */
export const DATASET_CACHE = "loguebio-datasets-v1";

/** One entry of the generated index: what the catalogue shows, plus how to read the file. */
export interface HostedDataset extends Omit<DatasetInfo, "url" | "bytes" | "columnNames" | "rowCount"> {
  url: string;
  bytes: number;
  rowCount: number;
  /** Per column key in the file: how to show it. Every column in the file is listed. */
  columns: { key: string; label: string; type: ColumnDef["type"]; unit?: string; meaning: string }[];
}

const cacheApi = (): CacheStorage | null => (typeof caches !== "undefined" ? caches : null);

/** The file's text: from this device if kept, otherwise fetched and kept. */
export async function fetchKept(url: string): Promise<string> {
  const store = cacheApi();
  const cache = store ? await store.open(DATASET_CACHE).catch(() => null) : null;
  const hit = cache ? await cache.match(url).catch(() => undefined) : undefined;
  if (hit) return hit.text();
  let res: Response;
  try { res = await fetch(url); } catch {
    throw new Error(typeof navigator !== "undefined" && navigator.onLine === false ? "you are offline and this dataset has not been kept on this device yet" : "the connection failed");
  }
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  if (cache) await cache.put(url, res.clone()).catch(() => undefined);
  return res.text();
}

/** Which of these addresses are kept on this device. */
export async function keptUrls(urls: string[]): Promise<Set<string>> {
  const store = cacheApi();
  if (!store) return new Set();
  const cache = await store.open(DATASET_CACHE).catch(() => null);
  if (!cache) return new Set();
  const out = new Set<string>();
  await Promise.all(urls.map(async (u) => { if (await cache.match(u).catch(() => undefined)) out.add(u); }));
  return out;
}

/** Removes kept copies whose address is not in the current index (older versions of a file). */
export async function pruneKept(current: string[]): Promise<number> {
  const store = cacheApi();
  if (!store) return 0;
  const cache = await store.open(DATASET_CACHE).catch(() => null);
  if (!cache) return 0;
  const keep = new Set(current.map((u) => new URL(u, "http://x").pathname + new URL(u, "http://x").search));
  let n = 0;
  for (const req of await cache.keys()) {
    const u = new URL(req.url);
    if (!keep.has(u.pathname + u.search)) { await cache.delete(req); n++; }
  }
  return n;
}

/** Applies the index's column descriptions to a parsed file. */
export function describeColumns(parsed: Table, columns: HostedDataset["columns"]): Table {
  const byKey = new Map(columns.map((c) => [c.key, c]));
  const defs: ColumnDef[] = parsed.columns.map((c) => {
    const d = byKey.get(c.key);
    if (!d) return c;
    const out: ColumnDef = { key: c.key, label: d.label, type: d.type, meaning: d.meaning };
    if (d.unit) out.unit = d.unit;
    return out;
  });
  const rows = parsed.rows.map((r) => r.map((v, i): Cell => {
    if (v === null) return null;
    const want = defs[i].type;
    if (want === "number") return typeof v === "number" ? v : Number.isFinite(Number(v)) && String(v).trim() !== "" ? Number(v) : null;
    return typeof v === "number" ? String(v) : v;
  }));
  return { columns: defs, rows };
}

/** Adds hosted copies to the catalogue. Their values are fetched the first time a tool needs them. */
export function registerHosted(list: HostedDataset[]) {
  for (const h of list) {
    const { columns, ...info } = h;
    registerDataset({
      ...info,
      // The file's address carries the fingerprint of its bytes (<id>.<12 hex>.<ext>).
      fingerprint: info.fingerprint ?? /\.([0-9a-f]{12})\.[a-z]+$/.exec(h.url)?.[1],
      columnNames: columns.map((c) => c.label),
      load: async () => describeColumns(parseTable(await fetchKept(h.url), LIMITS.hostedRows).table, columns),
    });
  }
}
