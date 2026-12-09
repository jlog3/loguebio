"use client";
// Editing the parts of a tool: the ordered list of blocks, the filters, and
// the "when… show…" steps. Everything is done with ordinary buttons and form
// fields, so it works the same with a mouse, touch, keyboard, switch or voice.

import { announce } from "@repo/access";
import { BLOCK_NAMES, blockLabel, columnTitle, DENSE_POINTS, LIMITS, MAX_POINTS, newId, runTool, type Advice, type Block, type BlockKind, type ColumnDef, type Control, type Measure, type RefLine, type Rule } from "@repo/maker";
import { CoachNotes } from "./Coach";
import { CheckField, focusOn, NumberField, SelectField, TextField } from "./Fields";
import { useCoaching, useSnapshot, useStudio, useTool } from "./StudioContext";

const opt = (cols: ColumnDef[]) => cols.map((c) => ({ value: c.key, label: columnTitle(c) }));
const TAKEAWAY_HELP = "One line shown above the chart: what to notice, or something to find.";

function useColumns() {
  const { data } = useCoaching();
  const cols = data.table.columns;
  return { all: cols, numbers: cols.filter((c) => c.type === "number"), names: cols.filter((c) => c.type === "category"), data };
}

/** A new part of the given kind, filled in with sensible columns where it can be. */
export function makeBlock(kind: BlockKind, numbers: ColumnDef[], names: ColumnDef[]): Block {
  const id = newId("b");
  switch (kind) {
    case "scatter": return { id, kind, title: "", x: numbers[0]?.key ?? "", y: (numbers[1] ?? numbers[0])?.key ?? "" };
    case "bars": return { id, kind, title: "", category: names[0]?.key ?? "", measure: "count" };
    case "histogram": return { id, kind, title: "", column: numbers[0]?.key ?? "" };
    case "table": return { id, kind, title: "" };
    case "text": return { id, kind, heading: "", body: "" };
    case "why": return { id, kind, body: "" };
    case "quiz": return { id, kind, question: "", options: ["", ""], answer: 0, explain: "" };
  }
}

const ADD_HELP: Record<BlockKind, string> = {
  scatter: "Two numbers against each other, one point per row (or squares counting the rows, when there are many). Shows whether they go together.",
  bars: "One bar per group: how many rows, or the typical value of a number.",
  histogram: "How one number is spread: where most values sit and how far the rest reach.",
  table: "The rows themselves, sortable. Lets visitors look things up.",
  why: "A few sentences at the top on what this is and why anyone looks at it.",
  text: "A heading and text: background, definitions, or what the data cannot show.",
  quiz: "One multiple-choice question that can be answered from your tool.",
};

export function AddParts({ kinds, label }: { kinds: BlockKind[]; label: string }) {
  const store = useStudio();
  const tool = useTool();
  const { numbers, names } = useColumns();
  const full = tool.blocks.length >= LIMITS.blocks;
  return (
    <div className="cr-add" role="group" aria-label={label}>
      <ul>
        {kinds.map((k) => (
          <li key={k}>
            <button
              type="button" className="button secondary" data-focus-id={`add-${k}`} aria-disabled={full || undefined}
              onClick={() => {
                if (full) { announce(`A tool can have at most ${LIMITS.blocks} parts.`, { topic: "parts" }); return; }
                const b = makeBlock(k, numbers, names);
                store.addBlock(b, k === "why");
                announce(`${BLOCK_NAMES[k]} added${k === "why" ? " at the top" : " at the end"}. It is open for editing, and shown in the preview.`, { topic: "parts" });
                focusOn(`part-${b.id}`);
              }}
            >
              Add {BLOCK_NAMES[k].toLowerCase()}
            </button>
            <span className="cr-add-help">{ADD_HELP[k]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RefLines({ block, numbers }: { block: Extract<Block, { kind: "scatter" }>; numbers: ColumnDef[] }) {
  const store = useStudio();
  const lines = block.refLines ?? [];
  const set = (next: RefLine[]) => store.patchBlock(block.id, { refLines: next.length ? next : undefined });
  const name = (axis: "x" | "y") => numbers.find((c) => c.key === (axis === "x" ? block.x : block.y))?.label ?? axis;
  return (
    <fieldset className="cr-group">
      <legend>Marker lines</legend>
      <p className="control-help">A dashed line across the chart at a value that matters, such as a quality cut-off. The chart’s summary counts the points beyond it.</p>
      {lines.map((l, i) => (
        <div key={i} className="cr-row">
          <SelectField label={`Line ${i + 1} marks a value of`} value={l.axis} onChange={(v) => set(lines.map((x, k) => (k === i ? { ...x, axis: v === "x" ? "x" : "y" } : x)))} options={[{ value: "x", label: `${name("x")} (across)` }, { value: "y", label: `${name("y")} (up)` }]} />
          <NumberField label="Value" value={l.value} onChange={(v) => set(lines.map((x, k) => (k === i ? { ...x, value: v } : x)))} />
          <TextField label="What it is called" value={l.label} placeholder="the 90% line" onChange={(v) => set(lines.map((x, k) => (k === i ? { ...x, label: v } : x)))} />
          <button type="button" className="button secondary small" aria-label={`Remove line ${i + 1}`} onClick={() => { set(lines.filter((_, k) => k !== i)); focusOn(`addline-${block.id}`); }}>Remove</button>
        </div>
      ))}
      {lines.length < LIMITS.refLines ? (
        <button type="button" className="button secondary small" data-focus-id={`addline-${block.id}`} onClick={() => set([...lines, { axis: "x", value: 0, label: "" }])}>Add a marker line</button>
      ) : null}
    </fieldset>
  );
}

function QuizEditor({ block }: { block: Extract<Block, { kind: "quiz" }> }) {
  const store = useStudio();
  const patch = (p: Partial<typeof block>) => store.patchBlock(block.id, p);
  return (
    <>
      <TextField label="Question" value={block.question} onChange={(v) => patch({ question: v })} help="Ask something that can be answered by looking at your charts, so answering it means using them." />
      <fieldset className="cr-group">
        <legend>Answers</legend>
        {block.options.map((o, i) => (
          <div key={i} className="cr-row">
            <TextField label={`Answer ${i + 1}`} value={o} onChange={(v) => patch({ options: block.options.map((x, k) => (k === i ? v : x)) })} />
            <label className="check"><input type="radio" name={`right-${block.id}`} checked={block.answer === i} onChange={() => patch({ answer: i })} />Right answer</label>
            {block.options.length > 2 ? (
              <button type="button" className="button secondary small" aria-label={`Remove answer ${i + 1}`} onClick={() => { patch({ options: block.options.filter((_, k) => k !== i), answer: block.answer === i ? 0 : block.answer > i ? block.answer - 1 : block.answer }); focusOn(`addopt-${block.id}`); }}>Remove</button>
            ) : null}
          </div>
        ))}
        {block.options.length < LIMITS.options ? (<button type="button" className="button secondary small" data-focus-id={`addopt-${block.id}`} onClick={() => patch({ options: [...block.options, ""] })}>Add an answer</button>) : null}
      </fieldset>
      <TextField label="Why the right answer is right" value={block.explain} multiline onChange={(v) => patch({ explain: v })} help="Shown after any answer. This is where the learning happens: say how to work it out." />
    </>
  );
}

function Editor({ block }: { block: Block }) {
  const store = useStudio();
  const { all, numbers, names, data } = useColumns();
  const patch = (p: Partial<Block>) => store.patchBlock(block.id, p);
  const needNumbers = <p className="note">This data has no number columns, so this chart has nothing to draw. Check the column types in the Data step.</p>;
  const needNames = <p className="note">This data has no columns of named groups, so there is nothing to compare. Check the column types in the Data step.</p>;
  switch (block.kind) {
    case "scatter": {
      if (!numbers.length) return needNumbers;
      const positive = (key: string) => { const i = all.findIndex((c) => c.key === key); return i >= 0 && data.table.rows.every((r) => r[i] === null || (r[i] as number) > 0); };
      return (
        <>
          <div className="cr-row">
            <SelectField label="Across (x)" value={block.x} options={opt(numbers)} onChange={(v) => patch({ x: v })} />
            <SelectField label="Up (y)" value={block.y} options={opt(numbers)} onChange={(v) => patch({ y: v })} />
            <SelectField label="A shape and colour for each" value={block.groupBy ?? ""} options={[{ value: "", label: "No groups" }, ...opt(names)]} onChange={(v) => patch({ groupBy: v || undefined })} help="Shapes mean nobody has to rely on colour." />
          </div>
          <TextField label="Chart title" value={block.title} onChange={(v) => patch({ title: v })} placeholder="Leave empty to name it after its columns" />
          <div className="cr-row">
            <CheckField label="Log scale across" checked={block.logX === true} onChange={(v) => patch({ logX: v || undefined })} help={positive(block.x) ? "Each step is ten times the last." : "Some values are zero or below; a log scale leaves those rows out."} />
            <CheckField label="Log scale up" checked={block.logY === true} onChange={(v) => patch({ logY: v || undefined })} help={positive(block.y) ? "Each step is ten times the last." : "Some values are zero or below; a log scale leaves those rows out."} />
          </div>
          <SelectField label="Draw as" value={block.draw ?? "auto"}
            options={[
              { value: "auto", label: `Automatic: points up to ${DENSE_POINTS.toLocaleString("en-US")} rows, then squares` },
              { value: "points", label: `Always one point per row (up to ${MAX_POINTS.toLocaleString("en-US")})` },
              { value: "grid", label: "Always squares counting the rows" },
            ]}
            onChange={(v) => patch({ draw: v === "points" || v === "grid" ? v : undefined })}
            help={`This data has ${data.table.rows.length.toLocaleString("en-US")} rows. With many rows, points pile on top of each other and hide how many there are; squares count them instead, and still show a square holding a single unusual row.`} />
          <RefLines block={block} numbers={numbers} />
          <TextField label="What to look for" value={block.takeaway ?? ""} multiline rows={2} onChange={(v) => patch({ takeaway: v || undefined })} help={TAKEAWAY_HELP} />
        </>
      );
    }
    case "bars": {
      if (!names.length) return needNames;
      const measures: { value: Measure; label: string }[] = [{ value: "count", label: "How many rows" }, { value: "mean", label: "Mean of a number" }, { value: "median", label: "Median (middle value) of a number" }, { value: "sum", label: "Total of a number" }];
      return (
        <>
          <div className="cr-row">
            <SelectField label="One bar for each" value={block.category} options={opt(names)} onChange={(v) => patch({ category: v })} />
            <SelectField label="Bar length shows" value={block.measure} options={numbers.length ? measures : measures.slice(0, 1)} onChange={(v) => patch({ measure: v as Measure, value: v === "count" ? undefined : block.value ?? numbers[0]?.key })} />
            {block.measure !== "count" ? <SelectField label="Of which number" value={block.value ?? ""} options={opt(numbers)} onChange={(v) => patch({ value: v })} /> : null}
          </div>
          <TextField label="Chart title" value={block.title} onChange={(v) => patch({ title: v })} placeholder="Leave empty to name it after its columns" />
          <TextField label="What to look for" value={block.takeaway ?? ""} multiline rows={2} onChange={(v) => patch({ takeaway: v || undefined })} help={TAKEAWAY_HELP} />
        </>
      );
    }
    case "histogram":
      if (!numbers.length) return needNumbers;
      return (
        <>
          <SelectField label="Show the spread of" value={block.column} options={opt(numbers)} onChange={(v) => patch({ column: v })} />
          <TextField label="Chart title" value={block.title} onChange={(v) => patch({ title: v })} placeholder="Leave empty to name it after its column" />
          <TextField label="What to look for" value={block.takeaway ?? ""} multiline rows={2} onChange={(v) => patch({ takeaway: v || undefined })} help={TAKEAWAY_HELP} />
        </>
      );
    case "table": {
      const chosen = block.columns ?? all.map((c) => c.key);
      return (
        <>
          <TextField label="Table title" value={block.title} onChange={(v) => patch({ title: v })} placeholder="The data" />
          <fieldset className="cr-group">
            <legend>Columns to show</legend>
            <div className="cr-checks">
              {all.map((c) => (
                <label key={c.key} className="check">
                  <input type="checkbox" checked={chosen.includes(c.key)} onChange={(e) => { const next = all.map((x) => x.key).filter((k) => (k === c.key ? e.target.checked : chosen.includes(k))); patch({ columns: next.length === all.length || !next.length ? undefined : next }); }} />
                  {c.label}
                </label>
              ))}
            </div>
          </fieldset>
        </>
      );
    }
    case "text":
      return (
        <>
          <TextField label="Heading" value={block.heading} onChange={(v) => patch({ heading: v })} />
          <TextField label="Text" value={block.body} multiline rows={5} onChange={(v) => patch({ body: v })} help="Leave an empty line between paragraphs. Short sentences and everyday words reach the most people." />
        </>
      );
    case "why":
      return <TextField label="Why this matters" value={block.body} multiline rows={5} onChange={(v) => patch({ body: v })} help="What is this data, and why does anyone look at it? Write for someone who has never met the subject." />;
    case "quiz":
      return <QuizEditor block={block} />;
  }
}

/** Every part of the tool, in order. One is open for editing at a time; all can be moved or removed. */
export function Outline({ notes }: { notes: Advice[] }) {
  const store = useStudio();
  const snap = useSnapshot();
  const tool = useTool();
  if (!tool.blocks.length) return <p className="cr-empty">No parts yet. Add one below and it appears here and in the preview.</p>;
  return (
    <ol className="cr-parts" aria-label="Parts of your tool, in order">
      {tool.blocks.map((b, i) => {
        const open = snap.openBlockId === b.id;
        const label = blockLabel(b);
        const mine = notes.filter((n) => n.blockId === b.id);
        const fixes = mine.filter((n) => n.level === "fix").length;
        return (
          <li key={b.id} className="cr-part" data-open={open || undefined}>
            <div className="cr-part-head">
              <button type="button" className="cr-part-toggle" aria-expanded={open} data-focus-id={`part-${b.id}`} onClick={() => store.openBlock(open ? null : b.id)}>
                <span className="cr-part-n">{i + 1}</span>
                <span className="cr-part-name">{label}</span>
                {fixes ? <span className="cr-part-flag">Needs finishing</span> : mine.length ? <span className="cr-part-flag" data-soft="">{mine.length} note{mine.length === 1 ? "" : "s"}</span> : null}
              </button>
              <div className="cr-part-moves">
                <button type="button" className="button secondary small" aria-label={`Up: move ${label} earlier`} aria-disabled={i === 0 || undefined} onClick={() => { if (i === 0) return; store.moveBlock(b.id, -1); announce(`${label} is now part ${i} of ${tool.blocks.length}.`, { topic: "parts" }); }}>Up</button>
                <button type="button" className="button secondary small" aria-label={`Down: move ${label} later`} aria-disabled={i === tool.blocks.length - 1 || undefined} onClick={() => { if (i === tool.blocks.length - 1) return; store.moveBlock(b.id, 1); announce(`${label} is now part ${i + 2} of ${tool.blocks.length}.`, { topic: "parts" }); }}>Down</button>
              </div>
            </div>
            {open ? (
              <div className="cr-part-body">
                <Editor block={b} />
                <CoachNotes notes={mine} label={`Coach notes for ${label}`} />
                <div className="button-row">
                  <button
                    type="button" className="button secondary small" aria-label={`Remove this part: ${label}`}
                    onClick={() => {
                      const neighbour = tool.blocks[i - 1] ?? tool.blocks[i + 1];
                      store.removeBlock(b.id);
                      announce(`${label} removed. Undo brings it back.`, { topic: "parts" });
                      focusOn(neighbour ? `part-${neighbour.id}` : "undo");
                    }}
                  >
                    Remove this part
                  </button>
                </div>
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

// ─── Filters ─────────────────────────────────────────────────────────────────

export function FiltersEditor() {
  const store = useStudio();
  const tool = useTool();
  const { numbers, names, all } = useColumns();
  const usable = [...names, ...numbers];
  const setControls = (controls: Control[]) => store.update((t) => ({ ...t, controls, rules: t.rules.filter((r) => controls.some((c) => c.id === r.controlId)) }));
  const kindOf = (key: string): Control["kind"] => (all.find((c) => c.key === key)?.type === "number" ? "range" : "category");
  if (!usable.length) return null;
  return (
    <fieldset className="cr-group">
      <legend>Filters for visitors</legend>
      <p className="control-help">A filter lets visitors narrow the data themselves: one group from a list, or a range of a number. Every chart and table follows it at once, which is how people find patterns for themselves.</p>
      {tool.controls.map((c, i) => (
        <div key={c.id} className="cr-row">
          <SelectField label={`Filter ${i + 1}: by`} value={c.column} options={opt(usable)} focusId={`filter-${c.id}`} onChange={(v) => setControls(tool.controls.map((x) => (x.id === c.id ? { ...x, column: v, kind: kindOf(v), label: all.find((k) => k.key === v)?.label ?? "" } : x)))} help={c.kind === "range" ? "Visitors set a lowest and highest value." : "Visitors pick one group, or all."} />
          <TextField label="Label visitors see" value={c.label} onChange={(v) => setControls(tool.controls.map((x) => (x.id === c.id ? { ...x, label: v } : x)))} />
          <button type="button" className="button secondary small" aria-label={`Remove filter ${i + 1}: ${c.label}`} onClick={() => { setControls(tool.controls.filter((x) => x.id !== c.id)); announce("Filter removed.", { topic: "parts" }); focusOn("add-filter"); }}>Remove</button>
        </div>
      ))}
      {tool.controls.length < LIMITS.controls ? (
        <button
          type="button" className="button secondary" data-focus-id="add-filter"
          onClick={() => {
            const free = usable.find((c) => !tool.controls.some((x) => x.column === c.key)) ?? usable[0];
            const id = newId("c");
            setControls([...tool.controls, { id, kind: kindOf(free.key), column: free.key, label: free.label }]);
            announce(`Filter by ${free.label} added. It appears at the top of the preview.`, { topic: "parts" });
            focusOn(`filter-${id}`);
          }}
        >
          Add a filter
        </button>
      ) : null}
    </fieldset>
  );
}

// ─── "When… show…" ───────────────────────────────────────────────────────────

export function RulesEditor() {
  const store = useStudio();
  const tool = useTool();
  const { data } = useCoaching();
  const controls = runTool(tool, undefined, data).controls.filter((c) => c.kind !== "broken");
  const setRules = (rules: Rule[]) => store.update((t) => ({ ...t, rules }));
  const patch = (id: string, p: Partial<Rule>) => setRules(tool.rules.map((r) => (r.id === id ? { ...r, ...p } : r)));
  return (
    <fieldset className="cr-group">
      <legend>When a visitor chooses… show an explanation</legend>
      <p className="control-help">An explanation that appears at the moment a visitor makes a choice lands better than one they have to scroll to. Example: when Sample is S2, explain what was different about that sample.</p>
      {!controls.length ? <p className="note">These steps react to filters, and this tool has none yet. Add a filter in the Views step first.</p> : null}
      {tool.rules.map((r, i) => {
        const c = controls.find((x) => x.control.id === r.controlId) ?? controls[0];
        if (!c) return null;
        return (
          <div key={r.id} className="cr-rule">
            <div className="cr-row">
              <SelectField
                label={`Step ${i + 1}: when`} value={c.control.id} focusId={`rule-${r.id}`} options={controls.map((x) => ({ value: x.control.id, label: x.label }))}
                onChange={(v) => { const n = controls.find((x) => x.control.id === v)!; patch(r.id, { controlId: v, op: n.kind === "category" ? "is" : "atLeast", value: n.kind === "category" ? n.options[0]?.value ?? "" : n.kind === "range" ? n.min : "" }); }}
              />
              {c.kind === "category" ? (
                <SelectField label="is" value={String(r.value)} options={c.options.map((o) => ({ value: o.value, label: o.value }))} onChange={(v) => patch(r.id, { op: "is", value: v })} />
              ) : c.kind === "range" ? (
                <>
                  <SelectField label="has its" value={r.op === "atMost" ? "atMost" : "atLeast"} options={[{ value: "atLeast", label: "lowest value raised to at least" }, { value: "atMost", label: "highest value lowered to at most" }]} onChange={(v) => patch(r.id, { op: v as Rule["op"] })} />
                  <NumberField label="Value" value={typeof r.value === "number" ? r.value : c.min} onChange={(v) => patch(r.id, { value: v })} help={`Between ${c.min} and ${c.max}.`} />
                </>
              ) : null}
            </div>
            <TextField label="show this explanation" value={r.say} multiline rows={2} onChange={(v) => patch(r.id, { say: v })} />
            <button type="button" className="button secondary small" aria-label={`Remove this step (step ${i + 1})`} onClick={() => { setRules(tool.rules.filter((x) => x.id !== r.id)); announce("Step removed.", { topic: "parts" }); focusOn("add-rule"); }}>Remove this step</button>
          </div>
        );
      })}
      {controls.length && tool.rules.length < LIMITS.rules ? (
        <button
          type="button" className="button secondary" data-focus-id="add-rule"
          onClick={() => {
            const c = controls[0];
            const id = newId("r");
            setRules([...tool.rules, { id, controlId: c.control.id, op: c.kind === "category" ? "is" : "atLeast", value: c.kind === "category" ? c.options[0]?.value ?? "" : c.kind === "range" ? c.min : "", say: "" }]);
            focusOn(`rule-${id}`);
          }}
        >
          Add a “when… show…” step
        </button>
      ) : null}
    </fieldset>
  );
}
