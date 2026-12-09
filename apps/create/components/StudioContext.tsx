"use client";

import { advise, sortAdvice, type Advice, type ResolvedData, type UserTool } from "@repo/maker";
import { useToolData } from "@repo/maker/viewer";
import { createContext, createElement, useContext, useDeferredValue, useSyncExternalStore, type ReactNode } from "react";
import type { Snapshot, StudioStore } from "@/lib/studio";

export const StudioContext = createContext<StudioStore | null>(null);

export function useStudio(): StudioStore {
  const s = useContext(StudioContext);
  if (!s) throw new Error("useStudio must be used inside <StudioContext.Provider>");
  return s;
}

export function useSnapshot(): Snapshot {
  const store = useStudio();
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

/** The tool being built. Only call inside the builder, where there always is one. */
export function useTool(): UserTool {
  const tool = useSnapshot().tool;
  if (!tool) throw new Error("No tool is open");
  return tool;
}

export interface Coaching {
  data: ResolvedData;
  /** Notes the maker has not dismissed, most pressing first. */
  notes: Advice[];
  /** How many were dismissed. */
  hidden: number;
  /** The tool the notes (and the preview) are about: it may trail the latest edit by a moment. `data` is always current. */
  tool: UserTool;
}

const CoachingContext = createContext<Coaching | null>(null);

/**
 * Works out the coach's notes once for the whole builder, from a deferred copy of
 * the tool: typing stays immediate, and the notes and preview follow a moment
 * later. With tens of thousands of rows, running the coach on every key press
 * (once per editor that asked) made typing lag on slow phones.
 */
export function CoachingProvider({ children }: { children: ReactNode }) {
  const snap = useSnapshot();
  const now = useTool();
  // The data is cheap (cached per table and steps), so editors and the data panel always see the latest.
  const data = useToolData(now);
  const tool = useDeferredValue(now);
  const later = useToolData(tool);
  const all = sortAdvice(advise(tool, later));
  const notes = all.filter((a) => a.level === "fix" || !snap.dismissed.includes(a.id));
  return createElement(CoachingContext.Provider, { value: { data, notes, hidden: all.length - notes.length, tool } }, children);
}

/** The coach's notes and the tool's data. Only inside <CoachingProvider>. */
export function useCoaching(): Coaching {
  const c = useContext(CoachingContext);
  if (!c) throw new Error("useCoaching must be used inside <CoachingProvider>");
  return c;
}
