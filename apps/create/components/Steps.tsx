"use client";
// The first four steps of the builder: Idea, Data, Views, Teaching.

import { announce } from "@repo/access";
import { catalogTopics, columnTitle, datasetCatalog, datasetsVersion, draftFromDescription, fmt, LIMITS, parseTable, profileTable, searchCatalog, subscribeDatasets, type Cell, type ColumnType, type DataRef, type DatasetInfo, type Draft, type InlineData } from "@repo/maker";
import { useId, useState, useSyncExternalStore } from "react";
import { MAX_PASTE_BYTES } from "@/lib/config";
import { sizeWords, useOffline } from "@/lib/offline";
import { CoachNotes } from "./Coach";
import { CheckField, focusOn, SelectField, TextField } from "./Fields";
import { AddParts, FiltersEditor, Outline, RulesEditor } from "./Parts";
import { ShapeData } from "./Shape";
import { useCoaching, useStudio, useTool } from "./StudioContext";

// ─── Idea ────────────────────────────────────────────────────────────────────

const AUDIENCE_HELP = {
  newcomer: "The coach will point out terms that need explaining and keep the tool short.",
  student: "The coach will point out terms that need explaining.",
  researcher: "The coach assumes the vocabulary is known and suggests fewer teaching aids.",
};

export function IdeaStep() {
  const store = useStudio();
  const tool = useTool();
  const { notes } = useCoaching();
  return (
    <>
      <p>Start with the question your tool answers. Everything you add later either helps answer it or can be left out.</p>
      <TextField label="Name" value={tool.title} maxLength={LIMITS.title} focusId="first-idea" onChange={(v) => store.update((t) => ({ ...t, title: v }))} help="A question works well: “Which genomes would you keep?”" />
      <TextField label="What will a visitor find out?" value={tool.summary} multiline rows={2} maxLength={LIMITS.line} onChange={(v) => store.update((t) => ({ ...t, summary: v }))} help="One sentence. It appears under the name." />
      <SelectField
        label="Who is it for?" value={tool.audience} onChange={(v) => store.update((t) => ({ ...t, audience: v as typeof tool.audience }))}
        options={[{ value: "newcomer", label: "People new to biology" }, { value: "student", label: "Students of the subject" }, { value: "researcher", label: "Researchers" }]}
        help={AUDIENCE_HELP[tool.audience]}
      />
      <TextField label="Your name (optional)" value={tool.author} maxLength={60} onChange={(v) => store.update((t) => ({ ...t, author: v }))} help="Shown as “Made by…”. Leave it empty to stay anonymous. There are no accounts." />
      <CoachNotes notes={notes.filter((n) => n.step === "idea")} label="Coach notes for the idea" />
    </>
  );
}

// ─── Data ────────────────────────────────────────────────────────────────────

function retype(data: InlineData, index: number, type: ColumnType): InlineData {
  const was = data.columns[index].type;
  const rows = data.rows.map((r) => r.map((v, i): Cell => {
    if (i !== index || v === null) return v;
    if (type === "number") { const n = typeof v === "number" ? v : Number(String(v).trim()); return String(v).trim() !== "" && Number.isFinite(n) ? n : null; }
    return was === "number" ? String(v) : v;
  }));
  return { ...data, columns: data.columns.map((c, i) => (i === index ? { ...c, type } : c)), rows };
}

const PAGE = 8;

function DatasetCard({ d, current, onChoose, focusId }: { d: DatasetInfo; current: boolean; onChoose: () => void; focusId?: string }) {
  const off = useOffline();
  const kept = d.url ? off.kept.has(d.url) : true;
  const blocked = !current && !kept && !off.online;
  const where = !d.url ? "Built in: always available, also offline."
    : kept ? "Kept on this device: works offline."
    : off.online ? `Downloads when you choose it (${sizeWords(d.bytes ?? 0)}), then stays on this device.`
    : "Needs a connection: not kept on this device yet.";
  const whyId = useId();
  return (
    <li className="cr-card">
      <h4 tabIndex={focusId ? -1 : undefined} data-focus-id={focusId}>{d.title}</h4>
      <p>{d.summary}</p>
      <ul className="mk-badges" aria-label="About this dataset">
        <li className="mk-badge" data-kind={d.example ? "example" : undefined}>{d.example ? "Example data" : "Real data"}</li>
        {d.topics.map((t) => (<li key={t} className="mk-badge">{t}</li>))}
      </ul>
      <p className="muted">{d.fromTool ? `From ${d.fromTool.name}. ` : ""}{d.rowCount ? `${d.rowCount.toLocaleString("en-US")} rows. ` : ""}{d.columnNames ? `${d.columnNames.length} columns: ${d.columnNames.join(", ")}.` : ""}{d.licence ? ` Licence: ${d.licence}.` : ""}</p>
      <p id={whyId} className="cr-where">{where}</p>
      <button type="button" className="button secondary" aria-pressed={current} aria-disabled={blocked || undefined} aria-describedby={whyId} aria-label={`${current ? "Using this data" : "Use this data"}: ${d.title}`} onClick={() => { if (!current && !blocked) onChoose(); }}>
        {current ? "Using this data" : "Use this data"}
      </button>
    </li>
  );
}

function DatasetPicker({ choose }: { choose: (next: DataRef, said: string) => void }) {
  // Reads the dataset registry, which changes outside React: see useToolData.
  "use no memo";
  const tool = useTool();
  useSyncExternalStore(subscribeDatasets, datasetsVersion, datasetsVersion);
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState("");
  const [shown, setShown] = useState(PAGE);
  const all = datasetCatalog();
  const topics = catalogTopics(all);
  const found = searchCatalog(query, topic || null, all);
  const count = (q: string, t: string) => {
    const n = searchCatalog(q, t || null, all).length;
    return n === all.length ? `Showing all ${n} datasets.` : n ? `${n} of ${all.length} datasets match.` : "No datasets match. Try fewer or different words, or another topic.";
  };
  const search = (q: string, t: string) => { setQuery(q); setTopic(t); setShown(PAGE); announce(count(q, t), { topic: "dataset-search" }); };
  return (
    <section aria-labelledby="sets-h">
      <h3 id="sets-h">Data from this site</h3>
      <div className="cr-row" role="search" aria-label="Find a dataset">
        <TextField label="Search datasets" value={query} onChange={(v) => search(v, topic)} placeholder="penguin, gene, bill length…" help="Searches titles, descriptions, topics and column names." />
        <SelectField label="Topic" value={topic} options={[{ value: "", label: `All topics (${all.length})` }, ...topics.map((t) => ({ value: t, label: `${t} (${all.filter((d) => d.topics.includes(t)).length})` }))]} onChange={(v) => search(query, v)} />
      </div>
      <p className="muted">{count(query, topic)}</p>
      <ul className="cr-cards">
        {found.slice(0, shown).map((d, i) => {
          const current = tool.data.source === "builtin" && tool.data.datasetId === d.id;
          return (
            <DatasetCard key={d.id} d={d} current={current} focusId={i === shown - PAGE && i > 0 ? "sets-more" : undefined} onChoose={() => choose({ source: "builtin", datasetId: d.id, ...(d.fingerprint ? { fingerprint: d.fingerprint } : {}) }, `Now using ${d.title}.`)} />
          );
        })}
      </ul>
      {found.length > shown ? (
        <div className="button-row">
          <button type="button" className="button secondary" onClick={() => { setShown(shown + PAGE); announce(`${Math.min(PAGE, found.length - shown)} more shown.`, { topic: "dataset-search" }); focusOn("sets-more"); }}>Show more ({found.length - shown} more)</button>
        </div>
      ) : null}
    </section>
  );
}

function ColumnEditor({ data }: { data: InlineData }) {
  const store = useStudio();
  const set = (next: InlineData) => store.update((t) => ({ ...t, data: next }));
  const patch = (i: number, p: Partial<InlineData["columns"][number]>) => set({ ...data, columns: data.columns.map((c, k) => (k === i ? { ...c, ...p } : c)) });
  const profiles = profileTable(data);
  return (
    <fieldset className="cr-group">
      <legend>Your columns</legend>
      <p className="control-help">Check that each column was understood. A name people can read, a unit and one sentence on what it measures make every chart and summary clearer.</p>
      {data.columns.map((c, i) => {
        const p = profiles[i];
        return (
          <div key={c.key} className="cr-column">
            <p className="cr-column-key">
              <strong>{c.key}</strong>{" "}
              <span className="muted">{c.type === "number" ? `numbers from ${fmt(p.min)} to ${fmt(p.max)}` : `${p.distinct} different value${p.distinct === 1 ? "" : "s"}, such as ${p.levels.slice(0, 3).map((l) => l.value).join(", ")}`}{p.missing ? `; ${p.missing} empty` : ""}</span>
            </p>
            <div className="cr-row">
              <TextField label="Name to show" value={c.label} onChange={(v) => patch(i, { label: v })} />
              <SelectField
                label="Holds" value={c.type} options={[{ value: "number", label: "Numbers" }, { value: "category", label: "Named groups" }, { value: "text", label: "Free text or IDs" }]}
                onChange={(v) => { const next = retype(data, i, v as ColumnType); set(next); const lost = v === "number" ? next.rows.filter((r, k) => r[i] === null && data.rows[k][i] !== null).length : 0; announce(lost ? `${c.label} now holds numbers. ${lost} value(s) were not numbers and are now empty. Undo reverses this.` : `${c.label} changed.`, { topic: "data" }); }}
              />
              {c.type === "number" ? <TextField label="Unit" value={c.unit ?? ""} placeholder="cm, %, years…" onChange={(v) => patch(i, { unit: v || undefined })} /> : null}
            </div>
            <TextField label="What it measures" value={c.meaning ?? ""} onChange={(v) => patch(i, { meaning: v || undefined })} />
          </div>
        );
      })}
    </fieldset>
  );
}

export function DataStep() {
  const store = useStudio();
  const tool = useTool();
  const { data, notes } = useCoaching();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [readNotes, setReadNotes] = useState<string[]>([]);
  const fileId = useId();

  const choose = (next: DataRef, said: string) => {
    store.update((t) => ({ ...t, data: next }));
    setProblem(null);
    announce(`${said} The preview now uses it.`, { topic: "data" });
    focusOn("data-current");
  };

  const BIG_PASTE = 20_000;
  const read = (raw: string, name: string) => {
    if (raw.length > MAX_PASTE_BYTES) { setProblem(`That is ${(raw.length / 1e6).toFixed(1)} MB. A tool carries its data inside it, so tables are limited to 2 MB and ${LIMITS.rows.toLocaleString("en-US")} rows. Try a smaller extract, or summarise it first.`); return; }
    try {
      const parsed = parseTable(raw);
      setReadNotes(parsed.notes);
      choose({ source: "inline", name, origin: "", example: false, ...parsed.table }, `Read ${parsed.table.rows.length} rows and ${parsed.table.columns.length} columns.`);
      setText("");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "The table could not be read.";
      setProblem(msg);
      announce(msg, { priority: "assertive" });
    }
  };

  return (
    <>
      {data.loading ? <p className="cr-empty" role="status">Fetching {data.name}…</p> : null}
      {tool.data.source !== "none" && !data.missing && !data.loading ? (
        <section className="cr-current" aria-labelledby="data-current-h">
          <h3 id="data-current-h" tabIndex={-1} data-focus-id="data-current">Using: {data.name}</h3>
          <p>{data.table.rows.length.toLocaleString("en-US")} rows and {data.table.columns.length} columns.{data.example ? " Marked as example data on every view and export." : ""}</p>
          {readNotes.length && tool.data.source === "inline" ? (<ul className="cr-list">{readNotes.map((n) => (<li key={n}>{n}</li>))}</ul>) : null}
          {tool.data.source === "builtin" ? (
            <>
              <p><strong>Source: </strong>{data.origin}</p>
              {data.builtin?.licence ? <p><strong>Licence: </strong>{data.builtin.licence}</p> : null}
              {data.builtin?.citation ? <p><strong>How to cite: </strong>{data.builtin.citation}</p> : null}
              <p><strong>What it cannot tell you:</strong></p>
              <ul className="cr-list">{data.limits.map((l) => (<li key={l}>{l}</li>))}</ul>
              <details className="disclosure">
                <summary>The {data.table.columns.length} columns</summary>
                <dl className="cr-dl">{data.table.columns.map((c) => (<div key={c.key}><dt>{columnTitle(c)}</dt><dd>{c.meaning}</dd></div>))}</dl>
              </details>
            </>
          ) : null}
          {tool.data.source === "inline" ? (
            <>
              <TextField label="Where did this data come from?" value={tool.data.origin} onChange={(v) => store.update((t) => (t.data.source === "inline" ? { ...t, data: { ...t.data, origin: v } } : t))} help="A paper, a database, your own measurements, or made up for teaching. Visitors see this under the tool." />
              <CheckField label="This is example or made-up data" checked={tool.data.example} onChange={(v) => store.update((t) => (t.data.source === "inline" ? { ...t, data: { ...t.data, example: v } } : t))} help="Adds an “Example data” label to the tool and to every picture and file saved from it, so nobody mistakes it for a finding." />
              <ColumnEditor data={tool.data} />
            </>
          ) : null}
        </section>
      ) : (
        <p>Every chart and table is built from one table of data. Use one that comes with the site, or bring your own.</p>
      )}

      <CoachNotes notes={notes.filter((n) => n.step === "data")} label="Coach notes for the data" />

      {tool.data.source !== "none" && !data.missing && !data.loading ? <ShapeData /> : null}

      <DatasetPicker choose={choose} />

      <h3>Bring your own table</h3>
      <p>A CSV or TSV file with column names in the first row, or JSON as a list of records. It is read on this device and is not uploaded anywhere. It becomes part of your tool, so anyone you share the tool with gets the data too: leave out anything private.</p>
      <div className="control">
        <label htmlFor={fileId}>Choose a file</label>
        <input id={fileId} className="cr-file" type="file" accept=".csv,.tsv,.tab,.txt,.json,text/csv,text/tab-separated-values,application/json" onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then((t) => read(t, f.name.replace(/\.[^.]+$/, ""))); e.target.value = ""; }} />
      </div>
      <TextField label="Or paste a table here" value={text} multiline rows={4} onChange={setText} placeholder={"species,length_cm,habitat\nStickleback,6.5,stream\nPerch,25,lake"}
        help="A large table is read as soon as it is pasted, without filling the box."
        onPaste={(e) => {
          // Browsers slow to a crawl laying out a box of tens of thousands of lines, so a big paste goes straight to the reader.
          const pasted = e.clipboardData.getData("text/plain");
          if (pasted.length > BIG_PASTE) { e.preventDefault(); read(pasted, "Pasted table"); }
        }} />
      <div className="button-row">
        <button type="button" className="button secondary" onClick={() => (text.trim() ? read(text, "Pasted table") : setProblem("Paste a table into the box first."))}>Read the pasted table</button>
      </div>
      {problem ? <p className="note" role="alert"><strong>That did not work: </strong>{problem}</p> : null}
    </>
  );
}

// ─── Views ───────────────────────────────────────────────────────────────────

function DescribeIt() {
  const store = useStudio();
  const { data } = useCoaching();
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const columns = data.table.columns;
  return (
    <details className="disclosure cr-describe">
      <summary>Describe what you want, and get a first draft</summary>
      <p>Write it in your own words, using your column names: {columns.slice(0, 6).map((c) => c.label).join(", ")}{columns.length > 6 ? "…" : ""}.</p>
      <p className="muted">This matches words such as “against”, “for each”, “spread of” and “filter by” to your columns. It is not an AI and will tell you what it could not place.</p>
      <TextField label="Your description" value={text} multiline rows={3} onChange={setText} placeholder={`Plot ${columns.filter((c) => c.type === "number")[1]?.label ?? "one number"} against ${columns.filter((c) => c.type === "number")[0]?.label ?? "another"}. Let people filter by ${columns.find((c) => c.type === "category")?.label ?? "a group"}.`} />
      <div className="button-row">
        <button type="button" className="button secondary" onClick={() => { const d = draftFromDescription(text, data.table); setDraft(d); announce(d.understood.length ? `Understood ${d.understood.length} thing${d.understood.length === 1 ? "" : "s"}. Review them below before adding.` : "Nothing was recognised. See the note below.", { topic: "draft" }); focusOn("draft-result"); }}>Make a draft</button>
      </div>
      {draft ? (
        <div className="note" tabIndex={-1} data-focus-id="draft-result">
          {draft.understood.length ? (<><p><strong>Understood:</strong></p><ul className="cr-list">{draft.understood.map((u) => (<li key={u}>{u}</li>))}</ul></>) : <p><strong>Nothing was recognised.</strong> Try naming two columns with “against” between them, or “for each” and a group.</p>}
          {draft.unsure.length ? (<><p><strong>Could not place:</strong></p><ul className="cr-list">{draft.unsure.map((u) => (<li key={u}>“{u}”</li>))}</ul></>) : null}
          <div className="button-row">
            {draft.understood.length ? (
              <button type="button" className="button" onClick={() => {
                store.update((t) => ({ ...t, blocks: [...draft.blocks.filter((b) => b.kind === "why"), ...t.blocks, ...draft.blocks.filter((b) => b.kind !== "why")].slice(0, LIMITS.blocks), controls: [...t.controls, ...draft.controls.filter((c) => !t.controls.some((x) => x.column === c.column))].slice(0, LIMITS.controls) }));
                announce(`Added ${draft.blocks.length} part${draft.blocks.length === 1 ? "" : "s"} and ${draft.controls.length} filter${draft.controls.length === 1 ? "" : "s"}. They are in the list and the preview. Undo removes them.`, { topic: "draft" });
                setDraft(null); setText(""); focusOn("parts-h");
              }}>Add these to my tool</button>
            ) : null}
            <button type="button" className="button secondary" onClick={() => setDraft(null)}>Discard the draft</button>
          </div>
        </div>
      ) : null}
    </details>
  );
}

function NeedsData() {
  const store = useStudio();
  return (
    <div className="note">
      <p>Charts and tables are built from data, and this tool has none yet.</p>
      <button type="button" className="button" onClick={() => { store.setStep("data"); focusOn("step-h"); }}>Go to the Data step</button>
    </div>
  );
}

export function ViewsStep() {
  const tool = useTool();
  const { notes } = useCoaching();
  if (tool.data.source === "none") return <NeedsData />;
  return (
    <>
      <p>Add the views that answer your tool’s question. One clear chart teaches more than five.</p>
      <DescribeIt />
      <h3 id="parts-h" tabIndex={-1} data-focus-id="parts-h">Your tool so far</h3>
      <Outline notes={notes} />
      <h3>Add a view</h3>
      <AddParts kinds={["scatter", "bars", "histogram", "table"]} label="Add a view" />
      <FiltersEditor />
      <CoachNotes notes={notes.filter((n) => n.step === "views" && !n.blockId)} label="Coach notes for the views" />
    </>
  );
}

// ─── Teaching ────────────────────────────────────────────────────────────────

export function TeachingStep() {
  const { notes } = useCoaching();
  return (
    <>
      <p>A chart shows; words and questions teach. Say why the data matters, tell people what to look for, and give them something to work out.</p>
      <h3 id="parts-h" tabIndex={-1} data-focus-id="parts-h">Your tool so far</h3>
      <Outline notes={notes} />
      <h3>Add teaching</h3>
      <AddParts kinds={["why", "text", "quiz"]} label="Add teaching" />
      <RulesEditor />
      <CoachNotes notes={notes.filter((n) => n.step === "teaching" && !n.blockId)} label="Coach notes for the teaching" />
    </>
  );
}
