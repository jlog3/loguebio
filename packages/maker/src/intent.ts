// "Describe what you want" -> a first draft of views and filters.
//
// This is keyword matching against the names of the data's columns. It is not
// an AI and does not understand meaning: it recognises a small set of phrases
// ("against", "by", "spread of", "filter by"…) and reports what it understood
// and what it could not place, so the maker stays in charge.

import { profileTable, type ColumnProfile } from "./data";
import { newId, type Block, type Control, type Measure, type Table } from "./model";

export interface Draft {
  blocks: Block[];
  controls: Control[];
  /** One plain sentence per thing that was understood. */
  understood: string[];
  /** Phrases that named no column or no kind of view. */
  unsure: string[];
}

const norm = (s: string) => s.toLowerCase().replace(/[_\-]+/g, " ").replace(/[^a-z0-9% ]+/g, " ").replace(/\s+/g, " ").trim();

/** Columns named in a phrase, in the order they appear. Longer names win over shorter ones inside them. */
export function columnsIn(phrase: string, profiles: ColumnProfile[]): ColumnProfile[] {
  const text = ` ${norm(phrase)} `;
  const hits: { at: number; len: number; p: ColumnProfile }[] = [];
  for (const p of profiles) {
    const names = [...new Set([norm(p.column.label), norm(p.column.key)])].filter((n) => n.length >= 2);
    let best: { at: number; len: number } | null = null;
    for (const n of names) {
      for (const form of [n, n.endsWith("s") ? n.slice(0, -1) : `${n}s`]) {
        const at = text.indexOf(` ${form} `);
        if (at >= 0 && (!best || form.length > best.len)) best = { at, len: form.length };
      }
    }
    if (best) hits.push({ ...best, p });
  }
  hits.sort((a, b) => a.at - b.at || b.len - a.len);
  return hits.filter((h, i) => !hits.some((o, j) => j !== i && o.at <= h.at && o.at + o.len >= h.at + h.len && o.len > h.len)).map((h) => h.p);
}

const RX = {
  filter: /\b(filter|choose|pick|select|narrow|only show|let (people|visitors|users|them|students) )/,
  scatter: /\b(scatter|against|versus|vs|relationship|relate[sd]?|correlat\w*|plot)\b/,
  histogram: /\b(histogram|distribution|spread|how .*var(y|ies))\b/,
  bars: /\b(bar|bars|average|mean|median|total|sum|count|how many|number of|compare|per|by|for each|across)\b/,
  table: /\b(table|list|rows|browse|look up|search)\b/,
  group: /\b(colou?r(ed)? by|grouped? by|split by|shaped? by|coded by)\b/,
  quiz: /\b(quiz|question|test (them|their|understanding)|check (their )?understanding)\b/,
  why: /\b(explain|introduc\w+|background|why (it|this) matters)\b/,
  log: /\blog(arithmic)?\b/,
};

function measureIn(text: string): Measure {
  if (/\bmedian\b/.test(text)) return "median";
  if (/\b(average|mean)\b/.test(text)) return "mean";
  if (/\b(total|sum)\b/.test(text)) return "sum";
  return "count";
}

/** Turns a description into a draft. Never throws; an empty draft comes back with `unsure` explaining why. */
export function draftFromDescription(description: string, table: Table): Draft {
  const draft: Draft = { blocks: [], controls: [], understood: [], unsure: [] };
  const profiles = profileTable(table);
  if (!profiles.length) { draft.unsure.push("Choose your data first, so column names can be recognised."); return draft; }
  const phrases = description.split(/[.;\n]+|,? (?:and then|then|also|plus)\b/).map((s) => s.trim()).filter(Boolean);
  for (const phrase of phrases) {
    const text = norm(phrase);
    const cols = columnsIn(phrase, profiles);
    const numbers = cols.filter((c) => c.column.type === "number");
    const names = cols.filter((c) => c.column.type === "category");
    let placed = false;

    if (RX.filter.test(text) && cols.length) {
      for (const c of cols) {
        if (c.column.type === "text" || draft.controls.some((x) => x.column === c.column.key)) continue;
        draft.controls.push({ id: newId("c"), kind: c.column.type === "number" ? "range" : "category", column: c.column.key, label: c.column.label });
        draft.understood.push(`A filter so visitors can ${c.column.type === "number" ? "set a range of" : "choose a"} ${c.column.label}.`);
        placed = true;
      }
    } else if (RX.scatter.test(text) && numbers.length >= 2) {
      // "Y against X": the first column named goes up the side.
      const [y, x] = numbers;
      const g = RX.group.test(text) || names.length ? names[0] : undefined;
      const log = RX.log.test(text);
      draft.blocks.push({ id: newId("b"), kind: "scatter", title: `${y.column.label} against ${x.column.label}`, x: x.column.key, y: y.column.key, ...(g ? { groupBy: g.column.key } : {}), ...(log && x.positive ? { logX: true } : {}), ...(log && y.positive ? { logY: true } : {}) });
      draft.understood.push(`A scatter plot of ${y.column.label} against ${x.column.label}${g ? `, with a shape and colour for each ${g.column.label}` : ""}${log ? ", on log scales where the values allow" : ""}.`);
      placed = true;
    } else if (RX.histogram.test(text) && numbers.length) {
      for (const c of numbers) {
        draft.blocks.push({ id: newId("b"), kind: "histogram", title: `Spread of ${c.column.label}`, column: c.column.key });
        draft.understood.push(`A histogram showing how ${c.column.label} is spread.`);
      }
      placed = true;
    } else if (RX.bars.test(text) && names.length) {
      const measure = numbers.length ? (measureIn(text) === "count" ? "mean" : measureIn(text)) : "count";
      const value = numbers[0];
      const word = measure === "count" ? "Number of rows" : `${measure[0].toUpperCase()}${measure.slice(1)} ${value.column.label}`;
      draft.blocks.push({ id: newId("b"), kind: "bars", title: `${word} by ${names[0].column.label}`, category: names[0].column.key, measure, ...(measure !== "count" ? { value: value.column.key } : {}) });
      draft.understood.push(`A bar chart of ${word.toLowerCase()} for each ${names[0].column.label}.`);
      placed = true;
    } else if (RX.histogram.test(text) || (RX.scatter.test(text) && numbers.length === 1)) {
      if (numbers.length === 1) {
        draft.blocks.push({ id: newId("b"), kind: "histogram", title: `Spread of ${numbers[0].column.label}`, column: numbers[0].column.key });
        draft.understood.push(`A histogram of ${numbers[0].column.label} (one number column was named, so its spread is shown).`);
        placed = true;
      }
    }
    if (RX.table.test(text) && !draft.blocks.some((b) => b.kind === "table")) {
      draft.blocks.push({ id: newId("b"), kind: "table", title: "The data" });
      draft.understood.push("A table of the data that visitors can sort.");
      placed = true;
    }
    if (RX.quiz.test(text) && !draft.blocks.some((b) => b.kind === "quiz")) {
      draft.blocks.push({ id: newId("b"), kind: "quiz", question: "", options: ["", ""], answer: 0, explain: "" });
      draft.understood.push("A question for visitors. You write it in the Teaching step.");
      placed = true;
    }
    if (RX.why.test(text) && !draft.blocks.some((b) => b.kind === "why")) {
      draft.blocks.unshift({ id: newId("b"), kind: "why", body: "" });
      draft.understood.push("A \"Why this matters\" section at the top. You write it in the Teaching step.");
      placed = true;
    }
    if (!placed) draft.unsure.push(phrase);
  }
  return draft;
}
