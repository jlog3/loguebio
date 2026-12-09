"use client";
// Shaping the data: an ordered list of steps (keep rows, work out a column,
// sort into ranges, summarise groups, hide columns). Each shows what it did in
// one sentence with row counts, and changes to that sentence are announced.

import { announce } from "@repo/access";
import { bestMatch, binLabels, CALC_WORDS, columnTitle, datasetCatalog, datasetFingerprint, datasetState, findDataset, fmt, LIMITS, loadDataset, maxOf, median, minOf, MEASURE_WORDS, newId, PREP_NAMES, type CalcStep, type ColumnDef, type GroupMeasure, type JoinStep, type KeepStep, type PrepKind, type PrepStep, type Table } from "@repo/maker";
import { useEffect, useRef, useState } from "react";
import { CheckField, focusOn, NumberField, SelectField, TextField } from "./Fields";
import { useCoaching, useStudio, useTool } from "./StudioContext";

const PREP_HELP: Record<PrepKind, string> = {
  keep: "Look at part of the data, such as one species, or only values above a cut-off.",
  calc: "A new number from others, such as one length divided by another, or grams turned into kilograms.",
  bin: "Turn a number into named ranges, such as small, medium and large, so it can group and colour charts.",
  group: "One row per group, with how many rows it holds and their average, total, smallest or largest values.",
  hide: "Leave out columns that would distract from your question.",
  join: "Add columns from one of the site's datasets, matching rows on a shared column such as species name.",
};

const count = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
const numbers = (t: Table) => t.columns.filter((c) => c.type === "number");
const names = (t: Table) => t.columns.filter((c) => c.type !== "number");
const opts = (cols: ColumnDef[]) => cols.map((c) => ({ value: c.key, label: columnTitle(c) }));
const valuesOf = (t: Table, key: string) => {
  const i = t.columns.findIndex((c) => c.key === key);
  return i < 0 ? [] : [...new Set(t.rows.map((r) => r[i]).filter((v) => v !== null).map(String))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).slice(0, 300);
};
const middle = (t: Table, key: string) => {
  const i = t.columns.findIndex((c) => c.key === key);
  const m = median(t.rows.map((r) => r[i]).filter((v): v is number => typeof v === "number"));
  return Number.isFinite(m) ? Number(m.toPrecision(2)) : 0;
};

/** A first version of a step, filled in from the data as it stands. */
function starter(kind: PrepKind, t: Table): PrepStep {
  const id = newId("p");
  const [n1, n2] = numbers(t);
  const g = names(t).find((c) => c.type === "category") ?? names(t)[0];
  switch (kind) {
    case "keep":
      return g ? { id, kind, column: g.key, op: "is", value: valuesOf(t, g.key)[0] ?? "" } : { id, kind, column: n1?.key ?? "", op: "atLeast", value: n1 ? middle(t, n1.key) : 0 };
    case "calc":
      return n1 && n2 ? { id, kind, name: `${n1.label} to ${n2.label} ratio`, op: "ratio", a: n1.key, b: n2.key } : { id, kind, name: n1 ? `${n1.label} times 0.001` : "", op: "times", a: n1?.key ?? "", factor: 0.001 };
    case "bin":
      return { id, kind, name: n1 ? `${n1.label} range` : "", column: n1?.key ?? "", cuts: n1 ? [middle(t, n1.key)] : [] };
    case "group":
      return { id, kind, by: g ? [g.key] : [], measures: n1 ? [{ column: n1.key, measure: "mean" }] : [] };
    case "hide":
      return { id, kind, columns: [] };
    case "join":
      return { id, kind, datasetId: "", on: "", otherOn: "", columns: [], unmatched: "keep" };
  }
}

function JoinEditor({ step, input, ownId, patch }: { step: JoinStep; input: Table; ownId: string | null; patch: (p: Partial<PrepStep>) => void }) {
  // Reads the dataset registry, which lives outside React: opt out of the compiler's caching (see DECISIONS.md).
  "use no memo";
  const sets = datasetCatalog().filter((d) => d.id !== ownId);
  const other = step.datasetId ? findDataset(step.datasetId) : undefined;
  const state = step.datasetId ? datasetState(step.datasetId) : "idle";
  const [waiting, setWaiting] = useState<string | null>(null);

  const setUp = (id: string, t: Table) => {
    const m = bestMatch(input, t);
    const on = m?.on ?? "", otherOn = m?.otherOn ?? "";
    const columns = t.columns.filter((c) => c.key !== otherOn).slice(0, 3).map((c) => c.key);
    const fp = datasetFingerprint(id);
    patch({ datasetId: id, on, otherOn, columns, ...(fp ? { fingerprint: fp } : { fingerprint: undefined }) });
    const title = datasetCatalog().find((d) => d.id === id)?.title ?? id;
    announce(m ? `Matching ${input.columns.find((c) => c.key === on)?.label} with ${t.columns.find((c) => c.key === otherOn)?.label} in ${title}: ${m.rows.toLocaleString("en-US")} of ${count(input.rows.length, "row")} match. ${Math.min(3, t.columns.length - 1)} of its columns are ticked to bring in; change them below.` : `No column in your data shares values with ${title}. Choose the columns to match by hand.`, { topic: "shape-join" });
  };
  const choose = (id: string) => {
    if (!id) { patch({ datasetId: "", on: "", otherOn: "", columns: [], fingerprint: undefined }); return; }
    const ready = findDataset(id);
    if (ready) { setUp(id, ready.table); return; }
    patch({ datasetId: id, otherOn: "", columns: [], fingerprint: datasetFingerprint(id) });
    setWaiting(id);
    announce("Fetching that dataset…", { topic: "shape" });
    void loadDataset(id).then((ok) => {
      setWaiting((w) => (w === id ? null : w));
      const d = findDataset(id);
      if (ok && d) setUp(id, d.table);
      else announce("That dataset could not be fetched. Check your connection and try again.", { topic: "shape" });
    });
  };

  const mineCols = opts(input.columns);
  const theirCols = other ? opts(other.table.columns) : [];
  const pick = (key: string, list: { value: string }[]) => (key && list.some((o) => o.value === key) ? [] : [{ value: key, label: "Choose a column" }]);
  return (
    <>
      <SelectField label="Dataset to bring columns from" value={step.datasetId}
        options={[{ value: "", label: "Choose a dataset" }, ...sets.map((d) => ({ value: d.id, label: `${d.title}${d.example ? " (example data)" : ""}` }))]}
        help="Only the site's datasets can be brought in, so a tool never copies a public dataset into itself." onChange={choose} />
      {step.datasetId && !other ? (
        <p className="muted" role="status">{state === "failed" ? "That dataset could not be fetched. Check your connection, then choose it again." : waiting || state === "loading" ? "Fetching that dataset…" : "Choose the dataset again to fetch it."}</p>
      ) : null}
      {other ? (
        <>
          <div className="cr-row">
            <SelectField label="Match this column in your data" value={step.on} options={[...pick(step.on, mineCols), ...mineCols]} onChange={(v) => patch({ on: v })} />
            <SelectField label={`with this column in ${other.title.split(/[:(]/)[0].trim()}`} value={step.otherOn} options={[...pick(step.otherOn, theirCols), ...theirCols]} onChange={(v) => patch({ otherOn: v, columns: step.columns.filter((k) => k !== v) })}
              help="Names match when they are the same apart from capital letters and spaces at the ends." />
          </div>
          <fieldset className="cr-group">
            <legend>Columns to bring in</legend>
            {other.table.columns.filter((c) => c.key !== step.otherOn).map((c) => (
              <CheckField key={c.key} label={columnTitle(c)} checked={step.columns.includes(c.key)} onChange={(on) => patch({ columns: on ? [...step.columns, c.key] : step.columns.filter((k) => k !== c.key) })} />
            ))}
          </fieldset>
          <SelectField label="Rows in your data with no match" value={step.unmatched}
            options={[{ value: "keep", label: "Keep them, with empty new columns" }, { value: "drop", label: "Remove them" }]} onChange={(v) => patch({ unmatched: v === "drop" ? "drop" : "keep" })} />
        </>
      ) : null}
    </>
  );
}

function KeepEditor({ step, input, patch }: { step: KeepStep; input: Table; patch: (p: Partial<PrepStep>) => void }) {
  const col = input.columns.find((c) => c.key === step.column);
  const isNum = col?.type === "number";
  const ops = isNum
    ? [{ value: "atLeast", label: "is at least" }, { value: "atMost", label: "is at most" }, { value: "hasValue", label: "has a value" }]
    : [{ value: "is", label: "is" }, { value: "isNot", label: "is not" }, { value: "hasValue", label: "has a value" }];
  const values = col && !isNum ? valuesOf(input, col.key) : [];
  return (
    <div className="cr-row">
      <SelectField label="Keep rows where" value={step.column} options={[...(col ? [] : [{ value: step.column, label: "Choose a column" }]), ...opts(input.columns)]}
        onChange={(v) => { const c = input.columns.find((x) => x.key === v); patch(c?.type === "number" ? { column: v, op: "atLeast", value: middle(input, v) } : { column: v, op: "is", value: valuesOf(input, v)[0] ?? "" }); }} />
      <SelectField label="Condition" value={step.op} options={ops} onChange={(v) => patch({ op: v as KeepStep["op"], value: v === "hasValue" ? undefined : step.value ?? (isNum ? middle(input, step.column) : values[0]) })} />
      {step.op === "hasValue" ? null : isNum ? (
        <NumberField label={`Value${col?.unit ? ` (${col.unit})` : ""}`} value={typeof step.value === "number" ? step.value : NaN} onChange={(v) => patch({ value: v })} />
      ) : col?.type === "category" ? (
        <SelectField label="Value" value={String(step.value ?? "")} options={values.map((v) => ({ value: v, label: v }))} onChange={(v) => patch({ value: v })} />
      ) : (
        <TextField label="Value" value={String(step.value ?? "")} onChange={(v) => patch({ value: v })} help="Rows whose value matches exactly." />
      )}
    </div>
  );
}

function CalcEditor({ step, input, patch }: { step: CalcStep; input: Table; patch: (p: Partial<PrepStep>) => void }) {
  const nums = opts(numbers(input));
  const binary = CALC_WORDS[step.op].binary;
  const choose = (key: string | undefined) => (key && nums.some((n) => n.value === key) ? [] : [{ value: key ?? "", label: "Choose a column" }]);
  return (
    <>
      <TextField label="Name of the new column" value={step.name} maxLength={80} onChange={(v) => patch({ name: v })} />
      <div className="cr-row">
        <SelectField label="Calculation" value={step.op} options={Object.entries(CALC_WORDS).map(([k, w]) => ({ value: k, label: w.name }))}
          onChange={(v) => { const op = v as CalcStep["op"]; patch(CALC_WORDS[op].binary ? { op, b: step.b ?? nums.find((n) => n.value !== step.a)?.value } : op === "times" ? { op, factor: step.factor ?? 0.001 } : { op }); }} />
        <SelectField label="First column" value={step.a} options={[...choose(step.a), ...nums]} onChange={(v) => patch({ a: v })} />
        {binary ? <SelectField label="Second column" value={step.b ?? ""} options={[...choose(step.b), ...nums]} onChange={(v) => patch({ b: v })} /> : null}
        {step.op === "times" ? <NumberField label="Multiply by" value={step.factor ?? NaN} onChange={(v) => patch({ factor: v })} help="0.001 turns grams into kilograms; 0.1 turns millimetres into centimetres." /> : null}
        <TextField label="Unit (optional)" value={step.unit ?? ""} maxLength={24} onChange={(v) => patch({ unit: v || undefined })} />
      </div>
    </>
  );
}

const parseCuts = (v: string) => [...new Set(v.split(/[,;\s]+/).filter(Boolean).map(Number).filter(Number.isFinite))].sort((a, b) => a - b).slice(0, LIMITS.cuts);
const parseNames = (v: string) => { const l = v.split("\n").slice(0, LIMITS.cuts + 1); return l.some((x) => x.trim()) ? l : undefined; };

function BinEditor({ step, input, patch }: { step: Extract<PrepStep, { kind: "bin" }>; input: Table; patch: (p: Partial<PrepStep>) => void }) {
  const col = input.columns.find((c) => c.key === step.column);
  const i = input.columns.findIndex((c) => c.key === step.column);
  const xs = input.rows.map((r) => r[i]).filter((v): v is number => typeof v === "number");
  // Typed text is kept while it still says what the step holds (so "40, " can be typed); after undo it follows the step.
  const [typedCuts, setCutText] = useState(step.cuts.join(", "));
  const [typedNames, setNameText] = useState((step.labels ?? []).join("\n"));
  const cutText = parseCuts(typedCuts).join() === step.cuts.join() ? typedCuts : step.cuts.join(", ");
  const nameText = parseNames(typedNames)?.join("\n") === step.labels?.join("\n") ? typedNames : (step.labels ?? []).join("\n");
  const labels = binLabels(step, col?.unit);
  return (
    <>
      <TextField label="Name of the new column" value={step.name} maxLength={80} onChange={(v) => patch({ name: v })} />
      <SelectField label="Number column to sort" value={step.column} options={[...(col ? [] : [{ value: step.column, label: "Choose a column" }]), ...opts(numbers(input))]}
        onChange={(v) => { const c = [middle(input, v)]; setCutText(c.join(", ")); patch({ column: v, cuts: c }); }} />
      <TextField label="Cut at" value={cutText} placeholder="40, 45"
        help={<>Numbers separated by commas. Each starts a new range.{xs.length ? ` Values here run from ${fmt(minOf(xs))} to ${fmt(maxOf(xs))}${col?.unit ? ` ${col.unit}` : ""}.` : ""}</>}
        onChange={(v) => { setCutText(v); patch({ cuts: parseCuts(v) }); }} />
      <TextField label="Names for the ranges (optional)" value={nameText} multiline rows={Math.min(LIMITS.cuts + 1, labels.length)}
        help={<>One per line, lowest first. Empty lines keep the number. Now: {labels.join("; ")}.</>}
        onChange={(v) => { setNameText(v); patch({ labels: parseNames(v) }); }} />
    </>
  );
}

function GroupEditor({ step, input, patch }: { step: Extract<PrepStep, { kind: "group" }>; input: Table; patch: (p: Partial<PrepStep>) => void }) {
  const groupable = opts(input.columns);
  const nums = opts(numbers(input));
  const [first, second] = step.by;
  return (
    <>
      <div className="cr-row">
        <SelectField label="Group by" value={first ?? ""} options={[...(first ? [] : [{ value: "", label: "Choose a column" }]), ...groupable]} onChange={(v) => patch({ by: [v, ...(second && second !== v ? [second] : [])] })} />
        <SelectField label="And by (optional)" value={second ?? ""} options={[{ value: "", label: "Nothing else" }, ...groupable.filter((g) => g.value !== first)]} onChange={(v) => patch({ by: v ? [first, v] : [first] })} />
      </div>
      <fieldset className="cr-group">
        <legend>For each group, show</legend>
        <p className="control-help">The number of rows in each group is always included.</p>
        {step.measures.map((m, k) => (
          <div key={k} className="cr-row">
            <SelectField label={`Summary ${k + 1}`} value={m.measure} options={Object.entries(MEASURE_WORDS).map(([v, l]) => ({ value: v, label: l }))} onChange={(v) => patch({ measures: step.measures.map((x, j) => (j === k ? { ...x, measure: v as GroupMeasure } : x)) })} />
            <SelectField label={`of (summary ${k + 1})`} value={m.column} options={[...(nums.some((n) => n.value === m.column) ? [] : [{ value: m.column, label: "Choose a column" }]), ...nums]} onChange={(v) => patch({ measures: step.measures.map((x, j) => (j === k ? { ...x, column: v } : x)) })} />
            <div className="control cr-row-end"><button type="button" className="button secondary small" aria-label={`Remove summary ${k + 1}`} data-focus-id={`msr-${step.id}-${k}`} onClick={() => { patch({ measures: step.measures.filter((_, j) => j !== k) }); focusOn(`addmsr-${step.id}`); }}>Remove</button></div>
          </div>
        ))}
        {step.measures.length < LIMITS.measures && nums.length ? (
          <div className="button-row"><button type="button" className="button secondary small" data-focus-id={`addmsr-${step.id}`} onClick={() => { patch({ measures: [...step.measures, { column: nums[0].value, measure: "mean" }] }); announce(`Summary ${step.measures.length + 1} added.`, { topic: "shape" }); }}>Add a summary</button></div>
        ) : null}
      </fieldset>
    </>
  );
}

function HideEditor({ step, input, patch }: { step: Extract<PrepStep, { kind: "hide" }>; input: Table; patch: (p: Partial<PrepStep>) => void }) {
  return (
    <fieldset className="cr-group">
      <legend>Columns to hide</legend>
      {input.columns.map((c) => (
        <CheckField key={c.key} label={columnTitle(c)} checked={step.columns.includes(c.key)} onChange={(on) => patch({ columns: on ? [...step.columns, c.key] : step.columns.filter((k) => k !== c.key) })} />
      ))}
    </fieldset>
  );
}

export function ShapeData() {
  const store = useStudio();
  const tool = useTool();
  const { data } = useCoaching();
  const steps = tool.prepare ?? [];
  const prep = data.prep;
  const reports = prep ?? [];
  const source = data.sourceTable ?? data.table;

  const setSteps = (next: PrepStep[]) => store.update((t) => ({ ...t, prepare: next.length ? next : undefined }));
  const patch = (id: string, p: Partial<PrepStep>) => setSteps(steps.map((s) => (s.id === id ? ({ ...s, ...p } as PrepStep) : s)));

  // Announce a step's result when it changes, not on first sight.
  const heard = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    const now = new Map((prep ?? []).map((r, i) => [r.stepId, `Shaping step ${i + 1}: ${r.problem ? `not finished. ${r.problem}` : r.sentence}`]));
    const before = heard.current;
    heard.current = now;
    if (!before) return;
    for (const [id, text] of now) if (before.has(id) && before.get(id) !== text) announce(text, { topic: "shape" });
  }, [prep]);

  const add = (kind: PrepKind) => {
    const step = starter(kind, data.table);
    setSteps([...steps, step]);
    announce(`Shaping step ${steps.length + 1} added: ${PREP_NAMES[kind]}. Its settings follow.`, { topic: "shape" });
    focusOn(`prep-${step.id}`);
  };

  return (
    <section className="cr-shape" aria-labelledby="shape-h">
      <h3 id="shape-h" tabIndex={-1} data-focus-id="shape-h">Shape the data (optional)</h3>
      <p>Shaping steps run in order, before any chart sees the data. The data itself is never changed: remove a step and it is as if it never ran. Visitors are told every step, and can save the data both before and after.</p>
      {steps.length ? (
        <ol className="cr-prep-list">
          {steps.map((s, i) => {
            const r = reports.find((x) => x.stepId === s.id);
            const input = r?.input ?? source;
            const name = `shaping step ${i + 1}`;
            return (
              <li key={s.id} className="cr-prep" data-problem={r?.problem ? "" : undefined}>
                <h4 tabIndex={-1} data-focus-id={`prep-${s.id}`}>{i + 1}. {PREP_NAMES[s.kind]}</h4>
                {s.kind === "keep" ? <KeepEditor step={s} input={input} patch={(p) => patch(s.id, p)} />
                  : s.kind === "calc" ? <CalcEditor step={s} input={input} patch={(p) => patch(s.id, p)} />
                  : s.kind === "bin" ? <BinEditor step={s} input={input} patch={(p) => patch(s.id, p)} />
                  : s.kind === "group" ? <GroupEditor step={s} input={input} patch={(p) => patch(s.id, p)} />
                  : s.kind === "join" ? <JoinEditor step={s} input={input} ownId={tool.data.source === "builtin" ? tool.data.datasetId : null} patch={(p) => patch(s.id, p)} />
                  : <HideEditor step={s} input={input} patch={(p) => patch(s.id, p)} />}
                {r ? (r.problem ? <p className="note"><strong>Not finished: </strong>{r.problem} Until then this step is skipped.</p> : <p className="cr-prep-result"><strong>Result: </strong>{r.sentence}</p>) : null}
                <div className="button-row">
                  <button type="button" className="button secondary small" aria-label={`Up: move ${name} earlier`} aria-disabled={i === 0 || undefined} onClick={() => { if (i === 0) return; const n = [...steps]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setSteps(n); announce(`${PREP_NAMES[s.kind]} is now shaping step ${i}.`, { topic: "shape" }); }}>Up</button>
                  <button type="button" className="button secondary small" aria-label={`Down: move ${name} later`} aria-disabled={i === steps.length - 1 || undefined} onClick={() => { if (i === steps.length - 1) return; const n = [...steps]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setSteps(n); announce(`${PREP_NAMES[s.kind]} is now shaping step ${i + 2}.`, { topic: "shape" }); }}>Down</button>
                  <button type="button" className="button secondary small" aria-label={`Remove this shaping step (${name})`}
                    onClick={() => { const prev = steps[i - 1] ?? steps[i + 1]; setSteps(steps.filter((x) => x.id !== s.id)); announce(`Shaping step removed. Undo brings it back.`, { topic: "shape" }); focusOn(prev ? `prep-${prev.id}` : "add-prep"); }}>
                    Remove this shaping step
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      ) : null}
      {steps.length ? <p><strong>After shaping: </strong>{count(data.table.rows.length, "row")} and {count(data.table.columns.length, "column")}, from {count(source.rows.length, "row")} and {count(source.columns.length, "column")}.</p> : null}
      {steps.length < LIMITS.steps ? (
        <fieldset className="cr-group">
          <legend>Add a shaping step</legend>
          <ul className="cr-prep-add">
            {(Object.keys(PREP_NAMES) as PrepKind[]).map((k, n) => (
              <li key={k}>
                <button type="button" className="button secondary small" data-focus-id={n === 0 ? "add-prep" : undefined} aria-describedby={`prep-help-${k}`} onClick={() => add(k)}>{PREP_NAMES[k]}</button>
                <span id={`prep-help-${k}`} className="control-help">{PREP_HELP[k]}</span>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : <p className="muted">That is the most shaping steps a tool can have ({LIMITS.steps}).</p>}
    </section>
  );
}
