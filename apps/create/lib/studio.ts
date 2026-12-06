// The one state model for Create: the tool being built, where the maker is in
// the steps, and the tools saved on this device. Every control writes here and
// every view (the builder, the live preview, the coach) reads from here.

import { blankTool, readTool, remixTool, type Block, type Step, type UserTool } from "@repo/maker";

export const STEPS: { id: Step; label: string; blurb: string }[] = [
  { id: "idea", label: "Idea", blurb: "What your tool is for" },
  { id: "data", label: "Data", blurb: "What it is built on" },
  { id: "views", label: "Views", blurb: "Charts, tables and filters" },
  { id: "teaching", label: "Teaching", blurb: "Explanations and questions" },
  { id: "share", label: "Review and share", blurb: "Check it, save it, send it" },
];

export interface SavedEntry { id: string; title: string; updatedAt: string }

export interface Snapshot {
  /** False until this device's saved tools have been read. */
  ready: boolean;
  tool: UserTool | null;
  step: Step;
  /** The part of the tool being edited; the preview marks it. */
  openBlockId: string | null;
  saved: SavedEntry[];
  /** Coach notes the maker has dismissed for this tool. */
  dismissed: string[];
  canUndo: boolean;
  canRedo: boolean;
  /** Set when saving failed (storage full or blocked). Shown as text. */
  saveProblem: string | null;
}

const INDEX = "loguebio.create.v1.index";
const toolKey = (id: string) => `loguebio.create.v1.tool.${id}`;
const dismissKey = (id: string) => `loguebio.create.v1.dismissed.${id}`;
const HISTORY = 60;

export class StudioStore {
  private snap: Snapshot = { ready: false, tool: null, step: "idea", openBlockId: null, saved: [], dismissed: [], canUndo: false, canRedo: false, saveProblem: null };
  private listeners = new Set<() => void>();
  private past: UserTool[] = [];
  private future: UserTool[] = [];

  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getSnapshot = () => this.snap;

  private set(patch: Partial<Snapshot>) {
    this.snap = { ...this.snap, ...patch, canUndo: this.past.length > 0, canRedo: this.future.length > 0 };
    this.listeners.forEach((l) => l());
  }

  /** Reads the list of saved tools. Call once, in the browser. */
  load() {
    let saved: SavedEntry[] = [];
    try {
      const raw = JSON.parse(localStorage.getItem(INDEX) ?? "[]");
      if (Array.isArray(raw)) saved = raw.filter((e): e is SavedEntry => e && typeof e.id === "string" && typeof e.title === "string" && typeof e.updatedAt === "string");
    } catch { /* nothing saved, or storage blocked */ }
    this.set({ ready: true, saved });
  }

  private persist(tool: UserTool) {
    try {
      localStorage.setItem(toolKey(tool.id), JSON.stringify(tool));
      const saved = [{ id: tool.id, title: tool.title || "Untitled tool", updatedAt: tool.updatedAt }, ...this.snap.saved.filter((e) => e.id !== tool.id)];
      localStorage.setItem(INDEX, JSON.stringify(saved));
      return { saved, saveProblem: null };
    } catch {
      return { saved: this.snap.saved, saveProblem: "This tool could not be saved on this device: the browser's storage is full or switched off. Download the tool file in Review and share to keep your work." };
    }
  }

  private begin(tool: UserTool, step: Step = "idea") {
    this.past = [];
    this.future = [];
    let dismissed: string[] = [];
    try { const d = JSON.parse(localStorage.getItem(dismissKey(tool.id)) ?? "[]"); if (Array.isArray(d)) dismissed = d.filter((x) => typeof x === "string"); } catch { /* none */ }
    this.set({ tool, step, openBlockId: null, dismissed, ...this.persist(tool) });
  }

  startBlank() { this.begin(blankTool()); }
  /** Starts from a copy of any tool: a template, a community tool or a shared one. */
  startFrom(tool: UserTool) { this.begin(remixTool(tool), "idea"); }
  /** Keeps a tool file's own identity (opening your own exported file). */
  adopt(tool: UserTool) { this.begin({ ...tool, updatedAt: new Date().toISOString() }); }

  open(id: string): boolean {
    try {
      const { tool } = readTool(JSON.parse(localStorage.getItem(toolKey(id)) ?? "null"));
      if (!tool) return false;
      this.begin(tool);
      return true;
    } catch { return false; }
  }

  close() { this.past = []; this.future = []; this.set({ tool: null, step: "idea", openBlockId: null, dismissed: [] }); }

  remove(id: string) {
    try { localStorage.removeItem(toolKey(id)); localStorage.removeItem(dismissKey(id)); } catch { /* ignore */ }
    const saved = this.snap.saved.filter((e) => e.id !== id);
    try { localStorage.setItem(INDEX, JSON.stringify(saved)); } catch { /* ignore */ }
    this.set({ saved });
  }

  /** Every edit goes through here: it is recorded for undo and saved. */
  update(change: (tool: UserTool) => UserTool, extra: Partial<Snapshot> = {}) {
    const before = this.snap.tool;
    if (!before) return;
    const tool = { ...change(before), updatedAt: new Date().toISOString() };
    this.past.push(before);
    if (this.past.length > HISTORY) this.past.shift();
    this.future = [];
    this.set({ tool, ...extra, ...this.persist(tool) });
  }

  undo() {
    const prev = this.past.pop();
    if (!prev || !this.snap.tool) return false;
    this.future.push(this.snap.tool);
    this.set({ tool: prev, ...this.persist(prev) });
    return true;
  }

  redo() {
    const next = this.future.pop();
    if (!next || !this.snap.tool) return false;
    this.past.push(this.snap.tool);
    this.set({ tool: next, ...this.persist(next) });
    return true;
  }

  setStep(step: Step) { this.set({ step }); }
  openBlock(id: string | null) { this.set({ openBlockId: id }); }

  dismiss(adviceId: string) {
    const tool = this.snap.tool;
    if (!tool || this.snap.dismissed.includes(adviceId)) return;
    const dismissed = [...this.snap.dismissed, adviceId];
    try { localStorage.setItem(dismissKey(tool.id), JSON.stringify(dismissed)); } catch { /* ignore */ }
    this.set({ dismissed });
  }

  restoreNotes() {
    const tool = this.snap.tool;
    if (!tool) return;
    try { localStorage.removeItem(dismissKey(tool.id)); } catch { /* ignore */ }
    this.set({ dismissed: [] });
  }

  // ── Edits to parts, shared by the steps ──
  addBlock(block: Block, atStart = false) { this.update((t) => ({ ...t, blocks: atStart ? [block, ...t.blocks] : [...t.blocks, block] }), { openBlockId: block.id }); }
  patchBlock(id: string, patch: Partial<Block>) { this.update((t) => ({ ...t, blocks: t.blocks.map((b) => (b.id === id ? ({ ...b, ...patch } as Block) : b)) })); }
  removeBlock(id: string) { this.update((t) => ({ ...t, blocks: t.blocks.filter((b) => b.id !== id) }), { openBlockId: null }); }
  moveBlock(id: string, by: -1 | 1) {
    this.update((t) => {
      const i = t.blocks.findIndex((b) => b.id === id);
      const j = i + by;
      if (i < 0 || j < 0 || j >= t.blocks.length) return t;
      const blocks = [...t.blocks];
      [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
      return { ...t, blocks };
    });
  }
}

/** Stores a tool on this device without opening it (used by "Remix" on a shared view). */
export function stashTool(tool: UserTool): boolean {
  try {
    localStorage.setItem(toolKey(tool.id), JSON.stringify(tool));
    const raw = JSON.parse(localStorage.getItem(INDEX) ?? "[]");
    const saved: SavedEntry[] = Array.isArray(raw) ? raw : [];
    localStorage.setItem(INDEX, JSON.stringify([{ id: tool.id, title: tool.title || "Untitled tool", updatedAt: tool.updatedAt }, ...saved.filter((e) => e.id !== tool.id)]));
    return true;
  } catch { return false; }
}
