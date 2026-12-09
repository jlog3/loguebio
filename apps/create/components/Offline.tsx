"use client";
// The offline notice shown on every page, and the start screen's panel for
// keeping Create and its datasets on this device.

import { useEffect } from "react";
import { HOSTED_DATASETS, keepAll, removeKept, sizeWords, startOffline, totalBytes, useOffline, type AppState } from "@/lib/offline";

/** Starts offline support and shows a notice while there is no connection. Mounted once, in the layout. */
export function OfflineSupport() {
  const off = useOffline();
  useEffect(() => { startOffline(); }, []);
  if (off.online) return null;
  // Changes are announced by startOffline; this is the lasting visible notice.
  return (
    <section className="cr-offline" aria-label="Connection">
      <p className="note">
        <strong>You are offline.</strong> Your saved tools, share links you open, the built-in examples and every dataset kept on this device still work.
      </p>
    </section>
  );
}

const APP_WORDS: Record<AppState, string> = {
  unknown: "Checking whether Create can be kept on this device…",
  unsupported: "This browser cannot keep Create for use without a connection. It works while you are online.",
  dev: "Keeping Create on this device is switched off while developing. It works in the built site.",
  preparing: "Saving Create on this device…",
  ready: "Create is saved on this device. It opens and works without a connection, including your saved tools and any share link you open.",
  failed: "Create could not be saved on this device. It works while you are online; reloading the page tries again.",
};

export function OfflinePanel() {
  const off = useOffline();
  const total = HOSTED_DATASETS.length;
  const kept = HOSTED_DATASETS.filter((d) => off.kept.has(d.url)).length;
  const missingBytes = HOSTED_DATASETS.filter((d) => !off.kept.has(d.url)).reduce((a, d) => a + d.bytes, 0);
  return (
    <section className="panel" aria-labelledby="offline-h">
      <h2 id="offline-h">Use it without a connection</h2>
      <p>{APP_WORDS[off.app]}</p>
      {total ? (
        <>
          <p>
            {kept === total ? `All ${total} public dataset${total === 1 ? " is" : "s are"} kept on this device (${sizeWords(totalBytes)}).` : `${kept} of ${total} public dataset${total === 1 ? "" : "s"} kept on this device. Others download the first time you use them.`}
            {" "}The built-in examples are always available.
          </p>
          {off.keeping ? <p>Downloading {off.keeping.done} of {off.keeping.total}…</p> : null}
          {off.persisted === true ? <p className="muted">The browser has agreed to keep them even when space runs low.</p> : off.persisted === false ? <p className="muted">The browser may clear kept datasets if the device runs low on space. They download again the next time you use them online.</p> : null}
          {off.problem ? <p className="note" role="alert">{off.problem}</p> : null}
          <div className="button-row">
            {kept < total ? (
              <button type="button" className="button secondary" aria-disabled={!off.online || off.keeping !== null || undefined} aria-describedby={!off.online ? "offline-why" : undefined}
                onClick={() => { if (off.online && !off.keeping) void keepAll(); }}>
                Keep every dataset on this device ({sizeWords(missingBytes)})
              </button>
            ) : null}
            {kept > 0 ? <button type="button" className="button secondary" aria-disabled={off.keeping !== null || undefined} onClick={() => { if (!off.keeping) void removeKept(); }}>Remove kept datasets</button> : null}
          </div>
          {!off.online && kept < total ? <p id="offline-why" className="control-help">Downloading needs a connection.</p> : null}
        </>
      ) : null}
    </section>
  );
}
