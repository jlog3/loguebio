"use client";
// The table behind a tool, as a hook. Datasets that are fetched on demand are
// requested the first time a tool needs them (its own, and any that a shaping
// step brings columns from), and the tool redraws when they arrive.

import { useEffect, useSyncExternalStore } from "react";
import { datasetState, datasetsVersion, loadDataset, resolveData, subscribeDatasets, type ResolvedData } from "../datasets";
import type { UserTool } from "../model";
import { joinedDatasetIds, toolData } from "../wrangle";

/** The data a tool's views see: its dataset, fetched if need be, after the tool's shaping steps. */
export function useToolData(tool: Pick<UserTool, "data" | "prepare">): ResolvedData {
  // The catalogue is a mutable registry outside React. An auto-memoising compiler
  // would keep the first answer forever (the tool's reference never changes when
  // its dataset arrives), so this hook opts out and re-reads on every change.
  "use no memo";
  const ref = tool.data;
  useSyncExternalStore(subscribeDatasets, datasetsVersion, datasetsVersion);
  const ids = [...(ref.source === "builtin" ? [ref.datasetId] : []), ...joinedDatasetIds(tool)];
  const key = ids.join("\n");
  useEffect(() => {
    for (const id of key.split("\n")) if (id && datasetState(id) === "idle") void loadDataset(id);
  }, [key]);
  return toolData(tool, resolveData(ref));
}
