"use client";
// The two chart figures. Each one is four things built from the same View:
// the picture, a text summary, keyboard reading of every mark, and a table.
// Groups are told apart by shape as well as colour; bars carry their values
// as text. Nothing here moves by itself.

import { announce } from "@repo/access";
import { SortableTable } from "@repo/kit";
import { useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { fmt, toCsv } from "../data";
import { along, type Axis, type BarsView, type ScatterView } from "../engine";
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

function FigureShell({ title, summary, takeaway, hint, readout, children, tools, table }: {
  title: string; summary: string; takeaway?: string; hint: string; readout: string | null; children: ReactNode; tools: ReactNode; table: ReactNode;
}) {
  return (
    <>
      {takeaway ? (<p className="mk-takeaway"><strong>Look for: </strong>{takeaway}</p>) : null}
      {children}
      <p className="mk-readout" data-empty={readout ? undefined : ""}>{readout ?? hint}</p>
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

export function ScatterFigure({ view, draw, sourceNote }: { view: ScatterView; draw: Draw; sourceNote: string }) {
  const id = useId();
  const [boxRef, box] = useBox<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const pts = view.points;
  const grouped = view.groupTitle !== "";
  const say = (i: number) => {
    const p = pts[i];
    return `${p.name}. ${plain(view.x.title)}: ${fmt(p.x)}. ${plain(view.y.title)}: ${fmt(p.y)}.${grouped ? ` ${view.groupTitle}: ${view.groups[p.group].name}.` : ""} Point ${i + 1} of ${pts.length}.`;
  };
  const reader = useReader(pts.length, say, `chart-${view.block.id}`);

  const fs = clamp(box.fs * 0.82, 11, 30);
  const W = box.w;
  const mL = fs * 4.4, mR = fs * 1.2, mT = fs * 1.4, mB = fs * 3.6;
  const H = Math.round(clamp(W * 0.62, 240, 480) + mB);
  const pw = W - mL - mR, ph = H - mT - mB;
  const X = (v: number) => mL + along(view.x, v) * pw;
  const Y = (v: number) => mT + ph - along(view.y, v) * ph;
  const r = clamp(fs * 0.36, 3.5, 7);
  const every = Math.max(1, Math.ceil((view.x.ticks.length * fs * 3.6) / pw));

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
  const csv = () => toCsv(
    { columns: [{ key: "n", label: "Name", type: "text" }, { key: "x", label: plain(view.x.title), type: "number" }, { key: "y", label: plain(view.y.title), type: "number" }, ...(grouped ? [{ key: "g", label: view.groupTitle, type: "category" as const }] : [])], rows: pts.map((p) => [p.name, p.x, p.y, ...(grouped ? [view.groups[p.group].name] : [])]) },
    [view.title, sourceNote, view.summary].filter(Boolean),
  );

  return (
    <FigureShell
      title={view.title} summary={view.summary} takeaway={view.block.takeaway} readout={reader.current !== null ? say(reader.current) : null}
      hint={pts.length ? `Click or tap a point to read it. Keyboard: focus the chart, then left and right arrows move through the points${grouped ? ", up and down change group" : ""}.` : "Nothing to read yet."}
      tools={<>
        <button type="button" className="button secondary small" onClick={() => svgRef.current && download(`${fileSlug(view.title)}.svg`, svgFileText(svgRef.current), "image/svg+xml")}>Save picture (SVG)</button>
        <button type="button" className="button secondary small" onClick={() => download(`${fileSlug(view.title)}.csv`, csv(), "text/csv")}>Save these points (CSV)</button>
      </>}
      table={<SortableTable
        caption={`${view.title}: points`} rows={pts} rowKey={(p) => p.row} limit={200} emptyText="No points with the current filters."
        columns={[
          { key: "name", label: "Name", value: (p) => p.name },
          { key: "x", label: plain(view.x.title), value: (p) => p.x, format: (p) => fmt(p.x), numeric: true },
          { key: "y", label: plain(view.y.title), value: (p) => p.y, format: (p) => fmt(p.y), numeric: true },
          ...(grouped ? [{ key: "g", label: view.groupTitle, value: (p: (typeof pts)[number]) => view.groups[p.group].name }] : []),
        ]}
      />}
    >
      <div
        ref={boxRef} className="mk-figure" tabIndex={0} role="application" onKeyDown={onKey}
        aria-label={`${view.title}. Scatter plot, ${pts.length} points. Arrow keys read the points one at a time.`} aria-describedby={`${id}-sum`}
      >
        <svg ref={svgRef} className="mk-svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true" onClick={onClick} fontFamily={FONT} fontSize={fs}>
          <title>{view.title}</title>
          <desc>{[view.summary, sourceNote].filter(Boolean).join(" ")}</desc>
          <rect x={0} y={0} width={W} height={H} fill={draw.paper} />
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
          {view.refLines.map((l, i) => {
            const f = along(l.axis === "x" ? view.x : view.y, l.value);
            if (!(f >= 0 && f <= 1)) return null;
            const a = l.axis === "x" ? { x1: mL + f * pw, x2: mL + f * pw, y1: mT, y2: mT + ph } : { x1: mL, x2: mL + pw, y1: mT + ph - f * ph, y2: mT + ph - f * ph };
            return (
              <g key={i}>
                <line {...a} stroke={draw.ink} strokeWidth={draw.strokeW + 1} strokeDasharray={`${fs * 0.5} ${fs * 0.35}`} />
                {l.axis === "x"
                  ? <text x={a.x1 - fs * 0.35} y={mT + fs * 1.1} textAnchor="end" fill={draw.ink} fontSize={fs * 0.92}>{fmt(l.value)}</text>
                  : <text x={mL + pw - fs * 0.4} y={a.y1 - fs * 0.4} textAnchor="end" fill={draw.ink} fontSize={fs * 0.92}>{fmt(l.value)}</text>}
              </g>
            );
          })}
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
      {view.refLines.length ? (<p className="mk-quiet">Dashed lines: {view.refLines.map((l) => `${l.label || fmt(l.value)} (${l.axis === "x" ? plain(view.x.title) : plain(view.y.title)} ${fmt(l.value)})`).join("; ")}.</p>) : null}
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
      hint={bars.length ? "Click or tap a bar to read it. Keyboard: focus the chart, then use the arrow keys." : "Nothing to read yet."}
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
