"use client";
// Colours and shapes for drawing. Colours come from the shared palette and the
// page's CSS variables, so charts follow the person's theme, contrast and
// colour-vision settings. Every group also gets its own shape.

import { categoryColors, useAccess } from "@repo/access";
import { useEffect, useRef, useState } from "react";

export interface Draw {
  category: string[];
  ink: string;
  muted: string;
  grid: string;
  paper: string;
  accent: string;
  /** Outline round every marker, so pale colours still stand out. */
  outline: string;
  strokeW: number;
  /** Dark theme: counts are shaded from dark (few) to bright (many) instead of pale to dark. */
  dark: boolean;
}

const LIGHT: Draw = { category: categoryColors("standard", false), ink: "#1a1d21", muted: "#4b5563", grid: "#e5e3dc", paper: "#fbfaf7", accent: "#0b5fa5", outline: "#1a1d21", strokeW: 1, dark: false };

function cssVar(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

export function useDraw(): Draw {
  const access = useAccess();
  const [draw, setDraw] = useState<Draw>(LIGHT);
  useEffect(() => {
    // CSS variables change when settings are applied to <html>; read them on the next frame.
    const id = requestAnimationFrame(() =>
      setDraw({
        category: categoryColors(access.paletteName, access.dark),
        ink: cssVar("--ink", access.dark ? "#eceff3" : "#1a1d21"),
        muted: cssVar("--muted", access.dark ? "#b3bcc8" : "#4b5563"),
        grid: cssVar("--grid", access.dark ? "#222831" : "#e5e3dc"),
        paper: cssVar("--canvas", access.dark ? "#0d1013" : "#fbfaf7"),
        accent: cssVar("--accent", access.dark ? "#7cc0ff" : "#0b5fa5"),
        outline: access.dark ? "#000000" : "#1a1d21",
        strokeW: access.highContrast ? 2 : 1,
        dark: access.dark,
      }),
    );
    return () => cancelAnimationFrame(id);
  }, [access]);
  return draw;
}

export const SHAPES = ["circle", "triangle", "square", "diamond", "plus", "cross", "down-triangle", "hexagon"] as const;
export type Shape = (typeof SHAPES)[number];
export const SHAPE_WORD: Record<Shape, string> = { circle: "circles", triangle: "triangles", square: "squares", diamond: "diamonds", plus: "plus signs", cross: "crosses", "down-triangle": "downward triangles", hexagon: "hexagons" };

/** SVG path for a marker centred on (x, y). All shapes cover a similar area at the same r. */
export function markerPath(shape: Shape, x: number, y: number, r: number): string {
  const f = (n: number) => n.toFixed(1);
  const poly = (pts: [number, number][]) => `M${pts.map(([a, b]) => `${f(x + a * r)} ${f(y + b * r)}`).join("L")}Z`;
  switch (shape) {
    case "circle": return `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`;
    case "triangle": return poly([[0, -1.25], [1.1, 0.8], [-1.1, 0.8]]);
    case "down-triangle": return poly([[0, 1.25], [1.1, -0.8], [-1.1, -0.8]]);
    case "square": return poly([[-0.9, -0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, 0.9]]);
    case "diamond": return poly([[0, -1.3], [1.05, 0], [0, 1.3], [-1.05, 0]]);
    case "hexagon": return poly([[-0.6, -1.05], [0.6, -1.05], [1.2, 0], [0.6, 1.05], [-0.6, 1.05], [-1.2, 0]]);
    case "plus": { const a = 1.2, b = 0.42; return poly([[-b, -a], [b, -a], [b, -b], [a, -b], [a, b], [b, b], [b, a], [-b, a], [-b, b], [-a, b], [-a, -b], [-b, -b]]); }
    case "cross": { const a = 1.15, b = 0.38; return poly([[0, -b * 1.4], [a - b, -a], [a, -a + b], [b * 1.4, 0], [a, a - b], [a - b, a], [0, b * 1.4], [-a + b, a], [-a, a - b], [-b * 1.4, 0], [-a, -a + b], [-a + b, -a]]); }
  }
}

/** Width and font size of an element, kept up to date, so charts size their text in real pixels. */
export function useBox<T extends HTMLElement>(): [React.RefObject<T | null>, { w: number; fs: number }] {
  const ref = useRef<T>(null);
  const [box, setBox] = useState({ w: 640, fs: 16 });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const w = Math.max(240, Math.round(el.clientWidth));
      const fs = parseFloat(getComputedStyle(el).fontSize) || 16;
      setBox((b) => (b.w === w && b.fs === fs ? b : { w, fs }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, box];
}

export function download(name: string, text: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A drawn chart as a standalone SVG file. Its <title> and <desc> travel with it. */
export function svgFileText(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.removeAttribute("aria-hidden");
  clone.removeAttribute("class");
  clone.setAttribute("role", "img");
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}\n`;
}

export function fileSlug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "chart";
}
