"use client";
// The table behind a tool, as a hook. Datasets that are fetched on demand are
// requested the first time a tool needs them, and the tool redraws when they arrive.

import { useEffect, useSyncExternalStore } from "react";
import { datasetState, datasetsVersion, loadDataset, resolveData, subscribeDatasets, type ResolvedData } from "../datasets";
import type { DataRef } from "../model";

export function useToolData(ref: DataRef): ResolvedData {
  useSyncExternalStore(subscribeDatasets, datasetsVersion, datasetsVersion);
  const id = ref.source === "builtin" ? ref.datasetId : null;
  useEffect(() => {
    if (id && datasetState(id) === "idle") void loadDataset(id);
  }, [id]);
  return resolveData(ref);
}
