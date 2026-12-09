"use client";
// The two chart figures. Each one is four things built from the same View:
// the picture, a text summary, keyboard reading of every mark, and a table.
// Groups are told apart by shape as well as colour; bars carry their values
// as text. Nothing here moves by itself.

import { announce, cividis } from "@repo/access";
import { SortableTable } from "@repo/kit";
import { useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { fmt, toCsv } from "../data";
import { along, cellWords, type Axis, type BarsView, type ScatterView } from "../engine";
import { download, fileSlug, markerPath, SHAPES, SHAPE_WORD, svgFileText, useBox, type Draw } from "./draw";

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const frac = (axis: Axis, at: number) => (axis.hi === axis.lo ? 0.5 : (at - axis.lo) / (axis.hi - axis.lo));
const plain = (title: string) => title.replace(/, log scale$/, "");

/** Which mark is being read, and the words for it. Every move is shown as text and sent to the announcer. */
function useReader(count: number, say: (i: number) => string, topic: string) {
  const [at, setAt] = useState<number | null>(null);
  const current = at !== null && at < count ? at : null;
  const go = (i: number) => {
    if (!count) return;
    const k = clamp(i, 0, count - 1);
    setAt(k);
    announce(say(k), { topic });
  };
  return { current, go, clear: () => setAt(null) };
}

/** A button that moves the reading: for touch, switch and voice users, who may have no arrow keys. */
interface StepButton { label: string; act: () => void }

function FigureShell({ title, summary, takeaway, hint, readout, children, tools, table, steps }: {
  title: string; summary: string; takeaway?: string; hint: string; readout: string | null; children: ReactNode; tools: ReactNode; table: ReactNode;
  steps: { label: string; buttons: StepButton[] };
}) {
  return (
    <>
      {takeaway ? (<p className="mk-takeaway"><strong>Look for: </strong>{takeaway}</p>) : null}
      {children}
      <p className="mk-readout" data-empty={readout ? undefined : ""}>{readout ?? hint}</p>
      {steps.buttons.length ? (
        <div className="button-row mk-steps" role="group" aria-label={steps.label}>
          {steps.buttons.map((b) => (<button key={b.label} type="button" className="button secondary small" onClick={b.act}>{b.label}</button>))}
        </div>
      ) : null}
      <p className="mk-summary"><strong>In words: </strong>{summary}</p>
      <details className="disclosure mk-numbers">
        <summary>Show “{title}” as a table</summary>
        {table}
      </details>
      <div className="button-row">{tools}</div>
    </>
  );
}

// ─── Scatter ─────────────────────────────────────────────────────────────────

/** Chart size and scales shared by both ways of drawing a scatter plot. */
function useScatterFrame(view: ScatterView) {
  const [boxRef, box] = useBox<HTMLDivElement>();
  const fs = clamp(box.fs * 0.82, 11, 30);
  const W = box.w;
  const mL = fs * 4.4, mR = fs * 1.2, mT = fs * 1.4, mB = fs * 3.6;
  const H = Math.round(clamp(W * 0.62, 240, 480) + mB);
  const pw = W - mL - mR, ph = H - mT - mB;
  const X = (v: number) => mL + along(view.x, v) * pw;
  const Y = (v: number) => mT + ph - along(view.y, v) * ph;
  return { boxRef, fs, W, H, mL, mT, pw, ph, X, Y };
}

/** Grid lines, tick labels, axis titles and the maker's dashed lines. */
function ScatterAxes({ view, draw, f }: { view: ScatterView; draw: Draw; f: ReturnType<typeof useScatterFrame> }) {
  const { fs, H, mL, mT, pw, ph } = f;
  const every = Math.max(1, Math.ceil((view.x.ticks.length * fs * 3.6) / pw));
  return (
    <>
      <rect x={0} y={0} width={f.W} height={H} fill={draw.paper} />
      {view.x.ticks.map((t, i) => (
        <g key={`x${t.at}`}>
          <line x1={mL + frac(view.x, t.at) * pw} x2={mL + frac(view.x, t.at) * pw} y1={mT} y2={mT + ph} stroke={draw.grid} strokeWidth={draw.strokeW} />
          {i % every === 0 ? <text x={mL + frac(view.x, t.at) * pw} y={mT + ph + fs * 1.3} textAnchor="middle" fill={draw.ink}>{t.label}</text> : null}
        </g>
      ))}
      {view.y.ticks.map((t) => (
        <g key={`y${t.at}`}>
          <line x1={mL} x2={mL + pw} y1={mT + ph - frac(view.y, t.at) * ph} y2={mT + ph - frac(view.y, t.at) * ph} stroke={draw.grid} strokeWidth={draw.strokeW} />
          <text x={mL - fs * 0.5} y={mT + ph - frac(view.y, t.at) * ph + fs * 0.35} textAnchor="end" fill={draw.ink}>{t.label}</text>
        </g>
      ))}
      <rect x={mL} y={mT} width={pw} height={ph} fill="none" stroke={draw.muted} strokeWidth={draw.strokeW} />
      <text x={mL + pw / 2} y={H - fs * 0.6} textAnchor="middle" fill={draw.ink} fontWeight={600}>{view.x.title}</text>
      <text transform={`translate(${fs * 1.1} ${mT + ph / 2}) rotate(-90)`} textAnchor="middle" fill={draw.ink} fontWeight={600}>{view.y.title}</text>
    </>
  );
}

function RefLines({ view, draw, f }: { view: ScatterView; draw: Draw; f: ReturnType<typeof useScatterFrame> }) {
  const { fs, mL, mT, pw, ph } = f;
  return (
    <>
      {view.refLines.map((l, i) => {
        const at = along(l.axis === "x" ? view.x : view.y, l.value);
        if (!(at >= 0 && at <= 1)) return null;
        const a = l.axis === "x" ? { x1: mL + at * pw, x2: mL + at * pw, y1: mT, y2: mT + ph } : { x1: mL, x2: mL + pw, y1: mT + ph - at * ph, y2: mT + ph - at * ph };
        return (
          <g key={i}>
            <line {...a} stroke={draw.ink} strokeWidth={draw.strokeW + 1} strokeDasharray={`${fs * 0.5} ${fs * 0.35}`} />
            {l.axis === "x"
              ? <text x={a.x1 - fs * 0.35} y={mT + fs * 1.1} textAnchor="end" fill={draw.ink} fontSize={fs * 0.92}>{fmt(l.value)}</text>
              : <text x={mL + pw - fs * 0.4} y={a.y1 - fs * 0.4} textAnchor="end" fill={draw.ink} fontSize={fs * 0.92}>{fmt(l.value)}</text>}
          </g>
        );
      })}
    </>
  );
}

function RefLineNote({ view }: { view: ScatterView }) {
  return view.refLines.length ? (<p className="mk-quiet">Dashed lines: {view.refLines.map((l) => `${l.label || fmt(l.value)} (${l.axis === "x" ? plain(view.x.title) : plain(view.y.title)} ${fmt(l.value)})`).join("; ")}.</p>) : null;
}

type Pts = ScatterView["points"];
function pointsCsv(view: ScatterView, pts: Pts, sourceNote: string, title = view.title) {
  const grouped = view.groupTitle !== "";
  return toCsv(
    { columns: [{ key: "n", label: "Name", type: "text" }, { key: "x", label: plain(view.x.title), type: "number" }, { key: "y", label: plain(view.y.title), type: "number" }, ...(grouped ? [{ key: "g", label: view.groupTitle, type: "category" as const }] : [])], rows: pts.map((p) => [p.name, p.x, p.y, ...(grouped ? [view.groups[p.group].name] : [])]) },
    [title, sourceNote, view.summary].filter(Boolean),
  );
}

function PointsTable({ view, pts, caption, empty }: { view: ScatterView; pts: Pts; caption: string; empty: string }) {
  const grouped = view.groupTitle !== "";
  return (
    <SortableTable
      caption={caption} rows={pts} rowKey={(p) => p.row} limit={200} emptyText={empty}
      columns={[
        { key: "name", label: "Name", value: (p) => p.name },
        { key: "x", label: plain(view.x.title), value: (p) => p.x, format: (p) => fmt(p.x), numeric: true },
        { key: "y", label: plain(view.y.title), value: (p) => p.y, format: (p) => fmt(p.y), numeric: true },
        ...(grouped ? [{ key: "g", label: view.groupTitle, value: (p: Pts[number]) => view.groups[p.group].name }] : []),
      ]}
    />
  );
}

const saveSvg = (svg: SVGSVGElement | null, title: string) => { if (svg) download(`${fileSlug(title)}.svg`, svgFileText(svg), "image/svg+xml"); };

/** A scatter plot: one mark per row, or, with many rows, a grid counting the rows in each square. */
export function ScatterFigure(props: { view: ScatterView; draw: Draw; sourceNote: string }) {
  return props.view.grid ? <DensityFigure {...props} /> : <PointsFigure {...props} />;
}

function PointsFigure({ view, draw, sourceNote }: { view: ScatterView; draw: Draw; sourceNote: string }) {
  const id = useId();
  const f = useScatterFrame(view);
  const { fs, W, H, X, Y } = f;
  const svgRef = useRef<SVGSVGElement>(null);
  const pts = view.points;
  const grouped = view.groupTitle !== "";
  const say = (i: number) => {
    const p = pts[i];
    return `${p.name}. ${plain(view.x.title)}: ${fmt(p.x)}. ${plain(view.y.title)}: ${fmt(p.y)}.${grouped ? ` ${view.groupTitle}: ${view.groups[p.group].name}.` : ""} Point ${i + 1} of ${pts.length}.`;
  };
  const reader = useReader(pts.length, say, `chart-${view.block.id}`);
  const r = clamp(fs * 0.36, 3.5, 7);

  const onKey = (e: KeyboardEvent) => {
    const c = reader.current;
    let next: number | null = null;
    if (e.key === "ArrowRight") next = c === null ? 0 : c + 1;
    else if (e.key === "ArrowLeft") next = c === null ? pts.length - 1 : c - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = pts.length - 1;
    else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && grouped && pts.length) {
      const here = c === null ? pts[0] : pts[c];
      const live = view.groups.map((g, i) => (g.count ? i : -1)).filter((i) => i >= 0);
      const g = live[(live.indexOf(here.group) + (e.key === "ArrowDown" ? 1 : live.length - 1)) % live.length];
      let best = -1;
      pts.forEach((p, i) => { if (p.group === g && (best < 0 || Math.abs(X(p.x) - X(here.x)) < Math.abs(X(pts[best].x) - X(here.x)))) best = i; });
      next = best;
    } else if (e.key === "Escape" && c !== null) { reader.clear(); e.stopPropagation(); return; }
    if (next === null) return;
    e.preventDefault();
    reader.go(next);
  };

  const onClick = (e: MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * W;
    const my = ((e.clientY - rect.top) / rect.height) * H;
    let best = -1, bestD = 26 * 26;
    pts.forEach((p, i) => { const d = (X(p.x) - mx) ** 2 + (Y(p.y) - my) ** 2; if (d < bestD) { bestD = d; best = i; } });
    if (best >= 0) reader.go(best); else reader.clear();
  };

  const cur = reader.current !== null ? pts[reader.current] : null;
  const c0 = reader.current;
  return (
    <FigureShell
      title={view.title} summary={view.summary} takeaway={view.block.takeaway} readout={reader.current !== null ? say(reader.current) : null}
      steps={{ label: "Read the points one at a time", buttons: pts.length ? [
        { label: "Previous point", act: () => reader.go(c0 === null ? pts.length - 1 : c0 - 1) },
        { label: "Next point", act: () => reader.go(c0 === null ? 0 : c0 + 1) },
      ] : [] }}
      hint={pts.length ? `Click or tap a point to read it, or use Previous and Next. Keyboard: focus the chart, then left and right arrows move through the points${grouped ? ", up and down change group" : ""}.` : "Nothing to read yet."}
      tools={<>
        <button type="button" className="button secondary small" onClick={() => saveSvg(svgRef.current, view.title)}>Save picture (SVG)</button>
        <button type="button" className="button secondary small" onClick={() => download(`${fileSlug(view.title)}.csv`, pointsCsv(view, pts, sourceNote), "text/csv")}>Save these points (CSV)</button>
      </>}
      table={<PointsTable view={view} pts={pts} caption={`${view.title}: points`} empty="No points with the current filters." />}
    >
      <div
        ref={f.boxRef} className="mk-figure" tabIndex={0} role="application" onKeyDown={onKey}
        aria-label={`${view.title}. Scatter plot, ${pts.length} points. Arrow keys read the points one at a time.`} aria-describedby={`${id}-sum`}
      >
        <svg ref={svgRef} className="mk-svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true" onClick={onClick} fontFamily={FONT} fontSize={fs}>
          <title>{view.title}</title>
          <desc>{[view.summary, sourceNote].filter(Boolean).join(" ")}</desc>
          <ScatterAxes view={view} draw={draw} f={f} />
          <RefLines view={view} draw={draw} f={f} />
          {pts.map((p) => (<path key={p.row} d={markerPath(SHAPES[p.group % SHAPES.length], X(p.x), Y(p.y), r)} fill={draw.category[p.group % draw.category.length]} stroke={draw.outline} strokeWidth={draw.strokeW} />))}
          {cur ? <circle cx={X(cur.x)} cy={Y(cur.y)} r={r * 2.4} fill="none" stroke={draw.ink} strokeWidth={3} /> : null}
        </svg>
      </div>
      {grouped ? (
        <ul className="mk-legend" aria-label={`Key: ${view.groupTitle}`}>
          {view.groups.map((g, i) => (
            <li key={g.name}>
              <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d={markerPath(SHAPES[i % SHAPES.length], 10, 10, 6)} fill={draw.category[i % draw.category.length]} stroke={draw.outline} strokeWidth={draw.strokeW} /></svg>
              {g.name} <span className="mk-quiet">({SHAPE_WORD[SHAPES[i % SHAPES.length]]}, {g.count})</span>
            </li>
          ))}
        </ul>
      ) : null}
      <RefLineNote view={view} />
      <span id={`${id}-sum`} hidden>{view.summary}</span>
    </FigureShell>
  );
}

/**
 * Shade for a square holding `count` rows. Counts are spread on a log scale
 * (1, 10 and 100 rows are equal steps apart), because a few full squares would
 * otherwise wash every other square out. More rows = stronger contrast with the
 * paper: dark on a light page, bright on a dark one. Cividis, so it reads the
 * same with any colour vision.
 */
export function countShade(count: number, max: number, dark: boolean): string {
  const t = max > 1 ? Math.log(count) / Math.log(max) : 1;
  return dark ? cividis(0.12 + 0.88 * t) : cividis(1 - 0.92 * t);
}

/** Counts shown in the key: 1, the fullest, and up to three between, evenly spaced on the log scale. */
export function keyCounts(max: number): number[] {
  if (max <= 1) return [1];
  const out = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(Math.exp(t * Math.log(max))));
  return [...new Set(out)];
}

function DensityFigure({ view, draw, sourceNote }: { view: ScatterView; draw: Draw; sourceNote: string }) {
  const id = useId();
  const f = useScatterFrame(view);
  const { fs, W, H, mL, mT, pw, ph } = f;
  const svgRef = useRef<SVGSVGElement>(null);
  const grid = view.grid!;
  const cells = grid.cells;
  const n = view.points.length;
  const grouped = view.groupTitle !== "";
  const xName = { label: plain(view.x.title) }, yName = { label: plain(view.y.title) };
  const [listed, setListed] = useState<number | null>(null);
  const say = (i: number) => {
    const c = cells[i];
    const share = (100 * c.count) / n;
    const groups = grouped ? ` ${view.groupTitle}: ${view.groups.map((g, k) => (c.groups[k] ? `${g.name} ${c.groups[k].toLocaleString("en-US")}` : "")).filter(Boolean).join(", ")}.` : "";
    return `${cellWords(c, xName, yName)}: ${c.count.toLocaleString("en-US")} row${c.count === 1 ? "" : "s"} (${share < 0.1 ? "under 0.1" : fmt(share)}% of ${n.toLocaleString("en-US")}).${groups} Square ${i + 1} of ${cells.length.toLocaleString("en-US")}. Press Enter to list ${c.count === 1 ? "it" : "them"}.`;
  };
  const reader = useReader(cells.length, say, `chart-${view.block.id}`);
  const fullest = cells.reduce((b, c, i) => (c.count > cells[b].count ? i : b), 0);

  /** The nearest square in a direction: along the way first, then fewest steps to the side. */
  const step = (from: number, dc: number, dr: number): number => {
    const a = cells[from];
    let best = -1, score = Infinity;
    cells.forEach((c, i) => {
      const along = dc ? (c.col - a.col) * dc : (c.row - a.row) * dr;
      if (along <= 0) return;
      const side = dc ? Math.abs(c.row - a.row) : Math.abs(c.col - a.col);
      const s = along + 2 * side;
      if (s < score) { score = s; best = i; }
    });
    return best < 0 ? from : best;
  };

  const move = (dc: number, dr: number) => reader.go(reader.current === null ? fullest : step(reader.current, dc, dr));
  const list = () => {
    const c = reader.current;
    if (c === null) return;
    setListed(c);
    announce(`Listing the ${cells[c].count.toLocaleString("en-US")} row${cells[c].count === 1 ? "" : "s"} in this square below the chart.`, { topic: `chart-${view.block.id}` });
  };
  const onKey = (e: KeyboardEvent) => {
    const c = reader.current;
    let next: number | null = null;
    const dir: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (dir[e.key]) { e.preventDefault(); move(...dir[e.key]); return; }
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = cells.length - 1;
    else if ((e.key === "Enter" || e.key === " ") && c !== null) { e.preventDefault(); list(); return; }
    else if (e.key === "Escape" && c !== null) { reader.clear(); e.stopPropagation(); return; }
    if (next === null) return;
    e.preventDefault();
    reader.go(next);
  };

  const onClick = (e: MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * W;
    const my = ((e.clientY - rect.top) / rect.height) * H;
    const cw = pw / grid.cols, ch = ph / grid.rows;
    // Nearest filled square within reach (at least 26 px, like the points), so a thin square can still be tapped.
    const reach = Math.max(26, cw, ch);
    let best = -1, bestD = reach * reach;
    cells.forEach((c, i) => {
      const cx = mL + (c.col + 0.5) * cw, cy = mT + ph - (c.row + 0.5) * ch;
      const d = Math.max(0, Math.abs(cx - mx) - cw / 2) ** 2 + Math.max(0, Math.abs(cy - my) - ch / 2) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    });
    if (best >= 0) { reader.go(best); setListed(best); } else reader.clear();
  };

  const cw = pw / grid.cols, ch = ph / grid.rows;
  const cur = reader.current !== null ? cells[reader.current] : null;
  const shown = listed !== null && listed < cells.length ? listed : null;
  const inCell = shown !== null ? view.points.filter((p) => p.cell === shown) : [];
  const cellTitle = shown !== null ? `Rows in the square ${cellWords(cells[shown], xName, yName)}` : "";
  const counts = keyCounts(grid.max);
  type C = (typeof cells)[number];
  const cellsCsv = () => toCsv(
    { columns: [
      { key: "x0", label: `${plain(view.x.title)} from`, type: "number" }, { key: "x1", label: `${plain(view.x.title)} to`, type: "number" },
      { key: "y0", label: `${plain(view.y.title)} from`, type: "number" }, { key: "y1", label: `${plain(view.y.title)} to`, type: "number" },
      { key: "n", label: "Rows", type: "number" }, ...(grouped ? view.groups.map((g, k) => ({ key: `g${k}`, label: `${view.groupTitle}: ${g.name}`, type: "number" as const })) : []),
    ], rows: cells.map((c) => [c.x0, c.x1, c.y0, c.y1, c.count, ...(grouped ? c.groups : [])]) },
    [view.title, "Rows counted in a grid of squares; each square includes its lower edges.", sourceNote, view.summary].filter(Boolean),
  );

  return (
    <FigureShell
      title={view.title} summary={view.summary} takeaway={view.block.takeaway} readout={reader.current !== null ? say(reader.current) : null}
      hint={`Click or tap a square to read it and list its rows, or use the buttons below. Keyboard: focus the chart; the arrow keys start at the fullest square and move to the nearest filled square in that direction; Enter lists the rows in it.`}
      steps={{ label: "Move between squares", buttons: [
        { label: "Left", act: () => move(-1, 0) }, { label: "Right", act: () => move(1, 0) },
        { label: "Up", act: () => move(0, 1) }, { label: "Down", act: () => move(0, -1) },
        ...(reader.current !== null ? [{ label: "List the rows in this square", act: list }] : []),
      ] }}
      tools={<>
        <button type="button" className="button secondary small" onClick={() => saveSvg(svgRef.current, view.title)}>Save picture (SVG)</button>
        <button type="button" className="button secondary small" onClick={() => download(`${fileSlug(view.title)}-squares.csv`, cellsCsv(), "text/csv")}>Save the square counts (CSV)</button>
        <button type="button" className="button secondary small" onClick={() => download(`${fileSlug(view.title)}.csv`, pointsCsv(view, view.points, sourceNote), "text/csv")}>Save all {n.toLocaleString("en-US")} points (CSV)</button>
      </>}
      table={<SortableTable
        caption={`${view.title}: rows counted in each square`} rows={cells} rowKey={(c) => `${c.col}-${c.row}`} limit={200} emptyText="No squares with the current filters."
        columns={[
          { key: "x", label: plain(view.x.title), value: (c: C) => c.x0, format: (c: C) => `${fmt(c.x0)} to ${fmt(c.x1)}`, numeric: true },
          { key: "y", label: plain(view.y.title), value: (c: C) => c.y0, format: (c: C) => `${fmt(c.y0)} to ${fmt(c.y1)}`, numeric: true },
          { key: "n", label: "Rows", value: (c: C) => c.count, format: (c: C) => c.count.toLocaleString("en-US"), numeric: true },
          ...(grouped ? [{ key: "g", label: view.groupTitle, value: (c: C) => view.groups.map((g, k) => (c.groups[k] ? `${g.name} ${c.groups[k]}` : "")).filter(Boolean).join(", ") }] : []),
        ]}
      />}
    >
      <div
        ref={f.boxRef} className="mk-figure" tabIndex={0} role="application" onKeyDown={onKey}
        aria-label={`${view.title}. Scatter plot of ${n.toLocaleString("en-US")} rows, counted in ${cells.length.toLocaleString("en-US")} filled squares. Arrow keys read the squares; Enter lists the rows in one.`} aria-describedby={`${id}-sum`}
      >
        <svg ref={svgRef} className="mk-svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true" onClick={onClick} fontFamily={FONT} fontSize={fs} data-grid="">
          <title>{view.title}</title>
          <desc>{[view.summary, sourceNote].filter(Boolean).join(" ")}</desc>
          <ScatterAxes view={view} draw={draw} f={f} />
          {cells.map((c) => (
            <rect key={`${c.col}-${c.row}`} x={mL + c.col * cw} y={mT + ph - (c.row + 1) * ch} width={cw} height={ch} fill={countShade(c.count, grid.max, draw.dark)} stroke={draw.muted} strokeWidth={0.75}>
              <title>{`${c.count} row${c.count === 1 ? "" : "s"}`}</title>
            </rect>
          ))}
          <RefLines view={view} draw={draw} f={f} />
          {cur ? <rect x={mL + cur.col * cw - 3} y={mT + ph - (cur.row + 1) * ch - 3} width={cw + 6} height={ch + 6} fill="none" stroke={draw.ink} strokeWidth={3} /> : null}
        </svg>
      </div>
      <div className="mk-legend mk-shade-key">
        <p className="mk-quiet" id={`${id}-key`}>Key: rows in each square. Each step of shade is about the same factor more rows.</p>
        <ul aria-labelledby={`${id}-key`}>
          {counts.map((k) => (
            <li key={k}>
              <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><rect x={1} y={1} width={18} height={18} fill={countShade(k, grid.max, draw.dark)} stroke={draw.muted} strokeWidth={1} /></svg>
              {k.toLocaleString("en-US")}{k === grid.max && counts.length > 1 ? " (fullest)" : ""}
            </li>
          ))}
        </ul>
      </div>
      {grouped ? <p className="mk-quiet">Squares count every {view.groupTitle} together. Reading a square gives the count for each group.</p> : null}
      <RefLineNote view={view} />
      {shown !== null ? (
        <div className="mk-cell-rows">
          <PointsTable view={view} pts={inCell} caption={`${cellTitle}: ${inCell.length.toLocaleString("en-US")}`} empty="No rows." />
          <div className="button-row">
            <button type="button" className="button secondary small" onClick={() => download(`${fileSlug(view.title)}-square.csv`, pointsCsv(view, inCell, sourceNote, cellTitle), "text/csv")}>Save the rows in this square (CSV)</button>
            <button type="button" className="button secondary small" onClick={() => { setListed(null); f.boxRef.current?.focus(); }}>Hide this list</button>
          </div>
        </div>
      ) : null}
      <span id={`${id}-sum`} hidden>{view.summary}</span>
    </FigureShell>
  );
}

// ─── Bars and histogram ──────────────────────────────────────────────────────

export function BarsFigure({ view, draw, sourceNote }: { view: BarsView; draw: Draw; sourceNote: string }) {
  const id = useId();
  const [boxRef, box] = useBox<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const bars = view.bars;
  const ranges = view.shape === "ranges";
  const say = (i: number) => `${view.categoryTitle} ${bars[i].label}: ${bars[i].detail}. Bar ${i + 1} of ${bars.length}.`;
  const reader = useReader(bars.length, say, `chart-${view.block.id}`);

  const fs = clamp(box.fs * 0.82, 11, 30);
  const W = box.w;
  const lo = view.ticks[0] ?? 0;
  const hi = view.ticks[view.ticks.length - 1] ?? 1;
  const scale = (v: number) => (hi === lo ? 0 : (v - lo) / (hi - lo));
  const fill = draw.category[0];

  const onKey = (e: KeyboardEvent) => {
    const c = reader.current;
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = c === null ? 0 : c + 1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = c === null ? bars.length - 1 : c - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = bars.length - 1;
    else if (e.key === "Escape" && c !== null) { reader.clear(); e.stopPropagation(); return; }
    if (next === null) return;
    e.preventDefault();
    reader.go(next);
  };

  let H: number;
  let body: ReactNode;
  if (ranges) {
    const mL = fs * 3.6, mR = fs * 1, mT = fs * 1.6, mB = fs * 3.6;
    H = Math.round(clamp(W * 0.5, 220, 400) + mB);
    const pw = W - mL - mR, ph = H - mT - mB;
    const bw = bars.length ? pw / bars.length : pw;
    const every = Math.max(1, Math.ceil((view.edges.length * fs * 3.4) / pw));
    body = (
      <>
        {view.ticks.map((t) => (
          <g key={t}>
            <line x1={mL} x2={mL + pw} y1={mT + ph - scale(t) * ph} y2={mT + ph - scale(t) * ph} stroke={draw.grid} strokeWidth={draw.strokeW} />
            <text x={mL - fs * 0.5} y={mT + ph - scale(t) * ph + fs * 0.35} textAnchor="end" fill={draw.ink}>{fmt(t)}</text>
          </g>
        ))}
        {bars.map((b, i) => (
          <g key={b.label} onClick={() => reader.go(i)}>
            <rect x={mL + i * bw} y={mT} width={bw} height={ph} fill="transparent" />
            <rect x={mL + i * bw + 1} y={mT + ph - scale(b.value) * ph} width={Math.max(1, bw - 2)} height={scale(b.value) * ph} fill={fill} stroke={draw.outline} strokeWidth={draw.strokeW} />
            {bw > fs * 1.5 && b.value > 0 ? <text x={mL + (i + 0.5) * bw} y={mT + ph - scale(b.value) * ph - fs * 0.35} textAnchor="middle" fill={draw.ink}>{b.value}</text> : null}
            {reader.current === i ? <rect x={mL + i * bw} y={mT} width={bw} height={ph} fill="none" stroke={draw.ink} strokeWidth={3} /> : null}
          </g>
        ))}
        {view.edges.map((e, i) => (i % every === 0 ? <text key={e} x={mL + i * bw} y={mT + ph + fs * 1.3} textAnchor="middle" fill={draw.ink}>{fmt(e)}</text> : null))}
        <line x1={mL} x2={mL + pw} y1={mT + ph} y2={mT + ph} stroke={draw.muted} strokeWidth={draw.strokeW + 0.5} />
        <text x={mL + pw / 2} y={H - fs * 0.6} textAnchor="middle" fill={draw.ink} fontWeight={600}>{view.categoryTitle}</text>
        <text transform={`translate(${fs * 1.1} ${mT + ph / 2}) rotate(-90)`} textAnchor="middle" fill={draw.ink} fontWeight={600}>{view.valueTitle}</text>
      </>
    );
  } else {
    const longest = Math.max(4, ...bars.map((b) => b.label.length));
    const labelW = Math.min(W * 0.42, longest * fs * 0.6 + fs);
    const rowH = fs * 2.5;
    const mT = fs * 0.6, mB = fs * 3.4, mR = fs * 4.2;
    H = Math.round(mT + Math.max(1, bars.length) * rowH + mB);
    const pw = W - labelW - mR, ph = bars.length * rowH;
    const x0 = labelW + scale(0) * pw;
    const maxChars = Math.max(4, Math.floor((labelW - fs) / (fs * 0.58)));
    body = (
      <>
        {view.ticks.map((t) => (
          <g key={t}>
            <line x1={labelW + scale(t) * pw} x2={labelW + scale(t) * pw} y1={mT} y2={mT + ph} stroke={draw.grid} strokeWidth={draw.strokeW} />
            <text x={labelW + scale(t) * pw} y={mT + ph + fs * 1.3} textAnchor="middle" fill={draw.ink}>{fmt(t)}</text>
          </g>
        ))}
        {bars.map((b, i) => {
          const y = mT + i * rowH;
          const end = labelW + scale(Number.isNaN(b.value) ? 0 : b.value) * pw;
          return (
            <g key={b.label} onClick={() => reader.go(i)}>
              <rect x={0} y={y} width={W} height={rowH} fill="transparent" />
              <text x={labelW - fs * 0.6} y={y + rowH / 2 + fs * 0.35} textAnchor="end" fill={draw.ink}>{b.label.length > maxChars ? `${b.label.slice(0, maxChars - 1)}…` : b.label}</text>
              {Number.isNaN(b.value) ? null : <rect x={Math.min(x0, end)} y={y + rowH * 0.18} width={Math.max(1, Math.abs(end - x0))} height={rowH * 0.64} fill={fill} stroke={draw.outline} strokeWidth={draw.strokeW} />}
              <text x={Math.max(x0, end) + fs * 0.4} y={y + rowH / 2 + fs * 0.35} fill={draw.ink}>{Number.isNaN(b.value) ? "no values" : fmt(b.value)}</text>
              {reader.current === i ? <rect x={1.5} y={y + 1.5} width={W - 3} height={rowH - 3} fill="none" stroke={draw.ink} strokeWidth={3} /> : null}
            </g>
          );
        })}
        <line x1={x0} x2={x0} y1={mT} y2={mT + ph} stroke={draw.muted} strokeWidth={draw.strokeW + 0.5} />
        <text x={labelW + pw / 2} y={H - fs * 0.6} textAnchor="middle" fill={draw.ink} fontWeight={600}>{view.valueTitle}</text>
      </>
    );
  }

  const csv = () => toCsv({ columns: [{ key: "c", label: view.categoryTitle, type: "text" }, { key: "v", label: view.valueTitle, type: "number" }, { key: "n", label: "Rows used", type: "number" }], rows: bars.map((b) => [b.label, Number.isNaN(b.value) ? null : b.value, b.n]) }, [view.title, sourceNote, view.summary].filter(Boolean));

  return (
    <FigureShell
      title={view.title} summary={view.summary} takeaway={view.block.takeaway} readout={reader.current !== null ? say(reader.current) : null}
      hint={bars.length ? "Click or tap a bar to read it, or use Previous and Next. Keyboard: focus the chart, then use the arrow keys." : "Nothing to read yet."}
      steps={{ label: "Read the bars one at a time", buttons: bars.length ? [
        { label: "Previous bar", act: () => reader.go(reader.current === null ? bars.length - 1 : reader.current - 1) },
        { label: "Next bar", act: () => reader.go(reader.current === null ? 0 : reader.current + 1) },
      ] : [] }}
      tools={<>
        <button type="button" className="button secondary small" onClick={() => svgRef.current && download(`${fileSlug(view.title)}.svg`, svgFileText(svgRef.current), "image/svg+xml")}>Save picture (SVG)</button>
        <button type="button" className="button secondary small" onClick={() => download(`${fileSlug(view.title)}.csv`, csv(), "text/csv")}>Save these numbers (CSV)</button>
      </>}
      table={<SortableTable
        caption={`${view.title}: numbers`} rows={bars} rowKey={(b) => b.label} emptyText="Nothing to show with the current filters."
        columns={[
          { key: "c", label: view.categoryTitle, value: (b) => (ranges ? bars.indexOf(b) : b.label), format: (b) => b.label },
          { key: "v", label: view.valueTitle, value: (b) => (Number.isNaN(b.value) ? -Infinity : b.value), format: (b) => (Number.isNaN(b.value) ? "no values" : fmt(b.value)), numeric: true },
          ...(ranges || view.valueTitle === "Number of rows" ? [] : [{ key: "n", label: "Rows used", value: (b: (typeof bars)[number]) => b.n, numeric: true }]),
        ]}
      />}
    >
      <div
        ref={boxRef} className="mk-figure" tabIndex={0} role="application" onKeyDown={onKey}
        aria-label={`${view.title}. ${ranges ? "Histogram" : "Bar chart"}, ${bars.length} bars. Arrow keys read the bars one at a time.`} aria-describedby={`${id}-sum`}
      >
        <svg ref={svgRef} className="mk-svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true" fontFamily={FONT} fontSize={fs}>
          <title>{view.title}</title>
          <desc>{[view.summary, sourceNote].filter(Boolean).join(" ")}</desc>
          <rect x={0} y={0} width={W} height={H} fill={draw.paper} />
          {body}
        </svg>
      </div>
      <span id={`${id}-sum`} hidden>{view.summary}</span>
    </FigureShell>
  );
}
