"use client";
// Shows a UserTool. The builder's live preview, a shared link and a published
// tool are all this one component with the same definition, so what a maker
// sees while building is exactly what a visitor gets.

import { announce } from "@repo/access";
import { SortableTable } from "@repo/kit";
import { createElement, useId, useState, type ReactNode } from "react";
import { columnTitle, fmt, toCsv } from "../data";
import { prepSentences } from "../wrangle";
import { emptyState, runTool, type ControlView, type TableView, type ViewState } from "../engine";
import type { QuizBlock, UserTool } from "../model";
import { download, fileSlug, useDraw } from "./draw";
import { BarsFigure, ScatterFigure } from "./figures";
import { useToolData } from "./useData";

export interface ToolViewerProps {
  tool: UserTool;
  /** Heading level of the tool's title. Parts are one level below. Default 1. */
  level?: 1 | 2 | 3;
  /** official: made by LogueBio. community: reviewed and in the collection. visitor: anything else. */
  provenance?: "official" | "community" | "visitor";
  /** In the builder: unfinished parts are shown with what they still need. */
  preview?: boolean;
  /** In the builder: the part being edited gets a marker. */
  focusBlockId?: string | null;
}

function Heading({ level, children, id, title }: { level: number; children: ReactNode; id?: string; title?: boolean }) {
  return createElement(`h${Math.min(6, level)}`, { id, className: title ? "mk-title" : "mk-h" }, children);
}

function Paragraphs({ text }: { text: string }) {
  return (
    <>
      {text.split(/\n{2,}/).filter((p) => p.trim()).map((p, i) => (
        <p key={i}>{p.split("\n").map((line, k) => (<span key={k}>{k ? <br /> : null}{line}</span>))}</p>
      ))}
    </>
  );
}

function Quiz({ block }: { block: QuizBlock }) {
  const name = useId();
  const [pick, setPick] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);
  const right = block.options[block.answer] ?? "";
  const verdict = pick === null ? "Choose an answer first." : pick === block.answer ? `Correct. ${block.explain}` : `Not quite. The answer is “${right}”. ${block.explain}`;
  return (
    <div className="mk-quiz">
      <fieldset>
        <legend>{block.question || "Question"}</legend>
        {block.options.map((o, i) => (o.trim() ? (
          <label key={i} className="check mk-option">
            <input type="radio" name={name} checked={pick === i} onChange={() => { setPick(i); setChecked(false); }} />
            <span>{o}</span>
            {checked && pick !== null && i === block.answer ? <span className="mk-tag">Right answer</span> : checked && i === pick ? <span className="mk-tag">Your answer</span> : null}
          </label>
        ) : null))}
      </fieldset>
      <div className="button-row">
        <button type="button" className="button" onClick={() => { setChecked(true); announce(verdict, { topic: `quiz-${block.id}` }); }}>Check answer</button>
      </div>
      {checked ? <p className="note mk-verdict">{verdict}</p> : null}
    </div>
  );
}

function Filter({ c, onCategory, onRange }: { c: ControlView; onCategory: (v: string | null) => void; onRange: (v: [number, number]) => void }) {
  const id = useId();
  if (c.kind === "category") {
    return (
      <div className="inline-field">
        <label htmlFor={id}>{c.label}</label>
        <select id={id} className="select" value={c.value ?? ""} onChange={(e) => onCategory(e.target.value === "" ? null : e.target.value)}>
          <option value="">All ({c.options.reduce((a, o) => a + o.count, 0)})</option>
          {c.options.map((o) => (<option key={o.value} value={o.value}>{o.value} ({o.count})</option>))}
        </select>
      </div>
    );
  }
  if (c.kind === "range") {
    const [lo, hi] = c.value;
    return (
      <fieldset className="mk-range">
        <legend>{c.label}{c.unit ? ` (${c.unit})` : ""}: {fmt(lo)} to {fmt(hi)}</legend>
        <label htmlFor={`${id}-lo`}>From</label>
        <input id={`${id}-lo`} type="range" min={c.min} max={c.max} step={c.step} value={lo} aria-valuetext={`from ${fmt(lo)}`} onChange={(e) => onRange([Math.min(Number(e.target.value), hi), hi])} />
        <label htmlFor={`${id}-hi`}>To</label>
        <input id={`${id}-hi`} type="range" min={c.min} max={c.max} step={c.step} value={hi} aria-valuetext={`to ${fmt(hi)}`} onChange={(e) => onRange([lo, Math.max(Number(e.target.value), lo)])} />
      </fieldset>
    );
  }
  return null;
}

function DataTable({ view, sourceNote }: { view: TableView; sourceNote: string }) {
  const rows = view.rows.map((cells, i) => ({ i, cells }));
  return (
    <>
      <p className="mk-summary">{view.summary} Select a column heading to sort by it.</p>
      <SortableTable
        caption={`${view.title}: ${rows.length} row${rows.length === 1 ? "" : "s"}`} rows={rows} rowKey={(r) => r.i} limit={100} emptyText="No rows with the current filters."
        columns={view.columns.map((c, k) => ({
          key: c.key, label: columnTitle(c), numeric: c.type === "number",
          value: (r: (typeof rows)[number]) => r.cells[k] ?? (c.type === "number" ? -Infinity : ""),
          format: (r: (typeof rows)[number]) => (r.cells[k] === null ? "–" : typeof r.cells[k] === "number" ? fmt(r.cells[k] as number) : String(r.cells[k])),
        }))}
      />
      <div className="button-row">
        <button type="button" className="button secondary small" onClick={() => download(`${fileSlug(view.title)}.csv`, toCsv({ columns: view.columns, rows: view.rows }, [view.title, sourceNote].filter(Boolean)), "text/csv")}>Save this table (CSV)</button>
      </div>
    </>
  );
}

export function ToolViewer({ tool, level = 1, provenance = "visitor", preview = false, focusBlockId = null }: ToolViewerProps) {
  const draw = useDraw();
  const [state, setState] = useState<ViewState>(emptyState);
  const data = useToolData(tool);
  const run = runTool(tool, state, data);
  const shaped = prepSentences(data);
  const sourceNote = [data.example ? "Example data, not real findings." : "", data.origin ? `Source: ${data.origin}` : "", ...(data.joined ?? []).map((j) => `Also uses ${j.title}${j.licence ? ` (${j.licence})` : ""}.`), shaped.length ? `Shaped by the maker: ${shaped.join(" ")}` : ""].filter(Boolean).join(" ");
  const filtered = run.rows.length !== run.total;

  const change = (next: ViewState) => {
    setState(next);
    const after = runTool(tool, next, data);
    announce([after.filterSummary, ...after.notes.map((n) => `Explanation: ${n.say}`)].join(" "), { topic: "filters" });
  };

  const usable = run.controls.filter((c) => c.kind !== "broken");
  const shown = data.loading ? [] : run.views.filter((v) => preview || v.kind !== "pending");
  const maker = provenance === "official" ? "Made by LogueBio." : `Made with LogueBio Create${tool.author ? ` by ${tool.author}` : ""}.`;

  return (
    <article className="mk-tool" data-preview={preview || undefined}>
      <header className="mk-head">
        <Heading level={level} title>{tool.title || (preview ? "Your tool’s name will appear here" : "Untitled tool")}</Heading>
        {tool.summary ? <p className="mk-lede">{tool.summary}</p> : null}
        <ul className="mk-badges" aria-label="About this tool">
          {data.example ? <li className="mk-badge" data-kind="example">Example data</li> : null}
          {provenance === "visitor" ? <li className="mk-badge">Made by a visitor, not checked by LogueBio</li> : provenance === "community" ? <li className="mk-badge">Community tool, reviewed</li> : <li className="mk-badge">LogueBio starter</li>}
          {tool.origin.kind === "remix" && tool.origin.fromTitle ? <li className="mk-badge">Remixed from “{tool.origin.fromTitle}”</li> : null}
        </ul>
      </header>

      {data.missing ? <p className="note">{data.missing}</p> : null}
      {!data.missing && !data.loading && data.changed?.length ? (
        <div className="note mk-changed"><p><strong>The data has changed since this tool was made. </strong>{data.changed.join(" ")}</p></div>
      ) : null}
      {data.loading ? <p className="mk-empty" role="status">Fetching the data for this tool…</p> : null}

      {usable.length && !data.loading ? (
        <section className="mk-filters" aria-label="Filters">
          <Heading level={level + 1}>Choose what to look at</Heading>
          <div className="mk-filter-row">
            {usable.map((c) => (
              <Filter key={c.control.id} c={c}
                onCategory={(v) => change({ ...state, category: { ...state.category, [c.control.id]: v } })}
                onRange={(v) => change({ ...state, range: { ...state.range, [c.control.id]: v } })} />
            ))}
            <button type="button" className="button secondary small" aria-disabled={!filtered} onClick={() => { if (filtered) change(emptyState()); }}>Show everything</button>
          </div>
          <p className="mk-status">{run.filterSummary} Every chart and table below follows these choices.</p>
          {run.notes.map((n) => (<p key={n.ruleId} className="note mk-rule"><strong>Explanation: </strong>{n.say}</p>))}
        </section>
      ) : null}
      {preview ? run.controls.filter((c) => c.kind === "broken").map((c) => (<p key={c.control.id} className="note"><strong>Filter “{c.label}” is not finished: </strong>{c.kind === "broken" ? c.message : ""}</p>)) : null}

      {!shown.length && preview && !data.loading ? <p className="mk-empty">Charts, tables and explanations appear here as you add them.</p> : null}

      {shown.map((v) => {
        const hid = `mk-h-${v.block.id}`;
        const focus = focusBlockId === v.block.id || undefined;
        if (v.kind === "prose") {
          const why = v.block.kind === "why";
          const heading = v.block.kind === "why" ? "Why this matters" : v.block.heading;
          return (
            <section key={v.block.id} className="mk-block" data-kind={why ? "why" : "text"} data-focus={focus} aria-labelledby={heading ? hid : undefined}>
              {heading ? <Heading level={level + 1} id={hid}>{heading}</Heading> : null}
              {v.block.body.trim() ? <Paragraphs text={v.block.body} /> : preview ? <p className="mk-empty">Nothing written yet.</p> : null}
            </section>
          );
        }
        if (v.kind === "quiz") {
          return (
            <section key={v.block.id} className="mk-block" data-kind="quiz" data-focus={focus} aria-labelledby={hid}>
              <Heading level={level + 1} id={hid}>Check your understanding</Heading>
              <Quiz block={v.block} />
            </section>
          );
        }
        if (v.kind === "pending") {
          return (
            <section key={v.block.id} className="mk-block" data-kind="pending" data-focus={focus}>
              <p className="note"><strong>Not finished: </strong>{v.message}</p>
            </section>
          );
        }
        return (
          <section key={v.block.id} className="mk-block" data-kind={v.kind} data-focus={focus} aria-labelledby={hid}>
            <Heading level={level + 1} id={hid}>{v.title}</Heading>
            {v.kind === "scatter" ? <ScatterFigure view={v} draw={draw} sourceNote={sourceNote} /> : v.kind === "bars" ? <BarsFigure view={v} draw={draw} sourceNote={sourceNote} /> : <DataTable view={v} sourceNote={sourceNote} />}
          </section>
        );
      })}

      {tool.data.source !== "none" && !data.missing && !data.loading ? (
        <footer className="mk-about" aria-label="About the data">
          <Heading level={level + 1}>About the data</Heading>
          <p><strong>{data.name}.</strong> {data.origin || (preview ? "Say where this data came from in the Data step." : "The maker did not say where this data came from.")}</p>
          {data.builtin?.licence ? <p>Licence: {data.builtin.licence}.{data.builtin.citation ? ` How to cite it: ${data.builtin.citation}` : ""}</p> : null}
          {data.joined?.map((j) => (
            <div key={j.id} className="mk-joined">
              <p><strong>Also uses {j.title}.</strong> {j.origin}{j.example ? " This is example data." : ""}</p>
              {j.licence ? <p>Licence: {j.licence}.{j.citation ? ` How to cite it: ${j.citation}` : ""}</p> : null}
              {j.limits.length ? (<><p>What {j.title.split(/[:(]/)[0].trim()} cannot tell you:</p><ul>{j.limits.map((l) => (<li key={l}>{l}</li>))}</ul></>) : null}
            </div>
          ))}
          {data.example ? <p><strong>This is example data.</strong> It is here to show how the charts work. Nothing in it is a real finding.</p> : null}
          {shaped.length ? (<><p>Before drawing anything, the maker shaped the data in {shaped.length === 1 ? "one step" : `${shaped.length} steps`}:</p><ol>{shaped.map((x, i) => (<li key={i}>{x}</li>))}</ol></>) : null}
          {data.limits.length ? (<><p>What it cannot tell you:</p><ul>{data.limits.map((l) => (<li key={l}>{l}</li>))}</ul></>) : null}
          <p className="mk-quiet">{maker} Charts and summaries describe the table as it is; they are not statistical tests.</p>
          <div className="button-row">
            <button type="button" className="button secondary small" onClick={() => download(`${fileSlug(tool.title || "data")}-data.csv`, toCsv(data.table, [data.name, sourceNote].filter(Boolean)), "text/csv")}>{shaped.length ? "Save the shaped data (CSV)" : "Save all the data (CSV)"}</button>
            {data.sourceTable ? <button type="button" className="button secondary small" onClick={() => download(`${fileSlug(tool.title || "data")}-original-data.csv`, toCsv(data.sourceTable!, [data.name, "As it was before the maker's shaping steps.", data.example ? "Example data, not real findings." : "", data.origin ? `Source: ${data.origin}` : ""].filter(Boolean)), "text/csv")}>Save the original data (CSV)</button> : null}
          </div>
        </footer>
      ) : null}
    </article>
  );
}
