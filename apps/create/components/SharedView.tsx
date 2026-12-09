"use client";
// Shows a tool that arrived in a share link. The tool is read from the part of
// the address after "#", which never leaves this device.

import { AccessSettingsPanel, announce, applySettingsToDocument, setAnnounceGap, useAccess } from "@repo/access";
import { Dialog } from "@repo/kit";
import { payloadFromHash, remixTool, TEMPLATES, unpackTool, type ReadResult } from "@repo/maker";
import { ToolViewer } from "@repo/maker/viewer";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import "@/lib/offline";
import { stashTool } from "@/lib/studio";

const subscribeHash = (l: () => void) => { window.addEventListener("hashchange", l); return () => window.removeEventListener("hashchange", l); };
const noSubscribe = () => () => {};

export default function SharedView() {
  const access = useAccess();
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash, () => "");
  const payload = payloadFromHash(hash);
  const [result, setResult] = useState<{ payload: string; read: ReadResult } | null>(null);
  const [settings, setSettings] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    applySettingsToDocument(access);
    setAnnounceGap(1800 * access.readingFactor);
  }, [access]);

  useEffect(() => {
    if (!payload) return;
    let live = true;
    void unpackTool(payload).then((read) => { if (live) setResult({ payload, read }); });
    return () => { live = false; };
  }, [payload]);

  const read = result && result.payload === payload ? result.read : null;
  const tool = read?.tool ?? null;
  const official = tool !== null && TEMPLATES.some((t) => JSON.stringify(t.tool) === JSON.stringify(tool));

  const remix = () => {
    if (!tool) return;
    const copy = remixTool(tool);
    if (stashTool(copy)) window.location.assign(`/?open=${encodeURIComponent(copy.id)}`);
    else { const msg = "This browser would not save the copy (storage is full or switched off)."; setProblem(msg); announce(msg, { priority: "assertive" }); }
  };

  return (
    <div className="app">
      <header className="app-header">
        <a href="#main" className="skip-link">Skip to the tool</a>
        <div className="brand">
          <p className="kicker">LogueBio Create</p>
          <p className="tagline">A tool someone built and shared. It came inside the link and runs on your device.</p>
        </div>
        <nav className="header-actions" aria-label="Tool actions">
          {tool ? <button type="button" className="button" onClick={remix}>Remix this tool</button> : null}
          <Link href="/" className="button secondary">Make your own</Link>
          <button type="button" className="button secondary" onClick={() => setSettings(true)}>Settings</button>
        </nav>
      </header>

      <main id="main" className="cr-shared">
        {problem ? <p className="note" role="alert">{problem}</p> : null}
        {!hydrated || (payload && !read) ? (
          <p className="muted">Opening the tool…</p>
        ) : !payload ? (
          <section className="panel">
            <h1>No tool in this address</h1>
            <p>A share link ends with “#tool=” followed by a long run of letters and numbers. If yours was cut short when it was copied, ask for it again or ask for the tool as a file.</p>
            <p><Link href="/" className="text-link">Go to Create</Link> to build a tool, open a tool file, or try a starter.</p>
          </section>
        ) : !tool ? (
          <section className="panel">
            <h1>This link could not be opened</h1>
            <p>{read?.problems[0]}</p>
            <p><Link href="/" className="text-link">Go to Create</Link></p>
          </section>
        ) : (
          <>
            {read && read.problems.length ? <p className="note"><strong>Some of this tool could not be read: </strong>{read.problems.join(" ")}</p> : null}
            <ToolViewer key={payload} tool={tool} level={1} provenance={official ? "official" : "visitor"} />
          </>
        )}
      </main>

      <Dialog open={settings} onClose={() => setSettings(false)} title="Settings">
        <p>These choices apply to every LogueBio tool on this device.</p>
        <AccessSettingsPanel headingLevel={3} />
      </Dialog>
    </div>
  );
}
