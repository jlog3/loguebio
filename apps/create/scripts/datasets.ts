// Turns the public datasets in apps/create/datasets/ into fixed copies the site
// serves, and the index the catalogue reads.
//
//   datasets/<id>.csv   (or .tsv)  the values, column names in the first row
//   datasets/<id>.json             what the catalogue shows: see README.md
//
// Writes public/datasets/<id>.<fingerprint>.<ext> (the fingerprint changes when
// the file does, so a browser never serves an old copy under a new one's name)
// and lib/hosted-datasets.ts. Runs before `dev` and `build`; run it yourself
// with `npm run datasets -w apps/create`. `--check` writes nothing and fails if
// lib/hosted-datasets.ts is out of date.
//
// It refuses a dataset that lacks a licence, a source, its limits, or a plain
// sentence for every column, because the coach and the "About the data" panel
// are built from those, and the numbers alone do not teach.

import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { builtinDatasets, LIMITS, parseTable, type HostedDataset } from "@repo/maker";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(APP, "datasets");
const OUT = join(APP, "public", "datasets");
const INDEX = join(APP, "lib", "hosted-datasets.ts");
const check = process.argv.includes("--check");

const errors: string[] = [];
const warnings: string[] = [];
const fail = (id: string, msg: string) => errors.push(`${id}: ${msg}`);

const isText = (v: unknown, min = 1): v is string => typeof v === "string" && v.trim().length >= min;
const isList = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every((x) => isText(x));

const files = existsSync(SRC) ? readdirSync(SRC) : [];
const metas = files.filter((f) => f.endsWith(".json")).sort();
const taken = new Set(builtinDatasets().map((d) => d.id));
const entries: HostedDataset[] = [];
const copies: { name: string; bytes: Buffer }[] = [];

for (const metaFile of metas) {
  const id = metaFile.replace(/\.json$/, "");
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) { fail(id, "the file name must be lower-case letters, digits and hyphens, e.g. fish-traits.json"); continue; }
  if (taken.has(id)) { fail(id, "this id is already used by a dataset built into @repo/maker"); continue; }
  const dataFile = ["csv", "tsv"].map((ext) => `${id}.${ext}`).find((f) => files.includes(f));
  if (!dataFile) { fail(id, `no ${id}.csv or ${id}.tsv next to ${metaFile}`); continue; }

  let meta: Record<string, unknown>;
  try { meta = JSON.parse(readFileSync(join(SRC, metaFile), "utf8")); } catch (e) { fail(id, `${metaFile} is not valid JSON (${(e as Error).message})`); continue; }
  const bytes = readFileSync(join(SRC, dataFile));
  let table;
  try { table = parseTable(bytes.toString("utf8"), LIMITS.hostedRows); } catch (e) { fail(id, `${dataFile} could not be read: ${(e as Error).message}`); continue; }
  const before = errors.length;

  for (const k of ["title", "summary", "origin", "licence", "citation"]) if (!isText(meta[k], 3)) fail(id, `"${k}" is missing`);
  if (typeof meta.example !== "boolean") fail(id, `"example" must be true (made-up or simulated values) or false (real measurements)`);
  if (!isList(meta.topics)) fail(id, `"topics" needs at least one, e.g. ["Animals", "Ecology"]`);
  if (!isList(meta.limits)) fail(id, `"limits" needs at least one sentence on what the data cannot tell you`);
  if (meta.keywords !== undefined && !isList(meta.keywords)) fail(id, `"keywords" must be a list of words`);
  if (table.notes.some((n) => /rows were kept/.test(n))) fail(id, `more than ${LIMITS.hostedRows.toLocaleString("en-US")} rows. Larger tables need to be summarised or cut to a subset before they are added`);
  for (const n of table.notes.filter((n) => !/rows were kept/.test(n))) warnings.push(`${id}: ${n}`);

  const described = (meta.columns && typeof meta.columns === "object" ? meta.columns : {}) as Record<string, Record<string, unknown>>;
  const teach = (meta.teach && typeof meta.teach === "object" ? meta.teach : {}) as Record<string, unknown>;
  const keys = table.table.columns.map((c) => c.key);
  for (const k of Object.keys(described)) if (!keys.includes(k)) fail(id, `"columns" describes "${k}", which is not a column in ${dataFile}`);
  for (const k of Object.keys(teach)) if (!keys.includes(k)) fail(id, `"teach" has "${k}", which is not a column in ${dataFile}`);
  const columns: HostedDataset["columns"] = [];
  for (const c of table.table.columns) {
    const d = described[c.key];
    if (!d) { fail(id, `column "${c.key}" needs an entry in "columns" with a label and a meaning`); continue; }
    if (!isText(d.label)) fail(id, `column "${c.key}" needs a "label"`);
    if (!isText(d.meaning, 10)) fail(id, `column "${c.key}" needs a "meaning": one plain sentence on what it measures`);
    const type = d.type ?? c.type;
    if (type !== "number" && type !== "category" && type !== "text") { fail(id, `column "${c.key}": "type" must be number, category or text`); continue; }
    if (type === "number" && c.type !== "number") fail(id, `column "${c.key}" is described as numbers, but its values are not numbers`);
    if (!isText(teach[c.key])) warnings.push(`${id}: no "teach" sentence for "${c.key}" (why it matters). The coach has nothing to say about it.`);
    columns.push({ key: c.key, label: String(d.label), type, meaning: String(d.meaning), ...(isText(d.unit) ? { unit: String(d.unit) } : {}) });
  }
  if (errors.length > before) continue;

  const fingerprint = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
  const ext = dataFile.split(".").pop();
  const name = `${id}.${fingerprint}.${ext}`;
  copies.push({ name, bytes });
  entries.push({
    id, title: String(meta.title), summary: String(meta.summary), origin: String(meta.origin), licence: String(meta.licence), citation: String(meta.citation),
    example: meta.example as boolean, topics: meta.topics as string[], ...(meta.keywords ? { keywords: meta.keywords as string[] } : {}),
    limits: meta.limits as string[], teach: Object.fromEntries(Object.entries(teach).map(([k, v]) => [k, String(v)])),
    url: `/datasets/${name}`, bytes: bytes.length, rowCount: table.table.rows.length, columns,
  });
}
for (const f of files) if (/\.(csv|tsv)$/.test(f) && !metas.includes(f.replace(/\.(csv|tsv)$/, ".json"))) fail(f, "has no matching .json description, so it was left out");

const index = `// Generated by scripts/datasets.ts from apps/create/datasets/. Do not edit: change the files there and run \`npm run datasets -w apps/create\`.\nimport type { HostedDataset } from "@repo/maker";\n\nexport const HOSTED_DATASETS: HostedDataset[] = ${JSON.stringify(entries, null, 2)};\n`;

for (const w of warnings) console.warn(`note  ${w}`);
if (errors.length) {
  for (const e of errors) console.error(`error ${e}`);
  console.error(`\n${errors.length} problem(s) in apps/create/datasets/. Nothing was written.`);
  process.exit(1);
}
if (check) {
  const current = existsSync(INDEX) ? readFileSync(INDEX, "utf8") : "";
  if (current !== index) { console.error("lib/hosted-datasets.ts is out of date. Run: npm run datasets -w apps/create"); process.exit(1); }
  console.log(`${entries.length} dataset(s) checked; the index is up to date.`);
} else {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  for (const c of copies) writeFileSync(join(OUT, c.name), c.bytes);
  if (!existsSync(INDEX) || readFileSync(INDEX, "utf8") !== index) writeFileSync(INDEX, index);
  console.log(`${entries.length} dataset(s) ready: ${entries.map((e) => `${e.id} (${e.rowCount} rows)`).join(", ") || "none"}.`);
}
