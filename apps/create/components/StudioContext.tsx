"use client";

import { advise, sortAdvice, type Advice, type ResolvedData, type UserTool } from "@repo/maker";
import { useToolData } from "@repo/maker/viewer";
import { createContext, useContext, useSyncExternalStore } from "react";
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
}

export function useCoaching(): Coaching {
  const snap = useSnapshot();
  const tool = useTool();
  const data = useToolData(tool.data);
  const all = sortAdvice(advise(tool, data));
  const notes = all.filter((a) => a.level === "fix" || !snap.dismissed.includes(a.id));
  return { data, notes, hidden: all.length - notes.length };
}
