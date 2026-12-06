// Starter tools. Each is an ordinary UserTool built on data from one of the
// site's own tools, so "start from a template" and "remix" are the same act.
// test/templates.test.ts checks every statement these make against the data.

import { TOOL_FORMAT, TOOL_VERSION, type UserTool } from "./model";

export interface Template {
  tool: UserTool;
  /** What someone remixing it will learn to build. */
  shows: string[];
  fromTool: { slug: string; name: string };
}

const base: Pick<UserTool, "format" | "version" | "author" | "origin" | "updatedAt"> = { format: TOOL_FORMAT, version: TOOL_VERSION, author: "LogueBio", origin: { kind: "template" }, updatedAt: "2026-11-15T00:00:00.000Z" };

const magQuality: UserTool = {
  ...base,
  id: "template-mag-quality",
  title: "Which genomes would you keep?",
  summary: "Look at 30 genomes rebuilt from a community of microbes and decide which are complete and clean enough to trust.",
  audience: "newcomer",
  data: { source: "builtin", datasetId: "mag-sample" },
  controls: [
    { id: "c-sample", kind: "category", column: "Sample_ID", label: "Sample" },
    { id: "c-complete", kind: "range", column: "Completeness", label: "Completeness" },
  ],
  blocks: [
    { id: "b-why", kind: "why", body: "A scoop of soil or seawater holds hundreds of kinds of microbes, most of which have never been grown in a lab. Sequencing the scoop gives DNA from all of them mixed together. Software then sorts the pieces into draft genomes, one for each kind of microbe.\n\nSome drafts come out nearly whole. Others have parts missing, or hold pieces of a different microbe by mistake. Before anyone studies a draft, they have to judge how far to trust it." },
    { id: "b-words", kind: "text", heading: "Words used here", body: "MAG: a metagenome-assembled genome, which is a draft genome rebuilt by computer from mixed DNA.\nCompleteness: how much of the expected genome was recovered.\nContamination: how much of the draft seems to come from other organisms.\nN50: a measure of how long the assembled pieces are. Half the genome sits in pieces at least this long." },
    {
      id: "b-scatter", kind: "scatter", title: "Completeness against contamination", x: "Completeness", y: "Contamination", groupBy: "Quality",
      refLines: [{ axis: "x", value: 90, label: "the 90% completeness line" }, { axis: "y", value: 5, label: "the 5% contamination line" }],
      takeaway: "The genomes to keep sit at the bottom right: nearly complete, with little contamination. How many are there?",
    },
    { id: "b-tiers", kind: "bars", title: "Genomes in each quality tier", category: "Quality", measure: "count", takeaway: "Choose a sample with the Sample filter. Does every sample have a high-quality genome?" },
    { id: "b-n50", kind: "histogram", title: "How long are the assembled pieces?", column: "N50", takeaway: "Longer pieces keep neighbouring genes together. Where do most of these genomes fall?" },
    {
      id: "b-quiz", kind: "quiz", question: "A genome is 97% complete with 12% contamination. Which tier is it in?", options: ["High", "Medium", "Low"], answer: 2,
      explain: "Low. It is nearly complete, but more than a tenth of it seems to come from other organisms, and medium quality allows less than 10%. Both numbers have to pass.",
    },
    { id: "b-table", kind: "table", title: "All the genomes" },
  ],
  rules: [
    { id: "r-complete", controlId: "c-complete", op: "atLeast", value: 90, say: "You are now looking only at genomes at least 90% complete. In this sample data every one of them also has low contamination, so all are high quality. Real data does not promise that: a complete genome can still be a contaminated one, which is why both numbers are checked." },
  ],
};

const expression: UserTool = {
  ...base,
  id: "template-expression",
  title: "Which genes differ between tumour and normal tissue?",
  summary: "Compare how active 105 genes are in tumour and normal samples, and learn to read fold change.",
  audience: "student",
  data: { source: "builtin", datasetId: "expression-example" },
  controls: [{ id: "c-direction", kind: "category", column: "direction", label: "Direction" }],
  blocks: [
    { id: "b-why", kind: "why", body: "Every cell in your body carries the same genes but uses them differently. Finding the genes that are more or less active in a tumour is a first step towards understanding what has gone wrong in it.\n\nThis tool uses a small example to show how such a comparison is read, and where it can mislead." },
    { id: "b-words", kind: "text", heading: "Words used here", body: "Gene expression: how active a gene is, measured by how many RNA copies of it a cell has made.\nRead counts: the number of short sequences a sequencing machine produced from each gene. More reads means a more active gene.\nFold change: how many times bigger or smaller one measurement is than another.\nlog2: counting in doublings. +1 means doubled, +2 means four times, −1 means halved." },
    {
      id: "b-scatter", kind: "scatter", title: "Tumour against normal expression", x: "normal", y: "tumour", groupBy: "direction", logX: true, logY: true,
      takeaway: "A gene equally active in both would sit on the diagonal from bottom left to top right. Which group sits above it?",
    },
    { id: "b-spread", kind: "histogram", title: "How big are the differences?", column: "log2fc", takeaway: "Zero means no change. More than half of these genes fall between −1 and +1, which is less than a twofold change either way." },
    { id: "b-counts", kind: "bars", title: "Genes in each direction", category: "direction", measure: "count", takeaway: "In this example, are more genes higher or lower in the tumour samples?" },
    { id: "b-limits", kind: "text", heading: "Read this before drawing conclusions", body: "The tumour samples are skin melanoma and the normal samples are kidney. A gene that differs here may simply be one that skin and kidney use differently.\n\nThere are only two samples on each side, which is too few to tell a real difference from chance. This example shows how to read the charts. It is not evidence about any gene." },
    {
      id: "b-quiz", kind: "quiz", question: "A gene has a fold change of −2 on the log2 scale. What does that mean?",
      options: ["It is twice as active in the tumour samples", "It is a quarter as active in the tumour samples", "It has 2 fewer reads in the tumour samples"], answer: 1,
      explain: "A quarter as active. Each step of −1 is a halving, so −2 is half of a half.",
    },
    { id: "b-table", kind: "table", title: "All 105 genes" },
  ],
  rules: [
    { id: "r-up", controlId: "c-direction", op: "is", value: "Higher in tumour", say: "These genes have more than twice as many reads in the tumour samples. Remember what the samples are: skin tumours and normal kidney. Some of these genes are simply ones that skin uses more than kidney does." },
  ],
};

export const TEMPLATES: readonly Template[] = [
  { tool: magQuality, fromTool: { slug: "mag", name: "MAG Dashboard" }, shows: ["A scatter plot with threshold lines", "Filters that change every view at once", "An explanation that appears when a filter passes a value"] },
  { tool: expression, fromTool: { slug: "cancer-pathway-visualizer", name: "Cancer Pathway Visualizer" }, shows: ["Log scales for values that span thousands-fold", "Stating what example data cannot show", "A question that checks one idea"] },
];

export function findTemplate(id: string): Template | undefined {
  return TEMPLATES.find((t) => t.tool.id === id);
}
