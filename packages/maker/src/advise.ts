// The coach: short notes on the science, the teaching and the data, worked out
// from the tool and its data by fixed rules. Nothing here guesses: each note
// states what was measured, and many carry a one-step fix.
//
// Levels: "fix" = something is broken or would mislead; "check" = worth a second
// look; "tip" = would make the tool better. Publishing asks for zero "fix" notes.

import { profileTable, type ColumnProfile } from "./data";
import { datasetFingerprint, type ResolvedData } from "./datasets";
import { toolData } from "./wrangle";
import { MAX_GROUPS, runTool, type View } from "./engine";
import { GLOSSARY } from "./glossary";
import { LIMITS, newId, type Block, type UserTool } from "./model";

export type AdviceLevel = "fix" | "check" | "tip";
export type AdviceArea = "science" | "teaching" | "data";
export type Step = "idea" | "data" | "views" | "teaching" | "share";

export interface Advice {
  /** Stable for a given rule and target, so a dismissed note stays dismissed. */
  id: string;
  level: AdviceLevel;
  area: AdviceArea;
  step: Step;
  blockId?: string;
  title: string;
  body: string;
  fix?: { label: string; apply: (tool: UserTool) => UserTool };
}

const CAUSAL = /\b(causes?|caused|because of|leads? to|due to|drives?|results? in|makes? (it|them|the)|is responsible for)\b/i;
const TREND = /\b(increase[sd]?|decrease[sd]?|rises?|falls?|goes (up|down)|higher|lower|correlat\w*|trend|relationship|linked|together)\b/i;

function patchBlock(tool: UserTool, id: string, patch: Partial<Block>): UserTool {
  return { ...tool, blocks: tool.blocks.map((b) => (b.id === id ? ({ ...b, ...patch } as Block) : b)) };
}

/** Every piece of text a visitor will read. */
export function visitorText(tool: UserTool): string[] {
  const out = [tool.title, tool.summary];
  for (const b of tool.blocks) {
    if (b.kind === "text") out.push(b.heading, b.body);
    else if (b.kind === "why") out.push(b.body);
    else if (b.kind === "quiz") out.push(b.question, ...b.options, b.explain);
    else { out.push(b.title); if ("takeaway" in b && b.takeaway) out.push(b.takeaway); }
  }
  for (const r of tool.rules) out.push(r.say);
  return out.filter(Boolean);
}

/** The tool, recording the site's current copy of every dataset it uses as the one it was built on. */
export function acceptCurrentData(tool: UserTool): UserTool {
  const fp = (id: string, old?: string) => datasetFingerprint(id) ?? old;
  const data = tool.data.source === "builtin" ? (() => { const f = fp(tool.data.datasetId, tool.data.fingerprint); return { ...tool.data, ...(f ? { fingerprint: f } : {}) }; })() : tool.data;
  const prepare = tool.prepare?.map((s) => { if (s.kind !== "join" || !s.datasetId) return s; const f = fp(s.datasetId, s.fingerprint); return f ? { ...s, fingerprint: f } : s; });
  return { ...tool, data, ...(prepare ? { prepare } : {}) };
}

function words(s: string): number { return s.trim().split(/\s+/).filter(Boolean).length; }

export function advise(tool: UserTool, resolved?: ResolvedData): Advice[] {
  const data = resolved ?? toolData(tool);
  const out: Advice[] = [];
  // Nothing can be measured until the data has arrived.
  if (data.loading) return out;
  const add = (a: Advice) => out.push(a);
  const profiles = profileTable(data.table);
  const prof = (key: string | undefined): ColumnProfile | undefined => profiles.find((p) => p.column.key === key);
  const run = runTool(tool, undefined, data);
  const viewOf = (id: string): View | undefined => run.views.find((v) => v.block.id === id);

  // ── Idea ──
  if (!tool.title.trim()) add({ id: "no-title", level: "fix", area: "teaching", step: "idea", title: "Give your tool a name", body: "The name is the first thing a visitor reads, and what a screen reader announces when the page opens. A question works well, such as \"Which genomes would you keep?\"" });
  if (!tool.summary.trim()) add({ id: "no-summary", level: "check", area: "teaching", step: "idea", title: "Say what a visitor will find out", body: "One sentence is enough. Tools with a stated goal are easier to build, because every part either serves the goal or can go." });

  // ── Data ──
  if (tool.data.source === "none") add({ id: "no-data", level: "fix", area: "data", step: "data", title: "Choose some data", body: "Pick one of the site's datasets or bring your own table. Charts and tables appear in the preview as soon as there is data." });
  (tool.prepare ?? []).forEach((s, n) => {
    const r = data.prep?.find((x) => x.stepId === s.id);
    if (r?.problem) add({ id: `prep-broken:${s.id}`, level: "fix", area: "data", step: "data", title: `Shaping step ${n + 1} is not finished`, body: `${r.problem} Until it is, the step is skipped and the views use the data without it.` });
    else if (s.kind === "join" && r && r.matched !== undefined && r.rowsBefore > 0 && r.matched / r.rowsBefore < 0.5) add({ id: `join-few:${s.id}`, level: "check", area: "data", step: "data", title: `Only ${r.matched.toLocaleString("en-US")} of ${r.rowsBefore.toLocaleString("en-US")} rows found a match in shaping step ${n + 1}`, body: "The two tables may spell names differently (for example \"Homo sapiens\" against \"Homo_sapiens\" or an older species name), or they may simply cover different things. Rows without a match have empty values, so charts of the new columns show only the matched rows." });
    else if (r && r.rowsAfter === 0 && r.rowsBefore > 0) add({ id: `prep-empty:${s.id}`, level: "fix", area: "data", step: "data", title: `No rows are left after shaping step ${n + 1}`, body: `${r.sentence} Every chart and table after it will be empty. Loosen the condition or remove the step.` });
  });
  for (const [k, note] of (data.changed ?? []).entries()) add({ id: `data-changed:${k}`, level: "check", area: "data", step: "data", title: "A dataset this tool uses has changed", body: `${note} Look over each chart and your text; when they still say what you mean, mark the tool as checked against this version. Visitors see this notice until you do.`, fix: { label: "I have checked: build on this version", apply: acceptCurrentData } });
  if (data.missing) add({ id: "data-missing", level: "fix", area: "data", step: "data", title: "The data could not be found", body: data.missing });
  if (tool.data.source === "inline") {
    if (!tool.data.origin.trim()) add({ id: "no-origin", level: "check", area: "data", step: "data", title: "Say where the data came from", body: "Visitors can only judge how far to trust a result if they know its source: a paper, a database, your own measurements, or made up for teaching." });
    const n = data.table.rows.length;
    if (n > 0 && n < 10) add({ id: "few-rows", level: "check", area: "science", step: "data", title: `Only ${n} rows`, body: "With so few rows, a pattern can appear by chance. It is fine for showing how a chart works; say so if you draw conclusions from it." });
    for (const p of profiles) if (p.n > 0 && p.missing / (p.n + p.missing) > 0.3) add({ id: `missing:${p.column.key}`, level: "check", area: "data", step: "data", title: `"${p.column.label}" is missing in ${p.missing} of ${p.n + p.missing} rows`, body: "Charts leave out rows with missing values, so a view using this column shows only part of the data. Each chart's summary says how many rows were left out." });
  }

  // ── Views ──
  const used = new Set<string>();
  let views = 0;
  for (const b of tool.blocks) {
    const v = viewOf(b.id);
    if (b.kind === "scatter" || b.kind === "bars" || b.kind === "histogram" || b.kind === "table") views++;
    if (v?.kind === "pending" && (b.kind === "scatter" || b.kind === "bars" || b.kind === "histogram")) {
      add({ id: `pending:${b.id}`, level: "fix", area: "data", step: "views", blockId: b.id, title: "This chart is not finished", body: v.message });
      continue;
    }
    if (b.kind === "scatter" && v?.kind === "scatter") {
      [b.x, b.y, b.groupBy].forEach((k) => k && used.add(k));
      for (const axis of ["x", "y"] as const) {
        const p = prof(axis === "x" ? b.x : b.y);
        const isLog = axis === "x" ? b.logX : b.logY;
        if (p && !isLog && p.orders >= 3 && p.min >= 0) {
          const zeros = data.table.rows.filter((r) => r[p.index] === 0).length;
          add({
            id: `log:${b.id}:${axis}`, level: "tip", area: "science", step: "views", blockId: b.id,
            title: `Try a log scale for ${p.column.label}`,
            body: `Its values run from ${p.min > 0 ? p.min : "0"} to ${p.max.toLocaleString("en-US")}, so on a plain axis most points pile up at the low end. A log scale gives each tenfold step the same space.${zeros ? ` ${zeros} row(s) are exactly zero and cannot be drawn on a log scale; the chart will say so.` : ""}`,
            fix: { label: "Use a log scale", apply: (t) => patchBlock(t, b.id, axis === "x" ? { logX: true } : { logY: true }) },
          });
        }
      }
      if ((b.logX || b.logY) && v.dropped > 0 && v.points.length > 0 && v.dropped / (v.dropped + v.points.length) > 0.2) {
        add({ id: `log-drops:${b.id}`, level: "check", area: "science", step: "views", blockId: b.id, title: `${v.dropped} rows are missing from this chart`, body: "A log scale cannot show zero or negative values, and rows with a missing value are left out too. More than a fifth of the rows are not drawn, so the picture may not represent the data.", fix: { label: "Use plain scales", apply: (t) => patchBlock(t, b.id, { logX: false, logY: false }) } });
      }
      const g = prof(b.groupBy);
      if (v.grid && g && tool.controls.length < LIMITS.controls && !tool.controls.some((c) => c.kind === "category" && c.column === g.column.key)) {
        const col = g.column;
        add({
          id: `grid-groups:${b.id}`, level: "tip", area: "teaching", step: "views", blockId: b.id,
          title: `With ${v.points.length.toLocaleString("en-US")} rows, the squares count every ${col.label} together`,
          body: `Shapes and colours cannot be told apart once rows pile up, so this chart counts them in squares, and a square's shade mixes all the groups. Reading a square still gives the count for each group. A filter on ${col.label} lets visitors see the pattern of one group at a time, which is how a researcher would check whether the groups differ.`,
          fix: { label: `Add a filter on ${col.label}`, apply: (t) => ({ ...t, controls: [...t.controls, { id: newId("c"), kind: "category", column: col.key, label: col.label }] }) },
        });
      }
      if (g && g.distinct > MAX_GROUPS) add({ id: `groups:${b.id}`, level: "check", area: "teaching", step: "views", blockId: b.id, title: `${g.distinct} groups is more than a reader can tell apart`, body: `Each group gets its own shape and colour, and there are ${MAX_GROUPS} of each. The ${MAX_GROUPS - 1} largest groups are shown and the rest are merged into "Other". A filter on ${g.column.label} lets visitors look at one group at a time.` });
      const say = b.takeaway ?? "";
      if (CAUSAL.test(say)) add({ id: `causal:${b.id}`, level: "check", area: "science", step: "teaching", blockId: b.id, title: "This wording claims a cause", body: "A scatter plot shows that two measurements go together. It cannot show that one produces the other: something else may drive both, or the direction may be the reverse. \"Tends to come with\" says what the chart supports." });
      else if (TREND.test(say) && v.points.length >= 5 && !Number.isNaN(v.r) && Math.abs(v.r) < 0.2) add({ id: `trend:${b.id}`, level: "check", area: "science", step: "teaching", blockId: b.id, title: "The chart does not show the trend the text describes", body: `The correlation between the two axes is r = ${v.r.toFixed(2)}, which is close to none. If the pattern only appears in part of the data, a filter or grouping may show it; otherwise the text should match what the points do.` });
    }
    if (b.kind === "bars" && v?.kind === "bars") {
      [b.category, b.value].forEach((k) => k && used.add(k));
      const p = prof(b.value);
      if (b.measure === "mean" && p?.skewed) add({ id: `skew:${b.id}`, level: "tip", area: "science", step: "views", blockId: b.id, title: `A median may describe ${p.column.label} better`, body: `Overall its mean is ${p.mean.toLocaleString("en-US", { maximumFractionDigits: 2 })} but its middle value is ${p.median.toLocaleString("en-US", { maximumFractionDigits: 2 })}: a few large values pull the mean away from where most rows sit. The median is not moved by them.`, fix: { label: "Use the median", apply: (t) => patchBlock(t, b.id, { measure: "median" }) } });
      if (b.measure === "sum" && p && (p.column.unit === "%" || /percent|proportion|rate|ratio|score/i.test(p.column.label))) add({ id: `sum:${b.id}`, level: "check", area: "science", step: "views", blockId: b.id, title: `Adding up ${p.column.label} may not mean anything`, body: "Percentages, rates and scores describe one row each. Their total grows with the number of rows, so it mostly shows which group is biggest. A mean or median compares groups fairly.", fix: { label: "Use the mean", apply: (t) => patchBlock(t, b.id, { measure: "mean" }) } });
      if (b.measure !== "count" && v.bars.some((x) => x.n > 0 && x.n < 3)) add({ id: `thin:${b.id}`, level: "check", area: "science", step: "views", blockId: b.id, title: "Some bars stand for one or two values", body: "A bar looks equally solid whether it summarises two rows or two hundred. The chart's summary names the thin groups; consider saying so in your own text too." });
    }
    if (b.kind === "histogram" && v?.kind === "bars") {
      used.add(b.column);
      const n = v.bars.reduce((a, x) => a + x.value, 0);
      if (n > 0 && n < 20) add({ id: `hist-few:${b.id}`, level: "check", area: "science", step: "views", blockId: b.id, title: `A histogram of ${n} values is rough`, body: "The shape of a histogram settles down only with more data. With under 20 values, peaks and gaps are often chance." });
    }
    if ((b.kind === "scatter" || b.kind === "bars" || b.kind === "histogram") && !(b.takeaway ?? "").trim()) add({ id: `takeaway:${b.id}`, level: "tip", area: "teaching", step: "teaching", blockId: b.id, title: "Tell visitors what to look for", body: "People learn more from a chart when they look with a question in mind. One line is enough: what to notice, or something to find." });
  }
  for (const c of run.controls) {
    used.add(c.control.column);
    if (c.kind === "broken") add({ id: `filter:${c.control.id}`, level: "fix", area: "data", step: "views", title: `The "${c.label}" filter does not work`, body: c.message });
  }
  if (tool.data.source !== "none" && !views) add({ id: "no-views", level: "check", area: "teaching", step: "views", title: "Add a view of the data", body: "A chart or table lets visitors see the data for themselves. Start with the one view that answers your tool's question." });

  // What the site knows about a column, offered once when the column is first used.
  for (const key of used) {
    const teach = data.teach[key];
    const p = prof(key);
    if (!teach || !p) continue;
    const already = visitorText(tool).some((t) => t.includes(teach));
    if (already) continue;
    add({
      id: `about:${key}`, level: "tip", area: "science", step: "views", title: `About ${p.column.label}`, body: teach,
      fix: { label: "Add this to my tool", apply: (t) => ({ ...t, blocks: [...t.blocks, { id: newId("b"), kind: "text", heading: `About ${p.column.label}`, body: teach }] }) },
    });
  }

  // ── Teaching ──
  const prose = tool.blocks.filter((b) => b.kind === "why" || b.kind === "text");
  if (views && !prose.length) add({ id: "no-why", level: "tip", area: "teaching", step: "teaching", title: "Say why this matters", body: "A few sentences before the first chart tell visitors what the data is and why anyone looks at it. Without them, a chart is a picture of dots.", fix: { label: "Add a \"Why this matters\" section", apply: (t) => ({ ...t, blocks: [{ id: newId("b"), kind: "why", body: "" }, ...t.blocks] }) } });
  for (const b of tool.blocks) {
    if (b.kind === "quiz") {
      const filled = b.options.filter((o) => o.trim()).length;
      if (!b.question.trim() || filled < 2 || !b.options[b.answer]?.trim()) add({ id: `quiz:${b.id}`, level: "fix", area: "teaching", step: "teaching", blockId: b.id, title: "This question is not finished", body: "It needs the question itself, at least two answers, and one of them marked as right." });
      else if (!b.explain.trim()) add({ id: `quiz-explain:${b.id}`, level: "check", area: "teaching", step: "teaching", blockId: b.id, title: "Explain the answer", body: "People learn from a question when they find out why the right answer is right, whichever one they picked. A sentence or two is enough." });
    }
    if ((b.kind === "text" || b.kind === "why") && !b.body.trim()) add({ id: `empty:${b.id}`, level: "fix", area: "teaching", step: "teaching", blockId: b.id, title: "This section is empty", body: "Write a sentence or two, or remove the section." });
    if ((b.kind === "text" || b.kind === "why") && b.body.trim()) {
      const sentences = b.body.split(/[.!?]+\s/).filter((s) => s.trim());
      const longest = Math.max(...sentences.map(words));
      if (longest > 32) add({ id: `long:${b.id}`, level: "tip", area: "teaching", step: "teaching", blockId: b.id, title: "One sentence here is very long", body: `It has ${longest} words. Sentences over about 25 words are hard to follow, more so for people reading in a second language or with a screen reader. Splitting it in two usually helps.` });
    }
  }
  if (views && tool.audience !== "researcher" && !tool.blocks.some((b) => b.kind === "quiz")) add({ id: "no-quiz", level: "tip", area: "teaching", step: "teaching", title: "Add a question", body: "Answering a question makes people use what they just saw, which is when it sticks. One question that can be answered from your chart is enough.", fix: { label: "Add a question", apply: (t) => ({ ...t, blocks: [...t.blocks, { id: newId("b"), kind: "quiz", question: "", options: ["", ""], answer: 0, explain: "" }] }) } });
  if (tool.audience === "newcomer" && tool.blocks.length > 9) add({ id: "too-much", level: "check", area: "teaching", step: "teaching", title: "This is a lot for a newcomer", body: `The tool has ${tool.blocks.length} parts. For people new to the subject, one idea shown well beats several shown briefly. Could some parts become a second tool?` });
  for (const r of tool.rules) {
    const c = run.controls.find((x) => x.control.id === r.controlId);
    if (!r.say.trim()) add({ id: `rule:${r.id}`, level: "fix", area: "teaching", step: "teaching", title: "A \"when… show…\" step has nothing to show", body: "Write the explanation that should appear, or remove the step." });
    else if (c?.kind === "category" && !c.options.some((o) => o.value === String(r.value))) add({ id: `rule-never:${r.id}`, level: "fix", area: "data", step: "teaching", title: "A \"when… show…\" step can never happen", body: `"${String(r.value)}" is not one of the values of ${c.label}.` });
    else if (c?.kind === "range" && typeof r.value === "number" && (r.value < c.min || r.value > c.max)) add({ id: `rule-never:${r.id}`, level: "check", area: "data", step: "teaching", title: "A \"when… show…\" step is outside the data", body: `${c.label} runs from ${c.min} to ${c.max}, so ${r.value} cannot be reached.` });
  }

  // Terms a newcomer may not know, used without being explained.
  if (tool.audience !== "researcher") {
    const texts = visitorText(tool);
    const joined = texts.join("\n");
    let shown = 0;
    for (const g of GLOSSARY) {
      // At most three at a time: a wall of vocabulary notes helps nobody.
      if (shown >= 3) break;
      const term = new RegExp(`(^|[^A-Za-z0-9])(${g.match})(?![A-Za-z0-9])`, "i");
      if (!term.test(joined)) continue;
      const defined = new RegExp(`(${g.match})s?\\s*(:|\\(|,? (is|are|means?|stands for|measures?|tells?)\\b)`, "i");
      if (defined.test(joined)) continue;
      shown++;
      add({
        id: `jargon:${g.term}`, level: "tip", area: "teaching", step: "teaching", title: `"${g.term}" is not explained`, body: `Your tool uses this term, and someone new to biology may not know it. A definition where it first appears keeps them reading. Suggested: "${g.term}: ${g.definition}"`,
        fix: {
          label: "Add the definition",
          apply: (t) => {
            const line = `${g.term}: ${g.definition}`;
            const existing = t.blocks.find((b) => b.kind === "text" && b.heading === "Words used here");
            if (existing && existing.kind === "text") return patchBlock(t, existing.id, { body: `${existing.body}\n${line}` });
            return { ...t, blocks: [...t.blocks, { id: newId("b"), kind: "text", heading: "Words used here", body: line }] };
          },
        },
      });
    }
  }
  return out;
}

const ORDER: Record<AdviceLevel, number> = { fix: 0, check: 1, tip: 2 };

/** Most pressing first. */
export function sortAdvice(list: Advice[]): Advice[] {
  return [...list].sort((a, b) => ORDER[a.level] - ORDER[b.level]);
}

/** True when nothing would stop the tool being shared with the collection. */
export function readyToPublish(list: Advice[]): boolean {
  return !list.some((a) => a.level === "fix");
}
