"use client";
// Create: the start screen and the guided builder with its live preview.

import { AccessSettingsPanel, announce, applySettingsToDocument, setAnnounceGap, useAccess } from "@repo/access";
import { Dialog } from "@repo/kit";
import { payloadFromHash, readTool, readToolFile, TEMPLATES, unpackTool, type ReadResult, type Step, type UserTool } from "@repo/maker";
import { ToolViewer } from "@repo/maker/viewer";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { COMMUNITY_FILES } from "@/community";
import { STEPS, StudioStore } from "@/lib/studio";
import { focusOn, TextField } from "./Fields";
import { OfflinePanel } from "./Offline";
import { ShareStep } from "./Share";
import { DataStep, IdeaStep, TeachingStep, ViewsStep } from "./Steps";
import { CoachingProvider, StudioContext, useCoaching, useSnapshot, useStudio, useTool } from "./StudioContext";

const COMMUNITY: UserTool[] = COMMUNITY_FILES.map((f) => readTool(f).tool).filter((t): t is UserTool => t !== null);

// ─── Start screen ────────────────────────────────────────────────────────────

function StartCard({ tool, kind, based, shows }: { tool: UserTool; kind: "official" | "community"; based?: string; shows?: string[] }) {
  const store = useStudio();
  const [look, setLook] = useState(false);
  const remix = () => { store.startFrom(tool); announce(`Remixing “${tool.title}”. This is your own copy; the original is unchanged.`, { topic: "start" }); focusOn("step-h"); };
  return (
    <li className="cr-card">
      <h3>{tool.title}</h3>
      <p>{tool.summary}</p>
      {based ? <p className="muted">Built on data from {based}.{tool.author && kind === "community" ? ` Made by ${tool.author}.` : ""}</p> : null}
      {shows ? (<><p className="muted">Remix it to see how to build:</p><ul className="cr-list">{shows.map((s) => (<li key={s}>{s}</li>))}</ul></>) : null}
      <div className="button-row">
        <button type="button" className="button" aria-label={`Remix this: ${tool.title}`} onClick={remix}>Remix this</button>
        <button type="button" className="button secondary" aria-label={`Try it first: ${tool.title}`} onClick={() => setLook(true)}>Try it first</button>
      </div>
      <Dialog open={look} onClose={() => setLook(false)} title="Try it first">
        {look ? (
          <>
            <ToolViewer tool={tool} level={3} provenance={kind} />
            <div className="button-row"><button type="button" className="button" onClick={() => { setLook(false); remix(); }}>Remix this</button></div>
          </>
        ) : null}
      </Dialog>
    </li>
  );
}

function OpenTool() {
  const store = useStudio();
  const fileId = useId();
  const [link, setLink] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const take = (r: ReadResult, own: boolean) => {
    if (!r.tool) { const msg = r.problems[0] ?? "That could not be opened."; setProblem(msg); announce(msg, { priority: "assertive" }); return; }
    setProblem(null);
    if (own) store.adopt(r.tool); else store.startFrom(r.tool);
    announce(`Opened “${r.tool.title || "Untitled tool"}”.${r.problems.length ? ` ${r.problems.join(" ")}` : ""}`, { topic: "start" });
    focusOn("step-h");
  };
  return (
    <>
      <div className="control">
        <label htmlFor={fileId}>Open a tool file (.loguebio-tool.json)</label>
        <input id={fileId} className="cr-file" type="file" accept=".json,application/json" onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then((t) => take(readToolFile(t), true)); e.target.value = ""; }} />
      </div>
      <TextField label="Or paste a share link to remix it" value={link} onChange={setLink} placeholder="https://…/view#tool=…" />
      <div className="button-row">
        <button type="button" className="button secondary" onClick={() => { const p = payloadFromHash(link.includes("#") ? link.slice(link.indexOf("#")) : `#tool=${link.trim()}`); if (!p) { setProblem("That does not look like a share link. It should contain “#tool=”."); return; } void unpackTool(p).then((r) => take(r, false)); }}>Open the link as my own copy</button>
      </div>
      {problem ? <p className="note" role="alert"><strong>That did not work: </strong>{problem}</p> : null}
    </>
  );
}

function SavedTools() {
  const store = useStudio();
  const snap = useSnapshot();
  const [asking, setAsking] = useState<string | null>(null);
  if (!snap.ready) return null;
  if (!snap.saved.length) return <p className="muted">Nothing saved yet. Tools you build are kept on this device and listed here.</p>;
  return (
    <ul className="cr-saved">
      {snap.saved.map((e) => (
        <li key={e.id}>
          <span className="cr-saved-name">{e.title}<span className="muted"> · changed {new Date(e.updatedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span></span>
          {asking === e.id ? (
            <span className="cr-saved-actions" role="group" aria-label={`Delete ${e.title}?`}>
              <span>Delete for good?</span>
              <button type="button" className="button small" data-focus-id={`yes-${e.id}`} onClick={() => { store.remove(e.id); setAsking(null); announce(`“${e.title}” deleted.`, { topic: "start" }); focusOn("saved-h"); }}>Yes, delete</button>
              <button type="button" className="button secondary small" onClick={() => { setAsking(null); focusOn(`del-${e.id}`); }}>Keep it</button>
            </span>
          ) : (
            <span className="cr-saved-actions">
              <button type="button" className="button small" aria-label={`Open: ${e.title}`} onClick={() => { if (store.open(e.id)) focusOn("step-h"); else announce("That tool could not be read from this device.", { priority: "assertive" }); }}>Open</button>
              <button type="button" className="button secondary small" aria-label={`Delete: ${e.title}`} data-focus-id={`del-${e.id}`} onClick={() => { setAsking(e.id); focusOn(`yes-${e.id}`); }}>Delete</button>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function StartScreen() {
  const store = useStudio();
  return (
    <main id="main" className="cr-start">
      <section className="panel" aria-labelledby="new-h">
        <h2 id="new-h">Start a tool</h2>
        <p>Five short steps: your idea, your data, the views, the teaching, then share. A live preview shows the result at every moment, and a coach comments on the science and the teaching as you go. You do not write any code.</p>
        <ul className="cr-cards">
          <li className="cr-card">
            <h3>A blank tool</h3>
            <p>Begin with your own question and your own data, or one of the site’s datasets.</p>
            <div className="button-row"><button type="button" className="button" onClick={() => { store.startBlank(); focusOn("step-h"); }}>Start from blank</button></div>
          </li>
          {TEMPLATES.map((t) => (<StartCard key={t.tool.id} tool={t.tool} kind="official" based={t.fromTool.name} shows={t.shows} />))}
        </ul>
      </section>

      {COMMUNITY.length ? (
        <section className="panel" aria-labelledby="community-h">
          <h2 id="community-h">From the community</h2>
          <p>Made by visitors with Create and reviewed by a maintainer. Remix any of them.</p>
          <ul className="cr-cards">{COMMUNITY.map((t) => (<StartCard key={t.id} tool={t} kind="community" />))}</ul>
        </section>
      ) : null}

      <section className="panel" aria-labelledby="saved-h">
        <h2 id="saved-h" tabIndex={-1} data-focus-id="saved-h">Your tools</h2>
        <SavedTools />
        <details className="disclosure">
          <summary>Open a tool file or a share link</summary>
          <OpenTool />
        </details>
      </section>

      <OfflinePanel />

      <section className="panel" aria-labelledby="about-h">
        <h2 id="about-h">What Create is, and is not</h2>
        <ul className="cr-list">
          <li>Your tools and any data you bring stay on this device. There are no accounts and nothing is uploaded.</li>
          <li>This first version makes explorers: scatter plots, bar charts, histograms and tables with filters, explanations and questions. Simulations and 3D views, like the site’s other tools, cannot be built here yet.</li>
          <li>The coach works by fixed rules on the numbers and the wording. It is a careful checklist, not an expert and not an AI.</li>
          <li>Some of the site’s datasets are made-up examples, labelled as such on every view; tools built on them teach how to read a chart, not findings. Others are real public data, shown with their source, licence and what they cannot tell you.</li>
          <li>Everything works without a connection once it has been opened here, including the datasets you choose to keep on this device.</li>
        </ul>
      </section>
    </main>
  );
}

// ─── Builder ─────────────────────────────────────────────────────────────────

const STEP_VIEW: Record<Step, () => React.ReactElement> = { idea: IdeaStep, data: DataStep, views: ViewsStep, teaching: TeachingStep, share: ShareStep };

function Builder() {
  return <CoachingProvider><BuilderBody /></CoachingProvider>;
}

function BuilderBody() {
  const store = useStudio();
  const snap = useSnapshot();
  const { notes, tool: shown } = useCoaching();
  const tool = useTool();
  const [show, setShow] = useState<"build" | "preview">("build");
  const index = STEPS.findIndex((s) => s.id === snap.step);
  const StepView = STEP_VIEW[snap.step];
  const go = (step: Step) => { store.setStep(step); setShow("build"); focusOn("step-h"); };
  const toFix = (step: Step) => notes.filter((n) => n.level === "fix" && n.step === step).length;

  return (
    <main id="main" className="cr-builder">
      <nav className="cr-steps" aria-label="Steps">
        <ol>
          {STEPS.map((s, i) => {
            const n = toFix(s.id);
            return (
              <li key={s.id}>
                <button type="button" className="cr-step" aria-current={s.id === snap.step ? "step" : undefined} onClick={() => go(s.id)}>
                  <span className="cr-step-n">{i + 1}</span>
                  <span className="cr-step-text"><span className="cr-step-label">{s.label}</span><span className="cr-step-blurb">{n ? `${n} to fix` : s.blurb}</span></span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="cr-mode" role="group" aria-label="Show">
        <button type="button" className="button small" aria-pressed={show === "build"} onClick={() => setShow("build")}>Build</button>
        <button type="button" className="button small" aria-pressed={show === "preview"} onClick={() => { setShow("preview"); focusOn("preview-h"); }}>Preview</button>
      </div>

      <div className="cr-columns" data-show={show}>
        <section className="panel cr-build" aria-labelledby="step-h">
          <h2 id="step-h" tabIndex={-1} data-focus-id="step-h">Step {index + 1} of {STEPS.length}: {STEPS[index].label}</h2>
          <StepView />
          <div className="button-row cr-stepnav">
            {index > 0 ? <button type="button" className="button secondary" onClick={() => go(STEPS[index - 1].id)}>Back: {STEPS[index - 1].label}</button> : null}
            {index < STEPS.length - 1 ? <button type="button" className="button" onClick={() => go(STEPS[index + 1].id)}>Next: {STEPS[index + 1].label}</button> : null}
          </div>
        </section>

        <section className="panel cr-preview" aria-labelledby="preview-h">
          <h2 id="preview-h" tabIndex={-1} data-focus-id="preview-h">Live preview</h2>
          <p className="hint">This is what visitors get, and it works: try the filters and charts. It changes as you build.</p>
          <div className="cr-preview-frame">
            <ToolViewer key={tool.id} tool={shown.id === tool.id ? shown : tool} level={3} preview provenance={tool.author === "LogueBio" && tool.origin.kind === "template" ? "official" : "visitor"} focusBlockId={snap.openBlockId} />
          </div>
        </section>
      </div>
    </main>
  );
}

// ─── Shell ───────────────────────────────────────────────────────────────────

function Shell() {
  const store = useStudio();
  const snap = useSnapshot();
  const access = useAccess();
  const [settings, setSettings] = useState(false);

  useEffect(() => {
    applySettingsToDocument(access);
    setAnnounceGap(1800 * access.readingFactor);
  }, [access]);

  useEffect(() => {
    store.load();
    const id = new URLSearchParams(window.location.search).get("open");
    if (id && store.open(id)) window.history.replaceState(null, "", window.location.pathname);
  }, [store]);

  const building = snap.tool !== null;
  return (
    <div className="app">
      <header className="app-header">
        <a href="#main" className="skip-link">Skip to the content</a>
        <div className="brand">
          <p className="kicker">LogueBio</p>
          <h1>Create</h1>
          <p className="tagline">{building ? `Building: ${snap.tool?.title || "an untitled tool"}` : "Build your own interactive biology tool. No code, and a coach at your side."}</p>
        </div>
        <nav className="header-actions" aria-label="Create tools">
          {building ? (
            <>
              <button type="button" className="button secondary" data-focus-id="undo" aria-disabled={!snap.canUndo || undefined} onClick={() => announce(store.undo() ? "Undone." : "Nothing to undo.", { topic: "undo" })}>Undo</button>
              <button type="button" className="button secondary" aria-disabled={!snap.canRedo || undefined} onClick={() => announce(store.redo() ? "Redone." : "Nothing to redo.", { topic: "undo" })}>Redo</button>
              <button type="button" className="button secondary" onClick={() => { store.close(); focusOn("saved-h"); }}>Save and close</button>
            </>
          ) : null}
          <Link href="/view" className="button secondary">Open a shared tool</Link>
          <button type="button" className="button secondary" onClick={() => setSettings(true)}>Settings</button>
        </nav>
      </header>

      {snap.saveProblem ? <p className="note" role="alert">{snap.saveProblem}</p> : null}
      {!snap.ready ? <main id="main"><p className="muted">Loading…</p></main> : building ? <Builder /> : <StartScreen />}

      <Dialog open={settings} onClose={() => setSettings(false)} title="Settings">
        <p>These choices apply to every LogueBio tool on this device, including tools made with Create.</p>
        <AccessSettingsPanel headingLevel={3} />
      </Dialog>
    </div>
  );
}

export default function Studio() {
  const [store] = useState(() => new StudioStore());
  return (
    <StudioContext.Provider value={store}>
      <Shell />
    </StudioContext.Provider>
  );
}
