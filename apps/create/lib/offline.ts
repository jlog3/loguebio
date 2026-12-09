"use client";
// Working without a connection: one store for whether the browser is online,
// whether Create itself is saved on this device (the service worker in
// public/sw.js), and which hosted datasets are kept here. The start screen, the
// Data step and the offline notice all read from it.

import { announce } from "@repo/access";
import { DATASET_CACHE, fetchKept, keptUrls, pruneKept, registerHosted, subscribeDatasets } from "@repo/maker";
import { useSyncExternalStore } from "react";
import { HOSTED_DATASETS } from "./hosted-datasets";

registerHosted(HOSTED_DATASETS);

export { HOSTED_DATASETS };

/** unsupported: no service workers here. dev: switched off while developing. */
export type AppState = "unknown" | "unsupported" | "dev" | "preparing" | "ready" | "failed";

export interface OfflineSnapshot {
  online: boolean;
  app: AppState;
  /** Addresses of hosted datasets kept on this device. */
  kept: Set<string>;
  /** While "keep every dataset" runs. */
  keeping: { done: number; total: number } | null;
  /** Whether the browser agreed not to clear kept data when space runs low. null: not asked yet. */
  persisted: boolean | null;
  problem: string | null;
}

let snap: OfflineSnapshot = { online: true, app: "unknown", kept: new Set(), keeping: null, persisted: null, problem: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<OfflineSnapshot>) => { snap = { ...snap, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const SERVER: OfflineSnapshot = snap;

export function useOffline(): OfflineSnapshot {
  return useSyncExternalStore(subscribe, () => snap, () => SERVER);
}

export const totalBytes = HOSTED_DATASETS.reduce((a, d) => a + d.bytes, 0);

export function sizeWords(bytes: number): string {
  return bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
}

async function recount() {
  set({ kept: await keptUrls(HOSTED_DATASETS.map((d) => d.url)) });
}

let started = false;

/** Call once, in the browser. Safe to call again. */
export function startOffline() {
  if (started) return;
  started = true;
  set({ online: navigator.onLine });
  window.addEventListener("online", () => { set({ online: true }); announce("Back online.", { topic: "connection" }); });
  window.addEventListener("offline", () => { set({ online: false }); announce("You are offline. Saved tools and the datasets kept on this device still work.", { topic: "connection" }); });
  subscribeDatasets(() => { void recount(); });
  void pruneKept(HOSTED_DATASETS.map((d) => d.url)).then(recount);
  if (navigator.storage?.persisted) void navigator.storage.persisted().then((p) => { if (p) set({ persisted: true }); });

  if (!("serviceWorker" in navigator)) { set({ app: "unsupported" }); return; }
  if (process.env.NODE_ENV !== "production") {
    // A worker left by a production run on this port would serve stale files to the dev server.
    void navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => void r.unregister()));
    set({ app: "dev" });
    return;
  }
  set({ app: navigator.serviceWorker.controller ? "ready" : "preparing" });
  navigator.serviceWorker.register("/sw.js").then(async (reg) => {
    if (reg.active && navigator.onLine) reg.active.postMessage("refresh");
    await navigator.serviceWorker.ready;
    if (snap.app !== "ready") { set({ app: "ready" }); announce("Create is now saved on this device and works without a connection.", { topic: "offline" }); }
  }).catch(() => set({ app: "failed" }));
}

/** Downloads every hosted dataset not yet kept, then asks the browser to keep them. */
export async function keepAll() {
  if (snap.keeping) return;
  const todo = HOSTED_DATASETS.filter((d) => !snap.kept.has(d.url));
  set({ keeping: { done: 0, total: todo.length }, problem: null });
  announce(`Keeping ${todo.length} dataset${todo.length === 1 ? "" : "s"} on this device…`, { topic: "offline" });
  let failed = 0;
  let done = 0;
  for (const d of todo) {
    try { await fetchKept(d.url); } catch { failed++; }
    done++;
    set({ keeping: { done, total: todo.length } });
  }
  let persisted = snap.persisted;
  if (navigator.storage?.persist) persisted = await navigator.storage.persist().catch(() => false);
  await recount();
  const problem = failed ? `${failed} dataset${failed === 1 ? "" : "s"} could not be downloaded. Check the connection and try again.` : null;
  set({ keeping: null, persisted, problem });
  announce(problem ?? `Every dataset is now kept on this device.${persisted ? "" : " The browser may clear them if space runs low."}`, { topic: "offline", priority: problem ? "assertive" : "polite" });
}

/** Removes every kept dataset from this device. They download again when next used online. */
export async function removeKept() {
  if (typeof caches !== "undefined") await caches.delete(DATASET_CACHE).catch(() => false);
  await recount();
  announce("Kept datasets removed from this device. They download again when you next use them online.", { topic: "offline" });
}
