"use client";
// The coach's notes, shown where they apply. Quiet by default: two at a time,
// the rest one press away. Each note says what kind it is in words, and "Got it"
// puts a tip or check away for good (things that must be fixed stay).

import { announce } from "@repo/access";
import type { Advice, AdviceLevel } from "@repo/maker";
import { useSnapshot, useStudio } from "./StudioContext";

const LEVEL_WORD: Record<AdviceLevel, string> = { fix: "To fix", check: "Worth checking", tip: "Tip" };
const AREA_WORD = { science: "Science", teaching: "Teaching", data: "Data" } as const;

export function Note({ note }: { note: Advice }) {
  const store = useStudio();
  return (
    <li className="cr-note" data-level={note.level}>
      <p className="cr-note-head">
        <span className="cr-note-level">{LEVEL_WORD[note.level]}</span>
        <span className="cr-note-area">{AREA_WORD[note.area]}</span>
      </p>
      <p className="cr-note-title">{note.title}</p>
      <p>{note.body}</p>
      <div className="button-row">
        {note.fix ? (
          <button type="button" className="button small" onClick={() => { const fix = note.fix!; store.update(fix.apply); announce(`Done: ${fix.label}. Undo is at the top of the builder.`, { topic: "coach" }); }}>
            {note.fix.label}
          </button>
        ) : null}
        {note.level !== "fix" ? (
          <button type="button" className="button secondary small" aria-label={`Got it: ${note.title}`} onClick={() => { store.dismiss(note.id); announce("Note put away.", { topic: "coach" }); }}>
            Got it
          </button>
        ) : null}
      </div>
    </li>
  );
}

/** Notes for one place. `limit` keeps the first few in view and folds the rest away. */
export function CoachNotes({ notes, label, limit = 2 }: { notes: Advice[]; label: string; limit?: number }) {
  const snap = useSnapshot();
  if (!notes.length) return null;
  const first = notes.slice(0, limit);
  const rest = notes.slice(limit);
  return (
    <div className="cr-coach" role="group" aria-label={label} key={snap.tool?.id}>
      <p className="cr-coach-title">Coach</p>
      <ul>{first.map((n) => (<Note key={n.id} note={n} />))}</ul>
      {rest.length ? (
        <details className="disclosure">
          <summary>{rest.length} more note{rest.length === 1 ? "" : "s"}</summary>
          <ul>{rest.map((n) => (<Note key={n.id} note={n} />))}</ul>
        </details>
      ) : null}
    </div>
  );
}
