# Open items

Done 7 Dec 2026: join as a shaping step, dataset version warnings, "All tools" link on phones, large datasets (scatter grid of counts, limits raised) (see DECISIONS.md).

Running list of pending work. Update as items open and close.

## Next up
- **More public datasets.** Drop pairs into `apps/create/datasets/` (see its README and the rules in DECISIONS.md, "Choosing public datasets"). Checked and ready to add, all files downloaded or downloadable:
  - Grassland flowering phenology (CC BY 4.0, figshare 24787530): 6,806 rows plus a 34-row trait summary.
  - Rumex weeds common garden (CC BY 4.0, figshare 33318150): 18,360 visit rows; reduce to one row per plant.
  - Condensate phase diagrams (CC0, figshare 21405129): one Excel sheet per figure; reshape into one table.
  - Soil fungi ASV table (CC BY 4.0, figshare 22639870): 519 fungi x 12 samples; group to family per sample.
  - Enzyme stability vs activity (CC0, zenodo 4994162): about 30 small study tables to retype into one.
  - China crop yields (CC BY 4.0, figshare 30819320): 22,017 rows; one crop, with the stated unit conversions.
  - PHYLACINE 1.2 mammals (CC0, zenodo 4954990): 5,831 species; now fits whole.
  - AVONET birds (CC BY 4.0, figshare 16586228) and AmphiBIO amphibians (CC BY 4.0, figshare 4644424): check whether they now fit under 100,000 rows.
  - BRENDA enzyme Km values (CC BY 4.0): pick a handful of classic enzymes.
  - Codon usage (UCI, CC BY 4.0): 69 columns, over the 60-column guideline; decide whether to allow it.
  - Other coral sources (AGRRA, 2,852 Caribbean surveys; Donner, worldwide) are in the same database and could follow the Florida set.
  - Still no candidates: single-cell, pangenomes, cell sizes and cell-cycle timing. A gene-length table could be built from NCBI (public domain).
- **Join with the maker's own tables**: joins only bring in the site's datasets. Joining two uploaded tables would need the second table carried in the tool (size limits).
- **Add the large datasets now that the engine handles them** (up to 100,000 rows): China crop yields, Rumex, PHYLACINE (full 5,831), AVONET.
- Check grid squares and step buttons on a real phone and a real slow device (checked only in emulation: 4× CPU slowdown, 390 px).
- Check offline behaviour on Safari/iOS and Firefox, and on the real host once deployed.

## Create Mode
- Decide: add an email route for "Offer it to the collection" (GitHub issue currently needs a GitHub account; needs a public address).
- More blocks: line chart (kit's `LineChart`), tree, heat map, sonification via kit's sound.
- Move ScatterFigure and BarsFigure from `@repo/maker` into `@repo/kit`.
- Subdomain `create.loguebio.com`.

## Suite
- FoldFlow accessibility work.
- Move the remaining tools onto the shared packages (`@repo/access`, `@repo/kit`).
- **Decide: "All tools" link on wide screens.** It covers content in five apps (see DECISIONS.md, "Follow-up checks"). Options: in the page flow everywhere, plus a layout tweak in the six full-screen apps; or move the link into each app's own header.
- ChromaLoop opens a full-screen pop-up on load; check that it does not open by itself for people who asked for no autoplay or a simpler interface.

## Never verified
- Real screen readers, braille displays, voice control and switch hardware.
