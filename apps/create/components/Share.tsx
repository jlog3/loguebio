"use client";
// The last step: review the coach's notes, keep the tool, send it to someone,
// or offer it to the collection. No accounts and no server: the tool is saved
// on this device, and a share link carries the whole tool inside it.

import { announce } from "@repo/access";
import { MAX_LINK_PAYLOAD, packTool, shareUrl, toolFileName, toolFileText } from "@repo/maker";
import { download } from "@repo/maker/viewer";
import { useId, useState } from "react";
import { SUBMIT_URL } from "@/lib/config";
import { CoachNotes } from "./Coach";
import { focusOn } from "./Fields";
import { useCoaching, useSnapshot, useStudio, useTool } from "./StudioContext";

export function ShareStep() {
  const store = useStudio();
  const snap = useSnapshot();
  const tool = useTool();
  const { notes, hidden } = useCoaching();
  const linkId = useId();
  const [made, setMade] = useState<{ for: string; url: string; payload: number } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const link = made && made.for === tool.updatedAt ? made : null;
  const fixes = notes.filter((n) => n.level === "fix").length;
  const checks = notes.filter((n) => n.level === "check").length;
  const tips = notes.filter((n) => n.level === "tip").length;
  const carriesData = tool.data.source === "inline";
  const ready = fixes === 0;

  const makeLink = async () => {
    const payload = await packTool(tool);
    const url = shareUrl(`${window.location.origin}/view`, payload);
    setMade({ for: tool.updatedAt, url, payload: payload.length });
    setCopied(null);
    announce(payload.length > MAX_LINK_PAYLOAD ? "The link is made, but it is long. Sending the tool as a file is safer. Details are below." : "Share link made. It is in the box below.", { topic: "share" });
    focusOn("share-link");
  };

  const copy = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link.url); setCopied("Copied."); announce("Link copied.", { topic: "share" }); }
    catch { setCopied("This browser would not copy it. Select the link in the box and copy it yourself."); }
  };

  const issueBody = [
    `**Tool:** ${tool.title}`,
    `**What a visitor finds out:** ${tool.summary}`,
    `**Made by:** ${tool.author || "(anonymous)"}`,
    `**Data:** ${tool.data.source === "builtin" ? `site dataset "${tool.data.datasetId}"` : tool.data.source === "inline" ? `${tool.data.name} — ${tool.data.origin || "source not stated"}${tool.data.example ? " (example data)" : ""}` : "none"}`,
    "",
    link && link.url.length < 5000 ? `**Open it:** ${link.url}` : "**Tool file:** please attach the `.loguebio-tool.json` file you downloaded from Create.",
    "",
    "- [ ] The data is mine to share and holds nothing private.",
    "- [ ] I am happy for this tool to be shown on LogueBio under the site's MIT licence.",
  ].join("\n");
  const submitHref = `${SUBMIT_URL}?title=${encodeURIComponent(`Community tool: ${tool.title}`)}&body=${encodeURIComponent(issueBody)}`;

  return (
    <>
      <h3>Review</h3>
      <p className="cr-verdict" data-ready={ready || undefined}>
        {fixes ? `${fixes} thing${fixes === 1 ? "" : "s"} to fix before sharing.` : "Nothing needs fixing. Your tool is ready to share."}
        {checks || tips ? ` ${checks} worth checking, ${tips} tip${tips === 1 ? "" : "s"}.` : ""}
      </p>
      <CoachNotes notes={notes} label="All coach notes" limit={fixes ? Math.max(3, fixes) : 3} />
      {hidden ? (
        <div className="button-row">
          <button type="button" className="button secondary small" onClick={() => { store.restoreNotes(); announce(`${hidden} note${hidden === 1 ? "" : "s"} brought back.`, { topic: "coach" }); }}>Bring back {hidden} note{hidden === 1 ? "" : "s"} I put away</button>
        </div>
      ) : null}
      <p className="muted">The coach checks what can be measured: the numbers behind your charts, and the shape of your text. It cannot tell whether your biology is right. For that, ask someone who knows the subject to try your tool.</p>

      <h3>Keep it</h3>
      {snap.saveProblem ? <p className="note" role="alert">{snap.saveProblem}</p> : <p>Saved on this device as you work (last change {new Date(tool.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}). It is in “Your tools” on the start screen. Clearing this browser’s data removes it, so keep a file too.</p>}
      <div className="button-row">
        <button type="button" className="button secondary" onClick={() => { download(toolFileName(tool), toolFileText(tool), "application/json"); announce("Tool file downloaded.", { topic: "share" }); }}>Download the tool file</button>
      </div>

      <h3>Send it to someone</h3>
      <p>A share link holds your whole tool after the “#”. Browsers never send that part to a website, so the tool goes from your device to theirs and is stored nowhere else. Anyone with the link can use the tool and remix it.{carriesData ? " Your data travels inside the link too." : ""}</p>
      <div className="button-row">
        <button type="button" className="button" aria-disabled={!ready || undefined} onClick={() => { if (ready) void makeLink(); else announce(`Fix the ${fixes} thing${fixes === 1 ? "" : "s"} listed under Review first.`, { topic: "share" }); }}>{link ? "Make the link again" : "Make a share link"}</button>
      </div>
      {!ready ? <p className="muted">Available once the things to fix above are done, so nobody receives a half-finished tool.</p> : null}
      {made && !link ? <p className="muted">You changed the tool after making a link. Make the link again to include the changes.</p> : null}
      {link ? (
        <div className="cr-link">
          <label htmlFor={linkId}>Share link ({link.url.length.toLocaleString("en-US")} characters)</label>
          <input id={linkId} className="cr-input" type="text" readOnly value={link.url} data-focus-id="share-link" onFocus={(e) => e.currentTarget.select()} />
          <div className="button-row">
            <button type="button" className="button secondary" onClick={() => void copy()}>Copy the link</button>
            <a className="button secondary" href={link.url} target="_blank" rel="noopener">Open it in a new tab</a>
          </div>
          {copied ? <p className="cr-status">{copied}</p> : null}
          {link.payload > MAX_LINK_PAYLOAD ? <p className="note"><strong>This link is long.</strong> Some chat and email programs cut long links, which breaks them. Download the tool file above and send that; the other person opens it from Create’s start screen.</p> : null}
        </div>
      ) : null}

      <h3>Offer it to the LogueBio collection</h3>
      <p>Tools in the collection appear on Create’s start screen for everyone. A maintainer reviews each one first: that the data’s source is stated, that what the text says is true of the data, and that it works without sight and without a mouse.</p>
      {ready && tool.title.trim() && tool.summary.trim() ? (
        <>
          <ol className="cr-list">
            <li>Download the tool file (button above).</li>
            <li>Open the submission form. It is on GitHub, which needs a free GitHub account; LogueBio itself has none.</li>
            <li>Attach the file and send.</li>
          </ol>
          <div className="button-row">
            <a className="button secondary" href={submitHref} target="_blank" rel="noopener">Open the submission form (GitHub, new tab)</a>
          </div>
        </>
      ) : (
        <p className="muted">Available once nothing needs fixing and the tool has a name and a one-sentence summary.</p>
      )}
    </>
  );
}
