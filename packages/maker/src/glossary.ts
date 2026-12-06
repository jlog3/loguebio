// Plain-language definitions for terms the bundled data uses. The coach offers
// one when a tool uses the term without explaining it.

export interface GlossaryEntry {
  term: string;
  /** Regular-expression source that finds the term in text. */
  match: string;
  definition: string;
}

export const GLOSSARY: readonly GlossaryEntry[] = [
  { term: "MAG", match: "MAGs?", definition: "a metagenome-assembled genome, which is a draft genome rebuilt by computer from the mixed DNA of a whole community of microbes." },
  { term: "Metagenome", match: "metagenomes?(?!-assembled)|metagenomics?", definition: "all the DNA in a sample that holds many kinds of organisms, such as soil or seawater, sequenced together." },
  { term: "N50", match: "N50", definition: "a measure of how long the pieces of an assembled genome are. Half the genome sits in pieces at least this long, so a bigger N50 means fewer, longer pieces." },
  { term: "MIMAG", match: "MIMAG", definition: "a published standard for reporting how complete and clean a genome rebuilt from mixed DNA is." },
  { term: "BUSCO", match: "BUSCO", definition: "a test of completeness that looks for a set of genes nearly every organism in a group has exactly once." },
  { term: "Chimeric", match: "chimer(a|ic|ism)", definition: "stitched together by mistake from the DNA of two or more different organisms." },
  { term: "Fold change", match: "fold[- ]changes?", definition: "how many times bigger or smaller one measurement is than another. A fold change of 2 means double." },
  { term: "log2", match: "log2", definition: "counting in doublings. +1 means doubled, +2 means doubled twice (four times), −1 means halved." },
  { term: "Log scale", match: "log(arithmic)? scales?", definition: "an axis where each step multiplies by ten rather than adding a fixed amount, so small and very large values can be seen together." },
  { term: "Gene expression", match: "gene expression|expression levels?", definition: "how active a gene is, measured by how many RNA copies of it a cell has made." },
  { term: "Reads", match: "read counts?|sequencing reads?", definition: "short stretches of sequence produced by a sequencing machine. Counting the reads from each gene estimates how active it is." },
  { term: "RNA-seq", match: "RNA-?seq", definition: "sequencing the RNA in a sample to measure how active every gene is at once." },
  { term: "TCGA", match: "TCGA", definition: "The Cancer Genome Atlas, a public collection of molecular measurements from thousands of tumours." },
  { term: "Median", match: "medians?", definition: "the middle value when all values are lined up in order. Half are above it and half below." },
  { term: "Correlation", match: "correlat\\w+", definition: "how closely two measurements rise and fall together, from −1 (opposite) through 0 (unrelated) to +1 (together)." },
  { term: "Histogram", match: "histograms?", definition: "a chart that sorts values into ranges and shows how many fall in each, which reveals their spread." },
];
